# Security and privacy — Marginfolk 2.3.1

Report vulnerabilities privately through [GitHub security advisories](https://github.com/GoBloxy/MarginFolk/security/advisories/new). If unavailable, request a private contact in an issue without posting exploit details, invitations, or private documents. Supported public version: 2.3.x. Private prototype versions are superseded by the public release.

This is a desktop beta for trusted friends on a private LAN. It has not had an independent security audit. Do not use it for public, anonymous rooms or expose its port through a router.

## What this build does

- A room invite contains a random 256-bit bearer key. A fresh challenge and HMAC proof authenticate each TCP connection. HKDF derives separate AES-256-GCM keys for each direction of each connection; sequence numbers reject repeated or reordered encrypted messages. Use matching releases; private 2.2 builds share this protocol, while 2.1 builds are incompatible.
- Voice signaling travels through that room connection. WebRTC carries audio directly between participating devices using its built-in encrypted media transport. No external STUN, TURN, voice service, account, AI service, or analytics is configured by this plugin.
- Joining a room does not acquire a microphone. Each person must click **Join voice**. Mute disables outgoing audio tracks. Leaving voice, losing the room connection, microphone disconnection, and disabling the plugin stop capture and close media connections. Reconnecting a room leaves the microphone off.
- Voice is live only: this build contains no audio recorder, transcription, or audio-file storage. Friends can still record audio themselves outside this plugin.
- The listener accepts private LAN/loopback/VPN source addresses. Outgoing TCP connections resolve and check the destination before connecting. Limits bound peers (host plus seven friends), message size, pending queues, documents, and simultaneous PDF transfers. These reduce abuse; they do not make the app resistant to every denial-of-service attack.
- PDF downloads are checked against the shared descriptor's SHA-256 digest. Local vault paths are not included in document messages. Incoming Excalidraw webpage/iframe elements are excluded from shared scenes so auto-opening a drawing does not activate those embeds.
- **Replace invite and disconnect everyone** changes the room key and closes existing members' connections. Old invitations can no longer authenticate. Already received documents and chat cannot be recalled.

## Remaining risks and boundaries

1. **An invite grants read/write room access.** There are no individual accounts, verified identities, host approval queue, per-file permissions, or read-only guests. Names can be chosen freely. Anyone with the invite can join and modify shared content. A duplicate currently connected actor ID is rejected, but this is not identity verification. The host controls signaling; no independent fingerprint comparison verifies audio peers.
2. **Secrets and study content are stored locally without plugin-level encryption.** Saved invitations are in the plugin's `data.json`; chat and document snapshots are in `together-state`. Received documents are in `Study Together/Shared`. Your normal backups or sync tools may include these. Protect your device and vault. Never upload these files to a public repository or send your installed plugin directory with its personal data to a friend.
3. **The TCP protocol has no forward secrecy.** It uses a shared invite secret, not a reviewed end-to-end identity system. If that secret and recorded room traffic are obtained, historical document/chat traffic may be decrypted. Rotate a leaked invite. Everyone who already knows the old invite retains previously downloaded content.
4. **Only share with people you trust.** A member can send misleading text, harmful links, malformed PDFs/images, large content, or intentional edits. Integrity checks establish byte consistency, not whether a document is safe. Keep Obsidian, Excalidraw, and your OS updated. The original Excalidraw plugin may access its own external resources under its own settings.
5. **Community plugins have broad desktop privileges.** This plugin uses Node networking, cryptography, and local LAN-interface discovery. Runtime file persistence uses Obsidian's vault adapter rather than importing Node's filesystem module. It is not an OS sandbox. Review source and install updates from the publisher you trust.
6. **LAN access can still be blocked.** Guest Wi-Fi isolation, firewalls, and different subnets can prevent TCP or WebRTC audio. There is no cloud relay or automatic firewall configuration. A private VPN may work when its addresses are directly reachable; it has not been verified across all VPNs or networks.

## Checks performed

Automated tests exercise real loopback TCP rooms, bad keys, replay rejection, duplicate actors, signal sender binding, stale voice calls, automatic drawing/PDF opening, retries, and microphone lifecycle. An isolated Obsidian app test uses two fixture vaults, Excalidraw, and simulated audio devices; it does not capture the owner's microphone. This is not a physical two-computer, Wacom, network penetration, or independent cryptographic audit.

The dependency audit reported no known advisories for the pinned npm dependencies on 2026-12-06. This does not audit Obsidian's own PDF renderer, Excalidraw, or undisclosed vulnerabilities.

Before a broad public release, get an independent review of the transport and file-handling code and run a real two-computer microphone/network test. Publish a private vulnerability-report contact in this document when choosing your public maintainer identity.

References: [WebRTC security architecture](https://www.rfc-editor.org/rfc/rfc8827), [microphone permissions](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia), [Obsidian plugin security](https://help.obsidian.md/plugin-security).
