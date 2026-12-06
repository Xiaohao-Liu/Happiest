# Releases

Newest first. Dev agents add an entry for each packaged version; Git Sync publishes them to GitHub.

## 0.2.10 — 2026-12-06

- Android HD restores the normal sidebar size at the default 100% scale.
- **Settings → General → Interface scale** shows the saved percentage and applies it to the full HD workbench, including the terminal and dialogs. Options range from 70% to 120%.
- Checks: `npm run build`, `cargo test --lib` (44 passed, 18 ignored), and browser checks for full-workbench scaling and switching back to the standard layout. The packaged APK passed checks at 70%, 80%, and 120% on an Android 15 Pixel Tablet emulator with WebView 124, including touch resizing and persistence after reload. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2010, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.9 — 2026-12-06

- Dia browser is now a card under **Settings → Plugins** on Mac. Its existing controls and permissions are available in the same card.
- Space dots and the space name stay at the top while the session list scrolls. On Android HD, the sidebar renders at 70% scale and takes less width by default. The resize handle uses the displayed width, including on older WebViews.
- Mac lists all paired devices with sync on or off. Offline rows are dimmed, unpairing works with sync off, and the Send update action is hidden while sync is off.
- Checks: `npm run build`, `cargo test --lib` (44 passed, 18 ignored), and `paired_phone_drives_a_mac_session_without_ssh` passed. Browser fixtures covered fixed headers, space swipes, the Plugins card, and unpairing while sync is off. The packaged APK was checked on the Android 15 Pixel Tablet emulator with WebView 124 for HD scaling, settings taps, and touch resizing. The Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2009, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.8 — 2026-12-06

- Fix Dia browser never connecting: Dia's Chromium build reads user-level native messaging hosts from `~/Library/Application Support/Google/Chrome/NativeMessagingHosts`, not its own profile. The host is now registered there (the file only allows the Dia Browser extension ID); the registration under `Dia/User Data` is kept and the unused `Dia/NativeMessagingHosts` one is dropped. Existing installs are rewritten on the next app launch because the upgrade check now also compares the registration files.
- Extension 1.0.1: when disconnected, the popup shows the reason inline instead of only in a tooltip. Reload Dia Browser in `chrome://extensions` after updating.
- Verified in Dia 1.56.2 itself: the host launches, `dia-browser status` and `tabs` return the live tabs.
- Checks: `npm run build`; `cargo test --lib` (43 passed, install test now also covers a missing registration file); `paired_phone_drives_a_mac_session_without_ssh` passed; Mac app ad-hoc signed and verified; APK verified (versionCode 2008, same signing certificate).
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.7 — 2026-12-06

- New **Dia browser** (`extensions/dia-browser`, formerly Page Desk): local agents use the `dia-browser` command to list tabs, open pages, read rendered pages (Markdown/text/HTML, optional CSS selector), `fetch` URLs with the user's Dia session (downloads/exports up to 40 MB), and focus/pin/move/close tabs. No site-specific commands; the Overleaf-only snapshot was removed.
- Architecture: Dia extension (MV3, fixed ID `caehegedeikdcljpfoolicpleeejbcnk`) ↔ native messaging host ↔ Unix socket `~/.local/share/happiest/dia-browser/dia.sock` (0600) ↔ CLI. Host and CLI are one Python script (`src-tauri/src/dia-browser.py`). Dia starts the host on demand; nothing stays resident and Happiest does not need to be running.
- Access: every new site needs approval in a Dia window (deny / allow 10 min for that session / always allow); redirects to another site ask again; closing a user's own tab needs confirmation. The allow-all switch exists only in the extension popup — Happiest and agents can only revoke. No cookie access; page content is returned labelled as untrusted web data.
- Mac *Settings → Dia browser*: install the host (extension files, Dia `NativeMessagingHosts` registration, `~/.local/bin/dia-browser` link), load instructions, connection status, allowed sites with revoke, recent access log, and a copyable note for agents. Installed files refresh automatically on app launch when their contents change.
- Tied helper version 8: on the Mac, the Tied context tells members about `dia-browser`.
- Settings category bar now fits five tabs; README (EN/中文), DESIGN.md (glossary + section) and DEVELOPMENT.md updated.
- Checks: `npm run build`; `cargo test --lib` (43 passed, incl. extension ID/key match and install layout); `paired_phone_drives_a_mac_session_without_ssh` passed; end-to-end run in Chrome for Testing with the real extension and host (approval window, temporary/always grants, deny, Markdown read of Wikipedia, JSON fetch, open/pin/move/focus/close, revoke/restrict). Not yet verified inside Dia itself. Mac app ad-hoc signed and verified; APK verified (versionCode 2007, same signing certificate).
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.6 — 2026-12-06

- Android now ships as one universal APK (`dev.happiest.prototype`, “Happiest”) instead of separate standard and HD builds. The layout is chosen at runtime: screens whose shortest side is at least 600 dp start in the HD layout, others in the standard layout, and *Settings → General → Mobile layout* overrides it. `node scripts/android-build.mjs` takes no variant argument and rejects `hd`.
- Mac *LAN sync* no longer labels devices as standard/HD; existing installs of the old HD app are marked “Legacy HD app”.
- AGENTS.md, README (EN/中文), DESIGN.md and DEVELOPMENT.md updated for the single APK.
- Migration: phones with the standard app upgrade in place. The old “Happiest HD” app is a separate app with its own pairing and SSH logins; install the universal APK, pair and sign in again, then uninstall Happiest HD.
- Checks: `npm run build`, `cargo test --lib` (41 passed), `paired_phone_drives_a_mac_session_without_ssh` passed; Mac app ad-hoc signed and verified; APK verified (versionCode 2006, same signing certificate).
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.5 — 2026-12-05 (synced)

- README rewritten as bilingual pages: `README.md` (English) and `README.zh-CN.md` (简体中文), with a hero banner, a Mermaid architecture diagram, and screenshots rendered from the real UI components in `docs/images/`. The Tied features, remote hosts, monitor and glossary are now documented.
- Fixed the Tied Monitor model menu wrapping onto two lines in English (`.monitor-controls` select is wider and single-line).
- Checks: `npm run build`, `cargo test --lib` (41 passed), `paired_phone_drives_a_mac_session_without_ssh` passed; Mac app ad-hoc signed and verified; both APKs verified (versionCode 2005, same signing certificate).
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`, `dist-mobile/Happiest-HD-Android-arm64.apk`.

## 0.2.4 — 2026-12-05 (synced)

- Initial import to GitHub and release v0.2.4.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`, `dist-mobile/Happiest-HD-Android-arm64.apk`.
