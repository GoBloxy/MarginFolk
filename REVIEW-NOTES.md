# Review notes for 2.3.1

The community review for 2.3.0 was pending when its initial warnings were provided. This file explains the patch and the capabilities intentionally retained. It is not a claim that Obsidian has approved the plugin or that every later review check has completed.

## Changes made

- **Direct filesystem access:** runtime room persistence now uses the current vault's `DataAdapter`. The bundle no longer imports Node's filesystem module. Paths are relative to the plugin folder; room/document identifiers and traversal are checked. Existing room JSON remains readable. A complete staging snapshot allows recovery from an interrupted write, and corrupt files are preserved if recovery is impossible. Node filesystem access in development/build scripts does not ship as runtime plugin code.
- **CSS:** removed `!important` overrides by increasing the selectors' local scope, and replaced the `:has` loading-background selector with a mode-specific page background. Native text selection, ink, and sidebar layout are checked in Obsidian.
- **Build provenance:** the release workflow requests narrowly scoped OIDC/attestation permissions and creates GitHub artifact attestations for the JavaScript, CSS, manifest, and manual-install ZIP. Verify an asset using `gh attestation verify PATH -R GoBloxy/MarginFolk`.
- **Screenshots:** five 1200 × 800 PNGs show actual application states with original sample content and fictional participants. Voice uses simulated microphones during capture. These are not generated UI mockups.

## Capabilities retained and why

- **Network-interface lookup:** `os.networkInterfaces()` supplies LAN addresses for invitations. It is called when the user opens the invitation section or refreshes its addresses, not during normal PDF reading or every sidebar render. Interface labels stay local. Only the chosen network address is placed in the invitation. There is no hostname/user-info lookup, device fingerprinting, telemetry, or external reporting of the interface list.
- **Vault file enumeration:** Obsidian's `vault.getFiles()` supplies the PDF/drawing chooser and identifies annotation sidecars when files/folders are renamed. It does not automatically share all files. Sharing requires the user to select a document.
- **Clipboard:** the plugin writes the chosen invite only when **Copy reusable invite** is clicked. It does not read the clipboard.
- **Additional release files:** the ZIP supports manual installation/LocalSend before directory approval; the checksum file supports download verification. Obsidian installs only `main.js`, `manifest.json`, and `styles.css`. The extra-file finding is informational and these convenience downloads are intentionally retained.

Warnings and recommendations should be assessed on their actual behavior. We do not hide APIs or remove useful controls just to evade a scanner. See README, PRIVACY, SECURITY, and VALIDATION for the complete scope and remaining limitations.
