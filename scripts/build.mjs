import { build } from "esbuild";
import fs from "node:fs/promises";
const out = "dist/marginfolk";
await fs.mkdir(out, { recursive: true });
const notices = (await fs.readFile("THIRD-PARTY-NOTICES.txt", "utf8"))
  .replace(/\r\n?/g, "\n")
  .replace(/\*\//g, "* /");
await build({
  entryPoints: ["src/main.js"],
  outfile: "main.js",
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "es2022",
  external: ["obsidian", "electron"],
  legalComments: "eof",
  banner: { js: `/* Marginfolk — MIT. Third-party notices:\n${notices}\n*/` },
  logLevel: "info",
});
await fs.copyFile("main.js", `${out}/main.js`);
for (const file of [
  "manifest.json",
  "versions.json",
  "styles.css",
  "README.md",
  "START-HERE.md",
  "SECURITY.md",
  "PRIVACY.md",
  "RELEASING.md",
  "SUBMISSION.md",
  "ROADMAP.md",
  "LICENSE",
  "THIRD-PARTY-NOTICES.txt",
  "PDF-READER.md",
]) {
  await fs.copyFile(file, `${out}/${file}`);
}
await fs.cp("assets", `${out}/assets`, { recursive: true });
