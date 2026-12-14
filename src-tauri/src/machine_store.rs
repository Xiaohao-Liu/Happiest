use std::{collections::BTreeMap, io::Write, path::PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::SshError;

const MAX_PROFILES: usize = 256;
const MAX_PROFILE_BYTES: usize = 8 * 1024;
const MAX_HOST_KEYS: usize = 1024;

/// Machine profiles and trusted SSH host keys, kept outside the WebView so that clearing
/// browser storage cannot silently drop a machine or its pinned fingerprint.
#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Record {
    version: u32,
    /// `None` until the first save, so the frontend knows to import its older local copy.
    profiles: Option<Vec<Value>>,
    #[serde(default)]
    host_keys: BTreeMap<String, String>,
}

#[derive(Default)]
pub struct MachineStore {
    path: Option<PathBuf>,
    record: Record,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    profiles: Option<Vec<Value>>,
    pinned_hosts: Vec<String>,
}

pub fn host_id(host: &str, port: u16) -> String {
    format!("{}:{port}", host.trim().to_lowercase())
}

fn valid_fingerprint(value: &str) -> bool {
    !value.is_empty() && value.len() <= 256 && !value.chars().any(char::is_control)
}

impl MachineStore {
    pub fn load(path: PathBuf) -> Result<Self, SshError> {
        let record = match std::fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|error| format!("无法读取机器列表：{error}"))?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Record::default(),
            Err(error) => return Err(format!("无法读取机器列表：{error}").into()),
        };
        Ok(Self {
            path: Some(path),
            record,
        })
    }

    pub fn snapshot(&self) -> Snapshot {
        Snapshot {
            profiles: self.record.profiles.clone(),
            pinned_hosts: self.record.host_keys.keys().cloned().collect(),
        }
    }

    pub(crate) fn profiles(&self) -> &[Value] {
        self.record.profiles.as_deref().unwrap_or_default()
    }

    pub fn host_key(&self, host: &str, port: u16) -> Option<String> {
        self.record.host_keys.get(&host_id(host, port)).cloned()
    }

    pub fn trust_host_key(&mut self, host: &str, port: u16, fingerprint: &str) -> Result<(), SshError> {
        if !valid_fingerprint(fingerprint) {
            return Err("主机指纹无效。".into());
        }
        let id = host_id(host, port);
        if self.record.host_keys.get(&id).map(String::as_str) == Some(fingerprint) {
            return Ok(());
        }
        if !self.record.host_keys.contains_key(&id) && self.record.host_keys.len() >= MAX_HOST_KEYS {
            return Err("已保存的主机指纹过多。".into());
        }
        let mut next = self.record.host_keys.clone();
        next.insert(id, fingerprint.to_owned());
        self.commit(self.record.profiles.clone(), next)
    }

    pub fn save_profiles(&mut self, profiles: Vec<Value>) -> Result<(), SshError> {
        if profiles.len() > MAX_PROFILES
            || profiles.iter().any(|profile| {
                !profile.is_object() || profile.to_string().len() > MAX_PROFILE_BYTES
            })
        {
            return Err("机器列表无效。".into());
        }
        if self.record.profiles.as_ref() == Some(&profiles) {
            return Ok(());
        }
        self.commit(Some(profiles), self.record.host_keys.clone())
    }

    /// One-time import of the profiles and pins the WebView kept before this store existed.
    /// Fingerprints already trusted here always win over imported ones.
    pub fn import(
        &mut self,
        profiles: Vec<Value>,
        host_keys: BTreeMap<String, String>,
    ) -> Result<Snapshot, SshError> {
        if self.record.profiles.is_none() {
            self.save_profiles(profiles)?;
        }
        let mut next = self.record.host_keys.clone();
        for (id, fingerprint) in host_keys {
            if next.len() >= MAX_HOST_KEYS || id.len() > 300 || !valid_fingerprint(&fingerprint) {
                continue;
            }
            next.entry(id).or_insert(fingerprint);
        }
        if next != self.record.host_keys {
            self.commit(self.record.profiles.clone(), next)?;
        }
        Ok(self.snapshot())
    }

    fn commit(
        &mut self,
        profiles: Option<Vec<Value>>,
        host_keys: BTreeMap<String, String>,
    ) -> Result<(), SshError> {
        let next = Record {
            version: 1,
            profiles,
            host_keys,
        };
        let path = self.path.as_ref().ok_or("无法定位本机数据目录。")?;
        let parent = path.parent().ok_or("无法定位本机数据目录。")?;
        let save = || -> Result<(), Box<dyn std::error::Error>> {
            std::fs::create_dir_all(parent)?;
            let mut file = tempfile::NamedTempFile::new_in(parent)?;
            serde_json::to_writer(file.as_file_mut(), &next)?;
            file.flush()?;
            file.persist(path)?;
            Ok(())
        };
        save().map_err(|error| format!("无法保存机器列表：{error}"))?;
        self.record = next;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn gateway_groups_survive_native_store_restart_without_credentials() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("machines.json");
        let mut store = MachineStore::load(path.clone()).unwrap();
        let profiles = vec![
            json!({"host":"gateway","port":"2222","username":"dev","machineGroup":"Compute"}),
            json!({"host":"node","port":"2200","username":"worker","gatewayId":"[\"gateway\",2222,\"dev\"]"})];
        store.save_profiles(profiles.clone()).unwrap();
        let loaded = MachineStore::load(path).unwrap().snapshot();
        assert_eq!(loaded.profiles.unwrap(), profiles);
    }

    #[test]
    fn import_keeps_trusted_keys_and_round_trips() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("machines.json");
        let mut store = MachineStore::load(path.clone()).unwrap();
        assert!(store.snapshot().profiles.is_none());
        store.trust_host_key("Dev.local", 22, "SHA256:new").unwrap();
        let imported = store
            .import(
                vec![json!({"host": "dev.local", "port": "22", "username": "me"})],
                BTreeMap::from([
                    ("dev.local:22".to_owned(), "SHA256:old".to_owned()),
                    ("gpu:2222".to_owned(), "SHA256:gpu".to_owned()),
                ]),
            )
            .unwrap();
        assert_eq!(imported.profiles.unwrap().len(), 1);
        assert_eq!(imported.pinned_hosts, ["dev.local:22", "gpu:2222"]);

        let reloaded = MachineStore::load(path).unwrap();
        assert_eq!(reloaded.host_key("dev.local", 22).as_deref(), Some("SHA256:new"));
        assert_eq!(reloaded.host_key("GPU", 2222).as_deref(), Some("SHA256:gpu"));
        // A later import never replaces profiles that were already saved.
        let mut reloaded = reloaded;
        reloaded.import(Vec::new(), BTreeMap::new()).unwrap();
        assert_eq!(reloaded.snapshot().profiles.unwrap().len(), 1);
    }

    #[test]
    fn rejects_oversized_profiles() {
        let folder = tempfile::tempdir().unwrap();
        let mut store = MachineStore::load(folder.path().join("machines.json")).unwrap();
        assert!(store.save_profiles(vec![json!("not an object")]).is_err());
        assert!(store
            .save_profiles(vec![json!({"name": "x".repeat(MAX_PROFILE_BYTES)})])
            .is_err());
    }
}
