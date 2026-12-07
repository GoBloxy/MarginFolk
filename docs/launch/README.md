# Marginfolk launch demo

[Watch or download the 39-second demo with music](marginfolk-launch-with-music.mp4). A [silent version](marginfolk-launch.mp4) is also available.

Real Obsidian 1.15.1 footage with Marginfolk 2.3.1 and the separate Excalidraw 2.29.0 plugin. The video shows:

- Original, dark, and warm yellow PDF modes.
- Pen strokes and highlighting, followed by native PDF text selection.
- Typed and ink notes beside a particular page.
- A fading laser pointer, zooming, and continuous scrolling.
- Joining a room and automatically opening the shared drawing, receiving an edit and chat.
- Explicit voice opt-in and microphone mute controls.

The two fixture vaults ran on one Windows computer. Alex and Sam are demo participants, and the voice connection uses simulated microphones. No conversation or real microphone was recorded. This is a desktop beta with directly reachable LAN rooms; the demo does not establish support for physical tablets or audio across separate computers.

All study text and drawings are original sample content. The clip contains no personal vault documents, invitation keys, or private network addresses. Captions are rendered into the picture. The music version adds an original synthesized instrumental score; it does not contain recorded conversation. [SRT captions](marginfolk-launch.srt) and [X post copy](X-post.txt) accompany it.

## Rive source

The [rive](rive/) folder is an editable RML project for Rive CLI, verified and rendered with version 1.9.2. It contains the animated branding, chapter titles, and closing card. It is a CLI source project, not a Rive web-editor revision. From that folder:

```sh
rive . --verify
rive inspect . --summary
rive .
```

Native Obsidian footage was composited into the center with FFmpeg. The output is H.264 MP4, 1920 × 1080, 30 fps. Media and motion source live in documentation so they are not copied into the plugin installation bundle.

The RML and Marginfolk branding follow the repository's MIT license. The embedded Inter font is under the [SIL Open Font License](rive/assets/OFL.txt). The [original score and synthesis source](audio/README.md) also follow the repository's MIT license. No external music recordings, soundfonts, or stock footage are used.
