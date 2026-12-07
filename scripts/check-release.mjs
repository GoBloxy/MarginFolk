import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { zipSync, unzipSync } from "fflate";

const manifest = JSON.parse(await fs.readFile("manifest.json", "utf8"));
const pkg = JSON.parse(await fs.readFile("package.json", "utf8"));
const versions = JSON.parse(await fs.readFile("versions.json", "utf8"));
assert.equal(manifest.id, "marginfolk");
assert.equal(manifest.name, "Marginfolk");
assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
assert.equal(manifest.version, pkg.version);
assert.equal(versions[manifest.version], manifest.minAppVersion);
assert.equal(manifest.isDesktopOnly, true);
assert.equal(manifest.author, "GoBloxy");
assert.ok(
  manifest.description.length <= 250 && manifest.description.endsWith("."),
);
const css = await fs.readFile("styles.css", "utf8");
assert.ok(
  !css.includes("!important") && !css.includes(":has("),
  "Avoid the flagged CSS patterns.",
);
const tagIndex = process.argv.indexOf("--tag");
if (tagIndex >= 0)
  assert.equal(
    process.argv[tagIndex + 1],
    manifest.version,
    "Release tag and manifest version differ",
  );
assert.ok((await fs.readFile("LICENSE", "utf8")).startsWith("MIT License"));
const rootMain = await fs.readFile("main.js"),
  folder = `dist/${manifest.id}`;
assert.ok(
  !/require\(["'](?:node:)?fs(?:\/promises)?["']\)/.test(rootMain.toString()),
  "Runtime bundle must use the vault adapter for storage.",
);
assert.deepEqual(await fs.readFile(`${folder}/main.js`), rootMain);
const builtManifest = JSON.parse(
  await fs.readFile(`${folder}/manifest.json`, "utf8"),
);
assert.deepEqual(builtManifest, manifest);
for (const name of [
  "styles.css",
  "README.md",
  "SECURITY.md",
  "PRIVACY.md",
  "SUBMISSION.md",
  "RELEASING.md",
  "LICENSE",
  "THIRD-PARTY-NOTICES.txt",
])
  assert.ok((await fs.stat(`${folder}/${name}`)).size > 0);
assert.ok(
  rootMain.includes(Buffer.from("pdf-lib")) &&
    rootMain.includes(Buffer.from("isEvalSupported")),
);

async function files(root) {
  const list = [];
  for (const e of await fs.readdir(root, { withFileTypes: true })) {
    const p = path.join(root, e.name);
    if (e.isSymbolicLink()) throw Error(`Unexpected symbolic link: ${p}`);
    if (e.isDirectory()) list.push(...(await files(p)));
    else if (e.isFile()) list.push(p);
  }
  return list;
}
const prohibited =
  /(^|\/)(data\.json|together-state|test-results|node_modules|\.obsidian|backups|\.env)(\/|$)/;
const entries = Object.create(null);
for (const file of await files(folder)) {
  const relative = path.relative(folder, file).split(path.sep).join("/");
  assert.ok(!prohibited.test(relative), `Private file in release: ${relative}`);
  entries[`${manifest.id}/${relative}`] = [
    new Uint8Array(await fs.readFile(file)),
    { mtime: new Date("2000-01-01T00:00:00Z") },
  ];
}
for (const root of ["src", "reader", "tests", "scripts", ".github"])
  for (const file of await files(root)) {
    if (!/\.(js|mjs|json|ya?ml)$/.test(file)) continue;
    const text = await fs.readFile(file, "utf8");
    assert.ok(
      !/[A-Z]:[\\/]Users[\\/]/i.test(text),
      `Machine-specific path in public source: ${file}`,
    );
    assert.ok(
      !/obsidian:\/\/pdf-ink-together\?[^\s'"`]*key=/.test(text),
      `Live invitation in source: ${file}`,
    );
  }
const zip = zipSync(entries, { level: 6 });
const zipName = `marginfolk-${manifest.version}.zip`;
await fs.writeFile(`dist/${zipName}`, zip);
const decoded = unzipSync(zip);
for (const name of ["main.js", "manifest.json", "styles.css"])
  assert.deepEqual(
    Buffer.from(decoded[`${manifest.id}/${name}`]),
    await fs.readFile(`${folder}/${name}`),
  );
const assets = ["main.js", "manifest.json", "styles.css"];
const sums = [];
for (const name of assets)
  sums.push(
    `${crypto
      .createHash("sha256")
      .update(await fs.readFile(`${folder}/${name}`))
      .digest("hex")}  ${name}`,
  );
sums.push(
  `${crypto.createHash("sha256").update(zip).digest("hex")}  ${zipName}`,
);
await fs.writeFile("dist/SHA256SUMS.txt", sums.join("\n") + "\n");
console.log(
  `Release checks passed: ${manifest.name} ${manifest.version}; ${Object.keys(entries).length} clean ZIP entries.`,
);
