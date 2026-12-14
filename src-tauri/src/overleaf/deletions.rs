use super::{live::Live, review::Status, valid_path, FileEntry, Grant, Result};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeSet;

#[derive(PartialEq, Eq, PartialOrd, Ord)]
struct Entity {
    path: String,
    id: String,
    kind: &'static str,
}

impl From<&FileEntry> for Entity {
    fn from(entry: &FileEntry) -> Self {
        Self {
            path: entry.path.clone(),
            id: entry.blob.clone(),
            kind: if entry.directory {
                "folder"
            } else if entry.text {
                "doc"
            } else {
                "file"
            },
        }
    }
}

struct Target {
    entity: Entity,
    descendants: Vec<Entity>,
}

impl Target {
    fn from_tree(files: &[FileEntry], path: &str, allow_folder: bool) -> Result<Self> {
        let entry = files
            .iter()
            .find(|entry| entry.path == path)
            .ok_or("The Overleaf deletion target is unavailable.")?;
        if entry.directory && !allow_folder {
            return Err("Agents can propose deleting files. Delete a folder from Happiest.".into());
        }
        if entry.incomplete {
            return Err("Happiest cannot verify every item in this Overleaf folder.".into());
        }
        let prefix = format!("{path}/");
        let mut descendants: Vec<Entity> = if entry.directory {
            files
                .iter()
                .filter(|child| child.path.starts_with(&prefix))
                .map(Entity::from)
                .collect()
        } else {
            Vec::new()
        };
        descendants.sort();
        Ok(Self {
            entity: entry.into(),
            descendants,
        })
    }
}

#[derive(Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(super) struct Input {
    pub(super) path: String,
    pub(super) description: String,
}

impl Input {
    pub(super) fn validate(inputs: &[Self]) -> Result<()> {
        if !(1..=20).contains(&inputs.len()) {
            return Err("Choose between 1 and 20 Overleaf deletion targets.".into());
        }
        let mut paths = BTreeSet::new();
        for input in inputs {
            valid_path(&input.path)?;
            if input.description.trim().is_empty() || input.description.len() > 2048 {
                return Err("Give a deletion reason for each Overleaf file.".into());
            }
            if !paths.insert(&input.path) {
                return Err(
                    "Each Overleaf file can appear only once in a deletion request.".into(),
                );
            }
        }
        Ok(())
    }
}

struct Item {
    input: Input,
    target: Target,
    outcome: Option<Status>,
}

pub(super) struct Deletion {
    pub(super) sequence: usize,
    pub(super) revision: String,
    pub(super) status: Status,
    pub(super) dismissed: bool,
    items: Vec<Item>,
    contents: [u8; 32],
    error: Option<String>,
}

impl Deletion {
    pub(super) async fn new(
        grant: &Grant,
        sequence: usize,
        inputs: Vec<Input>,
        allow_folder: bool,
    ) -> Result<Self> {
        if !grant.binding.live || !grant.binding.writable {
            return Err("This Overleaf project is read-only.".into());
        }
        let live = grant.project.realtime().await?;
        if !live.writable {
            return Err("This Overleaf project is read-only.".into());
        }
        let allow_folder = allow_folder && inputs.len() == 1;
        let items = inputs
            .into_iter()
            .map(|input| {
                let target = Target::from_tree(&live.files, &input.path, allow_folder)?;
                Ok(Item {
                    input,
                    target,
                    outcome: None,
                })
            })
            .collect::<Result<Vec<_>>>()?;
        let contents = Self::contents(&items, grant).await?;
        grant.check()?;
        Ok(Self {
            sequence,
            revision: uuid::Uuid::new_v4().to_string(),
            status: Status::Pending,
            dismissed: false,
            items,
            contents,
            error: None,
        })
    }

    async fn contents(items: &[Item], grant: &Grant) -> Result<[u8; 32]> {
        let paths: Vec<_> = items
            .iter()
            .flat_map(|item| std::iter::once(&item.target.entity).chain(&item.target.descendants))
            .filter(|entry| entry.kind != "folder")
            .map(|entry| entry.path.as_str())
            .collect();
        if paths.is_empty() {
            return Ok([0; 32]);
        }
        grant
            .project
            .with_snapshot(true, grant, |snapshot| snapshot.contents_revision(&paths))
            .await
    }

    pub(super) fn has_inputs(&self, inputs: &[Input]) -> bool {
        self.items.iter().map(|item| &item.input).eq(inputs)
    }

    pub(super) fn view(&self, id: &str, author: &str) -> Value {
        let first = &self.items[0];
        let items: Vec<_> = self
            .items
            .iter()
            .map(|item| {
                json!({
                    "path": item.input.path,
                    "description": item.input.description,
                    "directory": item.target.entity.kind == "folder",
                    "descendants": item.target.descendants.len(),
                    "status": match item.outcome {
                        Some(Status::Applied) => "applied",
                        Some(Status::Unconfirmed) => "unconfirmed",
                        _ if self.status == Status::Unconfirmed => "skipped",
                        _ if self.status == Status::Conflicted => "conflicted",
                        _ if self.status == Status::Rejected => "rejected",
                        _ => "pending",
                    },
                })
            })
            .collect();
        json!({ "id": id, "author": author, "revision": self.revision, "status": self.status,
            "kind": "delete", "description": first.input.description, "path": first.input.path,
            "directory": first.target.entity.kind == "folder", "descendants": first.target.descendants.len(),
            "dismissed": self.dismissed, "deletions": items, "error": self.error })
    }

    fn matches(&self, files: &[FileEntry]) -> bool {
        self.items.iter().all(|item| {
            Target::from_tree(files, &item.input.path, true).is_ok_and(|current| {
                current.entity == item.target.entity
                    && current.descendants == item.target.descendants
            })
        })
    }

    pub(super) async fn approve(&mut self, grant: &Grant) -> Result<()> {
        let project = &grant.project;
        let (user, csrf) = project.web.identity().await?;
        if user != project.user {
            return Err("The connected Overleaf account changed.".into());
        }
        if Self::contents(&self.items, grant).await? != self.contents {
            return self.conflict();
        }
        let fresh = Live::connect(&project.web, &project.id, &project.user).await?;
        if !fresh.writable {
            return Err("This Overleaf project is read-only.".into());
        }
        if !self.matches(&fresh.files) {
            return self.conflict();
        }
        self.apply(grant, &csrf).await
    }

    fn conflict(&mut self) -> Result<()> {
        self.status = Status::Conflicted;
        self.error = Some("A deletion target changed after it was queued. Review the updated files and submit a new request.".into());
        Ok(())
    }

    pub(super) async fn apply(&mut self, grant: &Grant, csrf: &str) -> Result<()> {
        let project = &grant.project;
        let mut realtime = project.realtime.lock().await;
        let mut snapshot = project.snapshot.lock().await;
        grant.check()?;
        realtime.socket = None;
        *snapshot = None;
        self.status = Status::Unconfirmed;
        for item in &mut self.items {
            if let Err(error) = grant.check() {
                self.error = Some(error);
                return Ok(());
            }
            let entity = &item.target.entity;
            // Record uncertainty before sending. An interrupted approval cannot replay a delete.
            item.outcome = Some(Status::Unconfirmed);
            match project
                .web
                .delete_entity(&project.id, entity.kind, &entity.id, csrf)
                .await
            {
                Ok(()) => item.outcome = Some(Status::Applied),
                Err(error) => {
                    self.error = Some(error);
                    return Ok(());
                }
            }
        }
        self.status = Status::Applied;
        Ok(())
    }
}
