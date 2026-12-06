"use strict";
const { EventEmitter } = require("node:events");

// Signaling uses the authenticated room. Audio stays on WebRTC connections;
// no public STUN/TURN server, recording, or automatic microphone acquisition.
class RoomVoice extends EventEmitter {
  constructor(session, env = window) {
    super();
    this.session = session;
    this.env = env;
    this.connections = new Map();
    this.joined = false;
    this.muted = false;
    this.deafened = false;
    this.volume = 1;
    this.state = "off";
    this.generation = 0;
    this.onPeers = () => this.reconcile();
    this.onSignal = (m) => this.receive(m);
    this.onState = () => {
      if (!["hosting", "connected"].includes(session.status)) {
        const active = this.joined || this.state === "requesting";
        this.leave(
          active
            ? "Voice stopped when the room disconnected. Click Join voice after reconnecting."
            : "",
        );
      }
    };
    session.on("peers", this.onPeers);
    session.on("voice-signal", this.onSignal);
    session.on("state", this.onState);
  }
  changed() {
    this.emit("change");
  }
  participants() {
    return this.session.role === "host"
      ? this.session.presenceList()
      : this.session.people || [];
  }
  async join() {
    if (this.joined || this.state === "requesting") return;
    if (!["hosting", "connected"].includes(this.session.status))
      throw new Error("Connect to the study room before joining voice.");
    if (
      !this.env.navigator?.mediaDevices?.getUserMedia ||
      !this.env.RTCPeerConnection
    )
      throw new Error(
        "Voice needs microphone and WebRTC support in Obsidian desktop.",
      );
    const generation = ++this.generation;
    this.state = "requesting";
    this.error = "";
    this.changed();
    try {
      const stream = await this.env.navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      if (generation !== this.generation || this.session.stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      if (!stream.getAudioTracks().length) {
        stream.getTracks().forEach((t) => t.stop());
        throw new Error("The selected microphone has no audio track.");
      }
      this.stream = stream;
      this.joined = true;
      this.muted = false;
      this.state = "joined";
      for (const track of stream.getAudioTracks())
        track.onended = () =>
          this.leave(
            "Microphone disconnected. Check your device and join voice again.",
          );
      this.session.setVoice({ joined: true, muted: false });
      this.reconcile();
      this.changed();
    } catch (error) {
      if (generation !== this.generation) return;
      this.leave();
      this.state = "off";
      this.error =
        error.name === "NotAllowedError"
          ? "Microphone access was denied. Allow Obsidian in Windows microphone privacy settings, then try again."
          : error.message;
      this.changed();
      throw new Error(this.error);
    }
  }
  mute() {
    if (!this.joined) return;
    this.muted = !this.muted;
    for (const t of this.stream.getAudioTracks()) t.enabled = !this.muted;
    this.session.setVoice({ joined: true, muted: this.muted });
    this.changed();
  }
  deafen() {
    this.deafened = !this.deafened;
    for (const c of this.connections.values())
      if (c.audio) c.audio.muted = this.deafened;
    this.changed();
  }
  setVolume(value) {
    this.volume = Math.max(0, Math.min(1, Number(value) || 0));
    for (const c of this.connections.values())
      if (c.audio) c.audio.volume = this.volume;
  }
  async resumeAudio() {
    for (const c of this.connections.values()) if (c.audio) await this.play(c);
    this.changed();
  }
  async play(c) {
    try {
      await c.audio.play();
      c.blocked = false;
    } catch (_) {
      c.blocked = true;
    }
  }
  closePeer(id) {
    const c = this.connections.get(id);
    if (!c) return;
    this.connections.delete(id);
    c.pc.ontrack = c.pc.onicecandidate = c.pc.onconnectionstatechange = null;
    c.pc.close();
    if (c.audio) {
      c.audio.pause();
      c.audio.srcObject = null;
      c.audio.remove();
    }
  }
  leave(message = "") {
    ++this.generation;
    if (this.stream) {
      for (const t of this.stream.getTracks()) {
        t.onended = null;
        t.stop();
      }
      this.stream = null;
    }
    const wasJoined = this.joined;
    this.joined = false;
    this.state = "off";
    this.error = message;
    for (const id of [...this.connections.keys()]) this.closePeer(id);
    if (wasJoined) this.session.setVoice({ joined: false, muted: false });
    this.changed();
  }
  destroy() {
    this.leave();
    this.session.off("peers", this.onPeers);
    this.session.off("voice-signal", this.onSignal);
    this.session.off("state", this.onState);
    this.removeAllListeners();
  }
  reconcile() {
    if (!this.joined) return;
    const peers = this.participants().filter(
      (p) => p.id !== this.session.actor && p.voice?.joined,
    );
    const fingerprint = peers
      .map((p) => p.id + ":" + p.voice.muted)
      .sort()
      .join("|");
    const ids = new Set(peers.map((p) => p.id));
    for (const id of this.connections.keys())
      if (!ids.has(id)) this.closePeer(id);
    for (const p of peers)
      if (!this.connections.has(p.id)) {
        const c = this.createPeer(p.id);
        if (this.session.actor < p.id)
          this.enqueue(c, async () => {
            await c.pc.setLocalDescription(await c.pc.createOffer());
            this.signal(p.id, {
              description: {
                type: c.pc.localDescription.type,
                sdp: c.pc.localDescription.sdp,
              },
            });
          });
      }
    if (this.participantFingerprint !== fingerprint) {
      this.participantFingerprint = fingerprint;
      this.changed();
    }
  }
  createPeer(id) {
    if (this.connections.has(id)) return this.connections.get(id);
    const pc = new this.env.RTCPeerConnection({
      iceServers: [],
      iceTransportPolicy: "all",
    });
    const c = {
      id,
      pc,
      queue: Promise.resolve(),
      candidates: [],
      blocked: false,
      status: "connecting",
    };
    this.connections.set(id, c);
    for (const track of this.stream.getAudioTracks())
      pc.addTrack(track, this.stream);
    pc.onicecandidate = (e) => {
      if (e.candidate) this.signal(id, { candidate: e.candidate.toJSON() });
    };
    pc.ontrack = (e) => {
      if (!this.joined || this.connections.get(id) !== c) return;
      if (!c.audio) {
        c.audio = this.env.document.createElement("audio");
        c.audio.autoplay = true;
        c.audio.muted = this.deafened;
        c.audio.volume = this.volume;
        c.audio.setAttribute("aria-hidden", "true");
        c.audio.classList.add("pit-voice-audio");
        this.env.document.body.appendChild(c.audio);
      }
      c.audio.srcObject = e.streams[0] || new this.env.MediaStream([e.track]);
      this.play(c).then(() => this.changed());
    };
    pc.onconnectionstatechange = () => {
      if (this.connections.get(id) !== c) return;
      c.status = pc.connectionState;
      if (c.status === "failed")
        this.error =
          "Voice could not connect. Check that both devices are on the same LAN and allow Obsidian through the private-network firewall; leave and rejoin voice to retry.";
      this.changed();
    };
    return c;
  }
  enqueue(c, work) {
    c.queue = c.queue
      .then(() => {
        if (this.joined && this.connections.get(c.id) === c) return work();
      })
      .catch((error) => {
        if (this.connections.get(c.id) === c) {
          c.status = "failed";
          this.error = `Voice connection: ${error.message}`;
          this.changed();
        }
      });
    return c.queue;
  }
  signal(to, signal) {
    if (this.joined) this.session.sendVoiceSignal(to, signal);
  }
  receive(message) {
    if (!this.joined) return;
    const peer = this.participants().find(
      (p) => p.id === message.from && p.voice?.joined,
    );
    if (!peer) return;
    const c = this.createPeer(peer.id),
      signal = message.signal;
    this.enqueue(c, async () => {
      if (signal.description) {
        const description = signal.description;
        if (description.type === "offer" && this.session.actor < peer.id)
          return;
        if (
          description.type === "answer" &&
          c.pc.signalingState !== "have-local-offer"
        )
          return;
        await c.pc.setRemoteDescription(description);
        for (const candidate of c.candidates.splice(0))
          await c.pc.addIceCandidate(candidate);
        if (description.type === "offer") {
          await c.pc.setLocalDescription(await c.pc.createAnswer());
          this.signal(peer.id, {
            description: {
              type: c.pc.localDescription.type,
              sdp: c.pc.localDescription.sdp,
            },
          });
        }
      } else if (signal.candidate) {
        if (c.pc.remoteDescription)
          await c.pc.addIceCandidate(signal.candidate);
        else if (c.candidates.length < 128) c.candidates.push(signal.candidate);
      }
    });
  }
}
module.exports = { RoomVoice };
