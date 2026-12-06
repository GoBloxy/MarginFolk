import { Plugin, TFile, FuzzySuggestModal } from "obsidian";
import { clamp, AnnotationStore } from "./model.js";
import { InkView, VIEW } from "./reader.js";
import { report } from "./ui.js";
const DEFAULTS = {
  mode: "yellow",
  color: "#dc4b4b",
  size: 3,
  pressure: true,
  pressureCurve: 1,
  touchInk: false,
  laserFade: 1.2,
};
class PdfPicker extends FuzzySuggestModal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
    this.setPlaceholder("Open a PDF in Marginfolk…");
  }
  getItems() {
    return this.app.vault
      .getFiles()
      .filter((file) => file.extension.toLowerCase() === "pdf");
  }
  getItemText(file) {
    return file.path;
  }
  onChooseItem(file) {
    this.plugin.openPdf(file).catch(report);
  }
}
export default class PdfInkStudio extends Plugin {
  async onload() {
    const saved = await this.loadData();
    this.settings = { ...DEFAULTS, ...saved };
    if (!/^#[\da-f]{6}$/i.test(this.settings.color))
      this.settings.color = DEFAULTS.color;
    this.settings.size = clamp(Number(this.settings.size) || 3, 1, 20);
    this.settings.pressureCurve = clamp(
      Number(this.settings.pressureCurve) || 1,
      0.4,
      2,
    );
    this.settings.laserFade = clamp(
      Number(this.settings.laserFade) || 1.2,
      0.5,
      3,
    );
    this.stores = new Map();
    this.registerView(VIEW, (leaf) => new InkView(leaf, this));
    this.addRibbonIcon("pen-tool", "Open Marginfolk", () => {
      const file = this.app.workspace.getActiveFile();
      if (file?.extension.toLowerCase() === "pdf")
        this.openPdf(file).catch(report);
      else this.pickPdf();
    });
    this.addCommand({
      id: "open-pdf",
      name: "Open a PDF to read and annotate",
      callback: () => new PdfPicker(this.app, this).open(),
    });
    this.addCommand({
      id: "annotate-current-pdf",
      name: "Annotate current PDF",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (file?.extension.toLowerCase() !== "pdf") return false;
        if (!checking) this.openPdf(file).catch(report);
        return true;
      },
    });
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (file instanceof TFile && file.extension.toLowerCase() === "pdf")
          menu.addItem((item) =>
            item
              .setTitle("Open in Marginfolk")
              .setIcon("pen-tool")
              .onClick(() => this.openPdf(file).catch(report)),
          );
      }),
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        this.handleRename(file, oldPath).catch(report);
      }),
    );
  }
  pickPdf() {
    new PdfPicker(this.app, this).open();
  }
  saveSettings() {
    return this.saveData(this.settings).catch(report);
  }
  async acquireStore(file) {
    let pending = this.stores.get(file.path);
    if (!pending) {
      pending = new AnnotationStore(this.app.vault, file.path, report).load();
      this.stores.set(file.path, pending);
      pending.catch(() => {
        if (this.stores.get(file.path) === pending)
          this.stores.delete(file.path);
      });
    }
    return pending;
  }
  async openPdf(file) {
    const existing = this.app.workspace
      .getLeavesOfType(VIEW)
      .find((leaf) => leaf.view.file?.path === file.path);
    if (existing) {
      await this.app.workspace.revealLeaf(existing);
      return;
    }
    const leaf = this.app.workspace.getLeaf("tab");
    await leaf.setViewState({
      type: VIEW,
      active: true,
      state: { file: file.path },
    });
    await this.app.workspace.revealLeaf(leaf);
  }
  async uniquePath(stem, extension) {
    let name = `${stem}.${extension}`,
      suffix = 2;
    while (await this.app.vault.adapter.exists(name))
      name = `${stem} ${suffix++}.${extension}`;
    return name;
  }
  async handleRename(file, oldPath) {
    // Handle folder moves as well as individual PDF renames, including closed PDFs.
    const vault = this.app.vault;
    const sidecars = vault
      .getFiles()
      .filter((item) => item.path.endsWith(".pdf-ink.json"));
    const moves = [];
    if (file instanceof TFile) {
      if (file.extension.toLowerCase() !== "pdf") return;
      moves.push([oldPath, file.path]);
    } else {
      for (const sidecar of sidecars)
        if (sidecar.path.startsWith(file.path + "/")) {
          const newPdf = sidecar.path.slice(0, -".pdf-ink.json".length);
          moves.push([oldPath + newPdf.slice(file.path.length), newPdf]);
        }
      for (const key of this.stores.keys())
        if (
          key.startsWith(oldPath + "/") &&
          !moves.some((move) => move[0] === key)
        )
          moves.push([key, file.path + key.slice(oldPath.length)]);
    }
    for (const [before, after] of moves) {
      const pending = this.stores.get(before);
      const store = pending ? await pending : null;
      if (store) {
        window.clearTimeout(store.timer);
        await store.chain.catch(() => {});
      }
      const oldSidecar = vault.getAbstractFileByPath(before + ".pdf-ink.json");
      const destination = after + ".pdf-ink.json";
      if (oldSidecar) {
        if (vault.getAbstractFileByPath(destination)) {
          if (store) {
            store.error =
              "An annotation file already exists at the renamed path. Export recovery JSON.";
            store.emit();
          }
          throw Error(
            "Could not move annotations: destination already exists. Both files were preserved.",
          );
        }
        await vault.rename(oldSidecar, destination);
      }
      if (store) {
        this.stores.delete(before);
        store.filePath = after;
        this.stores.set(after, Promise.resolve(store));
        if (store.dirty) await store.save();
      }
    }
  }
  onunload() {
    for (const pending of this.stores.values())
      pending.then((store) => store.save()).catch(report);
  }
}
