fn main() {
    for name in ["desktop", "happiest_server"] {
        println!("cargo:rustc-check-cfg=cfg({name})");
        println!("cargo:rustc-cfg={name}");
    }
    println!("cargo:rustc-check-cfg=cfg(mobile)");
}
