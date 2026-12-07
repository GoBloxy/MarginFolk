import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { once } from "node:events";
import net from "node:net";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  { Session, hash } = require("../src/session.js"),
  T = require("../src/transport.js"),
  { RoomVoice } = require("../src/voice.js");
const wait = async (fn, timeout = 5000) => {
  const start = Date.now();
  while (!fn()) {
    if (Date.now() - start > timeout) throw Error("Timed out");
    await new Promise((r) => setTimeout(r, 15));
  }
};
function adapter(kind = "board") {
  let value =
    kind === "board"
      ? {
          elements: [],
          files: {},
          background: { value: "#ffffff", clock: 0, actor: "test" },
        }
      : { records: {}, meta: {} };
  return {
    snapshot: () => value,
    apply: (v) => {
      value = v;
    },
    presence() {},
    async flush() {},
    close() {
      this.closed = true;
    },
  };
}
async function room(t, guestOptions = {}) {
  const host = new Session({ name: "Host" }),
    guest = new Session({ name: "Friend", ...guestOptions });
  const faults = [];
  for (const s of [host, guest]) s.on("fault", (e) => faults.push(e));
  await host.host();
  t.after(async () => {
    await guest.stop();
    await host.stop();
  });
  return {
    host,
    guest,
    faults,
    join: async () => {
      await guest.join({
        host: "127.0.0.1",
        port: host.listener.port,
        key: host.key,
        session: host.id,
      });
      await wait(() => guest.status === "connected");
    },
  };
}
test("failed room joins retain the connection reason and recover when the host returns", async (t) => {
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const id = crypto.randomUUID(),
    key = T.token(),
    guest = new Session(),
    host = new Session({ identity: { id, key, port } });
  t.after(async () => {
    await guest.stop();
    await host.stop();
  });
  await guest.join({ host: "127.0.0.1", port, key, session: id });
  assert.equal(guest.status, "reconnecting");
  assert.equal(guest.connectionError.code, "ECONNREFUSED");
  assert.match(guest.connectionError.hint, /fresh invite/);
  await host.host();
  await guest.reconnect();
  await wait(() => guest.status === "connected");
  assert.equal(guest.connectionError, null);
});
test("repeated retries share one in-flight connection and stopping prevents later retries", async (t) => {
  const sockets = [],
    server = net.createServer((socket) => sockets.push(socket));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const guest = new Session();
  t.after(async () => {
    await guest.stop();
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  });
  const joining = guest.join({
    host: "127.0.0.1",
    port: server.address().port,
    key: T.token(),
    session: crypto.randomUUID(),
  });
  await wait(() => sockets.length === 1 && guest.channel);
  const retry1 = guest.reconnect(),
    retry2 = guest.reconnect();
  assert.equal(guest.connectionAttempts, 1);
  await guest.stop();
  await Promise.all([joining, retry1, retry2]);
  assert.equal(guest.status, "stopped");
  assert.equal(sockets.length, 1);
  assert.equal(guest.connectionPending, null);
});
test("manual retries do not replace an authenticated socket still waiting for the room welcome", async (t) => {
  const key = T.token(),
    listener = await T.listen(key),
    guest = new Session();
  let accepted = 0;
  listener.server.on("channel", (ch) => {
    accepted++;
    ch.on("fault", () => {});
    ch.on("message", () => ch.authenticated());
  });
  t.after(async () => {
    await guest.stop();
    await listener.close();
  });
  await guest.join({
    host: "127.0.0.1",
    port: listener.port,
    key,
    session: crypto.randomUUID(),
  });
  await guest.reconnect();
  await guest.reconnect();
  assert.equal(accepted, 1);
  assert.equal(guest.connectionAttempts, 1);
});
test("joining automatically opens the host active drawing, retries readiness, and does not reopen on edits", async (t) => {
  let attempts = 0;
  const { host, guest, join } = await room(t, {
    openShared: async () => {
      if (++attempts < 2) throw Error("Excalidraw loading");
      return adapter();
    },
  });
  await host.addDocument(adapter(), {
    kind: "board",
    title: "Native .md Excalidraw",
  });
  await join();
  await wait(() => guest.adapter);
  assert.equal(attempts, 2);
  host.publish(host.wireDocument([...host.documents.values()][0]));
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(attempts, 2);
});
test("empty-room join opens the first subsequently shared drawing", async (t) => {
  let opened = 0;
  const { host, guest, join } = await room(t, {
    openShared: async () => {
      opened++;
      return adapter();
    },
  });
  await join();
  await host.addDocument(adapter(), { kind: "board", title: "Later drawing" });
  await wait(() => guest.adapter);
  assert.equal(opened, 1);
});
test("PDF auto-open downloads verified bytes without deadlocking the message queue", async (t) => {
  const bytes = Buffer.from("%PDF-1.7 fixture");
  let received;
  const { host, guest, join } = await room(t, {
    openShared: async (_d, _s, data) => {
      received = data;
      return adapter("pdf");
    },
  });
  await host.addDocument(adapter("pdf"), { kind: "pdf", title: "PDF" }, bytes);
  await join();
  await wait(() => guest.adapter);
  assert.deepEqual(received, bytes);
  assert.equal(hash(received), host.descriptor.hash);
});
test("a stale active ID falls back to a shared document", async (t) => {
  let opened;
  const { host, join } = await room(t, {
    openShared: async (d) => {
      opened = d.id;
      return adapter();
    },
  });
  const doc = await host.addDocument(adapter(), {
    kind: "board",
    title: "Fallback",
  });
  host.activeId = crypto.randomUUID();
  await join();
  await wait(() => opened);
  assert.equal(opened, doc.descriptor.id);
});
test("voice signaling binds sender identity, requires both to opt in, and rejects old call epochs", async (t) => {
  const { host, guest, join } = await room(t);
  await join();
  const messages = [];
  host.on("voice-signal", (m) => messages.push(m));
  host.setVoice({ joined: true });
  await wait(
    () => guest.people?.find((p) => p.id === host.actor)?.voice?.joined,
  );
  guest.sendVoiceSignal(host.actor, {
    description: { type: "offer", sdp: "off" },
  });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(messages.length, 0);
  guest.setVoice({ joined: true });
  await wait(() => host.peers.get(guest.actor).voice.joined);
  const old = host.voice.epoch;
  guest.sendVoiceSignal(host.actor, {
    description: { type: "offer", sdp: "test" },
  });
  await wait(() => messages.length === 1);
  assert.equal(messages[0].from, guest.actor);
  host.setVoice({ joined: false });
  host.setVoice({ joined: true });
  await guest.channel.send({
    type: "voice-signal",
    from: crypto.randomUUID(),
    to: host.actor,
    epoch: guest.voice.epoch,
    targetEpoch: old,
    signal: { description: { type: "offer", sdp: "stale" } },
  });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(messages.length, 1);
});
test("duplicate actor cannot evict an already connected member", async (t) => {
  const { host, guest, join } = await room(t);
  await join();
  const duplicate = new Session({ actor: guest.actor });
  duplicate.on("fault", () => {});
  t.after(() => duplicate.stop());
  await duplicate.join({
    host: "127.0.0.1",
    port: host.listener.port,
    key: host.key,
    session: host.id,
  });
  await new Promise((r) => setTimeout(r, 160));
  assert.equal(host.peers.size, 1);
  assert.equal(guest.status, "connected");
});
test("fresh directional transport keys and sequence numbers reject replay", async (t) => {
  const key = T.token(),
    listener = await T.listen(key);
  let server;
  listener.server.on("channel", (c) => {
    server = c;
    c.on("fault", () => {});
    c.on("message", () => c.authenticated());
  });
  t.after(() => listener.close());
  const client = await T.dial("127.0.0.1", listener.port, key);
  client.on("fault", () => {});
  t.after(() => client.destroy());
  await client.send({ hello: true });
  await wait(() => server?.receiveSequence === 1);
  assert.notDeepEqual(client.sendKey, client.receiveKey);
  assert.deepEqual(client.sendKey, server.receiveKey);
  const replay = T.seal({ sequence: 0, body: { hello: true } }, client.sendKey);
  const closed = once(server, "close");
  client.socket.write(replay);
  await closed;
});
test("wrong invitation key never authenticates", async (t) => {
  const listener = await T.listen(T.token());
  let received = false;
  listener.server.on("channel", (c) => {
    c.on("fault", () => {});
    c.on("message", () => (received = true));
  });
  t.after(() => listener.close());
  const client = await T.dial("127.0.0.1", listener.port, T.token());
  client.on("fault", () => {});
  await assert.rejects(client.send({ hello: true }));
  assert.equal(received, false);
  client.destroy();
});
test("public addresses are excluded from LAN transport", async () => {
  for (const ip of ["8.8.8.8", "1.1.1.1", "2001:4860:4860::8888"])
    assert.equal(T.isPrivateAddress(ip), false);
  for (const ip of [
    "127.0.0.1",
    "10.0.0.2",
    "172.16.0.4",
    "192.168.1.4",
    "100.64.1.4",
    "::1",
    "::ffff:192.168.1.2",
    "fd00::123",
  ])
    assert.equal(T.isPrivateAddress(ip), true);
  await assert.rejects(T.dial("8.8.8.8", 1234, T.token()), /private LAN/);
});
test("microphone is opt-in, mute disables tracks, disconnect stops capture", async () => {
  const s = new Session();
  s.role = "host";
  s.status = "hosting";
  let captures = 0,
    stopped = 0;
  const track = {
      enabled: true,
      stop() {
        stopped++;
      },
    },
    voice = new RoomVoice(s, {
      navigator: {
        mediaDevices: {
          async getUserMedia() {
            captures++;
            return { getTracks: () => [track], getAudioTracks: () => [track] };
          },
        },
      },
      RTCPeerConnection: class {},
    });
  assert.equal(captures, 0);
  await voice.join();
  assert.equal(captures, 1);
  voice.mute();
  assert.equal(track.enabled, false);
  s.state("reconnecting");
  assert.equal(stopped, 1);
  assert.equal(voice.joined, false);
  voice.destroy();
});
test("canceling a pending microphone request stops a late stream", async () => {
  const s = new Session();
  s.role = "host";
  s.status = "hosting";
  let resolve,
    stops = 0;
  const v = new RoomVoice(s, {
    navigator: {
      mediaDevices: { getUserMedia: () => new Promise((r) => (resolve = r)) },
    },
    RTCPeerConnection: class {},
  });
  const pending = v.join();
  v.leave();
  resolve({
    getTracks: () => [
      {
        stop() {
          stops++;
        },
      },
    ],
  });
  await pending;
  assert.equal(stops, 1);
  assert.equal(v.joined, false);
  v.destroy();
});
test("normal room startup does not show a false voice-disconnection error", () => {
  const s = new Session(),
    v = new RoomVoice(s, {});
  s.state("connecting");
  s.state("connected");
  assert.equal(v.error, "");
  assert.equal(v.joined, false);
  v.destroy();
});
test("saved local document paths never travel to peers", async (t) => {
  const { host } = await room(t);
  const a = adapter();
  a.file = { path: "Private/Secret.md" };
  const doc = await host.addDocument(a, { kind: "board", title: "Study" });
  assert.ok(!JSON.stringify(host.wireDocument(doc)).includes("Secret"));
});
test("shared scenes exclude active webpage embeds", () => {
  const { SharedState } = require("../src/documents.js");
  const state = new SharedState("board");
  const e = {
    id: "shape",
    type: "rectangle",
    x: 0,
    y: 0,
    version: 1,
    versionNonce: 1,
  };
  state.apply({
    elements: [
      e,
      { ...e, id: "web", type: "embeddable" },
      { ...e, id: "iframe", type: "iframe" },
    ],
  });
  assert.deepEqual(
    state.snapshot().elements.map((e) => e.id),
    ["shape"],
  );
});
test("receive queue rejects a flood rather than keeping unbounded pending work", async () => {
  const { EventEmitter } = require("node:events");
  const s = new Session(),
    ch = new EventEmitter();
  ch.destroy = () => (ch.closed = true);
  s.receiveQueue(ch, async () => new Promise(() => {}));
  for (let i = 0; i < 129; i++) ch.emit("message", { type: "test" });
  assert.equal(ch.closed, true);
});
test("PDF integrity failures are rejected before a file is accepted", async (t) => {
  const { host, guest, join } = await room(t, { autoOpen: false });
  const bytes = Buffer.from("%PDF-fixture");
  const doc = await host.addDocument(
    adapter("pdf"),
    { kind: "pdf", title: "Integrity" },
    bytes,
  );
  await join();
  const ch = {};
  await guest.handle(
    {
      type: "asset-start",
      doc: doc.descriptor.id,
      size: bytes.length,
      hash: doc.descriptor.hash,
    },
    ch,
  );
  await guest.handle(
    {
      type: "asset",
      doc: doc.descriptor.id,
      offset: 0,
      data: Buffer.alloc(bytes.length).toString("base64"),
    },
    ch,
  );
  await assert.rejects(
    guest.handle({ type: "asset-end", doc: doc.descriptor.id }, ch),
    /integrity/,
  );
  assert.equal(guest.documents.get(doc.descriptor.id).asset, undefined);
});
