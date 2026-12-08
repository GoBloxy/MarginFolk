# Privacy

Marginfolk has no analytics, advertising, accounts, AI service, transcription, audio recording, or telemetry. No plugin-specific cloud service is contacted. This document covers Marginfolk; Obsidian, Excalidraw, and any sync software have their own behavior and policies.

PDF reading, ink, notes, exports, and room history are local to the current vault. PDF rendering loads the application-provided PDF.js implementation. Export uses bundled `pdf-lib`.

Help and feedback links open GitHub in your browser only when selected. Bug-report links prefill the public Marginfolk version; you review and submit the issue yourself. No documents, room invitations, chat, error logs, microphone recordings, or device identifiers are attached automatically. GitHub's website has its own privacy policy and requires an account to submit issues or leave stars.

When a room is hosted or joined, devices connect directly using LAN TCP. The host exchanges the selected shared scenes/PDF bytes, annotations, chat, names, actor identifiers, room presence, and voice connection information with room members. WebRTC sends opted-in microphone audio directly between participating devices. There are no configured external STUN/TURN or signaling services. Network addresses are visible to peers. Automatic room reconnection is optional and may create LAN traffic on startup; it never enables the microphone automatically.

Stored data includes settings and saved invitation keys in `data.json`, room chat/snapshots in `together-state`, received documents in `Study Together/Shared`, and PDF annotation sidecars/exported copies. The plugin does not encrypt these files at rest. Backups or sync tools may copy them. Original vault file paths are not sent as room document paths, but shared scene content may include links or references you placed in the drawing.

As of 2.3.1, room storage uses the current vault's adapter and relative plugin paths. Opening or refreshing the invitation section locally lists LAN interfaces to find an address friends can reach; interface labels are not shared. The plugin does not query your OS username or hostname. File enumeration supports choosing documents and maintaining sidecars after renames; it does not automatically share all files. Clipboard access is write-only and occurs when you click the invite-copy button.

Use **Leave voice** or disconnect the room to stop microphone capture. Disabling the plugin closes its network connections and audio capture. To remove local history, first close Obsidian and back up anything needed, then remove the plugin's configuration files and any received documents/sidecars you no longer want. Removing this plugin does not delete copies held by friends. Replacing an invitation revokes future connections using the old key; it cannot recall shared information.

Report privacy or security concerns through [GitHub private vulnerability reporting](https://github.com/GoBloxy/MarginFolk/security/advisories/new). If it is unavailable, open an issue asking for a private contact without posting the vulnerability, invitation, document, or personal data. See [SECURITY.md](SECURITY.md).
