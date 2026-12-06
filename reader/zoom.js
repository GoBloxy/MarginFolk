import { clamp } from "./model.js";

export const MIN_ZOOM = 0.35,
  MAX_ZOOM = 4;
export function wheelZoomFactor(delta, mode = 0, pageHeight = 800) {
  const pixels = delta * (mode === 1 ? 16 : mode === 2 ? pageHeight : 1);
  return Math.exp(-clamp(pixels, -240, 240) * 0.0018);
}

// One visual preview and one final sharp render for an entire input burst.
export class SmoothZoom {
  constructor(win, callbacks) {
    this.win = win;
    this.callbacks = callbacks;
    this.state = null;
    this.frame = null;
  }
  get active() {
    return Boolean(this.state);
  }
  get target() {
    return this.state?.target ?? this.callbacks.getZoom();
  }
  get value() {
    return this.state?.value ?? this.callbacks.getZoom();
  }
  to(zoom, anchor, delay = 140) {
    const target = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    if (!Number.isFinite(target)) return;
    const now = this.win.performance.now();
    if (!this.state) {
      const base = this.callbacks.getZoom();
      if (Math.abs(target - base) < 0.00001) return;
      this.callbacks.start();
      this.state = {
        base,
        value: base,
        target,
        anchor,
        last: now,
        deadline: now + delay,
      };
    } else Object.assign(this.state, { target, anchor, deadline: now + delay });
    if (this.frame === null)
      this.frame = this.win.requestAnimationFrame((time) => this.tick(time));
  }
  tick(time) {
    this.frame = null;
    const state = this.state;
    if (!state) return;
    const reduce = this.win.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const alpha = reduce
      ? 1
      : 1 - Math.exp(-Math.max(1, Math.min(64, time - state.last)) / 38);
    state.last = time;
    state.value = Math.exp(
      Math.log(state.value) +
        (Math.log(state.target) - Math.log(state.value)) * alpha,
    );
    if (Math.abs(Math.log(state.target / state.value)) < 0.0002)
      state.value = state.target;
    this.callbacks.preview(state.value, state.base, state.anchor);
    if (time >= state.deadline && state.value === state.target) this.flush();
    else this.frame = this.win.requestAnimationFrame((next) => this.tick(next));
  }
  flush() {
    if (!this.state) return;
    if (this.frame !== null) this.win.cancelAnimationFrame(this.frame);
    this.frame = null;
    const state = this.state;
    this.state = null;
    this.callbacks.commit(state.target, state.anchor);
  }
  cancel() {
    if (this.frame !== null) this.win.cancelAnimationFrame(this.frame);
    this.frame = null;
    if (this.state) {
      this.state = null;
      this.callbacks.cancel();
    }
  }
}
