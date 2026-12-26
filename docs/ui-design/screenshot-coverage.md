# Screenshot coverage (T-6, revised T-7)

- **Date:** 2026-12-26.
- **Baseline:** working tree `package.json` 0.4.9, including uncommitted changes. Git HEAD `d152e99` (0.4.6) is the committed base only.
- **Scope:** this maps captures to pages and states. It is evidence for the spec, not an acceptance of any page.

## Capture sets

| Set | Path (`dist-mobile/reviews/ui-audit-2026-12-26/`) | Count | Produced by |
|---|---|---|---|
| Owner baseline | `workspaces/`, `preview/`, `room/` | 106 + 27 + 13 = 146 | Audit2's runs of `scripts/test-space-workspaces.mjs` and the preview / Room tests (all PASS per Audit2) |
| **T-6/T-7 additions** | `coverage/` plus `coverage/manifest.json` | 43 captured, each having passed its on-screen check (one empty-credit capture has no check, and is marked so) | `scripts/capture-ui-coverage.mjs` plus the overlay `scripts/fixtures/ui-coverage-overlay.js` (both review-only) |

**What the manifest fields mean (T-7):**
- `captured: true` only means a PNG was written.
- `verified` names the on-screen check that passed before capture: for example, the intended tab has `aria-pressed=true`, or the expected text is present. If the check fails, nothing is captured, and the step is recorded with `captured: false` and the reason.
- A `verified` check is not a visual review. Visual observations are only the rows marked **S**.

**How the T-6 script works:**
- It reuses the isolated fixture `scripts/fixtures/space-workspaces.js`, so no real accounts, logins or user data are involved.
- It runs headless Chrome at a 1280×900 viewport (one capture is 760×900) and never focuses the desktop.
- Language and theme come from the fixture's URL parameters (`language=zh&theme=light`).
- **Overlay (T-7):** `?cov=` selects synthetic responses for one capture at a time: `overleaf-ok`, `overleaf-none`, `overleaf-fail`, `history-ok`, `history-empty`, `history-fail`, `group` (a gateway plus two members) and `slow` (holds the request open to show the loading state). There are no real accounts or cookies, and the shared fixture file is unchanged.
- It doesn't change any app code, version or release.
- To re-run it: `node scripts/capture-ui-coverage.mjs`. The output folder can be changed with `HAPPIEST_COVERAGE_OUT`.

**Evidence levels** (same as `coverage-review.md` §3a):
- **S:** screenshot captured and opened by me.
- **C:** captured but not opened by me yet. The file exists; there are no observations for it.
- **To verify:** no capture yet.

## Coverage map

### Main settings: all 8 sub-pages (`main.tsx:4230` nav; contents per row)
| Page | Source | en / dark | zh / light | Level | Observations |
|---|---|---|---|---|---|
| General | `main.tsx:4242` → `workbench-settings.tsx` | `coverage/settings-general-en-dark` | `coverage/settings-general-zh-light`, plus `workspaces/light-settings` | S | Grouped cards with consistent rows, segmented controls and toggles. |
| Sessions | `session-management.tsx` | ✔ | ✔ | S (zh) | Space list with drag handles and edit / delete icons; delete is grey, not destructive-styled. Search plus Space filter. |
| Machines | `main.tsx:3336` (`machineManagement`) | ✔ | ✔ | S (en, studio) | Row icons (info, refresh, bell) have **no visible text**, but they do have **aria names**: details `main.tsx:3380`, reconnect, mute. The details aria name is built as `machineName + " 的机器详情"`, so it is Chinese in the English UI. This is a code-level i18n gap, not a missing name. "Add machine group" and "Add machine" are adjacent with the same weight. |
| LAN sync | `lan-sync.tsx` | ✔ | ✔ | S (zh) | Off state, plus an empty "no paired devices" state. The only filled primary button in Settings ("生成配对二维码"). |
| Plugins list | `plugin-settings.tsx` | ✔ | ✔ | S (en) | Row pattern: icon, name and status. "Enable" sits beside the chevron on Todos and Experiments only. Dia shows a "Checking status…" loading state. |
| Skills | `skills-settings.tsx` | ✔ | ✔ | S (en) | Empty library ("0 pending") with two actions. |
| Shortcuts | `workbench-shortcuts.tsx` | ✔ | ✔ | S (zh) | The long list makes the dialog grow past the viewport, with internal scrolling. Key chips are consistent. |
| About | `about-settings.tsx` | ✔ | ✔ | S (zh) | Version 0.4.9 matches the working tree. |
| General, narrow window | `main.tsx` | `coverage/settings-general-narrow` (760 px) | — | C | |

**Cross-page finding (S):** the Settings dialog changes height on every tab and stays vertically centred, so the tab bar jumps up and down between tabs (compare `settings-sync-zh-light` with `settings-shortcuts-zh-light`). The spec should decide between a fixed height and top-anchoring.

### Plugin detail pages
| Plugin | Capture | Level | Observations |
|---|---|---|---|
| Todos | `coverage/plugin-todos` | S | Toggle, select and toggle rows. The disabled "Ask Agent to update" button has helper text below the card, outside it. "Back to plugins" shows a focus ring on open. |
| Experiments | `coverage/plugin-experiments` | S | Same pattern as Todos. |
| Very Happy | `coverage/plugin-very-happy` (en/dark), `coverage/plugin-very-happy-zh-light`, plus `workspaces/vh-mac-network` (403) | S (403), C (others) | 403: red banner, native disclosure triangle, and the destructive sign-out button isn't distinguished (see `coverage-review.md` §3b). |
| Overleaf: connected | `coverage/plugin-overleaf-connected` | S | Account label and server URL run together with no gap ("Lab account" immediately followed by the URL); the spacing is missing. "Sign out" is neutral-styled. |
| Overleaf: no account | `coverage/plugin-overleaf-none` | S | Intro text plus "Connect account" only, with no empty-state line saying no account is connected. |
| Overleaf: load failed | `coverage/plugin-overleaf-failed` | S | Full-width red block with an "Error: " prefix (from `String(failure)`), at a larger size than the session dialog's error, and with no Retry. |
| Overleaf: loading | `coverage/plugin-overleaf-loading` | S | **Looks identical to "no account"**: there's no loading indicator while accounts load. |
| (T-6 blank page) | — | Explained | The base fixture has no `accounts` answer for `overleaf_ui`, so the page got a non-array and rendered blank. That was a fixture gap, not an observed app state. |
| Dia browser | `settings-plugins-*` (row only) | To verify | The row stays at "Checking status…" because there's no native host in headless. The installed / not-installed detail needs native checking. |

### Machines and groups
| Item | Source | Capture | Level | Observations |
|---|---|---|---|---|
| Machine list (local + SSH) | `main.tsx` | `coverage/machines-studio` | S | See the Machines row above. |
| Add machine form | `machine-connection-form.tsx` | `coverage/machine-add-form` | S | "Choose from SSH config" is a compact button, while "Add from Tailscale" is full width: two widths for sibling actions. The sub-dialog's buttons and labels are a larger size than the Settings buttons. |
| Add machine group | `machine-group-settings.tsx` | `coverage/machine-group-form` | S | The primary "Create and open details" is disabled (muted) until fields are filled, with no hint saying why. |
| Machine list with a group | `main.tsx:3336` | `coverage/machines-group-list` | S | The gateway row reads "Lab · Studio". Members are not listed here; they appear in details. |
| Machine group details, with members | `main.tsx:2472` → `machine-group-settings.tsx` | `coverage/machine-group-details` | S | Opens as a right-hand panel **while the Settings modal stays open over it** and partly covers it. Members Lab GPU 1 and 2 each have terminal, forward and delete icons. In the English UI, the status block shows Chinese strings ("8 核", "1 分钟", "驱动未报告可用 GPU。"). "Remove machine" is red text, a third destructive style. |

### Session dialogs
| Item | Source | Capture | Level | Observations |
|---|---|---|---|---|
| Resume: list | `main.tsx:4319` dialog + `session-history.tsx` | `coverage/session-resume-list` | S | Rows show the agent icon, title, directory, date and arrow. The date uses the `zh-CN` format in the English UI (`session-history.tsx:12` hard-codes `Intl.DateTimeFormat("zh-CN")`). |
| Resume: empty | same | `coverage/session-resume-empty` | S | "This CLI has no local sessions to resume yet.": a plain-text empty state, with no action. |
| Resume: failed | same | `coverage/session-resume-failed` | S | Red block with the message, plus a text-link Retry. |
| Resume: loading | same | `coverage/session-resume-loading` | S | "Loading history…" as plain text, with no spinner. |
| New session form | `main.tsx:4348` | `coverage/session-new-form` | S | Tie-to selector, name, directory and tags. The primary button is labelled "Start Claude Code". |
| (T-6 raw error) | — | Explained | The T-6 "Cannot read properties of null" message came from the base fixture returning nothing for `local_session_history`. It is not evidence of app behaviour and has been replaced by the rows above. |
| Session rotation / edit | `session-rotation.tsx` | `workspaces/session-rotation`, `workspaces/session-edit-fallback` | C | |
| Rename, delete confirm, archive | `session-dialogs.tsx`, `session-archives.tsx` | `workspaces/archive-*` (archive only) | To verify (rename / delete) | |

### Tied settings: 5 tabs (`tied-settings.tsx`)
| Tab | en / dark | zh / light | Level | Observations |
|---|---|---|---|---|
| Collaboration | `coverage/tied-settings-collaboration` | `coverage/tied-settings-collaboration-zh-light` | S (zh) | "Tied 自动准入" uses a **native checkbox**, and its label wraps onto two lines ("自动准 / 入"). Every other boolean uses the toggle. Tied settings uses an explicit Cancel / Save footer, while app Settings applies immediately. That is a deliberate difference and **not a defect**; the spec only needs to state when each model applies. |
| External | `coverage/tied-settings-external` | — | C | |
| Remote hosts | `coverage/tied-settings-hosts` | — | S | Empty state text "No remote hosts yet." with an add button. The footer shows only Close here. |
| Sharing | `coverage/tied-settings-shared` | — | C | |
| Inbox | `coverage/tied-settings-inbox` | `coverage/tied-settings-inbox-zh-light` | S (en) | "Other groups awaiting approval: 1" sits directly above "The inbox is empty.", which reads as contradictory. The copy should say what's empty. |

Already in the owner set: Room tabs (`room/*`), approvals (`workspaces/tied-relay`, `tied-manual-filled`, `overleaf-approval`, `workflow-gate`), and phone workflow (`workspaces/workflow-phone*`).

### Error, empty and loading states
| State | Capture | Level |
|---|---|---|
| Error: network 403 | `workspaces/vh-mac-network`, `vh-phone-network` | S (mac) |
| Error: list load failure | `coverage/session-resume-failed`, `coverage/plugin-overleaf-failed` | S: two different error styles |
| Empty: LAN devices, Skills, remote hosts, inbox | `coverage/settings-sync-*`, `settings-skills-*`, `tied-settings-hosts`, `tied-settings-inbox` | S |
| Empty: quota credit | `coverage/state-empty-credit` | C |
| Loading: Dia status | `coverage/settings-plugins-*` | S |
| Loading: held requests | `coverage/session-resume-loading` (text), `coverage/plugin-overleaf-loading` (no indicator) | S |
| Loading: terminal connecting, remote lists | none | To verify |
| Offline / reconnecting machine | none | To verify |

### Still to verify (not capturable here, or not attempted)
- **Native only:**
  - Dia installed and not-installed states.
  - macOS window chrome and the menu bar.
  - Native focus behaviour, the multi-window secondary window, and real Android device corners and insets.
  - All need a native run on an isolated display, or a device.
- **Not attempted:** tmux install panel, remote-details tabs other than Files, rename and delete confirmations, terminal-connecting and offline states, and the Overleaf account-connect form.
- **Captured but not opened:** every `C` row above. They exist, but there are no observations yet.

## Reading notes (T-7)
- **Visible text vs accessible name.** Icon-only buttons are judged on two separate questions: is there visible text, and is there an aria name? Missing visible text is a design choice for the spec, not an accessibility defect, when an aria name exists.
- **Theme differences.** Primary buttons look different in dark and light themes by design. The "light-purple vs dark-purple" note from T-6 compared captures from different themes, and is withdrawn as a finding.
- **Save models.** Immediate apply (Settings) vs explicit save (Tied settings) is not a defect by itself.

Nothing in this file declares a page complete or accepted.
