# Releases

Newest first. Dev agents add an entry for each packaged version; Git Sync publishes them to GitHub.

## 0.2.18 — 2026-12-06

- Upgraded **Anonymous temporary session** (匿名临时会话) to strict identity isolation: leaving the directory blank (the default in anonymous mode, separate from the normal session directory) launches inside a fresh empty `/tmp/happiest-anon-XXXXXX` directory that is cleaned up automatically on exit, so no username, project path, or repo rules leak to the agent.
- Enabled per-agent isolation while preserving existing login auth: Claude Code launches with `--restricted --disable-slash-commands --strict-mcp-config --no-session-persistence` (no skills, MCP, personal settings, or shell/code-running tools); Codex launches with an isolated temporary `CODEX_HOME` containing only a copy of `auth.json` plus `-s read-only`, `features.plugins=false`, and `features.skip_host_skill_discovery=true` (cleaned up on exit); Antigravity launches with `--sandbox` and an unset `HAPPIEST_AGY_SESSION_ID` (with a UI note that interactive `agy` cannot yet disable user-level skills).
- Updated the anonymous session dialog hints, directory placeholder, terminal header, rail hover card, and `DESIGN.md` glossary to reflect isolated `/tmp` defaults.
- Checks: `npm run build`, `cargo test --lib` (46 passed, 19 ignored, including updated `builds_ephemeral_agent_commands_without_tmux` unit test). Browser fixtures verified empty-directory default and isolated launch behavior. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2018, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.17 — 2026-12-06

- Added **Anonymous temporary session** (匿名临时会话) support to the Create/Select Session dialog via a subtle Ghost icon toggle right beside **Resume existing session** and **New session** (and beside **New session** on direct SSH machines).
- Anonymous temporary sessions start the selected Agent (Claude Code, Codex, or Antigravity) directly in a temporary PTY without tmux, Happiest hooks, recent-session history, spaces, pins, or sync; Claude Code automatically passes `--no-session-persistence` when supported, and closing the session discards it cleanly.
- Updated the sidebar, collapsed rail, hover card, and terminal header to display the Agent icon with a subtle Ghost badge and working directory for active anonymous temporary sessions. Added the term to the `DESIGN.md` glossary.
- Checks: `npm run build`, `cargo test --lib` (46 passed, 19 ignored, including new `builds_ephemeral_agent_commands_without_tmux` unit test). Browser fixtures verified toggling the Ghost icon, hiding history/tag fields, dispatching `open_temporary_terminal` with `{ agent, cwd }`, and displaying the active anonymous session in both expanded sidebar and collapsed rail. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2017, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.16 — 2026-12-06

- Hid scrollbars on the sidebar and collapsed session rail (`scrollbar-width: none` / zero-width WebKit scrollbar) so scrolling takes zero horizontal space and tiles stay centered.
- Clicking the bottom-left session activity pill in rail mode now opens a floating **Session activity** popover right beside the rail (with **Mark all as read** and direct session switching) instead of expanding the sidebar.
- Checks: `npm run build`, `cargo test --lib` (45 passed, 19 ignored). Browser fixtures verified 0 px rail scrollbar layout width and that clicking the activity pill opens the floating popover while keeping the rail collapsed. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2016, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.15 — 2026-12-06

- Refined the collapsed session **rail** layout: status indicators now sit independently in each tile's top-left corner while the Agent icon is centered, with optional review/pin badges in the top-right corner.
- Space dots in the rail now stay on a single horizontally scrollable row with soft left/right edge fading, automatically centering the active space when switching.
- Hovering or long-pressing a Tied member tile (or folded Tied group) now shows the Tied group's context directly in the floating card — machine, shared tags, collaboration mode, members with live status, remote host readiness, mainline summary, and quick links to Tied settings/inbox.
- Decluttered the rail footer to a single two-button row (**New session** and **More** popover containing Refresh, Machine overview, Temporary terminal, Settings, and Expand sidebar), reserving the activity pill for actionable waiting/finished items.
- Checks: `npm run build`, `cargo test --lib` (45 passed, 19 ignored). Browser fixtures verified top-left status indicators with centered icons, single-row faded space dots across 6 spaces, Tied hover cards with group context, compact More menu, and both light and dark themes. The `0.2.15` APK passed real touch drag-to-snap and 80%-scale long-press checks on an Android 15 Pixel Tablet emulator. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2015, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.14 — 2026-12-06

- The left session sidebar can now collapse into a compact **rail** on Mac desktop and Android HD split layouts, freeing more width for the terminal while keeping spaces, status shapes, attention badges, agent icons, short names or Tied roles, group/Tied boundaries, and core actions visible.
- Toggle the rail from the sidebar header button, with `⌘\` (`Ctrl+\` on non-Mac), or by dragging the resize divider below 112 px (drag past 118 px to expand and restore the previous width). Collapsed state is saved per device.
- Click a rail tile to switch sessions; hover or right-click on Mac (long-press on Android HD) opens a floating session card with full details and actions (pin, edit name and tags, move to space, copy folder/ID, end and remove). Updated `DESIGN.md` (glossary, ASCII layout, and rail rules) and bilingual READMEs.
- Checks: `npm run build`, `cargo test --lib` (45 passed, 19 ignored). Browser fixtures verified scrolling with fixed space headers, shape-coded status and attention markers, Tied groups, collapsed group pills, duplicate-name disambiguation, hover/right-click cards, keyboard shortcuts, drag-to-snap, reload persistence, and both light and dark themes. The packaged APK was verified on an Android 15 Pixel Tablet emulator in HD layout (100% and 80% scale) for real touch drag-to-snap and long-press session cards. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2014, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.13 — 2026-12-06

- The terminal's **Add files** button opens a dialog with a drop zone, image paste, a local file picker, and a picker that starts in the session directory.
- Uploaded and selected paths appear beside the terminal for copying or insertion. Android's local picker accepts multiple files for direct SSH sessions.
- Checks: `npm run build`, `cargo test --lib` (45 passed, 19 ignored), the local SFTP byte-upload test, and the isolated paired-phone integration test passed. Browser fixtures covered image paste and drop, local picker cancellation, session directory selection, and multiple Android files in phone and HD layouts. Both packages passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2013, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.12 — 2026-12-06

- On Mac, double-click a standalone web preview's title bar to maximise the window. Double-click again to restore its previous size.
- Removed the terminal's bottom input mode strip and reclaimed its space. The title-bar control still switches between browsing and typing.
- Checks: `npm run build`, `cargo test --lib` (45 passed, 18 ignored), and the isolated paired-phone terminal integration test passed. Browser fixtures verified the title-bar double-click dispatch and the terminal controls in Mac, Android phone, and Android HD layouts. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2012, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.11 — 2026-12-06

- Mac **Settings → Plugins** shows the plugin name, installation state, and install or uninstall actions. Click an installed plugin to open its details, including Dia connection status, site approvals, and recent access.
- Uninstall disconnects the Dia integration and removes the files and native messaging registration installed by Happiest. The extension entry can be removed separately in Dia.
- Checks: `npm run build` and `cargo test --lib` (45 passed, 18 ignored), including a temporary installation and uninstall test. Browser fixtures verified list and detail navigation, focus return, and the installation and confirmation flows in both themes. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2011, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.10 — 2026-12-06 (synced)

- Android HD restores the normal sidebar size at the default 100% scale.
- **Settings → General → Interface scale** shows the saved percentage and applies it to the full HD workbench, including the terminal and dialogs. Options range from 70% to 120%.
- Checks: `npm run build`, `cargo test --lib` (44 passed, 18 ignored), and browser checks for full-workbench scaling and switching back to the standard layout. The packaged APK passed checks at 70%, 80%, and 120% on an Android 15 Pixel Tablet emulator with WebView 124, including touch resizing and persistence after reload. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2010, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.9 — 2026-12-06 (synced)

- Dia browser is now a card under **Settings → Plugins** on Mac. Its existing controls and permissions are available in the same card.
- Space dots and the space name stay at the top while the session list scrolls. On Android HD, the sidebar renders at 70% scale and takes less width by default. The resize handle uses the displayed width, including on older WebViews.
- Mac lists all paired devices with sync on or off. Offline rows are dimmed, unpairing works with sync off, and the Send update action is hidden while sync is off.
- Checks: `npm run build`, `cargo test --lib` (44 passed, 18 ignored), and `paired_phone_drives_a_mac_session_without_ssh` passed. Browser fixtures covered fixed headers, space swipes, the Plugins card, and unpairing while sync is off. The packaged APK was checked on the Android 15 Pixel Tablet emulator with WebView 124 for HD scaling, settings taps, and touch resizing. The Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2009, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.8 — 2026-12-06 (synced)

- Fix Dia browser never connecting: Dia's Chromium build reads user-level native messaging hosts from `~/Library/Application Support/Google/Chrome/NativeMessagingHosts`, not its own profile. The host is now registered there (the file only allows the Dia Browser extension ID); the registration under `Dia/User Data` is kept and the unused `Dia/NativeMessagingHosts` one is dropped. Existing installs are rewritten on the next app launch because the upgrade check now also compares the registration files.
- Extension 1.0.1: when disconnected, the popup shows the reason inline instead of only in a tooltip. Reload Dia Browser in `chrome://extensions` after updating.
- Verified in Dia 1.56.2 itself: the host launches, `dia-browser status` and `tabs` return the live tabs.
- Checks: `npm run build`; `cargo test --lib` (43 passed, install test now also covers a missing registration file); `paired_phone_drives_a_mac_session_without_ssh` passed; Mac app ad-hoc signed and verified; APK verified (versionCode 2008, same signing certificate).
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.7 — 2026-12-06 (synced)

- New **Dia browser** (`extensions/dia-browser`, formerly Page Desk): local agents use the `dia-browser` command to list tabs, open pages, read rendered pages (Markdown/text/HTML, optional CSS selector), `fetch` URLs with the user's Dia session (downloads/exports up to 40 MB), and focus/pin/move/close tabs. No site-specific commands; the Overleaf-only snapshot was removed.
- Architecture: Dia extension (MV3, fixed ID `caehegedeikdcljpfoolicpleeejbcnk`) ↔ native messaging host ↔ Unix socket `~/.local/share/happiest/dia-browser/dia.sock` (0600) ↔ CLI. Host and CLI are one Python script (`src-tauri/src/dia-browser.py`). Dia starts the host on demand; nothing stays resident and Happiest does not need to be running.
- Access: every new site needs approval in a Dia window (deny / allow 10 min for that session / always allow); redirects to another site ask again; closing a user's own tab needs confirmation. The allow-all switch exists only in the extension popup — Happiest and agents can only revoke. No cookie access; page content is returned labelled as untrusted web data.
- Mac *Settings → Dia browser*: install the host (extension files, Dia `NativeMessagingHosts` registration, `~/.local/bin/dia-browser` link), load instructions, connection status, allowed sites with revoke, recent access log, and a copyable note for agents. Installed files refresh automatically on app launch when their contents change.
- Tied helper version 8: on the Mac, the Tied context tells members about `dia-browser`.
- Settings category bar now fits five tabs; README (EN/中文), DESIGN.md (glossary + section) and DEVELOPMENT.md updated.
- Checks: `npm run build`; `cargo test --lib` (43 passed, incl. extension ID/key match and install layout); `paired_phone_drives_a_mac_session_without_ssh` passed; end-to-end run in Chrome for Testing with the real extension and host (approval window, temporary/always grants, deny, Markdown read of Wikipedia, JSON fetch, open/pin/move/focus/close, revoke/restrict). Not yet verified inside Dia itself. Mac app ad-hoc signed and verified; APK verified (versionCode 2007, same signing certificate).
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.6 — 2026-12-06 (synced)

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
