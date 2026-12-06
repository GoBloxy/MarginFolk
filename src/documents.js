"use strict";
const {
  copy,
  mergeElements,
  PdfState,
  safeKey,
  validRegister,
  registerWins,
} = require("./merge.js");
class SharedState {
  constructor(kind, snapshot = {}) {
    this.kind = kind;
    if (kind === "pdf")
      this.pdf = new PdfState({ pages: {}, notes: {} }, "cache");
    else {
      this.elements = [];
      this.files = Object.create(null);
      this.background = { clock: -1, actor: "", value: "#ffffff" };
    }
    this.apply(snapshot);
  }
  apply(patch = {}) {
    if (this.pdf) {
      this.pdf.apply(patch);
      return;
    }
    // Shared scenes never activate embedded webpages when a friend auto-opens them.
    this.elements = mergeElements(
      this.elements,
      (Array.isArray(patch.elements) ? patch.elements : []).filter(
        (e) => e && !["embeddable", "iframe"].includes(e.type),
      ),
    );
    for (const [id, file] of Object.entries(patch.files || {}))
      if (
        safeKey(id) &&
        file &&
        typeof file.dataURL === "string" &&
        /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,/.test(
          file.dataURL,
        ) &&
        file.dataURL.length < 30 * 1024 * 1024
      )
        this.files[id] = copy({ ...file, id });
    if (
      validRegister(patch.background) &&
      /^#[\da-f]{3,8}$/i.test(patch.background.value) &&
      registerWins(patch.background, this.background)
    )
      this.background = copy(patch.background);
  }
  snapshot() {
    return this.pdf
      ? this.pdf.snapshot()
      : {
          elements: copy(this.elements),
          files: copy(this.files),
          background: copy(this.background),
        };
  }
  canonical(patch) {
    const all = this.snapshot();
    if (this.pdf)
      return {
        records: Object.fromEntries(
          Object.keys(patch.records || {})
            .filter((k) => all.records[k])
            .map((k) => [k, all.records[k]]),
        ),
        meta: Object.fromEntries(
          Object.keys(patch.meta || {})
            .filter((k) => all.meta[k])
            .map((k) => [k, all.meta[k]]),
        ),
      };
    const ids = new Set((patch.elements || []).map((e) => e.id));
    return {
      elements: all.elements.filter((e) => ids.has(e.id)),
      files: Object.fromEntries(
        Object.keys(patch.files || {})
          .filter((k) => all.files[k])
          .map((k) => [k, all.files[k]]),
      ),
      background: all.background,
    };
  }
}
module.exports = { SharedState };
