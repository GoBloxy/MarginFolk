"use strict";
const { randomUUID } = require("node:crypto");
const copy = (value) => JSON.parse(JSON.stringify(value));
const safeKey = (key) =>
  typeof key === "string" &&
  key.length < 250 &&
  !["__proto__", "prototype", "constructor"].includes(key);
function isElement(e) {
  return (
    e &&
    safeKey(e.id) &&
    typeof e.type === "string" &&
    Number.isFinite(e.version) &&
    Number.isFinite(e.versionNonce) &&
    Number.isFinite(e.x) &&
    Number.isFinite(e.y)
  );
}
function wins(next, previous) {
  if (!previous) return true;
  if (next.version !== previous.version) return next.version > previous.version;
  if (next.versionNonce !== previous.versionNonce)
    return next.versionNonce < previous.versionNonce;
  return JSON.stringify(next) > JSON.stringify(previous);
}
function mergeElements(local, remote) {
  const all = new Map(local.filter(isElement).map((e) => [e.id, e]));
  for (const element of remote || [])
    if (isElement(element) && wins(element, all.get(element.id)))
      all.set(element.id, copy(element));
  // Excalidraw's fractional index preserves layer order across simultaneous inserts.
  return [...all.values()].sort((a, b) => {
    const ai = String(a.index || ""),
      bi = String(b.index || "");
    return ai < bi ? -1 : ai > bi ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}
function registerWins(next, old) {
  return (
    !old ||
    next.clock > old.clock ||
    (next.clock === old.clock && next.actor > old.actor)
  );
}
function validRegister(reg) {
  return (
    reg &&
    Number.isSafeInteger(reg.clock) &&
    reg.clock >= 0 &&
    typeof reg.actor === "string" &&
    reg.actor.length <= 100
  );
}
class PdfState {
  constructor(doc, actor = randomUUID()) {
    this.actor = actor;
    this.clock = 0;
    this.records = Object.create(null);
    this.meta = Object.create(null);
    this.capture(doc, false);
  }
  capture(doc, bump = true) {
    const values = Object.create(null),
      meta = Object.create(null);
    for (const [page, items] of Object.entries(doc.pages || {}))
      this.collect(values, page, "page", items);
    for (const [page, notes] of Object.entries(doc.notes || {})) {
      this.collect(values, page, "notes", notes.items || []);
      meta[page] = {
        open: !!notes.open,
        width: notes.width,
        height: notes.height,
      };
    }
    const patch = { records: Object.create(null), meta: Object.create(null) };
    const before = { records: Object.create(null), meta: Object.create(null) };
    const stamp = bump ? ++this.clock : 0;
    for (const key of new Set([
      ...Object.keys(this.records),
      ...Object.keys(values),
    ])) {
      const value = values[key] || null,
        old = this.records[key]?.value || null;
      if (JSON.stringify(value) === JSON.stringify(old)) continue;
      before.records[key] = copy(old);
      this.records[key] = patch.records[key] = {
        clock: stamp,
        actor: this.actor,
        value: copy(value),
      };
    }
    for (const key of new Set([
      ...Object.keys(this.meta),
      ...Object.keys(meta),
    ])) {
      const value = meta[key] || null,
        old = this.meta[key]?.value || null;
      if (JSON.stringify(value) === JSON.stringify(old)) continue;
      before.meta[key] = copy(old);
      this.meta[key] = patch.meta[key] = {
        clock: stamp,
        actor: this.actor,
        value: copy(value),
      };
    }
    return { patch, before };
  }
  collect(values, page, area, items) {
    if (!/^\d+$/.test(page)) return;
    items.forEach((item, index) => {
      if (!safeKey(item.togetherId)) item.togetherId = randomUUID();
      values[`${page}/${area}/${item.togetherId}`] = {
        ...copy(item),
        togetherOrder: item.togetherOrder ?? index,
      };
      item.togetherOrder ??= index;
    });
  }
  apply(patch) {
    for (const kind of ["meta", "records"])
      for (const [key, reg] of Object.entries(patch?.[kind] || {})) {
        if (!safeKey(key) || !validRegister(reg)) continue;
        if (kind === "records" && !/^[1-9]\d*\/(page|notes)\/[\w-]+$/.test(key))
          continue;
        if (kind === "meta" && !/^[1-9]\d*$/.test(key)) continue;
        if (
          reg.value !== null &&
          (typeof reg.value !== "object" || Array.isArray(reg.value))
        )
          continue;
        if (reg.value && kind === "records") {
          const [page, area] = key.split("/"),
            space =
              area === "page"
                ? { width: 1, height: 1 }
                : this.meta[page]?.value || { width: 600, height: 800 };
          if (!validAnnotation(reg.value, space.width, space.height)) continue;
        }
        if (
          reg.value &&
          kind === "meta" &&
          (!Number.isFinite(reg.value.width) ||
            !Number.isFinite(reg.value.height) ||
            reg.value.width < 200 ||
            reg.value.width > 12000 ||
            reg.value.height < 200 ||
            reg.value.height > 24000 ||
            typeof reg.value.open !== "boolean")
        )
          continue;
        this.clock = Math.max(this.clock, reg.clock);
        if (registerWins(reg, this[kind][key])) this[kind][key] = copy(reg);
      }
  }
  restore(values) {
    const patch = { records: Object.create(null), meta: Object.create(null) };
    const clock = ++this.clock;
    for (const kind of ["records", "meta"])
      for (const [key, value] of Object.entries(values[kind] || {})) {
        patch[kind][key] = { clock, actor: this.actor, value: copy(value) };
      }
    this.apply(patch);
    return patch;
  }
  snapshot() {
    return { records: copy(this.records), meta: copy(this.meta) };
  }
  project(doc) {
    const pages = Object.create(null),
      notes = Object.create(null);
    for (const [key, reg] of Object.entries(this.meta))
      if (reg.value) notes[key] = { ...copy(reg.value), items: [] };
    for (const [key, reg] of Object.entries(this.records)) {
      if (!reg.value) continue;
      const [page, area] = key.split("/");
      if (area === "page") (pages[page] ||= []).push(copy(reg.value));
      else
        (notes[page] ||= {
          open: true,
          width: 600,
          height: 800,
          items: [],
        }).items.push(copy(reg.value));
    }
    const sort = (items) =>
      items.sort(
        (a, b) =>
          a.togetherOrder - b.togetherOrder ||
          a.togetherId.localeCompare(b.togetherId),
      );
    Object.values(pages).forEach(sort);
    Object.values(notes).forEach((n) => sort(n.items));
    doc.pages = pages;
    doc.notes = notes;
  }
}
function validAnnotation(item, maxX, maxY) {
  if (
    !["pen", "highlight", "text"].includes(item.type) ||
    !/^#[\da-f]{6}$/i.test(item.color) ||
    !Number.isFinite(item.width) ||
    item.width <= 0 ||
    item.width > maxX
  )
    return false;
  const point = (p) =>
    Array.isArray(p) &&
    [2, 3].includes(p.length) &&
    Number.isFinite(p[0]) &&
    Number.isFinite(p[1]) &&
    p[0] >= 0 &&
    p[0] <= maxX &&
    p[1] >= 0 &&
    p[1] <= maxY &&
    (p.length === 2 || (Number.isFinite(p[2]) && p[2] >= 0 && p[2] <= 1));
  if (item.type === "text")
    return (
      typeof item.text === "string" &&
      item.text.length <= 10000 &&
      point([item.x, item.y])
    );
  return (
    Array.isArray(item.points) &&
    item.points.length > 0 &&
    item.points.length <= 200000 &&
    item.points.every(point)
  );
}
module.exports = {
  copy,
  safeKey,
  mergeElements,
  wins,
  PdfState,
  registerWins,
  validRegister,
};
