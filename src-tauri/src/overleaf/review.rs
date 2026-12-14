use super::{deletions, live, uploads, valid_id, valid_path, Grant, Result, MAX_FILE};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use similar::{Algorithm, DiffTag, TextDiff};
use std::{collections::BTreeMap, ops::Range, time::Duration};

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Edit {
    Replace { path: String, text: String },
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Decision {
    Approve { block: Option<usize> },
    Reject { block: Option<usize> },
    Edit { block: usize, text: String },
    Verify,
    Undo,
}

#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Status {
    Pending,
    Applied,
    Rejected,
    Conflicted,
    Unconfirmed,
}

#[derive(Clone)]
struct Block {
    range: Range<usize>,
    text: String,
    status: Status,
}

struct Write {
    text: String,
    patches: Vec<live::Patch>,
    blocks: Vec<usize>,
    undo: bool,
}

struct Undo {
    write: Write,
    approved: Vec<(usize, Range<usize>)>,
}

struct Proposal {
    author: String,
    sequence: usize,
    revision: String,
    description: String,
    path: String,
    original: [u8; 32],
    base: String,
    before: String,
    blocks: Vec<Block>,
    undo: Option<Undo>,
    uncertain: Option<Write>,
    conflict: bool,
}

impl Proposal {
    fn status(&self) -> Status {
        if self.uncertain.is_some() {
            Status::Unconfirmed
        } else if self.conflict {
            Status::Conflicted
        } else if self
            .blocks
            .iter()
            .any(|block| block.status == Status::Pending)
        {
            Status::Pending
        } else if self
            .blocks
            .iter()
            .any(|block| block.status == Status::Applied)
        {
            Status::Applied
        } else {
            Status::Rejected
        }
    }

    fn view(&self, id: &str, detail: bool) -> Value {
        let blocks = detail.then(|| {
            self.blocks
                .iter()
                .enumerate()
                .map(|(index, block)| {
                    if block.status != Status::Pending {
                        return json!({"id":index,"status":block.status});
                    }
                    let line = self.before[..block.range.start]
                        .bytes()
                        .filter(|byte| *byte == b'\n')
                        .count()
                        + 1;
                    json!({"id":index,"status":block.status,"line":line,
                "before":&self.before[block.range.clone()],"after":block.text})
                })
                .collect::<Vec<_>>()
        });
        json!({"id":id,"revision":self.revision,"author":self.author,"path":self.path,
            "description":self.description,"status":self.status(),"blocks":blocks,
            "canUndo": detail && self.undo.is_some() && !self.conflict && self.uncertain.is_none()})
    }

    fn chosen(&self, block: Option<usize>) -> Result<Vec<usize>> {
        let indexes: Vec<_> = self
            .blocks
            .iter()
            .enumerate()
            .filter(|(index, change)| {
                change.status == Status::Pending && block.is_none_or(|id| id == *index)
            })
            .map(|(index, _)| index)
            .collect();
        if indexes.is_empty() {
            return Err("There are no pending changes to review.".into());
        }
        Ok(indexes)
    }

    fn prepare(&self, ids: Vec<usize>) -> Result<Write> {
        let patches: Vec<_> = ids
            .iter()
            .map(|&id| live::Patch {
                range: self.blocks[id].range.clone(),
                text: self.blocks[id].text.clone(),
            })
            .collect();
        let text = live::patch_text(&self.before, &patches)?;
        Ok(Write {
            text,
            patches,
            blocks: ids,
            undo: false,
        })
    }

    fn verified(&mut self, write: Write, base: String) {
        if write.undo {
            if let Some(undo) = self.undo.take() {
                for (id, range) in undo.approved {
                    self.blocks[id].range = range;
                    self.blocks[id].status = Status::Pending;
                }
            }
            for (index, block) in self.blocks.iter_mut().enumerate() {
                if block.status == Status::Pending && !write.blocks.contains(&index) {
                    shift(&mut block.range, &write.patches);
                }
            }
        } else {
            let mut previous = Vec::with_capacity(write.patches.len());
            let mut offset = 0;
            for (&id, patch) in write.blocks.iter().zip(&write.patches) {
                let start = patch.range.start.saturating_add_signed(offset);
                previous.push(live::Patch {
                    range: start..start + patch.text.len(),
                    text: self.before[patch.range.clone()].to_owned(),
                });
                offset += patch.text.len() as isize - patch.range.len() as isize;
                self.blocks[id].status = Status::Applied;
            }
            for block in &mut self.blocks {
                if block.status == Status::Pending {
                    shift(&mut block.range, &write.patches);
                }
            }
            self.undo = Some(Undo {
                approved: write
                    .blocks
                    .iter()
                    .zip(&write.patches)
                    .map(|(&id, patch)| (id, patch.range.clone()))
                    .collect(),
                write: Write {
                    text: std::mem::take(&mut self.before),
                    patches: previous,
                    blocks: write.blocks,
                    undo: true,
                },
            });
        }
        self.before = write.text;
        self.base = base;
        self.uncertain = None;
    }
}

fn shift(range: &mut Range<usize>, patches: &[live::Patch]) {
    let mut offset = 0;
    for patch in patches {
        if patch.range.end > range.start {
            break;
        }
        offset += patch.text.len() as isize - patch.range.len() as isize;
    }
    range.start = range.start.saturating_add_signed(offset);
    range.end = range.end.saturating_add_signed(offset);
}

enum Record {
    Text(Box<Proposal>),
    Upload(uploads::Batch),
    Delete(Box<deletions::Deletion>),
}

impl Record {
    fn view(&self, id: &str, author: &str, detailed: bool) -> Value {
        match self {
            Self::Text(item) => item.view(id, detailed),
            Self::Upload(item) => item.view(id, author),
            Self::Delete(item) => item.view(id, author),
        }
    }

    fn sequence(&self) -> usize {
        match self {
            Self::Text(item) => item.sequence,
            Self::Upload(item) => item.sequence,
            Self::Delete(item) => item.sequence,
        }
    }

    fn attention(&self) -> bool {
        match self {
            Self::Text(item) => attention(item.status()),
            Self::Upload(item) => !item.dismissed && attention(item.status),
            Self::Delete(item) => !item.dismissed && attention(item.status),
        }
    }
}

#[derive(Default)]
pub struct Store {
    proposals: BTreeMap<(String, String), Record>,
    sequence: usize,
    last_review: BTreeMap<String, String>,
}

impl Store {
    pub fn inspect(&self, author: &str, id: &str, detail: bool) -> Result<Value> {
        self.proposals
            .get(&(author.into(), id.into()))
            .map(|proposal| proposal.view(id, author, detail))
            .ok_or_else(|| "Suggestion not found in this session.".into())
    }

    pub fn list(&self, author: &str) -> Vec<Value> {
        let mut proposals: Vec<_> = self
            .proposals
            .iter()
            .filter(|((session, _), proposal)| session == author && proposal.attention())
            .collect();
        proposals.sort_by_key(|(_, proposal)| proposal.sequence());
        proposals
            .into_iter()
            .map(|((_, id), proposal)| proposal.view(id, author, false))
            .collect()
    }

    pub fn last_approval(&self, author: &str) -> Option<Value> {
        let id = self.last_review.get(author)?;
        let view = self.inspect(author, id, true).ok()?;
        (view["canUndo"] == true).then_some(view)
    }

    pub fn pending(&self, author: &str) -> usize {
        self.proposals
            .iter()
            .filter(|((session, _), proposal)| session == author && proposal.attention())
            .count()
    }

    fn reserve(&mut self) -> Result<()> {
        if self.proposals.len() >= 64 {
            let oldest = self
                .proposals
                .iter()
                .filter(|(_, proposal)| !proposal.attention())
                .min_by_key(|(_, proposal)| proposal.sequence())
                .map(|(key, _)| key.clone())
                .ok_or("Review existing Overleaf suggestions before submitting another.")?;
            self.proposals.remove(&oldest);
        }
        Ok(())
    }

    fn queued_bytes(&self) -> usize {
        self.proposals
            .values()
            .map(|record| match record {
                Record::Upload(batch) => batch.size(),
                _ => 0,
            })
            .sum()
    }
}

pub(super) async fn propose_delete(
    grant: &Grant,
    author: &str,
    id: String,
    path: String,
    description: String,
    allow_folder: bool,
) -> Result<Value> {
    propose_deletions(
        grant,
        author,
        id,
        vec![deletions::Input { path, description }],
        allow_folder,
    )
    .await
}

pub(super) async fn propose_deletions(
    grant: &Grant,
    author: &str,
    id: String,
    inputs: Vec<deletions::Input>,
    allow_folder: bool,
) -> Result<Value> {
    if !valid_id(&id) {
        return Err("Choose a valid suggestion ID.".into());
    }
    deletions::Input::validate(&inputs)?;
    let mut store = grant.project.reviews.lock().await;
    grant.check()?;
    let key = (author.into(), id.clone());
    if let Some(record) = store.proposals.get(&key) {
        return if matches!(record, Record::Delete(item) if item.has_inputs(&inputs)) {
            Ok(record.view(&id, author, false))
        } else {
            Err("This suggestion ID already refers to a different change.".into())
        };
    }
    store.reserve()?;
    store.sequence += 1;
    let item = deletions::Deletion::new(grant, store.sequence, inputs, allow_folder).await?;
    let view = item.view(&id, author);
    store.proposals.insert(key, Record::Delete(Box::new(item)));
    Ok(view)
}

pub async fn propose_upload(
    grant: &Grant,
    author: &str,
    id: String,
    parent: String,
    description: String,
    inputs: Vec<uploads::Input>,
) -> Result<Value> {
    if !valid_id(&id) {
        return Err("Choose a valid suggestion ID.".into());
    }
    let prepared = uploads::Prepared::new(&parent, description, inputs)?;
    let mut store = grant.project.reviews.lock().await;
    grant.check()?;
    let key = (author.into(), id.clone());
    if let Some(record) = store.proposals.get(&key) {
        return if matches!(record, Record::Upload(batch) if batch.fingerprint == prepared.fingerprint)
        {
            Ok(record.view(&id, author, false))
        } else {
            Err("This suggestion ID already refers to a different change.".into())
        };
    }
    if store.queued_bytes() + prepared.size() > 3 * uploads::MAX_BATCH {
        return Err("Review pending uploads before queuing more files.".into());
    }
    store.reserve()?;
    store.sequence += 1;
    let batch = uploads::Batch::new(grant, store.sequence, parent, prepared).await?;
    let view = batch.view(&id, author);
    store.proposals.insert(key, Record::Upload(batch));
    Ok(view)
}

fn attention(status: Status) -> bool {
    matches!(
        status,
        Status::Pending | Status::Conflicted | Status::Unconfirmed
    )
}

fn revision() -> String {
    uuid::Uuid::new_v4().to_string()
}

// Keep each paragraph and its trailing separator so approving one hunk does
// not change the spacing of an adjacent, unapproved paragraph.
fn paragraphs(text: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let (mut start, mut end) = (0, 0);
    let mut blank = false;
    for line in text.split_inclusive('\n') {
        let next_blank = line.trim().is_empty();
        if blank && !next_blank {
            parts.push(&text[start..end]);
            start = end;
        }
        end += line.len();
        blank = next_blank;
    }
    if start < end {
        parts.push(&text[start..end]);
    }
    parts
}

fn paragraph_diff(before: &str, after: &str) -> Vec<Block> {
    let old = paragraphs(before);
    let new = paragraphs(after);
    let offsets: Vec<_> = std::iter::once(0)
        .chain(old.iter().scan(0, |end, paragraph| {
            *end += paragraph.len();
            Some(*end)
        }))
        .collect();
    let diff = TextDiff::configure()
        .algorithm(Algorithm::Patience)
        .timeout(Duration::from_millis(250))
        .diff_slices(&old, &new);
    let mut blocks: Vec<Block> = Vec::new();
    for op in diff.ops() {
        if op.tag() == DiffTag::Equal {
            continue;
        }
        let range = op.old_range();
        let range = offsets[range.start]..offsets[range.end];
        let text = new[op.new_range()].concat();
        let old_range = op.old_range();
        let new_range = op.new_range();
        if old_range.len() == new_range.len() && old_range.len() > 1 {
            for (old_index, new_index) in old_range.zip(new_range) {
                if old[old_index] != new[new_index] {
                    blocks.push(Block {
                        range: offsets[old_index]..offsets[old_index + 1],
                        text: new[new_index].to_owned(),
                        status: Status::Pending,
                    });
                }
            }
        } else {
            blocks.push(Block {
                range,
                text,
                status: Status::Pending,
            });
        }
    }
    blocks
}

fn document(value: &Value) -> Result<(&str, &str)> {
    let error = "Overleaf did not supply the current document.";
    Ok((
        value["version"].as_str().ok_or(error)?,
        value["text"].as_str().ok_or(error)?,
    ))
}

pub async fn propose(
    grant: &Grant,
    author: &str,
    id: String,
    base: String,
    edit: Edit,
    description: String,
) -> Result<Value> {
    let Edit::Replace { path, text } = edit;
    valid_path(&path)?;
    if !valid_id(&id)
        || description.trim().is_empty()
        || description.len() > 2048
        || text.len() > MAX_FILE
    {
        return Err(
            "Use a valid suggestion ID, a short description and an editable text file.".into(),
        );
    }
    let mut hash = Sha256::new();
    for field in [&base, &path, &description, &text] {
        hash.update((field.len() as u64).to_be_bytes());
        hash.update(field.as_bytes());
    }
    let original = hash.finalize().into();
    let mut store = grant.project.reviews.lock().await;
    grant.check()?;
    let key = (author.to_owned(), id.clone());
    if let Some(proposal) = store.proposals.get(&key) {
        return if matches!(proposal, Record::Text(item) if item.original == original) {
            Ok(proposal.view(&id, author, false))
        } else {
            Err("This suggestion ID already refers to a different change.".into())
        };
    }
    if !grant.binding.live {
        return Err("Reconnect the Overleaf editor before proposing an online change.".into());
    }
    let online = super::read(grant, path.clone()).await?;
    let (version, before) = document(&online)?;
    if online["writable"] != true {
        return Err("This Overleaf document is read-only or uses tracked changes.".into());
    }
    if version != base {
        return Err(
            "The Overleaf document changed. Read its current version before proposing changes."
                .into(),
        );
    }
    if before == text {
        return Err("This suggestion contains no changes.".into());
    }
    let blocks = paragraph_diff(before, &text);
    if blocks.len() > 256 {
        return Err("Split this suggestion into fewer paragraph changes per review.".into());
    }
    // The diff must reconstruct the exact file submitted for review.
    if live::patch_text(
        before,
        &blocks
            .iter()
            .map(|block| live::Patch {
                range: block.range.clone(),
                text: block.text.clone(),
            })
            .collect::<Vec<_>>(),
    )? != text
    {
        return Err("Could not prepare the exact paragraph diff.".into());
    }
    grant.check()?;
    store.reserve()?;
    store.sequence += 1;
    let proposal = Proposal {
        author: author.into(),
        sequence: store.sequence,
        revision: revision(),
        description,
        path,
        original,
        base,
        before: before.to_owned(),
        blocks,
        undo: None,
        uncertain: None,
        conflict: false,
    };
    let view = proposal.view(&id, false);
    store
        .proposals
        .insert(key, Record::Text(Box::new(proposal)));
    Ok(view)
}

pub async fn decide(
    grant: &Grant,
    author: &str,
    id: &str,
    expected: &str,
    decision: Decision,
) -> Result<Value> {
    let mut store = grant.project.reviews.lock().await;
    grant.check()?;
    let record = store
        .proposals
        .get_mut(&(author.into(), id.into()))
        .ok_or("Suggestion not found in this session.")?;
    let proposal = match record {
        Record::Text(proposal) => proposal,
        Record::Delete(item) => {
            if item.revision != expected {
                return Err("This review changed. Reopen it before confirming.".into());
            }
            match decision {
                Decision::Approve { block: None } if item.status == Status::Pending => {
                    item.approve(grant).await?
                }
                Decision::Reject { block: None }
                    if matches!(item.status, Status::Pending | Status::Conflicted) =>
                {
                    item.status = Status::Rejected
                }
                Decision::Reject { block: None } if item.status == Status::Unconfirmed => {
                    item.dismissed = true
                }
                _ => return Err("This deletion cannot be applied again.".into()),
            }
            item.revision = revision();
            return Ok(item.view(id, author));
        }
        Record::Upload(batch) => {
            if batch.revision != expected {
                return Err("This review changed. Reopen it before confirming.".into());
            }
            match decision {
                Decision::Approve { block: None } if batch.status == Status::Pending => {
                    batch.approve(grant).await?
                }
                Decision::Reject { block: None }
                    if matches!(batch.status, Status::Pending | Status::Conflicted) =>
                {
                    batch.reject()
                }
                Decision::Reject { block: None } if batch.status == Status::Unconfirmed => {
                    batch.dismiss()
                }
                _ => return Err("This upload cannot be applied again.".into()),
            }
            batch.revision = revision();
            return Ok(batch.view(id, author));
        }
    };
    if proposal.revision != expected {
        return Err("This review changed. Reopen it before confirming.".into());
    }

    let approving = matches!(&decision, Decision::Approve { .. })
        || matches!(&decision, Decision::Verify)
            && proposal.uncertain.as_ref().is_some_and(|write| !write.undo);
    match decision {
        Decision::Edit { block, text } if proposal.status() == Status::Pending => {
            proposal.chosen(Some(block))?;
            let change = &proposal.blocks[block];
            if text.len() > MAX_FILE || text == proposal.before[change.range.clone()] {
                return Err("Keep a change in this paragraph or reject it.".into());
            }
            if proposal
                .blocks
                .iter()
                .map(|change| change.text.len())
                .sum::<usize>()
                - change.text.len()
                + text.len()
                > MAX_FILE
            {
                return Err("This suggestion is too large.".into());
            }
            proposal.blocks[block].text = text;
        }
        Decision::Reject { block }
            if matches!(proposal.status(), Status::Pending | Status::Conflicted) =>
        {
            for index in proposal.chosen(block)? {
                proposal.blocks[index].status = Status::Rejected;
            }
        }
        Decision::Approve { block } if proposal.status() == Status::Pending => {
            let write = proposal.prepare(proposal.chosen(block)?)?;
            send(grant, proposal, write).await?;
        }
        Decision::Verify if proposal.uncertain.is_some() => {
            let online = grant
                .project
                .realtime()
                .await?
                .request(
                    grant,
                    live::Operation::ReviewRead {
                        path: proposal.path.clone(),
                    },
                )
                .await?;
            let (base, text) = document(&online)?;
            if base == proposal.base || text != proposal.uncertain.as_ref().unwrap().text {
                return Err("The exact approved result could not be verified. Check the current document before submitting a new suggestion. This change was not replayed.".into());
            }
            if let Some(write) = proposal.uncertain.take() {
                proposal.verified(write, base.to_owned());
            }
        }
        Decision::Undo
            if !proposal.conflict && proposal.uncertain.is_none() && proposal.undo.is_some() =>
        {
            let last = &proposal.undo.as_ref().unwrap().write;
            let write = Write {
                text: last.text.clone(),
                patches: last.patches.clone(),
                blocks: last.blocks.clone(),
                undo: true,
            };
            send(grant, proposal, write).await?;
        }
        _ => return Err("This action is no longer available for this suggestion.".into()),
    }
    proposal.revision = revision();
    let view = proposal.view(id, true);
    if approving && view["canUndo"] == true {
        store.last_review.insert(author.into(), id.into());
    }
    Ok(view)
}

async fn send(grant: &Grant, proposal: &mut Proposal, write: Write) -> Result<()> {
    let live = grant.project.realtime().await?;
    let online = live
        .request(
            grant,
            live::Operation::Read {
                path: proposal.path.clone(),
                known: None,
            },
        )
        .await?;
    let (base, text) = document(&online)?;
    if base != proposal.base || text != proposal.before {
        proposal.conflict = true;
        return Ok(());
    }
    // Mark uncertainty before the socket operation. Even if the UI request is
    // interrupted, a second click never replays the same write.
    grant.check()?;
    let operation = live::Operation::ReviewWrite {
        path: proposal.path.clone(),
        base: proposal.base.clone(),
        patches: write.patches.clone(),
    };
    proposal.uncertain = Some(write);
    if let Ok(response) = live.request(grant, operation).await {
        if let Some(error) = response["refused"].as_str() {
            proposal.uncertain = None;
            return Err(error.to_owned());
        }
        if response["conflict"] == true {
            proposal.uncertain = None;
            proposal.conflict = true;
        } else if let (Some(write), Ok((base, text))) =
            (proposal.uncertain.as_ref(), document(&response))
        {
            if base != proposal.base && text == write.text {
                if let Some(write) = proposal.uncertain.take() {
                    proposal.verified(write, base.to_owned());
                }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::overleaf::tests::grant;

    #[tokio::test]
    async fn deletion_proposals_require_the_original_session_revision_and_approval() {
        let mut grant = grant();
        grant.binding.live = true;
        grant.binding.writable = true;
        let (socket, _) = live::tests::review_socket("unchanged").await;
        grant.project.realtime.lock().await.socket = Some(socket);
        let queue = |session, path: &str, allow_folder| {
            propose_delete(
                &grant,
                session,
                "remove".into(),
                path.to_owned(),
                "Remove old assets".into(),
                allow_folder,
            )
        };
        assert!(queue("a", "assets", false).await.is_err());
        assert!(queue("a", "", true).await.is_err());
        let pending = queue("a", "assets", true).await.unwrap();
        assert_eq!(pending["status"], "pending");
        assert_eq!(pending["descendants"], 0);
        assert_eq!(queue("a", "assets", true).await.unwrap(), pending);
        assert!(queue("a", "main.tex", true).await.is_err());
        let revision = pending["revision"].as_str().unwrap();
        assert!(decide(
            &grant,
            "b",
            "remove",
            revision,
            Decision::Approve { block: None }
        )
        .await
        .is_err());
        assert!(decide(
            &grant,
            "a",
            "remove",
            "stale",
            Decision::Approve { block: None }
        )
        .await
        .is_err());
        let rejected = decide(
            &grant,
            "a",
            "remove",
            revision,
            Decision::Reject { block: None },
        )
        .await
        .unwrap();
        assert_eq!(rejected["status"], "rejected");
        assert!(decide(
            &grant,
            "a",
            "remove",
            rejected["revision"].as_str().unwrap(),
            Decision::Approve { block: None }
        )
        .await
        .is_err());
        grant
            .open
            .store(false, std::sync::atomic::Ordering::Release);
        assert!(queue("a", "assets", true).await.is_err());
    }

    #[tokio::test]
    async fn batch_upload_is_bound_to_its_session_and_frozen_file_data() {
        let mut grant = grant();
        grant.binding.live = true;
        grant.binding.writable = true;
        let (socket, _) = live::tests::review_socket("unchanged").await;
        grant.project.realtime.lock().await.socket = Some(socket);
        let files = || {
            serde_json::from_value(json!([
                {"name":"figure.png", "data":"UE5H"},
                {"name":"summary.pdf", "data":"UEZG"}
            ]))
            .unwrap()
        };
        let first = propose_upload(
            &grant,
            "a",
            "id".into(),
            String::new(),
            "Add files".into(),
            files(),
        )
        .await
        .unwrap();
        assert_eq!(first["status"], "pending");
        let revision = first["revision"].as_str().unwrap();
        assert_eq!(first["path"], "/");
        let existing = serde_json::from_value(json!([{"name":"main.tex","data":"UE5H"}])).unwrap();
        assert!(propose_upload(
            &grant,
            "a",
            "existing".into(),
            String::new(),
            "Existing file".into(),
            existing
        )
        .await
        .unwrap_err()
        .contains("already contains main.tex"));
        assert_eq!(first["files"].as_array().unwrap().len(), 2);
        assert_eq!(
            first,
            propose_upload(
                &grant,
                "a",
                "id".into(),
                String::new(),
                "Add files".into(),
                files()
            )
            .await
            .unwrap()
        );
        let changed =
            serde_json::from_value(json!([{"name":"figure.png","data":"SGVsbG8="}])).unwrap();
        assert!(propose_upload(
            &grant,
            "a",
            "id".into(),
            String::new(),
            "Add files".into(),
            changed
        )
        .await
        .is_err());
        assert!(decide(
            &grant,
            "b",
            "id",
            revision,
            Decision::Approve { block: None }
        )
        .await
        .is_err());
        assert!(decide(
            &grant,
            "a",
            "id",
            "outdated",
            Decision::Approve { block: None }
        )
        .await
        .is_err());
        let result = decide(
            &grant,
            "a",
            "id",
            revision,
            Decision::Reject { block: None },
        )
        .await
        .unwrap();
        assert_eq!(result["status"], "rejected");
        assert_eq!(grant.project.reviews.lock().await.queued_bytes(), 0);
        assert!(decide(
            &grant,
            "a",
            "id",
            result["revision"].as_str().unwrap(),
            Decision::Approve { block: None }
        )
        .await
        .is_err());
    }

    #[tokio::test]
    async fn latest_approved_text_can_be_reopened_and_undone_without_overwriting_later_edits() {
        let mut grant = grant();
        grant.binding.live = true;
        let (socket, remote) = live::tests::review_socket("Original.\n").await;
        grant.project.realtime.lock().await.socket = Some(socket);
        let initial = super::super::read(&grant, "main.tex".into()).await.unwrap();
        let proposal = propose(
            &grant,
            "a",
            "edit".into(),
            initial["version"].as_str().unwrap().into(),
            Edit::Replace {
                path: "main.tex".into(),
                text: "Approved.\n".into(),
            },
            "Improve wording".into(),
        )
        .await
        .unwrap();
        assert!(grant
            .project
            .reviews
            .lock()
            .await
            .last_approval("a")
            .is_none());
        decide(
            &grant,
            "a",
            "edit",
            proposal["revision"].as_str().unwrap(),
            Decision::Approve { block: None },
        )
        .await
        .unwrap();
        let reopened = {
            let store = grant.project.reviews.lock().await;
            assert!(store.list("a").is_empty());
            assert!(store.last_approval("other-session").is_none());
            store
                .last_approval("a")
                .expect("approved text remains accessible after closing review")
        };
        assert_eq!(reopened["id"], "edit");
        assert_eq!(reopened["canUndo"], true);
        let current = super::super::read(&grant, "main.tex".into()).await.unwrap();
        propose(
            &grant,
            "a",
            "pending".into(),
            current["version"].as_str().unwrap().into(),
            Edit::Replace {
                path: "main.tex".into(),
                text: "Unapproved.\n".into(),
            },
            "Pending edit".into(),
        )
        .await
        .unwrap();
        assert_eq!(
            grant
                .project
                .reviews
                .lock()
                .await
                .last_approval("a")
                .unwrap()["id"],
            "edit"
        );
        let undone = decide(
            &grant,
            "a",
            "edit",
            reopened["revision"].as_str().unwrap(),
            Decision::Undo,
        )
        .await
        .unwrap();
        assert_eq!(remote.lock().unwrap().text, "Original.\n");
        assert_eq!(remote.lock().unwrap().writes, 2);
        assert!(grant
            .project
            .reviews
            .lock()
            .await
            .last_approval("a")
            .is_none());
        assert!(decide(
            &grant,
            "a",
            "edit",
            reopened["revision"].as_str().unwrap(),
            Decision::Undo
        )
        .await
        .is_err());
        let approved = decide(
            &grant,
            "a",
            "edit",
            undone["revision"].as_str().unwrap(),
            Decision::Approve { block: None },
        )
        .await
        .unwrap();
        {
            let mut state = remote.lock().unwrap();
            state.text.push_str("Collaborator change");
            state.version += 1;
        }
        let conflict = decide(
            &grant,
            "a",
            "edit",
            approved["revision"].as_str().unwrap(),
            Decision::Undo,
        )
        .await
        .unwrap();
        assert_eq!(conflict["status"], "conflicted");
        assert_eq!(remote.lock().unwrap().writes, 3);
        assert!(remote.lock().unwrap().text.ends_with("Collaborator change"));
        assert!(grant
            .project
            .reviews
            .lock()
            .await
            .last_approval("a")
            .is_none());
    }

    #[tokio::test]
    async fn decisions_write_only_the_selected_reviewed_paragraphs_and_keep_the_rest_pending() {
        let mut grant = grant();
        grant.binding.live = true;
        let before = "第一段😀\n\nSecond paragraph.\n\nLeave this alone.\n\nOne more.\n";
        let after = "Updated first.\n\nUpdated second.\n\nLeave this alone.\n\nLast update.\n";
        let (socket, remote) = live::tests::review_socket(before).await;
        grant.project.realtime.lock().await.socket = Some(socket);
        let start = super::super::read(&grant, "main.tex".into()).await.unwrap();
        let base = start["version"].as_str().unwrap();
        let proposed = propose(
            &grant,
            "session-a",
            "id".into(),
            base.into(),
            Edit::Replace {
                path: "main.tex".into(),
                text: after.into(),
            },
            "Revise three paragraphs".into(),
        )
        .await
        .unwrap();
        let initial = proposed["revision"].as_str().unwrap();
        assert_eq!(remote.lock().unwrap().writes, 0);
        assert!(decide(
            &grant,
            "session-b",
            "id",
            initial,
            Decision::Approve { block: None }
        )
        .await
        .is_err());
        let edited = decide(
            &grant,
            "session-a",
            "id",
            initial,
            Decision::Edit {
                block: 0,
                text: "User edited first.\n\n".into(),
            },
        )
        .await
        .unwrap();
        assert_eq!(remote.lock().unwrap().writes, 0);
        assert!(decide(
            &grant,
            "session-a",
            "id",
            initial,
            Decision::Approve { block: None }
        )
        .await
        .is_err());
        let partial = decide(
            &grant,
            "session-a",
            "id",
            edited["revision"].as_str().unwrap(),
            Decision::Approve { block: Some(0) },
        )
        .await
        .unwrap();
        assert_eq!(partial["blocks"][0]["status"], "applied");
        assert_eq!(partial["blocks"][1]["status"], "pending");
        assert_eq!(
            remote.lock().unwrap().text,
            before.replace("第一段😀", "User edited first.")
        );

        let remaining = decide(
            &grant,
            "session-a",
            "id",
            partial["revision"].as_str().unwrap(),
            Decision::Approve { block: None },
        )
        .await
        .unwrap();
        assert_eq!(remaining["status"], "applied");
        assert_eq!(remote.lock().unwrap().writes, 2);
        assert_eq!(
            remote.lock().unwrap().text,
            after.replace("Updated first.", "User edited first.")
        );
        let undone = decide(
            &grant,
            "session-a",
            "id",
            remaining["revision"].as_str().unwrap(),
            Decision::Undo,
        )
        .await
        .unwrap();
        assert_eq!(undone["status"], "pending");
        assert_eq!(
            remote.lock().unwrap().text,
            before.replace("第一段😀", "User edited first.")
        );
        // A collaborator changed the server text but their event was never delivered.
        {
            let mut state = remote.lock().unwrap();
            state.text.push_str("Collaborator");
            state.version += 1;
        }
        let conflict = decide(
            &grant,
            "session-a",
            "id",
            undone["revision"].as_str().unwrap(),
            Decision::Approve { block: None },
        )
        .await
        .unwrap();
        assert_eq!(conflict["status"], "conflicted");
        assert_eq!(remote.lock().unwrap().writes, 3);
        assert!(remote.lock().unwrap().text.ends_with("Collaborator"));
    }

    #[tokio::test]
    async fn ambiguous_receipt_is_verified_without_replaying_the_edit() {
        let mut grant = grant();
        grant.binding.live = true;
        let (socket, remote) = live::tests::review_socket("Before").await;
        remote.lock().unwrap().uncertain = true;
        grant.project.realtime.lock().await.socket = Some(socket);
        let proposed = propose(
            &grant,
            "a",
            "id".into(),
            "live:source:1".into(),
            Edit::Replace {
                path: "main.tex".into(),
                text: "After".into(),
            },
            "Change text".into(),
        )
        .await
        .unwrap();
        let result = decide(
            &grant,
            "a",
            "id",
            proposed["revision"].as_str().unwrap(),
            Decision::Approve { block: None },
        )
        .await
        .unwrap();
        assert_eq!(result["status"], "unconfirmed");
        let version = result["revision"].as_str().unwrap();
        assert!(decide(
            &grant,
            "a",
            "id",
            version,
            Decision::Approve { block: None }
        )
        .await
        .is_err());
        let verified = decide(&grant, "a", "id", version, Decision::Verify)
            .await
            .unwrap();
        assert_eq!(verified["status"], "applied");
        assert_eq!(remote.lock().unwrap().writes, 1);
    }
}
