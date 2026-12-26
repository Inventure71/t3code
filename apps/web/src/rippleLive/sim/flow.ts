import { MAX_GRID_CELLS, type RippleGrid } from "../grid";
import type { Surfaces } from "./surfaces";

const MAX_CELLS = Math.ceil(MAX_GRID_CELLS / 2) + 512;
const PRESSURE_PASSES = 22;

export type FlowEdge = "open" | "wall";
export interface FlowEdges {
  left: FlowEdge;
  right: FlowEdge;
  top: FlowEdge;
  bottom: FlowEdge;
}

/**
 * Incompressible air or water at half the glyph resolution (stable fluids).
 * Cards are solid cells, so the pressure solve turns any current aside: flow
 * goes around a card, piles up on its windward face and curls in its lee.
 */
export function createFlow() {
  const u = new Float32Array(MAX_CELLS);
  const v = new Float32Array(MAX_CELLS);
  const previousU = new Float32Array(MAX_CELLS);
  const previousV = new Float32Array(MAX_CELLS);
  const pressure = new Float32Array(MAX_CELLS);
  const divergence = new Float32Array(MAX_CELLS);
  const curl = new Float32Array(MAX_CELLS);
  const solid = new Uint8Array(MAX_CELLS);
  const scratch = new Float32Array(MAX_GRID_CELLS);
  const xWeight = new Float32Array(MAX_GRID_CELLS);
  const yWeight = new Float32Array(MAX_GRID_CELLS);
  const coarse = new Uint16Array(MAX_GRID_CELLS);
  const out = { x: 0, y: 0 };
  let columns = 1;
  let rows = 1;
  let hx = 16;
  let hy = 22;
  let grid: RippleGrid | undefined;
  let seenVersion = -1;

  function resize(next: RippleGrid) {
    if (next === grid) return;
    grid = next;
    columns = Math.ceil(next.columns / 2);
    rows = Math.ceil(next.rows / 2);
    hx = next.cellWidth * 2;
    hy = next.cellHeight * 2;
    u.fill(0);
    v.fill(0);
    pressure.fill(0);
    solid.fill(0);
    seenVersion = -1;
    // The full-resolution grid always samples the same four velocity cells.
    for (let row = 0, i = 0; row < next.rows; row++) {
      const y = Math.max(0, Math.min(rows - 1, row * 0.5 - 0.25));
      for (let column = 0; column < next.columns; column++, i++) {
        const x = Math.max(0, Math.min(columns - 1, column * 0.5 - 0.25));
        coarse[i] = Math.floor(y) * columns + Math.floor(x);
        xWeight[i] = x - Math.floor(x);
        yWeight[i] = y - Math.floor(y);
      }
    }
  }

  let mask: Surfaces | undefined;
  function syncSurfaces(surfaces: Surfaces) {
    mask = surfaces;
    if (!grid || surfaces.version === seenVersion) return;
    seenVersion = surfaces.version;
    const fine = surfaces.solid;
    const fineColumns = grid.columns;
    const fineRows = grid.rows;
    for (let row = 0, i = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++, i++) {
        let count = 0;
        for (let dy = 0; dy < 2; dy++) {
          const r = row * 2 + dy;
          if (r >= fineRows) continue;
          for (let dx = 0; dx < 2; dx++) {
            const c = column * 2 + dx;
            if (c < fineColumns && fine[r * fineColumns + c]) count++;
          }
        }
        // Two blocked quarters close a coarse cell; the narrow gaps between
        // messages stay open.
        const blocked = count >= 2 ? 1 : 0;
        if (blocked) {
          pressure[i] = 0;
          u[i] = 0;
          v[i] = 0;
        }
        solid[i] = blocked;
      }
    }
  }

  function bilinear(field: Float32Array, fx: number, fy: number) {
    fx = Math.max(0, Math.min(columns - 1.0001, fx));
    fy = Math.max(0, Math.min(rows - 1.0001, fy));
    const column = Math.floor(fx);
    const row = Math.floor(fy);
    const tx = fx - column;
    const ty = fy - row;
    const i = row * columns + column;
    const right = column + 1 < columns ? 1 : 0;
    const down = row + 1 < rows ? columns : 0;
    const top = field[i]! + (field[i + right]! - field[i]!) * tx;
    const bottom = field[i + down]! + (field[i + down + right]! - field[i + down]!) * tx;
    return top + (bottom - top) * ty;
  }

  /** Velocity in px/s at a point in grid pixels. */
  function sample(x: number, y: number) {
    const fx = x / hx - 0.5;
    const fy = y / hy - 0.5;
    out.x = bilinear(u, fx, fy);
    out.y = bilinear(v, fx, fy);
    return out;
  }

  /** Adds velocity in a soft disc, as a moving hand or a gust would. */
  function impulse(x: number, y: number, radius: number, vx: number, vy: number) {
    forEachNear(x, y, radius, (i, weight) => {
      u[i] = u[i]! + vx * weight;
      v[i] = v[i]! + vy * weight;
    });
  }

  /** Pushes outward (or with a negative strength, inward) from a point, in px/s. */
  function puff(x: number, y: number, radius: number, strength: number) {
    forEachNear(x, y, radius, (i, weight, dx, dy) => {
      const length = Math.hypot(dx, dy) || 1;
      u[i] = u[i]! + (strength * weight * dx) / length;
      v[i] = v[i]! + (strength * weight * dy) / length;
    });
  }

  function forEachNear(
    x: number,
    y: number,
    radius: number,
    apply: (i: number, weight: number, dx: number, dy: number) => void,
  ) {
    const left = Math.max(0, Math.floor((x - radius) / hx));
    const right = Math.min(columns, Math.ceil((x + radius) / hx));
    const top = Math.max(0, Math.floor((y - radius) / hy));
    const bottom = Math.min(rows, Math.ceil((y + radius) / hy));
    const inverse = 1 / (radius * radius);
    for (let row = top; row < bottom; row++) {
      const dy = (row + 0.5) * hy - y;
      for (let column = left; column < right; column++) {
        const i = row * columns + column;
        if (solid[i]) continue;
        const dx = (column + 0.5) * hx - x;
        const falloff = 1 - (dx * dx + dy * dy) * inverse;
        if (falloff > 0 && (!mask?.any || mask.visible(x, y, x + dx, y + dy)))
          apply(i, falloff * falloff, dx, dy);
      }
    }
  }

  function confine(dt: number, strength: number) {
    for (let row = 0, i = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++, i++) {
        const l = column > 0 ? i - 1 : i;
        const r = column + 1 < columns ? i + 1 : i;
        const t = row > 0 ? i - columns : i;
        const b = row + 1 < rows ? i + columns : i;
        curl[i] = (v[r]! - v[l]!) / (2 * hx) - (u[b]! - u[t]!) / (2 * hy);
      }
    }
    for (let row = 1, i = columns; row < rows - 1; row++, i += columns) {
      for (let column = 1; column < columns - 1; column++) {
        const k = i + column;
        if (solid[k]) continue;
        const gx = (Math.abs(curl[k + 1]!) - Math.abs(curl[k - 1]!)) / (2 * hx);
        const gy = (Math.abs(curl[k + columns]!) - Math.abs(curl[k - columns]!)) / (2 * hy);
        const length = Math.hypot(gx, gy) + 1e-6;
        const w = curl[k]!;
        u[k] = u[k]! + dt * strength * hx * (gy / length) * w;
        v[k] = v[k]! - dt * strength * hx * (gx / length) * w;
      }
    }
  }

  function advectVelocity(dt: number) {
    const cells = columns * rows;
    previousU.set(u.subarray(0, cells));
    previousV.set(v.subarray(0, cells));
    for (let row = 0, i = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++, i++) {
        if (solid[i]) continue;
        const fx = column - (dt * previousU[i]!) / hx;
        const fy = row - (dt * previousV[i]!) / hy;
        u[i] = bilinear(previousU, fx, fy);
        v[i] = bilinear(previousV, fx, fy);
      }
    }
  }

  function project(edges: FlowEdges) {
    const openLeft = edges.left === "open";
    const openRight = edges.right === "open";
    const openTop = edges.top === "open";
    const openBottom = edges.bottom === "open";
    const ix = 1 / (hx * hx);
    const iy = 1 / (hy * hy);
    const diagonal = 1 / (2 * ix + 2 * iy);
    for (let row = 0, i = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++, i++) {
        if (solid[i]) {
          divergence[i] = 0;
          continue;
        }
        const ul = column > 0 ? (solid[i - 1] ? 0 : u[i - 1]!) : openLeft ? u[i]! : -u[i]!;
        const ur =
          column + 1 < columns ? (solid[i + 1] ? 0 : u[i + 1]!) : openRight ? u[i]! : -u[i]!;
        const vt = row > 0 ? (solid[i - columns] ? 0 : v[i - columns]!) : openTop ? v[i]! : -v[i]!;
        const vb =
          row + 1 < rows ? (solid[i + columns] ? 0 : v[i + columns]!) : openBottom ? v[i]! : -v[i]!;
        divergence[i] = (ur - ul) / (2 * hx) + (vb - vt) / (2 * hy);
      }
    }
    for (let pass = 0; pass < PRESSURE_PASSES; pass++) {
      for (let row = 0, i = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++, i++) {
          if (solid[i]) continue;
          const p = pressure[i]!;
          const pl = column > 0 ? (solid[i - 1] ? p : pressure[i - 1]!) : openLeft ? 0 : p;
          const pr =
            column + 1 < columns ? (solid[i + 1] ? p : pressure[i + 1]!) : openRight ? 0 : p;
          const pt = row > 0 ? (solid[i - columns] ? p : pressure[i - columns]!) : openTop ? 0 : p;
          const pb =
            row + 1 < rows ? (solid[i + columns] ? p : pressure[i + columns]!) : openBottom ? 0 : p;
          pressure[i] = ((pl + pr) * ix + (pt + pb) * iy - divergence[i]!) * diagonal;
        }
      }
    }
    for (let row = 0, i = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++, i++) {
        if (solid[i]) continue;
        const p = pressure[i]!;
        const pl = column > 0 ? (solid[i - 1] ? p : pressure[i - 1]!) : openLeft ? 0 : p;
        const pr = column + 1 < columns ? (solid[i + 1] ? p : pressure[i + 1]!) : openRight ? 0 : p;
        const pt = row > 0 ? (solid[i - columns] ? p : pressure[i - columns]!) : openTop ? 0 : p;
        const pb =
          row + 1 < rows ? (solid[i + columns] ? p : pressure[i + columns]!) : openBottom ? 0 : p;
        u[i] = u[i]! - (pr - pl) / (2 * hx);
        v[i] = v[i]! - (pb - pt) / (2 * hy);
        if (!openLeft && column === 0 && u[i]! < 0) u[i] = 0;
        if (!openRight && column === columns - 1 && u[i]! > 0) u[i] = 0;
        if (!openTop && row === 0 && v[i]! < 0) v[i] = 0;
        if (!openBottom && row === rows - 1 && v[i]! > 0) v[i] = 0;
      }
    }
  }

  /** Moves the air or water forward by dt after the scene has applied its forces. */
  function advance(dt: number, surfaces: Surfaces, edges: FlowEdges, swirl = 0) {
    if (dt <= 0) return;
    syncSurfaces(surfaces);
    if (swirl) confine(dt, swirl);
    advectVelocity(dt);
    project(edges);
  }

  function fineVelocity(field: Float32Array, i: number) {
    const k = coarse[i]!;
    const tx = xWeight[i]!;
    const ty = yWeight[i]!;
    const top = field[k]! + tx * (field[k + 1]! - field[k]!);
    const bottom = field[k + columns]! + tx * (field[k + columns + 1]! - field[k + columns]!);
    return top + (bottom - top) * ty;
  }

  /**
   * Carries a full-resolution field with the flow. A trace that would start
   * inside a card keeps the local value, so nothing is carried through one.
   */
  function carry(field: Float32Array, dt: number, surfaces: Surfaces, fade = 1) {
    if (!grid || dt <= 0) return;
    const { columns: fineColumns, rows: fineRows, cellWidth, cellHeight } = grid;
    const cells = fineColumns * fineRows;
    scratch.set(field.subarray(0, cells));
    const fine = surfaces.solid;
    const blocked = surfaces.any;
    for (let row = 0, i = 0; row < fineRows; row++) {
      const y = (row + 0.5) * cellHeight;
      for (let column = 0; column < fineColumns; column++, i++) {
        if (blocked && fine[i]) {
          field[i] = scratch[i]! * fade;
          continue;
        }
        const x = (column + 0.5) * cellWidth;

        const bx = Math.max(
          0,
          Math.min(fineColumns - 1.0001, (x - dt * fineVelocity(u, i)) / cellWidth - 0.5),
        );
        const by = Math.max(
          0,
          Math.min(fineRows - 1.0001, (y - dt * fineVelocity(v, i)) / cellHeight - 0.5),
        );
        const c = Math.floor(bx);
        const r = Math.floor(by);
        const k = r * fineColumns + c;
        if (
          blocked &&
          fine[k] &&
          fine[k + 1] &&
          fine[k + fineColumns] &&
          fine[k + fineColumns + 1]
        ) {
          field[i] = scratch[i]! * fade;
          continue;
        }
        const tx = bx - c;
        const ty = by - r;
        const right = c + 1 < fineColumns ? 1 : 0;
        const down = r + 1 < fineRows ? fineColumns : 0;
        const a = blocked && fine[k] ? scratch[i]! : scratch[k]!;
        const b = blocked && fine[k + right] ? scratch[i]! : scratch[k + right]!;
        const d = blocked && fine[k + down] ? scratch[i]! : scratch[k + down]!;
        const e = blocked && fine[k + down + right] ? scratch[i]! : scratch[k + down + right]!;
        const top = a + (b - a) * tx;
        const bottom = d + (e - d) * tx;
        field[i] = (top + (bottom - top) * ty) * fade;
      }
    }
  }

  return {
    u,
    v,
    solid,
    get columns() {
      return columns;
    },
    get rows() {
      return rows;
    },
    get cellWidth() {
      return hx;
    },
    get cellHeight() {
      return hy;
    },
    resize,
    sample,
    impulse,
    puff,
    advance,
    carry,
    syncSurfaces,
  };
}

export type Flow = ReturnType<typeof createFlow>;
