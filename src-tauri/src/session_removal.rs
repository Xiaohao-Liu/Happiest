use std::{
    collections::{BTreeMap, BTreeSet},
    io::Write,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

use serde::{Deserialize, Serialize};

use crate::ssh::{valid_session, Agent, Machine, SshError};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionRecord {
    pub machine_id: String,
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent_session_id: Option<String>,
    pub title: Option<String>,
    pub cwd: String,
    pub agent: Agent,
    pub created_at: Option<u64>,
}

#[cfg(all(desktop, not(happiest_server)))]
impl SessionRecord {
    pub fn key(&self) -> String {
        key(&self.machine_id, &self.id)
    }
}

pub fn key(machine: &str, id: &str) -> String {
    serde_json::to_string(&[machine, id]).expect("string array serializes")
}

pub fn parse_key(value: &str) -> Option<[String; 2]> {
    if value.len() > 2048 {
        return None;
    }
    let [machine, id] = serde_json::from_str::<[String; 2]>(value).ok()?;
    (!machine.is_empty()
        && machine.len() <= 1024
        && !machine.chars().any(char::is_control)
        && valid_session(&id)
        && key(&machine, &id) == value)
        .then_some([machine, id])
}

#[derive(Default)]
pub struct Removals {
    journal: Mutex<Journal>,
    retrying: Mutex<BTreeMap<String, Arc<tokio::sync::Mutex<()>>>>,
}

#[derive(Default)]
struct Journal {
    path: Option<PathBuf>,
    legacy: Option<PathBuf>,
    // true means the legacy tmux session still needs to be ended.
    entries: BTreeMap<String, bool>,
}

fn read<T: serde::de::DeserializeOwned>(path: &Path) -> std::io::Result<Option<T>> {
    match std::fs::read(path) {
        Ok(bytes) => Ok(Some(serde_json::from_slice(&bytes)?)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

impl Journal {
    fn persist(&self, entries: &BTreeMap<String, bool>) -> std::io::Result<()> {
        let Some(path) = &self.path else {
            return Ok(());
        };
        let parent = path.parent().expect("journal lives in app data");
        std::fs::create_dir_all(parent)?;
        let mut file = tempfile::NamedTempFile::new_in(parent)?;
        serde_json::to_writer(file.as_file_mut(), entries)?;
        file.flush()?;
        file.as_file().sync_all()?;
        file.persist(path)?;
        Ok(())
    }

    fn clear_legacy_if_finished(&mut self) -> std::io::Result<()> {
        if let Some(path) = &self.legacy {
            if !self.entries.values().any(|pending| *pending) {
                match std::fs::remove_file(path) {
                    Ok(()) => (),
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound => (),
                    Err(error) => return Err(error),
                }
                self.legacy = None;
            }
        }
        Ok(())
    }
}

impl Removals {
    pub fn load(&self, directory: &Path) -> std::io::Result<()> {
        let path = directory.join("session-removals.json");
        let entries = read(&path)?.unwrap_or_default();
        let mut journal = self.journal.lock().unwrap();
        *journal = Journal {
            path: Some(path),
            legacy: None,
            entries,
        };

        let legacy_path = directory.join("session-archives.json");
        if let Some(legacy) = read::<Vec<SessionRecord>>(&legacy_path)? {
            let mut entries = journal.entries.clone();
            for item in legacy {
                let session = key(&item.machine_id, &item.id);
                if parse_key(&session).is_none() {
                    return Err(std::io::Error::new(
                        std::io::ErrorKind::InvalidData,
                        "invalid legacy session identity",
                    ));
                }
                entries.entry(session).or_insert(true);
            }
            journal.persist(&entries)?;
            journal.entries = entries;
            journal.legacy = Some(legacy_path);
            journal.clear_legacy_if_finished()?;
        }
        Ok(())
    }

    pub fn keys(&self) -> BTreeSet<String> {
        self.journal
            .lock()
            .unwrap()
            .entries
            .keys()
            .cloned()
            .collect()
    }

    pub fn contains(&self, machine: &str, id: &str) -> bool {
        self.journal
            .lock()
            .unwrap()
            .entries
            .contains_key(&key(machine, id))
    }

    pub async fn end(&self, machine: &Machine, machine_id: &str, id: &str) -> Result<(), SshError> {
        machine.end_session(id).await?;
        let mut journal = self.journal.lock().unwrap();
        let mut entries = journal.entries.clone();
        entries.insert(key(machine_id, id), false);
        journal
            .persist(&entries)
            .map_err(|error| format!("无法保存会话移除记录：{error}"))?;
        journal.entries = entries;
        if let Err(error) = journal.clear_legacy_if_finished() {
            eprintln!("无法清理旧会话归档 {error}");
        }
        Ok(())
    }

    pub async fn retry_legacy(&self, machine: &Machine, machine_id: &str) {
        let pending_for_machine = || {
            self.journal
                .lock()
                .unwrap()
                .entries
                .iter()
                .filter(|(_, pending)| **pending)
                .filter_map(|(key, _)| parse_key(key))
                .filter_map(|[machine, id]| (machine == machine_id).then_some(id))
                .collect::<Vec<_>>()
        };
        if pending_for_machine().is_empty() {
            return;
        }
        let lock = self
            .retrying
            .lock()
            .unwrap()
            .entry(machine_id.to_owned())
            .or_default()
            .clone();
        let _retry = lock.lock().await;
        for id in pending_for_machine() {
            if let Err(error) = machine.remove_legacy_tied_membership(&id).await {
                eprintln!("旧归档会话的 Tied 成员暂未清理 {error:?}");
                // End the process even if Tied cleanup needs another attempt.
                if let Err(error) = machine.end_session(&id).await {
                    eprintln!("旧归档会话暂未结束 {error:?}");
                    break;
                }
                continue;
            }
            if let Err(error) = self.end(machine, machine_id, &id).await {
                eprintln!("旧归档会话暂未结束 {error:?}");
                break;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    #[ignore = "requires tmux and an isolated TMUX_TMPDIR"]
    async fn migrates_legacy_sessions_and_retries_after_reconnect() {
        assert!(std::env::var_os("TMUX_TMPDIR").is_some());
        let folder = tempfile::tempdir().unwrap();
        let legacy = folder.path().join("session-archives.json");
        let machine = Machine::local();
        let mut records = Vec::new();
        for index in 0..10 {
            let id = format!("codex-{}", uuid::Uuid::new_v4());
            machine
                .capture(format!(
                    "tmux -u -L happiest-prototype -f /dev/null new-session -d -s {id} 'sleep 60'"
                ))
                .await
                .unwrap();
            records.push(SessionRecord {
                machine_id: if index < 4 { "local" } else { "ssh-fixture" }.into(),
                id,
                cwd: "/project".into(),
                title: None,
                agent: Agent::Codex,
                agent_session_id: None,
                created_at: None,
            });
        }
        std::fs::write(&legacy, serde_json::to_vec(&records).unwrap()).unwrap();
        let journal = Removals::default();
        journal.load(folder.path()).unwrap();
        assert_eq!(journal.keys().len(), 10);
        journal.retry_legacy(&machine, "local").await;
        assert!(legacy.exists());
        let listing = machine.sessions().await.unwrap();
        assert!(records[..4].iter().all(|entry| !listing
            .sessions
            .iter()
            .any(|session| session.id == entry.id)));
        assert!(records[4..].iter().all(|entry| listing
            .sessions
            .iter()
            .any(|session| session.id == entry.id)));

        let restarted = Removals::default();
        restarted.load(folder.path()).unwrap();
        // One session was closed externally while the app was stopped.
        machine.end_session(&records[4].id).await.unwrap();
        restarted.retry_legacy(&machine, "ssh-fixture").await;
        assert!(!legacy.exists());
        assert_eq!(restarted.keys().len(), 10);
        assert!(machine
            .sessions()
            .await
            .unwrap()
            .sessions
            .iter()
            .all(|session| !records.iter().any(|entry| entry.id == session.id)));
    }
}
