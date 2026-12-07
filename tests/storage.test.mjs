import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  { StateStore } = require("../src/storage.js");
const ROOT = ".obsidian/plugins/marginfolk/together-state";
class MemoryAdapter {
  files = new Map();
  folders = new Set();
  writes = [];
  failCommit = false;
  async exists(p) {
    return this.files.has(p) || this.folders.has(p);
  }
  async mkdir(p) {
    this.folders.add(p);
  }
  async read(p) {
    if (!this.files.has(p)) throw Error("Missing file");
    return this.files.get(p);
  }
  async write(p, text) {
    assert.ok(p.startsWith(ROOT + "/"));
    assert.equal(typeof text, "string");
    if (this.failCommit && !p.endsWith(".tmp")) {
      this.failCommit = false;
      throw Error("Simulated commit failure");
    }
    this.writes.push(p);
    this.files.set(p, text);
  }
  async remove(p) {
    this.files.delete(p);
  }
  async rename(from, to) {
    if (this.files.has(to)) throw Error("Destination file already exists!");
    this.files.set(to, await this.read(from));
    this.files.delete(from);
  }
}
function room() {
  return {
    id: crypto.randomUUID(),
    activeId: crypto.randomUUID(),
    chat: [],
    documents: [
      {
        descriptor: { id: crypto.randomUUID(), kind: "board", title: "Study" },
        localPath: "Study Together/Shared/Study.excalidraw",
        snapshot: { elements: [], files: {} },
      },
    ],
  };
}
test("vault-backed room storage preserves the existing JSON layout across fresh instances", async () => {
  const adapter = new MemoryAdapter(),
    r = room(),
    store = new StateStore(adapter, ROOT);
  await store.save(r);
  const restored = await new StateStore(adapter, ROOT).load(r.id);
  assert.deepEqual(restored, r);
  assert.ok(adapter.files.has(`${ROOT}/${r.id}/room.json`));
  assert.ok(
    adapter.files.has(`${ROOT}/${r.id}/${r.documents[0].descriptor.id}.json`),
  );
  assert.ok(adapter.writes.every((p) => p.startsWith(ROOT + "/")));
});
test("failed temporary-file commit preserves the saved room and a subsequent save recovers", async () => {
  const adapter = new MemoryAdapter(),
    r = room(),
    store = new StateStore(adapter, ROOT);
  await store.save(r);
  const before = adapter.files.get(`${ROOT}/${r.id}/room.json`);
  r.chat = [{ text: "Updated" }];
  adapter.failCommit = true;
  await assert.rejects(store.save(r), /commit failure/);
  assert.equal(adapter.files.get(`${ROOT}/${r.id}/room.json`), before);
  await store.save(r);
  assert.deepEqual((await store.load(r.id)).chat, r.chat);
});
test("a complete staged snapshot recovers an interrupted primary write", async () => {
  const adapter = new MemoryAdapter(),
    r = {
      id: crypto.randomUUID(),
      chat: [{ text: "Recovered" }],
      documents: [],
    },
    file = `${ROOT}/${r.id}/room.json`;
  adapter.files.set(file, "{truncated");
  adapter.files.set(file + ".tmp", JSON.stringify(r));
  assert.deepEqual(await new StateStore(adapter, ROOT).load(r.id), r);
  assert.equal(adapter.files.get(file), "{truncated");
});
test("corrupt room data is reported without overwriting or deleting it", async () => {
  const adapter = new MemoryAdapter(),
    id = crypto.randomUUID(),
    file = `${ROOT}/${id}/room.json`;
  adapter.files.set(file, "{broken");
  await assert.rejects(new StateStore(adapter, ROOT).load(id), /preserved/);
  assert.equal(adapter.files.get(file), "{broken");
  assert.equal(adapter.writes.length, 0);
});
test("room storage rejects absolute paths and traversal before adapter access", async () => {
  const adapter = new MemoryAdapter();
  for (const root of [
    "/outside",
    "Z:/outside",
    "../outside",
    "a/../outside",
    "",
    undefined,
  ])
    assert.throws(() => new StateStore(adapter, root), /inside this vault/);
  const store = new StateStore(adapter, ROOT);
  await assert.rejects(store.load("../outside"), /identifier/);
  assert.equal(adapter.writes.length, 0);
  assert.deepEqual(await store.load(crypto.randomUUID()), {});
});
