import { Modal, Notice, setIcon } from "obsidian";
export const report = (error) => {
  console.error("Marginfolk:", error);
  new Notice(`Marginfolk: ${error.message || error}`, 10000);
};
export function el(doc, tag, className, text, parent) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  parent?.appendChild(node);
  return node;
}
export function button(doc, parent, label, icon, callback, text = "") {
  const node = el(doc, "button", "pis-button", "", parent);
  node.type = "button";
  node.title = label;
  node.setAttribute("aria-label", label);
  if (icon) setIcon(el(doc, "span", "pis-icon", "", node), icon);
  if (text) el(doc, "span", "", text, node);
  node.addEventListener("click", () =>
    Promise.resolve().then(callback).catch(report),
  );
  return node;
}
export function checkbox(doc, parent, label, checked, change) {
  const holder = el(doc, "label", "pis-check", "", parent);
  const input = el(doc, "input", "", "", holder);
  input.type = "checkbox";
  input.checked = checked;
  el(doc, "span", "", label, holder);
  input.addEventListener("change", () => change(input.checked));
  return input;
}
export class TextModal extends Modal {
  constructor(app, text, done) {
    super(app);
    this.initial = text;
    this.done = done;
  }
  onOpen() {
    const doc = this.contentEl.ownerDocument;
    el(
      doc,
      "h2",
      "",
      this.initial ? "Edit text note" : "Add text note",
      this.contentEl,
    );
    const input = el(doc, "textarea", "pis-note-input", "", this.contentEl);
    input.value = this.initial;
    input.maxLength = 10000;
    input.placeholder = "Write your note…";
    input.setAttribute("aria-label", "Text note");
    const actions = el(doc, "div", "pis-modal-actions", "", this.contentEl);
    button(doc, actions, "Cancel", null, () => this.close(), "Cancel");
    button(
      doc,
      actions,
      "Save note",
      "check",
      () => {
        this.done(input.value);
        this.close();
      },
      "Save note",
    ).classList.add("mod-cta");
    input.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        this.done(input.value);
        this.close();
      }
    });
    input.focus();
  }
  onClose() {
    this.contentEl.replaceChildren();
  }
}
