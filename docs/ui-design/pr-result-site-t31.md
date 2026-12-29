# PR result: promo site and vercel.json (Room T-31, card A-21)

Authorised by room card A-21 ("是的"): push the promo page and `vercel.json` to PR #35, preview first, and let the production site update on merge. No merge and no push to `main`.

- Commit: `ae98fb6ebb0c9ece053ea47060e294ecd51966e9`, parent `d78de3241986a63cc15f9df3e8d420602789898a`, on `council-room-0.4.17`. PR [#35](https://github.com/Xiaohao-Liu/Happiest/pull/35) is OPEN, MERGEABLE, base `main`, 10 commits. Remote `main` is unchanged at `0ca8dbd`.
- Contents: only root `vercel.json` (new) and `site/`. That is 61 files: 40 added (`vercel.json`, 32 webp screenshots, `capture/shots.mjs`, `capture/share.mjs`, 5 demo agent SVGs and the Lucide licence), 15 modified (pages, styles, build script and test, demo app and fixture, capture, share images) and 6 old single-theme webp files deleted. Every added or modified file is byte-identical to the working tree. No other application changes are included.
- Not included: `site/.vercel/` (gitignored), `.DS_Store`, `dist-mobile/`, `src-tauri/target/`, `.claude/`, and all other uncommitted application work (0.4.21 onwards).
- Check: `node --test site/build.test.mjs` 2/2 in the worktree.
- Privacy: the text files contain no keys, emails or home paths; the only match is the repository's public GitHub Pages URL. I opened sample screenshots (workspace dark EN, Room light ZH), and they show only the "Payments" demo data with `/demo/…` paths.
- PR description: added a "Promo site" section with no paths and no @-mentions; the Claude Code signature line is kept.

## Vercel preview
None available. For `ae98fb6` GitHub shows no commit statuses, no check runs, no bot comments on PR #35, and no deployments on the repository. This suggests the Vercel Git integration is not connected to this repository (or does not build preview branches), so merging may not update the production site automatically either. Someone with access should check that the Vercel project is linked to this repository. A manual `vercel deploy` would need its own card.
