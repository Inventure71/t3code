import type { RippleGrid } from "../grid";
import { clamp, createRandom, smooth, stamp, stroke } from "../sim/util";
import type { SceneFrame, Simulation } from "./types";

export function createNightGarden(grid: RippleGrid): Simulation {
  const { width, height } = grid;
  const random = createRandom(2034);
  const count = Math.max(6, Math.round(width / 70));
  const stems = Array.from({ length: count }, (_, i) => ({
    x: ((i + 0.35 + random() * 0.3) * width) / count,
    height: height * (0.32 + 0.52 * random()),
    lean: random() * 0.85 - 0.425,
    phase: random() * Math.PI * 2,
    flowering: i % 3 === 0,
  }));
  const lights = Array.from({ length: Math.round(width / 11) }, () => ({
    x: random() * width,
    y: random() * height,
    phase: random() * 6.28,
  }));
  const seeds: { x: number; y: number; age: number }[] = [];
  const pollen: { x: number; y: number; age: number; side: number }[] = [];

  function flower(target: Float32Array, x: number, y: number, scale: number, phase: number) {
    for (let n = 0; n < 5; n++) {
      const a = phase + n * Math.PI * 0.4;
      const px = x + scale * 19 * Math.cos(a);
      const py = y + scale * 19 * Math.sin(a);
      stroke(target, grid, x, y, px, py, 0.23 * scale);
      stamp(target, grid, px, py, scale * 13, 0.75 * scale);
    }
    stamp(target, grid, x, y, 3, 1.15 * scale);
    stamp(target, grid, x, y, 36 * scale, 0.17 * scale);
  }

  function grow(
    target: Float32Array,
    frame: SceneFrame,
    rootX: number,
    rootY: number,
    length: number,
    lean: number,
    phase: number,
    flowering: boolean,
    light: number,
  ) {
    const { surfaces, time, pointer } = frame;
    // A wide composer can leave a narrow strip at the very bottom. Root the
    // plants in the first open patch above it, including on a preview ledge.
    if (surfaces.any && rootY === height - 1) {
      const col = Math.floor(rootX / grid.cellWidth);
      let clear = 0;
      for (let row = grid.rows - 1; row >= 0; row--) {
        clear = surfaces.solid[row * grid.columns + col] ? 0 : clear + 1;
        if (clear === 4) {
          rootY = (row + 3.5) * grid.cellHeight;
          break;
        }
      }
      if (clear < 4) return;
    }
    const origin = surfaces.nearestOpen(rootX, rootY);
    if (!origin) return;
    let x = origin.x;
    let y = origin.y;
    let angle = lean;
    const spacing = clamp(height * 0.044, 15, 24);
    const joints = Math.max(1, Math.ceil(length / spacing));
    const step = length / joints;
    const breeze = 0.16 * Math.sin(time * 0.59 + phase + rootX / 150);
    for (let n = 1; n <= joints; n++) {
      const t = n / joints;
      let targetAngle = lean + 0.39 * Math.sin(phase + t * 4 + 0.18 * time) + breeze * t;
      if (pointer.present && surfaces.visible(pointer.x, pointer.y, x, y)) {
        const d = Math.hypot(x - pointer.x, y - pointer.y);
        targetAngle +=
          smooth(120, 12, d) * clamp((x - pointer.x) / 35, -1, 1) * (pointer.pressed ? 1.55 : 0.85);
      }
      angle += 0.36 * (targetAngle - angle);
      let nx = x + step * Math.sin(angle);
      let ny = y - step * Math.cos(angle);
      // A shoot follows the nearer rim until there is room to turn upward again.
      if (surfaces.distanceAt(nx, ny) < 5 || surfaces.isSolid((x + nx) / 2, (y + ny) / 2)) {
        const side = surfaces.nearerEnd(nx, ny) || lean;
        const sign = side < 0 ? -1 : 1;
        if (!surfaces.isSolid(x, y - step) && !surfaces.isSolid(x, y - step / 2)) {
          nx = x;
          ny = y - step;
          angle = 0;
        } else {
          nx = x + sign * step;
          ny = y;
          if (surfaces.isSolid(nx, ny) || nx < 0 || nx > width) break;
          angle = sign * 1.35;
        }
      }
      if (nx < 0 || ny < 0 || nx >= width) break;
      stroke(target, grid, x, y, nx, ny, light * (0.6 - 0.23 * t));
      if (n > 1 && n < joints && ny < y - 1) {
        const hand = n % 2 === 0 ? 1 : -1;
        const leaf = step * (0.8 + 1.55 * Math.sin(t * 2.9));
        const a = angle + hand * (0.93 - 0.35 * t);
        const tx = nx + leaf * Math.sin(a);
        const ty = ny - leaf * Math.cos(a);
        if (!surfaces.isSolid((tx + nx) / 2, (ty + ny) / 2)) {
          stroke(target, grid, nx, ny, tx, ty, light * 0.53);
          stamp(
            target,
            grid,
            nx * 0.45 + tx * 0.55,
            ny * 0.45 + ty * 0.55,
            leaf * 0.36,
            light * 0.36,
          );
        }
      }
      x = nx;
      y = ny;
    }
    if (flowering && light > 0.02) flower(target, x, y, light, phase + 0.12 * time);
    else stamp(target, grid, x, y, 3, 0.7 * light);
  }

  return {
    step({ dt, time, surfaces, pointer }) {
      for (const fleck of lights) {
        const proximity = pointer.present
          ? smooth(115, 0, Math.hypot(pointer.x - fleck.x, pointer.y - fleck.y))
          : 0;
        const dx =
          (8 * Math.cos(time * 0.65 + fleck.phase) + (fleck.x - pointer.x) * proximity) * dt;
        const dy =
          (-6 + 5 * Math.sin(time * 0.48 + fleck.phase) + (fleck.y - pointer.y) * proximity) * dt;
        const x = (fleck.x + dx + width) % width;
        const y = (fleck.y + dy + height) % height;
        if (!surfaces.isSolid(x, y)) {
          fleck.x = x;
          fleck.y = y;
        } else fleck.x = (fleck.x + dt * 12 + width) % width;
      }
      for (const seed of seeds) seed.age += dt;
      while (seeds.length && seeds[0]!.age > 8) seeds.shift();
      for (const mote of pollen) {
        mote.age += dt;
        mote.x += dt * 28 * mote.side;
        if (!surfaces.isSolid(mote.x, mote.y - 34 * dt)) mote.y -= 34 * dt;
      }
      while (pollen.length && pollen[0]!.age > 2) pollen.shift();
    },
    paint(target, frame) {
      for (const stem of stems) {
        grow(
          target,
          frame,
          stem.x,
          height - 1,
          stem.height,
          stem.lean + frame.scroll * 0.52,
          stem.phase,
          stem.flowering || frame.special > 0.16,
          0.74 +
            0.18 * Math.sin(stem.phase) +
            frame.special * (0.74 + 0.35 * Math.sin(stem.phase + frame.age * 3)),
        );
      }
      for (const seed of seeds) {
        const progress = smooth(0, 1.4, seed.age);
        const light = smooth(8, 5.5, seed.age);
        grow(target, frame, seed.x, seed.y, 110 * progress, 0.24, seed.x, true, light);
      }
      for (const fleck of lights) {
        const brightness = smooth(0.35, 1, Math.sin(fleck.phase + frame.time * 1.4));
        stamp(target, grid, fleck.x, fleck.y, 3, 0.9 * brightness);
        if (brightness > 0.3) stamp(target, grid, fleck.x, fleck.y, 22, 0.22 * brightness);
      }
      for (const mote of pollen) stamp(target, grid, mote.x, mote.y, 3, smooth(2, 0, mote.age));
    },
    click(x, y) {
      if (seeds.length >= 10) seeds.shift();
      seeds.push({ x, y, age: 0 });
    },
    type(x, y, strength) {
      for (let n = 0; n < 3; n++) {
        if (pollen.length >= 36) pollen.shift();
        pollen.push({
          x: x + (n - 1) * 11,
          y,
          age: 0,
          side: (n - 1) * strength,
        });
      }
    },
  };
}
