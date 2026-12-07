"use strict";
const {
  copy,
  safeKey,
  mergeElements,
  PdfState,
  registerWins,
  validRegister,
} = require("./merge.js");
const empty = (p) =>
  !Object.keys(p.records || {}).length && !Object.keys(p.meta || {}).length;
const signature = (e) =>
  JSON.stringify([e.version, e.versionNonce, e.isDeleted, e.index]);
const colorFor = (id) =>
  ["#a78bfa", "#38bdf8", "#fb7185", "#34d399", "#fbbf24", "#f472b6"][
    Array.from(id).reduce((s, c) => s + c.charCodeAt(0), 0) % 6
  ];
function watchClosing(adapter) {
  for (const key of ["onUnloadFile", "onClose"]) {
    const original = adapter.view[key];
    if (typeof original !== "function") continue;
    const wrapped = async (...args) => {
      if (!adapter.closed) {
        if (adapter.kind === "pdf") adapter.view.finishGesture();
        await adapter.onGone?.();
      }
      return original.apply(adapter.view, args);
    };
    adapter.view[key] = wrapped;
    adapter.restore.push(() => {
      if (adapter.view[key] === wrapped) adapter.view[key] = original;
    });
  }
}

class BoardAdapter {
  constructor(view, actor, remote = false) {
    this.win = view.contentEl.ownerDocument.defaultView;
    this.view = view;
    this.actor = actor;
    this.kind = "board";
    this.file = view.file;
    this.api = view.excalidrawAPI;
    this.applying = false;
    this.closed = false;
    if (!this.api?.getSceneElements || !this.api?.updateScene)
      throw new Error("Open the drawing in Excalidraw first.");
    this.elements = copy(this.readElements());
    this.files = copy(this.readFiles());
    this.seen = new Map();
    this.sentFiles = new Set();
    this.background = {
      clock: remote ? -1 : 0,
      actor,
      value: this.api.getAppState().viewBackgroundColor || "#ffffff",
    };
    this.clock = 0;
    this.baseline();
    this.restore = [];
    this.gesturePointers = new Set();
    const down = (event) => {
      if (event.button === 0 && event.target?.tagName === "CANVAS") {
        this.win.clearTimeout(this.gestureTimer);
        this.gesturePointers.add(event.pointerId);
      }
    };
    const finish = (event) => {
      if (event && !this.gesturePointers.delete(event.pointerId)) return;
      if (!event) this.gesturePointers.clear();
      if (this.gesturePointers.size) return;
      // The editor commits its active element in its pointer-up handler. Wait
      // until that handler completes before applying any full-scene updates.
      this.win.clearTimeout(this.gestureTimer);
      this.gestureTimer = this.win.setTimeout(() => this.finishGesture(), 0);
    };
    const blur = () => finish();
    view.contentEl.addEventListener("pointerdown", down, true);
    this.win.addEventListener("pointerup", finish, true);
    this.win.addEventListener("pointercancel", finish, true);
    this.win.addEventListener("blur", blur);
    this.restore.push(() => {
      view.contentEl.removeEventListener("pointerdown", down, true);
      this.win.removeEventListener("pointerup", finish, true);
      this.win.removeEventListener("pointercancel", finish, true);
      this.win.removeEventListener("blur", blur);
    });
    const original = view.onChange;
    const wrapped = (...args) => {
      const result = original?.apply(view, args);
      if (!this.applying && !this.closed) {
        this.win.clearTimeout(this.timer);
        this.timer = this.win.setTimeout(() => this.capture(), 85);
      }
      return result;
    };
    view.onChange = wrapped;
    this.restore.push(() => {
      if (view.onChange === wrapped) view.onChange = original;
    });
    const pointer = view.onPointerUpdate;
    const wrappedPointer = (payload) => {
      const result = pointer?.call(view, payload);
      this.onPointer?.({
        pointer: payload.pointer,
        button: payload.button,
        selectedElementIds: this.api.getAppState().selectedElementIds,
      });
      return result;
    };
    view.onPointerUpdate = wrappedPointer;
    this.restore.push(() => {
      if (view.onPointerUpdate === wrappedPointer)
        view.onPointerUpdate = pointer;
    });
    // Also accommodates editor versions which do not call the view callback for all changes.
    this.interval = this.win.setInterval(() => {
      if (!this.closed && !this.applying) this.capture();
    }, 250);
    watchClosing(this);
  }
  readElements() {
    return (
      this.api.getSceneElementsIncludingDeleted?.() ||
      this.api.getSceneElements()
    );
  }
  readFiles() {
    return (
      this.api.getFiles?.() || this.view.excalidrawData?.scene?.files || {}
    );
  }
  baseline() {
    this.seen = new Map(this.elements.map((e) => [e.id, signature(e)]));
    for (const id of Object.keys(this.files)) this.sentFiles.add(id);
  }
  capture() {
    if (
      this.closed ||
      !this.view.file ||
      this.view.file.path !== this.file.path ||
      !this.view.excalidrawAPI
    ) {
      this.onGone?.();
      return;
    }
    try {
      const current = this.readElements(),
        files = this.readFiles();
      const changed = current.filter(
        (e) => this.seen.get(e.id) !== signature(e),
      );
      const newFiles = copy(
        Object.fromEntries(
          Object.entries(files).filter(([id]) => !this.sentFiles.has(id)),
        ),
      );
      const background = this.api.getAppState().viewBackgroundColor;
      const bgChange = background && this.background.value !== background;
      if (!changed.length && !Object.keys(newFiles).length && !bgChange) return;
      if (bgChange)
        this.background = {
          clock: ++this.clock,
          actor: this.actor,
          value: background,
        };
      this.elements = mergeElements(this.elements, current);
      Object.assign(this.files, newFiles);
      this.baseline();
      this.onPatch?.({
        elements: copy(changed),
        files: newFiles,
        ...(bgChange ? { background: this.background } : {}),
      });
    } catch (error) {
      this.onError?.(error);
    }
  }
  snapshot() {
    this.capture();
    return {
      elements: copy(this.elements),
      files: copy(this.files),
      background: copy(this.background),
    };
  }
  apply(patch) {
    if (this.closed) return;
    if (this.gesturePointers.size) {
      // An echo of our own streamed ink, or a friend's edit, must not replace
      // Excalidraw's active mutable element in the middle of a pen/drag gesture.
      const pending = (this.deferredPatch ||= { elements: [], files: {} });
      pending.elements = mergeElements(pending.elements, patch.elements || []);
      Object.assign(pending.files, copy(patch.files || {}));
      if (
        validRegister(patch.background) &&
        registerWins(patch.background, pending.background)
      )
        pending.background = copy(patch.background);
      return;
    }
    this.applying = true;
    try {
      // Preserve local changes which have not reached the next 85 ms tick yet.
      this.captureLocalBeforeRemote();
      this.elements = mergeElements(
        this.elements,
        Array.isArray(patch.elements) ? patch.elements : [],
      );
      const incoming = [];
      for (const [id, file] of Object.entries(patch.files || {})) {
        if (
          !safeKey(id) ||
          !file ||
          typeof file.dataURL !== "string" ||
          !/^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,/.test(
            file.dataURL,
          ) ||
          file.dataURL.length > 30 * 1024 * 1024
        )
          continue;
        if (!this.files[id]) {
          this.files[id] = copy({ ...file, id });
          incoming.push(this.files[id]);
        }
      }
      if (
        validRegister(patch.background) &&
        typeof patch.background.value === "string" &&
        /^#[\da-f]{3,8}$/i.test(patch.background.value)
      ) {
        this.clock = Math.max(this.clock, patch.background.clock);
        if (registerWins(patch.background, this.background))
          this.background = copy(patch.background);
      }
      if (incoming.length) this.api.addFiles(incoming);
      this.baseline();
      const scene = {
        elements: copy(this.elements),
        appState: { viewBackgroundColor: this.background.value },
        captureUpdate: "NEVER",
      };
      if (this.view.updateScene) this.view.updateScene(scene);
      else this.api.updateScene(scene);
      this.view.setDirty?.();
      this.scheduleSave();
    } finally {
      this.applying = false;
    }
  }
  captureLocalBeforeRemote() {
    const previous = this.applying;
    this.applying = false;
    this.capture();
    this.applying = previous;
  }
  finishGesture() {
    if (this.closed || this.gesturePointers.size) return;
    // Capture the complete local stroke before reconciling stale echoes.
    this.capture();
    const pending = this.deferredPatch;
    this.deferredPatch = null;
    if (pending) this.apply(pending);
  }
  canonical(patch) {
    const ids = new Set((patch.elements || []).map((e) => e.id));
    return {
      elements: copy(this.elements.filter((e) => ids.has(e.id))),
      files: copy(patch.files || {}),
      background: copy(this.background),
    };
  }
  presence(peers) {
    const collaborators = new Map(
      peers
        .filter((p) => p.pointer?.pointer)
        .map((p) => [
          p.id,
          {
            username: p.name,
            pointer: p.pointer.pointer,
            button: p.pointer.button || "up",
            selectedElementIds: p.pointer.selectedElementIds || {},
            color: { background: colorFor(p.id), stroke: colorFor(p.id) },
          },
        ]),
    );
    this.api.updateScene({ collaborators, captureUpdate: "NEVER" });
  }
  scheduleSave() {
    this.win.clearTimeout(this.saveTimer);
    this.saveTimer = this.win.setTimeout(
      () => this.flush().catch((e) => this.onError?.(e)),
      700,
    );
  }
  async flush() {
    this.win.clearTimeout(this.saveTimer);
    await this.view.forceSave?.(true);
  }
  close() {
    this.closed = true;
    this.win.clearTimeout(this.timer);
    this.win.clearTimeout(this.saveTimer);
    this.win.clearInterval(this.interval);
    this.win.clearTimeout(this.gestureTimer);
    this.gesturePointers.clear();
    this.deferredPatch = null;
    this.restore.reverse().forEach((fn) => fn());
    this.api.updateScene({ collaborators: new Map(), captureUpdate: "NEVER" });
  }
}

class PdfAdapter {
  constructor(view, store, actor) {
    this.win = view.contentEl.ownerDocument.defaultView;
    this.kind = "pdf";
    this.view = view;
    this.store = store;
    this.file = view.file;
    this.closed = false;
    this.state = new PdfState(store.doc, actor);
    this.applying = false;
    this.history = [];
    this.redo = [];
    this.restore = [];
    this.unsubscribe = store.subscribe(() => {
      if (this.applying || this.closed) return;
      const { patch, before } = this.state.capture(store.doc);
      if (empty(patch)) return;
      this.history.push({ before, after: this.values(patch) });
      if (this.history.length > 150) this.history.shift();
      this.redo = [];
      this.syncHistory();
      this.view.refresh?.();
      this.onPatch?.(patch);
    });
    const originalUndo = store.undo,
      originalRedo = store.redo;
    store.undo = () => this.travel(false);
    store.redo = () => this.travel(true);
    this.restore.push(() => {
      store.undo = originalUndo;
      store.redo = originalRedo;
      store.undoStack = [];
      store.redoStack = [];
    });
    // Retain a collaborator's strokes that arrived during a local ink/eraser gesture.
    const down = view.pointerDown,
      end = view.finishGesture,
      change = store.change;
    const wrappedDown = (event) => {
      const result = down.call(view, event);
      if (view.gesture)
        this.gestureBaseline = new Map(
          view.gesture.items.map((i) => [i.togetherId, copy(i)]),
        );
      return result;
    };
    const wrappedEnd = (...args) => {
      try {
        return end.apply(view, args);
      } finally {
        this.gestureBaseline = null;
      }
    };
    const wrappedChange = (page, items, area = "page") => {
      if (this.gestureBaseline) {
        const current = new Map(
          store.items(page, area).map((i) => [i.togetherId, i]),
        );
        items = items.flatMap((item) => {
          const previous = this.gestureBaseline.get(item.togetherId);
          // An unchanged local item must not revert a peer's edit or resurrect a deletion.
          if (previous && JSON.stringify(previous) === JSON.stringify(item))
            return current.has(item.togetherId)
              ? [current.get(item.togetherId)]
              : [];
          return [item];
        });
        const ids = new Set(items.map((i) => i.togetherId));
        items = [
          ...items,
          ...store
            .items(page, area)
            .filter(
              (i) =>
                !this.gestureBaseline.has(i.togetherId) &&
                !ids.has(i.togetherId),
            ),
        ];
      }
      return change.call(store, page, items, area);
    };
    view.pointerDown = wrappedDown;
    view.finishGesture = wrappedEnd;
    store.change = wrappedChange;
    this.restore.push(() => {
      if (view.pointerDown === wrappedDown) view.pointerDown = down;
      if (view.finishGesture === wrappedEnd) view.finishGesture = end;
      if (store.change === wrappedChange) store.change = change;
    });
    this.pointerHandler = (event) => {
      const surface = event.target.closest?.(".pis-surface");
      if (!surface) return;
      const rect = surface.getBoundingClientRect();
      this.onPointer?.({
        page: Number(surface.dataset.page),
        area: surface.dataset.area,
        x: (event.clientX - rect.left) / rect.width,
        y: (event.clientY - rect.top) / rect.height,
      });
    };
    view.contentEl.addEventListener("pointermove", this.pointerHandler);
    this.interval = this.win.setInterval(() => {
      if (
        view.closed ||
        !view.file ||
        view.file.path !== this.file.path ||
        view.store !== store
      )
        this.onGone?.();
    }, 1000);
    this.dirty();
    this.syncHistory();
    watchClosing(this);
  }
  syncHistory() {
    this.store.undoStack = [...this.history];
    this.store.redoStack = [...this.redo];
  }
  values(patch) {
    return {
      records: Object.fromEntries(
        Object.entries(patch.records).map(([k, r]) => [k, copy(r.value)]),
      ),
      meta: Object.fromEntries(
        Object.entries(patch.meta).map(([k, r]) => [k, copy(r.value)]),
      ),
    };
  }
  travel(redo) {
    if (this.store.error) return;
    const item = (redo ? this.redo : this.history).pop();
    if (!item) return;
    (redo ? this.history : this.redo).push(item);
    const patch = this.state.restore(redo ? item.after : item.before);
    this.project();
    this.onPatch?.(patch);
  }
  dirty() {
    this.store.revision++;
    this.win.clearTimeout(this.store.timer);
    this.store.timer = this.win.setTimeout(
      () => this.store.save().catch((e) => this.onError?.(e)),
      350,
    );
  }
  project() {
    this.applying = true;
    try {
      this.state.project(this.store.doc);
      this.syncHistory();
      this.dirty();
      this.store.emit();
    } finally {
      this.applying = false;
    }
  }
  snapshot() {
    return this.state.snapshot();
  }
  apply(patch) {
    this.state.apply(patch);
    this.project();
  }
  canonical(patch) {
    const all = this.state.snapshot();
    return {
      records: Object.fromEntries(
        Object.keys(patch.records || {})
          .filter((k) => all.records[k])
          .map((k) => [k, all.records[k]]),
      ),
      meta: Object.fromEntries(
        Object.keys(patch.meta || {})
          .filter((k) => all.meta[k])
          .map((k) => [k, all.meta[k]]),
      ),
    };
  }
  presence(peers) {
    this.view.contentEl
      .querySelectorAll(".pit-cursor")
      .forEach((el) => el.remove());
    for (const peer of peers) {
      const p = peer.pointer;
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      const surface = [
        ...this.view.contentEl.querySelectorAll(".pis-surface"),
      ].find(
        (s) => Number(s.dataset.page) === p.page && s.dataset.area === p.area,
      );
      if (!surface) continue;
      const cursor = surface.ownerDocument.createElement("div");
      cursor.className = "pit-cursor";
      cursor.textContent = "↖ " + peer.name;
      cursor.style.left = `${Math.max(0, Math.min(1, p.x)) * 100}%`;
      cursor.style.top = `${Math.max(0, Math.min(1, p.y)) * 100}%`;
      cursor.style.setProperty("--pit-peer", colorFor(peer.id));
      surface.appendChild(cursor);
    }
  }
  async flush() {
    await this.store.save();
  }
  close() {
    this.closed = true;
    this.unsubscribe();
    this.win.clearInterval(this.interval);
    this.restore.reverse().forEach((fn) => fn());
    this.view.contentEl.removeEventListener("pointermove", this.pointerHandler);
    this.view.contentEl
      .querySelectorAll(".pit-cursor")
      .forEach((el) => el.remove());
  }
}
module.exports = { BoardAdapter, PdfAdapter, colorFor };
