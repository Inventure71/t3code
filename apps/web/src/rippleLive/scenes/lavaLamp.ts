import { MAX_GRID_CELLS, type RippleGrid } from "../grid";
import { clamp, createRandom, smooth, stamp } from "../sim/util";
import type { SceneFrame, Simulation } from "./types";

const BASE_WAX = 116;
const MAX_WAX = 156;
const MAX_BUBBLES = 64;
const SUBSTEPS = 3;

/**
 * Wax as small cohesive droplets in warm oil: heated at the bottom, cooled at
 * the top. Blobs form, neck, split and merge from those forces alone, and each
 * droplet collides with cards, so wax flows around them.
 */
export function createLavaLamp(_grid: RippleGrid): Simulation {
  const random = createRandom(2083);
  const position = new Float32Array(MAX_WAX * 2);
  const velocity = new Float32Array(MAX_WAX * 2);
  const force = new Float32Array(MAX_WAX * 2);
  const heat = new Float32Array(MAX_WAX);
  const warmth = new Float32Array(MAX_WAX);
  const weight = new Float32Array(MAX_WAX);
  const mass = new Float32Array(MAX_GRID_CELLS);
  const glow = new Float32Array(MAX_GRID_CELLS);
  const bubbles = new Float32Array(MAX_BUBBLES * 2);
  const bubbleVelocity = new Float32Array(MAX_BUBBLES * 2);
  const bubbleAge = new Float32Array(MAX_BUBBLES);
  const bubbleLife = new Float32Array(MAX_BUBBLES);
  let bubbleCount = 0;
  let count = 0;
  let scale = 1;
  let spacing = 21;
  let seeded: RippleGrid | undefined;
  let heaterX = 0.5;
  let heaterWidth = 0.3;
  let floorTarget = 0.5;
  let floorWidth = 0.3;
  let floorVersion = -1;

  /** The lamp sits under the widest stretch of open floor, so cards never cover the heater. */
  function findFloor({ columns, rows }: RippleGrid, surfaces: SceneFrame["surfaces"]) {
    if (surfaces.version === floorVersion) return;
    floorVersion = surfaces.version;
    let best = columns;
    let bestStart = 0;
    if (surfaces.any) {
      const solid = surfaces.solid;
      best = 0;
      for (let column = 0, start = 0; column <= columns; column++) {
        const open = column < columns && !solid[(rows - 2) * columns + column];
        if (open) continue;
        if (column - start > best) {
          best = column - start;
          bestStart = start;
        }
        start = column + 1;
      }
    }
    if (best < 4) {
      best = columns;
      bestStart = 0;
    }
    floorTarget = (bestStart + best / 2) / columns;
    floorWidth = Math.min(0.3, (0.45 * best) / columns);
  }

  function add(x: number, y: number, vx: number, vy: number, temperature: number) {
    if (count >= MAX_WAX) return false;
    position[count * 2] = x;
    position[count * 2 + 1] = y;
    velocity[count * 2] = vx;
    velocity[count * 2 + 1] = vy;
    heat[count] = temperature;
    weight[count] = 1;
    count++;
    return true;
  }

  function remove(i: number) {
    count--;
    position[i * 2] = position[count * 2]!;
    position[i * 2 + 1] = position[count * 2 + 1]!;
    velocity[i * 2] = velocity[count * 2]!;
    velocity[i * 2 + 1] = velocity[count * 2 + 1]!;
    heat[i] = heat[count]!;
    weight[i] = weight[count]!;
  }

  /** A roughly round blob of `n` droplets packed at rest spacing. */
  function blob(x: number, y: number, n: number, vx: number, vy: number, temperature: number) {
    for (let k = 0; k < n; k++) {
      const ring = Math.sqrt(k + 0.5) * spacing * 0.55;
      const angle = k * 2.39996;
      add(x + ring * Math.cos(angle), y + ring * Math.sin(angle), vx, vy, temperature);
    }
  }

  function seed(grid: RippleGrid) {
    const { width, height } = grid;
    scale = Math.sqrt((width * height) / (1280 * 720));
    spacing = 22 * Math.max(0.6, scale);
    count = 0;
    bubbleCount = 0;
    const columns = 14;
    for (let k = 0; count < 66; k++) {
      const row = Math.floor(k / columns);
      const column = k % columns;
      add(
        width * 0.5 + (column - columns / 2 + (row % 2) * 0.5) * spacing * 0.92,
        height - spacing * (0.6 + row * 0.8),
        0,
        0,
        -0.1 + 0.2 * random(),
      );
    }
    blob(width * 0.3, height * 0.42, 17, 6, -20, 0.8);
    blob(width * 0.72, height * 0.26, 19, -4, 12, -0.55);
    blob(width * 0.14, height * 0.7, 14, 0, -8, 0.3);
  }

  function interact(dt: number, now: number, surfaces: SceneFrame["surfaces"], grid: RippleGrid) {
    heaterX += (floorTarget - heaterX) * Math.min(1, 0.6 * dt);
    heaterWidth += (floorWidth - heaterWidth) * Math.min(1, 0.6 * dt);
    const { width, height } = grid;
    const reach = 2 * spacing;
    const repel = 3200 * scale;
    const cohere = 210 * scale;
    force.fill(0, 0, count * 2);
    warmth.fill(0, 0, count);
    for (let i = 0; i < count; i++) {
      const xi = position[i * 2]!;
      const yi = position[i * 2 + 1]!;
      for (let j = i + 1; j < count; j++) {
        const dx = position[j * 2]! - xi;
        if (dx > reach || dx < -reach) continue;
        const dy = position[j * 2 + 1]! - yi;
        const d2 = dx * dx + dy * dy;
        if (d2 >= reach * reach || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        const share = Math.min(weight[i]!, weight[j]!);
        // Hot wax has less surface tension, so a heated lobe tears away more easily.
        const tension = 1 - 0.5 * clamp(0.5 * (heat[i]! + heat[j]!), 0, 1);
        const push =
          d < spacing
            ? repel * (1 - d / spacing)
            : -cohere * tension * Math.sin((Math.PI * (d - spacing)) / (reach - spacing));
        const closeness = 1 - d / reach;
        const fx = -push * nx * share + 3.2 * closeness * (velocity[j * 2]! - velocity[i * 2]!);
        const fy =
          -push * ny * share + 3.2 * closeness * (velocity[j * 2 + 1]! - velocity[i * 2 + 1]!);
        force[i * 2] = force[i * 2]! + fx;
        force[i * 2 + 1] = force[i * 2 + 1]! + fy;
        force[j * 2] = force[j * 2]! - fx;
        force[j * 2 + 1] = force[j * 2 + 1]! - fy;
        const flow = 0.28 * closeness * (heat[j]! - heat[i]!);
        warmth[i] = warmth[i]! + flow;
        warmth[j] = warmth[j]! - flow;
      }
    }
    const lift = 74 * scale;
    const radius = spacing * 0.5;
    for (let i = 0; i < count; i++) {
      const x = position[i * 2]!;
      const y = position[i * 2 + 1]!;
      const depth = y / height;
      const lamp = 0.35 + 0.65 * Math.exp(-(((x / width - heaterX) / heaterWidth) ** 2));
      const heating = smooth(0.84, 0.98, depth) * lamp * 0.9;
      const cooling = 1 - smooth(0.1, 0.42, depth);
      heat[i] = clamp(
        heat[i]! +
          dt *
            (warmth[i]! +
              heating * (1.25 - heat[i]!) -
              0.55 * cooling * (heat[i]! + 1) -
              0.04 * (heat[i]! + 0.1)),
        -1,
        1.3,
      );
      // The oil turns over slowly, which carries resting wax off ledges.
      const u = x / width - 0.5 + 0.18 * Math.sin(now * 0.05);
      const oilX = 14 * scale * Math.sin(Math.PI * 2 * u) * Math.cos(Math.PI * depth);
      const oilY = -10 * scale * Math.cos(Math.PI * 2 * u) * Math.sin(Math.PI * depth);
      const drag = 1.5;
      velocity[i * 2] = velocity[i * 2]! + dt * (force[i * 2]! + drag * (oilX - velocity[i * 2]!));
      velocity[i * 2 + 1] =
        velocity[i * 2 + 1]! +
        dt * (force[i * 2 + 1]! - lift * heat[i]! + drag * (oilY - velocity[i * 2 + 1]!));
      position[i * 2] = x + velocity[i * 2]! * dt;
      position[i * 2 + 1] = y + velocity[i * 2 + 1]! * dt;
      const contact = surfaces.collide(position, velocity, i, radius, 0.1, 0.97, dt);
      // Cards are cool glass: wax that rises against one chills and sinks off it
      // instead of pressing flat under it.
      if (contact) {
        heat[i] = heat[i]! - dt * (0.4 + 0.8 * Math.max(0, contact.ny));
        // Wax resting on a card or pressed under one slides off the short way.
        if (Math.abs(contact.ny) > 0.6) {
          const end = surfaces.nearerEnd(
            position[i * 2]!,
            position[i * 2 + 1]! - contact.ny * (radius + 0.6 * grid.cellHeight),
          );
          if (end) velocity[i * 2] = velocity[i * 2]! + dt * Math.sign(end) * 160 * scale;
        }
      }
      const px = position[i * 2]!;
      const py = position[i * 2 + 1]!;
      if (px < radius || px > width - radius) {
        position[i * 2] = clamp(px, radius, width - radius);
        velocity[i * 2] = -0.2 * velocity[i * 2]!;
      }
      if (py < radius || py > height - radius) {
        position[i * 2 + 1] = clamp(py, radius, height - radius);
        velocity[i * 2 + 1] = -0.2 * velocity[i * 2 + 1]!;
      }
    }
  }

  /** Extra wax from clicks slowly melts back into the pool at the bottom. */
  function settle(dt: number, height: number) {
    let excess = count - BASE_WAX;
    for (let i = count - 1; i >= 0 && excess > 0; i--) {
      if (position[i * 2 + 1]! > height - 2.2 * spacing && heat[i]! < 0.4) {
        weight[i] = weight[i]! - dt * 0.35;
        excess--;
        if (weight[i]! <= 0) remove(i);
      }
    }
  }

  function moveBubbles({ dt, surfaces, time }: SceneFrame) {
    for (let i = 0; i < bubbleCount; i++) {
      bubbleAge[i] = bubbleAge[i]! + dt;
      bubbleVelocity[i * 2] = 22 * Math.sin(time * 6 + i * 1.9);
      bubbleVelocity[i * 2 + 1] =
        bubbleVelocity[i * 2 + 1]! + (-95 - bubbleVelocity[i * 2 + 1]!) * Math.min(1, 2.5 * dt);
      bubbles[i * 2] = bubbles[i * 2]! + bubbleVelocity[i * 2]! * dt;
      bubbles[i * 2 + 1] = bubbles[i * 2 + 1]! + bubbleVelocity[i * 2 + 1]! * dt;
      surfaces.collide(bubbles, bubbleVelocity, i, 3, 0, 0.95, dt);
      if (bubbleAge[i]! > bubbleLife[i]! || bubbles[i * 2 + 1]! < 2) {
        bubbleCount--;
        bubbles[i * 2] = bubbles[bubbleCount * 2]!;
        bubbles[i * 2 + 1] = bubbles[bubbleCount * 2 + 1]!;
        bubbleVelocity[i * 2 + 1] = bubbleVelocity[bubbleCount * 2 + 1]!;
        bubbleAge[i] = bubbleAge[bubbleCount]!;
        bubbleLife[i] = bubbleLife[bubbleCount]!;
        i--;
      }
    }
  }

  return {
    step(frame) {
      const { grid, dt, pointer } = frame;
      findFloor(grid, frame.surfaces);
      if (seeded !== grid) {
        seeded = grid;
        seed(grid);
        heaterX = floorTarget;
        heaterWidth = floorWidth;
      }
      if (dt <= 0) return;
      if (pointer.present) {
        // Oil moves with the hand and carries the wax near it.
        const reach = 70 * Math.max(0.7, scale);
        const grip = pointer.pressed ? 5 : 1.6;
        for (let i = 0; i < count; i++) {
          const dx = position[i * 2]! - pointer.x;
          const dy = position[i * 2 + 1]! - pointer.y;
          const near = 1 - (dx * dx + dy * dy) / (reach * reach);
          if (near <= 0) continue;
          const pull = Math.min(1, grip * near * dt);
          velocity[i * 2] = velocity[i * 2]! + (pointer.vx * 0.6 - velocity[i * 2]!) * pull;
          velocity[i * 2 + 1] =
            velocity[i * 2 + 1]! + (pointer.vy * 0.6 - velocity[i * 2 + 1]!) * pull;
        }
      }
      const h = dt / SUBSTEPS;
      for (let pass = 0; pass < SUBSTEPS; pass++) interact(h, frame.time, frame.surfaces, grid);
      settle(dt, grid.height);
      moveBubbles(frame);
    },
    paint(target, { grid }) {
      const { columns, rows, cellWidth, cellHeight } = grid;
      const cells = columns * rows;
      mass.fill(0, 0, cells);
      glow.fill(0, 0, cells);
      const radius = 1.75 * spacing;
      const inverse = 1 / (radius * radius);
      for (let i = 0; i < count; i++) {
        const x = position[i * 2]!;
        const y = position[i * 2 + 1]!;
        const w = weight[i]!;
        const left = Math.max(0, Math.floor((x - radius) / cellWidth));
        const right = Math.min(columns, Math.ceil((x + radius) / cellWidth));
        const top = Math.max(0, Math.floor((y - radius) / cellHeight));
        const bottom = Math.min(rows, Math.ceil((y + radius) / cellHeight));
        for (let row = top; row < bottom; row++) {
          const dy = (row + 0.5) * cellHeight - y;
          for (let column = left; column < right; column++) {
            const dx = (column + 0.5) * cellWidth - x;
            const k = 1 - (dx * dx + dy * dy) * inverse;
            if (k <= 0) continue;
            const value = w * k * k * k;
            const index = row * columns + column;
            mass[index] = mass[index]! + value;
            glow[index] = glow[index]! + value * heat[i]!;
          }
        }
      }
      for (let i = 0; i < cells; i++) {
        const load = mass[i]!;
        const warm = load > 0.05 ? glow[i]! / load : 0;
        const body = smooth(0.8, 1.25, load);
        const rim = Math.exp(-(((load - 0.9) / 0.18) ** 2));
        target[i] = 0.065 + Math.min(0.07, load * 0.1) + body * (0.5 + 0.14 * warm) + 0.2 * rim;
      }
      for (let i = 0; i < bubbleCount; i++) {
        const fade = 1 - smooth(bubbleLife[i]! - 0.25, bubbleLife[i]!, bubbleAge[i]!);
        stamp(target, grid, bubbles[i * 2]!, bubbles[i * 2 + 1]!, 2, 0.75 * fade);
      }
    },
    click(x, y, frame) {
      const room = MAX_WAX - count;
      if (room >= 5 && !frame.surfaces.isSolid(x, y)) {
        blob(x, y, Math.min(9, room), frame.pointer.vx * 0.2, -10, 1);
        return;
      }
      for (let i = 0; i < count; i++) {
        const near = 1 - Math.hypot(position[i * 2]! - x, position[i * 2 + 1]! - y) / (80 * scale);
        if (near > 0) heat[i] = Math.min(1.3, heat[i]! + near);
      }
    },
    type(x, y, strength) {
      const reach = 90 * Math.max(0.7, scale);
      for (let i = 0; i < count; i++) {
        const near = 1 - Math.hypot(position[i * 2]! - x, position[i * 2 + 1]! - (y - 20)) / reach;
        if (near > 0) heat[i] = Math.min(1.3, heat[i]! + 0.55 * strength * near);
      }
      const n = 3 + Math.round(7 * strength);
      for (let k = 0; k < n && bubbleCount < MAX_BUBBLES; k++) {
        bubbles[bubbleCount * 2] = x + 50 * (random() - 0.5);
        bubbles[bubbleCount * 2 + 1] = y - 4 - 10 * random();
        bubbleVelocity[bubbleCount * 2 + 1] = -30 - 60 * random();
        bubbleAge[bubbleCount] = 0;
        bubbleLife[bubbleCount] = 0.9 + 1.1 * random();
        bubbleCount++;
      }
    },
  };
}
