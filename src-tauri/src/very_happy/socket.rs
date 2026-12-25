// WebView WebSockets cannot attach native HTTP-only cookies. Keep Engine.IO in
// the existing client and bridge just the WebSocket frames for gated accounts.
use super::{
    access::{network_denial, RESTRICTED},
    account::network_header,
};
use futures_util::{SinkExt, StreamExt};
use reqwest::header::{HeaderValue, COOKIE};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{LazyLock, Mutex},
    time::Duration,
};
use tauri::{ipc::Channel, Webview};
use tokio::{sync::mpsc, time::timeout};
use tokio_tungstenite::{
    connect_async,
    tungstenite::{client::IntoClientRequest, Error, Message},
};

const ENDPOINT: &str = "wss://veryhappy.dev/v1/updates/?EIO=4&transport=websocket";
const CLOSED: &str = "Very Happy disconnected";
type Key = (String, uuid::Uuid);
type Sockets = HashMap<Key, mpsc::Sender<String>>;
static SOCKETS: LazyLock<Mutex<Sockets>> = LazyLock::new(Default::default);

pub(super) fn close_all() {
    SOCKETS.lock().unwrap().clear();
}

pub(crate) fn close_window(label: &str) {
    SOCKETS
        .lock()
        .unwrap()
        .retain(|(owner, _), _| owner != label);
}

async fn run(
    endpoint: &str,
    header: HeaderValue,
    events: &Channel<Value>,
    mut rx: mpsc::Receiver<String>,
) -> Result<(), &'static str> {
    let mut request = endpoint.into_client_request().map_err(|_| CLOSED)?;
    request.headers_mut().insert(COOKIE, header);
    let (mut wire, _) = timeout(Duration::from_secs(15), connect_async(request))
        .await
        .map_err(|_| "Very Happy connection timeout")?
        .map_err(|err| match err {
            Error::Http(reply)
                if reply.status().as_u16() == 403
                    && network_denial(
                        reply.headers(),
                        reply.body().as_deref().unwrap_or_default(),
                    ) =>
            {
                RESTRICTED
            }
            _ => "Very Happy WebSocket connection failed",
        })?;
    if rx.is_closed() {
        return Ok(());
    }
    events.send(json!({"type":"open"})).map_err(|_| CLOSED)?;
    loop {
        tokio::select! {
            data = rx.recv() => {
                let Some(data) = data else { return Ok(()) };
                timeout(Duration::from_secs(15), wire.send(Message::text(data))).await.map_err(|_| CLOSED)?.map_err(|_| CLOSED)?;
            }
            frame = wire.next() => {
                let event = match frame {
                    Some(Ok(Message::Text(text))) => json!({"type":"text","data":text.as_str()}),
                    Some(Ok(Message::Binary(data))) => json!({"type":"binary","data":data.as_ref()}),
                    Some(Ok(Message::Close(_))) | None => break,
                    Some(Err(_)) => return Err(CLOSED),
                    _ => continue,
                };
                events.send(event).map_err(|_| CLOSED)?;
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn vh_socket_open(
    webview: Webview,
    id: uuid::Uuid,
    events: Channel<Value>,
) -> Result<(), String> {
    let key = (webview.label().to_owned(), id);
    if !crate::windows::is_workbench_window(&key.0) {
        return Err(CLOSED.into());
    }
    let (tx, rx) = mpsc::channel(64);
    {
        let mut sockets = SOCKETS.lock().unwrap();
        if sockets.contains_key(&key) || sockets.keys().filter(|(w, _)| *w == key.0).count() >= 3 {
            return Err(CLOSED.into());
        }
        sockets.insert(key.clone(), tx.clone());
    }
    let tx = tx.downgrade();
    tauri::async_runtime::spawn(async move {
        let result = match network_header().await {
            Some(header) if !rx.is_closed() => run(ENDPOINT, header, &events, rx).await,
            _ => Err(RESTRICTED),
        };
        let mut sockets = SOCKETS.lock().unwrap();
        if sockets
            .get(&key)
            .is_some_and(|s| tx.upgrade().is_some_and(|old| s.same_channel(&old)))
        {
            sockets.remove(&key);
            drop(sockets);
            let _ = events.send(match result {
                Ok(()) => json!({"type":"close"}),
                Err(message) => json!({"type":"error","message":message}),
            });
        }
    });
    Ok(())
}

#[tauri::command]
pub async fn vh_socket_write(webview: Webview, id: uuid::Uuid, data: String) -> Result<(), String> {
    let tx = SOCKETS
        .lock()
        .unwrap()
        .get(&(webview.label().into(), id))
        .cloned()
        .ok_or(CLOSED)?;
    tx.send(data).await.map_err(|_| CLOSED.into())
}

#[tauri::command]
pub fn vh_socket_close(webview: Webview, id: uuid::Uuid) {
    SOCKETS
        .lock()
        .unwrap()
        .remove(&(webview.label().into(), id));
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio_tungstenite::{
        accept_hdr_async,
        tungstenite::handshake::server::{Request, Response},
    };

    #[tokio::test]
    async fn native_transport_authenticates_only_the_handshake_and_keeps_frame_order() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = ENDPOINT.replace(
            "wss://veryhappy.dev",
            &format!("ws://{}", listener.local_addr().unwrap()),
        );
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let mut ws = accept_hdr_async(stream, |req: &Request, response: Response| {
                assert_eq!(
                    req.uri().to_string(),
                    "/v1/updates/?EIO=4&transport=websocket"
                );
                assert_eq!(req.headers()[COOKIE], "vh_edge_pass=grant");
                Ok(response)
            })
            .await
            .unwrap();
            for expected in ["first", "second"] {
                assert_eq!(
                    ws.next()
                        .await
                        .unwrap()
                        .unwrap()
                        .into_text()
                        .unwrap()
                        .as_str(),
                    expected
                );
                ws.send(Message::text(expected)).await.unwrap();
            }
            ws.close(None).await.unwrap();
        });
        let (tx, rx) = mpsc::channel(4);
        tx.send("first".to_string()).await.unwrap();
        tx.send("second".to_string()).await.unwrap();
        let (send, mut recv) = mpsc::unbounded_channel();
        let events = Channel::new(move |body| {
            let tauri::ipc::InvokeResponseBody::Json(text) = body else {
                panic!("expected JSON")
            };
            send.send(serde_json::from_str::<Value>(&text).unwrap())
                .unwrap();
            Ok(())
        });
        timeout(
            Duration::from_secs(4),
            run(
                &url,
                HeaderValue::from_static("vh_edge_pass=grant"),
                &events,
                rx,
            ),
        )
        .await
        .unwrap()
        .unwrap();
        server.await.unwrap();
        assert_eq!(recv.try_recv().unwrap(), json!({"type":"open"}));
        for expected in ["first", "second"] {
            assert_eq!(
                recv.try_recv().unwrap(),
                json!({"type":"text","data":expected})
            );
        }
    }
}
