#!/bin/sh
# Isolated AppKit smoke test. No application, window, event loop, Tauri or real sessions.
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d "${TMPDIR:-/tmp}/happiest-native.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
cp probe.rs "$tmp/main.rs"
cd "$tmp"
cat >Cargo.toml <<'MANIFEST'
[package]
name="happiest-appkit-probe"
version="0.0.0"
edition="2021"
[[bin]]
name="probe"
path="main.rs"
[dependencies]
objc2="=0.6.5"
objc2-foundation="=0.3.2"
objc2-app-kit={version="=0.3.2", default-features=false, features=["NSTextField","NSControl","NSView","NSResponder","NSFont","NSWindow","objc2-core-foundation"]}
MANIFEST
CARGO_TARGET_DIR="$tmp/target" cargo run --offline --quiet
