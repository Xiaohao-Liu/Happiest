use super::{
    access::{Access, Api, Grant},
};
use crate::{credentials, ssh::Login};
use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE, URL_SAFE_NO_PAD},
    Engine,
};
use serde_json::{json, Value};
use crate::AppHandle;
use zeroize::Zeroizing;

const ACCOUNT: &str = "very-happy.web.v1";
// Serialize the short account operations across workbenches. A delayed refresh
// must not recreate the credential after sign-out.
static ACCESS: tokio::sync::Mutex<Option<Access>> = tokio::sync::Mutex::const_new(None);

pub(crate) async fn network_header() -> Option<reqwest::header::HeaderValue> {
    ACCESS.lock().await.as_ref()?.current()?.header()
}

impl Api<'_> {
    async fn pair(&mut self, args: Value) -> Result<Value, String> {
        let step = args["pairingAction"]
            .as_str()
            .filter(|step| matches!(*step, "create" | "poll"))
            .ok_or("无效的配对操作")?;
        // The V2 machine enrollment bundle contains only the public content key.
        let response = self
            .send(
                self.client
                    .post(format!("{}/v1/auth/request", self.root))
                    .json(&json!({
                        "publicKey": args["publicKey"], "claimSecret": args["claimSecret"],
                        "pairingAction": step, "supportsClaimSecret": true, "supportsV2": false
                    })),
            )
            .await?;
        match response.status().as_u16() {
            404 | 410 => Err("授权已过期，请重新登录".into()),
            429 => Err("登录请求过于频繁，请稍后重试".into()),
            200 => response
                .json()
                .await
                .map_err(|_| "Very Happy 配对响应无效".into()),
            _ => Err(format!("Very Happy 配对失败 ({})", response.status())),
        }
    }

    async fn login(&mut self, username: &str, password: &str) -> Result<Value, String> {
        let response = self
            .send(
                self.client
                    .post(format!("{}/v1/account/login", self.root))
                    .json(&json!({"username":username.trim().to_lowercase(),"password":password})),
            )
            .await?;
        if !response.status().is_success() {
            return Err(format!("Very Happy 登录失败 ({})", response.status()));
        }
        response
            .json()
            .await
            .map_err(|_| "Very Happy 登录响应无效".into())
    }

    async fn list(&mut self, auth: &Value, sessions: bool) -> Result<Value, String> {
        let token = auth["token"].as_str().ok_or("登录令牌缺失")?;
        let secret = auth["secret"].as_str().ok_or("账号密钥缺失")?;
        if token.is_empty()
            || ![&STANDARD, &URL_SAFE_NO_PAD, &URL_SAFE]
                .iter()
                .any(|engine| engine.decode(secret).is_ok_and(|key| key.len() == 32))
        {
            return Err("Very Happy 登录响应无效".into());
        }
        let path = if sessions {
            "sessions?scope=unarchived"
        } else {
            "machines"
        };
        let response = self
            .send(
                self.client
                    .get(format!("{}/v1/{path}", self.root))
                    .bearer_auth(token),
            )
            .await?;
        if !response.status().is_success() {
            return Err(if sessions {
                "Very Happy 会话列表读取失败"
            } else {
                "Very Happy 机器列表读取失败，请检查登录状态"
            }
            .into());
        }
        let data: Value = response
            .json()
            .await
            .map_err(|_| "Very Happy 列表格式错误")?;
        if sessions {
            let rows = data["sessions"].as_array().ok_or("会话列表格式错误")?;
            let sessions: Vec<_> = rows
                .iter()
                .filter(|row| row["archivedAt"].is_null() && row["share"].is_null())
                .map(|row| {
                    json!({"id":row["id"], "metadata":row["metadata"],
                    "dataEncryptionKey":row["dataEncryptionKey"], "active":row["active"]})
                })
                .collect();
            return Ok(json!({"secret":secret,"sessions":sessions}));
        }
        if !data.is_array() {
            return Err("机器列表格式错误".into());
        }
        Ok(
            json!({"token":token,"secret":secret,"machines":data,"nativeSocket":self.access.current().is_some()}),
        )
    }
}

fn saved_grant(auth: &Value) -> Option<Grant> {
    serde_json::from_value::<Grant>(auth.get("network")?.clone())
        .ok()
        .filter(Grant::persistent)
}

fn record(auth: &Value, access: &Access) -> Value {
    let mut data = json!({"token":auth["token"],"secret":auth["secret"]});
    if let Some(grant) = access.current().filter(|g| g.persistent()) {
        data["network"] = json!(grant);
    }
    data
}

#[cfg_attr(not(happiest_server), tauri::command)]
pub async fn vh_account(
    app: AppHandle,
    action: String,
    username: Option<String>,
    password: Option<String>,
    pairing: Option<Value>,
    access_pass: Option<String>,
) -> Result<Value, String> {
    let mut state = ACCESS.lock().await;
    if action == "logout" {
        *state = None;
        #[cfg(not(happiest_server))]
        super::socket::close_all();
        credentials::forget(&app, ACCOUNT).await?;
        return Ok(Value::Null);
    }
    let restore = matches!(action.as_str(), "restore" | "sessions");
    let saved: Value = if restore {
        let Login::Password { password } = credentials::load(&app, ACCOUNT).await? else {
            return Err("请重新登录".into());
        };
        serde_json::from_str(&password).map_err(|_| "请重新登录")?
    } else {
        Value::Null
    };
    let access = state.get_or_insert_with(|| Access {
        grant: saved_grant(&saved),
    });
    let mut api = Api::new(access)?;
    if action == "access" {
        let input = Zeroizing::new(access_pass.unwrap_or_default());
        api.check(&input).await?;
        return Ok(Value::Null);
    }
    // Some deployments set the grant only on the web landing page. Never
    // send a password or create a pairing twice to recover from a denial.
    if api.access.current().is_none()
        && (matches!(action.as_str(), "login" | "restore")
            || (action == "pair"
                && pairing
                    .as_ref()
                    .is_some_and(|p| p["pairingAction"] == "create")))
    {
        api.send(api.client.get(api.root)).await?;
    }
    let auth = match action.as_str() {
        "pair" => return api.pair(pairing.ok_or("缺少配对参数")?).await,
        "login" => {
            api.login(
                &username.ok_or("请输入用户名")?,
                &password.ok_or("请输入密码")?,
            )
            .await?
        }
        "paired" => pairing.ok_or("缺少授权结果")?,
        "restore" | "sessions" => saved,
        _ => return Err("未知操作".into()),
    };
    let result = api.list(&auth, action == "sessions").await?;
    let updated = record(&auth, api.access);
    if !restore || updated != auth {
        let login = Login::Password {
            password: updated.to_string(),
        };
        let data = Zeroizing::new(serde_json::to_vec(&login).map_err(|_| "凭证编码失败")?);
        credentials::save(&app, ACCOUNT, &data).await?;
    }
    Ok(result)
}

#[cfg(test)]
#[path = "account_tests.rs"]
mod tests;
