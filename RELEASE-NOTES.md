# Marginfolk 2.3.1 — review improvements

This patch addresses the initial community review findings and adds an upload-ready screenshot pack.

- Saved-room persistence now uses Obsidian's vault adapter, with compatible JSON and interrupted-write recovery. The runtime no longer imports Node's filesystem module.
- Removed CSS `!important` overrides and `:has`, while verifying native text selection, ink, page notes, and sidebar layout.
- LAN addresses are inspected only when the user opens or refreshes invitations. File-picker and write-only clipboard behavior is documented in REVIEW-NOTES.md.
- Release artifacts now receive signed GitHub build-provenance attestations.
- Added five real 1200 × 800 screenshots: yellow reading, dark reading, page notes, selectable text, and shared drawing/voice/chat.

Requires Obsidian desktop 1.15.1+. Enable the separate Excalidraw plugin on both devices for drawings. Install `marginfolk-2.3.1.zip` manually until the community directory accepts the plugin. The individual JavaScript, manifest, and CSS attachments are also provided for directory installation. ZIP/checksum convenience downloads are intentionally retained; Obsidian downloads only the three plugin files.

Use with trusted friends on a directly reachable LAN. No accounts, cloud relay, telemetry, or recording. Saved invitation keys/history are not encrypted at rest. The protocol has not had an independent security audit. Native Windows fixture-vault tests use simulated audio; real microphones on separate computers and non-Windows platforms remain to be verified.

Private-build users: disable PDF Ink Studio before enabling Marginfolk and read the migration instructions in README before copying private settings. Existing 2.2 room protocol/invitations remain compatible; 2.1 peers need updating.
