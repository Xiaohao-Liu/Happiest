import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const chrome = process.env.HAPPIEST_TEST_CHROME || "chromium";
const fixture = process.env.HAPPIEST_TEST_TODOS_SNAPSHOT;
const snapshot = fixture ? JSON.parse(await readFile(fixture, "utf8")) : {
  content: { version: 2, date: "2026-12-09", items: [
    { id: "today", time: "00:00-23:59", title: "Write the report" },
  ], plans: [{ date: "2026-12-12", summary: "Review the report" }] },
  done: [], updatedAt: 1,
};
const future = snapshot.content.plans.find(({ summary }) => summary);
const workspace = fileURLToPath(new URL("..", import.meta.url));
const root = await mkdtemp(join(tmpdir(), "happiest-todos-windows-"));
let browser;
const sockets = [];

async function wait(check, description) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (await check()) return;
    await sleep(35);
  }
  assert.fail(description);
}

async function openWindow(port, label, waitingForSessions) {
  const url = pathToFileURL(join(root, "index.html"));
  url.searchParams.set("label", label);
  url.searchParams.set("waiting", waitingForSessions ? "1" : "0");
  const target = await (await fetch(`http://localhost:${port}/json/new?${encodeURIComponent(url.href)}`, { method: "PUT" })).json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  sockets.push(socket);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let next = 0;
  const pending = new Map();
  socket.addEventListener("message", ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    pending.get(id)?.(error ? Promise.reject(Error(error.message)) : result);
    pending.delete(id);
  });
  return async (expression) => {
    const id = ++next;
    const result = await new Promise((resolve) => {
      pending.set(id, resolve);
      socket.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, returnByValue: true } }));
    });
    assert.ok(!result.exceptionDetails, result.exceptionDetails?.exception?.description);
    return result.result.value;
  };
}

async function checkTodos(read, label) {
  const titles = snapshot.content.items.map(({ title }) => title);
  await wait(() => read(`${JSON.stringify(titles)}.includes(document.querySelector('.sidebar-todos-toggle')?.title)`), `${label}: the sidebar drawer never received a plan`);
  await read("document.querySelector('.sidebar-todos-toggle').click()");
  await wait(() => read("!!document.querySelector('.sidebar-todos[data-expanded] .todos-timeline')"), `${label}: drawer did not open`);
  assert.equal(await read("document.querySelectorAll('.todos-timeline .todos-item').length"), snapshot.content.items.length, label + " today");
  await read("document.querySelectorAll('.todos-views button')[2].click()");
  const day = `[data-plan-date="${future.date}"]`;
  await wait(() => read(`!!document.querySelector(${JSON.stringify(day)})`), `${label}: future plan is missing`);
  await read(`document.querySelector(${JSON.stringify(day)}).click()`);
  await wait(() => read(`document.querySelector('.todos-day-summary')?.textContent === ${JSON.stringify(future.summary)}`), label + " future day");
  await read("document.querySelector('.sidebar-todos-toggle').click()");
}

try {
  await writeFile(join(root, "index.html"), '<!doctype html><meta charset="utf-8"><div id="root"></div><script src="app.js"></script>');
  await build({ outfile: join(root, "app.js"), bundle: true, jsx: "automatic",
    stdin: { loader: "tsx", sourcefile: "todos-fixture.tsx", resolveDir: workspace, contents: `
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { useTodos } from "./src/todos-controller";
import { SidebarTodos } from "./src/todos-drawer";
import { setUiLanguage } from "./src/ui-language";
const snapshot = ${JSON.stringify(snapshot)};
const parameters = new URLSearchParams(location.search);
const NativeDate = Date;
window.Date = class extends NativeDate {
  constructor(...args) { super(...(args.length ? args : [snapshot.content.date + "T12:00:00"])); }
};
window.isTauri = true;
const writer = { key: JSON.stringify(["local", "agy-fixture"]), id: "agy-fixture", title: "Fixture writer",
  machineId: "local", machineLabel: "Mac", paired: false, tags: [], agent: "antigravity", online: true, exited: false, ready: true };
setUiLanguage("en");
localStorage.setItem("happiest.todos.settings", JSON.stringify({enabled:true,writer:writer.key,model:"off",scheduled:false,time:"09:00"}));
let callback = 0;
const callbacks = new Map();
window.__TAURI_INTERNALS__ = {
  metadata: { currentWebview: { label: parameters.get("label") } },
  transformCallback(fn) { callbacks.set(++callback, fn); return callback; },
  unregisterCallback(id) { callbacks.delete(id); },
  async invoke(cmd, args) {
    if (cmd !== "todos_watch") return null;
    if (args.machineId !== "local") throw Error("Unexpected source");
    callbacks.get(args.events.id)({ index: 0, message: { kind: "snapshot", snapshot } });
  },
};
function App() {
  const [sessions] = useState(() => parameters.get("waiting") === "1" ? [] : [writer]);
  const todos = useTodos({sessions, ties:[], jump() {}});
  return <SidebarTodos todo={todos} />;
}
createRoot(document.getElementById("root")).render(<App />);
` },
  });
  let launchError;
  browser = spawn(chrome, ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--user-data-dir=" + root, "about:blank"], { stdio: "ignore" });
  browser.on("error", (error) => { launchError = error; });
  let port;
  await wait(async () => {
    if (launchError) throw launchError;
    const config = await readFile(join(root, "DevToolsActivePort"), "utf8").catch(() => "");
    port = config.split("\n")[0];
    return !!port;
  }, "Headless Chromium did not start");
  const main = await openWindow(port, "main", false);
  await checkTodos(main, "main alone");
  const secondary = await openWindow(port, "workbench-fixture", true);
  await checkTodos(secondary, "secondary before session discovery");
  await checkTodos(main, "main with secondary open");
  console.log("The sidebar Todos drawer, today, and future plans render in the main and secondary windows.");
} finally {
  for (const socket of sockets) socket.close();
  if (browser?.pid && browser.exitCode === null && browser.signalCode === null) {
    const exited = new Promise((resolve) => browser.once("exit", resolve));
    browser.kill();
    await exited;
  }
  await rm(root, { recursive: true, force: true });
}
