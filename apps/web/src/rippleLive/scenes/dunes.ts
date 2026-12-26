import type { RippleGrid } from "../grid";
import { clamp, createRandom, smooth, stamp } from "../sim/util";
import type { Simulation } from "./types";

export function createDunes(grid: RippleGrid): Simulation {
  const { columns, rows, width, height, cellWidth, cellHeight } = grid;
  const ridges = new Float32Array(columns * 4);
  const relief = new Float32Array(columns * rows);
  const random = createRandom(571);
  const gust = createRandom(2801);
  const ambient = Math.max(32, Math.round((columns * rows) / 48));
  const count = ambient + 80;
  const sand = new Float32Array(count * 2);
  const wind = new Float32Array(count * 2);
  const age = new Float32Array(count);
  let next = 0;

  let mask: import("../sim/surfaces").Surfaces | undefined;
  function blow(x: number, y: number, strength: number, radius: number, grains: number) {
    const origin = mask?.any ? { x, y, mask } : undefined;
    stamp(relief, grid, x, y, radius, strength, origin);
    stamp(relief, grid, x + radius * 0.6, y - 10, radius * 0.7, -0.5 * strength, origin);
    for (let n = 0; n < grains; n++) {
      const i = next + ambient;
      next = (next + 1) % (count - ambient);
      sand[2 * i] = x + (gust() - 0.5) * 20;
      sand[2 * i + 1] = y;
      wind[2 * i] = (gust() - 0.38) * 240;
      wind[2 * i + 1] = -25 - gust() * 120;
      age[i] = 0;
    }
  }

  return {
    prepareSurfaces(_, surfaces) {
      mask = surfaces;
    },
    step({ time, dt, surfaces, pointer, scroll, special, age: eventTime }) {
      for (let c = 0; c < columns; c++) {
        const u = (c + 0.5) / columns;
        for (let layer = 0; layer < 4; layer++) {
          const slope =
            0.37 * scroll * (1 + layer * 0.4) -
            special * 0.7 * Math.sin(eventTime + u * 5) +
            u * (5.2 + layer * 0.52) +
            layer * 2.35 -
            time * (0.058 + layer * 0.017);
          ridges[layer * columns + c] =
            height *
            (0.4 +
              layer * 0.148 +
              0.107 * Math.sin(slope) +
              0.039 * Math.sin(2 * slope + 0.47) +
              0.024 * Math.sin(3 * slope + 0.8 * layer));
        }
      }
      if (special > 0) blow(width * (eventTime / 8), height * 0.62, special, 168, 4);
      const decay = Math.exp(-dt / 1.65);
      for (let i = 0; i < relief.length; i++) relief[i] = clamp(relief[i]! * decay, -1, 1);
      if (pointer.present) {
        const drag = Math.min(1, Math.hypot(pointer.vx, pointer.vy) / 400);
        blow(
          pointer.x,
          pointer.y,
          dt * (pointer.pressed ? 3.5 : 0.6 + drag),
          pointer.pressed ? 72 : 50,
          Math.ceil(drag * 2),
        );
      }
      for (let i = 0; i < count; i++) {
        const k = i * 2;
        if (!wind[k] || age[i]! > 3.7 || sand[k]! > width + 12 || sand[k + 1]! > height + 5) {
          if (i >= ambient) {
            wind[k] = 0;
            continue;
          }
          const c = Math.floor(random() * columns);
          const base = ridges[Math.floor(random() * 4) * columns + c]!;
          sand[k] = (c + 0.5) * cellWidth;
          sand[k + 1] = base - 4 - random() * 22;
          wind[k] = 25 + random() * 62;
          wind[k + 1] = -16 - random() * 30;
          age[i] = random() * 0.8;
        }
        age[i] = age[i]! + dt;
        wind[k] = wind[k]! + (78 - wind[k]!) * dt * 0.9;
        wind[k + 1] = wind[k + 1]! + dt * (38 + 12 * Math.sin(i + time));
        sand[k] = sand[k]! + dt * wind[k]!;
        sand[k + 1] = sand[k + 1]! + dt * wind[k + 1]!;
        surfaces.collide(sand, wind, i, 3, 0.35, 0.92, dt);
      }
    },
    paint(target, { time, surfaces }) {
      const sunX = width * 0.72;
      const sunY = height * (0.255 + 0.02 * Math.sin(time * 0.08));
      const radius = Math.min(width, height) * 0.118;
      for (let r = 0, i = 0; r < rows; r++) {
        const y = (r + 0.5) * cellHeight;
        for (let c = 0; c < columns; c++, i++) {
          if (surfaces.solid[i]) continue;
          const x = (c + 0.5) * cellWidth;
          const edge = surfaces.any ? smooth(66, 0, surfaces.distance[i]!) : 0;
          const lift = relief[i]!;
          const ground = y + height * (0.034 * edge - 0.085 * lift);
          const d2 = ((x - sunX) ** 2 + (y - sunY) ** 2) / (radius * radius);
          let value = 0.045 + (0.065 * y) / height + 0.085 * smooth(6, 0, d2);
          if (d2 < 1.17) value += smooth(1.17, 0.82, d2) * (r % 3 === 0 && y > sunY ? 0.25 : 0.64);
          for (let l = 3; l >= 0; l--) {
            const crest = ridges[l * columns + c]!;
            const depth = (ground - crest) / height;
            if (depth < -0.012) continue;
            const strata = 0.5 + 0.5 * Math.cos(depth * 150 + x * 0.019 + time * 0.23);
            const face = 0.07 + 0.018 * l + (0.19 + 0.16 * strata) * smooth(0.119, 0, depth);
            const lip = 0.39 * smooth(0.026, 0, Math.abs(depth));
            value += smooth(-0.012, 0.006, depth) * (face + lip - value);
            break;
          }
          target[i] = value + 0.088 * edge + 0.24 * Math.abs(lift);
        }
      }
      for (let i = 0; i < count; i++) {
        if (!wind[i * 2]) continue;
        const glow = 0.4 * smooth(0, 0.25, age[i]!) * smooth(3.7, 1.3, age[i]!);
        stamp(target, grid, sand[2 * i]!, sand[2 * i + 1]!, 2, glow);
      }
    },
    click(x, y) {
      blow(x, y, 1, 100, 24);
    },
    type(x, y, strength) {
      blow(x, y, strength * 0.75, 38, 5);
    },
  };
}
