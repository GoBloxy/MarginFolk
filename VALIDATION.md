# Release validation — 2.3.1

Recorded 2026-12-07. This describes observed checks, not an independent audit or community-directory approval.

- Official Obsidian recommended ESLint configuration: passed with `--max-warnings 0`.
- Regression suite: 21 tests passed, including real loopback TCP rooms, authenticated key exchange, bad keys, replay rejection, duplicate actors, bounded queues, PDF integrity, automatic file opening, microphone lifecycle, and vault-adapter persistence/recovery/path validation.
- Native Windows integration: two isolated vault windows running Obsidian **1.15.1** with Excalidraw **2.29.0**. Verified native Markdown drawing sharing and automatic opening, synchronized edits, WebRTC audio connection and received RTP packets using fake microphones, mute/unmute, leave/rejoin, disconnect cleanup, room reconnection, PDF auto-download/open, text layer, reading mode, shared ink, and invite replacement.
- The 1200 × 800 screenshots use generated fixture documents and fictional participant names. They contain no private study material or live room invitations. The expected Excalidraw raw-file compatibility notice is dismissed through its normal UI for capture; the compatibility limitation is disclosed in README.
- The native capture also exercises actual PDF text selection after removing CSS overrides, page-note text and ink, room-state reloading through the vault adapter, and user-triggered LAN-address selection. The runtime bundle is checked for Node filesystem imports and the CSS for the previously flagged patterns.
- Production bundle and clean ZIP: metadata/version match, required files present, no saved settings/history/test profiles, portable archive paths, round-trip ZIP asset checks, and SHA-256 checksums.
- Pinned npm dependencies: no known advisories after updating the development-only lint dependency chain. This does not audit application-provided PDF.js, Excalidraw, or undisclosed vulnerabilities.

Still needed: actual microphones across separate physical computers, physical Wacom/palm-rejection checks, restrictive LAN/VPN scenarios, macOS/Linux verification, and independent transport/content security review. These limits are disclosed in README, release notes, and SECURITY.
