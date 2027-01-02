// Package an official Linux Node distribution together with the Rust engine.
// Keep the build folder private to this run so two targets can be packaged at once.
import { chmodSync, closeSync, copyFileSync, createReadStream, mkdirSync, mkdtempSync, openSync,
  readFileSync, readSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const { values } = parseArgs({ options: {
  arch: { type: "string" }, node: { type: "string" }, engine: { type: "string" }, out: { type: "string" },
} });
const arch = values.arch;
if (!["arm64", "x64"].includes(arch) || !values.node) {
  throw Error("Usage: npm run server:package -- --arch x64|arm64 --node NODE_LINUX_DIR [--engine PATH] [--out DIR]");
}
const root = resolve(values.node);
const target = (arch === "x64" ? "x86_64" : "aarch64") + "-unknown-linux-gnu";
const engine = resolve(values.engine || join("server/engine/target",target,"release","happiest-engine"));
const node = join(root,"bin/node");
const { version } = JSON.parse(readFileSync("package.json","utf8"));
if (!/^\d+\.\d+\.\d+$/.test(version) || !readFileSync("server/engine/Cargo.toml","utf8").includes('version = "' + version + '"')) {
  throw Error("Check the server and workbench versions before packaging.");
}
function verifyBinary(path) {
  const fd = openSync(path,"r");
  try {
    const header = Buffer.alloc(20);
    if (readSync(fd,header) !== 20 || header.toString("hex",0,6) !== "7f454c460201" ||
        header.readUInt16LE(18) !== (arch === "x64" ? 62 : 183)) {
      throw Error("Expected Linux " + arch + " executable: " + path);
    }
  } finally { closeSync(fd); }
}
verifyBinary(engine);
verifyBinary(node);
const output = resolve(values.out ?? join("dist-mobile","releases",version));
mkdirSync(output,{recursive:true});
const scratch = mkdtempSync(join(output,".server-build-"));
const name = "Happiest-Server-linux-" + arch;
const dir = join(scratch,name);
try {
  execFileSync(process.execPath,["scripts/build-server.mjs"],{stdio:"inherit",
    env:{...process.env,HAPPIEST_ENGINE:engine,HAPPIEST_SERVER_OUTPUT:dir}});
  copyFileSync(node,join(dir,"node"));
  copyFileSync(join(root,"LICENSE"),join(dir,"NODE-LICENSE.txt"));
  copyFileSync("docs/remote-workspace.md",join(dir,"QUICKSTART.md"));
  writeFileSync(join(dir,"VERSION"),version + "\n");
  for (const file of ["node","happiest-server","happiest-engine"]) chmodSync(join(dir,file),0o755);
  const archive = name + ".tar.gz";
  execFileSync("tar",["-czf",archive,name],{cwd:scratch,env:{...process.env,COPYFILE_DISABLE:"1"}});
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(join(scratch,archive))) hash.update(chunk);
  const line = hash.digest("hex") + "  " + archive + "\n";
  writeFileSync(join(scratch,archive + ".sha256"),line);
  for (const file of [archive,archive + ".sha256"]) renameSync(join(scratch,file),join(output,file));
  process.stdout.write(line);
} finally { rmSync(scratch,{recursive:true,force:true}); }
