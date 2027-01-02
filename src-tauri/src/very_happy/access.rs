// Very Happy may grant this device network access independently of account login.
// Keep the grant native and bind it to one origin, including during reconnects.
use reqwest::{
    header::{HeaderMap, HeaderValue, COOKIE, SET_COOKIE},
    Client, RequestBuilder, Response, StatusCode,
};
use serde::{Deserialize, Serialize};
use std::time::Duration;
#[cfg(happiest_server)]
use cookie::{time::OffsetDateTime, Cookie};
#[cfg(not(happiest_server))]
use tauri::webview::cookie::{time::OffsetDateTime, Cookie};
use zeroize::Zeroize;

pub const ROOT: &str = "https://veryhappy.dev";
pub const RESTRICTED: &str = "VH_NETWORK_RESTRICTED";
const INVALID: &str = "VH_ACCESS_INVALID";
const NAME: &str = "vh_edge_pass";
const WEEK: i64 = 7 * 86400;

pub fn network_denial(headers: &HeaderMap, body: &[u8]) -> bool {
    headers
        .get("x-cache")
        .is_some_and(|v| v.as_bytes().starts_with(b"FunctionGeneratedResponse"))
        || body.starts_with(b"Access restricted. Please connect via corporate VPN")
}

fn now() -> i64 {
    OffsetDateTime::now_utc().unix_timestamp()
}

#[derive(Clone, Serialize, Deserialize, PartialEq)]
pub struct Grant {
    value: String,
    expires: Option<i64>,
}
impl Drop for Grant {
    fn drop(&mut self) {
        self.value.zeroize();
    }
}

impl Grant {
    fn valid(value: &str) -> bool {
        // Only one cookie-octet sequence. Never accept a Cookie header / browser export.
        (1..=4096).contains(&value.len())
            && value
                .bytes()
                .all(|b| matches!(b, 0x21 | 0x23..=0x2b | 0x2d..=0x3a | 0x3c..=0x5b | 0x5d..=0x7e))
    }

    fn supplied(input: &str) -> Result<Self, String> {
        let text = input.trim_matches(' ');
        let value = text.strip_prefix("vh_edge_pass=").unwrap_or(text);
        if !Self::valid(value) || value.trim_end_matches('=').contains('=') {
            return Err(INVALID.into());
        }
        Ok(Self {
            value: value.into(),
            expires: Some(now() + WEEK),
        })
    }

    pub fn current(&self) -> bool {
        Self::valid(&self.value) && self.expires.is_none_or(|t| t > now())
    }

    pub fn persistent(&self) -> bool {
        self.expires.is_some() && self.current()
    }

    pub fn header(&self) -> Option<HeaderValue> {
        if !self.current() {
            return None;
        }
        let mut header = HeaderValue::from_str(&format!("{NAME}={}", self.value)).ok()?;
        header.set_sensitive(true);
        Some(header)
    }
}

#[derive(Default)]
pub struct Access {
    pub grant: Option<Grant>,
}

impl Access {
    fn accept(&mut self, headers: &HeaderMap) {
        for value in headers.get_all(SET_COOKIE) {
            let Some(cookie) = value.to_str().ok().and_then(|v| Cookie::parse(v).ok()) else {
                continue;
            };
            if cookie.name() != NAME
                || cookie
                    .domain()
                    .is_some_and(|domain| !domain.eq_ignore_ascii_case("veryhappy.dev"))
                || cookie.path() != Some("/")
            {
                continue;
            }
            let expires = cookie
                .max_age()
                .map(|d| now().saturating_add(d.whole_seconds()))
                .or_else(|| cookie.expires_datetime().map(|t| t.unix_timestamp()));
            if cookie.value().is_empty() || expires.is_some_and(|t| t <= now()) {
                self.grant = None;
            } else if cookie.secure() == Some(true)
                && cookie.http_only() == Some(true)
                && Grant::valid(cookie.value())
            {
                self.grant = Some(Grant {
                    value: cookie.value().into(),
                    expires: expires.map(|t| t.min(now() + WEEK)),
                });
            }
        }
    }

    pub fn current(&self) -> Option<&Grant> {
        self.grant.as_ref().filter(|g| g.current())
    }
}

pub struct Api<'a> {
    pub access: &'a mut Access,
    pub client: Client,
    pub root: &'a str,
}

impl<'a> Api<'a> {
    pub fn new(access: &'a mut Access) -> Result<Self, String> {
        let client = Client::builder()
            .timeout(Duration::from_secs(18))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|_| "无法连接 Very Happy")?;
        Ok(Self {
            access,
            client,
            root: ROOT,
        })
    }

    // Use a separate candidate so a failed access check cannot replace a valid grant.
    pub async fn check(&mut self, input: &str) -> Result<(), String> {
        let mut candidate = Access::default();
        if !input.trim().is_empty() {
            candidate.grant = Some(Grant::supplied(input)?);
        }
        let mut api = Api {
            access: &mut candidate,
            client: self.client.clone(),
            root: self.root,
        };
        let response = api.send(api.client.get(api.root)).await?;
        if !response.status().is_success() {
            return Err("VH_ACCESS_CHECK_FAILED".into());
        }
        self.access.grant = candidate.grant;
        Ok(())
    }

    pub async fn send(&mut self, builder: RequestBuilder) -> Result<Response, String> {
        let mut request = builder
            .header(
                "X-Happy-Client",
                concat!("happiest/", env!("CARGO_PKG_VERSION")),
            )
            .build()
            .map_err(|_| "Very Happy 请求无效")?;
        if request.url().origin() != reqwest::Url::parse(self.root).unwrap().origin() {
            return Err("Very Happy 请求地址无效".into());
        }
        if let Some(header) = self.access.current().and_then(Grant::header) {
            request.headers_mut().insert(COOKIE, header);
        }
        let mut response = self
            .client
            .execute(request)
            .await
            .map_err(|_| "无法连接 Very Happy，请重试")?;
        if response.status() == StatusCode::FORBIDDEN {
            // CloudFront rejects the request before it reaches the account service.
            // Do not turn an ordinary account/API 403 into a network sign-in prompt.
            let mut body = Vec::new();
            while body.len() < 512 && !network_denial(response.headers(), &body) {
                let Ok(Some(chunk)) = response.chunk().await else {
                    break;
                };
                body.extend_from_slice(&chunk[..chunk.len().min(512 - body.len())]);
            }
            if network_denial(response.headers(), &body) {
                self.access.grant = None;
                return Err(RESTRICTED.into());
            }
        }
        if response.status().is_success() {
            self.access.accept(response.headers());
        }
        Ok(response)
    }
}
