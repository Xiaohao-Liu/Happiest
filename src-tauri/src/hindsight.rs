//! Fixed Hindsight v1 routes. Credentials never leave native storage on recall.
use crate::{credentials, ssh::Login};
use reqwest::{Client, Method, Url};
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;
use tauri::Manager;
use zeroize::Zeroizing;

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Action {
    Test {
        token: Option<String>,
        remember: bool,
    },
    Forget,
    Recall {
        bank: String,
        query: String,
        tags: Vec<String>,
    },
    Retain {
        bank: String,
        id: String,
        text: String,
        tag: String,
        record: String,
    },
    List {
        bank: String,
        offset: usize,
    },
    Delete {
        bank: String,
        id: String,
    },
}

fn endpoint(address: &str) -> Result<Url, String> {
    let mut url = Url::parse(address.trim()).map_err(|_| "Invalid Hindsight URL")?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !(url.scheme() == "https" || url.scheme() == "http" && local)
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(
            "Use HTTPS or local loopback HTTP, without credentials, query or fragment.".into(),
        );
    }
    if !url.path().ends_with('/') {
        url.set_path(&format!("{}/", url.path()));
    }
    Ok(url)
}

fn slug(id: &str) -> bool {
    (1..=128).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

async fn request(base: &Url, token: &str, action: Action) -> Result<Value, String> {
    let bank = match &action {
        Action::Test { .. } => "",
        Action::Forget => return Err("Invalid operation".into()),
        Action::Recall { bank, .. }
        | Action::Retain { bank, .. }
        | Action::List { bank, .. }
        | Action::Delete { bank, .. }
            if slug(bank) && bank.starts_with("happiest-") =>
        {
            bank.as_str()
        }
        _ => return Err("Invalid bank".into()),
    };
    let path = format!("v1/default/banks/{bank}");
    let seconds = match action {
        Action::Retain { .. } => 90,
        Action::Recall { .. } => 3,
        _ => 10,
    };
    let (method, route, body) = match action {
        Action::Test { .. } => (Method::GET, "v1/default/banks?limit=1".into(), None),
        Action::List { offset, .. } => (
            Method::GET,
            format!("{path}/documents?limit=50&offset={offset}"),
            None,
        ),
        Action::Delete { id, .. } if slug(&id) && id.starts_with("hm-") => {
            (Method::DELETE, format!("{path}/documents/{id}"), None)
        }
        Action::Retain {
            id,
            text,
            tag,
            record,
            ..
        } if slug(&id)
            && id.starts_with("hm-")
            && slug(&tag)
            && !text.trim().is_empty()
            && text.len() <= 6400
            && record.len() <= 12000 =>
        {
            (
                Method::POST,
                format!("{path}/memories"),
                Some(json!({"async":false,"items":[{
                  "document_id":id,"content":text,"tags":[tag],"metadata":{"happiest":record}
                }]})),
            )
        }
        Action::Recall { query, tags, .. }
            if !query.is_empty()
                && query.len() <= 4096
                && (1..=4).contains(&tags.len())
                && tags.iter().all(|t| slug(t)) =>
        {
            (
                Method::POST,
                format!("{path}/memories/recall"),
                Some(json!({
                  "query":query,"tags":tags,"tags_match":"any_strict","budget":"low","max_tokens":1200
                })),
            )
        }
        _ => return Err("Invalid Hindsight parameters".into()),
    };
    let client = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(seconds))
        .build()
        .map_err(|_| "HTTP unavailable")?;
    let mut req = client.request(
        method.clone(),
        base.join(&route).map_err(|_| "Invalid endpoint")?,
    );
    if !token.is_empty() {
        req = req.bearer_auth(token);
    }
    if let Some(data) = body {
        req = req.json(&data);
    }
    let mut res = req.send().await.map_err(|e| {
        if e.is_timeout() {
            "Hindsight timeout"
        } else {
            "Hindsight unavailable"
        }
    })?;
    if res.status().as_u16() == 404 {
        if method == Method::DELETE {
            return Ok(json!({"success":true}));
        }
        if route.contains("/documents?") {
            return Ok(json!({"items":[],"total":0,"missing":true}));
        }
    }
    if !res.status().is_success() {
        return Err(format!("Hindsight HTTP {}", res.status().as_u16()));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| "Incomplete response")? {
        if bytes.len() + chunk.len() > 2_000_000 {
            return Err("Hindsight response too large".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let data: Value = serde_json::from_slice(&bytes).map_err(|_| "Invalid Hindsight response")?;
    if route.contains("?limit=1") {
        if !data["banks"].is_array() {
            return Err("Expected a Hindsight bank list".into());
        }
        return Ok(json!({"ok":true}));
    }
    if data["success"] == false {
        return Err("Hindsight operation failed".into());
    }
    Ok(data)
}

#[tauri::command]
pub async fn hindsight(
    window: tauri::WebviewWindow,
    address: String,
    authenticated: bool,
    action: Action,
) -> Result<Value, String> {
    if !crate::windows::is_workbench_window(window.label()) {
        return Err("Workbench only".into());
    }
    let app = window.app_handle();
    let base = endpoint(&address)?;
    let account = format!("hindsight:v1:{base}");
    if matches!(action, Action::Forget) {
        credentials::forget(app, &account).await?;
        return Ok(Value::Null);
    }
    let save = matches!(
        action,
        Action::Test {
            token: Some(_),
            remember: true
        }
    );
    let key = Zeroizing::new(match &action {
        Action::Test {
            token: Some(token), ..
        } => token.clone(),
        _ if authenticated => match credentials::load(app, &account).await? {
            Login::Password { password } => password,
            _ => return Err("Re-enter your Hindsight key".into()),
        },
        _ => String::new(),
    });
    let response = request(&base, &key, action).await?;
    if save && !key.is_empty() {
        let data = Zeroizing::new(
            serde_json::to_vec(&Login::Password {
                password: key.to_string(),
            })
            .map_err(|_| "Invalid key")?,
        );
        credentials::save(app, &account, &data).await?;
    }
    Ok(response)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_origins_and_segments() {
        for bad in [
            "http://outside.test",
            "https://name@host",
            "https://host/?key=1",
            "file:///tmp",
        ] {
            assert!(endpoint(bad).is_err());
        }
        assert_eq!(
            endpoint("http://127.0.0.1:8888/api").unwrap().as_str(),
            "http://127.0.0.1:8888/api/"
        );
        assert!(!slug("../bad"));
    }
    #[tokio::test]
    async fn real_http_round_trip() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let socket = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = endpoint(&format!("http://{}/proxy", socket.local_addr().unwrap())).unwrap();
        let server = tokio::spawn(async move {
            let (mut stream, _) = socket.accept().await.unwrap();
            let mut bytes = vec![];
            loop {
                let mut block = [0; 2048];
                let n = stream.read(&mut block).await.unwrap();
                bytes.extend_from_slice(&block[..n]);
                if n == 0 || bytes.ends_with(b"}") {
                    break;
                }
            }
            let data = String::from_utf8(bytes).unwrap();
            assert!(data.starts_with("POST /proxy/v1/default/banks/happiest-demo/memories/recall "));
            assert!(data.contains("any_strict") && data.contains("Bearer fixture"));
            stream
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 14\r\n\r\n{\"results\":[]}")
                .await
                .unwrap();
        });
        let data = request(
            &base,
            "fixture",
            Action::Recall {
                bank: "happiest-demo".into(),
                query: "abc".into(),
                tags: vec!["project".into()],
            },
        )
        .await
        .unwrap();
        assert_eq!(data["results"], json!([]));
        server.await.unwrap();
    }
}
