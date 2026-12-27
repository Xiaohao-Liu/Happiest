# PR result: 0.4.7–0.4.17 (Room T-19, card A-7)

Authorised by room decision card A-7 (accepted): push branch `council-room-0.4.17` and open a PR into `main`. No merge, no release, no site deploy.

- PR: [#35](https://github.com/Xiaohao-Liu/Happiest/pull/35) "0.4.7–0.4.17: Council Room, org chart, GPU idle fixes", base `main`, head `council-room-0.4.17` = `2e72a0790586913575d36a1c6d5220997c203ede`. State OPEN, MERGEABLE.
- Remote `main` is still `0ca8dbd325513ee72d0ec0f3b6cc55ddc45c7bee` (0.4.6).
- The branch starts from PR #34's head `a554d8b` (0.4.7–0.4.14, already reviewed) so that history is kept. PR #34 stays open and becomes redundant once #35 is merged; if #35 is merged with a merge commit, GitHub marks #34 as merged automatically.

## Commits (main..council-room-0.4.17)
`fa3847a` 0.4.7–0.4.10 · `7020c6d` 0.4.11 · `89d99d7` 0.4.12 · `6014862` docs · `0f1fa2c` 0.4.13 · `a554d8b` 0.4.14 · `2e72a07` 0.4.15–0.4.17 (89 files: 35 added, 54 modified, none deleted).

## Source
- I froze the working tree at 18:05, after packaging (17:57). The only file changed after packaging was RELEASES.md.
- Application source hash computed with the RELEASES 0.4.17 method (`git ls-files -co --exclude-standard` over src, src-tauri/{src,android,capabilities,icons,build.rs,Cargo.toml,Cargo.lock,tauri.conf.json}, package.json, package-lock.json, index.html, vite.config.ts, tsconfig.json; C-locale sort; SHA-256 of the `shasum` lines). On the working tree it gives `3071c678…9424`, equal to `dist-mobile/releases/0.4.17/SOURCE-SHA256`. The committed tree is the same set without the untracked `__pycache__/*.pyc` files (`97c2f572…3327`), and every other file matches byte for byte.
- Versions are 0.4.17 in package.json, tauri.conf.json and Cargo.toml.

## Excluded
`.claude/` (including `scheduled_tasks.lock`), `pasted-image-0f23ba3e.png`, `pasted-image-8e9e8606.png`, 9 `__pycache__/*.pyc` files (scripts/, src-tauri/src/, src-tauri/src/ssh/), and everything gitignored (`dist-mobile/` packages and review screenshots, `dist/`, `src-tauri/target/`, `src-tauri/gen/`, `node_modules/`, `.vercel/`, `*.zip`). No `.pem`, keystore or `.env` files were found.

## Privacy scan
Searched for home paths, the user's email domains, private keys, GitHub/OpenAI/AWS/Slack tokens, and large or binary files. The only new match was a local profiling path in `DEVELOPMENT.md` line 28. I replaced it in the working tree with "原始数据保存在本机的 profiling 草稿目录（未纳入仓库）". The file is docs only and outside the source-hash set. The remaining matches already existed before this branch: placeholder paths in test fixtures (`/Users/me`, `/Users/user`, `/Users/fixture`), the sensitive-text regular expressions and an existing `BEGIN PRIVATE KEY` test fixture. The commits use the repository's configured Git identity; the PR body contains no email and no @-mentions.

## Checks (separate worktree of the final commit)
`npm run build` ✓ (rules and TypeScript), `node --test scripts/*.test.mjs` 104/104, 15 `scripts/test-*.py` suites plus `test_tied_exchange.py` and `test_happiest_todos.py` OK (tmux client: 1 skipped), `cargo test --lib` 136 passed, 35 ignored.

## Packages (`dist-mobile/releases/0.4.17/`, not attached)
`SHA256SUMS` OK for both files. Mac ZIP extracted with `ditto`: `codesign --verify --deep --strict` OK, version 0.4.17. A plain `unzip` extraction fails codesign ("sealed resource is missing or invalid"); that comes from unzip's handling of the bundle, not the archive. The built bundle in `src-tauri/target` verifies too. APK: `dev.happiest.prototype`, versionCode 4017, versionName 0.4.17, original signer `4954f0d0…474b`.

## Working tree
The main checkout is still on `main` (`0ca8dbd`) with all its uncommitted changes. Nothing was checked out, reset or stashed, and the only edit is the one-line DEVELOPMENT.md redaction above. The branch was built in a separate worktree, which has been removed.

Not tested: real Mac WKWebView and Android devices, the Android Back key, and real cross-machine meetings.
