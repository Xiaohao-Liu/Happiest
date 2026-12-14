use super::{valid_id, valid_path, FileEntry, Grant, Result, MAX_FILE};
use futures_util::{SinkExt, StreamExt};
use serde::Serialize;
use serde_json::{json, Value};
use std::{collections::HashMap, sync::Arc, time::Duration};
use tokio::{
    net::TcpStream,
    sync::{mpsc, oneshot},
    time::timeout,
};
use tokio_tungstenite::{
    connect_async_with_config,
    tungstenite::{client::IntoClientRequest, protocol::WebSocketConfig, Message},
    MaybeTlsStream, WebSocketStream,
};

type Wire = WebSocketStream<MaybeTlsStream<TcpStream>>;
const WAIT: Duration = Duration::from_secs(8);
const MAX_DOCUMENTS: usize = 10;

#[derive(Clone)]
pub struct Live {
    tx: mpsc::Sender<Request>,
    pub files: Arc<Vec<FileEntry>>,
    pub writable: bool,
    pub root: Option<String>,
}

#[derive(Serialize, Clone)]
pub struct Cursor {
    id: String,
    name: String,
    row: usize,
    column: usize,
}

#[derive(Clone)]
struct Entry {
    path: String,
    doc: Option<String>,
    id: String,
    directory: bool,
    incomplete: bool,
}

#[derive(Clone, Debug)]
struct Document {
    text: String,
    version: u64,
    history: bool,
    restricted: bool,
}

impl Document {
    fn revision(&self, id: &str) -> String {
        format!("live:{id}:{}", self.version)
    }
}

#[derive(Clone)]
pub struct Patch {
    pub range: std::ops::Range<usize>,
    pub text: String,
}

pub fn patch_text(before: &str, patches: &[Patch]) -> Result<String> {
    let mut result = String::new();
    let mut cursor = 0;
    for patch in patches {
        let gap = before
            .get(cursor..patch.range.start)
            .ok_or("Invalid Overleaf change ranges.")?;
        before
            .get(patch.range.clone())
            .ok_or("Invalid Overleaf change ranges.")?;
        result.push_str(gap);
        result.push_str(&patch.text);
        cursor = patch.range.end;
    }
    result.push_str(&before[cursor..]);
    if result.len() > MAX_FILE {
        return Err("Overleaf document exceeds the editor size limit.".into());
    }
    Ok(result)
}

#[derive(Clone)]
pub enum Operation {
    Read {
        path: String,
        known: Option<String>,
    },
    Write {
        path: String,
        base: String,
        text: String,
    },
    ReviewRead {
        path: String,
    },
    ReviewWrite {
        path: String,
        base: String,
        patches: Vec<Patch>,
    },
    Cursor {
        path: String,
        row: usize,
        column: usize,
    },
}

struct Request {
    grant: Grant,
    operation: Operation,
    reply: oneshot::Sender<Result<Value>>,
}

#[derive(Debug, PartialEq)]
enum Frame {
    Heartbeat,
    Event(String, Vec<Value>),
    Ack(u64, Vec<Value>),
    Ignore,
}

fn frame(text: &str) -> Result<Frame> {
    if text == "2::" {
        return Ok(Frame::Heartbeat);
    }
    if text.starts_with("0::") || text.starts_with("7::") {
        return Err("Overleaf realtime disconnected.".into());
    }
    if let Some(text) = text.strip_prefix("5:::") {
        let value: Value =
            serde_json::from_str(text).map_err(|_| "Invalid Overleaf realtime event.")?;
        if let (Some(name), Some(args)) = (value["name"].as_str(), value["args"].as_array()) {
            return Ok(Frame::Event(name.to_owned(), args.clone()));
        }
    }
    if let Some(text) = text.strip_prefix("6:::") {
        let (id, args) = text.split_once('+').unwrap_or((text, "[]"));
        let id = id
            .parse()
            .map_err(|_| "Invalid Overleaf acknowledgement.")?;
        let args = serde_json::from_str(args).map_err(|_| "Invalid Overleaf acknowledgement.")?;
        return Ok(Frame::Ack(id, args));
    }
    Ok(Frame::Ignore)
}

// Socket.IO 0.9 counts JSON UTF-16 code units in some transports. ASCII on
// the wire lets the legacy framing and the JSON decoder agree for CJK/emoji.
fn ascii(value: &Value) -> String {
    use std::fmt::Write;
    let raw = value.to_string();
    let mut escaped = String::with_capacity(raw.len());
    for character in raw.chars() {
        if character.is_ascii() {
            escaped.push(character);
        } else {
            let mut encoded = [0; 2];
            for unit in character.encode_utf16(&mut encoded) {
                let _ = write!(escaped, "\\u{unit:04x}");
            }
        }
    }
    escaped
}

fn catalog(project: &Value) -> Result<Vec<Entry>> {
    fn recurse(folder: &Value, parent: &str, result: &mut Vec<Entry>) -> Result<bool> {
        let mut complete = true;
        for (kind, directory, document) in [
            ("folders", true, false),
            ("docs", false, true),
            ("fileRefs", false, false),
        ] {
            let Some(items) = folder[kind].as_array() else {
                complete &= folder[kind].is_null();
                continue;
            };
            for item in items {
                let (Some(name), Some(id)) = (
                    item["name"].as_str(),
                    item["_id"].as_str().filter(|id| valid_id(id)),
                ) else {
                    complete = false;
                    continue;
                };
                if name.contains('/') {
                    complete = false;
                    continue;
                }
                let path = format!("{parent}{name}");
                if valid_path(&path).is_err() {
                    complete = false;
                    continue;
                }
                if result.len() >= 2500 {
                    return Err("Overleaf realtime project has too many files.".into());
                }
                let index = result.len();
                result.push(Entry {
                    path: path.clone(),
                    doc: document.then(|| id.to_owned()),
                    id: id.into(),
                    directory,
                    incomplete: false,
                });
                if directory {
                    let subtree_complete = recurse(item, &format!("{path}/"), result)?;
                    result[index].incomplete = !subtree_complete;
                    complete &= subtree_complete;
                }
            }
        }
        Ok(complete)
    }
    let roots = project["rootFolder"]
        .as_array()
        .ok_or("Overleaf did not return a realtime file tree.")?;
    let mut entries = Vec::new();
    for root in roots {
        recurse(root, "", &mut entries)?;
    }
    Ok(entries)
}

fn doc_from_ack(args: &[Value]) -> Result<Document> {
    let source = args
        .get(1)
        .ok_or("Overleaf did not return document text.")?;
    let version = args
        .get(2)
        .and_then(Value::as_u64)
        .ok_or("Overleaf did not return a document version.")?;
    let history = source.is_object();
    let has_changes = |value: &Value| match value {
        Value::Null => false,
        Value::Array(changes) => !changes.is_empty(),
        Value::Object(changes) => !changes.is_empty(),
        _ => true,
    };
    let restricted = if history {
        has_changes(&source["trackedChanges"])
    } else {
        args.get(4)
            .is_some_and(|ranges| has_changes(&ranges["changes"]))
    };
    let text = if history {
        source["content"]
            .as_str()
            .ok_or("Invalid Overleaf History OT document.")?
            .to_owned()
    } else {
        let lines = source
            .as_array()
            .ok_or("Invalid Overleaf ShareJS document.")?;
        let mut text = String::new();
        for (index, line) in lines.iter().enumerate() {
            if index > 0 {
                text.push('\n');
            }
            let line = line.as_str().ok_or("Invalid Overleaf source line.")?;
            let packed = line
                .chars()
                .map(|character| u8::try_from(character as u32))
                .collect::<std::result::Result<Vec<_>, _>>();
            match packed.ok().and_then(|bytes| String::from_utf8(bytes).ok()) {
                Some(decoded) => text.push_str(&decoded),
                None => text.push_str(line),
            }
            if text.len() > MAX_FILE {
                return Err("Overleaf document exceeds the editor size limit.".into());
            }
        }
        text
    };
    if text.len() > MAX_FILE {
        return Err("Overleaf document exceeds the editor size limit.".into());
    }
    Ok(Document {
        text,
        version,
        history,
        restricted,
    })
}

fn units(text: &str) -> usize {
    text.encode_utf16().count()
}

fn byte_offset(text: &str, offset: usize) -> Result<usize> {
    let mut position = 0;
    for (byte, character) in text.char_indices() {
        if position == offset {
            return Ok(byte);
        }
        position += character.len_utf16();
        if position > offset {
            break;
        }
    }
    if position == offset && units(text) == offset {
        Ok(text.len())
    } else {
        Err("Invalid UTF-16 position in Overleaf update.".into())
    }
}

fn common_edges(before: &str, after: &str) -> (usize, usize) {
    let bytes_before = before.as_bytes();
    let bytes_after = after.as_bytes();
    let mut start = bytes_before
        .iter()
        .zip(bytes_after)
        .take_while(|(left, right)| left == right)
        .count();
    while !before.is_char_boundary(start) || !after.is_char_boundary(start) {
        start -= 1;
    }
    let mut tail = bytes_before[start..]
        .iter()
        .rev()
        .zip(bytes_after[start..].iter().rev())
        .take_while(|(left, right)| left == right)
        .count();
    while !before.is_char_boundary(before.len() - tail)
        || !after.is_char_boundary(after.len() - tail)
    {
        tail -= 1;
    }
    (start, tail)
}

fn operation(before: &str, after: &str, history: bool) -> Value {
    patch_operation(
        before,
        &[Patch {
            range: 0..before.len(),
            text: after.to_owned(),
        }],
        history,
    )
}

fn patch_operation(before: &str, patches: &[Patch], history: bool) -> Value {
    let mut op = Vec::new();
    let (mut cursor, mut position) = (0, 0);
    for patch in patches {
        let original = &before[patch.range.clone()];
        let (head, tail) = common_edges(original, &patch.text);
        let start = patch.range.start + head;
        let end = patch.range.end - tail;
        let old = &before[start..end];
        let inserted = &patch.text[head..patch.text.len() - tail];
        let gap = units(&before[cursor..start]);
        if history {
            if gap > 0 {
                op.push(json!(gap));
            }
            if !inserted.is_empty() {
                op.push(json!(inserted));
            }
            if !old.is_empty() {
                op.push(json!(-(units(old) as i64)));
            }
        } else {
            position += gap;
            if !old.is_empty() {
                op.push(json!({"p":position, "d":old}));
            }
            if !inserted.is_empty() {
                op.push(json!({"p":position, "i":inserted}));
            }
            position += units(inserted);
        }
        cursor = end;
    }
    if history {
        let rest = units(&before[cursor..]);
        if rest > 0 {
            op.push(json!(rest));
        }
        json!([{ "textOperation": op }])
    } else {
        json!(op)
    }
}

fn apply(document: &Document, operations: &[Value]) -> Result<String> {
    let error = "Overleaf changed the document. Reopen the current version.";
    if document.history {
        let mut text = String::new();
        let mut index: usize = 0;
        let input: Vec<u16> = document.text.encode_utf16().collect();
        let components = operations
            .first()
            .and_then(|op| op["textOperation"].as_array())
            .ok_or(error)?;
        if operations.len() != 1 {
            return Err(error.into());
        }
        for op in components {
            if let Some(change) = op.as_i64() {
                let count = usize::try_from(change.unsigned_abs()).map_err(|_| error)?;
                let source = input
                    .get(index..index.checked_add(count).ok_or(error)?)
                    .ok_or(error)?;
                if change > 0 {
                    text.push_str(&String::from_utf16(source).map_err(|_| error)?);
                }
                index += count;
            } else if let Some(insert) = op.as_str() {
                text.push_str(insert);
            } else {
                return Err(error.into());
            }
        }
        if index != input.len() || text.len() > MAX_FILE {
            return Err(error.into());
        }
        return Ok(text);
    }
    let mut text = document.text.clone();
    for op in operations {
        let position = op["p"]
            .as_u64()
            .and_then(|index| usize::try_from(index).ok())
            .ok_or(error)?;
        let start = byte_offset(&text, position)?;
        if let Some(deleted) = op["d"].as_str() {
            if !text[start..].starts_with(deleted) {
                return Err(error.into());
            }
            text.replace_range(start..start + deleted.len(), "");
        } else if let Some(inserted) = op["i"].as_str() {
            text.insert_str(start, inserted);
        } else if op.get("c").is_none() {
            return Err(error.into());
        }
        if text.len() > MAX_FILE {
            return Err(error.into());
        }
    }
    Ok(text)
}

struct Peer {
    wire: Wire,
    sequence: u64,
    entries: Vec<Entry>,
    docs: HashMap<String, Document>,
    cursors: HashMap<String, (String, Cursor, std::time::Instant)>,
    writable: bool,
    blocked: bool,
    public_id: String,
}

impl Live {
    pub async fn connect(web: &super::online::Web, project: &str, user: &str) -> Result<Self> {
        let (address, origin, cookie) = web.realtime_ticket(project).await?;
        let mut request = address
            .into_client_request()
            .map_err(|_| "Invalid Overleaf realtime address.")?;
        request.headers_mut().insert(
            "origin",
            origin.parse().map_err(|_| "Invalid Overleaf origin.")?,
        );
        request.headers_mut().insert("cookie", cookie);
        let config = WebSocketConfig::default()
            .max_message_size(Some(MAX_FILE * 5))
            .max_frame_size(Some(MAX_FILE * 5));
        let (wire, _) = timeout(WAIT, connect_async_with_config(request, Some(config), true))
            .await
            .map_err(|_| "Overleaf realtime connection timed out.")?
            .map_err(|_| "Overleaf realtime handshake failed.")?;
        Self::start(wire, project, user).await
    }

    async fn start(wire: Wire, project: &str, user: &str) -> Result<Self> {
        let mut peer = Peer {
            wire,
            sequence: 0,
            entries: Vec::new(),
            docs: HashMap::new(),
            cursors: HashMap::new(),
            writable: false,
            blocked: false,
            public_id: String::new(),
        };
        let data = timeout(WAIT, async {
            loop {
                if let Frame::Event(name, args) = peer.receive().await? {
                    if name == "joinProjectResponse" {
                        return args
                            .into_iter()
                            .next()
                            .ok_or_else(|| "Missing Overleaf project response.".to_owned());
                    }
                    peer.event(&name, &args)?;
                }
            }
        })
        .await
        .map_err(|_| "Overleaf realtime project did not respond.")??;
        if data["project"]["_id"]
            .as_str()
            .is_some_and(|id| id != project)
        {
            return Err("Overleaf returned another project.".into());
        }
        let root = data["project"]["rootFolder"][0]["_id"]
            .as_str()
            .filter(|id| valid_id(id))
            .map(str::to_owned);
        peer.entries = catalog(&data["project"])?;
        peer.public_id = data["publicId"].as_str().unwrap_or_default().to_owned();
        peer.writable = matches!(
            data["permissionsLevel"].as_str(),
            Some("owner" | "readAndWrite")
        );
        let tracking = &data["project"]["trackChangesState"];
        peer.blocked =
            tracking.as_bool().unwrap_or(false) || tracking[user].as_bool().unwrap_or(false);
        let files = Arc::new(
            peer.entries
                .iter()
                .map(|entry| FileEntry {
                    path: entry.path.clone(),
                    text: entry.doc.is_some(),
                    directory: entry.directory,
                    blob: entry.id.clone(),
                    incomplete: entry.incomplete,
                })
                .collect(),
        );
        let writable = peer.writable && !peer.blocked;
        let (tx, rx) = mpsc::channel(16);
        tokio::spawn(peer.run(rx));
        Ok(Self {
            tx,
            files,
            writable,
            root,
        })
    }

    pub fn closed(&self) -> bool {
        self.tx.is_closed()
    }

    pub async fn request(&self, grant: &Grant, operation: Operation) -> Result<Value> {
        grant.check()?;
        let (reply, receiver) = oneshot::channel();
        self.tx
            .send(Request {
                grant: grant.clone(),
                operation,
                reply,
            })
            .await
            .map_err(|_| "Overleaf realtime closed. Reopen the file to retry.")?;
        receiver.await.map_err(|_| {
            "Overleaf realtime closed. Reopen the file to check the latest version.".to_owned()
        })?
    }
}

impl Peer {
    async fn send(&mut self, packet: String) -> Result<()> {
        timeout(WAIT, self.wire.send(Message::Text(packet.into())))
            .await
            .map_err(|_| "Overleaf realtime send timed out.")?
            .map_err(|_| "Overleaf realtime send failed.".into())
    }

    async fn receive(&mut self) -> Result<Frame> {
        loop {
            match self.wire.next().await {
                Some(Ok(Message::Text(value))) => match frame(&value)? {
                    Frame::Heartbeat => {
                        self.send("2::".into()).await?;
                        return Ok(Frame::Heartbeat);
                    }
                    frame => return Ok(frame),
                },
                Some(Ok(Message::Ping(payload))) => {
                    self.wire
                        .send(Message::Pong(payload))
                        .await
                        .map_err(|_| "Overleaf realtime disconnected.")?;
                }
                Some(Ok(Message::Pong(_))) => {}
                _ => return Err("Overleaf realtime disconnected.".into()),
            }
        }
    }

    fn event(&mut self, name: &str, args: &[Value]) -> Result<()> {
        let Some(value) = args.first() else {
            return Ok(());
        };
        match name {
            "connectionRejected" | "forceDisconnect" | "otUpdateError" => Err("Overleaf interrupted the realtime session. Reopen the file to check its current version.".into()),
            "reciveNewDoc" | "reciveNewFile" | "reciveNewFolder" | "reciveEntityRename" | "reciveEntityMove" | "removeEntity" | "updateTrackChangesState" | "track-changes-state" => Err("Overleaf changed the project structure. Refreshing the live connection is required.".into()),
            "otUpdateApplied" => {
                let Some(id) = value["doc"].as_str() else { return Ok(()); };
                let Some(document) = self.docs.get_mut(id) else { return Ok(()); };
                let version = value["v"].as_u64();
                if version.is_some_and(|version| version < document.version) { return Ok(()); }
                if version == Some(document.version) {
                    if let Some(ops) = value["op"].as_array() {
                        if let Ok(text) = apply(document, ops) {
                            document.text = text;
                            document.version += 1;
                            // Do not guess what a new tracking/review operation did to ranges.
                            if value["meta"].get("tc").is_some() { document.restricted = true; }
                            return Ok(());
                        }
                    }
                }
                self.docs.remove(id);
                Ok(())
            }
            "clientTracking.clientUpdated" => { self.update_user(value); Ok(()) }
            "clientTracking.clientDisconnected" => {
                if let Some(id) = value.as_str() { self.cursors.remove(id); }
                Ok(())
            }
            _ => Ok(()),
        }
    }

    fn update_user(&mut self, value: &Value) {
        let id = value["id"].as_str().or_else(|| value["client_id"].as_str());
        let position = value.get("cursorData").unwrap_or(value);
        let Some(id) = id.filter(|id| *id != self.public_id) else {
            return;
        };
        let Some(doc) = position["doc_id"].as_str() else {
            self.cursors.remove(id);
            return;
        };
        let (Some(row), Some(column)) = (position["row"].as_u64(), position["column"].as_u64())
        else {
            return;
        };
        if self.cursors.len() >= 128 && !self.cursors.contains_key(id) {
            return;
        }
        let name = value["name"]
            .as_str()
            .or_else(|| value["first_name"].as_str())
            .unwrap_or("Overleaf");
        self.cursors.insert(
            id.to_owned(),
            (
                doc.to_owned(),
                Cursor {
                    id: id.into(),
                    name: name.chars().take(48).collect(),
                    row: row as usize,
                    column: column as usize,
                },
                std::time::Instant::now(),
            ),
        );
    }

    async fn request(&mut self, name: &str, args: Value) -> Result<Vec<Value>> {
        self.sequence += 1;
        let id = self.sequence;
        self.send(format!(
            "5:{id}+::{}",
            ascii(&json!({"name":name,"args":args}))
        ))
        .await?;
        timeout(WAIT, async {
            loop {
                match self.receive().await? {
                    Frame::Ack(received, args) if received == id => {
                        if args
                            .first()
                            .is_some_and(|error| !error.is_null() && error != &json!(false))
                        {
                            return Err("Overleaf rejected the realtime request.".into());
                        }
                        return Ok(args);
                    }
                    Frame::Event(name, args) => self.event(&name, &args)?,
                    _ => {}
                }
            }
        })
        .await
        .map_err(|_| "Overleaf realtime acknowledgement timed out.")?
    }

    async fn open_doc(&mut self, id: &str) -> Result<Document> {
        if let Some(document) = self.docs.get(id) {
            return Ok(document.clone());
        }
        if self.docs.len() >= MAX_DOCUMENTS {
            if let Some(old) = self.docs.keys().next().cloned() {
                self.request("leaveDoc", json!([old])).await?;
                self.docs.remove(&old);
            }
        }
        let args = self
            .request(
                "joinDoc",
                json!([id, {"supportsHistoryOT":true,"encodeRanges":true}]),
            )
            .await?;
        let document = doc_from_ack(&args)?;
        self.docs.insert(id.to_owned(), document.clone());
        Ok(document)
    }

    fn view(&self, id: &str, document: Document, known: Option<&str>) -> Value {
        let version = document.revision(id);
        let cursors: Vec<_> = self
            .cursors
            .values()
            .filter(|(doc, _, at)| doc == id && at.elapsed() < Duration::from_secs(120))
            .map(|(_, cursor, _)| cursor)
            .collect();
        json!({"version":version, "text":if known == Some(version.as_str()) { None } else { Some(document.text) },
            "writable": self.writable && !self.blocked && !document.restricted, "cursors":cursors})
    }

    async fn write(
        &mut self,
        id: &str,
        base: &str,
        text: String,
        patches: Option<Vec<Patch>>,
        grant: &Grant,
    ) -> Result<Value> {
        let reviewed = patches.is_some();
        if reviewed {
            // Rejoin just before sending so a delayed collaborator event cannot
            // make the cached document look like the approved revision.
            self.docs.remove(id);
        }
        let prepare = async {
            let document = self.open_doc(id).await?;
            if !self.writable || self.blocked || document.restricted {
                return Err(
                    "This Overleaf document is read-only or uses tracked changes.".to_owned(),
                );
            }
            if !reviewed && document.text == text {
                return Ok((document, text, Value::Null));
            }
            if document.revision(id) != base {
                return if reviewed {
                    Ok((document, text, json!({"conflict":true})))
                } else {
                    Err("Overleaf source changed while editing. Your draft was kept.".into())
                };
            }
            let (text, op) = if let Some(patches) = patches {
                let text = patch_text(&document.text, &patches)?;
                (
                    text,
                    patch_operation(&document.text, &patches, document.history),
                )
            } else {
                if text.len() > MAX_FILE {
                    return Err("Overleaf document exceeds the editor size limit.".into());
                }
                let op = operation(&document.text, &text, document.history);
                (text, op)
            };
            let body = json!({"doc":id,"v":document.version,"lastV":document.version,"op":op});
            if ascii(&body).len() > 48 * 1024 {
                return Err(
                    "This change is too large for one Overleaf update. Approve a smaller change."
                        .into(),
                );
            }
            Ok((document, text, body))
        }
        .await;
        let (document, text, body) = match prepare {
            Ok(result) => result,
            Err(error) if reviewed => return Ok(json!({"refused":error})),
            Err(error) => return Err(error),
        };
        if body["conflict"] == true {
            return Ok(body);
        }
        if body.is_null() {
            return Ok(self.view(id, document, None));
        }
        let mut version_confirmed = false;
        grant.check()?;
        self.sequence += 1;
        let sequence = self.sequence;
        self.send(format!(
            "5:{sequence}+::{}",
            ascii(&json!({"name":"applyOtUpdate","args":[id,body]}))
        ))
        .await?;
        let mut acknowledged = false;
        let outcome: Result<()> = timeout(WAIT, async {
            while !acknowledged || !version_confirmed {
                match self.receive().await? {
                    Frame::Ack(received, args) if received == sequence => {
                        if args
                            .first()
                            .is_some_and(|error| !error.is_null() && error != &json!(false))
                        {
                            return Err("Overleaf refused the edit.".into());
                        }
                        acknowledged = true;
                    }
                    Frame::Event(name, args)
                        if name == "otUpdateApplied"
                            && args.first().is_some_and(|value| {
                                value["doc"] == id && value.get("op").is_none()
                            }) =>
                    {
                        version_confirmed = args[0]["v"].as_u64() == Some(document.version);
                        if !version_confirmed {
                            return Err(
                                "Overleaf applied concurrent edits. Check the latest source."
                                    .into(),
                            );
                        }
                    }
                    Frame::Event(name, args) => self.event(&name, &args)?,
                    _ => {}
                }
            }
            Ok(())
        })
        .await
        .unwrap_or_else(|_| {
            Err("Overleaf could not confirm the edit. Your draft was kept.".into())
        });
        self.docs.remove(id);
        outcome?;
        // Re-read the server copy before advancing the local baseline. An
        // transport ACK alone can precede a rejected or transformed update.
        let online = self.open_doc(id).await?;
        if online.version <= document.version || online.text != text {
            return Err("Overleaf did not confirm the exact edit. Your draft was kept.".into());
        }
        Ok(self.view(id, online, None))
    }

    async fn run(mut self, mut receiver: mpsc::Receiver<Request>) {
        if let Ok(users) = self
            .request("clientTracking.getConnectedUsers", json!([]))
            .await
        {
            if let Some(users) = users.get(1).and_then(Value::as_array) {
                for user in users {
                    self.update_user(user);
                }
            }
        }
        loop {
            tokio::select! {
                message = timeout(Duration::from_secs(55), self.receive()) => match message {
                    Ok(Ok(Frame::Event(name, args))) => if self.event(&name, &args).is_err() { break; },
                    Ok(Ok(_)) => {},
                    _ => break,
                },
                request = receiver.recv() => {
                    let Some(request) = request else { break; };
                    let result = self.handle(&request.grant, request.operation).await;
                    let result = request.grant.check().and(result);
                    let _ = request.reply.send(result);
                }
            }
        }
        let _ = timeout(Duration::from_secs(1), self.wire.close(None)).await;
    }

    async fn handle(&mut self, grant: &Grant, operation: Operation) -> Result<Value> {
        grant.check()?;
        let path = match &operation {
            Operation::Read { path, .. }
            | Operation::Write { path, .. }
            | Operation::ReviewRead { path }
            | Operation::ReviewWrite { path, .. }
            | Operation::Cursor { path, .. } => path,
        };
        valid_path(path)?;
        let id = self
            .entries
            .iter()
            .find(|entry| &entry.path == path)
            .and_then(|entry| entry.doc.as_deref())
            .ok_or("This file is not an editable Overleaf document.")?
            .to_owned();
        match operation {
            Operation::Read { known, .. } => {
                let document = self.open_doc(&id).await?;
                Ok(self.view(&id, document, known.as_deref()))
            }
            Operation::ReviewRead { .. } => {
                self.docs.remove(&id);
                let document = self.open_doc(&id).await?;
                Ok(self.view(&id, document, None))
            }
            Operation::Write { base, text, .. } => self.write(&id, &base, text, None, grant).await,
            Operation::ReviewWrite { base, patches, .. } => {
                self.write(&id, &base, String::new(), Some(patches), grant)
                    .await
            }
            Operation::Cursor { row, column, .. } => {
                self.send(format!("5:::{}", ascii(&json!({"name":"clientTracking.updatePosition","args":[{"doc_id":id,"row":row,"column":column}]})))).await?;
                Ok(Value::Null)
            }
        }
    }
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use tokio::net::TcpListener;
    use tokio_tungstenite::accept_async;

    use std::sync::Mutex;

    pub(in crate::overleaf) struct ReviewFixture {
        pub text: String,
        pub version: u64,
        pub writes: usize,
        pub uncertain: bool,
    }

    pub(in crate::overleaf) async fn review_socket(
        text: &str,
    ) -> (Live, Arc<Mutex<ReviewFixture>>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("ws://{}", listener.local_addr().unwrap());
        let fixture = Arc::new(Mutex::new(ReviewFixture {
            text: text.into(),
            version: 1,
            writes: 0,
            uncertain: false,
        }));
        let remote = fixture.clone();
        tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let mut wire = accept_async(stream).await.unwrap();
            let event = |name: &str, args: Value| {
                Message::Text(format!("5:::{}", ascii(&json!({ "name":name, "args":args }))).into())
            };
            wire.send(event("joinProjectResponse", json!([{"permissionsLevel":"owner",
                "project":{"_id":"paper","rootFolder":[{"_id":"root-fixture","docs":[{"_id":"source","name":"main.tex"}],"fileRefs":[{"_id":"blocked","name":"blocked.pdf"},{"_id":"spare","name":"spare.png"}],"folders":[{"_id":"assets-id","name":"assets"}]}]}}]))).await.unwrap();
            while let Some(Ok(Message::Text(packet))) = wire.next().await {
                let fields: Vec<_> = packet.splitn(4, ':').collect();
                let id = fields[1].trim_end_matches('+');
                let request: Value = serde_json::from_str(fields[3]).unwrap();
                let ack = |args: Value| Message::Text(format!("6:::{id}+{}", ascii(&args)).into());
                match request["name"].as_str() {
                    Some("clientTracking.getConnectedUsers") => {
                        wire.send(ack(json!([null, []]))).await.unwrap()
                    }
                    Some("joinDoc") => {
                        let document = {
                            let state = remote.lock().unwrap();
                            let lines: Vec<_> = state
                                .text
                                .split('\n')
                                .map(|line| {
                                    line.as_bytes()
                                        .iter()
                                        .map(|&byte| char::from(byte))
                                        .collect::<String>()
                                })
                                .collect();
                            json!([null, lines, state.version])
                        };
                        wire.send(ack(document)).await.unwrap();
                    }
                    Some("applyOtUpdate") => {
                        let (v, uncertain) = {
                            let mut state = remote.lock().unwrap();
                            let update = &request["args"][1];
                            assert_eq!(
                                update["v"], state.version,
                                "stale write reached the server"
                            );
                            let document = Document {
                                text: state.text.clone(),
                                version: state.version,
                                history: false,
                                restricted: false,
                            };
                            state.text =
                                apply(&document, update["op"].as_array().unwrap()).unwrap();
                            state.version += 1;
                            state.writes += 1;
                            (document.version, state.uncertain)
                        };
                        wire.send(ack(json!([]))).await.unwrap();
                        wire.send(event(
                            "otUpdateApplied",
                            json!([{"doc":"source","v":if uncertain {v+1} else {v}}]),
                        ))
                        .await
                        .unwrap();
                    }
                    name => panic!("unexpected realtime fixture request: {name:?}"),
                }
            }
        });
        let (wire, _) = connect_async_with_config(address, None, false)
            .await
            .unwrap();
        (
            Live::start(wire, "paper", "fixture").await.unwrap(),
            fixture,
        )
    }

    #[test]
    fn sharejs_and_history_edits_preserve_utf16_positions() {
        let before = "序😀foo\nend";
        let after = "序😀中文\nend";
        for history in [false, true] {
            let document = Document {
                text: before.into(),
                version: 6,
                history,
                restricted: false,
            };
            let changes = operation(before, after, history);
            assert_eq!(
                apply(&document, changes.as_array().unwrap()).unwrap(),
                after
            );
            if !history {
                assert_eq!(changes, json!([{"p":3,"d":"foo"},{"p":3,"i":"中文"}]));
            }
        }
        assert!(byte_offset(before, 2).is_err());
        assert!(ascii(&json!(after)).is_ascii());
        assert_eq!(
            serde_json::from_str::<Value>(&ascii(&json!(after))).unwrap(),
            json!(after)
        );
        assert_eq!(
            doc_from_ack(&[Value::Null, json!(["Ã©"]), json!(4)])
                .unwrap()
                .text,
            "é"
        );
    }

    #[test]
    fn reviewed_patch_leaves_unselected_text_between_utf16_edits_intact() {
        let text = "😀首段\n\nBetween edits\n\n最后一段";
        let last = text.find("最后一段").unwrap();
        let patches = [
            Patch {
                range: 0.."😀首段".len(),
                text: "😀第一段".into(),
            },
            Patch {
                range: last..text.len(),
                text: "尾段".into(),
            },
        ];
        for history in [false, true] {
            let document = Document {
                text: text.into(),
                version: 6,
                history,
                restricted: false,
            };
            let operation = patch_operation(text, &patches, history);
            let result = apply(&document, operation.as_array().unwrap()).unwrap();
            assert_eq!(result, "😀第一段\n\nBetween edits\n\n尾段");
            assert!(!operation.to_string().contains("Between edits"));
        }
    }

    #[tokio::test]
    async fn websocket_tracks_collaborators_verifies_writes_and_rejects_stale_edits() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("ws://{}", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let mut wire = accept_async(stream).await.unwrap();
            let event = |name: &str, args: Value| {
                Message::Text(format!("5:::{}", json!({"name":name,"args":args})).into())
            };
            wire.send(event("joinProjectResponse", json!([{"publicId":"your-id","permissionsLevel":"owner",
                "project":{"_id":"fixture","rootFolder":[{"folders":[{"_id":"empty","name":"empty"}],
                    "docs":[{"_id":"source","name":"main.tex"}]}]}}]))).await.unwrap();
            let mut document = "abc".to_owned();
            let mut version = 8;
            let mut writes = 0;
            while let Some(Ok(Message::Text(packet))) = wire.next().await {
                let fields: Vec<_> = packet.splitn(4, ':').collect();
                if fields.first() != Some(&"5") {
                    continue;
                }
                let request: Value = serde_json::from_str(fields[3]).unwrap();
                let ack = |body: Value| {
                    Message::Text(format!("6:::{}+{body}", fields[1].trim_end_matches('+')).into())
                };
                match request["name"].as_str() {
                    Some("clientTracking.getConnectedUsers") => wire.send(ack(json!([null,[{
                        "client_id":"coworker", "first_name":"Ada", "cursorData":{"doc_id":"source","row":0,"column":2}
                    }]]))).await.unwrap(),
                    Some("joinDoc") => wire.send(ack(json!([null,[document],version,[],{}]))).await.unwrap(),
                    Some("applyOtUpdate") => {
                        writes += 1;
                        assert_eq!(writes, 1);
                        let update = &request["args"][1];
                        assert_eq!(update["v"], version);
                        assert_eq!(update["op"], json!([{"p":1,"d":"b"},{"p":1,"i":"X"}]));
                        wire.send(ack(json!([]))).await.unwrap();
                        wire.send(event("otUpdateApplied", json!([{"doc":"source","v":version}]))).await.unwrap();
                        document = "aXc".into();
                        version += 1;
                    }
                    Some("clientTracking.updatePosition") => {
                        assert_eq!(request["args"][0], json!({"doc_id":"source","row":0,"column":1}));
                        wire.send(event("clientTracking.clientUpdated", json!([{
                            "id":"coworker","name":"Ada","doc_id":"source","row":0,"column":0
                        }]))).await.unwrap();
                        wire.send(event("otUpdateApplied", json!([{"doc":"source","v":version,
                            "op":[{"p":3,"i":"!"}],"meta":{"source":"coworker"}}]))).await.unwrap();
                        document.push('!');
                        version += 1;
                    }
                    other => panic!("Unexpected request {other:?}"),
                }
            }
            assert_eq!(document, "aXc!");
        });
        let (wire, _) = connect_async_with_config(address, None, false)
            .await
            .unwrap();
        let live = Live::start(wire, "fixture", "owner").await.unwrap();
        assert!(live.writable);
        assert!(live
            .files
            .iter()
            .any(|entry| entry.path == "empty" && entry.directory));
        let grant = super::super::tests::grant();
        let path = "main.tex".to_owned();
        let first = live
            .request(
                &grant,
                Operation::Read {
                    path: path.clone(),
                    known: None,
                },
            )
            .await
            .unwrap();
        assert_eq!(first["cursors"][0]["name"], "Ada");
        assert_eq!(first["text"], "abc");
        let written = live
            .request(
                &grant,
                Operation::Write {
                    path: path.clone(),
                    base: "live:source:8".into(),
                    text: "aXc".into(),
                },
            )
            .await
            .unwrap();
        assert_eq!(written["text"], "aXc");
        live.request(
            &grant,
            Operation::Cursor {
                path: path.clone(),
                row: 0,
                column: 1,
            },
        )
        .await
        .unwrap();
        let latest = timeout(Duration::from_secs(2), async {
            loop {
                let view = live
                    .request(
                        &grant,
                        Operation::Read {
                            path: path.clone(),
                            known: None,
                        },
                    )
                    .await
                    .unwrap();
                if view["text"] == "aXc!" {
                    return view;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .unwrap();
        assert_eq!(latest["cursors"][0]["column"], 0);
        assert!(live
            .request(
                &grant,
                Operation::Write {
                    path: path.clone(),
                    base: "live:source:8".into(),
                    text: "unsafe stale text".into()
                }
            )
            .await
            .is_err());
        assert!(live
            .request(
                &grant,
                Operation::Read {
                    path: "unrelated.tex".into(),
                    known: None
                }
            )
            .await
            .is_err());
        grant
            .open
            .store(false, std::sync::atomic::Ordering::Release);
        assert!(live
            .request(&grant, Operation::Read { path, known: None })
            .await
            .is_err());
        drop(live);
        timeout(Duration::from_secs(2), server)
            .await
            .unwrap()
            .unwrap();
    }
}
