# Implementation review (T-13)

Independent regression check of the unified UI fixes (UI-001 to UI-011) and the two T-10 Room bugs. Owners per T-13: root owns Room UI-002, UI-010 and the T-10 bugs; Dev owns the other UI items.

- **Started:** 2026-12-26 23:56.
- **Baseline:** working tree `package.json` 0.4.9, with 41 tracked files modified. Eleven of them are in-progress `src` changes: `coordination.ts`, `decisions.tsx`, `main.tsx`, `overview.tsx`, `select-field.tsx`, `session-dialogs.tsx`, `tied-exchange.ts`, `tied-graph.tsx`, `tied-inboxes.ts`, `tied-settings.tsx` and `trackpad-scroll.ts`.
- **Rules:** this review changes no app code, shared fixture or version, and does not commit, push, package or release.

Status labels used below:
- **Before:** the failure was reproduced on the current tree.
- **After-fix PASS / FAIL:** re-checked through the real entry point after the owner reports a fix.
- **Native pending:** needs a real IME, soft keyboard, device or isolated native display, so headless runs can't settle it.

## 1. Baseline run (2026-12-26, current working tree)

| Check | Command | Result |
|---|---|---|
| Shared interaction audit | `node scripts/audit-ui-interactions.mjs` | exit 1: **FAIL** target-composing, target-229 (UI-001); room-412 overflow 52 px, composer bottom 951 / viewport 900, and room-360 composer bottom 547 / viewport 463 (UI-002); select-scroll gap 4 → 136 px (UI-003). PASS target-13 (plain Enter control). |
| Room UI render | `node scripts/test-tied-room-ui.mjs` | exit 0: PASS for panel zh/dark, panel en/light and phone sheet |
| Room unit tests | `node --test scripts/tied-room.test.mjs` | 12 pass, 0 fail |
| Room exchange | `python3 scripts/test-tied-room.py` | OK |

### Room baseline (2026-12-27, my review-only Room mode)
Command: `HAPPIEST_COVERAGE_ONLY=room HAPPIEST_COVERAGE_OUT=dist-mobile/reviews/ui-audit-2026-12-27/room-regression node scripts/capture-ui-coverage.mjs`. The overlay `cov=two-rooms` gives every fixture group an open Room. The probes are in `manifest.json`, with screenshots `room-A-open`, `room-B-open`, `room-back-to-A` and `room-wake-stall-20s`.

| Step (same Space; A = 地图搜索 tied-0, B = 移动工作台 tied-2) | Panel | Room shown | attach calls | wakes | sends |
|---|---|---|---|---|---|
| open A's session, click A's Room button | yes | A | 1 | 0 | 0 |
| click a B session | no | — | 2 | 0 | 0 |
| click B's Room button | yes | B | 2 | 0 | 0 |
| **click A's session again** | **no** | — | 2 | 0 | 0 |
| click A's Room button, then B session, then A session (B's Room not reopened) | yes | A | 2 | 1 | 0 |

- **T-10 Bug 2 is reproduced (Before):** after A → B → A, A's open state is lost, and the panel stays closed until reopened by hand.
  - In the last row, A survives only because B's Room was never opened. That fits the single-`groupId` lead at `tied-room-panel.tsx:34`, though it still isn't proven to be the only cause.
  - No extra attach or terminal input calls were seen during the switches. The one wake in the last row is the Room scheduler.
- **T-10 Bug 1 (stuck wake), with `cov=wake-stall` making `tied_room_wake` never return:** after 1 wake call there was **no second wake within 20 s** (wakes = 1 at t0 and at t+20 s). The 20 s window does not show a bounded or timeout state. The visual "Waking / 即将唤醒" label wasn't captured, because the Room panel wasn't open in that view. Both remain **to verify**: the next step is a longer window with the Room panel open.

Even though `select-field.tsx` is already modified, UI-003 still fails, so that fix is not complete on this tree yet.

## 2. Regression checklist

For each item: the real entry point, how I'll check it, and its status now.

| Item | Entry point | Independent check | Now |
|---|---|---|---|
| UI-001 IME Enter in design target picker | `design-target-picker.tsx` in preview design mode | audit target-composing / target-229 must PASS. Also: target removed or reordered while open; docked and standalone; focus returns to trigger. | Before (FAIL). Real IME: native pending. |
| UI-002 phone Room height | Room panel on phone 412×900 and 360×463 | audit room-412 / room-360. Composer and actions reachable, graph collapsible, no overflow. Screenshots both languages. | Before (FAIL). Soft keyboard and safe area: native pending. |
| UI-003 Select after parent scroll | any `select-field.tsx` inside a scrolling settings body | audit select-scroll gap stays ≤ 8 px, or the menu closes when its anchor leaves view; selection unchanged; focus returns. | Before (FAIL). |
| UI-004 settings frame stability | Settings General → LAN sync → Shortcuts | my capture script: tab-bar y coordinate equal across tabs, only the body scrolls, close button visible at 760 and 463 px height | Before (S: `coverage/settings-sync-zh-light` vs `settings-shortcuts-zh-light`) |
| UI-005 Tied auto-admit label | Tied settings › Collaboration, zh | label on one line at 1280 px, same control family; draft-save semantics kept | Before (S: `coverage/tied-settings-collaboration-zh-light`) |
| UI-006 group details behind modal | Settings › Machines › details | details is the active layer (Settings closes or yields), focus moves in; back restores row and scroll | Before (S: `coverage/machine-group-details`) |
| UI-007 Overleaf first load | Plugins › Overleaf with `cov=slow` | loading is distinguishable from `cov=overleaf-none`; failure keeps records and offers recovery | Before (S: `plugin-overleaf-loading` matches `plugin-overleaf-none`) |
| UI-008 Overleaf identity and error | `cov=overleaf-ok` / `overleaf-fail` | label and URL separated (primary / secondary line); error style matches the session dialog | Before (S) |
| UI-009 hard-coded Chinese in English UI | session history date, machine details, aria names | English UI shows no zh system text. Checks `session-history.tsx:12` date locale and the `main.tsx:3380` aria name, read via the DOM. | Before (S/C) |
| UI-010 Room segmented control | Room tabs and segments | keyboard model matches its role (radio uses arrows and one Tab stop; or plain buttons); Space / Enter doesn't submit the composer | Before (C, per T-3). Screen reader: native pending. |
| UI-011 colour readability | all 12 Space colours × 2 themes, selected / hover / focus / pending | Spot-check computed contrast ≥ 4.5 for secondary text on selected rows. Full matrix is Dev's report; I recheck a sample. | Before (per T-8, Dev measurement) |
| T-10 Bug 1: "about to wake" stall | Room member status during a wake | `room_wake_begin` without finish or release must reach a bounded state (timeout or error) with **no second `tied_room_wake`**. Assert the fixture's `roomWakes` length. | Not reproduced yet |
| T-10 Bug 2: layout restore across Rooms | two open Rooms A and B | A open → B → A: A restored. A collapsed → B → A: still collapsed. Tab, scroll and draft kept per group. Non-group session hides without clearing. No extra attach or delivery calls. | Not reproduced yet. Needs a second Room. |
| Shared controls | IME, focus, menus, settings, Space colours | rerun the audit and my capture set in zh/en and phone / HD | Partly covered by the rows above |

## 3. Planned review-only tooling
- `scripts/capture-ui-coverage.mjs` and `scripts/fixtures/ui-coverage-overlay.js` (mine, from T-6/T-7) will be extended with:
  - A `cov=two-rooms` overlay that clones the fixture's `tied-1` Room into a second group through `window.spaceFixture.overviewData`. The shared fixture file stays untouched.
  - A `cov=wake-stall` overlay that makes `room_wake_finish` never resolve, to observe the bounded state and count wakes.
  - Settings tab-bar coordinate assertions for UI-004.
- Dev's scripts (`audit-ui-interactions.mjs`, `test-tied-room-ui.mjs`) are run as-is and not edited.

## 4. Results after fixes

### Round 1: 2026-12-27, after root's Room layout and wake changes (working tree, uncommitted)
New files: `src/room-layout.ts` and `src/retained-room-panels.tsx`. Changed: `main.tsx` Room wiring, plus `tied-room.ts` wake candidates and queued vs staged.

| Item | Check | Result |
|---|---|---|
| **T-10 Bug 2: layout restore** | My Room mode, real sidebar entry, same Space. The probe now counts only the visible `.room-panel`, because hidden retained panels stay in the DOM. Evidence: `dist-mobile/reviews/ui-audit-2026-12-27/room-regression-after/`. | **After-fix PASS.** A → B → A brings A back (`room-back-to-A`, check "visible Room panel restored to A"). A closed by hand → B session → A stays closed. Two panels stay mounted, one visible. attach calls 2 and terminal input 0 throughout, the same as the baseline, so switching adds no attach or delivery. |
| T-10 Bug 1: stuck wake | `cov=wake-stall` for 20 s | Unchanged: 1 wake and no repeat. The bounded state is still to verify (needs a longer window with the panel open). |
| Room unit tests | `node --test scripts/tied-room.test.mjs` | **FAIL 1 of 14:** "member cards show the most urgent state first". It expected `waking` and got `queued` (line 151). This came in with the queued / staged split: either the test or the state priority needs updating. Reproduced twice. |
| Room UI test | `node scripts/test-tied-room-ui.mjs` | **FAIL (exit 1):** "the thread has its own reply box instead of the composer". Reproduced twice. The A → B → A section root mentions could not be confirmed, because the run stops at this assertion. |
| Room exchange (Python) | `python3 scripts/test-tied-room.py` | OK |

**Boundary review, code level (data, concurrency, misdelivery):**
- Wakes are scheduled in `tied-room-host.ts`, not in `RoomPanel`. Hidden retained panels stop their 15 s timer and close their popovers (`tied-room-panel.tsx:89-98`), and they render with no layout box. So retaining panels adds no extra scheduler and no focusable hidden composer. Observed: wake count unchanged.
- `RoomPanels` keys each panel by `group:round`, so a new Room round remounts and clears only that group's draft. Removed groups are dropped from both the cache and the layout state (`room-layout.ts:14-18`).
- **To verify:**
  - `visible()` returns the first opened group that contains the current session, regardless of the last one shown. If one session belongs to two opened groups, the panel can show the other group's Room.
  - The chart's compact setting uses one global key, `happiest.room.compactChart` (`tied-room-panel.tsx:46`). It is shared across groups, while the fix plan lists the chart's open state as per-group layout.

Still open at the time of Round 1 (all closed later, see Round 6): UI-002 (Room height, reported in progress), the two failing Room tests above, and UI-001, UI-003 and UI-004 to UI-011.

### Round 2: 2026-12-27, after root reported all product failures fixed (working tree, uncommitted)

| Item | Check | Result |
|---|---|---|
| UI-001 IME Enter | `audit-ui-interactions.mjs` target-composing / target-229 / target-13 | **After-fix PASS** (composing: no change, menu stays open; plain Enter selects and returns focus to the trigger). Real IME: native pending. |
| UI-002 phone Room height | audit room-412 / room-360 | **After-fix PASS**: overflow 0, composer bottom 899 / 900 and 462 / 463, body height 280 / 181. Soft keyboard and safe area: native pending. |
| UI-003 Select after scroll | audit select-scroll | **After-fix PASS**: gap stays 4 px after the parent scrolls. |
| T-10 Bug 2: layout restore | my Room mode (`room-regression-r2/`) | **PASS** again: A → B → A restored, explicit close kept, no extra attach or input. |
| Room unit tests | `node --test scripts/tied-room.test.mjs` | **Still FAIL 1 of 14** on this tree. Line 151 asserts that `{waking: true}` shows as `waking`; the code returns `queued`. The test file (23:59) predates the `tied-room.ts` change (00:00). The test or the state priority must be reconciled. |
| Room UI test | `node scripts/test-tied-room-ui.mjs` | **Still FAIL** at line 198, "the thread has its own reply box instead of the composer": a `.room-composer` is present in the thread view. `tied-room-view.tsx` was edited at 00:09, after the test (00:04). It needs either a product fix or a test update. Until then the script's retention section is not independently confirmed; my own Room mode covers A → B → A. |
| Expired wake lease | `python3 scripts/test-tied-room.py`, including `test_abandoned_wake_lease_becomes_uncertain_without_replaying_events` | OK. Other Tied suites (bridge, join, spawn, exchange): OK. |

**AGY model-notice auto-dismiss: safety review** (`src-tauri/src/ssh/agy_input.rs`, uncommitted)
- **Scope:** only on the Room wake path (`submit`), only for Antigravity, and only when the composer is not ready.
- **Identification** (`dismissible_model_notice`): the exact title "Introducing Gemini Helium", the exact body sentence, and a final line "esc to dismiss", all contiguous `┃` lines directly above a verified empty `ready_composer`. Any user draft, mode banner variant or extra box line fails the match.
- **Before Esc:**
  - Either no client is attached or the last key was at least a full second ago.
  - The notice region's checksum must equal the one just read.
  - tmux `if-shell` requires identical pane metadata (pane, cursor, modes, command `agy`, activity marker).
  - Then exactly one `Escape`.
- **After Esc:** returns `NotReady`, so the paste only happens on a later tick after full revalidation. A dismissal is never counted as delivery.
- **Tests run:**
  - `cargo test --lib agy`: 6 pass, including `model_notice_is_exact_and_requires_an_empty_composer`.
  - Isolated tmux (`TMUX_TMPDIR` in scratch, `--ignored`): 3 pass. `room_wake_dismisses_only_the_known_idle_model_notice` checks that a waiting agent, a user draft and a generic "Permission required: esc to dismiss" all get no keys. `room_wake_submits_only_into_an_empty_idle_composer` and `room_wake_yields_to_a_user_typing_in_an_attached_terminal` also pass.
- **Remaining risk (recommendation, not observed):** nothing limits repeated dismissals. If the notice survives the Esc (for example, a changed CLI ignores it), every scheduler tick sends another Esc into that pane. Suggest one Esc per notice fingerprint per pane (or a backoff), recorded as uncertain afterwards. No test covers a notice that persists after Esc.
- **Native pending:** a real Antigravity CLI showing the live notice.

### Round 3: 2026-12-27, after the timeout and edge-case fixes (working tree, uncommitted)

| Item | Check | Result |
|---|---|---|
| **T-10 Bug 1: stuck wake bounded** | My Room mode with `cov=wake-stall` (`tied_room_wake` never returns), probes at 0 / 20 / 35 / 50 / 60 s (`room-regression-r3/`) | **After-fix PASS.** One `room_wake_begin` and one wake. At 35 s no finish yet. By 50 s a `room_wake_finish` with outcome **`uncertain`**, which fits the 45 s host timeout. No second wake by 60 s. |
| Stuck wake: no replay while the call is still pending | Same, plus `cov=still-waking` (the queue keeps the member waking after the finish), probes to 90 s (`room-regression-r3-still/`) | **PASS.** Begins = 1 and wakes = 1 at 50, 70 and 90 s, although the member stays eligible. The unreturned invoke locks the member, as described. |
| Overlapping members / per-group chart preference | Code: `tied-room-panel.tsx:46` `compactKey(group)`. `test-tied-room-ui.mjs` case "per-group Room opening intent, draft DOM, tab, widths, overlapping members and new-round isolation survive switching" | **PASS** (both Round 1 to-verify items closed). |
| Room unit tests | `node --test scripts/tied-room.test.mjs` | **14 / 14 PASS** |
| Room UI test | `node scripts/test-tied-room-ui.mjs` | **PASS**: panel zh/dark, en/light, phone sheet, plus per-group retention |
| Interaction audit | `audit-ui-interactions.mjs` | 6 / 6 PASS |

The visual "Waking / 即将唤醒" label was not seen in the overview view during the stall, and the bounded state was confirmed through calls. Checking how the label looks after the uncertain outcome, with the Room panel open, is a remaining visual check. Real Antigravity: native pending.

### Round 4: 2026-12-27, Dev's UI-004 to UI-011 (working tree, uncommitted)
Fresh run of `node scripts/capture-ui-coverage.mjs`: 43 / 43 captured with checks passed. Two checks were updated for the intended new UI:
- **Overleaf error:** the raw text now sits inside a collapsed "Error details", so the check now looks for the `[role=alert]` block.
- **Group details:** it replaced Settings, so the check now requires the member text only.

All screenshots are in `dist-mobile/reviews/ui-audit-2026-12-26/coverage/` (overwritten with today's state). The earlier "before" observations are recorded in `screenshot-coverage.md`.

| Item | Evidence (opened by me) | Result |
|---|---|---|
| UI-004 settings frame | `settings-sync-zh-light` vs `settings-shortcuts-zh-light` | **After-fix PASS (S):** the frame top and tab bar sit at the same position on a short and a long tab; the long page scrolls inside the body. Narrow and short windows: not re-measured. |
| UI-005 auto-admit label | `tied-settings-collaboration-zh-light` | **PASS (S):** "Tied 自动准入" on one line with a toggle. The help text says it applies after saving, so draft-save semantics are kept. |
| UI-006 group details layer | `machine-group-details` | **PASS (S):** details replace Settings as one dialog with a back arrow, so nothing is hidden behind a modal. Back-navigation restoring the row and scroll was not exercised. |
| UI-007 Overleaf first load | `plugin-overleaf-loading` vs `plugin-overleaf-none` | **PASS (S):** "Loading accounts…", with "Connect account" disabled during load; distinct from the empty state. |
| UI-008 Overleaf identity and error | `plugin-overleaf-connected`, `plugin-overleaf-failed` | **PASS (S):** label and URL on two lines. Error reads "Could not load Overleaf accounts. Try again." with collapsible Error details and a Retry button. |
| UI-009 English UI | `session-resume-list`, `machine-group-details` | **PASS (S):** dates "Dec 27, 2026"; machine status shows "8 cores", "1m" and "The driver reported no available GPUs." The aria name at the old `main.tsx:3380` was not re-read. |
| UI-010 Room segmented control | Code: `tied-room-controls.tsx:67-78` | **PASS (C):** radiogroup with roving `tabIndex`, arrows / Home / End, IME guard, and `stopPropagation`, so the keys don't reach the composer. **Gap (C): the template picker `tied-room-open.tsx:68-69` is still `role="radio"` buttons with no roving tabIndex or arrow keys** (every option is a Tab stop). Decision cards use native radio inputs, which is fine. |
| UI-011 colour readability | — | **Not independently rechecked.** Relies on Dev's 12-colour × 2-theme measurement. |
| Shared controls (IME / menu / focus) | audit 6 / 6 | PASS. Real IME, soft keyboard, screen reader and device: native pending. |

**Summary of the independent review state:**
- After-fix PASS: UI-001 to UI-009, UI-010 (segmented control), T-10 Bug 1 (bounded, no replay) and T-10 Bug 2 (layout restore).
- Open at Round 4: the UI-010 template picker. **Closed in Round 6.**
- Not rechecked: UI-011.
- Native pending: real IME, soft keyboard and safe area, screen reader, a real Antigravity notice, phone / HD devices.

### Round 5 (final status): 2026-12-27, working tree `package.json` 0.4.10 (uncommitted)

| Item | Check | Result |
|---|---|---|
| AGY repeated-Esc guard | Code `src-tauri/src/ssh/agy_input.rs:162-182`: the tmux `if-shell` guard needs identical pane metadata **and** a pane option `@happiest-room-model-notice` not equal to this notice's checksum; the action sets the option, then sends `Escape` in one tmux command | **PASS (C).** It records before the key, the option is pane-local, and a different notice text gets its own single attempt. Combined with the earlier quiet / checksum / exact-text checks. |
| Persistent notice gets one Esc | Isolated tmux (`TMUX_TMPDIR` in scratch), `cargo test --lib room_ -- --ignored`: 4 pass, including `room_wake_dismisses_only_the_known_idle_model_notice` with the assertion "persistent notice gets only one Escape" (`tests.rs:184`) | **PASS (R)** |
| Rust default suite | `cargo test --lib` | 131 passed, 0 failed, 33 ignored |
| Shared audit | `node scripts/audit-ui-interactions.mjs --shared` | **All PASS (35 cases)**. These cover UI-001 IME, including composition end, reorder and removal; UI-002 phone Room; UI-003 select scroll, internal scroll, cancel and offscreen; UI-004 `settings-stable`, `settings-keys`, phone, HD and HD at 0.7 / 1.2 scale; UI-005 / Tied switch and save model; UI-006 machine detail and return; UI-007 / UI-008 Overleaf slow, fail, ok, refresh-fail, recovered and none; UI-009 history en / zh and session names; **UI-011 `space-contrast`: 24 combinations, minimum 4.55 (selected-bg)**. |
| UI-010 template picker | `src/tied-room-open.tsx:68-69` re-read | **Open at Round 5 (C):** `role="radio"` buttons without roving `tabIndex` or arrow keys. **Closed in Round 6.** |

**Final independent state:**
- **After-fix PASS:**
  - UI-001 to UI-009, and UI-010 (Room segmented control).
  - UI-011, via the re-run shared audit's contrast case. That is a computed check, not a manual review of every state.
  - T-10 Bug 1: bounded "uncertain" by 50 s, no replay up to 90 s.
  - T-10 Bug 2: layout restore.
  - AGY notice dismissal, one Esc per notice.
- **Open at Round 5:** the UI-010 template picker keyboard model. **Closed in Round 6.**
- **Native pending:**
  - real IME, soft keyboard and safe area, screen reader
  - a real Antigravity 1.6.4 notice
  - physical Android phone and HD
  - Mac 0.4.10 visual check on the user's display
- Packaging, commit and PR are root's; this review did none of them.

### Round 6: 2026-12-27, UI-010 template picker
- **Code:** `src/tied-room-open.tsx:68-72` now uses roving `tabIndex` (only the checked template is 0), `disabled={busy}`, and the shared `radioKeys` (`tied-room-controls.tsx:64-72`: arrows / Home / End, IME `isComposing` and 229 guard, `stopPropagation`).
- **Test (re-run by me):** `node scripts/test-tied-room-ui.mjs` PASS. Its template assertions at lines 249-254 cover one Tab stop, arrow selection, and ignoring IME arrows, in zh and en.
- **UI-010: CLOSED (after-fix PASS, C + R).** A real screen reader is still native pending.

## Final conclusion (supersedes earlier rounds)

**Final state, 2026-12-27, working tree 0.4.10, source frozen:** no open items from the UI-001 to UI-011 or T-10 checklist. Remaining items are native only: real IME, soft keyboard and safe area, screen reader, a live AGY 1.6.4 notice, physical Android phone and HD, and the Mac 0.4.10 visual check on the user's display.

### Round 7: 2026-12-27, T-15 Android terminal grid fit (`src/terminal-deck.tsx`)
- **Diff (read by me):** 11 changed lines in `fitTerminalPane`. The Android-only estimate `cellWidth = screen.width / xterm.cols / mirrorScale` is removed, and `fitted` is now taken straight from `FitAddon.proposeDimensions()`. The read-only `sharedCols` rule, `mirrorScale` / `--mirror-scale`, `data-actual-size` and `cols = max(fitted, shared)` are unchanged.
- **Test (re-run by me):** `node scripts/test-terminal-fit.mjs` (new, plus fixture `scripts/fixtures/terminal-fit.tsx`): exit 0, **14 / 14 PASS**. Every phone case (400 / 353 / 388 px at 12 and 18 px) and HD case (1160 / 800 / 640 px) holds a constant column count across 8 consecutive fits (for example 52 ×8, 34 ×8, 226 ×8), so there is no 80 → 50 → 32 decay. Every case ends with `fits=true` (painted width within the room, for example 376 / 390, 1143 / 1153), so the one-column overflow the removed code guarded against does not return in these viewports.
- **Read-only mirror:** in each `*-mirror` case the writer's columns are kept (shared 100 or 132), the view scales to fit (0.34 to 0.64), and actual-size mode returns scale 1 with the writer's columns. **No regression.** One pre-existing behaviour, unchanged by this diff: when the local fit is wider than the writer (HD 1160: fit 226 > shared 132), `max(fitted, shared)` uses the larger grid at scale 1.
- **Result:** T-15 is after-fix PASS (C + R). A physical Android WebView at non-integer zoom is native pending. The full `test-space-workspaces` run is Dev's and was still running when I checked.

### Round 8: 2026-12-27, T-16 focus after session rotation (`src/session-rotation.tsx`, `src/main.tsx`)
- **Diff (read by me):**
  - `SessionRotation` now takes `captureFocus` instead of `focus`. Before the draft is written, `main.tsx:4385` snapshots the focused pane and its attachment. The returned restore only types into that pane if the pane, the attachment and the non-browsing state are all unchanged.
  - After a successful ack the dialog closes with `flushSync(close)`, so the modal is gone before focus moves; no `requestAnimationFrame` race and no sleep.
  - Focus is restored only if no new interaction happened (`pointerdown`, `keydown`, `beforeinput`, `focusin` or window `blur` aborts the handoff, never the delivery), the dialog is disconnected, the document has focus, focus sits on `body`, and no other modal or popover is open.
  - Unchanged: payload, "create once", and keep-the-draft-on-failure (`track` / `fillDraft` with `attached`).
- **Test (re-run by me 3×):** `node scripts/audit-ui-interactions.mjs --rotation`: **12 / 12 PASS each run, 36 / 36 total**. The six rotation cases:
  - `rotation-early-frame` and `rotation-normal`: modal closed, target selected, terminal textarea focused.
  - `rotation-switch`, `rotation-disconnect`, `rotation-input` and `rotation-modal`: no focus taken (stays on `body` or the other input).
  - In all six: created 1, writes 1, same draft, nothing sent.
- **Note (C):** if closing the dialog ever returns focus to an element other than `body`, the handoff is skipped by design, which errs towards not stealing focus. Not observed in the test.
- **Result:** T-16 is after-fix PASS (C + R). Native macOS focus on an isolated display is native pending. The full workspaces suite is Dev's, and I did not run it in parallel.
