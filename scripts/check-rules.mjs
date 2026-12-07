import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const { mainLineLimit, cssColors } = JSON.parse(readFileSync("scripts/rule-baseline.json", "utf8"));

const errors = [];
const lines = readFileSync("src/main.tsx", "utf8").trimEnd().split(/\r?\n/).length;
if (lines > mainLineLimit) {
  errors.push(`src/main.tsx: ${lines} lines exceeds ${mainLineLimit}. Extract a focused module.`);
}

function checkStyles(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      checkStyles(path);
    } else if (entry.name.endsWith(".css")) {
      const existing = cssColors[path] ?? {};
      const counts = new Map();
      const source = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      const declarations = /(?<![\w-])[\w-]+\s*:\s*([^{};]+)/g;
      const literal = /#[\da-f]{3,8}\b|(?:rgba?|hsla?|oklch|lab|lch)\([^)]*\)/gi;
      for (const [, value] of source.matchAll(declarations)) {
        for (const [match] of value.matchAll(literal)) {
          const color = match.toLowerCase().replace(/\s+/g, "");
          counts.set(color, (counts.get(color) ?? 0) + 1);
        }
      }
      for (const [color, count] of counts) {
        if (count > (existing[color] ?? 0)) errors.push(`${path}: reuse a theme token instead of adding ${color}.`);
      }
    }
  }
}

checkStyles("src");
if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
}
