# Changelog

## 2.3.3 — readable PDF selection and feedback links

- Keep PDF selection translucent and its invisible text layer transparent when themes set an opaque global selection color. The PDF remains readable in original, dark, and yellow modes.
- Add bug-report, feature-suggestion, and GitHub-star links to the reader/sidebar, settings, and command palette. Reports are reviewed and submitted by the user; private content is not collected.
- Document the issue/PR workflow and add a pull-request template.

## 2.3.2 — continuous shared ink and connection diagnostics

- Preserve an active Excalidraw pen/drag gesture while remote edits and the writer's own echoed patches arrive. Reconcile deferred updates after the complete stroke commits.
- Keep connection failures and the target host/port visible, with retry and switch-to-host controls. Preserve form focus across repeated attempts and avoid overlapping connection attempts.
- Prevent joining your own saved room's invitation, retain handshake failures, and bound a stalled initial room synchronization.
- Add real host and guest freehand regression gestures to native testing, including a concurrent remote edit, plus unavailable-host recovery and connection/gesture lifecycle tests.

## 2.3.1 — review improvements and screenshot pack

- Replace direct Node filesystem persistence with vault-adapter storage, preserving the existing saved-room format and adding interrupted-write recovery.
- Remove CSS `!important` overrides and `:has`; verify native text selection, notes, ink, and sidebar layout.
- Inspect LAN addresses only when the invitation UI is opened/refreshed, and document the retained LAN, file-picker, and clipboard capabilities.
- Generate signed GitHub build attestations for the release assets.
- Add five real 1200 × 800 application screenshots with original study examples.

## 2.3.0 — Marginfolk public beta

- Introduce the Marginfolk name, generated logo, public source repository, and release documentation.
- Use plugin ID `marginfolk` while retaining compatible room protocol and view identifiers from the private build.
- Add searchable declarative settings, improve timer ownership and audio-element styling, and prepare official Obsidian lint/build checks.
- Include CI and release automation, clear privacy/network disclosures, issue templates, and submission material.
- Preserve live LAN room voice, microphone opt-in/cleanup, automatic shared-drawing/PDF opening, synchronized ink, reading modes, zoom, pressure support, and laser tools from private version 2.2.0.

The earlier PDF Ink Studio/Together builds were private prototypes. This is the first public Marginfolk release. See README and SECURITY for current limitations.
