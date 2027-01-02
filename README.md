<p align="center">
  <img src="docs/images/readme-hero-en.png" alt="Happiest: your agents, one team, every handoff your call" width="100%">
</p>
<p align="center"><b>English</b> · <a href="README.zh-CN.md">简体中文</a></p>
<p align="center">
  <img alt="Platforms: macOS and Android" src="https://img.shields.io/badge/macOS%20%2B%20Android-1f1d2b?style=flat-square">
  <img alt="Human-approved collaboration" src="https://img.shields.io/badge/collaboration-human%20approved-8366e6?style=flat-square">
</p>

**Turn Claude Code, Codex, and Antigravity into your team.** Organize agents into Tied groups, delegate within a group, and connect teams across projects and machines. Happiest relays the tasks. You review the content, decide where it goes, and let the work continue.

Shape your workspace with Spaces and plugins for browsing, papers, and plans. When you leave your desk, pick up the same session on your phone.

![Happiest workspace with a Tied group, member status, Spaces, and a native agent terminal](docs/images/readme-workspace-en.png)

| Core feature | What you can do |
| --- | --- |
| **[Project canvas](docs/project-canvas.md#project-canvas)** | Explore the project map or link sessions across Spaces. Pin files, annotate results, and review the exact draft before filling one agent’s CLI. |
| **Tied groups and cross-group collaboration** | Mix agents and connect teams across projects and machines through Happiest. |
| **Tied Auto Mode** | Mac fills idle terminals by default. Turn it off per group for manual review. Press Enter to submit. |
| **Plugins for your workflow** | Enable Dia browser, Overleaf, and Todos, or develop plugins for the way you work. |
| **Spaces you can make your own** | Customize names, colors, and appearance; organize sessions, teams, and pages; move smoothly between tasks. |
| **Phone and desktop sync** | Pair Mac and Android by QR code, sync workspace and session records, and resume terminals from your phone. |
| **[Remote workspaces](docs/remote-workspace.md)** | Run Happiest Server on Linux or WSL2 and connect your Mac and Android directly over Tailscale. Sessions and scheduled work continue when the Mac is off. |

### Connect a remote workspace

Start `./happiest-server serve --listen 100.90.1.7 --name workstation` with an address assigned to your Linux host. In another terminal, run `./happiest-server pair --address workstation:46987 --role owner` with a name reachable from your Mac. In **Settings → Workspace**, check the fingerprint and pair. Generate a new invitation for each phone with `--role control --qr`.

To move existing settings to an empty host, choose **Preview migration** before opening it. Copying sign-ins is optional. Check the remote workspace before deciding whether to clear the local copy. Clearing needs separate confirmation and keeps the backup, project files, Keychain and running Mac processes. See the [setup and recovery guide](docs/remote-workspace.md) for port routing, permissions and migration scope.

## Tied: connect agents, projects, and machines

Let Claude Code review, Codex implement, and Antigravity research. Each keeps its native CLI and uses the same task handoff format to collaborate.

**Divide work within a group. Collaborate between groups.** A Tied group organizes sessions on one machine in one Space. Bridges connect groups in different Spaces, projects, and machines. Keep the agents and project locations that suit each team.

```mermaid
flowchart LR
  subgraph A["Payments · Mac · checkout-service"]
    Claude["Claude Code · Reviewer"]
    Codex["Codex · Builder"]
  end
  subgraph B["Perf Lab · Linux · load tests"]
    Agy["Antigravity · Lead (liaison)"]
    Analyst["Codex · Analyst"]
  end
  Claude --> H["Happiest relay"]
  Codex --> H
  Agy --> H
  Analyst --> H
  H -->|Auto Mode| Terminal
  H -->|Manual| Review{"You review the task"}
  Review -->|Approve| Terminal["Stage in the member or liaison terminal"]
  Terminal --> Enter["You press Enter to begin"]
  Review -->|Reject| Stop["No delivery"]
```

<table>
  <tr>
    <td width="50%"><img src="docs/images/readme-tied-en.png" alt="Tied collaboration canvas with roles and allowed task routes"></td>
    <td width="50%"><img src="docs/images/readme-bridge-en.png" alt="Cross-group settings with a public group name, liaison, and allowed destinations"></td>
  </tr>
  <tr>
    <td><b>Within a group:</b> assign roles and define who can send tasks to whom.</td>
    <td><b>Between groups:</b> choose a liaison and explicitly allow destination groups.</td>
  </tr>
</table>

Share what the task needs: its goal, known conditions, deliverable location, and acceptance criteria. Other groups are addressed by name and liaison role; they do not need to expose their full roster, machine details, or conversation history. Reference repository branches and output locations to hand over code or data.

Happiest on the Mac relays cross-group work, so the Mac must stay online for delivery across machines. Groups do not need to exchange login credentials, and remote machines do not need a resident Happiest service.

## Agents propose. You review.

Tied Auto Mode is on by default for new and existing groups. Turn it off under Tied settings → Collaboration and save to review each task. While the Mac workbench is visible and Tied settings are closed, it fills an empty, idle CLI without switching tabs. Click Filled in the sidebar to inspect the draft and **press Enter to submit**. Both groups must enable Auto Mode for a bridge. Flagged cross-group text and member changes require manual review.

![Tied inbox showing a cross-group task, its route and content, and review actions](docs/images/readme-approval-en.png)

The sidebar and board show who is running, waiting for input, or finished. Enable Monitor for a one-line mainline and each member's to-do and completed items. Recipients do not need to send an automatic reply; you or the initiating agent inspect the deliverable.

These review controls cover collaboration delivery and plugin authorization or change approval. Commands inside an agent terminal follow that CLI's own permission settings.

## Work in parallel and review every change

- **Parallel worktrees.** When you start a session in a git repository, turn on **Work in a new worktree**. Happiest creates `<repo>.worktrees/<name>` on branch `happiest/<name>`, copies the ignored files listed in `.worktreeinclude`, and shows the branch on the session. Ending the session removes the worktree only when nothing would be lost; otherwise it asks twice. Nothing is committed, pushed, or merged for you.
- **Review AI changes.** The terminal title bar counts the changed files and lines. Open the review panel, drag over line numbers (or press `c`) to leave comments, then send them all at once: each comment carries `file:line` and the code, and lands in the agent's terminal for you to submit.
- **Agents can ask for helpers.** In a Tied group you can allow a member to request a new member (`spawn`) or to retire one it started (`retire`). Requests wait in the inbox; you can edit the role, agent, worktree, and first task before approving.
- **Jump anywhere with ⌘T.** Sessions that need you come first. Type to find sessions, Spaces, Tied groups, machines, worktrees, plugins, and settings pages; press Tab to filter by machine or Space, or start a new session from the search text.

## Extend your workflow with plugins

Enable and manage features in **Settings → Plugins**. Bring browsing, paper editing, and planning into the same workspace.

![Plugin settings for Dia browser, Overleaf, and Todos](docs/images/readme-plugins-en.png)

| Plugin | How it works |
| --- | --- |
| **Dia browser** | Agents read signed-in pages, download files, and manage tabs through Dia. You authorize new sites; cookies stay in the browser. In **design mode** (⌥⇧D) you click page elements, write what should change, and send them with screenshots to a session; form values are never read. |
| **Very Happy** | Sign in to the same account under Settings → Plugins → Very Happy on Mac or Android to open Web terminals and tmux sessions on existing daemons. Create agents from the workbench machine list for Tied. The phone can refresh the account’s machines independently. Each device keeps its own credentials in system-protected storage. |
| **Overleaf** | Grant a session access to a project. Keep the agent, TeX files and PDF in view. In [PDF design mode](docs/overleaf-paper-review.md), mark a passage or figure, link evidence, discuss alternatives beside the page, and turn a reply into an editable request. Approve edits, recompile, compare selections and save the PDF locally. |
| **Todos** | Choose an agent session to maintain your plans. A top island shows the current or next item; actions link to sessions or Tied groups. |

**If Very Happy reports a network restriction**, connect to an authorized network or VPN and select **Network access → Verify access**. You can also enter a pass issued for this device. During Google sign-in, copy the approval link into the browser profile you use for Very Happy and verify the fingerprint before approving.

![Overleaf workspace with an agent CLI, TeX file tree and editor, and PDF preview](docs/images/readme-overleaf-en.png)

Plugins share a settings entry point and provide the permissions and interactions their workflow needs. To add your own workflow, use the existing implementations as references: [plugin list components](src/plugin-settings.tsx), [Dia browser](extensions/dia-browser/README.md), and [Overleaf workspace](src/overleaf-workspace.tsx).

## Spaces: organize work your way

Give development, research, and writing their own Spaces. Customize each Space's name, color, light or dark appearance, grouping, and tag filter. Sessions, Tied groups, and web previews stay close to the work they belong to.

![Space settings with a name, appearance, color palette, grouping, and tag filter](docs/images/readme-spaces-en.png)

- **Pick up where you left off.** Switch with shortcuts, Space navigation, or Mac trackpad gestures. Each Space retains its sessions and layout; the last terminal snapshot appears before live output reconnects.
- **Choose your layout.** Use one terminal or a stacked split, resize the sidebar, and open multiple Mac windows. Hide the Mac sidebar and reveal it temporarily from the left edge.
- **Keep your place on each screen.** Space and session records are shared; the Space you are viewing stays independent in each window and on each device.
- **Keep output nearby.** Browse files, PDFs, Markdown, and images, or open remote web previews through SSH port forwarding. On the Mac, the preview's arrow button (⌥⇧D) opens the same design mode as Dia: pick several elements, write one request each, and send them with screenshots to a session you find by space, group or Tied role.

## Continue the same session on your phone

Generate a QR code in **Settings → LAN sync** on Mac and scan it on Android. Sync machines, Spaces, names, tags, pins, and session records, then reconnect to a session already running on your Mac.

<table>
  <tr>
    <td width="30%" align="center"><img src="docs/images/readme-phone-en.png" alt="Android Space navigation, Tied groups, and session list" width="260"></td>
    <td width="70%"><img src="docs/images/readme-sync-en.png" alt="Mac LAN sync settings showing paired phone and tablet connection status"></td>
  </tr>
  <tr>
    <td><b>Phone:</b> browse your team and reconnect to a terminal.</td>
    <td><b>Desktop:</b> manage paired devices and sync connections.</td>
  </tr>
</table>

Sessions live in tmux, so closing a Happiest window does not stop the agent. The phone accesses Mac sessions over the paired encrypted connection, without enabling macOS Remote Login. Connect to other machines directly using SSH credentials stored on the phone. One Android APK serves phones and tablets with standard and HD layouts.

Mac sessions and the cross-group relay need the Mac online. Direct SSH sessions need the target machine reachable from the phone. Builds are available for macOS and Android; iOS distribution still requires its own build and signing.

## Get started

1. **Add machines and sessions.** Mac detects the local machine automatically; add others over SSH. Choose an installed Claude Code, Codex, or Antigravity CLI and a project directory.
2. **Create your Spaces.** Organize sessions by project or type of work, then choose appearance and layout.
3. **Build a Tied group.** Tie a new session to an existing one, or add sessions on the same machine and in the same Space. Assign roles and allowed routes.
4. **Connect other groups.** In Tied's **External** settings, set a group name, choose a liaison, and allow destination groups. When the other group's profile is ready, start handing work across groups.
5. **Continue in the terminal.** Inspect the filled task and press Enter. Review pending items in the inbox.

Session machines need the relevant agent CLI, tmux, and Python 3 for status tracking. Local sessions do not require an SSH server.

## Build from source

For macOS, install Node.js compatible with the project's Vite version, Rust stable, and Apple Command Line Tools.

```sh
npm ci
npm run tauri -- dev
npm run tauri -- build --debug --bundles app
```

The app is written to `src-tauri/target/debug/bundle/macos/Happiest.app`. See [DEVELOPMENT.md](DEVELOPMENT.md) for personal signing.

Android also requires the Android SDK, NDK, JDK 17, the Rust `aarch64-linux-android` target, and `JAVA_HOME`, `ANDROID_HOME`, and `NDK_HOME`.

```sh
node scripts/android-build.mjs
```

The APK is written to `dist-mobile/Happiest-Android-arm64.apk`.

<details>
<summary>Development checks</summary>

```sh
npm run check:rules
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

Use isolated environments for live SSH, Keychain, and device tests. Entry points and requirements are documented in [DEVELOPMENT.md](DEVELOPMENT.md).

</details>

| Document | Contents |
| --- | --- |
| [DESIGN.md](DESIGN.md) | Interaction rules, themes, and terminology |
| [DEVELOPMENT.md](DEVELOPMENT.md) | Architecture, checks, and verified CLI behavior |
| [RELEASES.md](RELEASES.md) | Version changes, validation, and build artifacts |
| [PERFORMANCE.md](PERFORMANCE.md) | Performance investigations |

<sub>Screenshots use the current application UI with isolated demonstration data. The collaboration diagram illustrates task handoffs. Built with Tauri, React, xterm.js, russh, and tmux.</sub>
