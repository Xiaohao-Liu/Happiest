# PR result: 0.4.14 (T-32, card A-14)

Authorised by room decision card A-14 (option 1: append 0.4.14 to PR #34, keep unmerged).

- PR: [#34](https://github.com/Xiaohao-Liu/Happiest/pull/34), branch `release/0.4.10-unified-ui`. Status: OPEN, MERGEABLE, 6 commits.
- New title: "0.4.14: Tied Room, unified UI, member delivery, neutral panels, Room deliverables and shared file preview (0.4.7–0.4.14)".
- New head: `a554d8b16c45cc12ee64bbca1b0f24cf0421d546`, parent `0f1fa2c0e7e1930d8df8148435d816d7b2157e89` (the expected previous head; no drift).
- Remote `main`: `0ca8dbd325513ee72d0ec0f3b6cc55ddc45c7bee`, unchanged. No merge, no push to main, no tag, no release, no site publish.

## Source checks
- Frozen snapshot: `/tmp/happiest-0.4.14-pr-snapshot-final/`. The archive SHA-256 `da365df3…43eb` matches its manifest.
- Application source SHA-256 `8307692035a85bec772dce07877c8a937170bf8b631bcbc84e78523a83bc6f6b` reproduced over 335 files using the manifest's method. It equals the package `SOURCE-SHA256`.
- Delta from the 0.4.13 snapshot: 27 files (6 added: `src/file-preview-panel.tsx`, `src-tauri/src/file_open.rs`, `src-tauri/src/lan/room_files.rs`, `src-tauri/android/FileOpenPlugin.kt`, `docs/ui-design/delivery-0.4.14.md`, `docs/ui-design/pr-result-0.4.13.md`; 21 modified). Commit: 27 files, +764/−254.
- Privacy: the delta adds no new matches for home paths, email or private keys. No `.pem`, `__pycache__`/`.pyc`, `.claude/`, pasted images, packages or the personally signed app were committed. The earlier `.pyc` removal is retained.
- Versions are 0.4.14 in package.json, tauri.conf.json and Cargo.toml (lock files from the snapshot).

## Checks in the isolated worktree
`npm run build` ✓, `node --test scripts/*.test.mjs` 86/86, `test-tied-room.py` OK, `test-tied-spawn.py` OK, `cargo test --lib` 133 passed (35 ignored).

## Packages (`dist-mobile/releases/0.4.14/`, not attached)
`SHA256SUMS` OK for both files. Mac zip: codesign `--deep --strict` OK, version 0.4.14. APK: `dev.happiest.prototype`, versionCode 4014, versionName 0.4.14, signer `4954f0d0…474b` (the original key).

The worktree was removed afterwards. The main working tree's uncommitted changes were left untouched.
