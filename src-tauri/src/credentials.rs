#[cfg(not(target_os = "android"))]
use {crate::ssh::Login, tauri::AppHandle};

#[cfg(target_os = "android")]
#[path = "credentials_android.rs"]
mod android;
#[cfg(target_os = "android")]
pub use android::{forget, load, plugin, save};

pub fn account(host: &str, port: u16, username: &str) -> String {
    serde_json::json!([host.trim().to_lowercase(), port, username.trim()]).to_string()
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
mod platform {
    use super::Login;
    use security_framework::passwords::{
        delete_generic_password, generic_password, set_generic_password, PasswordOptions,
    };
    use zeroize::Zeroizing;

    const SERVICE: &str = "dev.happiest.prototype.ssh";
    const ITEM_NOT_FOUND: i32 = -25300;

    pub fn load(account: &str) -> Result<Login, String> {
        let options = PasswordOptions::new_generic_password(SERVICE, account);
        let data = Zeroizing::new(generic_password(options).map_err(|error| {
            if error.code() == ITEM_NOT_FOUND {
                "钥匙串中没有此连接的凭据，请重新输入密码或私钥。"
            } else {
                "无法读取系统钥匙串，请解锁设备或重新输入凭据。"
            }
        })?);
        serde_json::from_slice(&data).map_err(|_| "无法读取已保存的 SSH 凭据。".into())
    }

    #[cfg(target_os = "macos")]
    pub fn save(account: &str, data: &[u8]) -> Result<(), String> {
        set_generic_password(SERVICE, account, data)
            .map_err(|_| "已连接，但未能将凭据存入 macOS 钥匙串。".into())
    }

    #[cfg(target_os = "ios")]
    pub fn save(account: &str, data: &[u8]) -> Result<(), String> {
        use security_framework::{
            access_control::{ProtectionMode, SecAccessControl},
            passwords::set_generic_password_options,
        };
        let error = |_| "已连接，但未能将凭据存入 iOS 钥匙串。".to_owned();
        let mut options = PasswordOptions::new_generic_password(SERVICE, account);
        match generic_password(PasswordOptions::new_generic_password(SERVICE, account)) {
            Ok(existing) => {
                drop(Zeroizing::new(existing));
                set_generic_password(SERVICE, account, data).map_err(error)
            }
            Err(status) if status.code() == ITEM_NOT_FOUND => {
                options.set_access_control(
                    SecAccessControl::create_with_protection(
                        Some(ProtectionMode::AccessibleWhenUnlockedThisDeviceOnly),
                        0,
                    )
                    .map_err(error)?,
                );
                set_generic_password_options(data, options).map_err(error)
            }
            Err(status) => Err(error(status)),
        }
    }

    pub fn forget(account: &str) -> Result<(), String> {
        match delete_generic_password(SERVICE, account) {
            Ok(()) => Ok(()),
            Err(error) if error.code() == ITEM_NOT_FOUND => Ok(()),
            Err(_) => Err("无法从系统钥匙串移除凭据。".into()),
        }
    }
}

#[cfg(not(any(target_os = "macos", target_os = "ios", target_os = "android")))]
mod platform {
    use super::Login;

    pub fn load(_account: &str) -> Result<Login, String> {
        Err("此设备的凭据需要重新输入。".into())
    }

    pub fn save(_account: &str, _data: &[u8]) -> Result<(), String> {
        Err("此设备暂不支持保存凭据。".into())
    }

    pub fn forget(_account: &str) -> Result<(), String> {
        Ok(())
    }
}

#[cfg(not(target_os = "android"))]
pub async fn load(_app: &AppHandle, account: &str) -> Result<Login, String> {
    platform::load(account)
}

#[cfg(not(target_os = "android"))]
pub async fn save(_app: &AppHandle, account: &str, data: &[u8]) -> Result<(), String> {
    platform::save(account, data)
}

#[cfg(not(target_os = "android"))]
pub async fn forget(_app: &AppHandle, account: &str) -> Result<(), String> {
    platform::forget(account)
}

#[cfg(target_os = "macos")]
pub(crate) use platform::{load as migration_load, save as migration_save};

#[cfg(all(test, target_os = "macos"))]
#[test]
#[ignore = "requires an unlocked local macOS login keychain"]
fn macos_keychain_round_trip() {
    use platform::{forget, load, save};
    let account = format!("happiest-test-{}", uuid::Uuid::new_v4());
    let password = "temporary test credential";
    let payload = serde_json::to_vec(&Login::Password {
        password: password.to_owned(),
    })
    .unwrap();
    save(&account, &payload).unwrap();
    let loaded = load(&account);
    forget(&account).unwrap();
    assert!(matches!(loaded, Ok(Login::Password { password: actual }) if actual == password));
    assert!(load(&account).is_err());
}
