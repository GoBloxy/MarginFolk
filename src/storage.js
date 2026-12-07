"use strict";
const validId = (id) => typeof id === "string" && /^[a-f0-9-]{36}$/.test(id);
class StateStore {
  constructor(adapter, root) {
    if (typeof root !== "string")
      throw new Error(
        "Room storage must use a relative path inside this vault.",
      );
    this.adapter = adapter;
    this.root = String(root).replaceAll("\\", "/");
    if (
      !this.root ||
      this.root.startsWith("/") ||
      this.root.includes(":") ||
      this.root.split("/").some((p) => !p || p === "." || p === "..")
    ) {
      throw new Error(
        "Room storage must use a relative path inside this vault.",
      );
    }
    this.chain = Promise.resolve();
    this.last = new Map();
  }
  folder(id) {
    if (!validId(id)) throw new Error("Invalid saved room identifier.");
    return `${this.root}/${id}`;
  }
  async load(id) {
    const folder = this.folder(id);
    const metadataPath = `${folder}/room.json`;
    let meta;
    try {
      meta = await this.readJSON(metadataPath);
      if (!meta) return {};
    } catch {
      throw new Error(
        "Could not read the saved study room. Its files were preserved.",
      );
    }
    const documents = [];
    for (const entry of meta.documents || []) {
      if (!validId(entry.descriptor?.id)) continue;
      const documentPath = `${folder}/${entry.descriptor.id}.json`;
      try {
        const snapshot = await this.readJSON(documentPath);
        if (!snapshot) continue;
        documents.push({
          ...entry,
          snapshot,
        });
      } catch {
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
        await this.ensureFolder(folder);
        for (const doc of room.documents || []) {
          if (validId(doc.descriptor?.id))
            await this.write(
              `${folder}/${doc.descriptor.id}.json`,
              doc.snapshot,
            );
        }
        await this.write(`${folder}/room.json`, {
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
    if (!file.startsWith(this.root + "/") || file.split("/").includes(".."))
      throw new Error("Invalid room storage path.");
    const text = JSON.stringify(value);
    if (this.last.get(file) === text) return;
    const temporary = file + ".tmp";
    await this.adapter.write(temporary, text);
    // DataAdapter.rename does not overwrite existing files. Keep the complete
    // staging snapshot until the destination write succeeds, so load can recover
    // from a write interrupted after truncating the primary file.
    await this.adapter.write(file, text);
    this.last.set(file, text);
    try {
      await this.adapter.remove(temporary);
    } catch {
      /* A leftover staging copy is safe; valid primary data takes precedence. */
    }
  }
  async readJSON(file) {
    let failure;
    for (const candidate of [file, file + ".tmp"]) {
      if (!(await this.adapter.exists(candidate))) continue;
      try {
        return JSON.parse(await this.adapter.read(candidate));
      } catch (error) {
        failure = error;
      }
    }
    if (failure) throw failure;
    return null;
  }
  async ensureFolder(folder) {
    let current = "";
    for (const segment of folder.split("/")) {
      current = current ? `${current}/${segment}` : segment;
      if (!(await this.adapter.exists(current)))
        await this.adapter.mkdir(current);
    }
  }
}
module.exports = { StateStore, validId };
