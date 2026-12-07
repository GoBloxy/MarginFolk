# Releasing Marginfolk

The repository is https://github.com/GoBloxy/MarginFolk. [SUBMISSION.md](SUBMISSION.md) holds the prepared listing fields and directory steps. [SECURITY.md](SECURITY.md) records the threat model and remaining hardware/security checks. Do not promise directory acceptance or imply an independent security audit.

## Release procedure

1. Update `package.json`, `package-lock.json`, `manifest.json`, `versions.json`, CHANGELOG, and release notes together. Keep the tested minimum app version honest. Run `npm ci`, `npm run lint`, `npm test`, `npm run build`, and `npm run check:release`.
2. Run the native fixture-vault test for runtime changes. Test real devices/networks where possible and document gaps. Review the staged file list for keys, private files, generated profiles, or unrelated code.
3. Commit and push the source to `main`; wait for CI. Tag the exact source commit using the version string without a `v` prefix, e.g. `2.3.1`, then push the tag.
4. The release workflow rebuilds from the tag, checks metadata and artifacts, creates GitHub provenance attestations, and publishes individual `main.js`, `manifest.json`, and `styles.css` attachments plus the clean installation ZIP and checksums. It fails if a release already exists, rather than silently replacing published artifacts. Verify a downloaded asset with `gh attestation verify FILE -R GoBloxy/MarginFolk`.
5. In the community directory, request a release/review check if it has not been detected. Address errors with a new versioned release. Never edit assets under a previously published version to hide a change.

Obsidian installs the three individual assets, so the ZIP alone is insufficient. The release tag must match the manifest version. The `build` command also produces a root `main.js` to support normal build verification; it is generated and ignored by Git.

## Human checks before broad promotion

- Real microphones on separate computers; opt-in, mute, playback, permissions denial, device unplug/replug, and disconnect cleanup.
- Restrictive Wi-Fi, host/guest restart, initially empty room, multiple shared files, native Excalidraw `.md` drawings, background/deferred tabs, and interrupted PDF downloads.
- Compatibility on each advertised OS. Windows is the native test environment currently recorded; macOS/Linux support is not yet verified. Mobile is unsupported.
- Independent security review of the room protocol, content handling, and microphone lifecycle. Invitation identity/access controls and internet relays are future work.

The official release/submission instructions are linked in SUBMISSION.md. Directory policies can change; re-check them before a new submission.
