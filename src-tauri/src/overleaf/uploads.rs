use super::{live::Live, review::Status, valid_path, Grant, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
#[cfg(not(happiest_server))]
use std::{io::Read, os::unix::fs::OpenOptionsExt, path::PathBuf};

pub const MAX_BATCH: usize = 20 * 1024 * 1024;
const MAX_FILES: usize = 20;

#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub struct Input {
    name: String,
    data: String,
}

#[cfg(not(happiest_server))]
pub(super) async fn local_inputs(paths: Vec<PathBuf>) -> Result<Vec<Input>> {
    if paths.is_empty() || paths.len() > MAX_FILES {
        return Err("Choose between 1 and 20 local files.".into());
    }
    tokio::task::spawn_blocking(move || {
        let mut remaining = MAX_BATCH;
        paths
            .into_iter()
            .map(|path| {
                let name = path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .ok_or("Invalid local filename.")?;
                let file = std::fs::OpenOptions::new()
                    .read(true)
                    .custom_flags(libc::O_NONBLOCK | libc::O_NOFOLLOW)
                    .open(&path)
                    .map_err(|_| "Could not open a dropped file.")?;
                if !file.metadata().is_ok_and(|metadata| metadata.is_file()) {
                    return Err("Upload regular files to Overleaf.".into());
                }
                let mut bytes = Vec::new();
                file.take((remaining + 1) as u64)
                    .read_to_end(&mut bytes)
                    .map_err(|_| "Could not read a dropped file.")?;
                if bytes.len() > remaining {
                    return Err("An Overleaf upload batch is limited to 20 MiB.".into());
                }
                remaining -= bytes.len();
                Ok(Input {
                    name: name.into(),
                    data: STANDARD.encode(bytes),
                })
            })
            .collect()
    })
    .await
    .map_err(|_| "Could not read the dropped files.")?
}

struct File {
    name: String,
    bytes: Vec<u8>,
    size: usize,
    hash: String,
    status: &'static str,
    temporary: Option<String>,
}

pub struct Batch {
    pub sequence: usize,
    pub revision: String,
    pub status: Status,
    pub fingerprint: [u8; 32],
    pub dismissed: bool,
    parent_path: String,
    parent_id: String,
    description: String,
    files: Vec<File>,
    error: Option<String>,
}

pub struct Prepared {
    description: String,
    files: Vec<File>,
    pub fingerprint: [u8; 32],
}

impl Prepared {
    pub fn new(parent: &str, description: String, inputs: Vec<Input>) -> Result<Self> {
        if !parent.is_empty() {
            valid_path(parent)?;
        }
        if inputs.is_empty()
            || inputs.len() > MAX_FILES
            || description.trim().is_empty()
            || description.len() > 2048
        {
            return Err("Describe the upload and choose between 1 and 20 local files.".into());
        }

        let mut names = HashSet::new();
        let mut files = Vec::with_capacity(inputs.len());
        let mut total = 0;
        let mut fingerprint = Sha256::new();
        fn field(hash: &mut Sha256, bytes: &[u8]) {
            hash.update((bytes.len() as u64).to_be_bytes());
            hash.update(bytes);
        }
        field(&mut fingerprint, parent.as_bytes());
        field(&mut fingerprint, description.as_bytes());
        for Input { name, data } in inputs {
            valid_path(&name)?;
            if name.contains('/')
                || name.trim() != name
                || name.encode_utf16().count() > 150
                || !names.insert(name.to_lowercase())
            {
                return Err("Upload names must be unique and contain no folder separators.".into());
            }
            if data.len() > (MAX_BATCH - total).div_ceil(3) * 4 {
                return Err("An Overleaf upload batch is limited to 20 MiB.".into());
            }
            let bytes = STANDARD
                .decode(data)
                .map_err(|_| "Invalid upload file data.")?;
            total += bytes.len();
            if total > MAX_BATCH {
                return Err("An Overleaf upload batch is limited to 20 MiB.".into());
            }
            let hash = Sha256::digest(&bytes);
            field(&mut fingerprint, name.as_bytes());
            field(&mut fingerprint, &hash);
            files.push(File {
                name,
                size: bytes.len(),
                bytes,
                hash: format!("{hash:x}"),
                status: "pending",
                temporary: None,
            });
        }
        Ok(Self {
            description,
            files,
            fingerprint: fingerprint.finalize().into(),
        })
    }

    pub fn size(&self) -> usize {
        self.files.iter().map(|file| file.size).sum()
    }
}

fn folder_id(live: &Live, path: &str) -> Result<String> {
    let found = if path.is_empty() {
        live.root.as_deref()
    } else {
        live.files
            .iter()
            .find(|file| file.directory && file.path == path)
            .map(|file| file.blob.as_str())
    };
    found
        .map(str::to_owned)
        .ok_or_else(|| "The Overleaf destination folder is unavailable.".into())
}

fn file_path(folder: &str, name: &str) -> String {
    if folder.is_empty() {
        name.to_owned()
    } else {
        format!("{folder}/{name}")
    }
}

fn path_exists(live: &Live, path: &str) -> bool {
    live.files
        .iter()
        .any(|file| file.path.to_lowercase() == path.to_lowercase())
}

fn temporary_name(name: &str) -> String {
    let id = uuid::Uuid::new_v4().simple();
    // Hold the extension so Overleaf still detects source and binary types.
    match name.rsplit_once('.') {
        Some((_, extension)) if !extension.is_empty() && extension.len() <= 32 => {
            format!("Happiest-pending-{id}.{extension}")
        }
        _ => format!("Happiest-pending-{id}"),
    }
}

impl Batch {
    pub async fn new(
        grant: &Grant,
        sequence: usize,
        parent_path: String,
        files: Prepared,
    ) -> Result<Self> {
        if !grant.binding.live || !grant.binding.writable {
            return Err("This Overleaf project is read-only.".into());
        }
        let live = grant.project.realtime().await?;
        if !live.writable {
            return Err("This Overleaf project is read-only.".into());
        }
        let parent_id = folder_id(&live, &parent_path)?;
        for file in &files.files {
            let path = file_path(&parent_path, &file.name);
            valid_path(&path)?;
            valid_path(&file_path(&parent_path, &temporary_name(&file.name)))?;
            if path_exists(&live, &path) {
                return Err(format!(
                    "Overleaf already contains {path}. Choose a different filename."
                ));
            }
        }
        grant.check()?;
        Ok(Self {
            sequence,
            revision: uuid::Uuid::new_v4().to_string(),
            status: Status::Pending,
            fingerprint: files.fingerprint,
            dismissed: false,
            parent_path,
            parent_id,
            description: files.description,
            files: files.files,
            error: None,
        })
    }

    pub fn size(&self) -> usize {
        self.files.iter().map(|file| file.bytes.len()).sum()
    }

    pub fn view(&self, id: &str, author: &str) -> Value {
        let files: Vec<_> = self
            .files
            .iter()
            .map(|file| {
                json!({
                    "name":file.name,"size":file.size,"sha256":file.hash,"status":file.status,"temporary":file.temporary
                })
            })
            .collect();
        json!({"id":id,"author":author,"revision":self.revision,"status":self.status,
            "kind":"upload","dismissed":self.dismissed,"description":self.description,"path": if self.parent_path.is_empty() { "/" } else { &self.parent_path },"files":files,"error":self.error})
    }

    pub fn reject(&mut self) {
        self.status = Status::Rejected;
        for file in &mut self.files {
            file.bytes = Vec::new();
            file.status = "rejected";
        }
    }

    pub fn dismiss(&mut self) {
        self.dismissed = true;
        self.clear_remaining();
    }

    pub async fn approve(&mut self, grant: &Grant) -> Result<()> {
        let project = &grant.project;
        let (user, csrf) = project.web.identity().await?;
        if user != project.user {
            return Err("The connected Overleaf account changed.".into());
        }
        let fresh = Live::connect(&project.web, &project.id, &project.user).await?;
        if !fresh.writable {
            return Err("This Overleaf project is read-only.".into());
        }
        if folder_id(&fresh, &self.parent_path).ok().as_ref() != Some(&self.parent_id) {
            self.status = Status::Conflicted;
            self.error =
                Some("The upload destination changed. Submit a new upload proposal.".into());
            return Ok(());
        }
        if let Some(conflict) = self
            .files
            .iter()
            .find(|file| path_exists(&fresh, &file_path(&self.parent_path, &file.name)))
        {
            self.status = Status::Conflicted;
            self.error = Some(format!(
                "Overleaf already contains {}. Choose a different filename.",
                conflict.name
            ));
            return Ok(());
        }
        self.transfer(grant, &csrf).await
    }

    pub(super) async fn transfer(&mut self, grant: &Grant, csrf: &str) -> Result<()> {
        let project = &grant.project;
        grant.check()?;
        // The upload API can overwrite by name. Use a unique temporary
        // name inside the requested folder, then let Overleaf atomically
        // reject a conflicting final name during rename.
        self.status = Status::Unconfirmed;
        let mut failure = None;
        for file in &mut self.files {
            if let Err(error) = grant.check() {
                failure = Some(error);
                break;
            }
            let temporary = temporary_name(&file.name);
            file.temporary = Some(temporary.clone());
            file.status = "unconfirmed";
            let uploaded = project
                .web
                .upload_file(
                    &project.id,
                    &self.parent_id,
                    &temporary,
                    std::mem::take(&mut file.bytes),
                    csrf,
                )
                .await;
            let result = match uploaded {
                Ok(entity) => match grant.check() {
                    Ok(()) => {
                        project
                            .web
                            .rename_upload(&project.id, entity, &file.name, csrf)
                            .await
                    }
                    Err(error) => Err(error),
                },
                Err(error) => Err(error),
            };
            match result {
                Ok(()) => {
                    file.status = "applied";
                    file.temporary = None;
                }
                Err(error) => {
                    failure = Some(error);
                    break;
                }
            }
        }
        if let Some(error) = failure {
            self.error = Some(error);
            self.clear_remaining();
        } else {
            self.status = Status::Applied;
        }
        // Structure events normally reconnect the socket; invalidate the
        // cached catalog explicitly so the next tree read sees the new filenames.
        project.realtime.lock().await.socket = None;
        Ok(())
    }

    fn clear_remaining(&mut self) {
        for file in &mut self.files {
            if file.status == "pending" {
                file.status = "skipped";
            }
            file.bytes = Vec::new();
        }
    }
}
