import { MAX_GRID_COLUMNS, type RippleGrid } from "../grid";
import type { Surfaces } from "./surfaces";

export interface StringOptions {
  /** Speed of waves along the string in px/s. */
  speed: number;
  /** Pull back towards the rest shape, in 1/s². */
  stiffness: number;
  /** Fraction of motion lost per second. */
  damping: number;
  /** Gap kept between the string and a card face, in px. */
  margin?: number;
}

/**
 * A taut string with one node per glyph column. It drifts towards a moving
 * rest shape, carries plucks along its length, and drapes over cards: a node
 * that would enter one stays on the side it came from and loses its speed into
 * the face, so the line bends around the card instead of crossing it.
 */
export function createString() {
  const y = new Float32Array(MAX_GRID_COLUMNS);
  const velocity = new Float32Array(MAX_GRID_COLUMNS);
  const force = new Float32Array(MAX_GRID_COLUMNS);
  const before = new Float32Array(MAX_GRID_COLUMNS);
  /** How firmly each node has been pressed against a surface lately, 0 to 1. */
  const touching = new Float32Array(MAX_GRID_COLUMNS);
  const pressed = new Uint8Array(MAX_GRID_COLUMNS);
  let primed = false,
    mask: Surfaces | undefined;

  function settle(
    grid: RippleGrid,
    surfaces: Surfaces,
    column: number,
    previous: number,
    margin: number,
  ) {
    const { columns, rows, cellHeight } = grid;
    const solid = surfaces.solid;
    const current = y[column]!;
    const solidRow = (value: number) => {
      const row = Math.floor(value / cellHeight);
      return row >= 0 && row < rows && solid[row * columns + column] ? row : -1;
    };
    let hit = solidRow(current);
    if (hit < 0) hit = solidRow(current + margin);
    if (hit < 0) hit = solidRow(current - margin);
    if (Math.abs(current - previous) > cellHeight) {
      const direction = Math.sign(current - previous);
      for (
        let value = previous;
        Math.abs(value - previous) < Math.abs(current - previous);
        value += direction * cellHeight
      ) {
        const crossed = solidRow(value);
        if (crossed >= 0) {
          hit = crossed;
          break;
        }
      }
    }
    if (hit < 0) return false;
    let up = hit;
    while (up >= 0 && solid[up * columns + column]) up--;
    let down = hit;
    while (down < rows && solid[down * columns + column]) down++;
    const topFace = (up + 1) * cellHeight;
    const bottomFace = down * cellHeight;
    const clearance = Math.max(0.1, margin);
    const aboveY = up >= 0 ? topFace - clearance : -Infinity;
    const belowY = down < rows ? bottomFace + clearance : Infinity;
    // Stay on the side of the card the node approached from.
    const reference = previous;
    const goUp =
      reference < topFace || (reference <= bottomFace && current - aboveY < belowY - current);
    const next = goUp && aboveY > -Infinity ? aboveY : belowY < Infinity ? belowY : aboveY;
    if (!Number.isFinite(next)) return false;
    if ((next < current && velocity[column]! > 0) || (next > current && velocity[column]! < 0))
      velocity[column] = 0;
    y[column] = next;
    return true;
  }

  function step(
    dt: number,
    grid: RippleGrid,
    surfaces: Surfaces,
    rest: Float32Array,
    options: StringOptions,
  ) {
    const { columns, cellWidth } = grid;
    if (!primed) {
      y.set(rest.subarray(0, columns));
      velocity.fill(0);
      primed = true;
    }
    mask = surfaces;
    if (dt <= 0) return;
    const substeps = Math.max(1, Math.ceil((options.speed * dt) / (0.7 * cellWidth)));
    const h = dt / substeps;
    const tension = (options.speed * options.speed) / (cellWidth * cellWidth);
    const keep = Math.exp(-options.damping * h);
    pressed.fill(0, 0, columns);
    for (let pass = 0; pass < substeps; pass++) {
      for (let column = 0; column < columns; column++) {
        const center = y[column]!;
        const hidden = surfaces.any && surfaces.isSolid((column + 0.5) * cellWidth, center);
        if (hidden) {
          velocity[column] = 0;
          continue;
        }
        const left =
          column > 0 && !surfaces.isSolid((column - 0.5) * cellWidth, y[column - 1]!)
            ? y[column - 1]!
            : center;
        const right =
          column + 1 < columns && !surfaces.isSolid((column + 1.5) * cellWidth, y[column + 1]!)
            ? y[column + 1]!
            : center;
        const acceleration =
          tension * (left + right - 2 * center) +
          options.stiffness * (rest[column]! - center) +
          force[column]!;
        // Internal friction removes kinks a few columns long, which a hard
        // contact excites and the glyph grid would show as flicker.
        const motion = velocity[column]!;
        const bend =
          (column > 0 ? velocity[column - 1]! : motion) +
          (column + 1 < columns ? velocity[column + 1]! : motion) -
          2 * motion;
        velocity[column] = (motion + 0.22 * bend + acceleration * h) * keep;
      }
      for (let column = 0; column < columns; column++) {
        before[column] = y[column]!;
        y[column] = y[column]! + velocity[column]! * h;
        if (surfaces.any && settle(grid, surfaces, column, before[column]!, options.margin ?? 0))
          pressed[column] = 1;
      }
    }
    // Contact eases in and out so a node resting on a face does not blink.
    const ease = 1 - Math.exp(-dt / 0.3);
    for (let column = 0; column < columns; column++) {
      touching[column] = touching[column]! + (pressed[column]! - touching[column]!) * ease;
    }
    force.fill(0, 0, columns);
  }

  /** Sends a transverse kick along the string, centred on x. */
  function pluck(grid: RippleGrid, x: number, width: number, amount: number) {
    const { columns, cellWidth } = grid;
    for (let column = 0; column < columns; column++) {
      if (mask && !mask.connected(Math.floor(x / cellWidth), column)) continue;
      const offset = ((column + 0.5) * cellWidth - x) / width;
      velocity[column] = velocity[column]! + amount * Math.exp(-offset * offset);
    }
  }

  return {
    y,
    velocity,
    force,
    touching,
    step,
    pluck,
    reset() {
      primed = false;
    },
  };
}

export type RippleString = ReturnType<typeof createString>;
