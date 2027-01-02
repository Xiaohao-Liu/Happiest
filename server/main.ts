import { homedir, hostname } from "node:os";
import { join, resolve } from "node:path";
import { isIP } from "node:net";
import { toString as renderCode } from "qrcode";
import { parseArgs } from "node:util";
import { check, Devices, identity, lock, privateDir, type Role } from "./storage";
import { activeWorkspace } from "./migration";
import { Service } from "./wire";

const usage = [
  "Happiest Server · Linux / WSL2",
  "  happiest-server serve [--listen 127.0.0.1] [--port 46987] [--name NAME]",
  "  happiest-server pair --address HOST:PORT [--role owner|control|view] [--qr]",
  "  happiest-server devices",
  "  happiest-server revoke DEVICE_ID",
  "Use --data PATH on every command to select a different workspace.",
  "Pairing codes are secret, single use and valid for ten minutes.",
].join("\n");

async function run() {
  process.umask(0o077);
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    data: { type: "string" }, name: { type: "string" }, listen: { type: "string" },
    qr: { type: "boolean" }, port: { type: "string" }, address: { type: "string" }, role: { type: "string" }, help: { type: "boolean", short: "h" },
  } });
  const [action, id] = positionals;
  if (!action || values.help) { console.log(usage); return; }
  const binary = join(__dirname, "happiest-engine");
  const dir = privateDir(resolve(values.data || process.env.HAPPIEST_HOME || join(homedir(), ".local/share/happiest-server")));
  const devices = new Devices(dir);
  if (action === "devices") { console.log(JSON.stringify(devices.list(), null, 2)); return; }
  if (action === "revoke") { devices.revoke(id); console.log("设备授权已撤销。"); return; }
  const host = identity(dir, binary, values.name || hostname());
  if (action === "pair") {
    check(values.address, "请提供客户端可以访问的地址，例如 --address my-pc:46987。");
    const role = (values.role ?? "owner") as Role;
    const code = devices.offer(host, values.address, role);
    console.log(code);
    if (values.qr) {
      const qr = await renderCode(code, { type:"terminal", small:true, errorCorrectionLevel:"L" });
      const lines = qr.trimEnd().split("\n");
      const width = Array.from(lines[0].replace(/\x1b\[[0-9;]+m/g,"")).length;
      if (process.stderr.isTTY && (process.stderr.columns <= width || process.stderr.rows < lines.length + 3)) {
        console.error(`请将终端放大到至少 ${width + 2} 列、${lines.length + 3} 行再扫码，或直接复制第一行配对码。`);
      }
      console.error(qr);
    }
    console.error(host.name + " · " + role + " · SHA-256 " + host.fingerprint.match(/.{1,4}/g)!.slice(0, 4).join(" ") + " · 10 min");
    return;
  }
  check(action === "serve", usage);
  const address = values.listen || "127.0.0.1";
  const port = Number(values.port || 46987);
  check(isIP(address) && Number.isInteger(port) && port > 0 && port <= 65535, "请提供有效的监听 IP 和端口。");
  lock(dir);
  const service = new Service(dir, binary, host, activeWorkspace(dir), () => {
    console.error("工作区执行程序意外退出，服务已停止。");
    process.exit(1);
  });
  try { await service.start(address, port); }
  catch (error) { service.stop(); throw error; }
  console.log("Happiest Server · " + host.name + " · " + address + ":" + port + " · " + host.fingerprint.slice(0, 16));
  for (const signal of ["SIGTERM","SIGINT"] as const) process.once(signal, () => {
    service.stop(); setTimeout(() => process.exit(0), 300).unref();
  });
}
void run().catch(error => { console.error(error?.message ?? "无法启动 Happiest Server。"); process.exit(1); });
