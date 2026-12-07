"use strict";
const { EventEmitter } = require("node:events"),
  crypto = require("node:crypto"),
  os = require("node:os");
const transport = require("./transport.js");
const { SharedState } = require("./documents.js");
const timers = require("node:timers");
const { copy } = require("./merge.js");
const { validId } = require("./storage.js");
const { connectionIssue } = require("./connection.js");
const cleanName = (value) =>
  String(value || "Study buddy")
    .split("")
    .filter((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127)
    .join("")
    .trim()
    .slice(0, 40) || "Study buddy";
const hash = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
function addresses() {
  return Object.entries(os.networkInterfaces())
    .flatMap(([name, list]) =>
      list
        .filter(
          (n) =>
            n.family === "IPv4" &&
            !n.internal &&
            !n.address.startsWith("169.254.") &&
            transport.isPrivateAddress(n.address),
        )
        .map((n) => ({ name, address: n.address })),
    )
    .sort(
      (a, b) =>
        Number(/virtual|vethernet|wsl|docker/i.test(a.name)) -
        Number(/virtual|vethernet|wsl|docker/i.test(b.name)),
    );
}
function descriptor(value) {
  if (!validId(value?.id) || !["board", "pdf"].includes(value.kind))
    throw new Error("Incompatible shared document.");
  const d = {
    id: value.id,
    kind: value.kind,
    title: String(value.title || "Shared document").slice(0, 180),
    owner: validId(value.owner) ? value.owner : "",
  };
  if (value.kind === "pdf") {
    if (
      !Number.isSafeInteger(value.size) ||
      value.size < 1 ||
      value.size > 100 * 1024 * 1024 ||
      !/^[a-f0-9]{64}$/.test(value.hash || "")
    )
      throw new Error("Shared PDFs must be under 100 MB.");
    d.size = value.size;
    d.hash = value.hash;
  }
  return d;
}
class Session extends EventEmitter {
  constructor(options = {}) {
    super();
    this.options = options;
    this.name = cleanName(options.name);
    this.actor = options.actor || crypto.randomUUID();
    this.openShared = options.openShared;
    this.autoOpen = options.autoOpen !== false;
    this.identity = options.identity || {};
    this.peers = new Map();
    this.documents = new Map();
    this.stopped = false;
    this.status = "idle";
    this.lastPointer = 0;
    this.chat = [];
    this.knownFriends = new Map();
    this.transfers = new WeakMap();
    this.assetWaiters = new Map();
    this.voice = { joined: false, muted: false };
    this.autoOpenGeneration = 0;
    const saved = options.persisted || {};
    this.activeId = saved.activeId;
    for (const entry of saved.documents || []) {
      try {
        const d = descriptor(entry.descriptor);
        this.documents.set(d.id, {
          descriptor: d,
          localPath: entry.localPath || "",
          model: new SharedState(d.kind, entry.snapshot),
          adapter: null,
        });
      } catch (_) {
        /* Ignore invalid saved entries without replacing valid room data. */
      }
    }
    for (const f of saved.knownFriends || [])
      if (validId(f.id))
        this.knownFriends.set(f.id, { id: f.id, name: cleanName(f.name) });
    this.mergeChat(saved.chat || []);
  }
  get adapter() {
    return this.documents.get(this.activeId)?.adapter;
  }
  get descriptor() {
    return this.documents.get(this.activeId)?.descriptor;
  }
  state(value) {
    if (this.status === value) return;
    this.status = value;
    this.emit("state", value);
  }
  changed(doc) {
    this.emit("changed", doc?.descriptor.id);
  }
  export() {
    return {
      id: this.id,
      activeId: this.activeId,
      chat: copy(this.chat),
      knownFriends: [...this.knownFriends.values()],
      documents: [...this.documents.values()].map((d) => ({
        descriptor: copy(d.descriptor),
        localPath: d.localPath,
        snapshot: d.model.snapshot(),
      })),
    };
  }
  wireDocument(doc) {
    return {
      type: "document",
      descriptor: doc.descriptor,
      snapshot: doc.model.snapshot(),
    };
  }
  send(ch, message) {
    ch?.send(message).catch((error) => {
      if (!this.stopped && !ch.closed) this.emit("fault", error);
    });
  }
  receiveQueue(ch, handler) {
    let chain = Promise.resolve(),
      pending = 0,
      bytes = 0;
    ch.on("message", (message) => {
      const size = Buffer.byteLength(JSON.stringify(message));
      pending++;
      bytes += size;
      if (pending > 128 || bytes > 64 * 1024 * 1024) {
        ch.destroy();
        return;
      }
      chain = chain
        .then(() => {
          if (!ch.closed && !this.stopped) return handler(message);
        })
        .catch((error) => {
          if (!this.stopped) this.emit("fault", error);
          ch.destroy();
        })
        .finally(() => {
          pending--;
          bytes -= size;
        });
    });
  }
  checkDocumentLimit(d) {
    if (this.documents.has(d.id)) return;
    if (this.documents.size >= 64)
      throw new Error("This room has reached its limit of 64 shared files.");
    const total =
      [...this.documents.values()].reduce(
        (n, v) => n + (v.descriptor.size || 0),
        0,
      ) + (d.size || 0);
    if (total > 256 * 1024 * 1024)
      throw new Error("Shared PDFs in one room must total at most 256 MB.");
  }
  applyRemote(doc, patch) {
    const model = new SharedState(doc.descriptor.kind, doc.model.snapshot());
    model.apply(patch);
    const size = Buffer.byteLength(JSON.stringify(model.snapshot()));
    if (
      size > transport.MAX_FRAME - 2048 ||
      size +
        [...this.documents.values()].reduce(
          (n, d) => n + (d === doc ? 0 : d.metadataSize || 0),
          0,
        ) >
        128 * 1024 * 1024
    )
      throw new Error("The room annotation data exceeds its memory limit.");
    doc.model = model;
    doc.metadataSize = size;
  }
  broadcast(message) {
    for (const peer of this.peers.values()) this.send(peer.channel, message);
  }
  publish(message) {
    if (this.role === "host") this.broadcast(message);
    else if (this.status === "connected") this.send(this.channel, message);
  }
  async host(adapter, info, asset, port = 0) {
    this.role = "host";
    this.id = this.identity.id || crypto.randomUUID();
    this.key = this.identity.key || transport.token();
    if (adapter) await this.addDocument(adapter, info, asset);
    this.listener = await transport.listen(
      this.key,
      port || this.identity.port || 0,
    );
    this.listener.server.on("channel", (ch) => this.accept(ch));
    this.state("hosting");
    this.changed();
    return this;
  }
  async addDocument(adapter, info, asset, localPath) {
    const d = descriptor({
      ...info,
      id: info.id || crypto.randomUUID(),
      owner: info.owner || this.actor,
      ...(asset ? { size: asset.length, hash: hash(asset) } : {}),
    });
    this.checkDocumentLimit(d);
    let doc = this.documents.get(d.id);
    if (!doc) {
      doc = {
        descriptor: d,
        model: new SharedState(d.kind),
        localPath: localPath || adapter.file?.path || "",
        adapter: null,
      };
      this.documents.set(d.id, doc);
    }
    if (asset) doc.asset = asset;
    this.bind(doc, adapter);
    this.select(d.id);
    this.publish(this.wireDocument(doc));
    if (asset && this.role === "guest" && this.status === "connected")
      this.sendAsset(this.channel, d.id).catch((e) => this.emit("fault", e));
    this.changed(doc);
    this.emit("documents");
    return doc;
  }
  bind(doc, adapter) {
    if (doc.adapter === adapter) return;
    doc.adapter?.close();
    doc.adapter = adapter;
    doc.localPath = adapter.file?.path || doc.localPath;
    doc.model.apply(adapter.snapshot());
    adapter.apply(doc.model.snapshot());
    adapter.onPatch = (patch) => {
      if (this.stopped || doc.adapter !== adapter) return;
      doc.model.apply(patch);
      this.publish({
        type: "patch",
        doc: doc.descriptor.id,
        patch: doc.model.canonical(patch),
      });
      this.changed(doc);
    };
    adapter.onPointer = (value) => {
      const now = Date.now();
      if (this.stopped || now - this.lastPointer < 50) return;
      this.lastPointer = now;
      this.activeId = doc.descriptor.id;
      if (this.role === "host") {
        this.localPointer = value;
        this.publishPresence();
      } else if (this.status === "connected")
        this.send(this.channel, { type: "pointer", doc: this.activeId, value });
    };
    adapter.onError = (error) => this.emit("fault", error);
    adapter.onGone = () =>
      this.detach(doc.descriptor.id).catch((e) => this.emit("fault", e));
    this.updatePresence();
  }
  async detach(id) {
    const doc = this.documents.get(id);
    if (!doc?.adapter || doc.detaching) return;
    doc.detaching = true;
    const a = doc.adapter;
    try {
      doc.model.apply(a.snapshot());
      await a.flush();
    } finally {
      doc.adapter = null;
      a.close();
      doc.detaching = false;
      this.changed(doc);
      this.emit("documents");
    }
  }
  select(id) {
    if (!this.documents.has(id)) return;
    this.activeId = id;
    this.localPointer = null;
    if (this.role === "host") this.publishPresence();
    else if (this.status === "connected")
      this.send(this.channel, { type: "pointer", doc: id, value: null });
    this.changed();
  }
  async openDocument(id) {
    if (this.stopped) throw new Error("The study room is disconnected.");
    const doc = this.documents.get(id);
    if (!doc) throw new Error("This document is not in the shared room.");
    if (doc.adapter) {
      this.select(id);
      await this.options.reveal?.(doc.adapter);
      return doc.adapter;
    }
    if (doc.opening) return doc.opening;
    doc.opening = (async () => {
      const bytes =
        doc.descriptor.kind === "pdf" ? await this.getAsset(doc) : null;
      const a = await this.openShared(
        doc.descriptor,
        doc.model.snapshot(),
        bytes,
        this.actor,
        doc.localPath,
      );
      if (this.stopped) {
        a.close();
        return null;
      }
      this.bind(doc, a);
      this.select(id);
      this.changed(doc);
      this.emit("documents");
      return a;
    })().finally(() => {
      doc.opening = null;
    });
    return doc.opening;
  }
  autoOpenDocument(id) {
    if (
      !this.autoOpen ||
      this.joinOpenDone ||
      this.autoOpening ||
      !this.documents.has(id)
    )
      return;
    const generation = this.autoOpenGeneration;
    this.autoOpening = true;
    // Never await this from the receive queue: PDF downloads need that same queue.
    (async () => {
      let error;
      for (const delay of [0, 400, 1200, 2500]) {
        if (delay)
          await new Promise((resolve) => timers.setTimeout(resolve, delay));
        if (
          this.stopped ||
          this.status !== "connected" ||
          generation !== this.autoOpenGeneration
        )
          return;
        try {
          const adapter = await this.openDocument(id);
          if (!adapter) return;
          this.joinOpenDone = true;
          return;
        } catch (e) {
          error = e;
        }
      }
      if (generation === this.autoOpenGeneration)
        this.emit(
          "fault",
          new Error(
            `Could not automatically open the shared file: ${error?.message} Use Open beside the file to retry.`,
          ),
        );
    })().finally(() => {
      if (generation === this.autoOpenGeneration) this.autoOpening = false;
    });
  }
  setVoice(value) {
    this.voice = {
      joined: !!value.joined,
      muted: !!value.joined && !!value.muted,
      epoch: value.joined
        ? this.voice.joined
          ? this.voice.epoch
          : crypto.randomUUID()
        : null,
    };
    if (this.role === "host") this.publishPresence();
    else if (this.status === "connected")
      this.send(this.channel, { type: "voice-state", voice: this.voice });
  }
  sendVoiceSignal(to, signal) {
    if (!this.voice.joined || !validId(to) || to === this.actor) return;
    const target =
      this.role === "host"
        ? this.peers.get(to)
        : this.people?.find((p) => p.id === to);
    if (!target?.voice?.joined) return;
    const message = {
      type: "voice-signal",
      to,
      from: this.actor,
      epoch: this.voice.epoch,
      targetEpoch: target.voice.epoch,
      signal,
    };
    if (this.role === "host") {
      const peer = this.peers.get(to);
      if (peer?.voice?.joined) this.send(peer.channel, message);
    } else if (this.status === "connected") this.send(this.channel, message);
  }
  handleVoice(m, peer) {
    if (m.type === "voice-state" && peer) {
      const joined = !!m.voice?.joined && validId(m.voice.epoch);
      peer.voice = {
        joined,
        muted: joined && !!m.voice?.muted,
        epoch: joined ? m.voice.epoch : null,
      };
      this.publishPresence();
      return;
    }
    if (m.type !== "voice-signal" || !validId(m.to)) return;
    const v = m.signal;
    if (!v || typeof v !== "object") return;
    let signal;
    if (
      v.description &&
      ["offer", "answer"].includes(v.description.type) &&
      typeof v.description.sdp === "string" &&
      v.description.sdp.length <= 64000
    )
      signal = {
        description: { type: v.description.type, sdp: v.description.sdp },
      };
    else if (
      v.candidate &&
      typeof v.candidate.candidate === "string" &&
      v.candidate.candidate.length <= 4096
    )
      signal = {
        candidate: {
          candidate: v.candidate.candidate,
          sdpMid:
            typeof v.candidate.sdpMid === "string"
              ? v.candidate.sdpMid.slice(0, 128)
              : null,
          sdpMLineIndex: Number.isInteger(v.candidate.sdpMLineIndex)
            ? v.candidate.sdpMLineIndex
            : null,
          usernameFragment:
            typeof v.candidate.usernameFragment === "string"
              ? v.candidate.usernameFragment.slice(0, 256)
              : undefined,
        },
      };
    if (!signal) return;
    if (this.role === "host") {
      if (!peer?.voice?.joined || m.epoch !== peer.voice.epoch) return;
      const now = Date.now();
      if (now - (peer.signalStart || 0) > 10000) {
        peer.signalStart = now;
        peer.signals = 0;
      }
      if (++peer.signals > 512) return;
      const message = {
        type: "voice-signal",
        from: peer.id,
        to: m.to,
        epoch: peer.voice.epoch,
        targetEpoch: m.targetEpoch,
        signal,
      };
      if (m.to === this.actor) {
        if (this.voice.joined && m.targetEpoch === this.voice.epoch)
          this.emit("voice-signal", message);
      } else {
        const target = this.peers.get(m.to);
        if (target?.voice?.joined && m.targetEpoch === target.voice.epoch)
          this.send(target.channel, message);
      }
    } else if (
      m.to === this.actor &&
      this.voice.joined &&
      m.targetEpoch === this.voice.epoch &&
      validId(m.from) &&
      this.people?.some(
        (p) => p.id === m.from && p.voice?.joined && p.voice.epoch === m.epoch,
      )
    )
      this.emit("voice-signal", { from: m.from, to: m.to, signal });
  }
  async getAsset(doc) {
    if (doc.asset) return doc.asset;
    const local = await this.options.loadAsset?.(doc);
    if (local && hash(local) === doc.descriptor.hash) return local;
    return this.requestAsset(doc.descriptor.id);
  }
  requestAsset(id) {
    if (this.assetWaiters.has(id)) return this.assetWaiters.get(id).promise;
    const doc = this.documents.get(id),
      ch =
        this.role === "host"
          ? this.peers.get(doc?.descriptor.owner)?.channel
          : this.channel;
    if (!ch || ch.closed)
      return Promise.reject(
        new Error(
          "Your friend must be online to download this PDF for the first time.",
        ),
      );
    let resolve, reject;
    const promise = new Promise((a, b) => {
      resolve = a;
      reject = b;
    });
    const timer = timers.setTimeout(() => {
      this.assetWaiters.delete(id);
      reject(new Error("PDF download timed out. Reopen it to retry."));
    }, 60000);
    this.assetWaiters.set(id, { promise, resolve, reject, timer });
    this.send(ch, { type: "asset-request", doc: id });
    return promise;
  }
  async sendAsset(ch, id) {
    const doc = this.documents.get(id);
    if (!doc) return;
    const bytes = await this.getAsset(doc);
    await ch.send({
      type: "asset-start",
      doc: id,
      size: bytes.length,
      hash: hash(bytes),
    });
    for (let offset = 0; offset < bytes.length; offset += 256 * 1024) {
      if (this.stopped || ch.closed) return;
      await ch.send({
        type: "asset",
        doc: id,
        offset,
        data: bytes.subarray(offset, offset + 256 * 1024).toString("base64"),
      });
    }
    await ch.send({ type: "asset-end", doc: id });
  }
  accept(ch) {
    let peer = null;
    ch.on("fault", () => {});
    this.receiveQueue(ch, async (m) => {
      if (this.stopped) return;
      if (!peer) {
        if (
          m?.type !== "hello" ||
          m.version !== transport.VERSION ||
          m.session !== this.id ||
          !validId(m.id)
        ) {
          ch.destroy();
          return;
        }
        if (m.id === this.actor || this.peers.has(m.id)) {
          ch.destroy();
          return;
        }
        ch.authenticated();
        peer = {
          id: m.id,
          name: cleanName(m.name),
          channel: ch,
          pointer: null,
          doc: null,
          voice: { joined: false, muted: false },
        };
        this.peers.set(peer.id, peer);
        this.knownFriends.set(peer.id, { id: peer.id, name: peer.name });
        await ch.send({
          type: "welcome",
          session: this.id,
          hostName: this.name,
          chat: this.chat,
        });
        for (const doc of this.documents.values())
          await ch.send(this.wireDocument(doc));
        await ch.send({ type: "synced", activeId: this.activeId });
        this.publishPresence();
        this.changed();
        return;
      }
      await this.handle(m, ch, peer);
    });
    ch.on("close", () => {
      if (peer && this.peers.get(peer.id)?.channel === ch) {
        this.peers.delete(peer.id);
        this.publishPresence();
      }
    });
  }
  async join(details) {
    this.role = "guest";
    this.id = details.session;
    this.details = details;
    this.state("connecting");
    await this.reconnect();
    return this;
  }
  connectionFailed(error, stage = this.connectionStage) {
    if (this.stopped) return;
    this.connectionError = connectionIssue(error, stage);
    this.connectionErrorAttempt = this.connectionAttempts;
    this.emit("connection");
  }
  scheduleReconnect() {
    timers.clearTimeout(this.reconnectTimer);
    if (this.stopped) return;
    this.reconnectTimer = timers.setTimeout(() => this.reconnect(), 3000);
  }
  async connect() {
    if (this.stopped) return;
    const previous = this.channel;
    this.channel = null;
    previous?.destroy();
    this.connectionStage = "network";
    this.receivedIds = new Set();
    this.joinOpenDone = false;
    this.autoOpening = false;
    ++this.autoOpenGeneration;
    const ch = await transport.dial(
      this.details.host,
      this.details.port,
      this.details.key,
    );
    if (this.stopped) {
      ch.destroy();
      return;
    }
    this.channel = ch;
    this.connectionStage = "authentication";
    this.emit("connection");
    ch.on("fault", (error) => {
      if (!this.stopped && this.channel === ch) this.connectionFailed(error);
    });
    this.receiveQueue(ch, (m) => this.handle(m, ch));
    ch.on("close", () => {
      if (this.stopped || this.channel !== ch) return;
      ++this.autoOpenGeneration;
      this.autoOpening = false;
      timers.clearTimeout(this.handshakeTimer);
      if (this.connectionErrorAttempt !== this.connectionAttempts)
        this.connectionFailed(
          ch.lastError || new Error("The room connection closed."),
        );
      this.state("reconnecting");
      this.clearPresence();
      this.people = [];
      this.emit("peers", []);
      this.scheduleReconnect();
    });
    timers.clearTimeout(this.handshakeTimer);
    this.handshakeTimer = timers.setTimeout(() => {
      if (!this.stopped && this.status !== "connected") {
        this.connectionFailed(
          new Error(
            "The room could not finish synchronizing. Check the invite and update Marginfolk on both computers.",
          ),
        );
        ch.destroy();
      }
    }, 12000);
    await ch.send({
      type: "hello",
      version: transport.VERSION,
      session: this.id,
      id: this.actor,
      name: this.name,
    });
  }
  async reconnect() {
    if (this.stopped) return;
    if (this.connectionPending) return this.connectionPending;
    if (this.channel && !this.channel.closed) return;
    timers.clearTimeout(this.reconnectTimer);
    this.connectionAttempts = (this.connectionAttempts || 0) + 1;
    const task = this.connect()
      .catch((error) => {
        if (this.stopped) return;
        this.connectionFailed(this.channel?.lastError || error);
        this.state("reconnecting");
        this.channel?.destroy();
        this.scheduleReconnect();
      })
      .finally(() => {
        if (this.connectionPending === task) this.connectionPending = null;
        this.emit("connection");
      });
    this.connectionPending = task;
    this.emit("connection");
    return task;
  }
  async handle(m, ch, peer) {
    if (this.stopped || !m || typeof m !== "object") return;
    if (m.type === "voice-state" || m.type === "voice-signal") {
      this.handleVoice(m, peer);
      return;
    }
    if (m.type === "welcome" && this.role === "guest") {
      if (m.session !== this.id)
        throw new Error("This is a different saved study room.");
      timers.clearTimeout(this.handshakeTimer);
      ch.authenticated();
      this.connectionStage = "synchronizing";
      this.handshakeTimer = timers.setTimeout(() => {
        if (this.stopped || this.channel !== ch || this.status === "connected")
          return;
        this.connectionFailed(
          new Error("The room stopped responding during synchronization."),
        );
        ch.destroy();
      }, 30000);
      this.emit("connection");
      this.hostName = cleanName(m.hostName);
      this.mergeChat(m.chat || []);
      this.emit("friend", { ...this.details, name: this.hostName });
      return;
    }
    if (m.type === "synced" && this.role === "guest") {
      timers.clearTimeout(this.handshakeTimer);
      this.connectionError = null;
      this.connectionStage = "connected";
      this.state("connected");
      for (const doc of this.documents.values()) {
        await ch.send(this.wireDocument(doc));
        if (
          doc.descriptor.kind === "pdf" &&
          doc.descriptor.owner === this.actor
        )
          this.sendAsset(ch, doc.descriptor.id).catch((e) =>
            this.emit("fault", e),
          );
      }
      for (const chat of this.chat)
        if (chat.pending) this.send(ch, { type: "chat", message: chat });
      this.autoOpenDocument(
        this.receivedIds?.has(m.activeId)
          ? m.activeId
          : this.receivedIds?.values().next().value,
      );
      this.changed();
      return;
    }
    if (m.type === "document") {
      const d = descriptor(m.descriptor);
      let doc = this.documents.get(d.id);
      if (!doc) {
        this.checkDocumentLimit(d);
        doc = {
          descriptor: d,
          model: new SharedState(d.kind),
          adapter: null,
          localPath: "",
        };
        this.documents.set(d.id, doc);
      }
      if (doc.descriptor.kind !== d.kind || doc.descriptor.hash !== d.hash)
        throw new Error(
          "The shared document identity changed. Share a modified PDF as a new document.",
        );
      this.applyRemote(doc, m.snapshot);
      doc.adapter?.apply(doc.model.snapshot());
      if (this.role === "host") this.broadcast(this.wireDocument(doc));
      else {
        this.receivedIds?.add(d.id);
        if (this.status === "connected") this.autoOpenDocument(d.id);
      }
      this.changed(doc);
      this.emit("document", doc);
      this.emit("documents");
      return;
    }
    if (m.type === "patch") {
      const doc = this.documents.get(m.doc);
      if (!doc || !m.patch || typeof m.patch !== "object") return;
      this.applyRemote(doc, m.patch);
      const p = doc.model.canonical(m.patch);
      doc.adapter?.apply(p);
      if (this.role === "host")
        this.broadcast({ type: "patch", doc: m.doc, patch: p });
      this.changed(doc);
      return;
    }
    if (m.type === "asset-request") {
      this.sendAsset(ch, m.doc).catch((error) =>
        this.send(ch, { type: "asset-error", doc: m.doc, text: error.message }),
      );
      return;
    }
    if (m.type === "asset-start") {
      const doc = this.documents.get(m.doc);
      if (
        !doc ||
        m.hash !== doc.descriptor.hash ||
        m.size !== doc.descriptor.size
      )
        throw new Error("The PDF transfer identity is invalid.");
      if (doc.descriptor.kind !== "pdf") throw new Error("Invalid asset kind.");
      if (!this.transfers.has(ch)) this.transfers.set(ch, new Map());
      const transfers = this.transfers.get(ch);
      if (transfers.has(m.doc) || transfers.size >= 2)
        throw new Error("Too many concurrent PDF transfers.");
      transfers.set(m.doc, { chunks: [], received: 0 });
      return;
    }
    if (m.type === "asset") {
      const t = this.transfers.get(ch)?.get(m.doc),
        doc = this.documents.get(m.doc);
      if (
        !t ||
        !doc ||
        m.offset !== t.received ||
        typeof m.data !== "string" ||
        m.data.length > 360000
      )
        throw new Error("The PDF transfer was interrupted.");
      const bytes = Buffer.from(m.data, "base64");
      t.received += bytes.length;
      if (t.received > doc.descriptor.size)
        throw new Error("Invalid PDF transfer size.");
      t.chunks.push(bytes);
      return;
    }
    if (m.type === "asset-end") {
      const transfers = this.transfers.get(ch),
        t = transfers?.get(m.doc),
        doc = this.documents.get(m.doc);
      if (!t || !doc) return;
      const bytes = Buffer.concat(t.chunks);
      transfers.delete(m.doc);
      if (
        bytes.length !== doc.descriptor.size ||
        hash(bytes) !== doc.descriptor.hash
      )
        throw new Error("PDF transfer integrity check failed.");
      doc.asset = bytes;
      const w = this.assetWaiters.get(m.doc);
      if (w) {
        timers.clearTimeout(w.timer);
        this.assetWaiters.delete(m.doc);
        w.resolve(bytes);
      }
      this.emit("asset-ready", doc);
      this.changed(doc);
      return;
    }
    if (m.type === "asset-error") {
      const w = this.assetWaiters.get(m.doc);
      if (w) {
        timers.clearTimeout(w.timer);
        this.assetWaiters.delete(m.doc);
        w.reject(new Error(String(m.text || "PDF unavailable.")));
      }
      return;
    }
    if (m.type === "pointer" && peer) {
      if (m.value && JSON.stringify(m.value).length > 20000) return;
      peer.pointer = m.value;
      peer.doc = m.doc;
      this.publishPresence();
      return;
    }
    if (m.type === "presence" && this.role === "guest") {
      if (!Array.isArray(m.peers)) return;
      this.people = m.peers
        .slice(0, 8)
        .filter((p) => validId(p?.id))
        .map((p) => ({
          id: p.id,
          name: cleanName(p.name),
          doc: p.doc,
          pointer: p.pointer,
          voice: {
            joined: !!p.voice?.joined && validId(p.voice.epoch),
            muted: !!p.voice?.muted,
            epoch: p.voice?.epoch,
          },
        }));
      this.updatePresence();
      this.emit("peers", this.people);
      return;
    }
    if (m.type === "chat") {
      const v = m.message;
      if (!validId(v?.id) || typeof v.text !== "string" || !v.text.trim())
        return;
      const message = {
        id: v.id,
        actor: peer?.id || v.actor,
        name: peer?.name || cleanName(v.name),
        text: v.text.slice(0, 4000),
        time: this.role === "host" ? Date.now() : v.time,
        pending: false,
      };
      this.mergeChat([message]);
      if (this.role === "host") this.broadcast({ type: "chat", message });
      return;
    }
    if (m.type === "pause" && this.role === "guest") {
      ch.destroy();
      return;
    }
    if (m.type === "bye" && peer) ch.destroy();
  }
  mergeChat(messages) {
    const all = new Map(this.chat.map((m) => [m.id, m]));
    for (const m of messages)
      if (
        validId(m?.id) &&
        typeof m.text === "string" &&
        Number.isFinite(m.time) &&
        validId(m.actor)
      )
        all.set(m.id, {
          id: m.id,
          actor: m.actor,
          name: cleanName(m.name),
          text: m.text.slice(0, 4000),
          time: m.time,
          pending: !!m.pending,
        });
    this.chat = [...all.values()]
      .sort((a, b) => a.time - b.time || a.id.localeCompare(b.id))
      .slice(-200);
    this.emit("chat");
    if (this.id) this.changed();
  }
  sendChat(text) {
    text = String(text || "")
      .trim()
      .slice(0, 4000);
    if (!text) return;
    const m = {
      id: crypto.randomUUID(),
      actor: this.actor,
      name: this.name,
      text,
      time: Date.now(),
      pending: this.role === "guest",
    };
    this.mergeChat([m]);
    this.publish({ type: "chat", message: m });
  }
  presenceList() {
    return [
      {
        id: this.actor,
        name: this.name,
        pointer: this.localPointer,
        doc: this.activeId,
        voice: this.voice,
      },
      ...[...this.peers.values()].map((p) => ({
        id: p.id,
        name: p.name,
        pointer: p.pointer,
        doc: p.doc,
        voice: p.voice,
      })),
    ];
  }
  updatePresence() {
    const people =
      this.role === "host" ? this.presenceList() : this.people || [];
    for (const doc of this.documents.values())
      doc.adapter?.presence(
        people.filter(
          (p) => p.id !== this.actor && p.doc === doc.descriptor.id,
        ),
      );
  }
  clearPresence() {
    for (const doc of this.documents.values()) doc.adapter?.presence([]);
  }
  publishPresence() {
    if (this.stopped) return;
    const peers = this.presenceList();
    this.updatePresence();
    this.broadcast({ type: "presence", peers });
    this.emit("peers", peers);
  }
  getInvite(address) {
    return transport.invite(address, this.listener.port, this.key, this.id);
  }
  async stop(reason) {
    if (this.stopped) return;
    this.stopped = true;
    ++this.autoOpenGeneration;
    this.emit("voice-stop");
    timers.clearTimeout(this.reconnectTimer);
    timers.clearTimeout(this.handshakeTimer);
    if (this.role === "host") {
      await Promise.race([
        Promise.allSettled(
          [...this.peers.values()].map((p) =>
            p.channel.send({ type: "pause" }),
          ),
        ),
        new Promise((resolve) => timers.setTimeout(resolve, 250)),
      ]);
      await this.listener?.close();
    } else {
      this.send(this.channel, { type: "bye" });
      this.channel?.destroy();
    }
    for (const w of this.assetWaiters.values()) {
      timers.clearTimeout(w.timer);
      w.reject(new Error("Disconnected."));
    }
    this.assetWaiters.clear();
    for (const doc of this.documents.values())
      if (doc.adapter) {
        try {
          doc.model.apply(doc.adapter.snapshot());
          await doc.adapter.flush();
        } catch (error) {
          this.emit("fault", error);
        } finally {
          doc.adapter.close();
          doc.adapter = null;
        }
      }
    this.peers.clear();
    this.clearPresence();
    this.state("stopped");
    this.changed();
    if (reason) this.emit("ended", reason);
  }
}
module.exports = { Session, addresses, hash, cleanName };
