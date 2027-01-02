import { build } from "esbuild";
import { copyFileSync, mkdirSync, writeFileSync, chmodSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const target = process.env.HAPPIEST_ENGINE;
const output = process.env.HAPPIEST_SERVER_OUTPUT || "server/dist";
mkdirSync(output, { recursive: true });
if (!target) execFileSync("cargo", ["build", "--locked", "--release", "--manifest-path", "server/engine/Cargo.toml"], { stdio: "inherit" });
copyFileSync(target || "server/engine/target/release/happiest-engine", output + "/happiest-engine");
chmodSync(output + "/happiest-engine", 0o755);
await build({
  entryPoints: ["server/main.ts"], outfile: output + "/server.cjs", platform: "node", format: "cjs", bundle: true,
  target: "node22", legalComments: "external", define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{
    name: "host-platform",
    setup(build) {
      build.onResolve({ filter: /^\.\/(native|ui-language|workspace-storage)$/ }, args =>
        args.importer.includes("/src/") ? { path: resolve("server/context.ts") } : undefined);
    },
  }],
});
writeFileSync(output + "/happiest-server", [
  "#!/bin/sh", "set -eu", 'dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"',
  'if [ -x "$dir/node" ]; then exec "$dir/node" "$dir/server.cjs" "$@"; fi',
  'exec node "$dir/server.cjs" "$@"', "",
].join("\n"), { mode: 0o755 });
