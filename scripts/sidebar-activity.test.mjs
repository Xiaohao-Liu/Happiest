import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

globalThis.document = { documentElement: {} };
globalThis.localStorage = { getItem: () => null };

const { outputFiles } = await build({
  entryPoints: ["src/sidebar-activity.tsx"],
  platform: "node",
  bundle: true,
  packages: "external",
  format: "cjs",
  jsx: "automatic",
  write: false,
  plugins: [{ name: "foreground-state", setup(builder) {
    builder.onResolve({ filter: /^\.\/activity-state$/ }, () => ({ path: "activity-state", namespace: "test" }));
    builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: 'export const useActivity = () => "foreground"; export const getActivity = useActivity; export const subscribeActivity = () => () => {};' }));
  } }],
});
const bundled = { exports: {} };
new Function("module", "exports", "require", outputFiles[0].text)(
  bundled, bundled.exports, createRequire(import.meta.url),
);

function activity(finished, active = [], defaultExpanded = true) {
  return renderToStaticMarkup(createElement(bundled.exports.SidebarActivity, {
    active, finished, defaultExpanded, onSelect() {}, markRead() {},
  }));
}

function notice(key, { read, kind = "completed" } = {}) {
  return { key, title: key, context: "Machine", status: key + " finished", available: true,
    notice: { key, kind, read, at: 1 } };
}

test("activity shows only unread completion rows and counts a waiting session once", () => {
  const markup = activity(
    [notice("read-session", { read: true }), notice("unread-session"),
      notice("waiting-session", { kind: "waiting" })],
    [{ key: "waiting-session", title: "Waiting for confirmation", context: "", state: "waiting" }],
  );
  assert.doesNotMatch(markup, /\bread-session finished|waiting-session finished/);
  assert.match(markup, /unread-session finished/);
  assert.match(markup, /1 条未读/);
  assert.equal(markup.match(/class="running-session-row"/g)?.length, 2);
});

test("all read completions leave no activity section", () => {
  const finished = [notice("first", { read: true }), notice("second", { read: true })];
  assert.equal(activity(finished), "");
  assert.equal(activity(finished, [], false), "");
});

test("background activity stays visible after reading all completions", () => {
  const markup = activity([notice("read-session", { read: true })], [
    { key: "background", title: "Background job", context: "", state: "background" },
  ], false);
  assert.match(markup, /后台任务运行中/);
  assert.doesNotMatch(markup, /read-session finished/);
});
