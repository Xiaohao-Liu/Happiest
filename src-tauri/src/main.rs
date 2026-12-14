#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "macos")]
    if std::env::args().nth(1).as_deref() == Some("--migrate-ssh-key-login") {
        std::process::exit(happiest_lib::ssh_key_migration::run());
    }
    happiest_lib::run();
}
