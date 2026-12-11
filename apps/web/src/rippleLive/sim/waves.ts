import { MAX_GRID_CELLS, type RippleGrid } from "../grid";
import type { Surfaces } from "./surfaces";

export interface WaveOptions {
  /** Wave speed in px/s. */
  speed: number;
  /** Optional per-column factor on the squared speed, for shoaling water. */
  depth?: Float32Array;
  /** Fraction of motion lost per second. */
  damping: number;
  /**
   * Smoothing of the surface motion in px²/s. It mostly removes ripples a cell
   * or two long, which the grid cannot show and which would otherwise flicker.
   */
  viscosity?: number;
  /**
   * Fraction of motion lost per second right against a card. Cards then reflect
   * about half a wave, so reflections lap at the face instead of stacking into a
   * bright standing crest along it.
   */
  wallLoss?: number;
  /** Width of the absorbing border in cells. */
  margin: number;
  /** Height the border is held to, which feeds a travelling swell into the field. */
  incoming?: (x: number, y: number) => number;
}

/**
 * A damped 2D wave equation on the glyph grid. Surfaces are reflecting walls:
 * a blocked neighbour mirrors the cell, so waves bounce off and bend around
 * cards and nothing propagates through them.
 */
export function createWaves() {
  const height = new Float32Array(MAX_GRID_CELLS);
  const velocity = new Float32Array(MAX_GRID_CELLS);
  const border = new Float32Array(MAX_GRID_CELLS);
  const target = new Float32Array(MAX_GRID_CELLS);
  const wasSolid = new Uint8Array(MAX_GRID_CELLS);
  /** How close each open cell is to a card, 1 at the face and 0 two cells out. */
  const wall = new Float32Array(MAX_GRID_CELLS);
  let borderGrid: RippleGrid | undefined;
  let borderMargin = -1;
  let seenVersion = -1;

  function prepareBorder(grid: RippleGrid, margin: number) {
    if (borderGrid === grid && borderMargin === margin) return;
    borderGrid = grid;
    borderMargin = margin;
    const { columns, rows } = grid;
    for (let row = 0, i = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++, i++) {
        const edge = Math.min(column, row, columns - 1 - column, rows - 1 - row);
        const depth = margin > 0 ? Math.max(0, 1 - edge / margin) : 0;
        border[i] = depth * depth;
      }
    }
  }

  function syncSurfaces(grid: RippleGrid, surfaces: Surfaces) {
    if (surfaces.version === seenVersion) return;
    seenVersion = surfaces.version;
    const { columns, rows } = grid;
    const { solid, distance } = surfaces;
    const reach = 1.5 * Math.max(grid.cellWidth, grid.cellHeight);
    for (let row = 0, i = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++, i++) {
        wall[i] = surfaces.any && !solid[i] ? Math.max(0, 1 - distance[i]! / reach) : 0;
        if (solid[i]) {
          height[i] = 0;
          velocity[i] = 0;
        } else if (wasSolid[i]) {
          // Water returning from under a card takes its neighbours' level
          // instead of starting a spurious wave from zero.
          let sum = 0;
          let count = 0;
          for (const neighbour of [
            column > 0 ? i - 1 : -1,
            column + 1 < columns ? i + 1 : -1,
            row > 0 ? i - columns : -1,
            row + 1 < rows ? i + columns : -1,
          ]) {
            if (neighbour < 0 || solid[neighbour] || wasSolid[neighbour]) continue;
            sum += height[neighbour]!;
            count++;
          }
          height[i] = count ? sum / count : 0;
          velocity[i] = 0;
        }
      }
    }
    wasSolid.set(solid.subarray(0, columns * rows));
  }

  function step(dt: number, grid: RippleGrid, surfaces: Surfaces, options: WaveOptions) {
    if (dt <= 0) return;
    const { columns, rows, cellWidth, cellHeight } = grid;
    prepareBorder(grid, options.margin);
    syncSurfaces(grid, surfaces);
    const solid = surfaces.solid;
    const blocked = surfaces.any;
    const { incoming, depth } = options;
    if (incoming) {
      for (let row = 0, i = 0; row < rows; row++) {
        const y = (row + 0.5) * cellHeight;
        for (let column = 0; column < columns; column++, i++) {
          target[i] = border[i]! > 0 ? incoming((column + 0.5) * cellWidth, y) : 0;
        }
      }
    }
    const reach = Math.sqrt(1 / (cellWidth * cellWidth) + 1 / (cellHeight * cellHeight));
    const substeps = Math.max(1, Math.ceil((options.speed * dt * reach) / 0.6));
    const h = dt / substeps;
    const c2 = options.speed * options.speed * h;
    const ax = c2 / (cellWidth * cellWidth);
    const ay = c2 / (cellHeight * cellHeight);
    const keep = Math.exp(-options.damping * h);
    const viscosity = options.viscosity ?? 160;
    const vx = Math.min(0.2, (viscosity * h) / (cellWidth * cellWidth));
    const vy = Math.min(0.2, (viscosity * h) / (cellHeight * cellHeight));
    const absorb = Math.min(1, 7 * h);
    const wallLoss = (options.wallLoss ?? 5) * h;
    for (let pass = 0; pass < substeps; pass++) {
      for (let row = 0, i = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++, i++) {
          if (blocked && solid[i]) continue;
          const center = height[i]!;
          let left = column > 0 ? height[i - 1]! : center;
          let right = column + 1 < columns ? height[i + 1]! : center;
          let up = row > 0 ? height[i - columns]! : center;
          let down = row + 1 < rows ? height[i + columns]! : center;
          if (blocked) {
            if (column > 0 && solid[i - 1]) left = center;
            if (column + 1 < columns && solid[i + 1]) right = center;
            if (row > 0 && solid[i - columns]) up = center;
            if (row + 1 < rows && solid[i + columns]) down = center;
          }
          const scale = depth ? depth[column]! : 1;
          const motion = velocity[i]!;
          const motionX =
            (column > 0 && !(blocked && solid[i - 1]) ? velocity[i - 1]! : motion) +
            (column + 1 < columns && !(blocked && solid[i + 1]) ? velocity[i + 1]! : motion) -
            2 * motion;
          const motionY =
            (row > 0 && !(blocked && solid[i - columns]) ? velocity[i - columns]! : motion) +
            (row + 1 < rows && !(blocked && solid[i + columns]) ? velocity[i + columns]! : motion) -
            2 * motion;
          velocity[i] =
            (motion +
              vx * motionX +
              vy * motionY +
              scale * (ax * (left + right - 2 * center) + ay * (up + down - 2 * center))) *
            keep;
        }
      }
      for (let row = 0, i = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++, i++) {
          if (blocked && solid[i]) continue;
          if (blocked && wall[i])
            velocity[i] = velocity[i]! * (1 - Math.min(1, wallLoss * wall[i]!));
          let value = height[i]! + velocity[i]! * h;
          const edge = border[i]!;
          if (edge > 0) {
            const pull = edge * absorb;
            value += (target[i]! - value) * pull;
            velocity[i] = velocity[i]! * (1 - pull);
          }
          height[i] = value;
        }
      }
    }
  }

  /** Raises (or with a negative amount, presses) the surface in a soft disc. */
  function splash(grid: RippleGrid, x: number, y: number, radius: number, amount: number) {
    deposit(height, grid, x, y, radius, amount);
  }

  /** Gives the surface a vertical kick, like a moving hull pressing on the water. */
  function push(grid: RippleGrid, x: number, y: number, radius: number, amount: number) {
    deposit(velocity, grid, x, y, radius, amount);
  }

  function deposit(
    field: Float32Array,
    { columns, rows, cellWidth, cellHeight }: RippleGrid,
    x: number,
    y: number,
    radius: number,
    amount: number,
  ) {
    const left = Math.max(0, Math.floor((x - radius) / cellWidth));
    const right = Math.min(columns, Math.ceil((x + radius) / cellWidth));
    const top = Math.max(0, Math.floor((y - radius) / cellHeight));
    const bottom = Math.min(rows, Math.ceil((y + radius) / cellHeight));
    const inverse = 1 / (radius * radius);
    for (let row = top; row < bottom; row++) {
      const dy = (row + 0.5) * cellHeight - y;
      for (let column = left; column < right; column++) {
        const dx = (column + 0.5) * cellWidth - x;
        const i = row * columns + column;
        if (wasSolid[i]) continue;
        const falloff = 1 - (dx * dx + dy * dy) * inverse;
        if (falloff > 0) field[i] = field[i]! + amount * falloff * falloff;
      }
    }
  }

  function clear() {
    height.fill(0);
    velocity.fill(0);
  }

  return { height, velocity, step, splash, push, clear };
}

export type Waves = ReturnType<typeof createWaves>;
