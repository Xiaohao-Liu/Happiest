# PR handoff: 0.4.10 unified UI fixes (T-14)

Read-only preparation. Nothing here has been committed, pushed, published or discarded.

- **Prepared:** 2026-12-27, by Git Sync.
- **Repository:** the local Happiest checkout, branch `main`.
- **Remote state:** `origin/main` = local `HEAD` = `0ca8dbd` ("docs: add UI coverage review (T-4)"). The fetch showed 0 ahead and 0 behind, so there is no remote drift to merge first.
- **Working tree:** `package.json` 0.4.10. 54 tracked files modified (+1716 / −403) and 52 new files to include. None are staged.

## 1. What the change set contains

The working tree holds four unsynced versions, recorded in `RELEASES.md` as 0.4.7, 0.4.8, 0.4.9 and 0.4.10 (none marked synced). The last published release is v0.4.6. So the PR must carry everything from 0.4.7 onward, not only the 0.4.10 UI fixes.

| Area | Files (tracked = M, new = A) |
|---|---|
| **Tied Room (feature plus T-10 fixes)** | A: `src/tied-room.ts`, `tied-room-host.ts`, `tied-room-panel.tsx`, `tied-room-view.tsx`, `tied-room-canvas.tsx`, `tied-room-cards.tsx`, `tied-room-chart.ts`, `tied-room-controls.tsx`, `tied-room-open.tsx`, `tied-room-templates.ts`, `tied-room.css`, `room-layout.ts`, `retained-room-panels.tsx`, `src-tauri/src/tied_room.rs`, `src-tauri/src/ssh/tied-room.py`. M: `src-tauri/src/lib.rs`, `src-tauri/src/ssh.rs`, `src-tauri/src/ssh/tied-exchange.py`, `tied-context.py`, `tied-monitor.py`, `src/tied-exchange.ts`, `src/tied-inboxes.ts`, `src/tied-graph.tsx`, `src/coordination.ts`, `src/decisions.tsx` |
| **AGY input guard / model-notice dismissal** | M: `src-tauri/src/ssh/agy_input.rs`, `src-tauri/src/ssh/tests.rs` |
| **Tied organize** | A: `src/tied-organize.tsx`, `src/tied-organize.css` |
| **Unified UI fixes (UI-001 to UI-011)** | M: `src/session-rotation.tsx` (T-16), `src/design-target-picker.tsx`, `select-field.tsx`, `dialog.tsx`, `setting-controls.tsx`, `tied-settings.tsx`, `overleaf-settings.tsx`, `session-history.tsx`, `session-management.tsx`, `session-dialogs.tsx`, `remote-details.tsx`, `overview.tsx`, `jump-places.tsx`, `retained-space.tsx`, `trackpad-scroll.ts`, `very-happy.tsx`, `style.css`, `desktop.css`, `main.tsx`. A: `src/settings-dialog.tsx`, `src/machine-settings.tsx` |
| **Android / LAN** | M: `src/terminal-deck.tsx` (T-15 grid fit), `src-tauri/android/BackNavigationPlugin.kt`, `WorkspaceSyncJob.kt`, `src-tauri/src/android_back.rs`, `src-tauri/src/lan.rs`, `lan/background.rs`, `lan/host.rs`, `lan/workspace.rs`, `scripts/android-build.mjs` |
| **Version (keep in sync)** | M: `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/tauri.conf.json` (all 0.4.6 → 0.4.10; no dependency changes in either lockfile) |
| **Tests and fixtures** | M: `scripts/fixtures/space-workspaces.js`, `scripts/test-space-workspaces.mjs`, `scripts/test-preview-design-ui.mjs`, `scripts/test-tied-bridge.py`, `scripts/test-tied-join.py`, `scripts/test-tied-spawn.py`, `scripts/rule-baseline.json`. A: `scripts/tied-room.test.mjs`, `scripts/test-tied-room-ui.mjs`, `scripts/test-tied-room.py`, `scripts/audit-ui-interactions.mjs`, `scripts/fixtures/audit-shared-controls.mjs`, `scripts/capture-ui-coverage.mjs`, `scripts/capture-ui-specimen.mjs`, `scripts/fixtures/ui-coverage-overlay.js`, `scripts/test-terminal-fit.mjs`, `scripts/fixtures/terminal-fit.tsx` (T-15) |
| **Docs** | M: `DESIGN.md`, `DEVELOPMENT.md` (records AGY 1.6.4 and the exact notice scope), `RELEASES.md`, `docs/ui-design/coverage-review.md`. A: all other `docs/ui-design/*.md`, plus `catalogue.html`, `catalogue.css`, `catalogue.js` |
| Site pages | Not yet regenerated for 0.4.10. A normal sync rebuilds `site/index.html` and `site/zh.html` with `SITE_URL=https://happiest-two.vercel.app/ node site/build.mjs` and commits them. |

**Exclude** (untracked, never commit):
- `.claude/`
- `pasted-image-8e9e8606.png`
- `src-tauri/src/__pycache__/` and `src-tauri/src/ssh/__pycache__/*.pyc`
- `dist/`, `dist-mobile/` (includes `dist-mobile/reviews/` screenshots and release archives), `src-tauri/target/`
- any `.pem`, `.env` or `.vercel/`

Stash `stash@{0}` ("local 0.3.13 packaging records") and the 0.4.2 stash are old local records. Leave them alone.

**Checks already done on this tree (read-only):**
- **Secret scan** of all added lines, including new files, for private keys, the private Tailscale IP, the local home path, `ghp_`, `AKIA`, `client_secret` and the user's email: no hits, apart from the existing secret-redaction regex.
- **New hosts:** only reference links to `github.com/stablyai/orca` and `github.com/paperclipai/paperclip` in docs, local loopback in tests, and `overleaf.example.test` in the review overlay.

## 2. Suggested branch, title and body

- **Branch:** `release/0.4.10-unified-ui`, cut from `0ca8dbd`.
- **Title:** `0.4.10: Tied Room, unified UI fixes and Room wake/layout reliability (0.4.7–0.4.10)`

**Body:**

```
Syncs 0.4.7–0.4.10 from the local workspace (see RELEASES.md).

Tied Room
- Session rotation focuses the new terminal only after its dialog has closed, and never if the user moved on (T-16).
- Android terminal grid fit no longer shrinks across repeated fits; read-only mirror scale and actual size unchanged (T-15).
- Room panel, tasks/feed/notes, decision cards, templates and scheduler (0.4.7–0.4.9).
- T-10: per-group Room layout survives switching (A→B→A restores A; explicit close kept; drafts/tabs per group; new round clears only that group).
- T-10: stuck wakes are bounded (native 30 s / host 45 s → uncertain) and an unreturned wake locks the member, so nothing is replayed.
- Antigravity 1.6.4 "Introducing Gemini Helium" notice: one guarded Esc per notice only on the Room wake path (exact text, empty composer, quiet user, same pane fingerprint); never counted as delivery.

Unified UI (docs/ui-design/unified-spec.md, fix-plan.md)
- UI-001 IME-safe design target picker; UI-002 phone Room height; UI-003 select anchoring; UI-004 stable settings frame;
  UI-005 Tied auto-admit switch; UI-006 machine details as the active layer; UI-007/008 Overleaf loading, identity and recoverable errors;
  UI-009 English UI without hard-coded Chinese; UI-010 Room radio keyboard model; UI-011 Space colour contrast.

Android / LAN
- Background workspace sync and back navigation updates (see RELEASES.md 0.4.7–0.4.9).

Verification
- tied-room.test 14/14, test-tied-room-ui PASS, audit-ui-interactions --shared 35/35, cargo test --lib 131 passed,
  isolated tmux room_ 4/4 (incl. persistent notice gets one Escape), Python Tied suites OK.
- Independent review: docs/ui-design/implementation-review.md (Rounds 1–5). Native items still pending: real IME,
  soft keyboard/safe area, screen reader, live AGY notice, physical Android/HD.

Artifacts: Happiest-macOS-0.4.10.zip (ad-hoc signed) and Happiest-Android-arm64.apk (versionCode 4010, same signer).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

## 3. Authorisation: what exists and what's missing

| Step | Status |
|---|---|
| Read-only inventory (this file) | Authorised by T-14 |
| Commit to `main` + tag + push + GitHub release (the usual Git Sync flow) | The user's standing "同步，并且打包" requests cover this in normal syncs. **But** this room's rules require a decision card before any push or publish, and T-14 says to wait for root's final card. **Not authorised yet.** |
| Branch + PR instead of a direct `main` commit (T-10 user request) | **Needs a choice on the final card:** (a) PR from `release/0.4.10-unified-ui`, merged by the user, then Git Sync tags v0.4.10 and creates the release from merged `main`; or (b) the usual direct commit to `main` + tag + release. The two conflict with AGENTS.md's central Git Sync flow, so the card should name one. |
| GitHub release with Mac/Android assets | Needs the same card. The assets must be the verified 0.4.10 builds (`dist-mobile/releases/0.4.10/`): Mac ad-hoc signature verified, APK versionName 0.4.10 / versionCode 4010 / signer SHA-256 `4954f0d0…474b`. |
| Website deploy | Not part of this. The user declined publishing the site on 2026-12-25. |
| Open item before merge | UI-010 template picker keyboard model: root is adding shared radio keys to the template cards. Re-verify after that lands; it may change the file list (`src/tied-room-open.tsx`) and the tests. |

## 4. Steps for Git Sync once the card is approved (not done)
1. `git fetch`; confirm `origin/main` is still `0ca8dbd` (otherwise rebase or merge, and recheck).
2. Re-run the checks: `npm ci`, `npm run build`, `node --test scripts/*.test.mjs`, the Python Tied suites, `cargo test --lib`, and the isolated tmux `room_` tests.
3. Mark 0.4.7–0.4.10 "(synced)" in `RELEASES.md` and add the Git Sync line, then rebuild the site pages.
4. Stage exactly the files in §1. Check `git status` shows only the excluded paths left untracked.
5. Either (a) branch, commit, push the branch and `gh pr create` with the title and body above; or (b) commit to `main`, tag `v0.4.10`, push, and `gh release create v0.4.10 --latest` with both assets.

## 5. 负责人最终 PR 边界（待决策卡授权）

T-10 用户明确要求提交 PR，因此最终卡片采用 **分支 PR** 方案：由中央 Git Sync 从已核对基线建立 `release/0.4.10-unified-ui`，提交本清单与本轮补充文件，推送该分支并创建 PR。**不直接提交/推送 main、不自动合并、不建 tag/Release、不部署或改动网站。** 上文的常规直接同步/Release/站点步骤仅是原流程说明，不构成本次授权。创建 PR 也不应把版本标成已合并发布。

补充范围：`src/terminal-deck.tsx`、`scripts/test-terminal-fit.mjs`、`scripts/fixtures/terminal-fit.tsx` 及 `implementation-terminal-fit.md`；T-16 的会话轮换焦点修复、对应回归与实施报告；`delivery-0.4.10.md`。UI-010 模板键盘缺口已由真实中英回归关闭，见独立复核 Round 6。T-15 网格专项 14/14、未改断言的完整工作台串行复跑退出 0。

最终卡片必须附交付索引与验证完毕的包。包不进入 Git；PR 中附本地构建路径和校验记录即可。本轮仍保留所有无关未跟踪文件，不能用全量 `git add .` 把缓存或本地配置带入。

## 5. Frozen source snapshot (added 2026-12-27, after T-17 was opened for 0.4.11)
Root froze the 0.4.10 PR source at `/tmp/happiest-0.4.10-pr-snapshot/` (`source.tar.gz` + `manifest.json`). The manifest gives base `0ca8dbd`, version 0.4.10 and `applicationSourceSha256` `d40f3d30…65ee`, matching the final packages. The PR must be built from this snapshot, **not** from the main working tree, which will start receiving T-17 / 0.4.11 changes.

**Read-only check of the snapshot (Git Sync):**
- **Size:** 522 files, versions 0.4.10 in `package.json` and `Cargo.toml`.
- **No excluded paths:** no `.claude/`, caches, build output, `.pem`, `.env` or `.vercel/`. `site/.vercelignore` is an existing tracked file and correct.
- **Compared with `0ca8dbd`:**
  - It adds 60 files: the §1 list plus four the first draft missed: `docs/ui-design/delivery-0.4.10.md`, `implementation-rotation-focus.md`, `implementation-terminal-fit.md` and `scripts/fixtures/audit-rotation-focus.mjs`.
  - It **removes** `src-tauri/src/ssh/__pycache__/tied-exchange.cpython-313.pyc`, a cache file committed by mistake earlier. The removal is a cleanup and should stay in the PR.
- **Secret scan of the extracted tree:**
  - No keys or tokens. `scripts/test-skills.py`'s `-----BEGIN PRIVATE KEY-----` string is an existing test fixture, already in `0ca8dbd`.
  - **One finding:** the snapshot's copy of this file (`pr-handoff-0.4.10.md`) contained the local home path. It is fixed in the working tree. Either refresh that single file in the snapshot, or drop `pr-handoff-0.4.10.md` from the PR (it is a process note, not product documentation).

**Procedure once A-7 is approved (not done):**
1. `git worktree add <scratch>/happiest-pr-0.4.10 -b release/0.4.10-unified-ui 0ca8dbd`. This is an isolated worktree outside the user's main tree; the main tree is not touched.
2. In the worktree, unpack the snapshot over the checkout and remove the files the snapshot omits (the stale `.pyc`). Confirm with `git status` that the changed and added set equals the manifest. Verify `applicationSourceSha256` with the same method root used.
3. Apply the §5 finding (fixed handoff or drop it).
4. Run the checks from §4 step 2 inside the worktree.
5. Commit, then push only the branch, and `gh pr create` with the §2 title and body. Tag and release only after the user merges, or as the A-7 card says.
6. Remove the worktree afterwards. The main working tree, its stashes and T-17 changes are left as they are.
