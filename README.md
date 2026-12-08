![Marginfolk](assets/logo.png)

# Marginfolk

Read, write in the margins, and study together in Obsidian desktop. Marginfolk combines a PDF reader with handwriting tools and private LAN study rooms for shared Excalidraw drawings, PDFs, chat, and live voice.

[**Add to Obsidian**](https://community.obsidian.md/plugins/marginfolk) · [Download a release](https://github.com/GoBloxy/MarginFolk/releases/latest) · [Report a problem](https://github.com/GoBloxy/MarginFolk/issues) · [Feature roadmap](ROADMAP.md)

**Public beta.** The current native integration tests cover Windows and simulated audio in two fixture vaults. Physical microphones across two computers, macOS, Linux, and a security audit remain to be verified. The community listing links to installation; it does not represent an independent security audit.

## See it in action

[![Watch the 39-second Marginfolk demo: real PDF annotations and a shared study room](assets/launch/poster.jpg)](https://github.com/GoBloxy/MarginFolk/raw/refs/heads/main/docs/launch/marginfolk-launch-with-music.mp4)

**[Watch or download the launch demo](https://github.com/GoBloxy/MarginFolk/raw/refs/heads/main/docs/launch/marginfolk-launch-with-music.mp4).** Recorded in real Obsidian desktop windows using original sample documents. Animated titles were made with Rive, with an original instrumental score added for the launch. The voice demonstration uses test microphones and demo participants. On-screen captions also make the demo readable when muted. [Silent version](https://github.com/GoBloxy/MarginFolk/raw/refs/heads/main/docs/launch/marginfolk-launch.mp4) · [Video details and Rive source](docs/launch/README.md).

## Features

- Original, dark, and warm yellow PDF modes, continuous scrolling, smooth zoom, and selectable PDF text.
- Pen-pressure support through Pointer Events, highlighter, eraser, text notes, undo/redo, and a temporary laser pointer.
- Expandable writing space beside individual pages and annotated PDF export.
- Saved LAN study rooms with shared files, drawing edits, cursors, and persistent chat.
- Automatic opening of the host's shared drawing or PDF after joining, including drawings stored as Excalidraw `.md` files. Transient editor-loading failures are retried.
- Live voice with explicit microphone opt-in, mute, speaker controls, volume, and leave/rejoin. Voice is not recorded or transcribed.
- Invitation replacement to disconnect members and invalidate old invitations.

## Screenshots

Warm yellow reading with the ink tools and study room visible:

![Warm yellow PDF with highlighter and study room controls](assets/screenshots/01-pdf-yellow.png)

<details>
<summary>Dark reading, page notes, selectable text, and a shared drawing</summary>

Dark PDF reading:

![Dark PDF reading mode](assets/screenshots/02-pdf-dark.png)

Writing space beside a specific PDF page:

![Expanded page notes with typed text and ink](assets/screenshots/03-page-notes.png)

Native PDF text selection:

![A selected PDF passage in Select text mode](assets/screenshots/04-selectable-text.png)

Shared Excalidraw, chat, and opted-in voice with demo participants:

![Shared drawing with room chat and voice controls](assets/screenshots/05-shared-drawing-voice.png)

</details>

## Install

Requires **Obsidian desktop 1.15.1+**. Install and enable the separate [Excalidraw plugin](https://github.com/zsviczian/obsidian-excalidraw-plugin) on both devices for drawings. PDF tools work without it. Node.js is only needed for development.

Open the [Marginfolk community listing](https://community.obsidian.md/plugins/marginfolk) and choose **Add to Obsidian**, then install and enable the plugin. You can also search for **Marginfolk** in Obsidian's community plugins browser.

For manual installation:

1. Download `marginfolk-2.3.3.zip` from [Releases](https://github.com/GoBloxy/MarginFolk/releases).
2. Close Obsidian. Extract the `marginfolk` folder into `YOUR-VAULT/.obsidian/plugins/` (or your configured vault configuration directory).
3. Start Obsidian and enable **Marginfolk** under **Settings → Community plugins**. You must allow community plugins in that vault.

The plugin folder must contain `main.js`, `manifest.json`, and `styles.css` directly. Keep `data.json` and `together-state/` when updating an existing installation. Never send those personal files to friends. Release ZIPs contain program files and documentation only.

**Update both computers to 2.3.2 or later before testing shared handwriting.** After a manual update, disable Marginfolk in Community plugins, wait a couple of seconds, and enable it again. Update the separate Excalidraw plugin on both computers too. Disable the older private PDF Ink Studio plugin if it is still installed.

## Use it

Open a PDF through **Open in Marginfolk**, or use the pen ribbon icon. Choose **Select text** to copy text; choose **Pen** to write. Scanned PDFs require OCR before text can be selected; OCR is not included. The laser fades without becoming a saved annotation. See [PDF controls](PDF-READER.md).

For a study room:

1. Choose one person to host. On their computer, open **Study Together** and their saved room. It should say **Your saved room is online**. If they are currently joining another room, disconnect first; after a failed join, **Host my saved room instead** also returns to hosting. Only the guest joins an invitation.
2. On the host, select **Share current**, **Share any file**, or **New board**. Open **Add a friend · reusable invite**, use **Refresh LAN addresses**, and select the host's current Wi-Fi/LAN address. Copy that fresh invite and send it privately to your friend.
3. The guest pastes it into **Add a friend from an invite → Save friend & connect**. The host's selected shared file opens after synchronization. Each person can navigate independently afterward. Do not have both people join each other's invitations: that can leave both waiting for a host. You cannot join your own room's invite.
4. Each person clicks **Join voice** and allows microphone access. Use headphones to reduce echo. Closing a drawing or the sidebar keeps the room connected. Disconnecting the room stops capture; reconnecting never automatically restarts the microphone.

The host must stay online. Both devices must be directly reachable over the same LAN; isolated guest Wi-Fi or firewalls can block connections. There is no public internet relay. Directly reachable private VPN addresses may work but are not comprehensively tested. Marginfolk does not change firewall settings.

### If a room keeps reconnecting

Read the connection message and **Room address** in the sidebar. The address and port must match the host's freshly copied invite. Wi-Fi addresses can change, and an old port may no longer have a room listening on it. The same Wi-Fi name does not guarantee that router client/AP isolation permits devices to communicate.

On a Linux host, check the actual listening port and firewall status. **39927 below is only an example: replace it with the port in the fresh invite.**

```sh
ss -ltnp 'sport = :39927'
sudo ufw status verbose
```

The first command should show a listener on the LAN address or `0.0.0.0`. If it prints only the headings, nothing is listening on that port: open the correct host room and copy its current invite before changing firewall rules.

If the listener exists and UFW is blocking it, allow that room's TCP port from the trusted guest's address. **Replace both the sample guest address and sample room port with your actual values.**

```sh
sudo ufw allow proto tcp from 192.168.1.20 to any port 39927
```

A list of allowed ports applies to those listed ports; it does not open every room port. Use the firewall tool actually installed on the host; some distributions use firewalld instead of UFW. See the [Ubuntu UFW guide](https://ubuntu.com/server/docs/how-to/security/firewalls/) and [detailed connection checks](CONNECTION-HELP.md). Once the endpoint is reachable, choose **Retry connection** or let automatic reconnection run. You can also switch which computer hosts and share that computer's fresh invite.

### If shared pen strokes stop or get cut short

Update and reload Marginfolk on **both computers**. Version **2.3.2** fixes incoming Excalidraw scene updates interrupting a local pen/drag gesture. Updates are reconciled after the complete local stroke finishes. This fixes the shared-ink interruption; it does not bypass an unreachable host or a blocked port.

## Reports, suggestions, and support

Open **Help & feedback** in the PDF reader or Study Together sidebar, use Marginfolk's settings, or search the command palette for **Report a bug**, **Suggest a feature**, or **Star on GitHub**.

- Bugs and feature requests use GitHub **issues**, with separate forms. Reports prefill only the public Marginfolk version; you review the details and submit them yourself. No files, invitations, chat, logs, or recordings are attached automatically. GitHub reports are public, so redact private information.
- Code changes use **pull requests**, ideally linked to the relevant issue and backed by regression checks. Contributors can use the included PR template.
- **Star on GitHub** opens the repository, where you can leave a star yourself. There is no in-app rating collector or automatic review prompt.

## Privacy, network use, and limits

Marginfolk is free, requires no accounts, and contains no advertisements, analytics, AI requests, payment service, or auto-updater. PDF reading is local. Rooms use direct TCP connections to invited LAN devices, with WebRTC connections for opted-in audio. No external signaling, STUN, TURN, or cloud voice service is configured. Saved room reconnection can start LAN connections on Obsidian startup; this can be disabled in the sidebar. The microphone stays off until explicitly enabled.

Plugin-owned files remain in the current vault: annotations and exported copies, received files in `Study Together/Shared`, and local settings/history in the plugin's configuration folder. Saved invitation keys, chat, and snapshots are **not encrypted at rest**. Participants see your display name and network address. The separate Excalidraw plugin may use its own external resources under its own settings.

Room persistence uses Obsidian's vault adapter. LAN interface addresses are inspected locally when you open the invitation section or refresh its choices; they are used to build a reachable invitation, not to identify your OS account. The file chooser lists vault files and shares only documents you select. **Copy reusable invite** writes the invite to the clipboard; the plugin does not read the clipboard. See [review notes](REVIEW-NOTES.md) for explanations of these capabilities.

Invitations grant room read/write access. There are no verified accounts, per-file permissions, or read-only guests. Use only with trusted friends. The transport is authenticated and encrypted, but has not had an independent security audit and does not provide forward secrecy for document/chat traffic. See [SECURITY.md](SECURITY.md) and [PRIVACY.md](PRIVACY.md) before sharing sensitive content.

Limits: host plus seven friends, 64 shared files, PDFs under 100 MB each with a 256 MB total per room, and bounded message/annotation sizes. Drawings synchronize as Excalidraw scenes; arbitrary Markdown notes and prose outside the drawing scene do not co-edit. Webpage/iframe embeds are excluded from shared scenes.

Received drawings currently use local `.excalidraw` scene files, which Excalidraw opens in compatibility mode. Full Markdown-container features belong to the host's original drawing; the shared scene supports editing and synchronization.

## Migrating from the private PDF Ink Studio build

Marginfolk uses the new plugin ID `marginfolk`. Disable **PDF Ink Studio** before enabling it; the two builds reuse compatible view and room identifiers and should not run together.

With Obsidian closed, copy `data.json` and `together-state/` from the old `pdf-ink-studio` plugin folder into the new `marginfolk` folder if you want to keep private settings, saved invitations, and room snapshots. Keep a backup first. Do not move or delete your PDFs, drawings, annotations, or `Study Together` folder. Existing 2.2 room invitations remain compatible; 2.1 peers need updating. Command hotkeys may need reassignment because the plugin ID changed.

## Troubleshooting and development

- Drawing missing: enable Excalidraw on both devices, then use **Open** beside the shared file. Check the Obsidian notice for the reported failure.
- PDF selection covers the letters: update to **2.3.3+**. Selection now uses a translucent tint while keeping the original PDF text readable under theme selection styles. Selecting/copying does not save an annotation; use **Highlighter** for a saved highlight.
- No voice: each participant must click **Join voice**. Check microphone permissions, device selection, network isolation, and private-network firewall access. Leave/rejoin voice after changing devices. Use **Enable voice playback** if autoplay is blocked.
- Friend offline: verify their address, invitation, matching plugin version, and that the host is running. Replaced invitations stop working.
- Room stays disconnected: the sidebar now keeps the last failure and the target address/port visible. Use **Retry connection** after checking a fresh invite. One person hosts; if both people are waiting to reconnect, one can choose **Host my saved room instead**. See [connection checks](CONNECTION-HELP.md).
- Shared ink stops after a few points: update both computers to **2.3.2+**. Incoming drawing snapshots are now deferred during a local pen/drag gesture so they cannot interrupt the active stroke.

Run `npm ci`, `npm run lint`, `npm test`, `npm run build`, and `npm run check:release`. Build output is `main.js` and `dist/marginfolk/`. [CONTRIBUTING.md](CONTRIBUTING.md) explains native app tests. [SUBMISSION.md](SUBMISSION.md) contains ready-to-use directory listing material; [RELEASING.md](RELEASING.md) describes the release procedure. Feature priorities are in [ROADMAP.md](ROADMAP.md).

MIT licensed. PDF export uses `pdf-lib`; its licenses and bundled dependency notices are retained in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt) and the built JavaScript. PDF rendering uses Obsidian's provided PDF.js loader. Excalidraw is a separate dependency, not bundled code. Marginfolk is independently maintained by [GoBloxy](https://github.com/GoBloxy) and is not an official Obsidian product.

If Marginfolk helps your study sessions, a GitHub star helps other people discover it. Bug reports, feature suggestions, and contributions are welcome.
