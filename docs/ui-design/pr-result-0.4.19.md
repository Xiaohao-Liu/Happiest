# PR result: 0.4.18–0.4.19 (Room T-8, card A-3)

Authorised by room decision card A-3 (option 1: push to PR #35 on `council-room-0.4.17` and update the description). No merge, tag, release or site deploy. PR #34 was left alone.

- PR: [#35](https://github.com/Xiaohao-Liu/Happiest/pull/35), now titled "0.4.7–0.4.19: Council Room, org chart, liaison-only lead meetings, Room entry points and GPU idle fixes". Status: OPEN, MERGEABLE, base `main`, 8 commits.
- New commit: `e7ae1fad2a443bc29a2a88640206756253d4b1dd`, parent `2e72a0790586913575d36a1c6d5220997c203ede` (the previous head; no drift). It touches 71 files (7 added, 64 modified, none deleted), +2325/−434.
- There is no separate 0.4.18 source snapshot, because the working tree was already at 0.4.19. Both versions are therefore in one commit, and the commit message lists each version's changes.
- Remote `main` is still `0ca8dbd325513ee72d0ec0f3b6cc55ddc45c7bee`.

## Source
- I froze the tree at 21:23. The 0.4.19 packages were written at 21:15, and only RELEASES.md changed after that.
- The 0.4.19 RELEASES method (`git ls-files -co --exclude-standard` over src, src-tauri/src and src-tauri/android, plus package.json, package-lock.json, Cargo.toml, Cargo.lock and tauri.conf.json, `sort -u`, SHA-256 of the `shasum` lines) gives `4cf622ef…ace2` on the working tree, equal to `dist-mobile/releases/0.4.19/SOURCE-SHA256`. The committed tree is that set without the untracked `__pycache__/*.pyc`.
- Added files: `src/council-setup.tsx`, `src/council-steps.tsx`, `src/council-task-target.ts`, `src/room-decisions.ts`, `src/rooms-entry.ts`, `scripts/council-relay.test.mjs` (part of the Node suite) and `docs/ui-design/pr-result-0.4.17.md`.

## Excluded
`.claude/` (`scheduled_tasks.lock`; no `settings.local.json` present), `pasted-image-0f23ba3e.png`, `pasted-image-8e9e8606.png`, 9 `__pycache__/*.pyc`, `.DS_Store`, and everything gitignored (`dist-mobile/` packages and screenshots, `src-tauri/target/`, `dist/`, `node_modules/`). I checked `git diff --cached --stat` and the name list before committing.

## Privacy scan (added lines only)
No keys, tokens or email addresses, and no user home path. The only path matches are the generic `~/Library/Application Support/Happiest Local Builds/…` lines in the 0.4.18 and 0.4.19 RELEASES entries (no username, same wording as the already committed 0.4.14–0.4.17 entries), plus placeholder names quoted in `pr-result-0.4.17.md`. The `@` matches are CSS `@media`/`@container` rules. The PR title and body contain no paths, emails or @-mentions.

## Checks (separate worktree of `e7ae1fa`)
`npm run build` (with `check:rules`) ✓, `npx tsc --noEmit` ✓, `node --test scripts/*.test.mjs` 110/110, 15 `scripts/test-*.py` suites plus `test_tied_exchange.py` and `test_happiest_todos.py` OK (tmux client: 1 skipped), `cargo test --lib` 136 passed, 35 ignored.

## Packages (not attached)
- 0.4.18: `SHA256SUMS` OK; the Mac ZIP (extracted with ditto) passes codesign, version 0.4.18; APK versionCode 4018, signer `4954f0d0…474b`.
- 0.4.19: `SHA256SUMS` OK; the Mac ZIP (extracted with ditto) passes codesign, version 0.4.19; APK `dev.happiest.prototype`, versionCode 4019, signer `4954f0d0…474b`.

## Working tree
The main checkout is still on `main` with all its uncommitted changes. Nothing was checked out, reset or stashed. The temporary worktree has been removed. The local `council-room-0.4.17` ref now points at `e7ae1fa`.

Not tested: a real Mac window, Android devices or a real cross-machine meeting.
