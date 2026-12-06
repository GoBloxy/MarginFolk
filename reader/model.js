export const SIDECAR_SUFFIX = ".pdf-ink.json";
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const clone = (value) => JSON.parse(JSON.stringify(value));
export const newDocument = () => ({ version: 2, pages: {}, notes: {} });
export const newNotes = (height = 800) => ({
  width: 520,
  height: Math.max(800, height),
  open: true,
  items: [],
});
export const pressureWidth = (pressure) =>
  Number.isFinite(pressure) ? 0.15 + 1.7 * clamp(pressure) : 1;

export function parseDocument(text) {
  const data = JSON.parse(text);
  if (
    ![1, 2].includes(data?.version) ||
    !data.pages ||
    typeof data.pages !== "object" ||
    Array.isArray(data.pages)
  )
    throw Error(
      "Unsupported annotation file. The existing file has been preserved.",
    );
  for (const [key, items] of Object.entries(data.pages)) {
    if (!/^[1-9]\d*$/.test(key) || !Array.isArray(items))
      throw Error("Invalid annotation page.");
    validateItems(items, 1, 1);
  }
  data.notes ??= {};
  if (typeof data.notes !== "object" || Array.isArray(data.notes))
    throw Error("Invalid notes canvas.");
  for (const [page, notes] of Object.entries(data.notes)) {
    if (
      !/^[1-9]\d*$/.test(page) ||
      !notes ||
      !Number.isFinite(notes.width) ||
      !Number.isFinite(notes.height) ||
      notes.width < 200 ||
      notes.width > 12000 ||
      notes.height < 200 ||
      notes.height > 24000 ||
      typeof notes.open !== "boolean"
    )
      throw Error("Invalid notes canvas.");
    validateItems(notes.items, notes.width, notes.height);
  }
  data.version = 2;
  return data;
}
function validPoint(point, width, height) {
  return (
    Array.isArray(point) &&
    [2, 3].includes(point.length) &&
    Number.isFinite(point[0]) &&
    point[0] >= 0 &&
    point[0] <= width &&
    Number.isFinite(point[1]) &&
    point[1] >= 0 &&
    point[1] <= height &&
    (point.length === 2 ||
      (Number.isFinite(point[2]) && point[2] >= 0 && point[2] <= 1))
  );
}
function validateItems(items, width, height) {
  if (!Array.isArray(items)) throw Error("Invalid annotations.");
  for (const item of items) {
    if (
      !item ||
      !["pen", "highlight", "text"].includes(item.type) ||
      !/^#[\da-f]{6}$/i.test(item.color) ||
      !Number.isFinite(item.width) ||
      item.width <= 0 ||
      item.width > width
    )
      throw Error("Invalid annotation.");
    if (item.type === "text") {
      if (
        typeof item.text !== "string" ||
        item.text.length > 10000 ||
        !validPoint([item.x, item.y], width, height)
      )
        throw Error("Invalid text annotation.");
    } else if (
      !Array.isArray(item.points) ||
      !item.points.length ||
      !item.points.every((p) => validPoint(p, width, height))
    )
      throw Error("Invalid ink annotation.");
  }
}

export function distanceToSegment(p, a, b, aspect = 1) {
  const dx = b[0] - a[0],
    dy = (b[1] - a[1]) * aspect;
  const px = p[0] - a[0],
    py = (p[1] - a[1]) * aspect;
  const t = clamp((px * dx + py * dy) / (dx * dx + dy * dy || 1));
  return Math.hypot(px - t * dx, py - t * dy);
}

export function hitTest(
  item,
  p,
  width,
  height,
  context,
  space = { width: 1, height: 1 },
) {
  if (space.width !== 1 || space.height !== 1) {
    const normalized = { ...item, width: item.width / space.width };
    if (item.type === "text") {
      normalized.x = item.x / space.width;
      normalized.y = item.y / space.height;
    } else
      normalized.points = item.points.map((point) => [
        point[0] / space.width,
        point[1] / space.height,
      ]);
    return hitTest(
      normalized,
      [p[0] / space.width, p[1] / space.height],
      width,
      height,
      context,
    );
  }
  const tolerance = 12 / width;
  if (item.type === "text") {
    const size = item.width * width;
    context.font = `${size}px sans-serif`;
    const lines = item.text.split("\n");
    const textWidth =
      Math.max(...lines.map((line) => context.measureText(line).width)) / width;
    return (
      p[0] >= item.x - tolerance &&
      p[0] <= item.x + textWidth + tolerance &&
      p[1] >= item.y - tolerance &&
      p[1] <= item.y + (lines.length * size * 1.3) / height + tolerance
    );
  }
  const points = item.points;
  if (points.length === 1)
    return (
      distanceToSegment(p, points[0], points[0], height / width) <=
      tolerance + item.width / 2
    );
  return points.some(
    (b, i) =>
      i > 0 &&
      distanceToSegment(p, points[i - 1], b, height / width) <=
        tolerance +
          (item.width *
            Math.max(pressureWidth(b[2]), pressureWidth(points[i - 1][2]))) /
            2,
  );
}

// Coordinates belong to the page, independently of zoom, display mode, or DPI.
export function paintAnnotations(
  context,
  items,
  width,
  height,
  space = { width: 1, height: 1 },
) {
  context.clearRect(0, 0, width, height);
  const sx = width / space.width,
    sy = height / space.height;
  for (const item of items) {
    context.save();
    context.fillStyle = context.strokeStyle = item.color;
    if (item.type === "text") {
      const fontSize = item.width * sx;
      context.font = `${fontSize}px sans-serif`;
      context.textBaseline = "top";
      item.text
        .split("\n")
        .forEach((line, i) =>
          context.fillText(line, item.x * sx, item.y * sy + i * fontSize * 1.3),
        );
    } else {
      context.globalAlpha = item.type === "highlight" ? 0.3 : 1;
      context.lineWidth = item.width * sx;
      context.lineJoin = context.lineCap = "round";
      const points = item.points;
      if (item.type === "pen" && points.some((point) => point.length === 3)) {
        for (let i = 0; i < points.length; i++) {
          const point = points[i],
            previous = points[Math.max(0, i - 1)];
          context.lineWidth =
            (item.width *
              sx *
              (pressureWidth(point[2]) + pressureWidth(previous[2]))) /
            2;
          context.beginPath();
          context.moveTo(previous[0] * sx, previous[1] * sy);
          context.lineTo(point[0] * sx, point[1] * sy);
          context.stroke();
          context.beginPath();
          context.arc(
            point[0] * sx,
            point[1] * sy,
            (item.width * sx * pressureWidth(point[2])) / 2,
            0,
            Math.PI * 2,
          );
          context.fill();
        }
        context.restore();
        continue;
      }
      context.beginPath();
      context.moveTo(points[0][0] * sx, points[0][1] * sy);
      for (const p of points.slice(1)) context.lineTo(p[0] * sx, p[1] * sy);
      if (points.length === 1) {
        context.arc(
          points[0][0] * sx,
          points[0][1] * sy,
          (item.width * sx) / 2,
          0,
          Math.PI * 2,
        );
        context.fill();
      } else context.stroke();
    }
    context.restore();
  }
}

// Convert an image's bottom-left PDF coordinate system to the original PDF page.
// This inverse PDF.js viewport matrix handles rotated pages and nonzero crop boxes.
export function overlayMatrix(viewport) {
  const [a, b, c, d, e, f] = viewport.transform;
  const det = a * d - b * c;
  const w = viewport.width,
    h = viewport.height;
  return [
    (d * w) / det,
    (-b * w) / det,
    (c * h) / det,
    (-a * h) / det,
    (-c * (h - f) - d * e) / det,
    (a * (h - f) + b * e) / det,
  ];
}

export class AnnotationStore {
  constructor(vault, filePath, report) {
    this.vault = vault;
    this.filePath = filePath;
    this.report = report;
    this.doc = newDocument();
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
    this.revision = this.savedRevision = 0;
    this.lastDisk = null;
    this.chain = Promise.resolve();
    this.error = null;
  }
  get sidecarPath() {
    return this.filePath + SIDECAR_SUFFIX;
  }
  get dirty() {
    return this.revision !== this.savedRevision;
  }
  async load() {
    const file = this.vault.getAbstractFileByPath(this.sidecarPath);
    if (file) {
      this.lastDisk = await this.vault.read(file);
      this.doc = parseDocument(this.lastDisk);
    }
    return this;
  }
  subscribe(callback) {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }
  emit() {
    for (const listener of this.listeners) listener();
  }
  items(page, area = "page") {
    return area === "notes"
      ? this.doc.notes[page]?.items || []
      : this.doc.pages[page] || [];
  }
  state(page) {
    return {
      items: clone(this.items(page)),
      notes: clone(this.doc.notes[page] || null),
    };
  }
  change(page, items, area = "page") {
    const state = this.state(page);
    if (area === "notes") {
      state.notes ??= newNotes();
      state.notes.items = clone(items);
    } else state.items = clone(items);
    this.commit(page, state);
  }
  setNotes(page, patch, height = 800) {
    const state = this.state(page);
    state.notes = { ...(state.notes || newNotes(height)), ...patch };
    this.commit(page, state);
  }
  commit(page, state) {
    if (this.error) throw Error(this.error);
    this.undoStack.push({
      page,
      before: this.state(page),
      after: clone(state),
    });
    if (this.undoStack.length > 150) this.undoStack.shift();
    this.redoStack = [];
    this.apply(page, state);
  }
  apply(page, state) {
    this.doc.pages[page] = clone(state.items);
    if (state.notes) this.doc.notes[page] = clone(state.notes);
    else delete this.doc.notes[page];
    this.revision++;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.save().catch(this.report), 350);
    this.emit();
  }
  undo() {
    if (this.error) return;
    const change = this.undoStack.pop();
    if (change) {
      this.redoStack.push(change);
      this.apply(change.page, change.before);
    }
  }
  redo() {
    if (this.error) return;
    const change = this.redoStack.pop();
    if (change) {
      this.undoStack.push(change);
      this.apply(change.page, change.after);
    }
  }
  async save() {
    window.clearTimeout(this.timer);
    const operation = this.chain
      .catch(() => {})
      .then(async () => {
        if (!this.dirty) return;
        if (this.error) throw Error(this.error);
        const revision = this.revision;
        const text = JSON.stringify(this.doc, null, 2) + "\n";
        const existing = this.vault.getAbstractFileByPath(this.sidecarPath);
        if (existing) {
          await this.vault.process(existing, (current) => {
            if (current !== this.lastDisk) {
              this.error =
                "The annotation file changed outside this session. Export a recovery JSON before reopening this PDF.";
              throw Error(this.error);
            }
            return text;
          });
        } else {
          if (this.lastDisk !== null) {
            this.error =
              "The annotation file was moved or deleted. Export a recovery JSON before reopening this PDF.";
            throw Error(this.error);
          }
          await this.vault.create(this.sidecarPath, text);
        }
        this.lastDisk = text;
        this.savedRevision = revision;
        this.emit();
      });
    this.chain = operation;
    try {
      await operation;
    } catch (e) {
      this.emit();
      throw e;
    }
  }
}
