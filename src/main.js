"use strict";
const { PluginSettingTab, TFile, Notice, normalizePath } = require("obsidian");
const PdfInkBase = require("../reader/main.js").default;
const { Session, cleanName } = require("./session.js");
const { parseInvite, invite } = require("./transport.js");
const { BoardAdapter, PdfAdapter } = require("./adapters.js");
const { StateStore } = require("./storage.js");
const { TogetherSidebar, FilePicker, VIEW } = require("./ui.js");
const { RoomVoice } = require("./voice.js");
const crypto = require("node:crypto");
const { feedbackLinks } = require("./feedback.js");

const fail = (error) => {
  console.error("Marginfolk Together:", error?.message);
  new Notice(error?.message || String(error), 9000);
};
const safeTitle = (title) =>
  String(title || "Shared study")
    .replace(/[<>:"/\\|?*]/g, " ")
    .split("")
    .map((c) => (c.charCodeAt(0) < 32 ? " " : c))
    .join("")
    .replace(/\.+$/, "")
    .trim()
    .slice(0, 95) || "Shared study";
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const element = (parent, tag, text, cls) => {
  const el = parent.ownerDocument.createElement(tag);
  if (text) el.textContent = text;
  if (cls) el.className = cls;
  parent.appendChild(el);
  return el;
};
function button(parent, text, action, primary = false) {
  const b = element(
    parent,
    "button",
    text,
    primary ? "mod-cta pit-primary" : "",
  );
  b.type = "button";
  b.addEventListener("click", () => {
    Promise.resolve().then(action).catch(fail);
  });
  return b;
}

class TogetherSettings extends PluginSettingTab {
  constructor(plugin) {
    super(plugin.app, plugin);
    this.plugin = plugin;
  }
  getSettingDefinitions() {
    return [
      {
        name: "Display name",
        desc: "Shown to friends in your study room.",
        control: {
          type: "text",
          key: "togetherName",
          defaultValue: "Study buddy",
        },
      },
      {
        name: "Open Study Together",
        desc: "Open shared drawings, PDFs, chat, and live LAN voice.",
        action: () => {
          this.plugin.openTogether().catch(fail);
        },
      },
      {
        name: "Excalidraw drawings",
        desc: "Install and enable Excalidraw on both computers for shared drawings. PDF tools work independently.",
      },
      ...Object.entries(feedbackLinks(this.plugin.manifest.version)).map(
        ([kind, item]) => ({
          name: item.label,
          desc:
            kind === "star"
              ? "Open the project page to leave a GitHub star."
              : "Open a GitHub form. Review the details and submit it yourself.",
          action: () => this.plugin.openFeedback(kind).catch(fail),
        }),
      ),
    ];
  }
  setControlValue(key, value) {
    if (key === "togetherName") this.plugin.setName(value);
  }
}
module.exports = class PdfInkTogether extends PdfInkBase {
  async onload() {
    await super.onload();
    this.onTogetherChange = new Set();
    this.decorated = new WeakSet();
    this.session = null;
    this.showError = fail;
    this.showNotice = (text) => new Notice(text, 6000);
    for (const [kind, item] of Object.entries(
      feedbackLinks(this.manifest.version),
    ))
      this.addCommand({
        id: `feedback-${kind}`,
        name: item.label,
        callback: () => this.openFeedback(kind).catch(fail),
      });
    this.localCreates = new Map();
    this.settings.togetherActor ||= crypto.randomUUID();
    this.settings.togetherFriends ||= [];
    const pluginFolder =
      this.manifest.dir ||
      `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
    this.stateStore = new StateStore(
      this.app.vault.adapter,
      `${pluginFolder}/together-state`,
    );
    this.registerView(VIEW, (leaf) => new TogetherSidebar(leaf, this));
    this.saveSettings();
    this.addRibbonIcon("users", "Study Together", () => this.openTogether());
    this.addCommand({
      id: "together-open",
      name: "Study Together: host or join",
      callback: () => this.openTogether(),
    });
    this.addCommand({
      id: "together-board",
      name: "Study Together: new shared board",
      callback: () =>
        this.startBoard(false)
          .then(() => this.openTogether())
          .catch(fail),
    });
    this.addCommand({
      id: "together-project",
      name: "Study Together: project plan board",
      callback: () =>
        this.startBoard(true)
          .then(() => this.openTogether())
          .catch(fail),
    });
    this.addCommand({
      id: "together-share",
      name: "Study Together: share current drawing or PDF",
      callback: () =>
        this.shareCurrent()
          .then(() => this.openTogether())
          .catch(fail),
    });
    this.addCommand({
      id: "together-share-any",
      name: "Study Together: share any existing drawing or PDF",
      callback: () => new FilePicker(this).open(),
    });
    this.addCommand({
      id: "together-saved-room",
      name: "Study Together: open my saved room",
      callback: () =>
        this.ensureRoom()
          .then(() => this.openTogether())
          .catch(fail),
    });
    this.addCommand({
      id: "together-leave",
      name: "Study Together: leave or end session",
      callback: () => this.endSession().catch(fail),
    });
    this.registerObsidianProtocolHandler("pdf-ink-together", (params) => {
      const u = new URL("obsidian://pdf-ink-together");
      for (const [k, v] of Object.entries(params))
        if (k !== "action") u.searchParams.set(k, v);
      this.openTogether(u.toString());
    });
    this.statusEl = this.addStatusBarItem();
    this.statusEl.classList.add("pit-status");
    this.statusEl.setAttribute("role", "button");
    this.statusEl.tabIndex = 0;
    this.statusEl.setAttribute("aria-label", "Open Study Together");
    this.registerDomEvent(this.statusEl, "click", () => this.openTogether());
    this.registerDomEvent(this.statusEl, "keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") this.openTogether();
    });
    this.registerEvent(
      this.app.workspace.on("layout-change", () => this.scheduleDecorate()),
    );
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (leaf?.view?.file) this.lastDocumentView = leaf.view;
        this.scheduleDecorate();
      }),
    );
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (
          file instanceof TFile &&
          (file.extension === "pdf" ||
            this.excalidraw()?.isExcalidrawFile(file))
        )
          menu.addItem((item) =>
            item
              .setTitle("Study Together: share with a friend")
              .setIcon("users")
              .onClick(() =>
                this.shareFile(file)
                  .then(() => this.openTogether())
                  .catch(fail),
              ),
          );
      }),
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (this.session)
          for (const doc of this.session.documents.values())
            if (
              doc.localPath === oldPath ||
              doc.localPath.startsWith(oldPath + "/")
            ) {
              doc.localPath = file.path + doc.localPath.slice(oldPath.length);
              this.session.changed(doc);
            }
      }),
    );
    this.addSettingTab(new TogetherSettings(this));
    this.app.workspace.onLayoutReady(() => {
      this.scheduleDecorate();
      this.restoreConnection().catch(fail);
    });
    this.updateStatus();
  }
  excalidraw() {
    return this.app.plugins?.plugins?.["obsidian-excalidraw-plugin"];
  }
  openFeedback(kind) {
    const link = feedbackLinks(this.manifest.version)[kind];
    if (!link) return Promise.reject(new Error("Unknown feedback link."));
    return require("electron").shell.openExternal(link.href);
  }
  requireExcalidraw() {
    const ex = this.excalidraw();
    if (!ex?.ea?.getAPI)
      throw new Error(
        "Enable the Excalidraw community plugin on this computer to use shared boards. PDF sharing works without it.",
      );
    return ex;
  }
  async openTogether(text = "") {
    let leaf = this.app.workspace.getLeavesOfType(VIEW)[0];
    if (!leaf) {
      leaf = this.app.workspace.getRightLeaf(false);
      if (!leaf) throw new Error("Could not open the Together sidebar.");
      await leaf.setViewState({ type: VIEW, active: true });
    }
    await this.app.workspace.revealLeaf(leaf);
    if (text) leaf.view.setInvite(text);
  }
  notify(part) {
    this.updateStatus();
    for (const fn of this.onTogetherChange) fn(part);
  }
  setName(value) {
    this.settings.togetherName = cleanName(value);
    if (this.session) this.session.name = this.settings.togetherName;
    this.saveSettings();
  }
  updateStatus() {
    const s = this.session;
    const count =
      s?.role === "host" ? s.peers.size + 1 : s?.people?.length || 1;
    this.statusEl.setText(
      !s || s.stopped
        ? "Together"
        : s.status === "hosting" || s.status === "connected"
          ? `Together · ${count} ${count === 1 ? "person" : "people"}`
          : `Together · ${s.status}`,
    );
    this.statusEl.classList.toggle("pit-live", !!s && !s.stopped);
  }
  makeSession(identity, persisted) {
    if (this.session && !this.session.stopped)
      throw new Error("Leave the current session before starting another.");
    this.voice?.destroy();
    const s = new Session({
      name: this.settings.togetherName || "Study buddy",
      actor: this.settings.togetherActor,
      identity,
      persisted,
      autoOpen: true,
      openShared: (descriptor, snapshot, bytes, actor) =>
        this.openShared(descriptor, snapshot, bytes, actor, s),
      reveal: (adapter) => this.app.workspace.revealLeaf(adapter.view.leaf),
      loadAsset: async (doc) => {
        const f = this.app.vault.getAbstractFileByPath(doc.localPath);
        return f instanceof TFile && f.extension === "pdf"
          ? Buffer.from(await this.app.vault.readBinary(f))
          : null;
      },
    });
    this.session = s;
    this.voice = new RoomVoice(s);
    this.voice.on("change", () => this.notify("voice"));
    s.on("voice-stop", () => this.voice?.session === s && this.voice.leave());
    s.on("state", () => this.notify());
    s.on("connection", () => this.notify("connection"));
    s.on("peers", () => {
      this.updateStatus();
      /* Avoid replacing form fields for every pointer packet. */ if (
        s.status === "hosting" ||
        s.status === "connected"
      ) {
        const ids = (s.role === "host" ? s.presenceList() : s.people || [])
          .map((p) => p.id)
          .sort()
          .join();
        if (ids !== s.lastPeople) {
          s.lastPeople = ids;
          for (const fn of this.onTogetherChange) fn();
        } else this.notify("voice");
      }
    });
    s.on("fault", fail);
    s.on("ended", (message) => new Notice(message, 7000));
    s.on("chat", () => this.notify("chat"));
    s.on("documents", () => this.notify());
    s.on("changed", (id) => {
      if (id) (s.dirtyDocs ||= new Set()).add(id);
      window.clearTimeout(s.persistTimer);
      s.persistTimer = window.setTimeout(
        () => this.persistSession(s).catch(fail),
        300,
      );
    });
    s.on("friend", (friend) => {
      const old = this.settings.togetherFriends.find(
        (f) => f.session === friend.session,
      );
      if (old) Object.assign(old, friend);
      else this.settings.togetherFriends.push(friend);
      this.saveSettings();
      this.notify();
    });
    s.on("asset-ready", (doc) =>
      this.ensureLocalDocument(doc)
        .then(() => s.changed(doc))
        .catch(fail),
    );
    return s;
  }
  async persistSession(s) {
    window.clearTimeout(s.persistTimer);
    const ids = [...(s.dirtyDocs || [])];
    s.dirtyDocs?.clear();
    for (const id of ids) {
      const doc = s.documents.get(id);
      if (doc && !doc.adapter && doc.localPath)
        await this.saveClosedDocument(doc);
    }
    if (s.id) await this.stateStore?.save(s.export());
  }
  async saveClosedDocument(doc) {
    const file = this.app.vault.getAbstractFileByPath(doc.localPath);
    if (!(file instanceof TFile)) return;
    if (doc.descriptor.kind === "pdf") {
      const store = await this.acquireStore(file);
      if (store.error) throw new Error(store.error);
      doc.model.pdf.project(store.doc);
      store.revision++;
      await store.save();
      store.emit();
    } else if (file.extension === "excalidraw") {
      const snapshot = doc.model.snapshot();
      await this.app.vault.process(file, (text) => {
        const data = JSON.parse(text);
        data.elements = snapshot.elements;
        data.files = snapshot.files;
        data.appState = {
          ...data.appState,
          viewBackgroundColor: snapshot.background.value,
        };
        return JSON.stringify(data, null, 2);
      });
    }
  }
  async endSession(manual = true) {
    if (manual) {
      this.settings.togetherLast = null;
      this.saveSettings();
    }
    if (this.session) {
      await this.session.stop();
      await this.persistSession(this.session);
    }
    this.notify();
  }
  async rotateInvite() {
    const s = this.session;
    if (!s || s.role !== "host" || s.stopped)
      throw new Error("Open your hosted room first.");
    await this.endSession(false);
    this.settings.togetherHost = {
      ...this.settings.togetherHost,
      key: require("./transport.js").token(),
    };
    await this.saveSettings();
    await this.ensureRoom();
    this.notify();
    new Notice(
      "Invite replaced. Previous invites can no longer join; send the new invite to trusted friends.",
    );
  }
  async ensureRoom() {
    if (this.session && !this.session.stopped) return this.session;
    if (this.roomStarting) return this.roomStarting;
    this.roomStarting = (async () => {
      const identity = this.settings.togetherHost || {};
      const persisted = identity.id
        ? (await this.stateStore?.load(identity.id)) || {}
        : {};
      const s = this.makeSession(identity, persisted);
      try {
        await s.host();
        this.settings.togetherHost = {
          id: s.id,
          key: s.key,
          port: s.listener.port,
        };
        this.settings.togetherLast = { role: "host" };
        this.saveSettings();
        await this.persistSession(s);
        this.scheduleDecorate();
        return s;
      } catch (error) {
        await s.stop();
        throw error;
      }
    })().finally(() => {
      this.roomStarting = null;
    });
    return this.roomStarting;
  }
  async restoreConnection() {
    if (this.settings.togetherAutoResume === false) return;
    const last = this.settings.togetherLast;
    if (last?.role === "host") await this.ensureRoom();
    else if (last?.role === "guest") {
      const friend = this.settings.togetherFriends.find(
        (f) => f.session === last.session,
      );
      if (friend) await this.connectFriend(friend);
    }
    this.scheduleDecorate();
  }
  async connectFriend(friend, host = friend.host) {
    await this.joinSession(
      invite(host.trim(), friend.port, friend.key, friend.session),
    );
  }
  async ensureFolder(path) {
    const parts = normalizePath(path).split("/");
    let current = "";
    for (const part of parts) {
      current = current ? current + "/" + part : part;
      if (!this.app.vault.getAbstractFileByPath(current))
        await this.app.vault.createFolder(current);
    }
  }
  async waitFor(predicate, message) {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      const result = predicate();
      if (result) return result;
      await new Promise((resolve) => window.setTimeout(resolve, 100));
    }
    throw new Error(message);
  }
  async openBoard(file) {
    await this.waitFor(
      () => this.app.workspace.layoutReady && this.excalidraw()?.ea?.getAPI,
      "Enable the Excalidraw community plugin to open the shared drawing.",
    );
    this.requireExcalidraw();
    let leaf = this.app.workspace
      .getLeavesOfType("excalidraw")
      .find(
        (l) =>
          l.view.file?.path === file.path ||
          l.getViewState?.().state?.file === file.path,
      );
    if (!leaf) {
      leaf = this.app.workspace.getLeaf("tab");
      await leaf.setViewState({
        type: "excalidraw",
        active: true,
        state: { file: file.path },
      });
    }
    await leaf.loadIfDeferred?.();
    await this.app.workspace.revealLeaf(leaf);
    return this.waitFor(
      () =>
        leaf.view.excalidrawAPI &&
        leaf.view.file?.path === file.path &&
        !leaf.view.semaphores?.justLoaded &&
        leaf.view,
      "Excalidraw did not finish opening this drawing. Close it, reopen it, and try sharing again.",
    );
  }
  async findPdfView(file) {
    await this.openPdf(file);
    return this.waitFor(() => {
      let result = null;
      this.app.workspace.iterateAllLeaves((leaf) => {
        const v = leaf.view;
        if (
          v.file?.path === file.path &&
          v.store &&
          v.pdf &&
          v.contentEl?.classList.contains("pis-root")
        )
          result = v;
      });
      return result;
    }, "The PDF did not finish opening. Check that it is a supported PDF.");
  }
  async startBoard(project) {
    const ex = this.requireExcalidraw();
    await this.ensureFolder("Study Together");
    const ea = ex.ea.getAPI();
    const boardStyle = ea.style;
    let path;
    try {
      if (project) {
        boardStyle.fontSize = 34;
        boardStyle.strokeColor = "#1e1e1e";
        ea.addText(60, 30, "Our project plan");
        const names = ["Ideas & goals", "To do next", "In progress", "Done"];
        names.forEach((name, i) => {
          const x = 60 + i * 340;
          boardStyle.strokeColor = "#b7a9e6";
          boardStyle.backgroundColor = i % 2 ? "#e7f5ff" : "#f3f0ff";
          boardStyle.fillStyle = "solid";
          const rect = ea.addRect(x, 115, 310, 520);
          boardStyle.fontSize = 24;
          boardStyle.strokeColor = "#343a40";
          const label = ea.addText(x + 20, 140, name);
          ea.addToGroup([rect, label]);
        });
        boardStyle.fontSize = 19;
        boardStyle.strokeColor = "#5f3dc4";
        ea.addText(
          85,
          215,
          "What are we building?\nWho is it for?\nWhat does success look like?",
        );
      }
      path = await ea.create({
        filename: `${project ? "Project plan" : "Study board"} ${stamp()}`,
        foldername: "Study Together",
        silent: true,
      });
    } finally {
      ea.destroy?.();
    }
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile))
      throw new Error("Could not create the study board.");
    await this.shareFile(file);
  }
  async shareCurrent() {
    const view = this.app.workspace.activeLeaf?.view;
    const file = view?.file || this.lastDocumentView?.file;
    if (!file)
      throw new Error(
        "Open an Excalidraw drawing or PDF, then choose Share current drawing or PDF.",
      );
    await this.shareFile(file);
  }
  async shareFile(file) {
    const s = await this.ensureRoom();
    const existing = [...s.documents.values()].find(
      (d) => d.localPath === file.path,
    );
    if (existing) {
      const adapter = await s.openDocument(existing.descriptor.id);
      if (adapter) await this.app.workspace.revealLeaf(adapter.view.leaf);
      this.notify();
      return;
    }
    let adapter;
    try {
      if (file.extension.toLowerCase() === "pdf") {
        if (file.stat.size > 100 * 1024 * 1024)
          throw new Error("Shared PDFs must be under 100 MB.");
        const view = await this.findPdfView(file);
        view.finishGesture();
        const store = await this.acquireStore(file);
        if (store.error) throw new Error(store.error);
        adapter = new PdfAdapter(view, store, s.actor);
        const bytes = Buffer.from(await this.app.vault.readBinary(file));
        await s.addDocument(
          adapter,
          { kind: "pdf", title: file.basename },
          bytes,
          file.path,
        );
      } else {
        const ex = this.requireExcalidraw();
        if (!ex.isExcalidrawFile(file))
          throw new Error("Choose an Excalidraw drawing or PDF to share.");
        const view = await this.openBoard(file);
        adapter = new BoardAdapter(view, s.actor);
        await s.addDocument(
          adapter,
          { kind: "board", title: file.basename },
          null,
          file.path,
        );
      }
      await this.persistSession(s);
      this.notify();
      new Notice("Added to your saved shared files.");
    } catch (error) {
      if (
        adapter &&
        ![...s.documents.values()].some((d) => d.adapter === adapter)
      )
        adapter.close();
      throw error;
    }
  }
  async joinSession(text) {
    const details = parseInvite(text);
    if (details.session === this.settings.togetherHost?.id)
      throw new Error(
        "This is your own saved room's invite. Keep your room online and send its invite to your friend; paste your friend's invite only when joining their room.",
      );
    await this.endSession(false);
    let friend = this.settings.togetherFriends.find(
      (f) => f.session === details.session,
    );
    if (friend) Object.assign(friend, details);
    else {
      friend = { ...details, name: "Study friend" };
      this.settings.togetherFriends.push(friend);
    }
    this.settings.togetherLast = { role: "guest", session: details.session };
    this.saveSettings();
    const saved = (await this.stateStore?.load(details.session)) || {};
    const s = this.makeSession(null, saved);
    await s.join(details);
    this.scheduleDecorate();
  }
  async ensureLocalDocument(doc, bytes = doc.asset) {
    const current = this.app.vault.getAbstractFileByPath(doc.localPath);
    if (current instanceof TFile) return current;
    const key = doc.descriptor.id;
    if (this.localCreates.has(key)) return this.localCreates.get(key);
    if (doc.descriptor.kind === "pdf" && !bytes) return null;
    const creating = (async () => {
      const folder = "Study Together/Shared";
      await this.ensureFolder(folder);
      const base = `${folder}/${safeTitle(doc.descriptor.title)} ${stamp()}`;
      let file;
      if (doc.descriptor.kind === "pdf") {
        const filePath = await this.uniquePath(base, "pdf");
        file = await this.app.vault.createBinary(
          filePath,
          bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength,
          ),
        );
      } else {
        const data = doc.model.snapshot(),
          filePath = await this.uniquePath(base, "excalidraw");
        file = await this.app.vault.create(
          filePath,
          JSON.stringify(
            {
              type: "excalidraw",
              version: 2,
              source: "Marginfolk Together",
              elements: data.elements,
              appState: { viewBackgroundColor: data.background.value },
              files: data.files,
            },
            null,
            2,
          ),
        );
      }
      doc.localPath = file.path;
      return file;
    })().finally(() => this.localCreates.delete(key));
    this.localCreates.set(key, creating);
    return creating;
  }
  async openShared(
    descriptor,
    snapshot,
    bytes,
    actor,
    expected = this.session,
  ) {
    const current = () => expected === this.session && !expected.stopped;
    const doc = current() && expected.documents.get(descriptor.id);
    if (!doc)
      throw new Error("The study room changed while opening this document.");
    const file = await this.ensureLocalDocument(doc, bytes);
    if (!file) throw new Error("Connect to your friend to download this PDF.");
    if (!current())
      throw new Error("The study room changed while opening this document.");
    if (descriptor.kind === "pdf") {
      const view = await this.findPdfView(file),
        store = await this.acquireStore(file);
      if (!current()) throw new Error("The study room changed.");
      return new PdfAdapter(view, store, actor);
    }
    const view = await this.openBoard(file);
    if (!current()) throw new Error("The study room changed.");
    return new BoardAdapter(view, actor, true);
  }
  scheduleDecorate() {
    window.clearTimeout(this.decorateTimer);
    this.decorateTimer = window.setTimeout(() => this.decorate(), 180);
  }
  decorate() {
    this.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      if (!view?.file) return;
      if (
        (view.getViewType?.() === "excalidraw" ||
          view.contentEl?.classList.contains("pis-root")) &&
        !this.decorated.has(view)
      ) {
        if (typeof view.addAction === "function") {
          const action = view.addAction("users", "Study Together", () =>
            this.openTogether(),
          );
          this.register(() => action?.remove());
        }
        this.decorated.add(view);
      }
      const sidebar = view.contentEl?.querySelector(".pis-sidebar");
      if (sidebar && !sidebar.querySelector(".pit-pdf-together")) {
        const section = element(
          sidebar,
          "div",
          "",
          "pis-section pit-pdf-together",
        );
        element(section, "div", "TOGETHER", "pis-section-title");
        button(section, "Study with a friend", () => this.openTogether());
        this.register(() => section.remove());
      }
    });
    this.attachOpenDocuments();
  }
  attachOpenDocuments() {
    const s = this.session;
    if (!s || s.stopped) return;
    for (const doc of s.documents.values()) {
      if (doc.adapter || doc.opening || doc.detaching || !doc.localPath)
        continue;
      let view;
      this.app.workspace.iterateAllLeaves((leaf) => {
        const v = leaf.view;
        if (
          v.file?.path === doc.localPath &&
          (doc.descriptor.kind === "board"
            ? v.excalidrawAPI && !v.semaphores?.justLoaded
            : v.store && v.pdf && !v.closed)
        )
          view = v;
      });
      if (!view) continue;
      try {
        const adapter =
          doc.descriptor.kind === "board"
            ? new BoardAdapter(view, s.actor, true)
            : new PdfAdapter(view, view.store, s.actor);
        s.bind(doc, adapter);
        s.publish(s.wireDocument(doc));
        s.changed(doc);
      } catch (error) {
        fail(error);
      }
    }
  }
  onunload() {
    window.clearTimeout(this.decorateTimer);
    this.voice?.destroy();
    const s = this.session;
    if (s)
      s.stop()
        .then(() => this.persistSession(s))
        .catch(fail);
    this.onTogetherChange?.clear();
    super.onunload();
  }
};
