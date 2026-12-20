import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const { Terminal } = createRequire(import.meta.url)("@xterm/xterm");
const vt = process.env.GHOSTTY_VT_MACOS;
if (!vt) throw Error("Set GHOSTTY_VT_MACOS to the macOS directory of the ghostty-vt XCFramework.");
const dir = mkdtempSync(join(tmpdir(), "happiest-render-"));
function run(cmd, args, input) {
  const r = spawnSync(cmd,args,{input,encoding:"utf8"});
  if (r.status !== 0) throw Error(r.stderr || String(r.error || r.status));
  return r.stdout.trim();
}
try {
  const exe = join(dir,"render");
  run("xcrun",["clang","-O2","-fobjc-arc","-I",join(vt,"Headers"),fileURLToPath(new URL("render.m",import.meta.url)),
    join(vt,"libghostty-vt.a"),...["CoreText","Foundation","CoreGraphics","CoreImage","Metal"].flatMap(name=>["-framework",name]),"-o",exe]);
  const input = Buffer.from(Array.from({length:10000},(_,n)=>"\x1b[32m会话\x1b[0m  Session  /workspace  running task  READY "+n+"\r\n").join(""));
  for(let round=0;round<3;round++) {
    const term = new Terminal({cols:120,rows:40,scrollback:2000});
    const start = performance.now();
    await new Promise(resolve=>term.write(input,resolve));
    const elapsed = performance.now()-start;
    const buffer = term.buffer.active;
    assert.match(buffer.getLine(buffer.baseY+38).translateToString(true),/会话.*READY 9999/);
    console.log("xterm.js write to callback (no DOM)", elapsed.toFixed(2),"ms");
    term.dispose();
    console.log(run(exe,[],input));
  }
} finally { rmSync(dir,{recursive:true,force:true}); }
