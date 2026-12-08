import { FileView, Notice, loadPdfJs } from "obsidian";
import { clamp, clone, hitTest, paintAnnotations } from "./model.js";
import { el, button, checkbox, TextModal, report } from "./ui.js";
import { makeAnnotatedPdf } from "./export.js";
import { SmoothZoom, wheelZoomFactor } from "./zoom.js";
import { LaserOverlay } from "./laser.js";
import { appendFeedback } from "../src/feedback.js";

export const VIEW = "pdf-ink-studio-view";
const MODES = { original: "Original", dark: "Dark", yellow: "Yellow" };
const TOOLS = {
  select: ["text-select", "Select text", "S"],
  read: ["hand", "Pan", "V"],
  pen: ["pen-tool", "Pen", "P"],
  laser: ["circle-dot", "Laser pen", "L"],
  highlight: ["highlighter", "Highlighter", "H"],
  text: ["type", "Text note", "T"],
  eraser: ["eraser", "Eraser", "E"],
};
const hints = {
  select: "Drag across PDF text with your mouse or pen to select and copy it.",
  read: "Drag to pan. Scroll to read the next page.",
  pen: "Write on the page or its notes canvas. Pen pressure changes the width.",
  laser:
    "Point to explain. Drag for a fading laser trail. Nothing is saved or exported.",
  highlight: "Drag over a passage with the highlighter.",
  text: "Click the page or its canvas to add text.",
  eraser: "Drag over ink or text to erase it. Undo restores it.",
};
const cancelError = (error) =>
  ["RenderingCancelledException", "AbortException"].includes(error?.name);

export class InkView extends FileView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.pageNumber = 1;
    this.zoom = 1;
    this.tool = "select";
    this.epoch = 0;
    this.records = [];
    this.queue = [];
    this.jobs = 0;
    this.near = new Set();
  }
  getViewType() {
    return VIEW;
  }
  getDisplayText() {
    return this.file ? `${this.file.basename} · Ink` : "Marginfolk";
  }
  getIcon() {
    return "pen-tool";
  }
  canAcceptExtension(extension) {
    return extension.toLowerCase() === "pdf";
  }
  getState() {
    return {
      ...super.getState(),
      page: this.pageNumber,
      zoom: this.smoothZoom?.target ?? this.zoom,
    };
  }
  async setState(state, result) {
    this.pendingPage = Number.isInteger(state.page)
      ? Math.max(1, state.page)
      : 1;
    this.zoom = Number.isFinite(state.zoom) ? clamp(state.zoom, 0.35, 4) : 1;
    await super.setState(state, result);
  }
  get currentRecord() {
    return this.records[this.pageNumber - 1];
  }
  get inkCanvas() {
    return this.currentRecord?.ink;
  }
  get pdfCanvas() {
    return this.currentRecord?.canvas;
  }
  get baseViewport() {
    return this.currentRecord?.base;
  }
  get displayedPage() {
    return this.currentRecord?.ready ? this.pageNumber : null;
  }
  get rendering() {
    return Boolean(this.currentRecord && !this.currentRecord.ready);
  }
  async onOpen() {
    this.doc = this.contentEl.ownerDocument;
    this.win = this.doc.defaultView;
    this.closed = false;
    this.contentEl.replaceChildren();
    this.contentEl.classList.add("pis-root");
    this.contentEl.tabIndex = 0;
    this.sidebar = el(this.doc, "aside", "pis-sidebar", "", this.contentEl);
    this.sidebar.setAttribute("aria-label", "PDF tools");
    this.buildSidebar();
    this.reader = el(this.doc, "div", "pis-reader", "", this.contentEl);
    const header = el(this.doc, "div", "pis-reader-header", "", this.reader);
    this.collapseButton = button(
      this.doc,
      header,
      "Toggle tools sidebar",
      "panel-left-close",
      () => {
        this.contentEl.classList.toggle("pis-sidebar-collapsed");
        this.scheduleLayout();
      },
    );
    this.fileLabel = el(this.doc, "span", "pis-file-name", "", header);
    this.pageBadge = el(this.doc, "span", "pis-page-badge", "", header);
    this.scroller = el(this.doc, "div", "pis-scroller", "", this.reader);
    this.scroller.tabIndex = 0;
    this.scroller.setAttribute(
      "aria-label",
      "Continuously scrolling PDF pages",
    );
    this.stageFrame = el(this.doc, "div", "pis-stage-frame", "", this.scroller);
    this.stage = el(this.doc, "div", "pis-stage", "", this.stageFrame);
    this.message = el(
      this.doc,
      "div",
      "pis-message",
      "Choose a PDF to begin.",
      this.scroller,
    );
    this.hint = el(this.doc, "div", "pis-hint", "", this.reader);
    this.laser = new LaserOverlay(this.win, this.reader, this.scroller, () => ({
      color: this.plugin.settings.color,
      duration: this.plugin.settings.laserFade,
      touchInk: this.plugin.settings.touchInk,
    }));
    this.register(() => this.laser.destroy());
    this.smoothZoom = new SmoothZoom(this.win, {
      getZoom: () => this.zoom,
      start: () => this.startZoomPreview(),
      preview: (value, base, anchor) =>
        this.paintZoomPreview(value, base, anchor),
      commit: (zoom, anchor) => this.commitZoom(zoom, anchor),
      cancel: () => this.clearZoomPreview(),
    });
    this.registerDomEvent(this.contentEl, "keydown", (event) =>
      this.onKey(event),
    );
    this.registerDomEvent(
      this.scroller,
      "pointerdown",
      (event) => this.pointerDown(event),
      { capture: true },
    );
    this.registerDomEvent(this.scroller, "pointermove", (event) =>
      this.pointerMove(event),
    );
    this.registerDomEvent(this.scroller, "pointerup", (event) =>
      this.pointerEnd(event, true),
    );
    this.registerDomEvent(this.scroller, "pointercancel", (event) =>
      this.pointerEnd(event, true),
    );
    this.registerDomEvent(this.scroller, "lostpointercapture", (event) =>
      this.pointerEnd(event, true),
    );
    this.registerDomEvent(this.scroller, "dblclick", (event) =>
      this.editAt(event),
    );
    this.registerDomEvent(this.scroller, "pointerleave", () =>
      this.laser.leave(),
    );
    this.registerDomEvent(this.scroller, "contextmenu", (event) => {
      if (event.target.closest(".pis-surface") && event.pointerType === "pen")
        event.preventDefault();
    });
    this.registerDomEvent(
      this.scroller,
      "scroll",
      () => {
        this.laser.clear();
        if (!this.scrollFrame)
          this.scrollFrame = this.win.requestAnimationFrame(() => {
            this.scrollFrame = null;
            this.syncCurrent();
            this.prune();
          });
      },
      { passive: true },
    );
    this.registerDomEvent(
      this.scroller,
      "wheel",
      (event) => {
        if (!(event.ctrlKey || event.metaKey) || !this.pdf) return;
        if (!event.deltaY) return;
        event.preventDefault();
        event.stopPropagation();
        this.smoothZoom.to(
          this.smoothZoom.target *
            wheelZoomFactor(
              event.deltaY,
              event.deltaMode,
              this.scroller.clientHeight,
            ),
          this.zoomAnchorAt(event.clientX, event.clientY),
        );
      },
      { passive: false },
    );
    this.resizeObserver = new ResizeObserver(() => {
      this.laser.resize();
      this.scheduleLayout();
    });
    this.resizeObserver.observe(this.scroller);
    this.register(() => {
      this.resizeObserver.disconnect();
      this.win.clearTimeout(this.layoutTimer);
      this.win.clearTimeout(this.zoomTimer);
      this.win.clearTimeout(this.saveLayoutTimer);
      if (this.scrollFrame) this.win.cancelAnimationFrame(this.scrollFrame);
    });
    this.setTool("select");
    this.setMode(this.plugin.settings.mode, false);
  }
  buildSidebar() {
    const doc = this.doc,
      side = this.sidebar;
    const brand = el(doc, "div", "pis-brand", "", side);
    el(doc, "strong", "", "Marginfolk", brand);
    el(doc, "span", "pis-version", this.plugin.manifest.version, brand);
    const section = (title) => {
      const node = el(doc, "section", "pis-section", "", side);
      el(doc, "div", "pis-section-title", title, node);
      return node;
    };
    const modes = section("READING");
    this.modeButtons = {};
    const modeRow = el(doc, "div", "pis-mode-row", "", modes);
    for (const [mode, label] of Object.entries(MODES))
      this.modeButtons[mode] = button(
        doc,
        modeRow,
        `${label} reading mode`,
        null,
        () => this.setMode(mode),
        label,
      );
    const tools = section("TOOLS");
    this.toolButtons = {};
    for (const [tool, [icon, label, key]] of Object.entries(TOOLS)) {
      const control = button(
        doc,
        tools,
        `${label} (${key})`,
        icon,
        () => this.setTool(tool),
        label,
      );
      control.classList.add("pis-tool-button");
      el(doc, "kbd", "", key, control);
      this.toolButtons[tool] = control;
    }
    this.laserSettings = el(doc, "div", "pis-laser-settings", "", tools);
    this.laserSettings.hidden = true;
    const laserFade = el(
      doc,
      "label",
      "pis-curve-label",
      "Laser fade",
      this.laserSettings,
    );
    this.laserFadeInput = el(doc, "input", "pis-size", "", laserFade);
    this.laserFadeInput.type = "range";
    this.laserFadeInput.min = ".5";
    this.laserFadeInput.max = "3";
    this.laserFadeInput.step = ".1";
    this.laserFadeInput.value = String(this.plugin.settings.laserFade);
    this.laserFadeInput.setAttribute("aria-label", "Laser fade duration");
    this.laserFadeLabel = el(
      doc,
      "span",
      "pis-small",
      `${this.plugin.settings.laserFade.toFixed(1)} seconds · temporary`,
      this.laserSettings,
    );
    this.laserFadeInput.addEventListener("input", () => {
      this.plugin.settings.laserFade = Number(this.laserFadeInput.value);
      this.laserFadeLabel.textContent = `${this.plugin.settings.laserFade.toFixed(1)} seconds · temporary`;
      this.plugin.saveSettings();
    });
    button(
      doc,
      this.laserSettings,
      "Clear laser trail",
      "sparkles",
      () => this.laser.clear(),
      "Clear trail",
    );
    const ink = section("INK");
    const colors = el(doc, "div", "pis-colors", "", ink);
    for (const color of [
      "#dc4b4b",
      "#f2b830",
      "#3b82f6",
      "#23a67b",
      "#b076e8",
      "#222222",
      "#ffffff",
    ]) {
      const swatch = button(doc, colors, `Ink ${color}`, null, () =>
        this.setColor(color),
      );
      swatch.classList.add("pis-swatch");
      swatch.style.setProperty("--swatch", color);
      swatch.dataset.color = color;
    }
    this.colorInput = el(doc, "input", "pis-custom-color", "", colors);
    this.colorInput.type = "color";
    this.colorInput.value = this.plugin.settings.color;
    this.colorInput.setAttribute("aria-label", "Custom ink color");
    this.colorInput.addEventListener("input", () =>
      this.setColor(this.colorInput.value),
    );
    const sizeRow = el(doc, "div", "pis-size-row", "", ink);
    this.sizeInput = el(doc, "input", "pis-size", "", sizeRow);
    this.sizeInput.type = "range";
    this.sizeInput.min = "1";
    this.sizeInput.max = "20";
    this.sizeInput.step = "1";
    this.sizeInput.value = String(this.plugin.settings.size);
    this.sizeInput.setAttribute("aria-label", "Ink thickness");
    this.sizeLabel = el(
      doc,
      "span",
      "pis-size-label",
      `${this.sizeInput.value}px`,
      sizeRow,
    );
    this.sizeInput.addEventListener("input", () => {
      this.plugin.settings.size = Number(this.sizeInput.value);
      this.sizeLabel.textContent = `${this.sizeInput.value}px`;
      this.plugin.saveSettings();
    });
    this.pressureInput = checkbox(
      doc,
      ink,
      "Pen pressure",
      this.plugin.settings.pressure,
      (value) => {
        this.plugin.settings.pressure = value;
        this.plugin.saveSettings();
      },
    );
    const curve = el(doc, "label", "pis-curve-label", "Pressure response", ink);
    this.curveInput = el(doc, "input", "pis-size", "", curve);
    this.curveInput.type = "range";
    this.curveInput.min = ".4";
    this.curveInput.max = "2";
    this.curveInput.step = ".1";
    this.curveInput.value = String(this.plugin.settings.pressureCurve);
    this.curveInput.setAttribute("aria-label", "Pressure response");
    this.curveInput.addEventListener("input", () => {
      this.plugin.settings.pressureCurve = Number(this.curveInput.value);
      this.plugin.saveSettings();
    });
    this.pressureLabel = el(
      doc,
      "span",
      "pis-pressure-label",
      "Pen ready · mouse uses fixed width",
      ink,
    );
    this.touchInput = checkbox(
      doc,
      ink,
      "Finger drawing",
      this.plugin.settings.touchInk,
      (value) => {
        this.plugin.settings.touchInk = value;
        this.plugin.saveSettings();
      },
    );
    const history = el(doc, "div", "pis-history", "", ink);
    this.undoButton = button(doc, history, "Undo (Ctrl/Cmd+Z)", "undo-2", () =>
      this.store?.undo(),
    );
    this.redoButton = button(
      doc,
      history,
      "Redo (Ctrl/Cmd+Shift+Z)",
      "redo-2",
      () => this.store?.redo(),
    );
    button(doc, history, "Save annotations (Ctrl/Cmd+S)", "save", () =>
      this.store?.save(),
    );
    button(doc, history, "Export recovery JSON", "file-json", () =>
      this.exportRecovery(),
    );
    const notes = section("PAGE WORKSPACE");
    this.notesButton = button(
      doc,
      notes,
      "Toggle notes canvas for current page",
      "notebook-pen",
      () => this.toggleNotes(this.pageNumber),
      "Page notes",
    );
    this.notesButton.classList.add("pis-wide");
    el(
      doc,
      "p",
      "pis-small",
      "Open writing space beside any page. Grow it right or down.",
      notes,
    );
    const navigation = section("DOCUMENT");
    const nav = el(doc, "div", "pis-navigation", "", navigation);
    this.previousButton = button(doc, nav, "Previous page", "chevron-up", () =>
      this.go(-1),
    );
    this.pageInput = el(doc, "input", "pis-page-number", "", nav);
    this.pageInput.type = "number";
    this.pageInput.min = "1";
    this.pageInput.value = "1";
    this.pageInput.setAttribute("aria-label", "Page number");
    this.pageInput.addEventListener("change", () =>
      this.jumpPage(Number(this.pageInput.value) || 1).catch(report),
    );
    this.nextButton = button(doc, nav, "Next page", "chevron-down", () =>
      this.go(1),
    );
    this.totalLabel = el(
      doc,
      "span",
      "pis-page-total",
      "Scroll to continue reading",
      navigation,
    );
    const zoom = el(doc, "div", "pis-zoom-row", "", navigation);
    button(doc, zoom, "Zoom out", "minus", () => this.zoomBy(1 / 1.2));
    this.zoomLabel = el(doc, "span", "pis-zoom-label", "Fit", zoom);
    button(doc, zoom, "Zoom in", "plus", () => this.zoomBy(1.2));
    button(doc, zoom, "Fit page width", "scan", () => this.zoomTo(1), "Fit");
    this.zoomInput = el(doc, "input", "pis-smooth-zoom", "", navigation);
    this.zoomInput.type = "range";
    this.zoomInput.min = "35";
    this.zoomInput.max = "400";
    this.zoomInput.step = "1";
    this.zoomInput.value = String(Math.round(this.zoom * 100));
    this.zoomInput.setAttribute("aria-label", "Smooth zoom");
    this.zoomInput.title = "Smooth zoom · Ctrl/Cmd + wheel or trackpad pinch";
    this.zoomInput.addEventListener("input", () =>
      this.zoomTo(Number(this.zoomInput.value) / 100),
    );
    const files = section("");
    button(
      doc,
      files,
      "Open another PDF",
      "folder-open",
      () => this.plugin.pickPdf(),
      "Open PDF",
    ).classList.add("pis-wide");
    button(
      doc,
      files,
      "Export PDF with annotations",
      "download",
      () => this.exportPdf(),
      "Export PDF",
    ).classList.add("pis-wide");
    this.status = el(doc, "div", "pis-status", "Ready", side);
    this.status.setAttribute("role", "status");
    appendFeedback(side, this.plugin.manifest.version);
    this.setColor(this.plugin.settings.color, false);
  }
  setMode(mode, save = true) {
    this.mode = Object.hasOwn(MODES, mode) ? mode : "yellow";
    this.contentEl.dataset.mode = this.mode;
    for (const [key, node] of Object.entries(this.modeButtons))
      node.setAttribute("aria-pressed", String(key === this.mode));
    if (save) {
      this.plugin.settings.mode = this.mode;
      this.plugin.saveSettings();
    }
  }
  setColor(color, save = true) {
    this.plugin.settings.color = color;
    if (this.colorInput) this.colorInput.value = color;
    this.contentEl
      .querySelectorAll(".pis-swatch")
      .forEach((node) =>
        node.setAttribute("aria-pressed", String(node.dataset.color === color)),
      );
    if (save) this.plugin.saveSettings();
  }
  setTool(tool) {
    this.smoothZoom?.flush();
    this.finishGesture();
    this.tool = tool;
    this.contentEl.dataset.tool = tool;
    this.laser?.setActive(tool === "laser");
    if (this.laserSettings) this.laserSettings.hidden = tool !== "laser";
    for (const [key, node] of Object.entries(this.toolButtons))
      node.setAttribute("aria-pressed", String(key === tool));
    if (this.hint) this.hint.textContent = hints[tool];
  }
  async onLoadFile(file) {
    await this.releaseDocument();
    this.closed = false;
    const epoch = ++this.epoch;
    this.fileLabel.textContent = file.name;
    this.fileLabel.title = file.path;
    this.message.hidden = false;
    this.message.textContent = "Opening PDF…";
    try {
      const [pdfjs, bytes, store] = await Promise.all([
        loadPdfJs(),
        this.app.vault.readBinary(file),
        this.plugin.acquireStore(file),
      ]);
      if (epoch !== this.epoch) return;
      this.pdfjs = pdfjs;
      this.loadingTask = pdfjs.getDocument({
        data: new Uint8Array(bytes),
        cMapUrl: "app://obsidian.md/lib/pdfjs/cmaps/",
        cMapPacked: true,
        standardFontDataUrl: "app://obsidian.md/lib/pdfjs/standard_fonts/",
        wasmUrl: "app://obsidian.md/lib/pdfjs/wasm/",
        isEvalSupported: false,
      });
      const pdf = await this.loadingTask.promise;
      if (epoch !== this.epoch) return;
      this.pdf = pdf;
      this.store = store;
      this.unsubscribe = store.subscribe(() => this.refresh());
      const first = await pdf.getPage(1);
      if (epoch !== this.epoch) return;
      this.firstBase = first.getViewport({ scale: 1 });
      this.pageNumber = clamp(this.pendingPage || 1, 1, pdf.numPages);
      this.pendingPage = null;
      this.pageInput.max = String(pdf.numPages);
      this.stage.replaceChildren();
      this.records = [];
      this.queue = [];
      this.near.clear();
      this.layoutWidth = this.scroller.clientWidth;
      const fragment = this.doc.createDocumentFragment();
      for (let number = 1; number <= pdf.numPages; number++)
        this.records.push(this.createRecord(number, fragment));
      this.stage.appendChild(fragment);
      this.visibleObserver = new IntersectionObserver(
        (entries) => {
          if (this.zooming) return;
          for (const entry of entries) {
            const number = Number(entry.target.dataset.page),
              rec = this.records[number - 1];
            if (!rec) continue;
            if (entry.isIntersecting) {
              this.near.add(number);
              this.requestRender(rec);
            } else this.near.delete(number);
          }
          this.prune();
        },
        { root: this.scroller, rootMargin: "1100px 0px" },
      );
      for (const rec of this.records) this.visibleObserver.observe(rec.el);
      this.message.hidden = true;
      this.renderWidth = this.scroller.clientWidth;
      await this.jumpPage(this.pageNumber);
      this.refresh();
    } catch (error) {
      if (epoch !== this.epoch) return;
      this.message.hidden = false;
      this.message.textContent = `Could not open this PDF. ${error.name === "PasswordException" ? "Password-protected PDFs are not supported." : error.message}`;
      report(error);
    }
  }
  createRecord(number, parent = this.stage) {
    const doc = this.doc,
      node = el(doc, "section", "pis-sheet", "", parent);
    node.dataset.page = String(number);
    node.setAttribute("aria-label", `PDF page ${number}`);
    const rec = {
      number,
      el: node,
      base: this.firstBase,
      token: 0,
      ready: false,
      wanted: false,
    };
    const head = el(doc, "div", "pis-sheet-head", "", node);
    el(doc, "span", "pis-sheet-number", `PAGE ${number}`, head);
    button(
      doc,
      head,
      `Notes for page ${number}`,
      "notebook-pen",
      () => this.toggleNotes(number),
      "Page notes",
    );
    rec.noteActions = el(doc, "div", "pis-note-actions", "", head);
    button(
      doc,
      rec.noteActions,
      `Add space right on page ${number}`,
      "move-right",
      () => this.growNotes(number, "width"),
      "More right",
    );
    button(
      doc,
      rec.noteActions,
      `Add space below page ${number}`,
      "move-down",
      () => this.growNotes(number, "height"),
      "More below",
    );
    const row = el(doc, "div", "pis-spread", "", node);
    rec.paper = el(doc, "div", "pis-paper pis-surface", "", row);
    rec.paper.dataset.page = String(number);
    rec.paper.dataset.area = "page";
    rec.placeholder = el(
      doc,
      "span",
      "pis-placeholder",
      `Page ${number}`,
      rec.paper,
    );
    rec.notesWrap = el(doc, "div", "pis-notes-surface pis-surface", "", row);
    rec.notesWrap.dataset.page = String(number);
    rec.notesWrap.dataset.area = "notes";
    this.layoutRecord(rec);
    return rec;
  }
  layoutRecord(rec, preserve = false) {
    const notes = this.store?.doc.notes[rec.number],
      open = Boolean(notes?.open);
    const available = Math.max(220, (this.layoutWidth || 800) - 56);
    const scale =
      Math.max(
        0.08,
        Math.min(
          1.8,
          available /
            (rec.base.width + (open ? Math.min(notes.width, 520) : 0)),
        ),
      ) * this.zoom;
    const scaleChanged = Math.abs((rec.scale || 0) - scale) > 0.0001;
    rec.scale = scale;
    rec.paper.style.width = `${rec.base.width * scale}px`;
    rec.paper.style.height = `${rec.base.height * scale}px`;
    const spreadWidth = (rec.base.width + (open ? notes.width : 0)) * scale;
    rec.el.style.marginLeft = `${Math.max(0, (available - spreadWidth) / 2)}px`;
    rec.el.style.setProperty(
      "--pis-sheet-toolbar-width",
      `${Math.min(available, spreadWidth)}px`,
    );
    rec.paper.style.setProperty("--scale-factor", String(scale));
    rec.paper.style.setProperty("--total-scale-factor", String(scale));
    rec.notesWrap.hidden = !open;
    rec.noteActions.hidden = !open;
    rec.notesSignature = notes
      ? `${notes.open}:${notes.width}:${notes.height}`
      : "";
    if (open) {
      rec.notesWrap.style.width = `${notes.width * scale}px`;
      rec.notesWrap.style.height = `${notes.height * scale}px`;
      rec.notesWrap.style.setProperty("--pis-grid", `${24 * scale}px`);
    }
    if (scaleChanged && preserve) {
      rec.token++;
      rec.task?.cancel();
      rec.textTask?.cancel();
      rec.pendingPublish = null;
      rec.failed = false;
      if (rec.textWrap && rec.renderScale)
        rec.textWrap.style.transform = `scale(${scale / rec.renderScale})`;
    } else if (scaleChanged && rec.ready) this.disposeRecord(rec, false);
    if (rec.ready) this.ensureNotesCanvas(rec);
    return scaleChanged;
  }
  requestRender(rec) {
    if (!rec || !this.pdf || this.closed) return Promise.resolve();
    rec.wanted = true;
    if (
      rec.pendingPublish ||
      (rec.ready && Math.abs(rec.renderScale - rec.scale) < 0.0001)
    )
      return Promise.resolve();
    if (rec.job) return rec.job;
    let resolve;
    rec.job = new Promise((done) => (resolve = done));
    this.queue.push({ rec, resolve, epoch: this.epoch, token: rec.token });
    this.pump();
    return rec.job;
  }
  pump() {
    if (this.zooming) return;
    while (this.jobs < 2 && this.queue.length) {
      const job = this.queue.shift(),
        { rec, resolve, epoch, token } = job;
      if (this.closed || epoch !== this.epoch || token !== rec.token) {
        rec.job = null;
        resolve();
        continue;
      }
      this.jobs++;
      this.renderRecord(rec, epoch, token)
        .catch((error) => {
          if (!cancelError(error) && epoch === this.epoch) {
            rec.failed = true;
            rec.placeholder.textContent = `Page ${rec.number}: ${error.message}`;
            console.error("Marginfolk page:", error);
          }
        })
        .finally(() => {
          rec.job = null;
          this.jobs--;
          resolve();
          if (
            !this.closed &&
            epoch === this.epoch &&
            rec.wanted &&
            !rec.pendingPublish &&
            (!rec.ready || Math.abs(rec.renderScale - rec.scale) > 0.0001) &&
            !rec.failed
          )
            this.requestRender(rec);
          this.pump();
          this.prune();
        });
    }
  }
  async renderRecord(rec, epoch, token) {
    const valid = () =>
      !this.closed && epoch === this.epoch && token === rec.token;
    const page = await this.pdf.getPage(rec.number);
    if (!valid()) return;
    const base = page.getViewport({ scale: 1 });
    if (base.width !== rec.base.width || base.height !== rec.base.height) {
      const top = rec.el.offsetTop,
        oldHeight = rec.el.offsetHeight;
      rec.base = base;
      this.layoutRecord(rec);
      if (top < this.scroller.scrollTop)
        this.scroller.scrollTop += rec.el.offsetHeight - oldHeight;
    }
    rec.base = base;
    const renderScale = rec.scale,
      viewport = page.getViewport({ scale: renderScale });
    const ratio = Math.min(
      this.win.devicePixelRatio || 1,
      2,
      Math.sqrt(8000000 / (viewport.width * viewport.height)),
    );
    const canvas = el(this.doc, "canvas", "pis-pdf");
    canvas.width = Math.max(1, Math.round(viewport.width * ratio));
    canvas.height = Math.max(1, Math.round(viewport.height * ratio));
    rec.task = page.render({
      canvasContext: canvas.getContext("2d"),
      canvas,
      viewport,
      transform: [
        canvas.width / viewport.width,
        0,
        0,
        canvas.height / viewport.height,
        0,
        0,
      ],
      background: "#ffffff",
    });
    await rec.task.promise;
    rec.task = null;
    if (!valid()) {
      canvas.width = canvas.height = 1;
      return;
    }
    const ink = el(this.doc, "canvas", "pis-ink");
    ink.width = canvas.width;
    ink.height = canvas.height;
    ink.setAttribute("aria-label", `Ink on PDF page ${rec.number}`);
    const text = el(this.doc, "div", "textLayer pis-text-layer");
    text.style.setProperty("--scale-factor", String(viewport.scale));
    text.style.setProperty("--total-scale-factor", String(viewport.scale));
    const layers = el(this.doc, "div", "pis-page-layers");
    const textWrap = el(this.doc, "div", "pis-text-wrapper");
    textWrap.style.width = `${viewport.width}px`;
    textWrap.style.height = `${viewport.height}px`;
    textWrap.appendChild(text);
    layers.append(canvas, textWrap, ink);
    try {
      const content = await page.getTextContent();
      if (!valid()) return;
      if (this.pdfjs.TextLayer) {
        rec.textTask = new this.pdfjs.TextLayer({
          textContentSource: content,
          container: text,
          viewport,
        });
        await rec.textTask.render();
      } else if (this.pdfjs.renderTextLayer) {
        rec.textTask = this.pdfjs.renderTextLayer({
          textContentSource: content,
          container: text,
          viewport,
          textDivs: [],
        });
        await rec.textTask.promise;
      } else this.fallbackTextLayer(content, text, viewport);
    } catch (error) {
      if (!cancelError(error) && valid())
        console.warn("Marginfolk text layer:", error);
    }
    if (!valid()) return;
    const publish = () => {
      if (!valid()) {
        canvas.width = canvas.height = 1;
        return;
      }
      const oldCanvas = rec.canvas,
        oldInk = rec.ink;
      if (rec.layers) rec.layers.replaceWith(layers);
      else rec.paper.appendChild(layers);
      rec.layers = layers;
      rec.canvas = canvas;
      rec.ink = ink;
      rec.text = text;
      rec.textWrap = textWrap;
      rec.placeholder.hidden = true;
      rec.ready = true;
      rec.renderScale = renderScale;
      rec.failed = false;
      this.ensureNotesCanvas(rec);
      this.repaintRecord(rec);
      for (const old of [oldCanvas, oldInk])
        if (old) old.width = old.height = 1;
    };
    if (this.gesture?.rec === rec) rec.pendingPublish = publish;
    else publish();
  }
  fallbackTextLayer(content, container, viewport) {
    for (const item of content.items) {
      if (typeof item.str !== "string") continue;
      const m = this.pdfjs.Util.transform(viewport.transform, item.transform),
        font = Math.hypot(m[2], m[3]);
      const span = el(this.doc, "span", "", item.str, container);
      span.style.left = `${m[4]}px`;
      span.style.top = `${m[5] - font * 0.8}px`;
      span.style.fontSize = `${font}px`;
      span.style.fontFamily =
        content.styles[item.fontName]?.fontFamily || "sans-serif";
      span.style.transform = `rotate(${Math.atan2(m[1], m[0])}rad)`;
    }
  }
  ensureNotesCanvas(rec) {
    const notes = this.store?.doc.notes[rec.number];
    if (!notes?.open) {
      rec.notesWrap.replaceChildren();
      rec.noteInk = null;
      return;
    }
    if (!rec.noteInk) {
      rec.noteInk = el(
        this.doc,
        "canvas",
        "pis-ink pis-note-ink",
        "",
        rec.notesWrap,
      );
      rec.noteInk.setAttribute(
        "aria-label",
        `Notes canvas for page ${rec.number}`,
      );
    }
    const ratio = Math.min(
      this.win.devicePixelRatio || 1,
      2,
      Math.sqrt(8000000 / (notes.width * notes.height * rec.scale * rec.scale)),
    );
    const width = Math.max(1, Math.round(notes.width * rec.scale * ratio)),
      height = Math.max(1, Math.round(notes.height * rec.scale * ratio));
    if (rec.noteInk.width !== width || rec.noteInk.height !== height) {
      const replacement = el(this.doc, "canvas", "pis-ink pis-note-ink");
      replacement.setAttribute(
        "aria-label",
        `Notes canvas for page ${rec.number}`,
      );
      replacement.width = width;
      replacement.height = height;
      paintAnnotations(
        replacement.getContext("2d"),
        this.store.items(rec.number, "notes"),
        width,
        height,
        notes,
      );
      const old = rec.noteInk;
      old.replaceWith(replacement);
      rec.noteInk = replacement;
      old.width = old.height = 1;
    }
  }
  disposeRecord(rec, clearWanted = true) {
    rec.token++;
    rec.task?.cancel();
    rec.textTask?.cancel();
    rec.task = null;
    rec.textTask = null;
    rec.pendingPublish = null;
    rec.ready = false;
    rec.failed = false;
    if (clearWanted) rec.wanted = false;
    for (const canvas of [rec.canvas, rec.ink, rec.noteInk])
      if (canvas) {
        canvas.width = canvas.height = 1;
        canvas.remove();
      }
    rec.layers?.remove();
    rec.canvas =
      rec.ink =
      rec.noteInk =
      rec.text =
      rec.textWrap =
      rec.layers =
        null;
    rec.placeholder.hidden = false;
  }
  prune() {
    if (this.zooming) return;
    const loaded = this.records.filter((rec) => rec.ready);
    if (loaded.length <= 7) return;
    const candidates = loaded
      .filter(
        (rec) =>
          !this.near.has(rec.number) &&
          rec !== this.gesture?.rec &&
          rec.number !== this.pageNumber,
      )
      .sort(
        (a, b) =>
          Math.abs(b.number - this.pageNumber) -
          Math.abs(a.number - this.pageNumber),
      );
    let count = loaded.length;
    for (const rec of candidates) {
      if (count <= 7) break;
      this.disposeRecord(rec);
      count--;
    }
  }
  scheduleLayout() {
    this.win.clearTimeout(this.layoutTimer);
    this.layoutTimer = this.win.setTimeout(() => {
      if (
        !this.pdf ||
        this.closed ||
        this.renderWidth === this.scroller.clientWidth
      )
        return;
      this.smoothZoom?.flush();
      if (this.gesture) this.pendingResize = true;
      else this.relayout();
    }, 140);
  }
  captureAnchor() {
    const rec = this.currentRecord;
    return rec
      ? {
          number: rec.number,
          fraction:
            (this.scroller.scrollTop - rec.el.offsetTop) /
            Math.max(1, rec.el.offsetHeight),
          left: this.scroller.scrollLeft,
        }
      : null;
  }
  restoreAnchor(anchor) {
    const rec = anchor && this.records[anchor.number - 1];
    if (rec) {
      this.scroller.scrollTop =
        rec.el.offsetTop + anchor.fraction * rec.el.offsetHeight;
      this.scroller.scrollLeft = anchor.left;
    }
  }
  relayout() {
    if (!this.pdf) return;
    this.finishGesture();
    const anchor = this.captureAnchor();
    this.renderWidth = this.scroller.clientWidth;
    this.layoutWidth = this.renderWidth;
    for (const rec of this.records) {
      this.disposeRecord(rec);
      this.layoutRecord(rec);
    }
    this.near.clear();
    this.restoreAnchor(anchor);
    this.requestRender(this.currentRecord);
    if (this.visibleObserver) {
      this.visibleObserver.disconnect();
      for (const rec of this.records) this.visibleObserver.observe(rec.el);
    }
    this.updateNavigation();
  }
  async jumpPage(number) {
    if (!this.pdf) return;
    this.smoothZoom?.flush();
    this.finishGesture();
    this.pageNumber = clamp(Math.round(number), 1, this.pdf.numPages);
    this.updateNavigation();
    const rec = this.currentRecord;
    await this.requestRender(rec);
    if (this.closed) return;
    this.scroller.scrollTop = Math.max(0, rec.el.offsetTop - 14);
    this.scroller.scrollLeft = 0;
    this.syncCurrent();
  }
  async go(delta) {
    await this.jumpPage(this.pageNumber + delta);
  }
  zoomAnchorAt(clientX, clientY) {
    const bounds = this.scroller.getBoundingClientRect();
    clientX ??= bounds.left + this.scroller.clientWidth * 0.5;
    clientY ??= bounds.top + Math.min(this.scroller.clientHeight * 0.45, 360);
    const hit = this.doc
      .elementFromPoint(clientX, clientY)
      ?.closest(".pis-surface");
    const node =
      hit && this.stage.contains(hit) ? hit : this.currentRecord?.paper;
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return {
      node,
      x: (clientX - rect.left) / rect.width,
      y: (clientY - rect.top) / rect.height,
      clientX,
      clientY,
    };
  }
  placeZoomAnchor(anchor) {
    if (!anchor?.node.isConnected) return;
    const rect = anchor.node.getBoundingClientRect();
    this.scroller.scrollLeft +=
      rect.left + anchor.x * rect.width - anchor.clientX;
    this.scroller.scrollTop +=
      rect.top + anchor.y * rect.height - anchor.clientY;
  }
  startZoomPreview() {
    this.laser.clear();
    this.finishGesture();
    this.zooming = true;
    const rect = this.stage.getBoundingClientRect();
    this.previewSize = { width: rect.width, height: rect.height };
    Object.assign(this.stageFrame.style, {
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    Object.assign(this.stage.style, {
      position: "absolute",
      width: `${rect.width}px`,
      minWidth: "0",
      transformOrigin: "0 0",
    });
    this.contentEl.classList.add("pis-live-zoom");
  }
  paintZoomPreview(value, base, anchor) {
    if (!this.previewSize) return;
    const ratio = value / base;
    this.stage.style.transform = `scale(${ratio})`;
    this.stageFrame.style.width = `${this.previewSize.width * ratio}px`;
    this.stageFrame.style.height = `${this.previewSize.height * ratio}px`;
    this.placeZoomAnchor(anchor);
    this.showZoom(value);
  }
  clearZoomPreview() {
    this.zooming = false;
    this.previewSize = null;
    this.contentEl.classList.remove("pis-live-zoom");
    for (const key of [
      "position",
      "width",
      "minWidth",
      "transformOrigin",
      "transform",
    ])
      this.stage.style[key] = "";
    this.stageFrame.style.width = "";
    this.stageFrame.style.height = "";
  }
  commitZoom(zoom, anchor) {
    if (!this.pdf || this.closed) {
      this.clearZoomPreview();
      return;
    }
    this.clearZoomPreview();
    this.zoom = clamp(zoom, 0.35, 4);
    this.layoutWidth = this.scroller.clientWidth;
    this.renderWidth = this.layoutWidth;
    for (const rec of this.records) this.layoutRecord(rec, true);
    this.near.clear();
    this.placeZoomAnchor(anchor);
    this.requestRender(this.currentRecord);
    if (this.visibleObserver) {
      this.visibleObserver.disconnect();
      for (const rec of this.records) this.visibleObserver.observe(rec.el);
    }
    this.pump();
    this.updateNavigation();
    this.app.workspace.requestSaveLayout();
  }
  showZoom(zoom) {
    this.zoomLabel.textContent =
      Math.abs(zoom - 1) < 0.005 ? "Fit" : `${Math.round(zoom * 100)}%`;
    if (this.zoomInput) this.zoomInput.value = String(Math.round(zoom * 100));
  }
  zoomTo(zoom) {
    if (this.pdf) this.smoothZoom.to(zoom, this.zoomAnchorAt());
  }
  zoomBy(factor) {
    this.zoomTo(this.smoothZoom.target * factor);
  }
  setZoom(zoom) {
    this.smoothZoom?.flush();
    this.finishGesture();
    this.commitZoom(zoom, this.zoomAnchorAt());
  }
  syncCurrent() {
    if (!this.pdf || !this.records.length || this.zooming) return;
    const target =
      this.scroller.scrollTop +
      Math.min(170, this.scroller.clientHeight * 0.22);
    let low = 0,
      high = this.records.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (this.records[middle].el.offsetTop <= target) low = middle;
      else high = middle - 1;
    }
    const number = this.records[low].number;
    if (number !== this.pageNumber) {
      this.pageNumber = number;
      this.updateNavigation();
    }
    this.requestRender(this.records[low]);
    this.win.clearTimeout(this.saveLayoutTimer);
    this.saveLayoutTimer = this.win.setTimeout(
      () => this.app.workspace.requestSaveLayout(),
      220,
    );
  }
  updateNavigation() {
    this.pageInput.value = String(this.pageNumber);
    this.previousButton.disabled = !this.pdf || this.pageNumber === 1;
    this.nextButton.disabled =
      !this.pdf || this.pageNumber === this.pdf.numPages;
    this.totalLabel.textContent = this.pdf
      ? `of ${this.pdf.numPages} pages · scroll to read`
      : "Scroll to continue reading";
    this.pageBadge.textContent = this.pdf
      ? `${this.pageNumber} / ${this.pdf.numPages}`
      : "";
    this.showZoom(this.smoothZoom?.value ?? this.zoom);
    this.notesButton.setAttribute(
      "aria-pressed",
      String(Boolean(this.store?.doc.notes[this.pageNumber]?.open)),
    );
    for (const rec of this.records)
      rec.el.classList.toggle(
        "pis-active-sheet",
        rec.number === this.pageNumber,
      );
  }
  refresh() {
    if (!this.store) return;
    const anchor = this.captureAnchor();
    let geometryChanged = false;
    for (const rec of this.records) {
      const notes = this.store.doc.notes[rec.number],
        signature = notes ? `${notes.open}:${notes.width}:${notes.height}` : "";
      if (signature !== rec.notesSignature) {
        geometryChanged = true;
        this.layoutRecord(rec);
        if (this.near.has(rec.number) || rec.number === this.pageNumber)
          this.requestRender(rec);
      }
      this.repaintRecord(rec);
    }
    if (geometryChanged) this.restoreAnchor(anchor);
    this.status.textContent = this.store.error
      ? "Save conflict · export recovery JSON"
      : this.store.dirty
        ? "Saving changes…"
        : "All changes saved";
    this.status.classList.toggle("pis-error", Boolean(this.store.error));
    this.undoButton.disabled =
      !this.store.undoStack.length || Boolean(this.store.error);
    this.redoButton.disabled =
      !this.store.redoStack.length || Boolean(this.store.error);
    this.updateNavigation();
  }
  repaintRecord(rec) {
    if (!rec.ready || !this.store) return;
    for (const area of ["page", "notes"]) {
      const canvas = area === "page" ? rec.ink : rec.noteInk;
      if (!canvas) continue;
      const gesture =
        this.gesture?.rec === rec && this.gesture.area === area
          ? this.gesture
          : null;
      const items = gesture?.items || this.store.items(rec.number, area);
      const all = gesture?.stroke ? [...items, gesture.stroke] : items;
      paintAnnotations(
        canvas.getContext("2d"),
        all,
        canvas.width,
        canvas.height,
        area === "notes"
          ? this.store.doc.notes[rec.number]
          : { width: 1, height: 1 },
      );
    }
  }
  toggleNotes(number) {
    if (!this.store || this.store.error) return;
    this.smoothZoom?.flush();
    this.finishGesture();
    const rec = this.records[number - 1];
    this.store.setNotes(
      number,
      { open: !this.store.doc.notes[number]?.open },
      rec.base.height,
    );
    this.pageNumber = number;
    this.updateNavigation();
  }
  growNotes(number, dimension) {
    const notes = this.store?.doc.notes[number];
    if (!notes) return;
    this.smoothZoom?.flush();
    this.finishGesture();
    const value = clamp(
      notes[dimension] + (dimension === "width" ? 400 : 600),
      200,
      dimension === "width" ? 12000 : 24000,
    );
    this.store.setNotes(number, { [dimension]: value, open: true });
  }
  surface(event) {
    const node = event.target.closest?.(".pis-surface");
    if (!node) return null;
    const rec = this.records[Number(node.dataset.page) - 1],
      area = node.dataset.area;
    const canvas = area === "notes" ? rec?.noteInk : rec?.ink;
    if (!rec?.ready || !canvas) return null;
    return {
      rec,
      area,
      canvas,
      space:
        area === "notes"
          ? this.store.doc.notes[rec.number]
          : { width: 1, height: 1 },
    };
  }
  point(event, surface) {
    const rect = surface.canvas.getBoundingClientRect();
    return [
      clamp((event.clientX - rect.left) / rect.width) * surface.space.width,
      clamp((event.clientY - rect.top) / rect.height) * surface.space.height,
    ];
  }
  pressurePoint(event, surface) {
    const point = this.point(event, surface);
    if (event.pointerType === "pen" && this.plugin.settings.pressure) {
      const pressure = event.pressure > 0 ? event.pressure : 0.5;
      point.push(clamp(pressure ** this.plugin.settings.pressureCurve));
      this.pressureLabel.textContent = `Pen pressure ${Math.round(event.pressure * 100)}%`;
    }
    return point;
  }
  pointerDown(event) {
    if (
      !this.pdf ||
      !this.store ||
      this.exporting ||
      this.gesture ||
      (event.button !== 0 &&
        !(event.pointerType === "pen" && [2, 5].includes(event.button)))
    )
      return;
    if (event.pointerType === "touch" && !this.plugin.settings.touchInk) return;
    this.smoothZoom?.flush();
    const surface = this.surface(event);
    if (!surface) return;
    if (this.tool === "laser") {
      event.preventDefault();
      event.stopPropagation();
      this.scroller.focus({ preventScroll: true });
      this.laser.down(event);
      return;
    }
    let tool = this.tool;
    if (
      event.pointerType === "pen" &&
      (event.buttons & 34 || event.button === 5)
    )
      tool = "eraser";
    if (tool === "select") return;
    if (this.store.error && tool !== "read") {
      report(Error(this.store.error));
      return;
    }
    event.preventDefault();
    if (event.pointerType === "pen") event.stopPropagation();
    this.scroller.focus({ preventScroll: true });
    this.pageNumber = surface.rec.number;
    this.updateNavigation();
    const point = this.point(event, surface);
    if (tool === "text") {
      this.addOrEditText(surface, point);
      return;
    }
    const gesture = {
      ...surface,
      id: event.pointerId,
      tool,
      page: surface.rec.number,
      items: clone(this.store.items(surface.rec.number, surface.area)),
    };
    if (tool === "read")
      Object.assign(gesture, {
        x: event.clientX,
        y: event.clientY,
        left: this.scroller.scrollLeft,
        top: this.scroller.scrollTop,
      });
    if (tool === "pen" || tool === "highlight") {
      const thickness =
        tool === "highlight"
          ? this.plugin.settings.size * 5 + 7
          : this.plugin.settings.size;
      gesture.stroke = {
        type: tool,
        color:
          tool === "highlight" && this.plugin.settings.color === "#dc4b4b"
            ? "#f2b830"
            : this.plugin.settings.color,
        width:
          surface.area === "notes"
            ? thickness
            : thickness / surface.rec.base.width,
        points: [tool === "pen" ? this.pressurePoint(event, surface) : point],
      };
    }
    this.gesture = gesture;
    surface.canvas.setPointerCapture(event.pointerId);
    if (tool === "eraser") this.eraseAt(point);
    this.repaintRecord(surface.rec);
  }
  pointerMove(event) {
    if (this.tool === "laser" && this.pdf) {
      this.laser.move(event);
      return;
    }
    const gesture = this.gesture;
    if (!gesture || gesture.id !== event.pointerId) return;
    event.preventDefault();
    if (gesture.tool === "read") {
      this.scroller.scrollLeft = gesture.left - (event.clientX - gesture.x);
      this.scroller.scrollTop = gesture.top - (event.clientY - gesture.y);
      return;
    }
    const samples =
      typeof event.getCoalescedEvents === "function"
        ? event.getCoalescedEvents()
        : [];
    for (const sample of samples.length ? samples : [event]) {
      const point =
        gesture.stroke?.type === "pen"
          ? this.pressurePoint(sample, gesture)
          : this.point(sample, gesture);
      if (gesture.stroke) {
        const last = gesture.stroke.points.at(-1);
        if (
          Math.hypot(
            (point[0] - last[0]) / gesture.space.width,
            (point[1] - last[1]) / gesture.space.height,
          ) > 0.00025 ||
          Math.abs((point[2] || 0) - (last[2] || 0)) > 0.015
        )
          gesture.stroke.points.push(point);
      } else if (gesture.tool === "eraser") this.eraseAt(point);
    }
    if (!this.paintFrame)
      this.paintFrame = this.win.requestAnimationFrame(() => {
        this.paintFrame = null;
        if (this.gesture) this.repaintRecord(this.gesture.rec);
      });
  }
  eraseAt(point) {
    const gesture = this.gesture,
      rect = gesture.canvas.getBoundingClientRect();
    gesture.items = gesture.items.filter(
      (item) =>
        !hitTest(
          item,
          point,
          rect.width,
          rect.height,
          gesture.canvas.getContext("2d"),
          gesture.space,
        ),
    );
  }
  pointerEnd(event, commit) {
    this.laser.up(event);
    if (this.gesture?.id === event.pointerId) this.finishGesture(commit);
  }
  finishGesture(commit = true) {
    this.laser?.release();
    const gesture = this.gesture;
    if (!gesture) return;
    this.gesture = null;
    if (gesture.canvas.hasPointerCapture(gesture.id))
      gesture.canvas.releasePointerCapture(gesture.id);
    if (commit && gesture.tool !== "read") {
      const items = gesture.stroke
        ? [...gesture.items, gesture.stroke]
        : gesture.items;
      if (
        JSON.stringify(items) !==
        JSON.stringify(this.store.items(gesture.page, gesture.area))
      ) {
        try {
          this.store.change(gesture.page, items, gesture.area);
        } catch (error) {
          report(error);
        }
      }
    }
    this.repaintRecord(gesture.rec);
    const publish = gesture.rec.pendingPublish;
    gesture.rec.pendingPublish = null;
    publish?.();
    if (this.pendingResize) {
      this.pendingResize = false;
      this.relayout();
    }
  }
  editAt(event) {
    if (!["select", "read"].includes(this.tool)) return;
    const surface = this.surface(event);
    if (surface) this.addOrEditText(surface, this.point(event, surface), true);
  }
  addOrEditText(surface, point, existingOnly = false) {
    if (this.store.error) {
      report(Error(this.store.error));
      return;
    }
    const { rec, area, canvas, space } = surface,
      store = this.store;
    const rect = canvas.getBoundingClientRect();
    const existing = [...store.items(rec.number, area)]
      .reverse()
      .find(
        (item) =>
          item.type === "text" &&
          hitTest(
            item,
            point,
            rect.width,
            rect.height,
            canvas.getContext("2d"),
            space,
          ),
      );
    if (existingOnly && !existing) return;
    const width =
        area === "notes"
          ? 12 + this.plugin.settings.size * 2
          : (12 + this.plugin.settings.size * 2) / rec.base.width,
      color = this.plugin.settings.color;
    new TextModal(this.app, existing?.text || "", (text) => {
      const items = store
        .items(rec.number, area)
        .filter((item) => item !== existing);
      if (text.trim())
        items.push(
          existing
            ? { ...existing, text }
            : { type: "text", text, x: point[0], y: point[1], width, color },
        );
      try {
        store.change(rec.number, items, area);
      } catch (error) {
        report(error);
      }
    }).open();
  }
  onKey(event) {
    if (event.target.closest('input,textarea,select,[contenteditable="true"]'))
      return;
    const key = event.key.toLowerCase(),
      mod = event.ctrlKey || event.metaKey;
    if (mod && ["=", "+", "-", "0"].includes(key)) {
      event.preventDefault();
      event.stopPropagation();
      if (key === "0") this.zoomTo(1);
      else this.zoomBy(key === "-" ? 1 / 1.2 : 1.2);
      return;
    }
    if (mod && ["z", "y", "s"].includes(key)) {
      event.preventDefault();
      event.stopPropagation();
      this.finishGesture();
      if (key === "s") this.store?.save().catch(report);
      else if (key === "y" || event.shiftKey) this.store?.redo();
      else this.store?.undo();
      return;
    }
    if (mod || event.altKey) return;
    const selected = Object.entries(TOOLS).find(
      ([, value]) => value[2].toLowerCase() === key,
    );
    if (selected) {
      event.preventDefault();
      this.setTool(selected[0]);
    } else if (["arrowright", "pagedown"].includes(key)) {
      event.preventDefault();
      this.go(1).catch(report);
    } else if (["arrowleft", "pageup"].includes(key)) {
      event.preventDefault();
      this.go(-1).catch(report);
    } else if (key === "n") {
      event.preventDefault();
      this.toggleNotes(this.pageNumber);
    } else if (key === "escape") {
      this.finishGesture(false);
      this.setTool("select");
    }
  }
  async exportRecovery() {
    if (!this.store || !this.file) return;
    this.finishGesture();
    const output = await this.plugin.uniquePath(
      `${this.file.path.slice(0, -4)}.ink-recovery`,
      "json",
    );
    await this.app.vault.create(
      output,
      JSON.stringify(this.store.doc, null, 2) + "\n",
    );
    this.store.recoveredRevision = this.store.revision;
    new Notice(`Recovery annotations saved: ${output}`);
  }
  async exportPdf() {
    if (!this.pdf || !this.store || !this.file || this.exporting) return;
    this.finishGesture();
    this.exporting = true;
    const source = this.file,
      renderer = this.pdf,
      snapshot = clone(this.store.doc);
    try {
      if (!this.store.error) await this.store.save();
      const bytes = await makeAnnotatedPdf(
        await this.app.vault.readBinary(source),
        renderer,
        snapshot,
        this.doc,
        (text) => (this.status.textContent = text),
      );
      const output = await this.plugin.uniquePath(
        `${source.path.slice(0, -4)} - annotated`,
        "pdf",
      );
      await this.app.vault.createBinary(
        output,
        bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ),
      );
      new Notice(`Annotated PDF saved beside the original: ${output}`, 9000);
    } finally {
      this.exporting = false;
      this.refresh();
    }
  }
  async releaseDocument() {
    this.laser?.clear();
    this.smoothZoom?.cancel();
    this.finishGesture();
    this.closed = true;
    ++this.epoch;
    this.visibleObserver?.disconnect();
    this.visibleObserver = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
    for (const rec of this.records) this.disposeRecord(rec);
    this.near.clear();
    for (const job of this.queue) {
      job.rec.job = null;
      job.resolve();
    }
    this.queue = [];
    if (this.store) {
      const store = this.store;
      await store.save().catch(report);
      if (
        !store.listeners.size &&
        (!store.dirty || store.recoveredRevision === store.revision)
      )
        this.plugin.stores.delete(store.filePath);
      this.store = null;
    }
    if (this.loadingTask) {
      await this.loadingTask.destroy().catch(() => {});
      this.loadingTask = null;
    }
    this.pdf = null;
    this.records = [];
    if (this.paintFrame) {
      this.win.cancelAnimationFrame(this.paintFrame);
      this.paintFrame = null;
    }
    this.stage?.replaceChildren();
  }
  async onUnloadFile() {
    await this.releaseDocument();
  }
  async onClose() {
    await this.releaseDocument();
  }
}
