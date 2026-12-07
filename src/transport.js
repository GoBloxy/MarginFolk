"use strict";
const timers = require("node:timers");
const net = require("node:net"),
  dns = require("node:dns/promises"),
  crypto = require("node:crypto");
const { EventEmitter } = require("node:events");
const VERSION = 3,
  MAX_FRAME = 32 * 1024 * 1024,
  MAX_QUEUED = 64 * 1024 * 1024;
function token() {
  return crypto.randomBytes(32).toString("base64url");
}
function keyBytes(key) {
  if (typeof key !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(key))
    throw new Error("Invalid invite key. Copy the complete invite.");
  const bytes = Buffer.from(key, "base64url");
  if (bytes.length !== 32) throw new Error("Invalid invite key.");
  return bytes;
}
function frame(body) {
  const header = Buffer.alloc(4);
  header.writeUInt32BE(body.length);
  return Buffer.concat([header, body]);
}
function seal(value, key) {
  const iv = crypto.randomBytes(12),
    cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  if (body.length + 28 > MAX_FRAME)
    throw new Error("This drawing exceeds the 32 MB sharing packet limit.");
  return frame(Buffer.concat([iv, cipher.getAuthTag(), body]));
}
function unseal(body, key) {
  if (body.length < 28) throw new Error("Invalid encrypted frame.");
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    body.subarray(0, 12),
  );
  decipher.setAuthTag(body.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([
      decipher.update(body.subarray(28)),
      decipher.final(),
    ]).toString("utf8"),
  );
}
function isPrivateAddress(address) {
  address = String(address || "")
    .toLowerCase()
    .split("%")[0];
  if (address.startsWith("::ffff:")) address = address.slice(7);
  if (net.isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 10 ||
      a === 127 ||
      (a === 192 && b === 168) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  return (
    net.isIPv6(address) &&
    (address === "::1" || /^f[cd]/.test(address) || /^fe[89ab]/.test(address))
  );
}
function proof(key, label, serverNonce, clientNonce) {
  return crypto
    .createHmac("sha256", key)
    .update(`PDF-Ink-Together-v3/${label}\0${serverNonce}\0${clientNonce}`)
    .digest("base64url");
}
function equal(a, b) {
  return (
    typeof a === "string" &&
    typeof b === "string" &&
    Buffer.byteLength(a) === Buffer.byteLength(b) &&
    crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
class SecureChannel extends EventEmitter {
  constructor(socket, key, server = false) {
    super();
    this.socket = socket;
    this.key = keyBytes(key);
    this.server = server;
    this.buffer = Buffer.alloc(0);
    this.queue = Promise.resolve();
    this.queued = 0;
    this.closed = false;
    this.sendSequence = 0;
    this.receiveSequence = 0;
    this.ready = new Promise((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });
    this.ready.catch(() => {});
    socket.setNoDelay(true);
    socket.setKeepAlive(true, 10000);
    socket.on("data", (data) => {
      try {
        this.buffer = this.buffer.length
          ? Buffer.concat([this.buffer, data])
          : data;
        while (!this.closed && this.buffer.length >= 4) {
          const length = this.buffer.readUInt32BE(0),
            limit = this.receiveKey ? MAX_FRAME : 2048;
          if (length < 1 || length > limit)
            throw new Error(
              "Invalid packet size or incompatible plugin version. Update Marginfolk on both computers.",
            );
          if (this.buffer.length < length + 4) break;
          const body = this.buffer.subarray(4, length + 4);
          this.buffer = this.buffer.subarray(length + 4);
          if (!this.receiveKey)
            this.handshake(JSON.parse(body.toString("utf8")));
          else {
            const message = unseal(body, this.receiveKey);
            if (message.sequence !== this.receiveSequence++)
              throw new Error("Rejected a replayed or out-of-order packet.");
            this.emit("message", message.body);
          }
        }
      } catch (error) {
        this.lastError = error;
        this.emit("fault", error);
        this.destroy();
      }
    });
    socket.on("error", (error) => {
      this.lastError = error;
      this.emit("fault", error);
    });
    socket.on("close", () => {
      timers.clearTimeout(this.authTimer);
      this.closed = true;
      this.buffer = Buffer.alloc(0);
      this.rejectReady(
        this.lastError ||
          new Error(
            "Room connection closed. Check the invite and plugin versions.",
          ),
      );
      this.emit("close");
    });
    this.authTimer = timers.setTimeout(() => {
      this.lastError = new Error("The room handshake timed out.");
      this.destroy();
    }, 12000);
    this.authTimer.unref?.();
    if (server) {
      this.serverNonce = token();
      this.plain({
        type: "challenge",
        version: VERSION,
        nonce: this.serverNonce,
      });
    }
  }
  plain(value) {
    this.socket.write(frame(Buffer.from(JSON.stringify(value))));
  }
  handshake(m) {
    if (m.version !== VERSION)
      throw new Error("Update Marginfolk on both computers to connect.");
    if (!this.server && !this.serverNonce && m.type === "challenge") {
      keyBytes(m.nonce);
      this.serverNonce = m.nonce;
      this.clientNonce = token();
      this.plain({
        type: "proof",
        version: VERSION,
        nonce: this.clientNonce,
        proof: proof(this.key, "client", this.serverNonce, this.clientNonce),
      });
      return;
    }
    if (this.server && m.type === "proof") {
      keyBytes(m.nonce);
      this.clientNonce = m.nonce;
      if (
        !equal(
          m.proof,
          proof(this.key, "client", this.serverNonce, this.clientNonce),
        )
      )
        throw new Error("Invite authentication failed.");
      this.plain({
        type: "ready",
        version: VERSION,
        proof: proof(this.key, "server", this.serverNonce, this.clientNonce),
      });
      this.derive();
      return;
    }
    if (
      !this.server &&
      this.clientNonce &&
      m.type === "ready" &&
      equal(
        m.proof,
        proof(this.key, "server", this.serverNonce, this.clientNonce),
      )
    ) {
      this.derive();
      return;
    }
    throw new Error("Invalid room handshake.");
  }
  derive() {
    const salt = Buffer.concat([
        keyBytes(this.serverNonce),
        keyBytes(this.clientNonce),
      ]),
      derive = (direction) =>
        Buffer.from(
          crypto.hkdfSync(
            "sha256",
            this.key,
            salt,
            `PDF-Ink-Together-v3/${direction}`,
            32,
          ),
        );
    this.sendKey = derive(
      this.server ? "server-to-client" : "client-to-server",
    );
    this.receiveKey = derive(
      this.server ? "client-to-server" : "server-to-client",
    );
    this.key.fill(0);
    this.resolveReady();
  }
  authenticated() {
    timers.clearTimeout(this.authTimer);
  }
  send(value) {
    if (this.closed) return Promise.reject(new Error("Connection closed."));
    let bytes;
    try {
      bytes = Buffer.byteLength(JSON.stringify(value)) + 96;
      if (bytes > MAX_FRAME)
        throw new Error("This drawing exceeds the 32 MB sharing packet limit.");
    } catch (error) {
      return Promise.reject(error);
    }
    this.queued += bytes;
    if (this.queued > MAX_QUEUED) {
      this.queued -= bytes;
      this.destroy();
      return Promise.reject(
        new Error("Connection is too slow. Rejoin to resume."),
      );
    }
    const task = this.queue
      .then(async () => {
        await this.ready;
        if (this.closed) throw new Error("Connection closed.");
        const packet = seal(
          { sequence: this.sendSequence++, body: value },
          this.sendKey,
        );
        await new Promise((resolve, reject) =>
          this.socket.write(packet, (error) =>
            error ? reject(error) : resolve(),
          ),
        );
      })
      .finally(() => {
        this.queued -= bytes;
      });
    this.queue = task.catch(() => {});
    return task;
  }
  destroy() {
    timers.clearTimeout(this.authTimer);
    this.closed = true;
    this.rejectReady(
      this.lastError ||
        new Error(
          "Room connection closed. Check the invite and plugin versions.",
        ),
    );
    this.key?.fill(0);
    this.sendKey?.fill(0);
    this.receiveKey?.fill(0);
    this.socket.destroy();
  }
}
async function listen(key, port = 0, bind = "0.0.0.0") {
  keyBytes(key);
  const sockets = new Set(),
    attempts = new Map();
  const server = net.createServer((socket) => {
    const address = socket.remoteAddress,
      now = Date.now();
    for (const [ip, value] of attempts)
      if (now - value.since > 60000) attempts.delete(ip);
    const count = attempts.get(address) || { since: now, count: 0 };
    count.count++;
    if (attempts.size < 256 || attempts.has(address))
      attempts.set(address, count);
    if (!isPrivateAddress(address) || sockets.size >= 7 || count.count > 30) {
      socket.destroy();
      return;
    }
    const channel = new SecureChannel(socket, key, true);
    sockets.add(channel);
    channel.on("close", () => sockets.delete(channel));
    server.emit("channel", channel);
  });
  await new Promise((resolve, reject) => {
    const failed = (error) => {
      server.close(() => {});
      reject(error);
    };
    server.once("error", failed);
    server.listen(port, bind, () => {
      server.off("error", failed);
      resolve();
    });
  });
  server.on("error", () => {});
  return {
    server,
    port: server.address().port,
    close() {
      for (const ch of sockets) ch.destroy();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
async function dial(host, port, key) {
  keyBytes(key);
  if (
    typeof host !== "string" ||
    !host ||
    host.length > 253 ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  )
    throw new Error("Invalid host address.");
  const resolved = net.isIP(host)
    ? [{ address: host, family: net.isIP(host) }]
    : await dns.lookup(host, { all: true });
  const address = resolved.find((a) => isPrivateAddress(a.address));
  if (!address)
    throw new Error(
      "Together currently supports private LAN or VPN addresses. Public internet rooms are not supported.",
    );
  const socket = net.createConnection({
    host: address.address,
    family: address.family,
    port,
  });
  try {
    await new Promise((resolve, reject) => {
      const timer = timers.setTimeout(() => {
        socket.destroy();
        reject(
          Object.assign(
            new Error(
              "Cannot reach your friend's room. Check its address, port, and network access.",
            ),
            { code: "ETIMEDOUT" },
          ),
        );
      }, 6500);
      const failed = (error) => {
        timers.clearTimeout(timer);
        reject(error);
      };
      socket.once("error", failed);
      socket.once("connect", () => {
        timers.clearTimeout(timer);
        socket.off("error", failed);
        resolve();
      });
    });
    return new SecureChannel(socket, key);
  } catch (error) {
    socket.destroy();
    throw error;
  }
}
function invite(host, port, key, session) {
  const url = new URL("obsidian://pdf-ink-together");
  for (const [k, v] of Object.entries({ host, port, key, session }))
    url.searchParams.set(k, String(v));
  return url.toString();
}
function parseInvite(text) {
  let url;
  try {
    url = new URL(text.trim());
  } catch (_) {
    throw new Error("Paste the complete Together invite link.");
  }
  if (url.protocol !== "obsidian:" || url.hostname !== "pdf-ink-together")
    throw new Error("This is not a Together invite.");
  const key = url.searchParams.get("key");
  keyBytes(key || "");
  const host = url.searchParams.get("host"),
    port = Number(url.searchParams.get("port")),
    session = url.searchParams.get("session");
  if (
    !host ||
    host.length > 253 ||
    /[\s/\\]/.test(host) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  )
    throw new Error("The invite address is invalid.");
  if (!/^[a-f0-9-]{36}$/.test(session || ""))
    throw new Error("The invite session is invalid.");
  return { host, port, key, session };
}
module.exports = {
  SecureChannel,
  listen,
  dial,
  invite,
  parseInvite,
  token,
  VERSION,
  seal,
  unseal,
  keyBytes,
  MAX_FRAME,
  isPrivateAddress,
};
