# PR result: 0.4.12 added to PR #34 (T-25)

- **PR:** https://github.com/Xiaohao-Liu/Happiest/pull/34. State **OPEN, MERGEABLE**, base `main`, 3 commits. Title: "0.4.12: Tied Room, unified UI, member-creation delivery and neutral panels (0.4.7–0.4.12)". The description is updated to the 0.4.12 scope.
- **Commit:** `89d99d7581ee9a50a32c5d2603af499a77d8ba93` on `release/0.4.10-unified-ui`, parent `7020c6d`.
- **Remote state:** after the push, `git ls-remote` shows `release/0.4.10-unified-ui` = `89d99d7…`, matching the PR head. `main` = `0ca8dbd`, unchanged. Before the push the branch was still `7020c6d` (no drift).
- **Authorisation:** Room card A-10, option 1 ("授权 Git Sync 将 0.4.12 追加到 PR #34 并更新说明；保持待合并").
- **Source:** frozen snapshot `/tmp/happiest-0.4.12-pr-snapshot/` (538 files). The application source hash `07eb696f…bd71` was reproduced in the PR worktree using the manifest's `hashAlgorithm` (paths sorted by `pathlib.Path`), and all 326 per-file digests match. This manifest has no archive hash; its archive's sha256 is `ad91fac6…3834`, recorded here for reference.
- **Scope:** only the 0.4.11 → 0.4.12 delta was applied in an isolated worktree. 21 files: 6 added, 15 modified, none removed. The snapshot delta has 22 files; `scripts/review-tied-spawn-t20.py` was already identical in `7020c6d`.
  - **Product:** CSS only (`src/desktop.css`, `overleaf.css`, `tied-room.css`, `style.css`).
  - **Versions:** 0.4.12 in all five files.
  - **Rest:** docs, the surface audit fixture and the review script.
  - **Cleanups kept:** the earlier home-path cleanup and the `.pyc` removal.
  - **No privacy hits** in the delta.
- **Packages (`dist-mobile/releases/0.4.12/`, not attached):**
  - `SHA256SUMS` OK for both files; `SOURCE-SHA256` = `07eb696f…`
  - Mac `codesign --verify --deep --strict` OK, CFBundleShortVersionString 0.4.12
  - APK `dev.happiest.prototype`, versionName 0.4.12, versionCode 4012, signer SHA-256 `4954f0d0…474b` (unchanged)
  - `RELEASES.md` has the 0.4.12 entry
- **Checks in the worktree:** `npm run build` ✓, `node --test scripts/*.test.mjs` 86/86. Reused: surfaces audit (Dev 50/50, my re-run 74/74), my pixel matrix (T-24), and full workspaces. The first full run timed out on the read-only mirror-size predicate (`mirrorFits`); a complete rerun of the unchanged suite on unchanged source passed 22 groups and 106 screenshots. The PR text states this without claiming device testing.
- **Not done (by design):** no push to main, no merge, no tag or release, no site, no personally signed copy, no `.claude/`, temporary images or `.pyc`. The user's main working tree was not checked out, reset or stashed. The worktree was removed afterwards.

## Follow-up: docs-only tense fix (2026-12-27)
- **Commit:** `601486285c45a75f3ee42695ccf96e92ff7f4631` on the same branch, parent `89d99d7`. `git ls-remote` shows the branch at `6014862…`; main is still `0ca8dbd`. PR #34 is open with 4 commits.
- **Change:** the last paragraph of `docs/ui-design/delivery-0.4.12.md` and the last sentence of the 0.4.12 `RELEASES.md` entry now say A-10 authorised adding the batch to PR #34 (still awaiting merge) instead of a pending decision. `pr-result-0.4.12.md` is added so the link resolves. The main tree has the same text.
- **Unchanged:** application source (hash still `07eb696f…`), versions, packages and archives.
