# Independent review: Tied member creation and initial task delivery (T-17 / T-18 / T-20)

- **Reviewer:** Git Sync. Read-only; no application, version or Dev-test changes.
- **Base:** the main tree at 0.4.11, compared with the frozen 0.4.10 snapshot.
- **Status:** **final, see §8.** The 0.4.11 source is frozen (source hash `e01ca28a…`). Sections 2–7 are the history of earlier rounds; open items listed there are resolved or overridden by §8.

## 1. Red baseline (0.4.10, `src/tied-spawn.tsx:94-110`, confirmed by reading the code)
1. `create_session` runs, then `adopt` runs, then **`await finish(… request_finish …)` runs before the CLI is ready or the task is staged**. Python `request_finish` deletes `requests/<id>.json`.
2. The readiness loop treats `waiting` as ready, and **after the 60 s deadline it falls through and stages anyway**.
3. `stage` failure (refused, lost reply, busy or read-only) happens after the card is gone. The approval card, edited text and error all disappear, and the member exists with no task. This matches the user's report and Dev's red runs: lost ×1, refused ×5, 0 positive.
4. No idempotency: a retry before refresh, or two approvals in one tick, each call `create_session`. A new random UUID means duplicate members.
5. Length: the UI limits new input to 2200 characters, but the request and the delivery header can exceed the native 2400 limit, and this was only discovered after creation.

## 2. Fix design under review (Dev T-18, partial diff in `tied-exchange.py` helper v20 and `ssh.rs:1360-1374`)

| Requirement | Mechanism seen | Assessment |
|---|---|---|
| Don't delete the approval before creation | `request_claim` reserves the request (`claim` UUID, `claimUntil` +120 s) before the worktree. `request_finish` is now accepted only with the matching `receipt`. | ✓ Correct order |
| Bind the created member to the request persistently | `bind_spawn` runs under `.membership.lock`, checks claim, sender, role, route and member cap, then writes `createdMember` and `spawned.json`. `checked_request` validates and **returns** `createdMember`/`receipt`/`delivery`, fixing the dropped-key issue. | ✓ |
| No duplicate creation (retry, refresh, two windows) | A second `request_claim` is refused while reserved or once `createdMember` is set, and only the claim holder can join. | ✓ for normal timing. **Risk R1** below |
| Filled only after a positive ack | `request_stage` puts the receipt in place first. `request_finish` (deletes the card) requires the same receipt. | ✓ if the UI calls finish only on a positive ack, which is **to verify in the front end** |
| Lost reply is never replayed | `request_stage` refuses while a `receipt` exists. Only an explicit `request_release` clears it. | ✓. **Risk R2** (the UI must not release automatically on unknown) |
| Request, text or target changes | stage requires `text == request.text`, the same `member`, and `permits()` (membership and routes). reject requires a matching member and receipt. | ✓ |
| Long text and Chinese paths unchanged | The claim checks `valid_text(delivery(…))` (2400) **before** creation. `checked_request` checks it again at stage. No truncation code. | ✓. Re-verify with a real Chinese path in the UI run |
| Busy / read-only / exited | Native preflight in `ssh.rs`. Front end not yet changed. | Pending |
| Double-click sync lock | Not yet in the diff (`src/tied-spawn.tsx` unchanged). | Pending |

### Risks to resolve or prove before closing
- **R1, claim expiry during a slow create.** `claimUntil` is 120 s. A new worktree plus CLI start on a slow remote can exceed it. A second window can then claim again, and the first `join` fails in `bind_spawn` ("request changed"). The session may not start, but **a worktree may already have been created and orphaned**. Ask for a test with an expired claim that shows no second session and a visible or cleaned-up worktree, or for the claim to be renewed or extended while the create is in progress.
- **R2, uncertain receipts.** The design correctly blocks automatic re-sending. The UI must show "check the terminal" with copy, and offer `request_release` (resend) **only** as an explicit user action after that check. Verify the card survives refresh and a second window in this state.
- **R3, `request_reject` with a created member.** It deletes the card while the member stays. That's acceptable as an explicit dismissal, but the label should not suggest it undoes creation.
- **R4, readiness.** Confirm the new front end no longer stages after the deadline and does not treat `waiting` as ready unless that is proven safe for each agent (AGY stays `running`).
- **R5, helper version 20.** Older remote helpers (v19) lack the new operations. Confirm the native side upgrades or refuses clearly, rather than falling back to the early-finish path.

## 3. After-fix verification plan (pending the final diff)
- Re-run Dev's real-entry headless cases (lost, refused) from the red baseline. Expect the card, the edited text and the error preserved, `createdMember` bound, 1 create, and 0 automatic resends.
- An independent script (mine, separate from Dev's tests): two approvals in one tick, a retry before refresh, a second window, an expired claim (R1), positive ack then card removal, unknown reply then no resend and a visible check prompt, a route change between create and stage, a busy or read-only target, an exited CLI, a 2400-boundary Chinese path.
- `python3 scripts/test-tied-spawn.py` plus the Python suites, and `cargo test --lib`. I won't run the full workspaces suite in parallel with Dev.

## 4. Native and untested boundary
Real CLI acknowledgements on remote machines with slow worktrees, AGY/Codex/Claude prompt states in a real terminal, and two physical app windows.

## 5. Helper-layer results (round 1, 2026-12-27, helper v20 partial diff)
The script is `scripts/review-tied-spawn-t20.py`, an independent review script (not a Dev test). It reuses the real `tied-exchange.py app` entry in a throwaway HOME. Result: 5 / 5 ran.

| Probe | Observed | Verdict |
|---|---|---|
| Unknown stage reply, then 3 re-reads, then an automatic re-stage | Receipt kept after every read. A new stage is refused (rc 1). | ✓ no replay |
| Exact delivery length with a Chinese path containing spaces | 2401 refused at claim (before creation). 2400 accepted, delivery length 2400, text verbatim. | ✓ |
| Reject while reserved / after creation | Refused / allowed (explicit dismissal only). | ✓ (R3 wording still applies) |
| **R1** claim expired (simulated `claimUntil` in the past), then a second window | The second claim **succeeds**. The first window's join is then refused. | **Confirmed risk at round 1, closed in §8.** One session is guaranteed (no double member), but the first window may already have created a worktree. Needs extension or renewal while creating, or a visible or cleaned-up orphan worktree. |
| **R6 (new)** CLI launch failed and the membership was cleaned (created member no longer in `members`) | The card is kept (not pruned ✓). But stage is refused (`permits`) and re-claim is refused ("member has already been created"). **The only action left is dismiss**, so the approved task cannot be recovered to a new member. | **Gap at round 1, closed in §8,** against root's requirement "launch failed, keep a recoverable request". Suggest: when `createdMember ∉ members` and it has no live session, allow a fresh claim that clears `createdMember` (still single-winner under the lock), or an explicit "recreate" action. |

Front end (`src/tied-spawn.tsx`) is still unchanged from 0.4.10. The UI-level checks (sync lock, positive-ack-only finish, the "check terminal" prompt, refresh, two windows, busy or read-only, readiness R4) are pending Dev's front-end change.

## 6. Front-end review (round 2, 2026-12-27 ~01:05, Dev's work in progress)
**Files:** `src/tied-spawn.tsx` (118 changed lines) and the new `src/tied-spawn-delivery.ts` (116 lines). Rules check exit 0. `test-tied-spawn.py` OK. My `review-tied-spawn-t20.py` gives the same result as round 1.

**Confirmed by reading the code:**
- **Synchronous lock:** `locking` ref, so a double click results in one run.
- **Order:** claim, then (worktree), then `create_session`/`createTied` with `spawn {id, receipt}`, then readiness, then the `allowed()` route check, then `request_stage` (receipt), then a native `stage` with a `verify` callback that re-checks readiness and route just before writing, then `request_finish` **only after the stage resolves positively**.
- **Errors:** a refusal or explicit failure releases the receipt. `UncertainDraftError` keeps it.
- **Readiness (R4 ✓):** a 10 s deadline that **throws** ("CLI not ready. The initial task is saved.") rather than staging. AGY is ready only through `guardedAgyPaste`. Note: `waiting`, `idle` and `background` count as ready, but the native `verify` and `readyRecipient` re-check before writing, and `spawn-waiting` shows no stage on a not-ready CLI.
- **Recovery:** a bound card (`createdMember`) never re-creates. Retry fills the same session, and adopt runs again for a window that lost the create reply.
- **Uncertain card (R2):** no retry button. It shows "Delivery unconfirmed. Check the target terminal", plus "Copy task" and "Dismiss request". That's conservative and acceptable: the user resends by hand after checking.
- **Wording (R3 ✓):** on a bound card the reject button becomes "Dismiss request".

**Independent run of Dev's real-entry UI audit** (`node scripts/audit-ui-interactions.mjs --spawn`, isolated headless workbench, run by me): **exit 1. 16 spawn cases PASS, 2 FAIL.**

| Case | Result |
|---|---|
| refused, retry-refused, lost, double, waiting, retry-waiting, transient, readonly, attach-fail, disconnect, cleanup-lost, worktree, worktree-lost, agy, length (plus the 6 base cases) | PASS. 1 create everywhere. Lost reply: card kept, no automatic retry. Read-only, attach failure or disconnect: released, card kept. Worktree lost: 0 creates, card kept. Over-length: 0 calls. |
| **`spawn-create-lost`, `spawn-retry-create-lost`** | **FAIL, `released ambiguous attempt`.** When the create RPC reply is lost, `deliverSpawn`'s `catch` calls `request_release` (when no worktree name is set). The real helper refuses the release once `join` has bound the member, so it does no harm in that case. But if the reply is lost **before or while** the join completes, releasing the claim lets a second window claim and create another member. An ambiguous create must keep the claim (like the worktree path) and recover by reading the inbox. |

**Open at round 2 (all closed in §7–§8):**
- Fix and re-run the two create-lost cases.
- R1: claim expiry during a slow create (still reproducible at the helper).
- R6: a created member removed after its launch failed leaves a dismiss-only card; the front end also throws "Resume the original member's session first" with no recreate path.
- Two windows and refresh against the real helper rather than the fixture.

## 7. Create-lost release: both interleavings tested against the real helper (round 3)
- **Native order (read):** `ssh.rs:1652-1665` `create_with_tie` awaits `join` with `?` **before** `start_agent`. A refused join returns an error before any CLI is started. `bind_spawn` and `request_release` both run under `.membership.lock`.
- **Real helper probes** (`scripts/review-tied-spawn-t20.py`, now 7 / 7 OK). Each counts the actual members added in `members.json` and checks whether the old token can still join:

| Interleaving | release | old-token join | new claim | new join | members added | Verdict |
|---|---|---|---|---|---|---|
| **X1:** release lands before join | ok | **refused**, so the native side never starts that CLI | ok | ok | **1** | no duplicate |
| **X2:** join lands before release | **refused** | (bound) | **refused** | n/a | **1**, card bound to the member | no duplicate, recoverable |

- **Conclusion:** the fixture's `released ambiguous attempt` in `spawn-create-lost` / `spawn-retry-create-lost` is stricter than the real transaction. Attempting `request_release` after a lost create reply **does not cause duplicate creation**: the helper serialises it with join, and the native side only starts the CLI after a successful join. I withdraw the round 2 blocking claim. Suggest changing the fixture's assertion to "1 member, old token cannot join after release" rather than "no release IPC".
- **Related (R6), traced to the real native path. Closed in §8:** if `start_agent` fails and no session exists, `create_with_tie` calls `remove_session` (`ssh.rs:1674`). The card stays bound to a member that is gone. Stage is refused, re-claim is refused, and the only option is dismiss. This was the "launch failed: keep a recoverable request" requirement, **met in the final diff (§8)**.

## 8. Final conclusion (frozen 0.4.11; supersedes the open items in §2–§7)

**Verdict: T-17 is fixed (after-fix PASS, C + R).** Approving a new member no longer loses the approved task. Creation and filling are now separate, recoverable steps, and the card is removed only after a positive terminal acknowledgement.

| Item | Final mechanism | Evidence (run by me unless noted) | Result |
|---|---|---|---|
| Card deleted before fill (root cause) | `request_finish` needs the stage receipt and is called only after a positive native stage | UI `spawn-refused`/`lost`/`readonly`/`attach-fail`/`disconnect`/`became-busy`: card kept, 0 finish | **Closed** |
| Duplicate creation (double click, two windows, retry before refresh) | Sync `locking` ref. Helper single-winner claim under `.membership.lock`. Join bound to the claim token. | `spawn-double` 1 create. Helper X1 / X2: 1 member added in each interleaving, old token cannot join after release. | **Closed** |
| Lost create reply (round 2 FAIL) | Release is safe: native joins before starting the CLI, and release and join are serialised | X1 / X2 helper probes. `spawn-create-lost`, `spawn-claim-cancel` PASS | **Closed** (round 2 claim withdrawn in §7) |
| **R1** slow create, claim expiry | An unconfirmed new-worktree claim can't be taken over or released until `request_worktree` records it (`prepared`). Timeout is 180 s for a new worktree, otherwise 120 s. Without a worktree an expired claim can be taken over, but the old token's join is refused, so its CLI never starts. | Helper: worktree unconfirmed + expired gives second claim rc 1 and release rc 1. `spawn-worktree-lost`/`copy-worktree-lost`: 0 creates, card kept, "Copy task". | **Closed** |
| **R6** launch failed, member removed | Card flagged `memberMissing`. "Recreate after checking" sends a claim naming the missing member. Native refuses if that tmux session is still live (`ssh.rs:1365`). The helper then clears `createdMember` and rebinds. | Helper: re-claim naming the missing member rc 0, new join rc 0, card rebound, text byte-identical. `spawn-(retry-)worktree-launch-fail` PASS. Root native: `spawn_replacement_refuses_a_live_previous_terminal` ok (`/tmp/happiest-0411-spawn-native-green.log`). | **Closed** |
| Lost stage reply, no replay | Receipt kept. Re-stage refused. Uncertain card has no retry, only "Copy task" / "Dismiss request". | Helper: receipt kept across 3 reads, re-stage rc 1. `spawn-lost`, `spawn-copy-lost` | **Closed** |
| Copy feedback | "Copied" status (or the error) shown when not busy | `spawn-copy-lost` and `spawn-copy-worktree-lost`: feedback "Copied", copied text exact | **Closed** |
| Readiness (R4) | 10 s, then throw ("task saved"). AGY only through the guarded paste. Native `verify` re-checks just before writing. | `spawn-waiting` (no stage), `spawn-retry-waiting`, `spawn-agy` | **Closed** |
| Request, text or target change | stage needs identical text, the same member and `permits()`. `allowed()` checked before and inside `verify`. | Helper and Dev tests. `spawn-transient` | **Closed** |
| Length and Chinese paths | Checked at claim, before creation (2400 including the header). No truncation. | Helper: 2400 accepted verbatim, 2401 refused. `spawn-length` 0 calls | **Closed** |
| Wording (R3) | A bound card shows "Dismiss request". "Recreate after checking" when the member is missing. | Code read | **Closed** |
| Room helper revision 2 | `ROOM_REVISION = 2` in `tied-room.py`, `tied-exchange.py` and `ssh.rs`. Marker line v2. | `test-tied-room.py` OK | **Closed** |

**Final runs (2026-12-27, frozen tree):**
- `node scripts/audit-ui-interactions.mjs --spawn`: exit 0, **30 / 30 PASS** (24 spawn cases plus 6 base). Log: `dist-mobile/reviews/tied-create-delivery-0.4.11/t20/spawn-ui-final.log`.
- `scripts/review-tied-spawn-t20.py` 8 / 8. `test-tied-spawn.py`, `test-tied-room.py`, `test-tied-bridge.py` and `test-tied-join.py` OK. `cargo test --lib` 131 passed. `npm run check:rules` exit 0.
- I did not run the full workspaces suite (Dev's).

**Native red / green for the R6 live-terminal guard (root, read by me):** `dist-mobile/reviews/tied-create-delivery-0.4.11/verification/`. The green log, from the main tree with real `Machine.tied_exchange`, the helper and a live tmux session: `spawn_replacement_refuses_a_live_previous_terminal` ok, with the request bytes unchanged. The red log, from a separate source copy with only this preflight disabled: the same test panics at `spawn_guard_tests.rs:43` with `claimed: true`. So the guard is what actually prevents replacing a live member. The main tree was not changed for the red run; package source hash `e01ca28a…` is unchanged. Details: `docs/ui-design/native-spawn-replacement-0.4.11.md`.

**Native and untested boundary:** a real remote with a slow `git worktree add`, real Codex/Claude/AGY prompt states during the first fill, two physical app windows on the same group, and the clipboard on Android.


---
**Final status (end of report):** no open application gaps. R1 and R6 are **closed** (§8). T-17 is fixed; T-20 is done.
