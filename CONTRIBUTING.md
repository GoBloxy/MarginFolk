# Contributing

Use [bug issues](https://github.com/GoBloxy/MarginFolk/issues/new?template=bug.yml) for reproducible problems and [feature issues](https://github.com/GoBloxy/MarginFolk/issues/new?template=feature.yml) for workflow suggestions. Search existing issues first. Use pull requests for implementation changes, referencing an issue when one exists. Explain the result and relevant validation in the PR template; no separate issue is required for a small, clearly described fix.

Use Node.js 22.13+ and npm. Run:

```sh
npm ci
npm run lint
npm test
npm run build
npm run check:release
```

Source is readable JavaScript: collaboration in `src/`, PDF reader in `reader/`, and regression tests in `tests/`. The CommonJS collaboration files use `.js`; `reader/package.json` marks its ES module source. esbuild bundles both into Obsidian's CommonJS entry point. Do not commit generated `main.js`, `dist`, personal settings, invitation keys, vault documents, or test profiles.

The official Obsidian ESLint recommendations check source and manifest metadata. A few test-only globals belong to isolated Playwright evaluations, not runtime plugin code. Keep exceptions scoped and explained; do not disable security rules to conceal findings.

The development-only SDL lint dependency is overridden to `eslint-plugin-n` 18.6.0 to avoid its older vulnerable `minimatch` chain. This is not runtime plugin code; lint and dependency-audit checks verify the override.

## Native app integration test

Install Obsidian and the Excalidraw plugin. Set `OBSIDIAN_EXE` to the application executable, `OBSIDIAN_APP_DIR` to the directory containing a versioned `obsidian-*.asar`, and `EXCALIDRAW_PLUGIN_DIR` to the installed Excalidraw plugin program folder. On Windows the first two default to the usual user installation locations; the Excalidraw path must be explicit.

Run `npm run build` and `npm run test:app`. It creates disposable fixture vaults/profiles under `test-results/`, copies only installed program assets, and launches its own Obsidian app with two vault windows. It uses fake microphones and generated test documents. It does not attach to the owner's existing Obsidian window or capture a real microphone. Only the launched test process is closed afterward. Do not commit test profiles: they contain generated room credentials.

Physical-device, restrictive-network, and non-Windows testing are separate checks. Include the exact OS, Obsidian/Excalidraw/plugin versions, and concise reproduction steps in bug reports. Redact invitations, vault paths, and personal content.

For pull requests, explain the user-visible problem and resulting behavior, run the relevant checks, and add meaningful regression coverage for risky behavior. See [security reporting](SECURITY.md) for vulnerabilities.
