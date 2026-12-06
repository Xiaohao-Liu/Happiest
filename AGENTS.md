# Happiest

After each completed application change, run the relevant checks and rebuild the macOS app and the Android APK before reporting completion. Use the next patch version so installed builds can detect the update. Keep the versions in package.json, package-lock.json, src-tauri/Cargo.toml, src-tauri/Cargo.lock, and src-tauri/tauri.conf.json in sync.

1. Build the Mac debug app with `npm run tauri -- build --debug --bundles app`. Ad-hoc sign and verify `src-tauri/target/debug/bundle/macos/Happiest.app` with `codesign`.
2. Build the universal Android ARM64 debug APK with `node scripts/android-build.mjs`. There is one APK for phones and tablets; the layout is chosen at runtime. Verify its version, package ID (`dev.happiest.prototype`), and signature. Keep the existing Android signing key for upgrades.
3. Link the verified Mac app and the APK in the completion message. The APK is `dist-mobile/Happiest-Android-arm64.apk`. If a build fails, identify the failed platform and report the build error.
4. Record each packaged version locally: add an entry at the top of `RELEASES.md` with the version, date, a short summary of the changes, the checks run, and the artifact paths. Do not run `git commit`, `git tag`, `git push`, or `gh release`; the user syncs to GitHub centrally through the Git Sync session.
