import { MAX_GRID_CELLS, type RippleGrid } from "../grid";

const FAR = 1e5;

export interface Contact {
  /** Unit normal pointing out of the surface. */
  nx: number;
  ny: number;
  /** Speed into the surface before the collision, in px/s. */
  impact: number;
}

/**
 * Message and preview outlines as hard boundaries on the glyph grid. Besides the
 * cell mask it keeps a signed distance field, so moving bodies get a smooth
 * normal and slide around rounded corners instead of snapping between cells.
 */
export function createSurfaces() {
  let revision: number | undefined;
  let covered = false;
  const partitions = new Int16Array(MAX_GRID_CELLS);
  const solid = new Uint8Array(MAX_GRID_CELLS);
  const distance = new Float32Array(MAX_GRID_CELLS);
  const contact: Contact = { nx: 0, ny: 0, impact: 0 };
  let grid: RippleGrid | undefined;
  let any = false;
  let version = 0;

  /** Two-pass chamfer transform: every non-zero cell gets the distance to the nearest zero cell. */
  function chamfer(field: Float32Array, { columns, rows, cellWidth, cellHeight }: RippleGrid) {
    const diagonal = Math.hypot(cellWidth, cellHeight);
    const cells = columns * rows;
    for (let row = 0, i = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++, i++) {
        let best = field[i]!;
        if (!best) continue;
        if (column > 0) best = Math.min(best, field[i - 1]! + cellWidth);
        if (row > 0) {
          best = Math.min(best, field[i - columns]! + cellHeight);
          if (column > 0) best = Math.min(best, field[i - columns - 1]! + diagonal);
          if (column + 1 < columns) best = Math.min(best, field[i - columns + 1]! + diagonal);
        }
        field[i] = best;
      }
    }
    for (let row = rows - 1, i = cells - 1; row >= 0; row--) {
      for (let column = columns - 1; column >= 0; column--, i--) {
        let best = field[i]!;
        if (!best) continue;
        if (column + 1 < columns) best = Math.min(best, field[i + 1]! + cellWidth);
        if (row + 1 < rows) {
          best = Math.min(best, field[i + columns]! + cellHeight);
          if (column + 1 < columns) best = Math.min(best, field[i + columns + 1]! + diagonal);
          if (column > 0) best = Math.min(best, field[i + columns - 1]! + diagonal);
        }
        field[i] = best;
      }
    }
  }

  function computeDistance(nextGrid: RippleGrid) {
    const cells = nextGrid.columns * nextGrid.rows;
    for (let i = 0; i < cells; i++) distance[i] = solid[i] ? 0 : FAR;
    chamfer(distance, nextGrid);
    for (let i = 0; i < cells; i++) scratch[i] = solid[i] ? FAR : 0;
    chamfer(scratch, nextGrid);
    // Cell centres sit half a cell from the boundary between them.
    const half = 0.25 * (nextGrid.cellWidth + nextGrid.cellHeight);
    for (let i = 0; i < cells; i++) {
      distance[i] = solid[i] ? half - scratch[i]! : distance[i]! - half;
    }
  }
  const scratch = new Float32Array(MAX_GRID_CELLS);
  /** For each solid cell, the first and last column of its horizontal run. */
  const runStart = new Int16Array(MAX_GRID_CELLS);
  const runEnd = new Int16Array(MAX_GRID_CELLS);

  function computeRuns({ columns, rows }: RippleGrid) {
    for (let row = 0; row < rows; row++) {
      const base = row * columns;
      for (let column = 0; column < columns;) {
        if (!solid[base + column]) {
          column++;
          continue;
        }
        let end = column;
        while (end + 1 < columns && solid[base + end + 1]) end++;
        for (let c = column; c <= end; c++) {
          runStart[base + c] = column;
          runEnd[base + c] = end;
        }
        column = end + 1;
      }
    }
  }

  function update(mask: Uint8Array | undefined, nextGrid: RippleGrid, nextRevision?: number) {
    if (grid === nextGrid && nextRevision !== undefined && revision === nextRevision) return;
    revision = nextRevision;
    const cells = nextGrid.columns * nextGrid.rows;
    let changed = nextGrid !== grid;
    grid = nextGrid;
    let count = 0;
    if (mask) {
      for (let i = 0; i < cells; i++) {
        const value = mask[i] ? 1 : 0;
        count += value;
        if (solid[i] !== value) {
          solid[i] = value;
          changed = true;
        }
      }
    } else if (any || changed) {
      solid.fill(0, 0, cells);
      changed = true;
    }
    if (!changed) return;
    version++;
    any = count > 0;
    covered = count === cells;
    if (any) {
      // Fully closed columns divide the one-dimensional string solvers.
      let region = 0;
      for (let c = 0; c < nextGrid.columns; c++) {
        let i = c;
        while (i < cells && solid[i]) i += nextGrid.columns;
        partitions[c] = i >= cells ? -++region : region;
      }
      computeDistance(nextGrid);
      computeRuns(nextGrid);
    }
  }

  // A clipped message can be taller than the window. Search the open ends of
  // each row, including the side edges of blocks that extend offscreen.
  function nearestOpen(x: number, y: number) {
    if (!grid || covered) return;
    if (!isSolid(x, y)) return { x, y };
    const { rows, columns, cellWidth, cellHeight } = grid;
    const column = Math.floor(x / cellWidth);
    let best = Infinity;
    let bx = x;
    let by = y;
    for (let row = 0; row < rows; row++) {
      const cy = (row + 0.5) * cellHeight;
      const dy = (y - cy) ** 2;
      if (dy >= best) continue;
      const i = row * columns + column;
      let cx = x;
      if (solid[i]) {
        const left = runStart[i]! > 0 ? (runStart[i]! - 0.5) * cellWidth : -Infinity;
        const right = runEnd[i]! + 1 < columns ? (runEnd[i]! + 1.5) * cellWidth : Infinity;
        cx = x - left < right - x ? left : right;
      }
      const d = dy + (cx - x) ** 2;
      if (d < best) {
        best = d;
        bx = cx;
        by = cy;
      }
    }
    return { x: bx, y: by };
  }

  /** Signed distance to the nearest surface in px, positive in open space. */
  function distanceAt(x: number, y: number) {
    if (!any || !grid) return FAR;
    const { columns, rows, cellWidth, cellHeight } = grid;
    const fx = Math.max(0, Math.min(columns - 1.001, x / cellWidth - 0.5));
    const fy = Math.max(0, Math.min(rows - 1.001, y / cellHeight - 0.5));
    const column = Math.floor(fx);
    const row = Math.floor(fy);
    const tx = fx - column;
    const ty = fy - row;
    const i = row * columns + column;
    const right = column + 1 < columns ? 1 : 0;
    const down = row + 1 < rows ? columns : 0;
    const top = distance[i]! + (distance[i + right]! - distance[i]!) * tx;
    const bottom = distance[i + down]! + (distance[i + down + right]! - distance[i + down]!) * tx;
    return top + (bottom - top) * ty;
  }

  /**
   * For a point on a card, the signed distance in px to the nearer side end of
   * that card, negative when the left end is nearer. Lets resting material slide
   * off a shelf the short way, as it would off a slightly uneven ledge.
   */
  function nearerEnd(x: number, y: number) {
    if (!isSolid(x, y) || !grid) return 0;
    const { columns, cellWidth, cellHeight } = grid;
    const i = Math.floor(y / cellHeight) * columns + Math.floor(x / cellWidth);
    const left = x - runStart[i]! * cellWidth;
    const right = (runEnd[i]! + 1) * cellWidth - x;
    return left < right ? -left : right;
  }

  function isSolid(x: number, y: number) {
    if (!any || !grid || x < 0 || y < 0 || x >= grid.width || y >= grid.height) return false;
    return (
      solid[Math.floor(y / grid.cellHeight) * grid.columns + Math.floor(x / grid.cellWidth)] === 1
    );
  }

  /**
   * Keeps a round body of the given radius out of every surface. Normal speed is
   * reflected with `bounce`, tangential speed keeps `slide` of its value, and the
   * body is moved to the surface rather than pushed by a force, so it never jitters.
   */
  function collide(
    positions: Float32Array,
    velocities: Float32Array,
    index: number,
    radius: number,
    bounce: number,
    slide: number,
    dt = 0,
  ): Contact | undefined {
    if (!any || !grid || covered) return;
    const vx = velocities[index * 2]!;
    const vy = velocities[index * 2 + 1]!;
    let x = positions[index * 2]!;
    let y = positions[index * 2 + 1]!;
    let d = distanceAt(x, y);
    const step = Math.min(grid.cellWidth, grid.cellHeight) * 0.5;
    const travel = Math.max(Math.abs(vx), Math.abs(vy)) * dt;
    // Test the incoming side before the endpoint can cross a thin wall.
    if (travel > step && d < radius + 1.5 * travel) {
      const steps = Math.min(256, Math.ceil(travel / step));
      for (let n = steps - 1; n > 0; n--) {
        const t = (dt * n) / steps;
        const hit = distanceAt(x - vx * t, y - vy * t);
        if (hit >= radius) continue;
        x -= vx * t;
        y -= vy * t;
        d = hit;
        break;
      }
    }
    if (d >= radius) return;
    let nx = distanceAt(x + step, y) - distanceAt(x - step, y);
    let ny = distanceAt(x, y + step) - distanceAt(x, y - step);
    let length = Math.hypot(nx, ny);
    if (d < -step || (length < 1e-4 && isSolid(x, y))) {
      const open = nearestOpen(x, y);
      if (!open) return;
      nx = open.x - x;
      ny = open.y - y;
      length = Math.hypot(nx, ny);
      x = open.x;
      y = open.y;
      d = distanceAt(x, y);
    }
    if (length < 1e-4) return;
    nx /= length;
    ny /= length;
    const push = Math.max(0, radius - d);
    positions[index * 2] = x + nx * push;
    positions[index * 2 + 1] = y + ny * push;
    if (isSolid(positions[index * 2]!, positions[index * 2 + 1]!)) {
      const open = nearestOpen(x, y);
      if (open) {
        positions[index * 2] = open.x;
        positions[index * 2 + 1] = open.y;
      }
    }
    const normal = vx * nx + vy * ny;
    contact.nx = nx;
    contact.ny = ny;
    contact.impact = Math.max(0, -normal);
    if (normal < 0) {
      const tx = vx - normal * nx;
      const ty = vy - normal * ny;
      velocities[index * 2] = tx * slide - normal * bounce * nx;
      velocities[index * 2 + 1] = ty * slide - normal * bounce * ny;
    }
    return contact;
  }

  // Stop local brushes and point forces at the first intercepted card.
  function visible(x: number, y: number, u: number, v: number) {
    if (!any || !grid) return true;
    const dx = u - x,
      dy = v - y;
    const n = Math.ceil(
      Math.max(Math.abs(dx) / grid.cellWidth, Math.abs(dy) / grid.cellHeight) * 1.5,
    );
    for (let j = 1; j <= n; j++) if (isSolid(x + (dx * j) / n, y + (dy * j) / n)) return false;
    return true;
  }
  return {
    connected: (a: number, b: number) => !any || partitions[a] === partitions[b],
    visible,
    nearestOpen,
    solid,
    distance,
    update,
    distanceAt,
    isSolid,
    nearerEnd,
    collide,
    get any() {
      return any;
    },
    get version() {
      return version;
    },
  };
}

export type Surfaces = ReturnType<typeof createSurfaces>;
