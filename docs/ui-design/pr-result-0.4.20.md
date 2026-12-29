# PR result: 0.4.20 (Room T-11, card A-3)

Authorised by room decision card A-3 (option 1: add a 0.4.20 commit to PR #35 and update its description). No merge, tag, release or site deploy. PR #34 was left alone.

- PR: [#35](https://github.com/Xiaohao-Liu/Happiest/pull/35), now titled "0.4.7–0.4.20: Council Room, org chart, coordinator Room lead meetings, Room entry points and GPU idle fixes". Status: OPEN, MERGEABLE, base `main`, 9 commits.
- New commit: `d78de3241986a63cc15f9df3e8d420602789898a`, parent `e7ae1fad2a443bc29a2a88640206756253d4b1dd` (no drift). It touches 73 files: 13 added, 55 modified and 5 deleted (`src/council-decision.tsx`, `council-invite.tsx`, `council-meeting-view.tsx`, `council-participants.tsx`, `council-steps.tsx`, all removed with the old invitation flow).
- Remote `main` is still `0ca8dbd325513ee72d0ec0f3b6cc55ddc45c7bee`.

## Source
The 0.4.20 RELEASES method hashes every tracked and untracked non-ignored file except RELEASES.md, sorted with `sort -u`. On the working tree it gives `22a56348…cea165`, equal to `dist-mobile/releases/0.4.20/SOURCE-SHA256`. Only RELEASES.md changed after packaging (23:25). The committed tree is that set without the local-only files.

## Excluded
`.claude/`, the two `pasted-image-*.png`, `__pycache__/*.pyc`, `.DS_Store`, and everything gitignored (`dist-mobile/` packages and screenshots including `reviews/coordinator-room-0420/`, `src-tauri/target/`, `dist/`, `node_modules/`). I checked `git diff --cached --stat` before committing.

## Privacy scan (added lines)
No keys, tokens, email addresses or user home paths. The matches are generic `~/.local/share/happiest/room-archives` and `~/Library/Application Support/…` paths in DEVELOPMENT.md and RELEASES.md (no username), `/Users/me/profiler` placeholders in `test-meeting-room-ui.mjs`, a fake `BEGIN PRIVATE KEY` test input in `test-coordinator.py` used to check masking, and the masking regexes themselves. The PR title and body contain no paths, emails or @-mentions.

## Checks (separate worktree of `d78de32`)
`npm run build` ✓, `npx tsc --noEmit` ✓, `node --test scripts/*.test.mjs` 115/115, 17 `scripts/test-*.py` suites plus `test_tied_exchange.py` and `test_happiest_todos.py` exit 0 (tmux client: 1 skipped), `cargo test --lib` 137 passed, 36 ignored.

## Packages (`dist-mobile/releases/0.4.20/`, not attached)
`SHA256SUMS` OK. The Mac ZIP (extracted with ditto) passes codesign, version 0.4.20. APK `dev.happiest.prototype`, versionCode 4020, signer `4954f0d0…474b`.

## Working tree
The main checkout is still on `main` with its uncommitted changes, which I did not touch. The temporary worktree has been removed.

Not tested: a real Mac window, Android devices, a real cross-machine meeting, or a real dissolve or group creation. Known limit: new groups are always created on the coordinator's machine.
