// Web preview design mode: rect conversion for the WKWebView snapshot, the sidebar-shaped target list (app and Dia copies),
// the saved list per preview tab and the batch handed to the same delivery path as Dia.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { build } from "esbuild";

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 };
globalThis.navigator ??= { language: "en" };
globalThis.document ??= { documentElement: {} };
const load = async (entry) => {
  const { outputFiles } = await build({ entryPoints: [entry], bundle: true, write: false, format: "esm", loader: { ".css": "empty" },
    jsx: "automatic", logLevel: "silent" });
  return import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));
};
const script = async (path) => {
  const context = vm.createContext({});
  vm.runInContext(await readFile(new URL("../" + path, import.meta.url), "utf8"), context);
  return context;
};
test("Dia local HTML design requires file access and leaves agent operations web-only", async () => {
  let allowed = false;
  const calls = [];
  const listener = { addListener() {} };
  const chrome = {
    extension: { async isAllowedFileSchemeAccess() { return allowed; } },
    runtime: { getManifest: () => ({}), onInstalled: listener, onStartup: listener, onMessage: listener,
      connectNative: () => ({ onMessage: listener, onDisconnect: listener, postMessage() {} }) },
    alarms: { onAlarm: listener, create() {} }, windows: { onRemoved: listener },
    tabs: { onRemoved: listener, onUpdated: listener, get: async url => ({ id: 1, url }) },
    scripting: { executeScript: async args => calls.push(args) },
  };
  const background = await readFile("extensions/dia-browser/background.js", "utf8");
  const context = vm.createContext({ chrome, URL });
  vm.runInContext(background.replace(/^import .*;/, ""), context);
  const file = "file:///Users/me/Demo%20site.html";
  assert.equal((await context.toggleDesign(file)).error, "allow-file-access");
  allowed = true;
  for (const url of ["file://server/a.htm", "file:///app.json", "chrome://settings", "data:text/html,x"]) {
    assert.equal((await context.toggleDesign(url)).ok, false);
  }
  assert.equal((await context.toggleDesign(file)).ok, true);
  assert.equal((await context.toggleDesign("https://example.org")).ok, true);
  assert.equal(calls.length, 2);
  assert.throws(() => context.webUrl(file), /Only http/);
});

const capture = (await script("extensions/dia-browser/design-capture.js")).happiestDesignCapture;
const diaTargets = (await script("extensions/dia-browser/design-targets.js")).happiestDesignTargets;
const targets = await load("src/design-targets.ts");
const preview = await load("src/preview-design.tsx");
const design = await load("src/dia-design.ts");
const plain = (value) => JSON.parse(JSON.stringify(value));

test("element rects become clipped view rects in points, following pinch zoom", () => {
  const viewport = { width: 800, height: 600, scale: 1, offsetLeft: 0, offsetTop: 0 };
  const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  assert.deepEqual(plain(capture.viewRect(rect(10.4, 20.6, 100.2, 50), viewport)), { x: 10, y: 20, width: 101, height: 51 });
  // Scrolled half out of view at the top: only the visible part is captured.
  assert.deepEqual(plain(capture.viewRect(rect(0, -40, 200, 100), viewport)), { x: 0, y: 0, width: 200, height: 60 });
  assert.equal(capture.viewRect(rect(0, 700, 200, 100), viewport), null, "below the viewport");
  assert.equal(capture.viewRect(rect(900, 10, 50, 50), viewport), null, "right of the viewport");
  // Pinch zoom 2× panned to (100, 50): the visual viewport shows 400×300 CSS px at twice the size.
  const zoomed = { width: 400, height: 300, scale: 2, offsetLeft: 100, offsetTop: 50 };
  assert.deepEqual(plain(capture.viewRect(rect(150, 100, 20, 10), zoomed)), { x: 100, y: 100, width: 40, height: 20 });
  assert.deepEqual(plain(capture.viewRect(rect(450, 300, 100, 100), zoomed)), { x: 700, y: 500, width: 100, height: 100 });
  assert.equal(capture.fullyVisible(rect(10, 10, 100, 100), viewport), true);
  assert.equal(capture.fullyVisible(rect(10, 550, 100, 100), viewport), false, "elements that overflow are scrolled into view first");
  assert.equal(capture.fullyVisible(rect(120, 60, 10, 10), zoomed), true);
  assert.equal(capture.fullyVisible(rect(90, 60, 10, 10), zoomed), false);
});

const listed = [
  { key: "a", title: "Frontend", detail: "Mac", space: "Work", group: "Pinned", focused: true },
  { key: "b", title: "Planner", detail: "GPU", space: "Work", group: "Paper", tie: "Planner · Reviewer" },
  { key: "c", title: "Reviewer", detail: "GPU", space: "Work", group: "Paper", tie: "Planner · Reviewer" },
  { key: "d", title: "Docs", detail: "Mac", space: "Personal", group: "" },
];

test("targets are grouped by space then group and searched like the sidebar, the same in the app and in Dia", () => {
  for (const query of ["", "work", "paper reviewer", "gpu", "personal docs", "nothing"]) {
    assert.deepEqual(plain(diaTargets.sections(listed, query)), plain(targets.designTargetSections(listed, query)), query);
  }
  const all = targets.designTargetSections(listed);
  assert.deepEqual(all.map(({ space, groups }) => [space, groups.map(({ group, items }) => [group, items.map(({ key }) => key)])]),
    [["Work", [["Pinned", ["a"]], ["Paper", ["b", "c"]]]], ["Personal", [["", ["d"]]]]]);
  assert.deepEqual(targets.designTargetSections(listed, "paper reviewer").flatMap(({ groups }) => groups.flatMap(({ items }) => items.map(({ key }) => key))), ["c"],
    "the tie label (other members' roles) does not match");
  assert.deepEqual(targets.designTargetSections(listed, "MAC").flatMap(({ groups }) => groups.flatMap(({ items }) => items.map(({ key }) => key))), ["a", "d"]);
});

test("the sidebar flattens into targets: Tied members by role, exited sessions left out, each session once", () => {
  const session = (key, title, role, exited = false) => ({ key, title, role, exited });
  const groups = {
    w: [{ title: "Pinned", blocks: [{ sessions: [session("s1", "fix login")] }] },
      { title: "Paper", blocks: [{ tied: {}, sessions: [session("s2", "claude 3", "Planner"), session("s3", "codex 1", "Reviewer"), session("s4", "old", "Writer", true)] }] },
      { title: "tag-b", blocks: [{ sessions: [session("s1", "fix login")] }] }],
    p: [{ title: "", blocks: [{ sessions: [session("s5", "notes")] }] }],
  };
  const result = targets.sidebarDesignTargets([{ id: "w", name: "Work" }, { id: "p", name: "Personal" }], (id) => groups[id],
    (item, tied) => item.exited ? null : { key: item.key, title: tied ? item.role : item.title, detail: "Mac" });
  assert.deepEqual(result.map(({ key, title, space, group, tie }) => [key, title, space, group, tie ?? null]), [
    ["s1", "fix login", "Work", "Pinned", null],
    ["s2", "Planner", "Work", "Paper", "Planner · Reviewer"],
    ["s3", "Reviewer", "Work", "Paper", "Planner · Reviewer"],
    ["s5", "notes", "Personal", "", null],
  ]);
  assert.equal(preview.defaultTarget([{ key: "x", title: "X" }, { key: "y", title: "Y", focused: true }], ""), "y", "defaults to the session being viewed");
  assert.equal(preview.defaultTarget([{ key: "x", title: "X" }, { key: "y", title: "Y", focused: true }], "x"), "x", "keeps the user's choice");
  assert.equal(preview.defaultTarget([{ key: "y", title: "Y" }], "gone"), "y");
});

function memoryStorage(limit = Infinity) {
  const data = new Map();
  return { data, get length() { return data.size; }, key: (index) => [...data.keys()][index] ?? null, getItem: (key) => data.get(key) ?? null,
    removeItem: (key) => data.delete(key),
    setItem(key, value) { if (value.length > limit) throw new Error("QuotaExceededError"); data.set(key, value); } };
}
const item = (note, shot = "data:image/png;base64,AAAA") => ({ uid: "u-" + note, selector: "#" + note, html: "<b></b>", tag: "b", note, styles: { color: "red" },
  rect: { x: 1, y: 2, width: 3, height: 4 }, shot });

test("the unsent list is saved per preview tab, keeps requests when screenshots do not fit, and old tabs are pruned", () => {
  const storage = memoryStorage();
  assert.equal(preview.saveDesign(storage, "tab-1", [item("one"), item("two")], 1000), true);
  const restored = preview.readSavedDesign(storage, "tab-1", 2000);
  assert.deepEqual(restored.map(({ note, shot, selector }) => [note, shot, selector]), [["one", "data:image/png;base64,AAAA", "#one"], ["two", "data:image/png;base64,AAAA", "#two"]]);
  assert.ok(restored.every(({ uid }) => typeof uid === "string" && uid.length > 8));
  preview.saveDesign(storage, "tab-1", [], 3000);
  assert.equal(storage.data.size, 0, "an empty list removes the entry");

  const small = memoryStorage(400);
  assert.equal(preview.saveDesign(small, "tab-2", [item("kept", "data:image/png;base64," + "A".repeat(600))], 1000), false, "partial drafts cannot move to another window");
  assert.deepEqual(preview.readSavedDesign(small, "tab-2", 1000).map(({ note, shot }) => [note, shot]), [["kept", null]]);

  const old = memoryStorage();
  old.setItem("happiest.previewDesign.closed", JSON.stringify({ at: 0, items: [item("x")] }));
  old.setItem("happiest.previewDesign.broken", "{");
  old.setItem("happiest.previewDesign.open", JSON.stringify({ at: 0, items: [item("y"), { selector: 1 }, { selector: "#z", html: "", shot: "javascript:x" }] }));
  old.setItem("other", "kept");
  const reopened = preview.readSavedDesign(old, "open", 30 * 24 * 3600_000);
  assert.deepEqual(reopened.map(({ note, shot }) => [note, shot]), [["y", "data:image/png;base64,AAAA"], ["", null]], "malformed rows and non-PNG shots are dropped");
  assert.deepEqual([...old.data.keys()].sort(), ["happiest.previewDesign.open", "other"]);
});

test("a preview batch is delivered like a Dia batch and says where it came from", () => {
  const batch = preview.previewDesignBatch("k", { url: "http://localhost:5173/", title: "App" }, [item("Make it bold")]);
  assert.equal("uid" in batch.items[0], false);
  const read = design.readDesignBatch({ ...batch, source: "preview" });
  assert.equal(read.source, "preview");
  const local = url => design.readDesignBatch({ ...batch, page: { url } }).page;
  assert.equal(local("file:///Users/me/%E8%AE%BE%E8%AE%A1%20demo.html?token=test#x").path, "/Users/me/设计 demo.html");
  for (const url of ["file://server/private.htm", "file:///a.pdf", "file:///%0A.html"]) assert.equal(local(url).path, undefined);
  assert.equal(design.readDesignBatch(batch).source, "dia", "Dia mailbox batches keep their wording");
  const markdown = design.designMarkdown(read, ["/home/u/.local/share/happiest/design/1/element-1.png"]);
  assert.match(markdown, /网页预览设计模式/);
  assert.doesNotMatch(markdown, /Dia/);
  assert.match(markdown, /> Make it bold/);
  assert.match(markdown, /截图: \/home\/u\/\.local\/share\/happiest\/design\/1\/element-1\.png/);
  assert.match(design.designPointer("/x/request.md", 1, "preview"), /^请按 \/x\/request\.md 中的 1 条网页设计修改要求修改代码（来自网页预览设计模式/);
  assert.match(design.designPointer("/x/request.md", 2), /来自Dia 设计模式/);
  assert.equal(design.readDesignBatch({ ...batch, page: { url: "javascript:alert(1)" } }).page.url, "", "only http(s) page addresses are kept");
});


test("a local HTML design request preserves the original file path", () => {
  const url = "happiest-html://file/?machine=local&path=%2Ftmp%2F%E4%B8%AD%E6%96%87+%23.html";
  const batch = preview.previewDesignBatch("k", { url, title: "Report" }, [item("Make it bold")]);
  assert.equal(batch.page.url, "");
  assert.equal(batch.page.path, "/tmp/中文 #.html");
  const read = design.readDesignBatch({ ...batch, source: "preview" });
  assert.match(design.designMarkdown(read, []), /\/tmp\/中文 #\.html/);
});

test("global requests, reference images and selected areas stay distinct in the agent file", () => {
  const items = [capture.extra("@global", "Match the reference"), capture.extra("@reference", "", "data:image/png;base64,YQ=="),
    { ...item("Reduce padding"), tag:"@region", selector:"@region(10,20,80,60)" }, item("Move button")];
  const batch = design.readDesignBatch({target:"k", items});
  const text = design.designMarkdown(batch, [null, "./reference-2.png", "./region-3.png", "./element-4.png"]);
  assert.match(text, /全局要求[\s\S]*Match the reference[\s\S]*参考图[\s\S]*reference-2.png/);
  assert.match(text, /框选区域 @region\(10,20,80,60\)[\s\S]*Reduce padding[\s\S]*region-3.png/);
  assert.match(text, /## 2. Move button/);
});
