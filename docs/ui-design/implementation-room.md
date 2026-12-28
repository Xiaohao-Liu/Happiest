# Room implementation and verification

2026-12-27 · A-6 accepted the design stage; T-10 and T-1 implementation · target package 0.4.10.

## Changes

- Room opening intent and preferred width are stored per Tied group, within the current workbench window. Switching to an unrelated session temporarily hides the panel. Explicitly hiding a group keeps that group closed after switching away and back. When a session belongs to several opened groups, the explicitly selected Room wins.
- Visited panels retain their real DOM, tabs, scroll containers and draft state. Hidden panels have no layout box, close their popovers and modal sheet, stop their presentation timer and cannot send from the composer or thread. A Room round change (`RoomSummary.id`) remounts only that group's content; a removed group is released. A missing inbox refresh retains the last known content. Right-panel exclusivity remains in the workbench controller.
- Chart collapse preference is keyed by group. Short panels start with a compact chart and let expanded chart and composer yield to each other. The phone sheet shares height with the dialog header rather than adding a full viewport below it. A 360×463 viewport retains at least 120px of main body with the composer expanded. Keyboard segments use arrows/Home/End and one Tab stop, and ignore IME composition/229.
- Queued events and an actual staged wake have distinct labels. Busy inputs describe the reason to check the CLI. AGY's running metadata can reach its native composer guard because the CLI reports running even when idle; other busy or exited agents remain excluded.
- Native wakes time out after 30 seconds. The frontend waits 45 seconds for an acknowledgement; a missing/uncertain result quarantines the original events, and an unresolved invocation prevents another wake to that member. Server leases older than 120 seconds are likewise preserved as uncertain history, without automatic replay. A later event is separate from that original batch.
- Only the verified AGY 1.6.4 “Introducing Gemini Helium” passive notice can be automatically dismissed. Exact notice text, empty input, cursor/modes, pane identity, unchanged screen and a quiet user are required. The action sends one Escape and returns not-ready; a later tick must validate the ordinary composer again. Unknown notices, permissions, confirmation state, drafts and active work stay untouched. See DEVELOPMENT.md for observed CLI version and fixture boundaries.

## Evidence

| Verification | Result / evidence |
| --- | --- |
| Real Room UI in headless Chromium | `scripts/test-tied-room-ui.mjs` PASS: Chinese dark, English light, phone sheet; screenshots `dist-mobile/reviews/ui-implementation/room/` |
| Retained layout through real hook and panels | A→B→A preserves composer DOM, draft and Activity tab; explicit hide remains hidden; new round clears draft; overlapping groups select explicitly; per-group widths and reset isolated |
| Red baseline | Original hook fails return-to-A assertion, `/tmp/happiest-room-retention-red.log` |
| Short phone real UI audit | `scripts/audit-ui-interactions.mjs` PASS at 412×900 and 360×463; composer bottom within viewport, no scroll overflow, main body ≥120px |
| Room status/scheduling units | `scripts/tied-room.test.mjs`: 14 PASS; AGY candidate and queued/staged tests fail without the changes |
| Room Python helper | `scripts/test-tied-room.py`: 23 PASS, including aged staged lease→uncertain, no replay, old receipt rejection, new event isolated; removing expiry fails before-fix test |
| Native tests | Default Rust tests 131 PASS. Four isolated `ssh::tests::room_` integrations PASS: empty composer, recent user keys, known notice, fake-members end to end |
| Notice red/green through real entry | Disable only dismissal branch: expected Escape `[27]`, actual `[]`; restored guard PASS. `/tmp/happiest-room-native-notice-red.log`, `/tmp/happiest-room-rust-pty.log` |
| Independent review | `implementation-review.md` (T-13), including real sidebar two-Room flow and call counts |

The retained composer test now asserts no **visible** composer in a task thread; its hidden DOM is intentionally retained to preserve the draft. Workspace tests check visibility rather than absence for retained panels. These changes keep the original user-visible assertions. The short-screen audit explicitly expands the newly collapsible composer and strengthens the body-height assertion.

Native IME candidate windows, physical Android keyboards/safe areas, accessibility announcements and arbitrary future AGY notices are outside the headless fixture evidence. No live user terminal received a test wake or automatic Escape.

Persistent-notice follow-up: the pane records the last dismissed announcement fingerprint in a pane-local tmux option before Escape. A persistent notice is left for the user after the first attempt. The isolated real-entry regression reproduced three Escape bytes before the guard, then expects exactly one across three scheduling attempts (`/tmp/happiest-room-notice-once-red.log`, `/tmp/happiest-room-notice-once-green.log`). No retry is inferred as successful delivery.

UI-010 final follow-up: template cards in RoomOpen use the same `radioKeys` handler as segmented controls. The real UI test first failed with three Tab stops instead of one (`/tmp/happiest-room-template-red.log`), then passed with a single Tab stop, ArrowRight selection and IME/229 refusal. Both languages pass; the same regression also checks segment ArrowRight/Home navigation. This closes the independent review's final template-picker finding.
