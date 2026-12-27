import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, copyFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pruneBuildCache } from "./prune-build-cache.mjs";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
// A single universal APK (package dev.happiest.prototype). The layout is chosen at runtime from the
// screen size and can be changed in Settings, so there is no separate HD build any more.
if (process.argv[2] && process.argv[2] !== "universal") {
  throw new Error("The Android build no longer has phone/HD variants. Run: node scripts/android-build.mjs");
}
const { VITE_HAPPIEST_MOBILE_LAYOUT: _layout, HAPPIEST_ANDROID_VARIANT: _variant, ...inherited } = process.env;
const env = {
  ...inherited,
  CARGO_PROFILE_DEV_DEBUG: "0",
  CARGO_PROFILE_DEV_STRIP: "symbols",
};
if (process.platform === "darwin") {
  const sdk = join(homedir(), "Library/Android/sdk");
  if (existsSync(sdk)) env.ANDROID_HOME ??= env.ANDROID_SDK_ROOT ?? sdk;
  const ndk = join(env.ANDROID_HOME ?? sdk, "ndk/27.2.12479018");
  if (existsSync(ndk)) env.NDK_HOME ??= ndk;
}
const tauri = join(process.cwd(), "node_modules/.bin/tauri");
function run(args) {
  const result = spawnSync(tauri, args, { env, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const android = "src-tauri/gen/android";
if (!existsSync(join(android, "app/build.gradle.kts"))) run(["android", "init"]);
// The CLI template can emit "node tauri" relative to src-tauri, where no such file exists.
const task = join(android, "buildSrc/src/main/java/dev/happiest/prototype/kotlin/BuildTask.kt");
if (existsSync(task)) {
  const code = readFileSync(task, "utf8");
  if (code.includes('"""node"""') && code.includes('listOf("tauri", "android"')) {
    writeFileSync(task, code.replace('listOf("tauri", "android"', 'listOf("../node_modules/@tauri-apps/cli/tauri.js", "android"'));
  }
}
const gradle = join(android, "app/build.gradle.kts");
const manifest = join(android, "app/src/main/AndroidManifest.xml");
const name = "happiestAppName";
const resources = join(android, "app/src/main/res");

function prepareLauncherIcons() {
  const generated = mkdtempSync(join(tmpdir(), "happiest-icons-"));
  try {
    run(["icon", "src-tauri/icons/icon.png", "--output", generated]);
    for (const density of ["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"]) {
      const folder = "mipmap-" + density;
      mkdirSync(join(resources, folder), { recursive: true });
      for (const launcher of ["ic_launcher", "ic_launcher_round"]) {
        copyFileSync(join(generated, "android", folder, "ic_launcher.png"), join(resources, folder, launcher + ".png"));
      }
      rmSync(join(resources, folder, "ic_launcher_foreground.png"), { force: true });
    }
    for (const version of [26, 33]) {
      for (const launcher of ["ic_launcher", "ic_launcher_round"]) {
        rmSync(join(resources, "mipmap-anydpi-v" + version, launcher + ".xml"), { force: true });
      }
    }
    for (const file of ["happiest_launcher_background.xml", "happiest_launcher_foreground.xml", "ic_launcher_background.xml"]) {
      rmSync(join(resources, "drawable", file), { force: true });
    }
    rmSync(join(resources, "drawable-v24", "ic_launcher_foreground.xml"), { force: true });
  } finally {
    rmSync(generated, { recursive: true, force: true });
  }
}

prepareLauncherIcons();
const java = join(android, "app/src/main/java/dev/happiest/prototype");
copyFileSync("src-tauri/android/PhoneUpdatePlugin.kt", join(java, "PhoneUpdatePlugin.kt"));
copyFileSync("src-tauri/android/SshCredentialsPlugin.kt", join(java, "SshCredentialsPlugin.kt"));
copyFileSync("src-tauri/android/BackNavigationPlugin.kt", join(java, "BackNavigationPlugin.kt"));
copyFileSync("src-tauri/android/WorkspaceSyncJob.kt", join(java, "WorkspaceSyncJob.kt"));
copyFileSync("src-tauri/android/TerminalClipboardPlugin.kt", join(java, "TerminalClipboardPlugin.kt"));
copyFileSync("src-tauri/android/FileOpenPlugin.kt", join(java, "FileOpenPlugin.kt"));

let settings = readFileSync(gradle, "utf8");
// Migrate Android projects generated for 0.3.10–12 without reinitializing local Gradle settings.
if (settings.includes('id("org.jetbrains.kotlin.plugin.compose")')) {
  for (const file of ["PhoneWorkbench.kt", "PhoneControls.kt"]) rmSync(join(java, file), { force: true });
  for (const agent of ["claude", "codex", "antigravity"]) {
    rmSync(join(resources, "drawable-nodpi", "agent_" + agent + ".png"), { force: true });
  }
  const rootGradle = join(android, "build.gradle.kts");
  const rootSettings = readFileSync(rootGradle, "utf8");
  writeFileSync(rootGradle, rootSettings.replace(/^ *classpath\("org\.jetbrains\.kotlin:compose-compiler-gradle-plugin:[\d.]+"\)\r?\n/m, ""));
  const obsolete = new Set([
    'id("org.jetbrains.kotlin.plugin.compose")', "compose = true",
    'implementation("androidx.activity:activity-compose:1.10.1")',
    'implementation("androidx.compose.foundation:foundation:1.8.3")',
    'implementation("androidx.compose.material3:material3:1.3.2")',
    'implementation("androidx.compose.material:material-icons-core:1.7.8")',
  ]);
  settings = settings.split("\n").filter(line => !obsolete.has(line.trim())).join("\n");
}
// API 37 requires a separate runtime permission for private IPv4 connections.
settings = settings.replace(/targetSdk = \d+/, "targetSdk = 36");
settings = settings.replace(/^\s*jniLibs\.keepDebugSymbols\.add\([^\n]+\n/gm, "\n");
if (!settings.includes(name)) {
  settings = settings.replace(/(applicationId = "[^"]+")/, `$1
        val isHd = providers.environmentVariable("HAPPIEST_ANDROID_VARIANT").orNull == "hd"
        if (isHd) applicationIdSuffix = ".hd"
        manifestPlaceholders["${name}"] = if (isHd) "Happiest HD" else "Happiest"`);
}
writeFileSync(gradle, settings);
let xml = readFileSync(manifest, "utf8");
xml = xml.replace(/android:label="@string\/(?:app_name|main_activity_title)"/g, 'android:label="${' + name + '}"');
if (!xml.includes("android.permission.REQUEST_INSTALL_PACKAGES")) {
  xml = xml.replace('<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />');
}
if (!xml.includes("android:windowSoftInputMode")) {
  xml = xml.replace('android:launchMode="singleTask"', 'android:launchMode="singleTask"\n            android:windowSoftInputMode="adjustResize"');
}
if (!xml.includes("android:allowBackup")) {
  xml = xml.replace("<application", '<application\n        android:allowBackup="false"');
}
if (!xml.includes("android:roundIcon")) {
  xml = xml.replace('android:icon="@mipmap/ic_launcher"', 'android:icon="@mipmap/ic_launcher"\n        android:roundIcon="@mipmap/ic_launcher_round"');
}
for (const permission of ["ACCESS_NETWORK_STATE", "RECEIVE_BOOT_COMPLETED", "POST_NOTIFICATIONS"]) {
  if (!xml.includes("android.permission." + permission)) {
    xml = xml.replace("<application", `<uses-permission android:name="android.permission.${permission}" />\n    <application`);
  }
}
if (!xml.includes('android:name=".WorkspaceSyncJob"')) {
  xml = xml.replace("</application>", `    <service android:name=".WorkspaceSyncJob"
            android:permission="android.permission.BIND_JOB_SERVICE" android:exported="true" />
    </application>`);
}
writeFileSync(manifest, xml);

const artifacts = join("dist-mobile", "Happiest-Android-arm64.apk");
const apk = join(android, "app/build/outputs/apk/universal/debug/app-universal-debug.apk");
rmSync(apk, { force: true });
run(["android", "build", "--debug", "--apk", "--target", "aarch64"]);
mkdirSync(dirname(artifacts), { recursive: true });
copyFileSync(apk, artifacts);
console.log(artifacts);
pruneBuildCache();
