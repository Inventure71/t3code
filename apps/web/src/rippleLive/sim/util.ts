import type { RippleGrid } from "../grid";

export function clamp(value: number, low: number, high: number) {
  return value < low ? low : value > high ? high : value;
}

export function smooth(low: number, high: number, value: number) {
  const x = clamp((value - low) / (high - low), 0, 1);
  return x * x * (3 - 2 * x);
}

export function createRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(ix: number, iy: number) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1]. */
export function noise(x: number, y: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a + (a - b + d - c) * fx) * fy;
}

/** Adds a soft round mark of `radius` px, spread across neighbouring cells. */
export function stamp(
  target: Float32Array,
  { columns, rows, cellWidth, cellHeight }: RippleGrid,
  x: number,
  y: number,
  radius: number,
  amount: number,
  origin?: { x: number; y: number; mask: import("./surfaces").Surfaces },
) {
  if (radius <= 0.75 * cellWidth) {
    // Small marks split bilinearly so slow motion does not step cell to cell.
    const fx = x / cellWidth - 0.5;
    const fy = y / cellHeight - 0.5;
    const column = Math.floor(fx);
    const row = Math.floor(fy);
    const tx = fx - column;
    const ty = fy - row;
    for (let dy = 0; dy < 2; dy++) {
      const r = row + dy;
      if (r < 0 || r >= rows) continue;
      const wy = dy ? ty : 1 - ty;
      for (let dx = 0; dx < 2; dx++) {
        const c = column + dx;
        if (c < 0 || c >= columns) continue;
        const i = r * columns + c;
        target[i] = target[i]! + amount * wy * (dx ? tx : 1 - tx);
      }
    }
    return;
  }
  const left = Math.max(0, Math.floor((x - radius) / cellWidth));
  const right = Math.min(columns, Math.ceil((x + radius) / cellWidth));
  const top = Math.max(0, Math.floor((y - radius) / cellHeight));
  const bottom = Math.min(rows, Math.ceil((y + radius) / cellHeight));
  const inverse = 1 / (radius * radius);
  for (let row = top; row < bottom; row++) {
    const dy = (row + 0.5) * cellHeight - y;
    for (let column = left; column < right; column++) {
      const dx = (column + 0.5) * cellWidth - x;
      const falloff = 1 - (dx * dx + dy * dy) * inverse;
      const i = row * columns + column;
      if (falloff > 0 && (!origin || origin.mask.visible(origin.x, origin.y, x + dx, y + dy)))
        target[i] = target[i]! + amount * falloff * falloff;
    }
  }
}

/** Integrate a thin stroke in glyph space so diagonal lines keep the same weight. */
export function stroke(
  target: Float32Array,
  grid: RippleGrid,
  x: number,
  y: number,
  endX: number,
  endY: number,
  brightness: number,
) {
  const dx = endX - x;
  const dy = endY - y;
  const length = Math.hypot(dx / grid.cellWidth, dy / grid.cellHeight);
  const steps = Math.max(1, Math.ceil(1.5 * length));
  const strength = (brightness * length) / steps;
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps;
    stamp(target, grid, x + dx * t, y + dy * t, 2, strength);
  }
}
