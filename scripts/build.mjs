import { build } from "esbuild";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const out = "dist/marginfolk";
const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const absoluteOut = path.resolve(out);
if (
  path.resolve(".") !== projectRoot ||
  absoluteOut !== path.join(projectRoot, "dist", "marginfolk")
)
  throw Error("Build output is outside this project.");
for (const dir of [path.join(projectRoot, "dist"), absoluteOut]) {
  const entry = await fs.lstat(dir).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (entry?.isSymbolicLink())
    throw Error("Build output must not be a symbolic link.");
}
// Only the verified generated plugin folder is replaced; other dist artifacts stay.
await fs.rm(absoluteOut, { recursive: true, force: true });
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
  "REVIEW-NOTES.md",
  "ROADMAP.md",
  "LICENSE",
  "THIRD-PARTY-NOTICES.txt",
  "PDF-READER.md",
  "CONNECTION-HELP.md",
]) {
  await fs.copyFile(file, `${out}/${file}`);
}
await fs.cp("assets", `${out}/assets`, { recursive: true });
