import { test } from "node:test";
import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

test("build both languages from the latest notes without publishing markup or stale versions", (t) => {
  const root = mkdtempSync(join(tmpdir(), "happiest-site-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const site = join(root, "site");
  mkdirSync(site);
  const script = join(site, "build.mjs");
  copyFileSync(new URL("./build.mjs", import.meta.url), script);
  const notes = [4, 3, 2, 1]
    .map(
      (n) =>
        "## 1.0." +
        n +
        " — 2026-10-02 (synced)\r\n\r\n- Show <code> & output. More text.\r\n- Checks.\r\n",
    )
    .join("\r\n");
  const build = (text) => {
    writeFileSync(join(root, "RELEASES.md"), text);
    return spawnSync(process.execPath, [script], { encoding: "utf8" });
  };
  const result = build(notes);
  assert.equal(result.status, 0, result.stderr);
  for (const name of ["index.html", "zh.html"]) {
    const html = readFileSync(join(site, name), "utf8");
    assert.deepEqual(html.match(/v1\.0\.\d/g), ["v1.0.4", "v1.0.3", "v1.0.2"]);
    assert.match(html, /Show &lt;code&gt; &amp; output\./);
    assert.doesNotMatch(html, /More text|Checks\./);
    assert.equal(
      html.split(
        'class="btn" href="https://github.com/Xiaohao-Liu/Happiest/releases"',
      ).length - 1,
      4,
    );
  }
  assert.notEqual(build(notes.replace("—", "/")).status, 0);
});

test("label each changelog summary with the language it is written in", (t) => {
  const root = mkdtempSync(join(tmpdir(), "happiest-site-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const site = join(root, "site");
  mkdirSync(site);
  const script = join(site, "build.mjs");
  copyFileSync(new URL("./build.mjs", import.meta.url), script);
  const build = (lines) => {
    writeFileSync(
      join(root, "RELEASES.md"),
      lines.map((line, i) => `## 2.0.${9 - i} — 2026-12-28\n\n- ${line}\n- Checks.\n`).join("\n"),
    );
    const result = spawnSync(process.execPath, [script], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return ["index.html", "zh.html"].map((name) => readFileSync(join(site, name), "utf8"));
  };
  const summaries = (html) => [...html.matchAll(/<p lang="([^"]+)">([^<]*)<\/p>/g)].map((m) => [m[1], m[2]]);

  // Chinese notes: the Chinese page needs no source note; the English page says where they come from.
  let [en, zh] = build(["会话列表原地更新。保留滚动位置。", "支持后台状态。另一句。", "通用 APK。"]);
  assert.deepEqual(summaries(zh), [["zh-CN", "会话列表原地更新。"], ["zh-CN", "支持后台状态。"], ["zh-CN", "通用 APK。"]]);
  assert.doesNotMatch(zh, /摘自英文发布记录/);
  assert.match(en, /come from the Chinese release notes/);

  // English notes keep the original behaviour.
  [en, zh] = build(["Show output. More text.", "Fix sync. Later.", "Ship APK."]);
  assert.deepEqual(summaries(en).map(([lang]) => lang), ["en", "en", "en"]);
  assert.match(zh, /以下摘要摘自英文发布记录/);
  assert.doesNotMatch(en, /Chinese release notes/);
});
