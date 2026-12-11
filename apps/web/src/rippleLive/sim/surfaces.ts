import { MAX_GRID_CELLS, type RippleGrid } from "../grid";

const FAR = 1e5;
const CLOSE_GAP = 20;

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
  /** The cards exactly as the page draws them. */
  const cards = new Uint8Array(MAX_GRID_CELLS);
  /** Cards plus the slits between them that are too narrow to animate. */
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

  /**
   * Fills slits narrower than about twice `CLOSE_GAP` between cards, or between a
   * card and the window edge. Material jammed into a slit only shows as a bright seam.
   */
  function closeGaps(nextGrid: RippleGrid) {
    const { columns, rows, cellWidth, cellHeight, width, height } = nextGrid;
    const cells = columns * rows;
    // Chamfer distances run between cell centres; faces sit half a cell closer.
    const half = 0.25 * (cellWidth + cellHeight);
    for (let i = 0; i < cells; i++) scratch[i] = cards[i] ? 0 : FAR;
    chamfer(scratch, nextGrid);
    for (let row = 0, i = 0; row < rows; row++) {
      const y = (row + 0.5) * cellHeight;
      const edgeY = Math.min(y, height - y);
      for (let column = 0; column < columns; column++, i++) {
        const x = (column + 0.5) * cellWidth;
        const near = Math.min(scratch[i]! - half, x, width - x, edgeY) <= CLOSE_GAP;
        distance[i] = near ? FAR : 0;
      }
    }
    chamfer(distance, nextGrid);
    for (let i = 0; i < cells; i++) solid[i] = cards[i] || distance[i]! - half > CLOSE_GAP ? 1 : 0;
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

  function update(mask: Uint8Array | undefined, nextGrid: RippleGrid) {
    const cells = nextGrid.columns * nextGrid.rows;
    let changed = nextGrid !== grid;
    grid = nextGrid;
    if (!mask) {
      if (any) {
        cards.fill(0, 0, cells);
        solid.fill(0, 0, cells);
        any = false;
        changed = true;
      }
    } else {
      let found = false;
      for (let i = 0; i < cells; i++) {
        const value = mask[i]! ? 1 : 0;
        if (value) found = true;
        if (cards[i] !== value) {
          cards[i] = value;
          changed = true;
        }
      }
      any = found;
    }
    if (!changed) return;
    version++;
    if (any) {
      closeGaps(nextGrid);
      computeDistance(nextGrid);
      computeRuns(nextGrid);
    }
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
  ): Contact | undefined {
    if (!any || !grid) return;
    const x = positions[index * 2]!;
    const y = positions[index * 2 + 1]!;
    const d = distanceAt(x, y);
    if (d >= radius) return;
    const step = 0.5 * (grid.cellWidth + grid.cellHeight);
    let nx = distanceAt(x + step, y) - distanceAt(x - step, y);
    let ny = distanceAt(x, y + step) - distanceAt(x, y - step);
    const length = Math.hypot(nx, ny);
    if (length < 1e-4) {
      nx = 0;
      ny = -1;
    } else {
      nx /= length;
      ny /= length;
    }
    positions[index * 2] = x + nx * (radius - d);
    positions[index * 2 + 1] = y + ny * (radius - d);
    const vx = velocities[index * 2]!;
    const vy = velocities[index * 2 + 1]!;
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

  return {
    cards,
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
