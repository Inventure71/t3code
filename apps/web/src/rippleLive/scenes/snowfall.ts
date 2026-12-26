import type { RippleGrid } from "../grid";
import { clamp, createRandom, noise, smooth, stamp } from "../sim/util";
import type { Simulation } from "./types";

function winterSky({ columns, rows, width, height, cellWidth, cellHeight }: RippleGrid) {
  const sky = new Float32Array(columns * rows);
  const moon = Math.min(width, height) * 0.094;
  for (let c = 0; c < columns; c++) {
    const x = (c + 0.5) * cellWidth;
    const u = x / width;
    const ridge =
      height * (0.62 - 0.26 * Math.abs(u - 0.5) + 0.15 * noise(u * 7, 1) + 0.07 * noise(u * 27, 0));
    const hills = height * (0.71 - 0.13 * Math.cos(u * 7) + 0.14 * noise(u * 8, 3));
    for (let r = 0; r < rows; r++) {
      const y = (r + 0.5) * cellHeight;
      const d = Math.hypot(x - width * 0.79, y - height * 0.23) / moon;
      const light = 0.064 + (0.32 * y) / height + 0.19 * smooth(3.9, 0.5, d);
      const snow = smooth(0, 0.19 * height, y - ridge) * 0.08;
      sky[r * columns + c] =
        y > hills ? 0.14 : y > ridge ? 0.23 - snow : light + 0.61 * smooth(1.09, 0.9, d);
    }
  }
  const random = createRandom(806);
  for (let layer = 0; layer < 2; layer++) {
    const scale = height * (layer ? 0.52 : 0.28);
    for (let x = 0; x < width + scale * 0.13; x += scale * (0.19 + random() * 0.2)) {
      const size = scale * (0.64 + random() * 0.49) * (0.63 + Math.abs(x / width - 0.52));
      const base = height * (layer ? 1.035 : 0.91);
      const end = Math.min(columns, Math.ceil((x + size * 0.24) / cellWidth));
      for (let c = Math.max(0, Math.floor((x - size * 0.24) / cellWidth)); c < end; c++) {
        const dx = Math.abs((c + 0.5) * cellWidth - x) / size;
        for (let r = Math.max(0, Math.floor((base - size) / cellHeight)); r < rows; r++) {
          const t = 1 - (base - (r + 0.5) * cellHeight) / size;
          const branch = (t * 5) % 1;
          if (t <= 0 || t > 1 || dx > (0.024 + 0.21 * t) * (0.47 + 0.53 * branch)) continue;
          sky[r * columns + c] =
            (layer ? 0.033 : 0.097) + smooth(0.45, 0.97, branch) * (0.19 + 0.11 * random());
        }
      }
    }
  }
  return sky;
}

export function createSnowfall(grid: RippleGrid): Simulation {
  const { columns, rows, width, height, cellWidth, cellHeight } = grid;
  const sky = winterSky(grid);
  const snow = new Float32Array(sky.length);
  const random = createRandom(2112);
  const count = Math.ceil((width * height) / 1560);
  const flakes = Array.from({ length: count + 70 }, (_, i) => ({
    x: random() * width,
    y: random() * height,
    vx: 0,
    vy: 0,
    depth: 0.24 + random() * 0.76,
    life: i < count ? Infinity : 0,
  }));
  let next = count;

  function gust(x: number, y: number, amount: number) {
    for (let i = 0; i < amount; i++) {
      const p = flakes[next]!;
      p.x = x;
      p.y = y;
      p.vx = 260 * Math.sin(i * 2.4);
      p.vy = -65 - 220 * p.depth;
      p.life = 1.6;
      next = next + 1 === flakes.length ? count : next + 1;
    }
  }

  return {
    step({ time, dt, surfaces, pointer, scroll, special }) {
      const breeze = scroll * 195 + 172 * special + 15 + Math.sin(time * 0.41) * 25;
      for (let i = 0; i < flakes.length; i++) {
        const p = flakes[i]!;
        if (p.life <= 0) continue;
        p.life -= dt;
        if (pointer.present) {
          const dx = p.x - pointer.x;
          const dy = p.y - pointer.y;
          const wind = smooth(109, 0, Math.hypot(dx, dy)) * dt * (pointer.pressed ? 9 : 3.5);
          p.vx += wind * (dx + clamp(pointer.vx, -180, 180));
          p.vy += wind * (dy - 50 + clamp(pointer.vy, -140, 140));
        }
        p.vx += (breeze + 21 * Math.sin(time * 1.56 + i) - p.vx) * dt * 2.2;
        p.vy += (p.depth * (65 + 92 * special) - p.vy) * dt * 2.5;
        const x = (((p.x + dt * p.vx) % width) + width) % width;
        const y = p.y + dt * p.vy;
        if (surfaces.isSolid(x, y)) {
          const col = Math.floor(x / cellWidth);
          const row = Math.floor(y / cellHeight) - 1;
          const j = row * columns + col;
          if (row >= 0 && !surfaces.solid[j] && p.vy > 0) {
            snow[j] = Math.min(0.76, snow[j]! + p.depth * 0.26);
          } else if (!surfaces.isSolid(p.x, y)) {
            p.vx = -Math.sign(p.vx) * (26 + 51 * p.depth);
            p.y = y;
            continue;
          }
        } else if (y < height) {
          p.x = x;
          p.y = y;
          continue;
        }
        if (i >= count) p.life = 0;
        else {
          p.x = random() * width;
          p.y = -2 - random() * 30;
        }
      }
      for (let i = 0; i < snow.length; i++) {
        if (!snow[i]) continue;
        const brush =
          pointer.present &&
          Math.abs(((i % columns) + 0.5) * cellWidth - pointer.x) < 52 &&
          Math.abs((Math.floor(i / columns) + 0.5) * cellHeight - pointer.y) < 35;
        if (brush || !surfaces.solid[i + columns] || surfaces.solid[i]) snow[i] = 0;
        else snow[i] = Math.max(0, snow[i]! - 0.019 * dt);
      }
    },
    paint(field, { surfaces }) {
      field.set(sky);
      if (surfaces.any) {
        for (let i = 0; i < (rows - 1) * columns; i++) {
          if (!surfaces.solid[i + columns] || surfaces.solid[i]) continue;
          field[i] = field[i]! + snow[i]! + 0.095;
        }
      }
      for (const p of flakes) {
        if (p.life <= 0) continue;
        const light = p.depth * smooth(0, 0.6, p.life);
        stamp(field, grid, p.x, p.y, 3, 0.94 * light);
        if (p.depth > 0.84) stamp(field, grid, p.x, p.y, 16, 0.27 * light);
      }
    },
    click(x, y) {
      gust(x, y, 34);
    },
    type(x, y, strength) {
      gust(x, y, 2 + Math.ceil(5 * strength));
    },
  };
}
