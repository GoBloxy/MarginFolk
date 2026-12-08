# Release validation — 2.3.3

Recorded 2026-12-08. This describes observed checks, not an independent audit or community-directory approval.

- 2.3.3 verification: 27 unit/network/storage/gesture/link tests pass. The PDF selection regression fails before the fix with an opaque theme selection rule and passes afterward in original, dark, and yellow modes. Native checks verify copied text, transparent text-layer glyphs, translucent selection, and preserved rendered canvas pixels. Foreground screenshots confirm readability.
- Feedback links and command registration are checked in the native app. Link tests verify fixed HTTPS GitHub destinations and version-only bug-form prefilling. No report is submitted by the test.

- Official Obsidian recommended ESLint configuration: passed with `--max-warnings 0`.
- Regression suite: 27 tests passed, including real loopback TCP rooms, unavailable-host recovery, overlapping retry prevention, authenticated key exchange, bad keys, replay rejection, duplicate actors, deferred ink/gesture cleanup, bounded queues, PDF integrity, automatic file opening, microphone lifecycle, and vault-adapter persistence/recovery/path validation.
- Reproduced the reported ink interruption in the native app: a long guest stroke was truncated to three points before the fix. With the fix, real host and guest gestures each retain over 60 points while a remote text edit arrives, and converge on the other peer.
- Native failure UI: an unavailable TCP port displays a persistent reason and the switch-to-host action returns to the saved local room. Self-invite validation leaves the host room running.
- Native Windows integration: two isolated vault windows running Obsidian **1.15.1** with Excalidraw **2.29.0**. Verified native Markdown drawing sharing and automatic opening, synchronized edits, WebRTC audio connection and received RTP packets using fake microphones, mute/unmute, leave/rejoin, disconnect cleanup, room reconnection, PDF auto-download/open, text layer, reading mode, shared ink, and invite replacement.
- The 1200 × 800 screenshots use generated fixture documents and fictional participant names. They contain no private study material or live room invitations. The expected Excalidraw raw-file compatibility notice is dismissed through its normal UI for capture; the compatibility limitation is disclosed in README.
- The native capture also exercises actual PDF text selection after removing CSS overrides, page-note text and ink, room-state reloading through the vault adapter, and user-triggered LAN-address selection. The runtime bundle is checked for Node filesystem imports and the CSS for the previously flagged patterns.
- Production bundle and clean ZIP: metadata/version match, required files present, no saved settings/history/test profiles, portable archive paths, round-trip ZIP asset checks, and SHA-256 checksums.
- Pinned npm dependencies: no known advisories after updating the development-only lint dependency chain. This does not audit application-provided PDF.js, Excalidraw, or undisclosed vulnerabilities.

Still needed: actual microphones across separate physical computers, physical Wacom/palm-rejection checks, restrictive LAN/VPN scenarios, macOS/Linux verification, and independent transport/content security review. These limits are disclosed in README, release notes, and SECURITY.
