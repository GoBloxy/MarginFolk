# Privacy

Marginfolk has no analytics, advertising, accounts, AI service, transcription, audio recording, or telemetry. No plugin-specific cloud service is contacted. This document covers Marginfolk; Obsidian, Excalidraw, and any sync software have their own behavior and policies.

PDF reading, ink, notes, exports, and room history are local to the current vault. PDF rendering loads the application-provided PDF.js implementation. Export uses bundled `pdf-lib`.

When a room is hosted or joined, devices connect directly using LAN TCP. The host exchanges the selected shared scenes/PDF bytes, annotations, chat, names, actor identifiers, room presence, and voice connection information with room members. WebRTC sends opted-in microphone audio directly between participating devices. There are no configured external STUN/TURN or signaling services. Network addresses are visible to peers. Automatic room reconnection is optional and may create LAN traffic on startup; it never enables the microphone automatically.

Stored data includes settings and saved invitation keys in `data.json`, room chat/snapshots in `together-state`, received documents in `Study Together/Shared`, and PDF annotation sidecars/exported copies. The plugin does not encrypt these files at rest. Backups or sync tools may copy them. Original vault file paths are not sent as room document paths, but shared scene content may include links or references you placed in the drawing.

Use **Leave voice** or disconnect the room to stop microphone capture. Disabling the plugin closes its network connections and audio capture. To remove local history, first close Obsidian and back up anything needed, then remove the plugin's configuration files and any received documents/sidecars you no longer want. Removing this plugin does not delete copies held by friends. Replacing an invitation revokes future connections using the old key; it cannot recall shared information.

Report privacy or security concerns through [GitHub private vulnerability reporting](https://github.com/GoBloxy/MarginFolk/security/advisories/new). If it is unavailable, open an issue asking for a private contact without posting the vulnerability, invitation, document, or personal data. See [SECURITY.md](SECURITY.md).
