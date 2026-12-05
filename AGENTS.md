# Happiest

After each completed application change, run the relevant checks and rebuild the macOS app and both Android APKs before reporting completion. Use the next patch version so installed builds can detect the update. Keep the versions in package.json, package-lock.json, src-tauri/Cargo.toml, src-tauri/Cargo.lock, and src-tauri/tauri.conf.json in sync.

1. Build the Mac debug app with `npm run tauri -- build --debug --bundles app`. Ad-hoc sign and verify `src-tauri/target/debug/bundle/macos/Happiest.app` with `codesign`.
2. Build the Android ARM64 phone and HD debug APKs sequentially with `node scripts/android-build.mjs phone` and `node scripts/android-build.mjs hd`. Verify their versions, package IDs, and signatures. Keep the existing Android signing key for upgrades.
3. Link the verified Mac app and both APKs in the completion message. The APKs are in `dist-mobile/`. If a build fails, identify the failed platform and report the build error.
4. Record each packaged version locally: add an entry at the top of `RELEASES.md` with the version, date, a short summary of the changes, the checks run, and the artifact paths. Do not run `git commit`, `git tag`, `git push`, or `gh release`; the user syncs to GitHub centrally through the Git Sync session.
