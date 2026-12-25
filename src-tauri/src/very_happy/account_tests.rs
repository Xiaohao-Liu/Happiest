use super::*;
use crate::very_happy::access::RESTRICTED;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
    task::JoinHandle,
};

async fn server(
    rows: Vec<(
        &'static str,
        Option<&'static str>,
        &'static str,
        &'static str,
    )>,
) -> (String, JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let root = format!("http://{}", listener.local_addr().unwrap());
    let task = tokio::spawn(async move {
        for (path, cookie, headers, body) in rows {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut input = vec![];
            while !input.ends_with(b"\r\n\r\n") {
                input.push(stream.read_u8().await.unwrap());
            }
            let request = String::from_utf8(input).unwrap().to_lowercase();
            assert!(request.starts_with(path), "wanted {path}");
            let values = request
                .lines()
                .filter_map(|line| line.strip_prefix("cookie: "))
                .collect::<Vec<_>>();
            assert_eq!(values, cookie.into_iter().collect::<Vec<_>>());
            assert_eq!(
                request.contains("authorization: bearer fixture"),
                path.starts_with("get /v1/")
            );
            if let Some(len) = request
                .lines()
                .find_map(|line| line.strip_prefix("content-length: "))
            {
                let mut body = vec![0; len.parse().unwrap()];
                stream.read_exact(&mut body).await.unwrap();
            }
            stream.write_all(format!("HTTP/1.1 {headers}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len()).as_bytes()).await.unwrap();
        }
    });
    (root, task)
}

const A: Option<&str> = Some("vh_edge_pass=grant-a");
const B: Option<&str> = Some("vh_edge_pass=grant-b");
const OK: &str = "200 OK";
const FIRST: &str = "200 OK\r\nSet-Cookie: ignored=other; Secure; HttpOnly; Path=/\r\nSet-Cookie: vh_edge_pass=grant-a; Path=/; Secure; HttpOnly; Max-Age=600";
const ROTATE: &str =
    "200 OK\r\nSet-Cookie: vh_edge_pass=grant-b; Secure; HttpOnly; Max-Age=3600; Path=/";
const ACCOUNT_REPLY: &str =
    r#"{"token":"fixture","secret":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="}"#;

#[tokio::test]
async fn authorized_device_carries_only_the_network_grant_across_sign_in_and_restart() {
    let (root, server) = server(vec![
        ("get / ", None, FIRST, ""),
        ("post /v1/auth/request ", A, OK, r#"{"state":"requested"}"#),
        ("post /v1/auth/request ", A, OK, r#"{"state":"authorized"}"#),
        ("post /v1/account/login ", A, ROTATE, ACCOUNT_REPLY),
        ("get /v1/machines ", B, OK, "[]"),
        (
            "get /v1/sessions?scope=unarchived ",
            B,
            OK,
            r#"{"sessions":[]}"#,
        ),
    ])
    .await;
    let mut access = Access::default();
    let mut api = Api::new(&mut access).unwrap();
    api.root = &root;
    api.check("").await.unwrap();
    for (step, expected) in [("create", "requested"), ("poll", "authorized")] {
        assert_eq!(
            api.pair(json!({"pairingAction":step})).await.unwrap()["state"],
            expected
        );
    }
    let auth = api.login("example", "test").await.unwrap();
    assert!(saved_grant(&auth).is_none());
    let output = api.list(&auth, false).await.unwrap();
    assert_eq!(output["nativeSocket"], true);
    assert!(!output.to_string().contains("grant-"));
    let saved = record(&auth, api.access);
    let mut restored = Access {
        grant: saved_grant(&saved),
    };
    let mut api = Api::new(&mut restored).unwrap();
    api.root = &root;
    assert!(api
        .access
        .current()
        .unwrap()
        .header()
        .unwrap()
        .is_sensitive());
    assert_eq!(api.list(&saved, true).await.unwrap()["sessions"], json!([]));
    server.await.unwrap();
}

#[tokio::test]
async fn restricted_network_is_distinct_from_account_denial_and_never_echoes_a_pass() {
    let (root, server) = server(vec![
        ("get / ", A, OK, ""),
        ("get / ", B, "403 Forbidden\r\nX-Cache: FunctionGeneratedResponse from cloudfront","grant-b"),
        ("post /v1/account/login ", A, "403 Forbidden",r#"{"reason":"bad credentials"}"#),
        ("post /v1/auth/request ", A, "403 Forbidden","Access restricted. Please connect via corporate VPN or sign in from an authorized network."),
        ("get / ", None, "302 Found\r\nLocation: https://example.invalid/", ""),
    ]).await;
    let mut access = Access::default();
    let mut api = Api::new(&mut access).unwrap();
    api.root = &root;
    for invalid in [
        "vh_edge_pass=one; other=two",
        "x\r\na: b",
        "vh_edge_pass=",
        "Cookie: secret",
        "unrelated=secret",
    ] {
        assert_eq!(api.check(invalid).await.unwrap_err(), "VH_ACCESS_INVALID");
    }
    api.check("vh_edge_pass=grant-a").await.unwrap();
    assert_eq!(api.check("grant-b").await.unwrap_err(), RESTRICTED);
    assert!(api
        .send(api.client.get("https://example.invalid/"))
        .await
        .is_err());
    assert_eq!(
        api.login("example", "test").await.unwrap_err(),
        "Very Happy 登录失败 (403 Forbidden)"
    );
    assert_eq!(
        api.pair(json!({"pairingAction":"create"}))
            .await
            .unwrap_err(),
        RESTRICTED
    );
    assert!(api.access.current().is_none());
    assert_eq!(api.check("").await.unwrap_err(), "VH_ACCESS_CHECK_FAILED");
    server.await.unwrap();
}

#[tokio::test]
async fn grants_expire_and_respect_path_domain_security_and_session_lifetime() {
    let (root, server) = server(vec![
        ("get / ",None,"200 OK\r\nSet-Cookie: vh_edge_pass=wrong; Secure; HttpOnly; Domain=elsewhere.test; Path=/\r\nSet-Cookie: vh_edge_pass=wrong; Secure; HttpOnly; Path=/other\r\nSet-Cookie: vh_edge_pass=wrong; Path=/", ""),
        ("get / ",None,"200 OK\r\nSet-Cookie: vh_edge_pass=grant-a; Path=/; Secure; HttpOnly", ""),
        ("get / ",A,"200 OK\r\nSet-Cookie: vh_edge_pass=grant-a; Secure; HttpOnly; Path=/; Max-Age=0", ""),
    ]).await;
    let mut access = Access::default();
    let mut api = Api::new(&mut access).unwrap();
    api.root = &root;
    api.check("").await.unwrap();
    assert!(api.access.current().is_none());
    api.check("").await.unwrap();
    assert!(api.access.current().is_some());
    assert!(record(&json!({}), api.access).get("network").is_none());
    api.send(api.client.get(&root)).await.unwrap();
    assert!(api.access.current().is_none());
    assert!(saved_grant(&json!({"network":{"value":"past","expires":1}})).is_none());
    server.await.unwrap();
}

#[tokio::test]
#[ignore = "read-only Very Happy network diagnostic, no account or browser access"]
async fn live_access_check_without_credentials() {
    let mut access = Access::default();
    match Api::new(&mut access).unwrap().check("").await {
        Ok(()) => println!(
            "Very Happy reachable; issued network grant: {}",
            access.current().is_some()
        ),
        Err(error) if error == RESTRICTED => {
            println!("Very Happy returned the network restriction")
        }
        Err(_) => panic!("Unexpected Very Happy network response"),
    }
}
