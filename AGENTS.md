# Happiest

## Development checks

- Keep unit tests for behavior that can fail silently with costly consequences, including parsers, security boundaries, persistence, migrations, concurrency, state machines and cross-platform paths. Test the real entry point with fixed expected outcomes and verify the test fails without the fix. Check UI changes with screenshots or a few critical end-to-end flows.
- Run `npm run check:rules` (also part of `npm run build`). Split work out of `src/main.tsx` when it reaches its checked line budget. Use existing theme tokens in CSS. Keep the baseline for existing exceptions and lower it as those exceptions are removed.
- Run the real CLI in an isolated PTY before adding or relying on an option. Record the version, date, platform and observed result in DEVELOPMENT.md. Help output is useful for finding candidates.
- Keep verification in the background. Use detached tmux or a headless renderer with seeded data and screenshots. Test native focus behavior on an isolated display. Do not raise or focus test windows on the user's desktop.

## CLI delivery

Treat filling the selected CLI as a critical user flow across Tied approvals, design notes, reviews and other manual sends. Verify the recipient and input permissions before writing. Keep existing drafts intact and leave Enter to the user. Show “filled” only after a positive terminal acknowledgement. Saving a request or copying its instruction is a separate result.

For changes to these paths, test transient refusals, a changed recipient or attachment, busy or read-only terminals, duplicate clicks and lost replies. Retry only explicit refusals within a short deadline. Preserve the message or notes after failure and prompt the user to check the terminal if the result is uncertain. Exercise both docked and standalone previews when changing design delivery. Use isolated PTYs or fixtures for these checks.

## Packaging

Run relevant checks after each change. Group related work (for example sidebar performance, rendering and interactions) into a single milestone. Continue within the agreed scope without a decision card per small step. Ask at significant direction or scope changes and for actions requiring approval. Keep an evidence log for unbundled changes. Package on user request or at an agreed delivery milestone, not after each small change. At packaging time, use the next patch version once for the batch so installed builds can detect the update. Keep the versions in package.json, package-lock.json, src-tauri/Cargo.toml, src-tauri/Cargo.lock, and src-tauri/tauri.conf.json in sync.

1. Build the Mac debug app with `npm run tauri -- build --debug --bundles app`. Ad-hoc sign and verify `src-tauri/target/debug/bundle/macos/Happiest.app` with `codesign`, then archive that copy for Git Sync. On the user's Mac, also run `npm run mac:local` when the personal signing identity is configured. It signs a separate copy outside the repository. Keep the personally signed app out of release archives.
2. Build the universal Android ARM64 debug APK with `node scripts/android-build.mjs`. There is one APK for phones and tablets; the layout is chosen at runtime. Verify its version, package ID (`dev.happiest.prototype`), and signature. Keep the existing Android signing key for upgrades.
3. Link the verified Mac app and the APK in the completion message. The APK is `dist-mobile/Happiest-Android-arm64.apk`. If a build fails, identify the failed platform and report the build error.
4. Record each packaged version locally: add an entry at the top of `RELEASES.md` with the version, date, a short summary of the changes, the checks run, and the artifact paths. Do not run `git commit`, `git tag`, `git push`, or `gh release`; the user syncs to GitHub centrally through the Git Sync session.

After a successful Mac or Android build, `scripts/prune-build-cache.mjs` keeps the newest three Happiest cache entries per category and the latest five release archives. Cleanup is skipped while Cargo or rustc is using the target directory.
