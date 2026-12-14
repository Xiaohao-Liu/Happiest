import assert from "node:assert/strict";
import { build } from "esbuild";
import { pathToFileURL } from "node:url";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const temp = mkdtempSync(join(tmpdir(), "happiest-sync-test-"));
try {
  const outSync = join(temp, "shared-sync.mjs");
  const outSpaces = join(temp, "spaces.mjs");
  await build({
    entryPoints: ["src/shared-sync.ts"],
    outfile: outSync,
    bundle: true,
    format: "esm",
    platform: "node",
  });
  await build({
    entryPoints: ["src/spaces.ts"],
    outfile: outSpaces,
    bundle: true,
    format: "esm",
    platform: "node",
  });

  // Provide minimal browser stubs for module load
  const globalStore = new Map();
  globalThis.document = { documentElement: { lang: "" } };
  globalThis.localStorage = {
    getItem: (k) => (globalStore.has(k) ? globalStore.get(k) : null),
    setItem: (k, v) => { globalStore.set(k, String(v)); },
    removeItem: (k) => { globalStore.delete(k); },
  };

  const sync = await import(pathToFileURL(outSync).href);
  const spacesMod = await import(pathToFileURL(outSpaces).href);

  function makeStorage() {
    const map = new Map();
    let writes = 0;
    return {
      map,
      get writes() { return writes; },
      getItem(k) { return map.has(k) ? map.get(k) : null; },
      setItem(k, v) { writes += 1; map.set(k, String(v)); },
    };
  }

  // 1. Two-window sync: A writes -> B receives -> B runs effect -> MUST NOT write back or re-broadcast
  {
    const storage = makeStorage();
    const broadcastsA = [];
    const broadcastsB = [];
    const guardA = sync.createSharedSyncGuard(storage, (k) => broadcastsA.push(k));
    const guardB = sync.createSharedSyncGuard(storage, (k) => broadcastsB.push(k));

    let stateA = { items: [{ id: "default", name: "Main" }], active: "default", updatedAt: 1 };
    let stateB = { items: [{ id: "default", name: "Main" }], active: "work", updatedAt: 0 };

    // A makes a local change
    const wroteA = guardA.writeLocal("happiest.spaces", sync.serializeSharedSpaces(stateA));
    assert.equal(wroteA, true);
    assert.deepEqual(broadcastsA, ["happiest.spaces"]);
    assert.equal(storage.writes, 1);

    // B receives remote event
    let setStateCallsB = 0;
    const appliedB = guardB.receiveRemote("happiest.spaces", sync.serializeSharedSpaces(stateB), (raw) => {
      setStateCallsB += 1;
      const parsed = JSON.parse(raw);
      stateB = { ...parsed, active: stateB.active };
    });
    assert.equal(appliedB, true);
    assert.equal(setStateCallsB, 1);

    // React effect runs on B after setState -> must NOT write or broadcast!
    const wroteB = guardB.writeLocal("happiest.spaces", sync.serializeSharedSpaces(stateB));
    assert.equal(wroteB, false);
    assert.deepEqual(broadcastsB, []);
    assert.equal(storage.writes, 1);

    // If a duplicate event arrives at B with identical content -> must NOT call setState!
    const appliedAgainB = guardB.receiveRemote("happiest.spaces", sync.serializeSharedSpaces(stateB), () => {
      setStateCallsB += 1;
    });
    assert.equal(appliedAgainB, false);
    assert.equal(setStateCallsB, 1);
  }

  // 2. Identical local write is a no-op (no storage write, no broadcast)
  {
    const storage = makeStorage();
    const broadcasts = [];
    const guard = sync.createSharedSyncGuard(storage, (k) => broadcasts.push(k));
    assert.equal(guard.writeLocal("happiest.sessionDetails", '{"a":{"name":"x"}}'), true);
    assert.equal(guard.writeLocal("happiest.sessionDetails", '{"a":{"name":"x"}}'), false);
    assert.equal(storage.writes, 1);
    assert.equal(broadcasts.length, 1);
  }

  // 3. Switching active space does NOT include active in serialized shared spaces, nor trigger broadcast
  {
    const storage = makeStorage();
    const broadcasts = [];
    const guard = sync.createSharedSyncGuard(storage, (k) => broadcasts.push(k));
    const base = { items: [{ id: "default", name: "Main" }, { id: "work", name: "Work" }], active: "default", updatedAt: 5 };
    const serialized1 = sync.serializeSharedSpaces(base);
    assert.equal(JSON.parse(serialized1).active, undefined);
    assert.equal(guard.writeLocal("happiest.spaces", serialized1), true);
    assert.equal(broadcasts.length, 1);

    // Switch active space to "work"
    const switched = { ...base, active: "work" };
    sync.writePerWindowActiveSpace("work", storage, sync.activeSpaceStorageKey("win-2"));
    assert.equal(storage.getItem("happiest.activeSpace:win-2"), "work");
    const serialized2 = sync.serializeSharedSpaces(switched);
    assert.equal(serialized2, serialized1);
    assert.equal(guard.writeLocal("happiest.spaces", serialized2), false);
    assert.equal(broadcasts.length, 1);
  }

  // 4. Legacy active migration and deleted space fallback per window
  {
    const storage = makeStorage();
    const items = [{ id: "default", name: "Main" }, { id: "work", name: "Work" }];
    // First read migrates legacy active="work"
    assert.equal(sync.readPerWindowActiveSpace(items, "work", "default", storage, "happiest.activeSpace"), "work");
    assert.equal(storage.getItem("happiest.activeSpace"), "work");

    // Second window has its own independent key
    assert.equal(sync.readPerWindowActiveSpace(items, "default", "default", storage, "happiest.activeSpace:w2"), "default");
    sync.writePerWindowActiveSpace("work", storage, "happiest.activeSpace:w2");
    assert.equal(storage.getItem("happiest.activeSpace:w2"), "work");

    // If "work" is deleted, window falls back to "default"
    const reduced = [{ id: "default", name: "Main" }];
    assert.equal(sync.readPerWindowActiveSpace(reduced, undefined, "default", storage, "happiest.activeSpace:w2"), "default");
    assert.equal(storage.getItem("happiest.activeSpace:w2"), "default");
  }

  // 5. mergeWorkspaceTies never overwrites current.active with incoming.active (Mac <-> Phone isolation)
  {
    const current = {
      items: [{ id: "default", name: "Main" }, { id: "work", name: "Work" }],
      active: "work",
      assignments: {},
      views: {},
      ties: [],
      updatedAt: 10,
    };
    const incoming = {
      items: [{ id: "default", name: "Main" }, { id: "work", name: "Work" }],
      active: "default",
      assignments: {},
      views: {},
      ties: [],
      updatedAt: 20,
    };
    const merged = spacesMod.mergeWorkspaceTies(current, incoming);
    assert.equal(merged.active, "work");

    // If incoming deletes "work", current falls back to "default"
    const incomingDeleted = { ...incoming, items: [{ id: "default", name: "Main" }], updatedAt: 30 };
    const mergedDeleted = spacesMod.mergeWorkspaceTies(current, incomingDeleted);
    assert.equal(mergedDeleted.active, "default");
  }

  // A saved LAN snapshot can share a revision with Android while only one has the bridge profile.
  {
    const members = [{ key: "a", role: "Lead" }, { key: "b", role: "Review" }];
    const group = { id: "group", members, tags: [], pinned: false };
    const phone = {
      items: [{ id: "default", name: "Main" }],
      active: "default",
      assignments: Object.fromEntries(members.map(({ key }) => [key, { space: "default", session: { id: key } }])),
      views: {}, ties: [group], tieEdits: { group: 10 }, updatedAt: 10,
    };
    const external = { name: "Research", description: "Review results", liaison: "a", targets: ["other-group"] };
    const mac = { ...phone, ties: [{ ...group, external }] };
    const restored = spacesMod.mergeWorkspaceTies(phone, mac);
    assert.deepEqual(restored.ties[0].external, external);
    assert.deepEqual(spacesMod.mergeWorkspaceTies(restored, phone).ties[0].external, external);
    assert.equal(restored.updatedAt, phone.updatedAt);
    const cleared = { name: "", description: "", liaison: "", targets: [] };
    const afterClear = spacesMod.mergeWorkspaceTies({ ...mac, ties: [{ ...group, external: cleared }] }, mac);
    assert.deepEqual(afterClear.ties[0].external, cleared);
  }

  console.log("test-multi-window-sync: ALL 6 SUITES PASSED");
} finally {
  rmSync(temp, { recursive: true, force: true });
}
