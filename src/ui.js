"use strict";
const { ItemView, FuzzySuggestModal } = require("obsidian");
const { addresses } = require("./session.js");
const { colorFor } = require("./adapters.js");
const { appendFeedback } = require("./feedback.js");
const VIEW = "pdf-ink-together-sidebar";
function el(parent, tag, text = "", cls = "") {
  const node = parent.ownerDocument.createElement(tag);
  node.textContent = text;
  if (cls) node.className = cls;
  parent.appendChild(node);
  return node;
}
function button(parent, text, fn, primary = false) {
  const node = el(parent, "button", text, primary ? "mod-cta" : "");
  node.type = "button";
  node.addEventListener("click", () =>
    Promise.resolve()
      .then(fn)
      .catch((error) =>
        parent.dispatchEvent(
          new parent.ownerDocument.defaultView.CustomEvent("pit-error", {
            bubbles: true,
            detail: error,
          }),
        ),
      ),
  );
  return node;
}
class FilePicker extends FuzzySuggestModal {
  constructor(plugin) {
    super(plugin.app);
    this.plugin = plugin;
    this.setPlaceholder("Share any PDF or Excalidraw drawing…");
  }
  getItems() {
    return this.app.vault
      .getFiles()
      .filter(
        (f) =>
          f.extension.toLowerCase() === "pdf" ||
          this.plugin.excalidraw()?.isExcalidrawFile(f),
      );
  }
  getItemText(file) {
    return file.path;
  }
  onChooseItem(file) {
    this.plugin.shareFile(file).catch(this.plugin.showError);
  }
}
class TogetherSidebar extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.invite = "";
  }
  getViewType() {
    return VIEW;
  }
  getDisplayText() {
    return "Together · chat & files";
  }
  getIcon() {
    return "users";
  }
  async onOpen() {
    this.contentEl.replaceChildren();
    this.contentEl.classList.add("pit-sidebar");
    this.controls = el(this.contentEl, "div", "", "pit-sidebar-controls");
    const chat = el(this.contentEl, "section", "", "pit-chat");
    el(chat, "h3", "Room chat");
    this.messages = el(chat, "div", "", "pit-chat-messages");
    this.messages.setAttribute("role", "log");
    this.messages.setAttribute("aria-live", "polite");
    const composer = el(chat, "div", "", "pit-composer");
    this.input = el(composer, "textarea");
    this.input.rows = 2;
    this.input.maxLength = 4000;
    this.input.placeholder = "Message your friend…";
    this.input.setAttribute("aria-label", "Chat message");
    const send = () => {
      const s = this.plugin.session;
      if (s && !s.stopped && this.input.value.trim()) {
        s.sendChat(this.input.value);
        this.input.value = "";
        this.renderChat();
      }
    };
    this.send = button(composer, "Send", send, true);
    this.input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        send();
      }
    });
    this.error = (event) => this.plugin.showError(event.detail);
    this.contentEl.addEventListener("pit-error", this.error);
    this.update = (part) => {
      if (part === "voice") {
        this.renderVoice();
        return;
      }
      if (part === "connection") {
        this.renderConnection();
        return;
      }
      if (part !== "chat") this.renderControls();
      this.renderChat();
    };
    this.plugin.onTogetherChange.add(this.update);
    this.update();
  }
  async onClose() {
    this.plugin.onTogetherChange.delete(this.update);
    this.contentEl.removeEventListener("pit-error", this.error);
  }
  setInvite(text) {
    this.invite = text;
    this.renderControls();
  }
  renderControls() {
    const root = this.controls,
      p = this.plugin,
      s = p.session;
    root.replaceChildren();
    this.voicePanel = null;
    this.connectionPanel = null;
    el(root, "h2", "Study Together");
    const name = el(root, "input");
    name.type = "text";
    name.maxLength = 40;
    name.value = p.settings.togetherName || "";
    name.placeholder = "Your name";
    name.setAttribute("aria-label", "Your display name");
    name.addEventListener("change", () => p.setName(name.value));
    if (s && !s.stopped) {
      this.connectionPanel = el(root, "section", "", "pit-connection");
      this.renderConnection();
      const people = s.role === "host" ? s.presenceList() : s.people || [];
      const row = el(root, "div", "", "pit-people");
      for (const person of people) {
        const chip = el(
          row,
          "span",
          person.name + (person.id === s.actor ? " (you)" : ""),
          "pit-person",
        );
        chip.style.setProperty("--pit-peer", colorFor(person.id));
      }
      this.voicePanel = el(root, "section", "", "pit-card pit-voice");
      this.renderVoice();
      const docs = el(root, "section", "", "pit-card");
      el(docs, "h3", "Shared files");
      if (!s.documents.size)
        el(
          docs,
          "p",
          "Add a drawing or PDF. Closing its tab will keep this room connected.",
          "pit-muted",
        );
      for (const doc of s.documents.values()) {
        const item = el(docs, "div", "", "pit-file-row");
        const label = el(item, "div");
        el(label, "strong", doc.descriptor.title);
        el(
          label,
          "small",
          `${doc.descriptor.kind === "pdf" ? "PDF" : "Excalidraw"} · ${doc.adapter ? "open" : "saved"}`,
        );
        button(item, "Open", async () => {
          const a = await s.openDocument(doc.descriptor.id);
          if (a) await p.app.workspace.revealLeaf(a.view.leaf);
        });
      }
      const actions = el(docs, "div", "", "pit-actions");
      button(actions, "Share any file", () => new FilePicker(p).open(), true);
      button(actions, "Share current", () => p.shareCurrent());
      button(actions, "New board", () => p.startBoard(false));
      button(actions, "Project plan", () => p.startBoard(true));
      if (s.role === "host") {
        const invite = el(root, "details", "", "pit-card");
        el(invite, "summary", "Add a friend · reusable invite");
        const select = el(invite, "select");
        select.setAttribute("aria-label", "Room connection address");
        const savedAddress = p.settings.togetherAddress;
        const initial = el(
          select,
          "option",
          savedAddress || "Open this section to find LAN addresses",
        );
        initial.value = savedAddress || "";
        const field = el(invite, "textarea", "", "pit-invite");
        field.readOnly = true;
        field.rows = 3;
        field.setAttribute("aria-label", "Reusable friend invite");
        const refresh = () => {
          if (!select.value) {
            field.value = "";
            return;
          }
          field.value = s.getInvite(select.value);
          if (p.settings.togetherAddress !== select.value) {
            p.settings.togetherAddress = select.value;
            p.saveSettings();
          }
        };
        let foundAddresses = false;
        const findAddresses = () => {
          // Local adapter names/IPs are inspected only when the user opens invites.
          const ips = addresses();
          if (!ips.length)
            ips.push({ address: "127.0.0.1", name: "This computer only" });
          select.replaceChildren();
          for (const ip of ips) {
            const option = el(select, "option", `${ip.address} · ${ip.name}`);
            option.value = ip.address;
          }
          if (savedAddress && ips.some((ip) => ip.address === savedAddress))
            select.value = savedAddress;
          foundAddresses = true;
          refresh();
        };
        invite.addEventListener("toggle", () => {
          if (invite.open && !foundAddresses) findAddresses();
        });
        button(invite, "Refresh LAN addresses", findAddresses);
        select.addEventListener("change", refresh);
        refresh();
        button(invite, "Copy reusable invite", async () => {
          if (!foundAddresses) findAddresses();
          await root.ownerDocument.defaultView.navigator.clipboard.writeText(
            field.value,
          );
          p.showNotice(
            "Invite copied. Your friend only needs to save it once.",
          );
        });
        button(invite, "Replace invite and disconnect everyone", () =>
          p.rotateInvite(),
        );
        el(
          invite,
          "p",
          "Friends are remembered after they join. This room and invite survive closing files and restarting Obsidian.",
          "pit-muted",
        );
        const known = [...s.knownFriends.values()];
        if (known.length)
          el(
            invite,
            "p",
            "Saved friends: " + known.map((f) => f.name).join(", "),
            "pit-muted",
          );
      }
      button(root, s.role === "host" ? "Pause room" : "Disconnect", () =>
        p.endSession(),
      );
    } else {
      const row = el(root, "div", "", "pit-actions");
      button(row, "Open my saved room", () => p.ensureRoom(), true);
      button(row, "Share any file", () => new FilePicker(p).open());
    }
    const saved = p.settings.togetherFriends || [];
    if (saved.length) {
      const friends = el(root, "details", "", "pit-card");
      el(friends, "summary", `Saved friend connections (${saved.length})`);
      if (!s || s.stopped) friends.open = true;
      for (const friend of saved) {
        const row = el(friends, "div", "", "pit-friend-row");
        el(row, "strong", friend.name || "Study friend");
        const address = el(row, "input");
        address.value = friend.host;
        address.placeholder = "Friend’s IP address";
        address.setAttribute(
          "aria-label",
          `Address for ${friend.name || "friend"}`,
        );
        button(row, "Connect", () => p.connectFriend(friend, address.value));
      }
      el(
        friends,
        "p",
        "If Wi-Fi assigns a new IP, update the address above. Your saved invitation stays the same.",
        "pit-muted",
      );
    }
    const join = el(root, "details", "", "pit-card");
    el(join, "summary", "Add a friend from an invite");
    join.open = !!this.invite;
    const field = el(join, "textarea", "", "pit-invite");
    field.rows = 3;
    field.placeholder = "Paste your friend’s invite once";
    field.setAttribute("aria-label", "Friend invite");
    field.value = this.invite;
    field.addEventListener("input", () => {
      this.invite = field.value;
    });
    button(
      join,
      "Save friend & connect",
      async () => {
        await p.joinSession(field.value);
        this.invite = "";
      },
      true,
    );
    const auto = el(root, "label", "", "pit-auto");
    const check = el(auto, "input");
    check.type = "checkbox";
    check.checked = p.settings.togetherAutoResume !== false;
    el(auto, "span", "Reconnect automatically when Obsidian starts");
    check.addEventListener("change", () => {
      p.settings.togetherAutoResume = check.checked;
      p.saveSettings();
    });
    appendFeedback(root, p.manifest.version);
  }
  renderConnection() {
    const root = this.connectionPanel,
      p = this.plugin,
      s = p.session;
    if (!root || !s || s.stopped) return;
    root.replaceChildren();
    const status =
      s.role === "host"
        ? s.peers.size
          ? "Friends connected"
          : "Your saved room is online"
        : s.status === "connected"
          ? `Connected to ${s.hostName || "your friend"}`
          : s.connectionError
            ? "Room not connected · retrying automatically"
            : "Connecting to your friend's room…";
    el(root, "p", status, "pit-session-state");
    if (s.role !== "guest" || s.status === "connected") return;
    const card = el(root, "div", "", "pit-card pit-connection-error");
    card.setAttribute("role", "status");
    el(
      card,
      "strong",
      s.connectionError?.message || "Opening the room connection…",
    );
    el(
      card,
      "small",
      `Room address: ${s.details.host}:${s.details.port}`,
      "pit-connection-address",
    );
    if (s.connectionError) el(card, "p", s.connectionError.hint, "pit-muted");
    el(
      card,
      "p",
      "One person hosts; the other joins. If both computers say reconnecting, one person needs to open their saved room.",
      "pit-muted",
    );
    const actions = el(card, "div", "", "pit-actions"),
      retry = button(actions, "Retry connection", () => s.reconnect(), true);
    retry.disabled =
      !!s.connectionPending || !!(s.channel && !s.channel.closed);
    button(actions, "Host my saved room instead", async () => {
      await p.endSession(false);
      await p.ensureRoom();
    });
  }
  renderChat() {
    const s = this.plugin.session,
      nearBottom =
        this.messages.scrollHeight -
          this.messages.scrollTop -
          this.messages.clientHeight <
        60;
    this.messages.replaceChildren();
    for (const m of s?.chat || []) {
      const row = el(this.messages, "article", "", "pit-chat-message");
      row.classList.toggle("pit-mine", m.actor === s.actor);
      el(row, "strong", m.actor === s.actor ? "You" : m.name);
      const time = new Date(m.time).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
      el(row, "small", time + (m.pending ? " · queued" : ""));
      el(row, "p", m.text);
    }
    if (!s?.chat.length)
      el(
        this.messages,
        "p",
        "Messages stay with this saved study room. Enter sends; Shift+Enter adds a line.",
        "pit-muted",
      );
    this.input.disabled = !s || s.stopped;
    this.send.disabled = this.input.disabled;
    if (nearBottom) this.messages.scrollTop = this.messages.scrollHeight;
  }
  renderVoice() {
    const root = this.voicePanel,
      v = this.plugin.voice,
      s = this.plugin.session;
    if (!root || !v || !s) return;
    root.replaceChildren();
    el(root, "h3", "Room voice");
    const status = el(
      root,
      "p",
      v.state === "requesting"
        ? "Waiting for microphone permission…"
        : v.joined
          ? v.muted
            ? "Microphone muted"
            : "Microphone on"
          : "Microphone off",
      "pit-voice-status",
    );
    status.setAttribute("aria-live", "polite");
    const actions = el(root, "div", "", "pit-actions");
    if (!v.joined) {
      const join = button(
        actions,
        v.state === "requesting" ? "Cancel microphone request" : "Join voice",
        () => (v.state === "requesting" ? v.leave() : v.join()),
        true,
      );
      join.disabled = !["hosting", "connected"].includes(s.status);
    } else {
      const mic = button(
        actions,
        v.muted ? "Unmute microphone" : "Mute microphone",
        () => v.mute(),
      );
      mic.setAttribute("aria-pressed", String(v.muted));
      const speakers = button(
        actions,
        v.deafened ? "Enable speakers" : "Mute speakers",
        () => v.deafen(),
      );
      speakers.setAttribute("aria-pressed", String(v.deafened));
      button(actions, "Leave voice", () => v.leave());
      const label = el(root, "label", "Voice volume", "pit-voice-volume"),
        slider = el(label, "input");
      slider.type = "range";
      slider.min = "0";
      slider.max = "100";
      slider.value = String(v.volume * 100);
      slider.setAttribute("aria-label", "Voice volume");
      slider.addEventListener("input", () =>
        v.setVolume(Number(slider.value) / 100),
      );
    }
    const people = (
      s.role === "host" ? s.presenceList() : s.people || []
    ).filter((p) => p.voice?.joined);
    for (const person of people) {
      const c = v.connections.get(person.id);
      el(
        root,
        "div",
        `${person.name}${person.id === s.actor ? " (you)" : ""} · ${person.voice.muted ? "muted" : person.id === s.actor ? "in voice" : c?.status || "in voice"}`,
        "pit-voice-person",
      );
    }
    if ([...v.connections.values()].some((c) => c.blocked))
      button(root, "Enable voice playback", () => v.resumeAudio(), true);
    if (v.error) el(root, "p", v.error, "pit-voice-error");
    if (!v.joined)
      el(
        root,
        "small",
        "Live audio with friends on the same LAN. Each person clicks Join voice. Audio is not recorded.",
      );
  }
}
module.exports = { TogetherSidebar, FilePicker, VIEW };
