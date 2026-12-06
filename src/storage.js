"use strict";
const fs = require("node:fs/promises"),
  path = require("node:path");
const validId = (id) => typeof id === "string" && /^[a-f0-9-]{36}$/.test(id);
class StateStore {
  constructor(root) {
    this.root = root;
    this.chain = Promise.resolve();
    this.last = new Map();
  }
  folder(id) {
    if (!validId(id)) throw new Error("Invalid saved room identifier.");
    return path.join(this.root, id);
  }
  async load(id) {
    const folder = this.folder(id);
    let meta;
    try {
      meta = JSON.parse(
        await fs.readFile(path.join(folder, "room.json"), "utf8"),
      );
    } catch (error) {
      if (error.code === "ENOENT") return {};
      throw new Error(
        "Could not read the saved study room. Its files were preserved.",
      );
    }
    const documents = [];
    for (const entry of meta.documents || []) {
      if (!validId(entry.descriptor?.id)) continue;
      try {
        documents.push({
          ...entry,
          snapshot: JSON.parse(
            await fs.readFile(
              path.join(folder, entry.descriptor.id + ".json"),
              "utf8",
            ),
          ),
        });
      } catch (error) {
        if (error.code !== "ENOENT")
          throw new Error(
            "Could not read a saved shared document. Its files were preserved.",
          );
      }
    }
    return { ...meta, documents };
  }
  save(room) {
    const run = this.chain
      .catch(() => {})
      .then(async () => {
        const folder = this.folder(room.id);
        await fs.mkdir(folder, { recursive: true });
        for (const doc of room.documents || []) {
          if (validId(doc.descriptor?.id))
            await this.write(
              path.join(folder, doc.descriptor.id + ".json"),
              doc.snapshot,
            );
        }
        await this.write(path.join(folder, "room.json"), {
          ...room,
          documents: (room.documents || []).map(
            ({ snapshot, ...meta }) => meta,
          ),
        });
      });
    this.chain = run;
    return run;
  }
  async write(file, value) {
    const text = JSON.stringify(value);
    if (this.last.get(file) === text) return;
    const temporary = file + ".tmp";
    await fs.writeFile(temporary, text, "utf8");
    await fs.rename(temporary, file);
    this.last.set(file, text);
  }
}
module.exports = { StateStore, validId };
