import { clamp } from "./model.js";

export function laserOpacity(releasedAt, now, duration) {
  if (releasedAt === null) return 1;
  return 1 - clamp((now - releasedAt) / Math.max(1, duration)) ** 0.8;
}

// A viewport overlay: no annotation-store reference and no persistence/export API.
export class LaserOverlay {
  constructor(win, parent, scroller, options) {
    this.win = win;
    this.parent = parent;
    this.scroller = scroller;
    this.options = options;
    this.canvas = parent.ownerDocument.createElement("canvas");
    this.canvas.className = "pis-laser-overlay";
    this.canvas.setAttribute("aria-hidden", "true");
    this.canvas.hidden = true;
    parent.appendChild(this.canvas);
    this.context = this.canvas.getContext("2d");
    this.strokes = [];
    this.hover = null;
    this.pointerId = null;
    this.frame = null;
    this.active = false;
    this.destroyed = false;
    this.resize();
  }
  get color() {
    const color = this.options().color;
    return ["#222222", "#ffffff"].includes(color) ? "#ff4055" : color;
  }
  get duration() {
    return clamp(Number(this.options().duration) || 1.2, 0.5, 3) * 1000;
  }
  resize() {
    if (this.destroyed) return;
    const width = this.scroller.clientWidth,
      height = this.scroller.clientHeight,
      ratio = Math.min(this.win.devicePixelRatio || 1, 2);
    if (width === this.width && height === this.height && ratio === this.ratio)
      return;
    this.clear();
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    Object.assign(this.canvas.style, {
      left: `${this.scroller.offsetLeft}px`,
      top: `${this.scroller.offsetTop}px`,
      width: `${width}px`,
      height: `${height}px`,
    });
    this.canvas.width = Math.max(1, Math.round(width * ratio));
    this.canvas.height = Math.max(1, Math.round(height * ratio));
    this.context.setTransform(ratio, 0, 0, ratio, 0, 0);
  }
  setActive(active) {
    this.active = active;
    this.canvas.hidden = !active;
    if (!active) this.clear();
  }
  point(event) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  schedule() {
    if (!this.destroyed && this.active && this.frame === null)
      this.frame = this.win.requestAnimationFrame((now) => this.paint(now));
  }
  move(event) {
    if (!this.active || this.destroyed) return;
    if (event.pointerType === "touch" && !this.options().touchInk) return;
    if (this.pointerId !== null && this.pointerId !== event.pointerId) return;
    const samples =
      typeof event.getCoalescedEvents === "function"
        ? event.getCoalescedEvents()
        : [];
    for (const sample of samples.length ? samples : [event]) {
      const point = this.point(sample);
      this.hover = point;
      const stroke = this.strokes.at(-1);
      if (this.pointerId === event.pointerId && stroke?.releasedAt === null) {
        const last = stroke.points.at(-1);
        if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 0.4)
          stroke.points.push(point);
        if (stroke.points.length > 2400)
          stroke.points.splice(0, stroke.points.length - 2400);
      }
    }
    this.schedule();
  }
  down(event) {
    if (!this.active || this.pointerId !== null) return;
    this.resize();
    this.pointerId = event.pointerId;
    const point = this.point(event);
    this.hover = point;
    this.strokes.push({
      points: [point],
      color: this.color,
      releasedAt: null,
      duration: this.duration,
    });
    if (this.strokes.length > 12) this.strokes.shift();
    this.scroller.setPointerCapture(event.pointerId);
    this.schedule();
  }
  up(event) {
    if (this.pointerId === event.pointerId) this.release();
  }
  release() {
    if (this.pointerId === null) return;
    const id = this.pointerId;
    this.pointerId = null;
    const stroke = this.strokes.at(-1);
    if (stroke && stroke.releasedAt === null)
      stroke.releasedAt = this.win.performance.now();
    if (this.scroller.hasPointerCapture(id))
      this.scroller.releasePointerCapture(id);
    this.schedule();
  }
  leave() {
    this.hover = null;
    this.schedule();
  }
  clear() {
    const dirty =
      this.pointerId !== null ||
      this.strokes.length ||
      this.hover ||
      this.frame !== null;
    this.release();
    if (this.frame !== null) this.win.cancelAnimationFrame(this.frame);
    this.frame = null;
    this.strokes = [];
    this.hover = null;
    if (dirty)
      this.context?.clearRect(
        0,
        0,
        this.width || this.canvas.width,
        this.height || this.canvas.height,
      );
  }
  path(points) {
    const ctx = this.context;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length - 1; i++)
      ctx.quadraticCurveTo(
        points[i].x,
        points[i].y,
        (points[i].x + points[i + 1].x) / 2,
        (points[i].y + points[i + 1].y) / 2,
      );
    ctx.lineTo(points.at(-1).x, points.at(-1).y);
  }
  paint(now) {
    this.frame = null;
    if (!this.active || this.destroyed) return;
    const ctx = this.context;
    ctx.clearRect(0, 0, this.width, this.height);
    this.strokes = this.strokes.filter(
      (stroke) => laserOpacity(stroke.releasedAt, now, stroke.duration) > 0,
    );
    for (const stroke of this.strokes) {
      const opacity = laserOpacity(stroke.releasedAt, now, stroke.duration),
        points = stroke.points;
      ctx.save();
      ctx.globalAlpha = opacity;
      ctx.strokeStyle = ctx.fillStyle = stroke.color;
      ctx.shadowColor = stroke.color;
      ctx.shadowBlur = 12;
      ctx.lineWidth = 3;
      ctx.lineCap = ctx.lineJoin = "round";
      if (points.length === 1) {
        ctx.beginPath();
        ctx.arc(points[0].x, points[0].y, 3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        this.path(points);
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = "#fff1f1";
        ctx.lineWidth = 0.8;
        this.path(points);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (this.hover) {
      const { x, y } = this.hover;
      ctx.save();
      ctx.shadowBlur = 16;
      ctx.shadowColor = this.color;
      ctx.fillStyle = this.color;
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(x, y, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (this.strokes.some((stroke) => stroke.releasedAt !== null))
      this.schedule();
  }
  destroy() {
    this.clear();
    this.destroyed = true;
    this.canvas.remove();
  }
}
