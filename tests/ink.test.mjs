import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { BoardAdapter } = createRequire(import.meta.url)("../src/adapters.js");

function surface() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
  };
}
function fixture(t) {
  const win = Object.assign(surface(), {
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  });
  const contentEl = Object.assign(surface(), {
    ownerDocument: { defaultView: win },
  });
  let elements = [];
  const updates = [];
  const view = {
    file: { path: "Drawing.excalidraw" },
    contentEl,
    setDirty() {},
    async forceSave() {},
    excalidrawAPI: {
      getSceneElementsIncludingDeleted: () => elements,
      getSceneElements: () => elements,
      getFiles: () => ({}),
      getAppState: () => ({ viewBackgroundColor: "#ffffff" }),
      updateScene: (scene) => {
        updates.push(scene);
        if (scene.elements) elements = scene.elements;
      },
    },
  };
  const adapter = new BoardAdapter(view, "writer");
  t.after(() => adapter.close());
  return {
    win,
    contentEl,
    adapter,
    updates,
    setElements: (value) => (elements = value),
    getElements: () => elements,
  };
}
const stroke = (version, count) => ({
  id: "local-ink",
  type: "freedraw",
  x: 0,
  y: 0,
  version,
  versionNonce: version,
  points: Array.from({ length: count }, (_, i) => [i, i]),
});
test("a stale ink echo and another person's edit wait until the full local gesture commits", async (t) => {
  const f = fixture(t);
  f.contentEl.dispatch("pointerdown", {
    button: 0,
    pointerId: 1,
    target: { tagName: "CANVAS" },
  });
  f.setElements([stroke(2, 30)]);
  f.adapter.capture();
  f.adapter.apply({
    elements: [
      stroke(1, 3),
      {
        id: "remote",
        type: "rectangle",
        x: 200,
        y: 100,
        version: 1,
        versionNonce: 1,
      },
    ],
    files: {},
  });
  assert.equal(
    f.updates.length,
    0,
    "The active editor scene must not be replaced mid-stroke",
  );
  f.setElements([stroke(3, 60)]);
  f.win.dispatch("pointerup", { pointerId: 1 });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(
    f.getElements().find((e) => e.id === "local-ink").points.length,
    60,
  );
  assert.ok(f.getElements().some((e) => e.id === "remote"));
});
test("disconnecting drops deferred scene updates and detaches gesture handlers", async (t) => {
  const f = fixture(t);
  f.contentEl.dispatch("pointerdown", {
    button: 0,
    pointerId: 1,
    target: { tagName: "CANVAS" },
  });
  f.adapter.apply({ elements: [stroke(1, 3)], files: {} });
  f.adapter.close();
  f.win.dispatch("pointerup", { pointerId: 1 });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(f.updates.filter((scene) => scene.elements).length, 0);
  assert.equal(f.adapter.deferredPatch, null);
});
