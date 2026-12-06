# Marginfolk 2.3.0 — public beta

First public release of Marginfolk, previously developed privately as PDF Ink Studio/Together.

- Local PDF reader with original/dark/yellow modes, continuous scrolling, smooth zoom, selectable text, ink, highlighter, eraser, text notes, per-page writing space, and a fading laser.
- Saved LAN rooms for shared PDFs, Excalidraw drawings, cursors, chat, and live voice.
- Automatic opening of the selected shared drawing/PDF after joining, with editor-readiness retries.
- Microphone opt-in, mute, speaker controls, volume, cleanup on disconnect, and explicit rejoin after reconnect.
- New Marginfolk branding, searchable settings, public source, privacy/security documentation, and release checks.

Requires Obsidian desktop 1.15.1+. Enable the separate Excalidraw plugin on both devices for drawings. Install `marginfolk-2.3.0.zip` manually until the community directory accepts the plugin. The individual JavaScript, manifest, and CSS attachments are also provided for directory installation.

Use with trusted friends on a directly reachable LAN. No accounts, cloud relay, telemetry, or recording. Saved invitation keys/history are not encrypted at rest. The protocol has not had an independent security audit. Native Windows fixture-vault tests use simulated audio; real microphones on separate computers and non-Windows platforms remain to be verified.

Private-build users: disable PDF Ink Studio before enabling Marginfolk and read the migration instructions in README before copying private settings. Existing 2.2 room protocol/invitations remain compatible; 2.1 peers need updating.
