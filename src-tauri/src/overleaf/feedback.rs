// PDF questions are scoped to a single authorization, not the shared project.
// Keep the text out of the polling response and out of the approval queue.
use super::{agent, Grant, Overleaf, Result};
use serde_json::{json, Value};
use std::collections::VecDeque;
use uuid::Uuid;

const CAPACITY: usize = 128;
const MAX_BYTES: usize = 8192;

#[derive(Default)]
pub(super) struct Inbox(VecDeque<(Uuid, Option<String>)>);

impl Inbox {
    pub(super) fn awaiting_reply(&self) -> bool {
        self.0.iter().any(|(_, text)| text.is_none())
    }

    pub(super) fn answered(&self) -> Vec<Uuid> {
        self.0
            .iter()
            .filter_map(|(id, text)| text.as_ref().map(|_| *id))
            .collect()
    }

    fn invite(&mut self, ids: &[Uuid]) -> Result<()> {
        if ids.len() > CAPACITY || ids.iter().any(Uuid::is_nil) {
            return Err("Send up to 128 valid PDF questions at a time.".into());
        }
        // Refresh a repeated invitation without erasing an existing answer.
        for id in ids {
            let prior = self
                .0
                .iter()
                .position(|(key, _)| key == id)
                .and_then(|i| self.0.remove(i))
                .and_then(|(_, value)| value);
            self.0.push_back((*id, prior));
        }
        while self.0.len() > CAPACITY {
            self.0.pop_front();
        }
        Ok(())
    }
}

fn check(grant: &Grant, expected: Uuid) -> Result<()> {
    grant.check()?;
    if grant.binding.grant_id != expected {
        return Err("The Overleaf authorization changed. Reopen the note.".into());
    }
    Ok(())
}

pub(super) async fn prepare(
    service: &Overleaf,
    session: &str,
    expected: Uuid,
    questions: &[Uuid],
    fill: bool,
) -> Result<Value> {
    let grant = service.grant(session)?;
    check(&grant, expected)?;
    if fill && !(grant.binding.live && grant.binding.writable) {
        return Err("This Overleaf session is read-only. Copy the notes instead.".into());
    }
    if agent::pane_pid(session).await? != grant.pane {
        return Err("The Agent restarted. Open Overleaf mode again.".into());
    }
    let mut inbox = grant.feedback.lock().unwrap();
    grant.check()?;
    inbox.invite(questions)?;
    Ok(json!(true))
}

pub(super) fn reply(grant: &Grant, id: Uuid, text: String) -> Result<Value> {
    if text.len() > MAX_BYTES
        || text.trim().is_empty()
        || text
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
    {
        return Err("Send a plain text answer of 1 to 8192 UTF-8 bytes.".into());
    }
    let mut inbox = grant.feedback.lock().unwrap();
    grant.check()?;
    let (_, slot) =
        inbox.0.iter_mut().find(|(key, _)| *key == id).ok_or(
            "Unknown or expired PDF question in this session. Reply in the terminal instead.",
        )?;
    if slot.as_deref().is_some_and(|saved| saved != text.trim()) {
        return Err(
            "This question already has an answer. Request a new review to replace it.".into(),
        );
    }
    *slot = Some(text.trim().to_owned());
    Ok(json!({"id":id,"status":"answered"}))
}

pub(super) fn read(grant: &Grant, expected: Uuid, id: Uuid) -> Result<Value> {
    let inbox = grant.feedback.lock().unwrap();
    check(grant, expected)?;
    let (_, text) = inbox
        .0
        .iter()
        .find(|(key, _)| *key == id)
        .ok_or("Unknown or expired PDF question.")?;
    Ok(json!(text))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::overleaf::tests::grant;

    #[test]
    fn answers_are_private_to_a_grant_and_never_create_approvals() {
        let service = Overleaf::default();
        let a = grant();
        let mut b = grant();
        b.project = a.project.clone();
        service.insert("a".into(), a.clone());
        service.insert("b".into(), b.clone());
        let id = Uuid::new_v4();
        a.feedback.lock().unwrap().invite(&[id]).unwrap();
        assert!(reply(&b, id, "Other pane".into()).is_err());
        assert!(reply(&a, id, " \n".into()).is_err());
        assert!(reply(&a, id, "\u{1b}bad".into()).is_err());
        assert!(reply(&a, id, "答".repeat(2731)).is_err());
        assert!(reply(&a, id, "Answer\n".into()).is_ok());
        a.feedback.lock().unwrap().invite(&[id]).unwrap();
        assert!(reply(&a, id, "Answer".into()).is_ok());
        assert!(reply(&a, id, "Different".into()).is_err());
        assert!(read(&a, b.binding.grant_id, id).is_err());
        assert!(read(&b, b.binding.grant_id, id).is_err());
        assert_eq!(read(&a, a.binding.grant_id, id).unwrap(), "Answer");
        let active = service.bindings(Some("a"));
        assert_eq!(active["a"]["pdfReplies"], json!([id]));
        assert_eq!(active["a"]["pending"], 0);
        assert!(!active.to_string().contains("Answer"));
        assert!(service.bindings(Some("b"))["a"].get("pdfReplies").is_none());
        service.revoke("a");
        assert!(read(&a, a.binding.grant_id, id).is_err());
        assert!(reply(&a, id, "Answer".into()).is_err());
    }

    #[test]
    fn inbox_is_bounded_and_invalid_batches_are_atomic() {
        let mut inbox = Inbox::default();
        let ids: Vec<_> = (0..=CAPACITY).map(|_| Uuid::new_v4()).collect();
        assert!(inbox.invite(&ids).is_err());
        assert!(inbox.invite(&[ids[0], Uuid::nil()]).is_err());
        assert!(inbox.0.is_empty());
        inbox.invite(&ids[..CAPACITY]).unwrap();
        inbox.invite(&[ids[0], ids[CAPACITY]]).unwrap();
        assert_eq!(inbox.0.len(), CAPACITY);
        assert!(inbox.0.iter().any(|(id, _)| *id == ids[0]));
        assert!(!inbox.0.iter().any(|(id, _)| *id == ids[1]));
    }
}
