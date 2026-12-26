import { MAX_GRID_COLUMNS, type RippleGrid } from "../grid";
import type { Surfaces } from "../sim/surfaces";
import { clamp, createRandom, smooth, stamp } from "../sim/util";
import type { SceneFrame, Simulation } from "./types";

const REST = 0.63;
const SPEED = 215;
const GRAVITY = 980;
const PERIOD = 2.6;
const SET_SECONDS = 8;
/** Squared wave-speed ratio under a card; 16 reflects about 60% of a crest. */
const SLAB = 16;
const MAX_DROPS = 480;
const MAX_BUBBLES = 48;

/**
 * A sea wall seen from the side. Swell sets roll in from the left and slam
 * into the window's right edge, or into any card standing in the water, and
 * the impact throws spray up and back. Spray is ballistic: it climbs, hits
 * cards on the way, and falls back into the sea where it lands.
 */
export function createBreakwater(_grid: RippleGrid): Simulation {
  const random = createRandom(4513);
  const eta = new Float32Array(MAX_GRID_COLUMNS);
  const rise = new Float32Array(MAX_GRID_COLUMNS);
  const foam = new Float32Array(MAX_GRID_COLUMNS);
  const blocked = new Uint8Array(MAX_GRID_COLUMNS);
  const wasBlocked = new Uint8Array(MAX_GRID_COLUMNS);
  let wallsKnown = false;
  const ceiling = new Float32Array(MAX_GRID_COLUMNS);
  const lastCrash = new Float32Array(MAX_GRID_COLUMNS).fill(-Infinity);
  const drops = new Float32Array(MAX_DROPS * 2);
  const dropVelocity = new Float32Array(MAX_DROPS * 2);
  const dropSize = new Float32Array(MAX_DROPS);
  const dropAge = new Float32Array(MAX_DROPS);
  let dropCount = 0;
  const bubbles = new Float32Array(MAX_BUBBLES * 2);
  const bubbleVelocity = new Float32Array(MAX_BUBBLES * 2);
  const bubbleSize = new Float32Array(MAX_BUBBLES);
  let bubbleCount = 0;
  let waterline = 400;

  function surfaceAt(grid: RippleGrid, x: number) {
    const column = clamp(Math.floor(x / grid.cellWidth), 0, grid.columns - 1);
    return waterline - eta[column]!;
  }

  function throwDrop(x: number, y: number, vx: number, vy: number, size: number) {
    if (dropCount >= MAX_DROPS) return;
    drops[dropCount * 2] = x;
    drops[dropCount * 2 + 1] = y;
    dropVelocity[dropCount * 2] = vx;
    dropVelocity[dropCount * 2 + 1] = vy;
    dropSize[dropCount] = size;
    dropAge[dropCount] = 0;
    dropCount++;
  }

  function release(x: number, y: number, size: number) {
    if (bubbleCount >= MAX_BUBBLES) return;
    bubbles[bubbleCount * 2] = x;
    bubbles[bubbleCount * 2 + 1] = y;
    bubbleVelocity[bubbleCount * 2] = 0;
    bubbleVelocity[bubbleCount * 2 + 1] = -40;
    bubbleSize[bubbleCount] = size;
    bubbleCount++;
  }

  /** A wave front stopped by a face: a sheet of water thrown up and back. */
  function crash(x: number, y: number, direction: number, energy: number) {
    const count = Math.round(clamp(40 + 150 * energy, 30, 210));
    for (let n = 0; n < count; n++) {
      const lift = random();
      const sheet = n < count * 0.35;
      const up = (sheet ? 360 : 200) + (sheet ? 520 : 380) * energy * (0.45 + 0.55 * lift);
      const back = (sheet ? 70 : 90) + 280 * random() * (0.4 + energy);
      throwDrop(
        x + direction * 3 * random(),
        y + 10 * (random() - 0.3),
        -direction * back + 40 * (random() - 0.5),
        -up,
        sheet ? 2.4 + 2 * random() : 1 + 1.6 * random(),
      );
    }
  }

  /** Water hit from above by a stone or a falling drop: a crown and a crater. */
  function splashDown(grid: RippleGrid, x: number, size: number, speed: number) {
    const energy = clamp((size * speed) / 2600, 0.05, 1);
    const y = surfaceAt(grid, x);
    const count = Math.round(6 + 60 * energy);
    for (let n = 0; n < count; n++) {
      const side = random() < 0.5 ? -1 : 1;
      throwDrop(
        x + side * 4 * random(),
        y - 2,
        side * (50 + 190 * random()),
        -(150 + 420 * energy * random()),
        1 + 1.4 * random(),
      );
    }
    const column = Math.floor(x / grid.cellWidth);
    for (let c = column - 4; c <= column + 4; c++) {
      if (c < 0 || c >= grid.columns || blocked[c]) continue;
      rise[c] = rise[c]! - 220 * energy * Math.exp(-(((c - column) / 2.2) ** 2));
    }
  }

  const sealed = new Uint8Array(blocked.length);
  let wallVersion = -1;
  function findWalls(grid: RippleGrid, surfaces: Surfaces) {
    if (wallVersion === surfaces.version) return;
    wallVersion = surfaces.version;
    const { columns, rows, cellHeight } = grid;
    const waterRow = Math.floor(waterline / cellHeight);
    wasBlocked.set(blocked.subarray(0, columns));
    for (let column = 0; column < columns; column++) {
      sealed[column] = 0;
      blocked[column] = 0;
      ceiling[column] = -Infinity;
      if (!surfaces.any) continue;
      const solid = surfaces.solid;
      for (let row = Math.max(0, waterRow - 1); row <= Math.min(rows - 1, waterRow + 1); row++) {
        if (solid[row * columns + column]) blocked[column] = 1;
      }
      sealed[column] = 0;
      if (blocked[column]) {
        let row = 0;
        while (row < rows && solid[row * columns + column]) row++;
        if (row === rows) sealed[column] = 1;
        continue;
      }
      for (let row = waterRow - 2; row >= Math.max(0, waterRow - 12); row--) {
        if (solid[row * columns + column]) {
          ceiling[column] = (row + 1) * cellHeight;
          break;
        }
      }
    }
    if (wallsKnown) displace(grid);
    wallsKnown = true;
  }

  /**
   * A card moving into the water shoves it aside: the sea bulges up on both
   * sides of the card and splashes. A card leaving lets the water rush back in.
   */
  function displace(grid: RippleGrid) {
    const { columns, cellWidth } = grid;
    for (let start = 0; start < columns;) {
      const entering = blocked[start]! && !wasBlocked[start]!;
      const leaving = !blocked[start]! && wasBlocked[start]!;
      if (!entering && !leaving) {
        start++;
        continue;
      }
      let end = start;
      while (
        end + 1 < columns &&
        blocked[end + 1] === blocked[start] &&
        wasBlocked[end + 1] === wasBlocked[start]
      )
        end++;
      const span = end - start + 1;
      if (entering) {
        const push = Math.min(260, 50 + 9 * span);
        for (const [side, face, direction] of [
          [start - 1, start * cellWidth, -1],
          [end + 1, (end + 1) * cellWidth, 1],
        ] as const) {
          if (side < 0 || side >= columns || blocked[side]) continue;
          rise[side] = rise[side]! + push;
          foam[side] = Math.min(1.4, foam[side]! + 0.6);
          crash(face, waterline - eta[side]!, -direction, Math.min(0.8, span / 40));
        }
      } else {
        for (let c = start; c <= end; c++) {
          eta[c] = -8;
          rise[c] = -40;
        }
      }
      start = end + 1;
    }
  }

  function moveWater(frame: SceneFrame) {
    const { grid, dt, time } = frame;
    const { columns, cellWidth } = grid;
    const fastest = blocked.subarray(0, columns).includes(1) ? SPEED * Math.sqrt(SLAB) : SPEED;
    const substeps = Math.max(1, Math.ceil((fastest * dt) / (0.7 * cellWidth)));
    const h = dt / substeps;
    const tension = (SPEED * SPEED) / (cellWidth * cellWidth);
    const keep = Math.exp(-0.06 * h);
    const omega = (2 * Math.PI) / PERIOD;
    const k = omega / SPEED;
    for (let pass = 0; pass < substeps; pass++) {
      const now = time - dt + (pass + 1) * h;
      for (let column = 0; column < columns; column++) {
        if (sealed[column]) {
          eta[column] = rise[column] = 0;
          continue;
        }
        const center = eta[column]!;
        const left = column > 0 && !sealed[column - 1] ? eta[column - 1]! : center;
        const right = column + 1 < columns && !sealed[column + 1] ? eta[column + 1]! : center;
        // A card in the water is a stiff slab: most of a crest piles up and
        // reflects at its face, and a smaller swell passes on beneath it.
        const stiffness = blocked[column] ? SLAB : 1;
        const motion = rise[column]!;
        const bend =
          (column > 0 && !sealed[column - 1] ? rise[column - 1]! : motion) +
          (column + 1 < columns && !sealed[column + 1] ? rise[column + 1]! : motion) -
          2 * motion;
        rise[column] =
          (motion + 0.12 * bend + stiffness * tension * (left + right - 2 * center) * h) * keep;
      }
      for (let column = 0; column < columns; column++) {
        let value = eta[column]! + rise[column]! * h;
        if (column < 7) {
          const x = (column + 0.5) * cellWidth;
          const travel = now - x / SPEED;
          const set = Math.max(0, Math.sin((2 * Math.PI * travel) / SET_SECONDS));
          const swell =
            ((12 + 78 * set * set) * (1 + 0.36 * frame.scroll) + 89 * frame.special) *
            Math.sin(k * x - omega * now);
          const pull = (1 - column / 7) * Math.min(1, 9 * h);
          value += (swell - value) * pull;
          rise[column] = rise[column]! * (1 - pull);
        }
        eta[column] = value;
      }
    }
  }

  function checkImpacts(frame: SceneFrame) {
    const { grid, time, dt } = frame;
    const { columns, cellWidth } = grid;
    for (let column = 0; column < columns; column++) {
      foam[column] = foam[column]! * Math.exp(-dt / 1.6);
      if (blocked[column]) continue;
      const surface = waterline - eta[column]!;
      if (surface < ceiling[column]!) {
        // The crest slams into the underside of a card above the water.
        const speed = rise[column]!;
        eta[column] = waterline - ceiling[column]!;
        if (speed > 60 && time - lastCrash[column]! > 0.5) {
          lastCrash[column] = time;
          for (let n = 0; n < 8; n++) {
            const side = random() < 0.5 ? -1 : 1;
            throwDrop(
              (column + 0.5) * cellWidth,
              ceiling[column]! + 3,
              side * (120 + 160 * random()),
              60 * random(),
              1.2 + random(),
            );
          }
          foam[column] = Math.min(1.4, foam[column]! + 0.6);
        }
        rise[column] = -0.3 * Math.max(0, speed);
      }
      const wallRight = column + 1 >= columns || blocked[column + 1];
      const wallLeft = column > 0 && blocked[column - 1];
      if (!wallRight && !wallLeft) continue;
      foam[column] = Math.min(1.3, foam[column]! + 0.006 * Math.abs(rise[column]!) * dt);
      const height = eta[column]!;
      const speed = rise[column]!;
      if (height > 16 && speed > 45 && time - lastCrash[column]! > 0.8) {
        lastCrash[column] = time;
        const energy = clamp((height - 10) / 50 + (speed - 45) / 240, 0.15, 1.3);
        const face = wallRight ? (column + 1) * cellWidth - 1 : column * cellWidth + 1;
        crash(face, waterline - height, wallRight ? 1 : -1, energy);
        for (let c = column - 6; c <= column + 6; c++) {
          if (c >= 0 && c < columns) foam[c] = Math.min(1.4, foam[c]! + 0.9 * energy);
        }
      }
    }
    // Steep, tall fronts spill whitewater before they reach anything.
    for (let column = 1; column < columns; column++) {
      if (blocked[column] || blocked[column - 1]) continue;
      const steep = eta[column - 1]! - eta[column]!;
      if (eta[column - 1]! > 24 && steep > 7)
        foam[column] = Math.min(1.2, foam[column]! + 2.2 * dt);
    }
  }

  function moveDrops(frame: SceneFrame) {
    const { grid, dt, surfaces } = frame;
    for (let i = 0; i < dropCount; i++) {
      dropAge[i] = dropAge[i]! + dt;
      dropVelocity[i * 2 + 1] = dropVelocity[i * 2 + 1]! + GRAVITY * (1 + 0.18 * frame.scroll) * dt;
      const drag = Math.exp(-(0.35 + 0.25 / dropSize[i]!) * dt);
      dropVelocity[i * 2] = dropVelocity[i * 2]! * drag;
      drops[i * 2] = drops[i * 2]! + dropVelocity[i * 2]! * dt;
      drops[i * 2 + 1] = drops[i * 2 + 1]! + dropVelocity[i * 2 + 1]! * dt;
      surfaces.collide(drops, dropVelocity, i, 2 + dropSize[i]!, 0.25, 0.75, dt);
      const x = drops[i * 2]!;
      const y = drops[i * 2 + 1]!;
      let gone = x < -10 || x > grid.width + 10 || dropAge[i]! > 4;
      if (!gone && dropVelocity[i * 2 + 1]! > 0 && y >= surfaceAt(grid, x)) {
        const column = clamp(Math.floor(x / grid.cellWidth), 0, grid.columns - 1);
        if (!blocked[column]) {
          if (dropSize[i]! > 5) splashDown(grid, x, dropSize[i]!, dropVelocity[i * 2 + 1]!);
          else {
            rise[column] = rise[column]! - 4 * dropSize[i]!;
            foam[column] = Math.min(1.3, foam[column]! + 0.025 * dropSize[i]!);
          }
        }
        gone = true;
      }
      if (gone) {
        dropCount--;
        drops[i * 2] = drops[dropCount * 2]!;
        drops[i * 2 + 1] = drops[dropCount * 2 + 1]!;
        dropVelocity[i * 2] = dropVelocity[dropCount * 2]!;
        dropVelocity[i * 2 + 1] = dropVelocity[dropCount * 2 + 1]!;
        dropSize[i] = dropSize[dropCount]!;
        dropAge[i] = dropAge[dropCount]!;
        i--;
      }
    }
  }

  function moveBubbles(frame: SceneFrame) {
    const { grid, dt, surfaces, time } = frame;
    for (let i = 0; i < bubbleCount; i++) {
      const size = bubbleSize[i]!;
      bubbleVelocity[i * 2 + 1] =
        bubbleVelocity[i * 2 + 1]! +
        (-(90 + 25 * size) - bubbleVelocity[i * 2 + 1]!) * Math.min(1, 3 * dt);
      bubbleVelocity[i * 2] = 18 * Math.sin(time * 5 + i * 1.7) + 53 * frame.scroll;
      bubbles[i * 2] = bubbles[i * 2]! + bubbleVelocity[i * 2]! * dt;
      bubbles[i * 2 + 1] = bubbles[i * 2 + 1]! + bubbleVelocity[i * 2 + 1]! * dt;
      surfaces.collide(bubbles, bubbleVelocity, i, size + 1, 0, 0.9, dt);
      const x = bubbles[i * 2]!;
      if (bubbles[i * 2 + 1]! <= surfaceAt(grid, x) + 2) {
        const column = clamp(Math.floor(x / grid.cellWidth), 0, grid.columns - 1);
        if (!blocked[column]) {
          rise[column] = rise[column]! + 10 * size;
          for (let n = 0; n < 2 + size; n++) {
            throwDrop(
              x,
              surfaceAt(grid, x) - 2,
              60 * (random() - 0.5),
              -(90 + 140 * random()),
              0.9,
            );
          }
        }
        bubbleCount--;
        bubbles[i * 2] = bubbles[bubbleCount * 2]!;
        bubbles[i * 2 + 1] = bubbles[bubbleCount * 2 + 1]!;
        bubbleSize[i] = bubbleSize[bubbleCount]!;
        i--;
      }
    }
  }

  /** A hand pushed through the water drives a wave the way it moves. */
  function paddle(frame: SceneFrame) {
    const { pointer, grid, dt } = frame;
    if (!pointer.present) return;
    const below = pointer.y - surfaceAt(grid, pointer.x);
    if (below < -6) return;
    const reach = Math.exp(-Math.max(0, below) / 90) * (pointer.pressed ? 1 : 0.5);
    const column = Math.floor(pointer.x / grid.cellWidth);
    const width = 34 / grid.cellWidth;
    for (let c = Math.max(0, column - 12); c <= Math.min(grid.columns - 1, column + 12); c++) {
      if (blocked[c]) continue;
      const offset = (c - column) / width;
      const shape = Math.exp(-offset * offset);
      rise[c] = rise[c]! + reach * dt * shape * (9 * pointer.vx * offset - 2.2 * pointer.vy);
    }
  }

  return {
    step(frame) {
      const { grid } = frame;
      waterline = REST * grid.height;
      findWalls(grid, frame.surfaces);
      paddle(frame);
      moveWater(frame);
      checkImpacts(frame);
      moveDrops(frame);
      moveBubbles(frame);
    },
    paint(target, { grid, time }) {
      const { columns, rows, cellWidth, cellHeight } = grid;
      for (let column = 0; column < columns; column++) {
        const x = (column + 0.5) * cellWidth;
        const surface = waterline - eta[column]!;
        const lift = clamp(eta[column]! / 40, 0, 1);
        const white = Math.min(1, foam[column]!);
        for (let row = 0, i = column; row < rows; row++, i += columns) {
          const y = (row + 0.5) * cellHeight;
          const depth = y - surface;
          if (depth < -4) {
            target[i] = 0.045 + 0.35 * white * Math.exp(-(((depth + 4) / 12) ** 2));
            continue;
          }
          const line = Math.exp(-((depth / 5.5) ** 2));
          // The body texture drifts on its own clock: tying it to the heaving surface
          // made deep water shimmer whenever a confined basin sloshed.
          const swirl = 0.5 + 0.5 * Math.sin(x * 0.043 - y * 0.12 + time * 1.3);
          target[i] =
            0.06 +
            (0.2 + 0.13 * swirl) * smooth(-3, 10, depth) * Math.exp(-Math.max(0, depth) / 320) +
            (0.5 + 0.35 * lift) * line +
            0.65 * white * Math.exp(-((depth / 18) ** 2));
        }
      }
      for (let i = 0; i < dropCount; i++) {
        const size = dropSize[i]!;
        const fade = 1 - smooth(2.5, 4, dropAge[i]!);
        stamp(
          target,
          grid,
          drops[i * 2]!,
          drops[i * 2 + 1]!,
          size > 5 ? size : 2 + 1.1 * size,
          (size > 5 ? 1.1 : 0.3 + 0.08 * size) * fade,
        );
      }
      for (let i = 0; i < bubbleCount; i++) {
        stamp(target, grid, bubbles[i * 2]!, bubbles[i * 2 + 1]!, 3 + bubbleSize[i]!, 0.7);
      }
    },
    click(x, y, frame) {
      const surface = surfaceAt(frame.grid, x);
      if (y < surface - 8) throwDrop(x, y, frame.pointer.vx * 0.3, 0, 7);
      else {
        for (let n = 0; n < 4; n++)
          release(x + 10 * (random() - 0.5), y + 8 * random(), 2.5 + 2 * random());
      }
    },
    type(x, y, strength, frame) {
      const surface = surfaceAt(frame.grid, x);
      const count = 1 + Math.round(3 * strength);
      for (let n = 0; n < count; n++) {
        if (y > surface) release(x + 40 * (random() - 0.5), y - 4, 1 + 1.6 * random());
        else throwDrop(x + 30 * (random() - 0.5), y, 0, 0, 1.4);
      }
    },
  };
}
