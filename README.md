<p align="center">
  <img src="docs/images/hero.svg" alt="Happiest — every coding agent, every machine, one sidebar" width="100%">
</p>

<p align="center">
  <b>English</b> · <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-0.2.8-8366e6?style=flat-square">
  <img alt="Platforms" src="https://img.shields.io/badge/platforms-macOS%20%7C%20Android-1f1d2b?style=flat-square">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-24c8db?style=flat-square&logo=tauri&logoColor=white">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61dafb?style=flat-square&logo=react&logoColor=black">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-stable-b7410e?style=flat-square&logo=rust&logoColor=white">
</p>

**Happiest** manages **Claude Code**, **Codex** and **Antigravity** CLI sessions on your Mac and on every machine you can reach over SSH, from one sidebar. Sessions live in **tmux**, so they keep running when you close the app, and any client signed in as the same SSH user can pick up the very same agent — including your phone. Agents can also work **together** in a *Tied group*: they propose tasks to each other, you approve each one, and a small board keeps track of who is doing what.

<p align="center">
  <img src="docs/images/overview-en.png" alt="Happiest main window: a Tied group with live member status next to a Claude Code terminal" width="100%">
</p>

## ✨ Highlights

| | |
|---|---|
| 🖥️ **One sidebar, every machine** — local sessions use a native PTY, remote ones go over SSH; all of them are grouped by space, tag or folder with live status lights. | 🔁 **Sessions that survive** — detach or quit and the agent keeps running in tmux; reattach from the Mac or the phone, take over input when you need it. |
| 🤝 **Tied collaboration** — agents in the same group propose self-contained tasks; you approve each one before it is filled into the target terminal. | 📋 **Monitor & board** — an event-driven monitor summarises each member: running, background jobs, needs input, waiting for your decision, to-dos and done items. |
| 🌐 **Remote hosts** — let a Tied group reach extra servers over SSH (GPU boxes, data machines) without installing anything there. | 📱 **Android & LAN sync** — pair with a QR code; the phone opens Mac sessions directly and syncs machines, spaces, pins and recent sessions. |
| 🧭 **Dia browser** — agents read pages and download files through Dia with your logins, after you approve each site. | |

## 🧭 How it works

```mermaid
flowchart LR
  subgraph Clients
    Mac["💻 Happiest for Mac"]
    Phone["📱 Happiest for Android"]
  end
  Mac <-->|"LAN sync · TLS · QR pairing"| Phone
  Mac -->|"native PTY"| Local[("This Mac<br/>tmux")]
  Mac -->|"SSH"| Machine[("Machine<br/>tmux")]
  Phone -->|"SSH"| Machine
  Phone -.->|"through the paired Mac"| Local
  subgraph Tied["Tied group on a machine"]
    A["Claude Code"] <-->|"tasks you approve"| B["Codex"]
  end
  Machine --- Tied
  Tied -->|"ssh"| Hosts[("Remote hosts")]
```

- **Machines** are the devices registered in Happiest: this Mac, machines added over SSH, and a paired Mac seen from the phone.
- Every **session** is one agent CLI inside one tmux session. Happiest tracks its state through CLI hooks (Claude Code, Antigravity) or the Codex App Server.
- Nothing runs permanently on your machines besides tmux and the agents themselves; the helper scripts run only when an event happens.

> The words used across the app — machine, remote host, *needs input*, *exited* vs *offline*, task, approve — are defined in the [glossary](DESIGN.md#术语表).

## 🚀 Quick start

1. **Open Happiest.** This Mac is added automatically and the installed CLIs are detected. Local sessions need tmux but not macOS Remote Login.
2. **Add a machine** in *Settings → Machines → Add machine*. On Mac, choose an alias from your SSH config or enter an address, port and user. Verify the host key first, then sign in with a password, an OpenSSH key or interactive authentication. The machine list has a startup reconnect switch, and the sidebar shows cached sessions before it reconnects.
3. **Start a session** with *New session*: pick the machine, the agent and a project folder — or continue an existing conversation from *History*.
4. **Detach anytime.** The process keeps running in tmux. Reopen it from the sidebar; if another client is using it, you start read-only and can *Take over*.
5. **End and remove** a session from its ⋯ menu when you are done. The CLI's own history stays, so `claude --resume` or `codex resume` still work.

## 🤝 Tied: agents that work together

- Tied team, status, and send show a short result and what to do next. Use --json for a single structured response.


<table>
  <tr>
    <td width="50%"><img src="docs/images/canvas-en.png" alt="Tied settings: collaboration canvas with directed routes and remote hosts"></td>
    <td width="50%"><img src="docs/images/hosts-en.png" alt="Tied settings: remote hosts with status and one-time password setup"></td>
  </tr>
  <tr>
    <td><b>Collaboration canvas</b> — roles, open or directed collaboration, and the group's remote hosts.</td>
    <td><b>Remote hosts</b> — test reachability, confirm host keys, and set up key login once with a password.</td>
  </tr>
</table>

- **Create a group** by starting a new session tied to an existing one on the same machine and space. Members keep their own terminals, names and status; the sidebar draws them together with their roles.
- **Tasks, not chat.** A member runs `send` to propose a self-contained task (goal, scope, acceptance criteria). It lands in the group's **inbox**; you **approve** (optionally edit) or **reject** it. Approved tasks are **filled into** the target terminal and you press Enter. Recipients don't report back — the sender checks the result with `status`, the shared worktree or git.
- **Directed collaboration** turns the canvas into a DAG: an arrow means *may send tasks to*.
- **Monitor & board.** When enabled (Claude Haiku or Codex Luna), a monitor runs only when a member finishes a turn. In the active group each member gets an info bar — *running 12m*, *background @gpu-01*, *needs input*, *your decision*, *blocked* — plus to-do/done counts and a one-line mainline. Other groups open the same data as a compact board.
- **Remote hosts.** Add servers from the machine's `~/.ssh/config` or by hand. Agents reach them with plain `ssh`; long jobs run in remote tmux sessions named `tied-<role>-…`, which the board shows as background work. Happiest never stores or forwards passwords or keys — a password you type is used once to install the machine's public key.
- **Briefings** are injected through CLI hooks (Claude Code, Codex, Antigravity), so every member knows the roster, its allowed recipients and the available hosts.

## 🗂️ Sessions, spaces and machines

- Customize New Session, space and session navigation, and other bindings in **Settings → Shortcuts**. On Mac and Android HD each space remembers its single or stacked terminal layout.
- Right-click or long-press the terminal to copy recent context. **General** settings can disable OSC 52 clipboard writes.


- **Spaces** separate projects. Switch with the tabs at the top of the sidebar or by swiping; move sessions between spaces from the ⋯ menu. Each space remembers its grouping (by tag or folder) and filter.
- **Collapsible rail**: collapse the sidebar into a compact rail with the toolbar button, `⌘\` (`Ctrl+\` on non-Mac), or by dragging the resize divider past its minimum width (drag back out to restore). Each rail tile shows a shape-coded status indicator, attention badges (needs input, ready for review), the agent icon, and a short name or Tied role; hover or right-click on Mac (long-press on Android HD) opens the full session card with actions.
- **Status lights**: pulsing green = running, hollow green = background tasks, blinking blue = *needs input* (the CLI waits for a confirmation or choice), amber = idle, grey = unknown, red = unavailable. The activity bar at the bottom counts running, background and finished sessions in one line.
- **Pins, names and tags** sync across your devices. *End and remove* stops the session and removes it everywhere; a session whose process simply exited stays listed as *exited* and can be resumed.
- **Machine overview** shows connection, CLIs, sessions, CPU, memory and per-GPU utilisation (via `nvidia-smi`). *Remove machine* forgets a machine, its login, port forwards and session records on all devices — sessions and files on the machine are untouched.
- **Temporary terminal** opens a plain login shell on a machine, without tmux and without keeping a record.

<details>
<summary><b>More details on sessions</b></summary>

- *New session* inherits the machine, folder and tags of the session you have open. With no session selected on this Mac it opens *Continue a session*, searchable by CLI, title or folder; opening a history item passes the original session ID.
- Remote commands use the login shell's `PATH`, so CLIs installed through nvm, fnm, volta or bun are found. Status tracking needs `python3` on the machine; the machine overview shows the install command if it is missing.
- Claude Code sessions report state through session hooks; Codex sessions keep their native TUI while Happiest reads turns and background terminals from the Codex App Server over a forwarded Unix socket. Older sessions fall back to recent tmux activity.
- Antigravity uses Google's `agy`. Happiest adds its own status hook and keeps your existing hooks.
- *Add file* copies a file from the Mac into the session folder (asking before overwriting) and can insert its path into the prompt.
- The terminal font size defaults to 12 px; on the Mac use ⌘−, ⌘+ and ⌘0. ⌃⌘R types `/resume` to continue a conversation.
- Switching sessions shows the last terminal snapshot immediately, then the live screen once reattached.
</details>

## 📁 Files, ports and previews

- **Files** in the details pane browse the session folder or any path you can access, show files changed since the session started, and preview HTML (sandboxed), PDF, Markdown, images and text. Markdown previews load relative image paths from the machine hosting the document. Upload, create folders, rename and delete with confirmation.
- **Port forwarding** binds `127.0.0.1` on this device to a port on the machine over SSH. Localhost links printed in a remote terminal offer to reuse or create a forward and then open with the original path.
- **Web previews** open in the right pane or a separate window, can be minimised to the sidebar, and are restored on the next launch. Use the pointer button to pick an element and copy its selector, HTML and key styles, or insert them into the current agent's input. Double-click the separate window's title bar to toggle maximisation.
- In *Settings → General*, enable **Insert paths after dropping files** to fill the terminal input with paths after upload. Submit with Enter once you have reviewed the input.

## 🧭 Dia browser for agents

Agents on the Mac can read pages through your [Dia](https://www.diabrowser.com) browser, signed in as you — Overleaf, internal dashboards, anything you can open. They run the `dia-browser` command; a small Dia extension does the work and a native messaging host connects the two, so nothing stays running when Dia is closed.

```bash
dia-browser tabs --query overleaf
dia-browser read https://www.overleaf.com/project          # rendered page as Markdown
dia-browser fetch https://example.com/export.zip -o export.zip
```

- **You approve every new site** in a Dia window: deny, allow for 10 minutes, or always allow. Redirects to another site ask again. Agents can narrow access but never widen it.
- **Cookies and passwords stay in Dia.** Page content is labelled as web data, not instructions. Agents can open, focus, pin and move tabs; closing one of your tabs needs your OK.
- Open **Settings → Plugins** and install **Dia browser** from the list. Open its details for the connection status and load instructions, then load `~/.local/share/happiest/dia-browser/extension` in `chrome://extensions`. Tied members are told about the command automatically. Details in [extensions/dia-browser](extensions/dia-browser/README.md).

## Skills sync

**Settings → Skills** manages a Mac-owned library. Scan connected machines to import Skills, then select the machines and Agents that should receive them. Use the status table to review changes on a target. A paired phone can view the Mac’s sync status.

## Todos

Enable **Settings → Plugins → Todos** and choose a session on this Mac or another machine. The top island shows the time of the current or next item across spaces and reveals its title on hover. Send a short instruction from the bottom of the panel, ask the writer to update from the panel or plugin settings, or set a daily time while Happiest runs. The writer can run `happiest-todos help` and `happiest-todos show --json`. Stable item IDs retain completion status on rewrite. The board displays completion recorded by the writer CLI.

Actions can link to a session or `tied:group/role`. On Mac, Claude Haiku 5.5 and GPT-6 Luna can suggest links for actions with no exact match. Android follows its paired Mac, relays plan instructions to the Mac’s configured writer, and keeps the last synced plan for offline viewing. Manage Todos on the Mac. Today, Tomorrow and the rolling 14-day view organize plans by date. The writer supplies each dated plan.

## 📱 Android and LAN sync

- Edit the paired Mac’s name or address on the phone. The phone reconnects once the new address passes the existing pairing identity checks.


<p align="center">
  <img src="docs/images/settings-en.png" alt="Settings: general preferences and LAN sync with a paired phone" width="100%">
</p>

- **One app, two layouts**: a single APK works on phones and tablets. The standard layout shows the list, then the terminal; the HD layout shows sidebar and terminal side by side. Large screens start in HD, and you can switch any time in *Settings → General*. The back button walks back through dialogs, details and the terminal.
- **Pair** in *Settings → LAN sync* on the Mac by generating a one-time QR code (valid for 120 s) and scanning it with the phone. Machines, names, spaces, pins and recent sessions sync both ways.
- **Mac sessions without SSH.** Scanning authorises the phone to list, create, open, type into and end the Mac's Claude Code and Codex sessions over the paired, encrypted connection — Remote Login is not needed. Share the code only with trusted devices.
- **Public access** is optional: enable *Allow public connections* before generating the code, forward TCP 47728 to the Mac and enter the public IPv4 on the phone.
- **Other machines** are reached from the phone with its own SSH logins, stored in the Android Keystore (or the iOS Keychain).
- **Updates from the Mac**: *Send update* pushes a newer APK to a paired phone, which verifies size, SHA-256, package, version and signature before installing.

<details>
<summary><b>Sync details</b></summary>

- The phone syncs about every 8 seconds while in the foreground and immediately when it returns or the network comes back; synced records stay on the device when the Mac is offline.
- While a Mac terminal is open, phone and Mac exchange heartbeats every 15 s; after 45 s of silence the Mac releases the phone's terminal.
- Repeated failed pairings from one address are temporarily refused. Passwords and private keys never enter the synced data.
- Phones paired with 0.1.10 or earlier have no terminal access — generate a new code on the Mac and scan it again; pairing and pins are kept.
</details>

## 🔨 Build from source

**macOS** — Node.js (as required by Vite 7), Rust stable and the Apple Command Line Tools:

```sh
npm ci
npm run tauri -- build --debug --bundles app   # → src-tauri/target/debug/bundle/macos/Happiest.app
npm run tauri -- dev                           # local development
```

**Android** — Android SDK, NDK, **JDK 17** and the Rust `aarch64-linux-android` target, with `JAVA_HOME`, `ANDROID_HOME` and `NDK_HOME` set ([Tauri prerequisites](https://v2.tauri.app/start/prerequisites/#android)):

```sh
npm ci
node scripts/android-build.mjs   # → dist-mobile/Happiest-Android-arm64.apk (phones and tablets)
```

iPhone shares the mobile code; an iOS release still needs Xcode and signing.

## 🧪 Tests

```sh
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --lib
TMUX_TMPDIR=$(mktemp -d) cargo test --manifest-path src-tauri/Cargo.toml --lib \
  paired_phone_drives_a_mac_session_without_ssh -- --ignored
```

<details>
<summary><b>Keychain and live SSH tests</b></summary>

The Keychain test writes and removes a temporary item. The Codex hand-off test needs a dedicated SSH test account, a test key, a signed-in Codex and an empty project folder; it runs a real Codex session across two SSH connections and checks that the second client sees the first turn and the same tmux pane.

```sh
cargo test --manifest-path src-tauri/Cargo.toml --lib macos_keychain_round_trip -- --ignored

HAPPIEST_TEST_HOST=127.0.0.1 HAPPIEST_TEST_PORT=22 HAPPIEST_TEST_USER=your-ssh-user \
HAPPIEST_TEST_SSH_KEY=/path/to/test-private-key \
HAPPIEST_TEST_HOST_KEY=SHA256:your-verified-fingerprint \
HAPPIEST_TEST_CWD=/path/to/empty-test-project \
cargo test --manifest-path src-tauri/Cargo.toml --lib codex_context_survives_client_handoff -- --ignored
```

`paired_devices_exchange_records_and_gain_mac_terminal_access` covers one-time pairing, two-way merge and terminal authorisation; `silent_phone_is_released_from_the_mac_session` covers the heartbeat timeout (about 45 s).
</details>

## 📚 Documentation

| Document | What's inside |
|---|---|
| [DESIGN.md](DESIGN.md) | Interface rules, light and dark themes, and the **glossary** |
| [DEVELOPMENT.md](DEVELOPMENT.md) | Architecture, development checks, and verified CLI capabilities |
| [PERFORMANCE.md](PERFORMANCE.md) | Profiling notes |
| [RELEASES.md](RELEASES.md) | What changed in each packaged version |

<p align="center"><sub>Built with Tauri, React, xterm.js, russh and tmux.</sub></p>
