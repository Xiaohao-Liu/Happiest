fn main() {
    println!("cargo:rustc-check-cfg=cfg(happiest_server)");
    println!("cargo:rustc-check-cfg=cfg(happiest_glass)");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        use std::{env, process::Command};
        let out = env::var("OUT_DIR").unwrap();
        let arch = match env::var("CARGO_CFG_TARGET_ARCH").unwrap().as_str() {
            "aarch64" => "arm64",
            "x86_64" => "x86_64",
            _ => panic!("Unsupported macOS architecture"),
        };
        println!("cargo:rerun-if-changed=src/menu_bar.swift");
        println!("cargo:rerun-if-changed=src/mac_panels.swift");
        let target = format!("{arch}-apple-macosx11.0");
        println!("cargo:rerun-if-env-changed=DEVELOPER_DIR");
        println!("cargo:rerun-if-env-changed=SDKROOT");
        let sdk = Command::new("xcrun").args(["--show-sdk-version"]).output().unwrap();
        let major = String::from_utf8_lossy(&sdk.stdout).trim().split('.').next()
            .and_then(|n| n.parse::<u32>().ok()).unwrap_or_default();
        let mut swift = Command::new("xcrun");
        swift.args(["swiftc", "-parse-as-library", "-emit-library", "-static", "-O", "-target", &target]);
        if major >= 26 {
            swift.args(["-D", "HAPPIEST_GLASS"]);
            println!("cargo:rustc-cfg=happiest_glass");
        } else {
            println!("cargo:warning=Liquid Glass needs macOS SDK 26 or later. Using the classic Mac controls.");
        }
        let status = swift.args(["src/mac_panels.swift", "src/menu_bar.swift", "-o", &format!("{out}/libMacPanels.a")])
            .status().expect("Swift compiler required for macOS");
        assert!(status.success(), "Could not compile Mac panels");
        println!("cargo:rustc-link-search=native={out}");
        println!("cargo:rustc-link-lib=static=MacPanels");
        let compiler = Command::new("xcrun").args(["--find", "swiftc"]).output().unwrap();
        let path = String::from_utf8(compiler.stdout).unwrap();
        let usr = std::path::Path::new(path.trim()).parent().unwrap().parent().unwrap();
        println!("cargo:rustc-link-search=native={}/lib/swift/macosx", usr.display());
        println!("cargo:rustc-link-search=native=/usr/lib/swift");
        println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");
    }
    tauri_build::build();
}
