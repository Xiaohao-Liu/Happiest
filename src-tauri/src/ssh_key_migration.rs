use crate::{
    credentials,
    machine_store::MachineStore,
    ssh::{Login, Machine, SshError},
};
use serde::Deserialize;
use std::{collections::HashMap, path::PathBuf};
use zeroize::Zeroizing;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Profile {
    host: String,
    port: String,
    username: String,
    name: Option<String>,
    gateway_id: Option<String>,
    proxy_jump: Option<String>,
    #[serde(default)]
    local: bool,
    #[serde(default)]
    sync_mac: bool,
}

impl Profile {
    fn id(&self) -> String {
        credentials::account(&self.host, self.port.parse().unwrap_or(0), &self.username)
    }

    fn label(&self) -> &str {
        self.name.as_deref().unwrap_or(&self.host)
    }

    fn machine(
        &self,
        login: Login,
        pin: Option<String>,
        gateway: Option<Machine>,
    ) -> Result<Machine, SshError> {
        Machine::new(
            self.host.clone(),
            self.port.parse().unwrap_or(0),
            self.username.clone(),
            login,
            pin,
        )?
        .with_proxy_jump(self.proxy_jump.clone())
        .with_gateway(gateway)
    }

    async fn migrate(
        &self,
        store: &MachineStore,
        gateway: Option<Machine>,
    ) -> Result<(Machine, bool, Option<String>), SshError> {
        let account = self.id();
        let pin = store.host_key(&self.host, self.port.parse().unwrap_or(0));
        let saved = credentials::migration_load(&account);
        let existing = match saved {
            Ok(login) => self.machine(login, pin.clone(), gateway.clone())?,
            Err(_) => self.machine(
                Login::Keyless {
                    identity_file: None,
                },
                pin.clone(),
                gateway.clone(),
            )?,
        };

        match existing.enable_key_login().await {
            Ok((machine, login)) => {
                let data = Zeroizing::new(
                    serde_json::to_vec(&login).map_err(|_| "无法保存 SSH 免密设置。")?,
                );
                let warning = credentials::migration_save(&account, &data).err();
                Ok((machine, warning.is_none(), warning))
            }
            Err(error) => {
                // A verified password connection can still be used as a gateway for its children.
                existing.verify_login().await?;
                Ok((existing, false, Some(safe_error(&error))))
            }
        }
    }
}

fn safe_error(error: &SshError) -> String {
    match error {
        SshError::HostKey { changed: true, .. } => "SSH host key changed".into(),
        SshError::HostKey { changed: false, .. } => {
            "SSH host fingerprint needs confirmation".into()
        }
        SshError::Message { message } | SshError::SyncUnavailable { message } => message
            .lines()
            .next()
            .unwrap_or("")
            .chars()
            .take(230)
            .collect(),
    }
}

/// Explicit, headless migration of the current Mac's registered machines.
pub fn run() -> i32 {
    let Ok(_no_prompt) =
        security_framework::os::macos::keychain::SecKeychain::disable_user_interaction()
    else {
        eprintln!("Could not disable Keychain prompts.");
        return 1;
    };
    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else {
        return 1;
    };
    let store = match MachineStore::load(
        home.join("Library/Application Support/dev.happiest.prototype/machines.json"),
    ) {
        Ok(store) => store,
        Err(error) => {
            eprintln!("{}", safe_error(&error));
            return 1;
        }
    };
    let Ok(runtime) = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    else {
        return 1;
    };
    runtime.block_on(async {
        let mut pending: Vec<_> = store
            .profiles()
            .iter()
            .filter_map(|value| serde_json::from_value::<Profile>(value.clone()).ok())
            .filter(|profile| !profile.local && !profile.sync_mac)
            .collect();
        let mut connected: HashMap<String, Machine> = HashMap::new();
        let mut completed = 0;
        let total = pending.len();
        loop {
            let Some(index) = pending.iter().position(|profile| {
                profile
                    .gateway_id
                    .as_ref()
                    .is_none_or(|id| connected.contains_key(id))
            }) else {
                break;
            };
            let profile = pending.remove(index);
            let gateway = profile
                .gateway_id
                .as_ref()
                .and_then(|id| connected.get(id))
                .cloned();
            match profile.migrate(&store, gateway).await {
                Ok((machine, migrated, warning)) => {
                    connected.insert(profile.id(), machine);
                    if migrated {
                        println!("{}\tverified", profile.label());
                        completed += 1;
                    } else {
                        println!(
                            "{}\tskipped\t{}",
                            profile.label(),
                            warning.unwrap_or_default()
                        );
                    }
                }
                Err(error) => println!("{}\tskipped\t{}", profile.label(), safe_error(&error)),
            }
        }
        for profile in pending {
            println!("{}\tskipped\tGateway unavailable", profile.label());
        }
        println!("{completed}/{total} verified and saved");
        if completed == total && total > 0 {
            0
        } else {
            2
        }
    })
}
