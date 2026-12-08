# Marginfolk 2.3.3 — readable PDF selection and feedback

Fixes PDF text selection becoming an opaque block when an Obsidian theme overrides the selection color. The PDF now remains readable under a translucent selection in original, dark, and yellow modes; copying text still works.

- Add **Help & feedback** to the PDF reader and Study Together sidebar.
- Add **Report a bug**, **Suggest a feature**, and **Star on GitHub** to settings and the command palette.
- Reports and suggestions open GitHub forms for the user to review and submit. Only the public plugin version is prefilled in reports. Private files, chat, logs, invitations, and recordings are not attached automatically.
- Document bugs/ideas as issues and implementation changes as pull requests, with a PR template.

Validation: 27 regression tests, strict official Obsidian lint, native Windows app checks, and visual selection checks in all three reading modes under a deliberately opaque theme rule. Existing shared ink, room reconnection, PDF notes, and simulated audio checks are retained. Physical tablet, separate-machine microphone, and macOS/Linux execution checks remain outstanding.

Install from the [Obsidian listing](https://community.obsidian.md/plugins/marginfolk) or `marginfolk-2.3.3.zip`. Reload the plugin after updating. Keep existing private `data.json` and `together-state/` files; send clean release program files to friends.

Requires Obsidian desktop 1.15.1+. Shared drawings require Excalidraw. Rooms need directly reachable LAN/private VPN peers; no public internet relay is included. See README, PRIVACY, and SECURITY for network behavior and known limits.
