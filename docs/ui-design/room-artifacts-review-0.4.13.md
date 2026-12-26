# Independent review: Room deliverable viewing and long-path layout (T-26 / T-27 / T-28)

- **Reviewer:** Git Sync. Read-only: no product, version, RELEASES or Git changes.
- **Status:** **final, see §9.** Sections 1–8 are the history of earlier rounds; their open items are resolved or overridden by §9.

## 1. Where deliverables come from today
- **Registration (`tied-room.py:159-171`, `checked_artifact`):**
  - An artifact is either an `http(s)://\S+` link, or an absolute path (after `expanduser`) that **exists on the machine running the helper**.
  - Text is limited to 1024 characters, with control characters rejected by `checked_text`.
  - Anything else is rejected, including relative paths, `file:`, `javascript:` and other schemes.
  - Tasks keep the last 20 (`del task["artifacts"][:-20]`). Notes keep one.
- **App summary (`summary` → `bounded`, `tied-room.py:1785-1807`, limit 96 KiB):** text is shortened before anything is dropped. But once a room grows:
  - step 4 cuts each task to **its last 3 artifacts**;
  - step 5 **drops every task that isn't open** (except T-1) and all notes.
- **Full detail:** `room_view` (`tied-room.py:986`, `1326`) returns the full task with its thread. It is the only read allowed after the room closes (`1221`).
- **Rendering today:** `tied-room-view.tsx:65` shows `task.artifacts` as `<code>` text only (that's the long-path overflow in the user's screenshot). Notes do the same (`tied-room-panel.tsx:191`).

## 2. Risks the fix must cover (to verify after T-27)

| # | Risk | Why it matters | What to check after the fix |
|---|---|---|---|
| A1 | **Summary silently loses deliverables.** `bounded` keeps only the last 3 artifacts per task, then drops done tasks entirely. | In a large room, a completed task's files disappear from the Room view, which is the case the user wants to inspect. | The deliverable list is built from `room_view` (full task), or the summary marks the cut and the UI fetches the rest. A test with >3 artifacts and a summary over the limit. |
| A2 | **Remote, not local.** `checked_artifact` checks existence on the helper's machine, which for an SSH group is the remote host. | Opening the path with local file APIs would read the wrong file, or a same-named local file. | Preview reads through the group's machine (`machineId`) and existing remote file tools. A test where a same-named local file exists. |
| A3 | **Protocol and path boundary at view time.** Registration rejects unknown schemes, but stored data can predate this or be edited. | A preview must not trust stored text. | At view time, re-check: `http(s)` only for links (opened by explicit user action, nothing fetched automatically), absolute paths only, no control characters, existing preview permission rules. Never execute files. |
| A4 | **Closed room.** Only `room_view` works once the room is closed. | The user expects to read the deliverables of a finished room. | Deliverables remain listable and previewable in a closed room. Archived rooms (`room-archive`, last 5) are noted as not viewable or covered explicitly. |
| A5 | **Group or Space switching.** Retained Room panels stay in the DOM per group. | A preview opened for group A must not show under group B, or read A's machine from B. | The preview is keyed by group, machine and path. A→B→A switching probe. |
| A6 | **Failure recovery and copy.** | A missing file, offline machine or phone relay must not drop the path. | The error keeps the full path, "Copy path" with positive feedback, and retry. |
| A7 | **Long paths and status text layout (root, `tied-room.css`).** | Overflow in the user's screenshot. | No horizontal overflow at 1280 / HD / phone, in zh and en, light and dark. File name first, with the full path available (wrap or ellipsis plus title). |
| A8 | **Helper or persistence change.** | If Dev changes the stored shape or the summary, old groups must upgrade. | `ROOM_REVISION` bump synced in Python and Rust, with an upgrade test like T-20's Room revision 2. |

## 3. Plan once Dev and root freeze
- Read the final diff, especially the data source for the list (A1) and the machine binding (A2).
- An independent headless probe (zh and en × light and dark, 1280 / HD / phone): horizontal overflow on the Room task panel and detail, a long CJK path with spaces, a closed room, A→B→A switching, failure then copy.
- Re-run Dev's new tests and `test-tied-room.py`. I won't run the full workspaces suite in parallel with Dev or root.

## 4. Round 2: root's long-content CSS (A7), checked 2026-12-27
- **Diff (`src/tied-room.css`, read by me):**
  - Grid containers (`.room-panel-scroll`, thread card, `.room-messages`) get `grid-template-columns: minmax(0, 1fr)` and `min-width: 0`.
  - The thread header wraps.
  - Title, goal, callout, system message and `.room-files` chips use `overflow-wrap: anywhere`. File chips change from `nowrap` + ellipsis to wrapping.
  - System pills get `max-width: 100%` and a 10 px radius so wrapped pills stay rounded.
  - Layout only, no product logic.
- **Test (re-run by me):** `node scripts/test-tied-room-ui.mjs --width-only` exit 0. PASS covers a long artifact path, acceptance criteria, a system message and a task reply on desktop, HD, phone and short screens, in zh dark and en light. Root's red run on the old CSS measured the thread at 4993 px and the panel at 4592 px of horizontal overflow (`width-red`).
- **Measurements (`dist-mobile/reviews/room-artifacts-0.4.13/width-green/*.json`):** all 8 scenarios report panel scroll overflow 0 and 0 of 9 measured rows overflowing, including the file-chip row.
- **Screenshots I looked at** (phone zh dark, desktop en light): the panel fits, and the long goal path and acceptance criteria wrap inside the card.
- **A7: PASS (C + R)** for root's CSS.
- **Note:** file chips now wrap the whole path instead of showing the file name first. Readable, but it depends on Dev's deliverable component (A1–A6), which should show the file name first with the full path as context.

**Remaining:** Dev's T-27 deliverable viewer (A1–A6, A8) is not ready yet. I'll verify it with a final re-run once it lands.

## 5. Round 3: Dev's helper draft (Room helper revision 3), interface review, not frozen
**Diff read:** `src-tauri/src/ssh/tied-room.py`. `ROOM_REVISION = 3` is set in `tied-room.py`, `tied-exchange.py` and `ssh.rs` (A8 ✓ for the version; the upgrade test is pending).

| Interface | Observed | Against |
|---|---|---|
| `checked_artifact` | Rejects control characters. Links must match `https?://[^\s\\]+` with a host, **no userinfo**, port not 0, and no `%00-%1f`/`%7f` escapes. Paths must be absolute, not `//`-prefixed, without `..`, and exist on the helper's machine. | A3 ✓ at registration |
| Artifact access check (`room_view` + `artifact`) | Requires the matching `roomId`. The path must still be registered on that task (or in a note), and `checked_artifact(path) == path` is re-run on the **helper's machine**. | A2 ✓ (helper side), A3 ✓ re-validated at view time, A1 ✓ room-scoped |
| `taskIndex` | Short headers only (id, title, assignee, parent, status, updatedAt). Bounded by `MAX_TASKS = 200`. | A1 ✓, lists closed tasks too |
| Notes paging | A byte cursor (`before`) validated to fall on a line boundary, a 128 KiB window and 20 per page. The summary flags `moreNotes`. Stable when new notes arrive (it pages backwards from a fixed byte). | A1 ✓ |
| Task detail | Full `public_task` including **all artifacts**. Only the thread is trimmed, oldest first, to stay under 224 KiB, with `olderComments: true`. | A1 ✓, no silent loss of deliverables |
| Artifact cap | More than 20 distinct artifacts on a task is now an **explicit `artifact_limit` refusal**, instead of silently deleting the oldest. | A1 ✓ |
| Closed room | `room_view` is still the one action allowed. | A4 ✓ (helper). Archived rooms are not covered yet, to be stated. |

**Findings for Dev (not blocking yet, the draft is in progress):**
- **F1, task detail without `roomId`.** The `roomId` check only applies when the payload has `roomId`, `artifact`, `taskIndex` or `notes`. A `room_view` for `task: "T-3"` without `roomId` is not checked, so after a room is closed and a new one opened, a stale panel could load the new room's T-3. Suggest requiring `roomId` for task detail too, or having the UI always send it with a test.
- **F2, summary `taskCount`.** It's added, but `bounded` step 5 still drops closed tasks from `tasks`. The UI must treat the summary as partial whenever `taskCount > tasks.length`, and load the list from `taskIndex`.
- **F3, archived rooms (`room-archive`, last 5).** Still not viewable. State this in the UI or docs.
- **F4, upgrade test.** An existing revision 2 group should get the revision 3 helper on upgrade without losing tasks, notes or artifacts (as in T-20).

**Pending:** the front end and native/phone entry (A2 machine binding in the UI, A5 per-group keying, A6 failure/copy/retry), and the final test re-run.

## 6. Round 4: front end, native and phone entry points (static review plus available tests, not frozen)
**Files read:** `src/room-artifacts.tsx`/`.css`, `preview-content.tsx`, `room-history.tsx`, `tied-room-view.tsx:41,79`, `retained-room-panels.tsx`, `main.tsx:4433-4440`, `src-tauri/src/lan.rs:390-430`, `lan/host.rs:491-505`, `lan/room_preview_tests.rs`.

| Risk | Final mechanism seen | Status |
|---|---|---|
| A1 complete list | History loads the task list with `room_view {roomId, taskIndex}` and notes with a byte cursor (`before`). Task detail uses `room_view {roomId, task}`, which carries all artifacts (`olderComments` only trims the thread). The summary exposes `taskCount`. | ✓ (helper and UI) |
| A2 right machine | `artifactSource` comes from the group's first member's assignment (anchor session plus endpoint machine, or `local` + relay for a synced Mac). Native direct: `app.machine(machine_id)`, then `room_view {roomId, task, artifact}` on **that** machine must answer `registered`, then `remote_files::preview` on the same machine. Phone/relay: `artifact_machine` re-derives the machine from the Mac's **published** group metadata and rejects a different anchor or machine. | ✓ |
| A3 address boundary | UI `roomLocation`: no control characters, ≤1024, absolute without `//` or `..`, links only `http(s)` with a host and no userinfo, port not 0, no `%00-1f/7f`. An invalid address shows "original text only". Native: the same path rules plus a UUID `roomId`, then helper registration. Links open only on click (`open_web_link`); nothing is fetched automatically. Files are previewed, never executed. Text over 2 MiB is refused. | ✓ |
| A4 closed room | The native test closes the room and still reads the artifact. | ✓. Archived rooms (`room-archive`) are still not viewable (F3, to be stated). |
| A5 no cross-group preview | The preview is cleared when the scope `[group, roomId, task, machineId, anchor]` changes, when the Space is hidden, or when the path is no longer listed. | ✓ (code). Headless A→B→A probe pending. |
| A6 failure | The full address stays in `<details>`, which opens on error. "Copy address" shows "Copied" / "Copy failed" (auto-cleared after 2 s). Retry re-requests. The machine-unavailable message asks to reconnect. | ✓ |
| A8 upgrade | The native test downgrades `room.py` to version 2: the read is refused, then a helper `read` upgrades it back to the version 3 file and the read succeeds. | ✓ (F4 covered for the helper file) |
| F1 task-detail `roomId` | The UI always sends `roomId` for task detail (`tied-room-view.tsx:41`), and the helper checks it whenever present. **Residual:** the helper still accepts task detail without `roomId`, so only the current UI is protected. | ✓ for the UI, residual noted |

**Tests run by me:**
- `cargo test --lib room_preview -- --ignored` with a temporary HOME `/tmp/happiest-room-files.*` and `TMUX_TMPDIR`: **1 / 1 ok**. It covers:
  - a real helper and local SFTP
  - a closed room
  - the revision 2 → 3 upgrade
  - rejecting an unregistered path or an escape outside the folder
  - phone relay rejecting a different anchor, remote machine, roomId, missing or other task, outside or escaping path, `file://`, an unknown group, and an offline machine
- `test-tied-room.py` OK, `npm run check:rules` exit 0, `tsc --noEmit` clean.

**Hardening notes (not blocking):**
- **H1:** `main.tsx:4435` (and 2338, 2376, 2715, 2838) use `group.members[0]!.key`. An empty group would throw during render instead of returning "machine unavailable". Root flagged it too. Suggest `group.members[0]?.key`.
- **H2:** the F1 residual above.

**Pending for the final close:** the frozen diff, the headless UI probe (open / preview / copy / failure / A→B→A in zh and en, light and dark, phone and HD), and re-running Dev's final UI and room tests.

## 7. Round 5: T-10 retention regression check while Dev adds the offline reader (not frozen)
- **Attempt:** `node scripts/test-tied-room-ui.mjs` (full run, which includes the per-group A→B→A intent, draft, tab, widths and new-round checks) **could not run: exit 1, esbuild build error**. `src/pdf-engine.ts:2` imports `pdfjs-dist/build/pdf.worker.min.mjs?url`. The new `room-artifacts.tsx` → `preview-content.tsx` chain now pulls the PDF engine into the Room bundle, and this test's esbuild setup has no `?url` worker plugin, unlike `test-space-workspaces` and `capture-ui-coverage`.
- **Product:** `npm run build` (Vite) is fine (built OK). This is a **test-harness gap**, not an app bug. It does mean the T-10 retention regression is currently **unverified** for the new code.
- **Ask (Dev or root, who own the test):** add the same `?url` → worker plugin to `test-tied-room-ui.mjs`. Then I'll re-run the full suite, focusing on A→B→A with the offline reader open or closed, the reader closing on a Space or focused-session switch, and drafts, tabs and widths unchanged.
- **Native:** not re-run by me, as requested. Root is running the guard red/green.

## 8. Round 6: native red/green read, T-10 regression re-run (not frozen)
- **Native guard (root, read by me):** `dist-mobile/reviews/room-artifacts-0.4.13/native/`.
  - Green: the real paired test, 1 passed.
  - Red: a separate `/tmp` copy with only the three `artifact_machine` origin checks disabled. It panics at `room_preview_tests.rs:83`, the loop that rejects a forged anchor, machine, room or task, so a forged anchor was wrongly accepted.
  - It's a real assertion failure, not a compile error, and the main tree was not changed. **This proves the phone/relay origin guard actually blocks forged requests.** See `docs/ui-design/native-room-artifact-0.4.13.md`.
- **T-10 retention (re-run by me after root added the `?url` worker plugin):** `node scripts/test-tied-room-ui.mjs` **exit 0**. It passes:
  - room panel, zh dark
  - room panel, en light
  - phone sheet
  - "per-group Room opening intent, draft DOM, tab, widths, overlapping members and new-round isolation survive switching"
  - The round 5 harness block is resolved.
- **Coverage gap still open:** this suite seeds artifacts for layout but does **not** open the deliverable dialog or the new offline / relay reader. So the reader's own A→B→A behaviour (closing on a Space or focused-session switch, without disturbing Room retention), copy and failure in a real UI are still unverified. I'll verify them on the frozen build: Dev's reader test if provided, otherwise my own headless probe.

## 9. Final conclusion (frozen 0.4.13; supersedes the open items in §1–§8)
**Source checked:** the main tree at 0.4.13, application hash `b8d20275…6927` (331 files, manifest method with paths sorted by segment).

**Verdict: T-26 is fixed (after-fix PASS, C + R).**
- Room deliverables are listed in full, can be opened and previewed from the group's own machine, stay readable in a closed room, and long paths no longer stretch the panel.
- The safety boundary holds: re-validated addresses, no execution, links only on click, and origin-checked phone and relay access.

| Risk | Final evidence | Result |
|---|---|---|
| A1 complete list | Helper revision 3 `taskIndex`, paged notes, full task detail with all artifacts, explicit `artifact_limit` (§5–§6). UI `*-complete-task-index` PASS (count 2) in 4 combinations. | **Closed** |
| A2 right machine | Native registration check on the group machine, then preview from the same machine. Phone/relay `artifact_machine` origin guard. **Native red/green**: with the guard disabled, a forged anchor is wrongly read (`room_preview_tests.rs:83`). `hd-en-dark-remote-loopback`, `phone-zh-light-remote-loopback` PASS. | **Closed** |
| A3 address boundary | `javascript:alert(1)` and `/bad\npath` (a path containing an **actual newline control character**, rendered as `/bad path` in the list) are listed as text only and open as "Invalid address. Original text only" (`blocked-6`/`blocked-7`). `static-html` is previewed without running. `explicit-link`/`requested-link` open only on click. The markdown preview renders links and images inert. | **Closed** |
| A4 closed room | Every screenshot shows a closed, read-only room with readable deliverables. Native test closes the room and still reads. Archived rooms (`room-archive`) are still not viewable; noted as a limitation, not a regression. | **Closed** (archive noted) |
| A5 no cross-group preview | `changed-group` (leak false, writes 0), `return-group`, `detached-scope` PASS. The screenshot shows the other group's own Room with no preview. | **Closed** |
| A6 failure | `offline-copy`: the full address is kept, the error shows, Retry is offered, and copy shows a ✓. `reconnect`, `task-load-error`, `task-retry`, `pending` PASS. ("Machine offline" there is the fixture's thrown text; the app's own message is localised "机器离线".) | **Closed** |
| A7 long paths | Root CSS: 8 scenarios with 0 horizontal overflow (§4). Deliverable rows show the file name first, with the full path on one line **truncated with an ellipsis** (`room-artifacts.css:15`); the complete address is available via the tooltip, the dialog's "Full address" details and Copy. Paths with ordinary spaces, including Chinese ones, are valid and open normally (native test). | **Closed** |
| A8 upgrade | The native test downgrades to helper revision 2, upgrades back to 3 and reads. `ROOM_REVISION = 3` in all three places. | **Closed** |
| No terminal side effects | `*-no-terminal-side-effects` PASS (no writes) in all 4 combinations. | **Closed** |
| T-10 retention | `test-tied-room-ui.mjs` exit 0: per-group intent, draft, tab, widths, overlapping members and new-round isolation (§8). | **Closed** |

**Runs by me:**
- `node scripts/audit-ui-interactions.mjs --artifacts`: **exit 0, 43 / 43 PASS**, covering mac zh dark, mac en light, HD en dark, phone zh light, the Mac relay loopback, offline copy and retry, the whiteboard PDF, and a late request after leaving the group. Log: `dist-mobile/reviews/room-artifacts-0.4.13/t28/artifacts.log`. Dev's screenshots in `ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/` were inspected: offline-copy, phone markdown, blocked-6 and changed-group.
- `test-tied-room-ui.mjs` (full) exit 0, `--width-only` exit 0, `cargo test room_preview -- --ignored` 1/1 (round 4), `test-tied-room.py` OK, rules 0, `tsc` clean.
- I did not run the full workspaces suite (Dev's).

**Earlier hardening notes H1 / H2: fixed before the freeze (verified in source).** H1: `artifactSource` returns early when there is no endpoint and uses `endpoint.anchor` (`main.tsx`), with no `members[0]!` in that path. H2: helper `room_view` now requires a matching `roomId` whenever `task`, `artifact`, `taskIndex` or `notes` is present (`tied-room.py:1355`).

**Not verified on real devices:**
- a real SSH remote with large PDFs or images near the preview limit
- a real Android phone through the Mac relay
- a screen reader in the preview dialog
- archived rooms

**Layout addendum:** root's final run (16 width scenarios plus the full Room combination) is green. See the end of `docs/ui-design/room-layout-width-0.4.13.md`.
