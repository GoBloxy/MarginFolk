# Marginfolk 2.3.2 — shared ink and connection fixes

Fixes a shared Excalidraw stroke being cut short when a remote scene update arrives while the pen is still down. Local ink and drag gestures now finish before deferred scene updates are reconciled.

- Keep failed-room connection reasons and the target host/port visible, with **Retry connection** and **Host my saved room instead** controls.
- Avoid overlapping connection attempts and preserve an existing handshake while it completes.
- Reject a self-invite without closing the user's host room, retain handshake failures, and time out a stalled initial synchronization.
- Add connection troubleshooting documentation and regression coverage for real drawing gestures.

Validation: 26 unit/network/storage/gesture tests, strict official Obsidian lint, and native Windows tests with two Obsidian 1.15.1 vault windows and Excalidraw 2.29.0. Before the fix, the native long guest stroke was truncated to three points; afterward both host and guest gestures retain over 60 points while a concurrent remote edit arrives. Native PDF/ink/notes, auto-open/reconnect, and simulated WebRTC audio checks also pass.

Install from the [community listing](https://community.obsidian.md/plugins/marginfolk) or the clean `marginfolk-2.3.2.zip` attachment. Update both computers and reload the plugin. Program files can be replaced while retaining private `data.json` and `together-state/`; do not share those personal files with friends.

Requires Obsidian desktop 1.15.1+. Drawings require the separate Excalidraw plugin. Rooms need a directly reachable LAN/private VPN connection; the plugin cannot make a stale address, closed port, isolated Wi-Fi client, or blocked network endpoint reachable. See [connection checks](https://github.com/GoBloxy/MarginFolk/blob/main/CONNECTION-HELP.md).

Voice is opt-in and not recorded. The native audio tests use simulated microphones on one Windows computer. Physical microphones across separate machines, tablet hardware, macOS/Linux execution, and an independent security audit remain to be verified. Saved invitation keys and history are not encrypted at rest. Use rooms with trusted friends.
