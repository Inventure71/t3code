import type { RippleGrid } from "../grid";
import { clamp, createRandom, smooth, stamp, stroke } from "../sim/util";
import type { Simulation } from "./types";

export function createMoonJellies(grid: RippleGrid): Simulation {
  const { width, height, columns, rows, cellWidth, cellHeight } = grid;
  const random = createRandom(1702);
  const scale = clamp(Math.min(width, height) * 0.146, 34, 86);
  const count = clamp(Math.round(width / (scale * 2.77)), 4, 7);
  const centers = new Float32Array(count * 2);
  const velocity = new Float32Array(count * 2);
  const jellies = Array.from({ length: count }, (_, i) => {
    centers[2 * i] = ((i + 0.55) * width) / count;
    centers[2 * i + 1] = ((0.42 + i / count) % 1) * height;
    return {
      size: scale * (i % 2 ? 0.65 : 1 - 0.046 * i),
      phase: i * 2.2,
      flash: 0,
    };
  });
  const plankton = Array.from({ length: Math.ceil((width * height) / 2900) }, () => ({
    x: random() * width,
    y: random() * height,
    phase: 6.28 * random(),
  }));
  const bubbles: { x: number; y: number; life: number; drift: number }[] = [];

  function plume(x: number, y: number, amount: number) {
    for (let n = 0; n < amount && bubbles.length < 72; n++) {
      bubbles.push({
        x,
        y,
        life: 0.7 + 1.4 * random(),
        drift: 95 * (random() - 0.5),
      });
    }
  }

  return {
    step({ dt, time, pointer, surfaces, special, age, scroll }) {
      for (const p of plankton) {
        p.x = (p.x + dt * 7 * Math.cos(time + p.phase) + width) % width;
        p.y = (p.y + height - dt * (5 + p.phase * 2)) % height;
      }
      for (let i = bubbles.length - 1; i >= 0; i--) {
        const p = bubbles[i]!;
        p.life -= dt;
        p.x += dt * (p.drift + 13 * Math.cos(time * 6 + p.drift));
        p.y -= dt * (59 + p.drift * 0.4);
        const edge = surfaces.nearerEnd(p.x, p.y);
        if (edge) {
          p.y += dt * (59 + p.drift * 0.4);
          p.x += dt * Math.sign(edge) * 58;
        }
        if (p.y < 0 || p.life <= 0) bubbles.splice(i, 1);
      }
      for (let i = 0; i < count; i++) {
        const jelly = jellies[i]!;
        const k = 2 * i;
        const x = centers[k]!;
        const y = centers[k + 1]!;
        const near =
          pointer.present && surfaces.visible(x, y, pointer.x, pointer.y)
            ? smooth(240, 14, Math.hypot(pointer.x - x, pointer.y - y))
            : 0;
        jelly.flash = Math.max(
          near,
          special * (0.5 + 0.5 * Math.cos(age * 4 - i * 0.64)),
          jelly.flash - dt * 0.7,
        );
        jelly.phase +=
          dt *
          (2.4 +
            i * 0.14 +
            2.1 * jelly.flash +
            special * 5.2 * Math.sin(age * 4 - i * 0.64 - jelly.phase));
        const jet = Math.max(0, Math.sin(jelly.phase)) ** 3;
        const home = ((i + 0.5) * width) / count;
        const steer = pointer.pressed ? 1.25 : -0.5;
        const vx =
          17 * Math.sin(time * 0.68 + i * 2) + (home - x) * 0.16 + near * (pointer.x - x) * steer;
        const vy =
          scroll * scale * 1.26 - scale * (0.15 + jet * 0.69) + near * (pointer.y - y) * steer;
        velocity[k] = velocity[k]! + (vx - velocity[k]!) * dt * 2.7;
        velocity[k + 1] = velocity[k + 1]! + (vy - velocity[k + 1]!) * dt * 4;
        centers[k] = clamp(x + dt * velocity[k]!, 0, width);
        centers[k + 1] = y + dt * velocity[k + 1]!;
        // A composer can reach the bottom of the window. Enter through a side
        // channel so the clamped distance field cannot keep pushing a bell offscreen.
        if (centers[k + 1]! < -3.05 * jelly.size) {
          centers[k + 1] = height + jelly.size;
          let best = -Infinity;
          for (let c = 0; c < columns; c++) {
            const px = (c + 0.5) * cellWidth;
            const room = Math.min(
              px,
              width - px,
              jelly.size,
              surfaces.distanceAt(px, height - jelly.size),
            );
            const score = room - 0.065 * Math.abs(px - home);
            if (score > best) {
              centers[k] = px;
              best = score;
            }
          }
        }
        if (centers[k + 1]! > height || centers[k + 1]! < 0) continue;
        const radius = Math.max(3, Math.min(0.62 * jelly.size, centers[k]!, width - centers[k]!));
        const hit = surfaces.collide(centers, velocity, i, radius, 0.1, 0.98, dt);
        if (hit && hit.ny > 0.5) {
          const side = surfaces.nearerEnd(centers[k]!, centers[k + 1]! - radius - cellHeight);
          velocity[k] = velocity[k]! + dt * Math.sign(side || vx) * 242;
        }
      }
    },
    paint(field, { time, pointer, surfaces }) {
      for (let c = 0; c < columns; c++) {
        const ray = 0.5 + 0.5 * Math.sin((17 * c) / columns + Math.sin(0.65 * time + c * 0.2));
        for (let r = 0; r < rows; r++)
          field[r * columns + c] = 0.043 + (0.05 + 0.085 * ray) * (1 - r / rows);
      }
      for (const p of plankton)
        stamp(field, grid, p.x, p.y, 3, 0.36 + 0.24 * Math.sin(time + p.phase));
      for (const p of bubbles) {
        stamp(field, grid, p.x, p.y, 3, smooth(0, 0.55, p.life));
        stamp(field, grid, p.x, p.y, 17, 0.29 * smooth(0, 0.55, p.life));
      }
      for (let i = 0; i < count; i++) {
        const { size: fullSize, phase, flash } = jellies[i]!;
        const cx = centers[2 * i]!;
        const cy = centers[2 * i + 1]!;
        const size = clamp(1.38 * surfaces.distanceAt(cx, cy), 0.54 * fullSize, fullSize);
        const lean = clamp(velocity[2 * i]! / 100, -0.45, 0.45);
        const bell = size * (0.9 + 0.15 * Math.cos(phase));
        const dome = size * (0.74 - 0.1 * Math.cos(phase));
        stamp(field, grid, cx, cy, size * 1.56, 0.145 + flash * 0.22);
        const right = Math.min(columns, Math.ceil((cx + bell) / cellWidth));
        const bottom = Math.min(rows, Math.ceil((cy + size) / cellHeight));
        for (let c = Math.max(0, Math.floor((cx - bell) / cellWidth)); c < right; c++) {
          const u = ((c + 0.5) * cellWidth - cx) / bell;
          const arch = Math.sqrt(Math.max(0, 1 - u * u));
          const rim = cy + u * lean * bell;
          const hem = rim + size * (0.13 * arch + 0.047 * Math.cos(15 * u + phase));
          for (let r = Math.max(0, Math.floor((rim - dome - 8) / cellHeight)); r < bottom; r++) {
            const y = (r + 0.5) * cellHeight;
            const v = (y - rim) / dome;
            const edge = Math.min(arch * dome + y - rim, hem - y);
            if (edge < -6) continue;
            const ribs = Math.cos((12 * u) / Math.sqrt(Math.max(0.15, 1 - v * v)));
            const ink = smooth(-6, 2, edge) * (0.25 + 0.13 * ribs + 0.5 * smooth(15, 0, edge));
            const j = r * columns + c;
            field[j] = field[j]! + ink;
          }
        }
        for (let n = -2; n <= 2; n++) {
          let x = cx + bell * 0.36 * n;
          let y = cy + lean * (x - cx);
          const length = size * (2.9 - 0.34 * Math.abs(n) + 0.27 * Math.sin(n * 4 + phase));
          for (let s = 1; s <= 16; s++) {
            const t = s / 16;
            const wave =
              0.21 * Math.sin(phase - 7 * t + n * 0.78) + 0.13 * Math.sin(12 * t - phase);
            let px = cx + bell * (n * 0.36 + (wave - lean * 1.5) * t);
            let py = y + length / 16;
            if (pointer.present)
              px +=
                clamp(x - pointer.x, -22, 22) *
                smooth(97, 8, Math.hypot(x - pointer.x, y - pointer.y));
            if (surfaces.isSolid(px, py)) {
              px = x + (Math.sign(surfaces.nearerEnd(px, py) || n) * length) / 16;
              if (surfaces.isSolid(px, py)) {
                py = y;
                if (s > 6) break;
              }
              if (surfaces.isSolid(px, py)) break;
            }
            stroke(
              field,
              grid,
              x,
              y,
              px,
              py,
              (0.55 + 0.17 * Math.cos(phase - 9 * t + n)) * (1 - 0.73 * t),
            );
            x = px;
            y = py;
          }
        }
      }
    },
    click(x, y, { surfaces }) {
      plume(x, y, 14);
      for (let i = 0; i < count; i++) {
        if (
          surfaces.visible(x, y, centers[2 * i]!, centers[2 * i + 1]!) &&
          Math.hypot(x - centers[2 * i]!, y - centers[2 * i + 1]!) < 245
        )
          jellies[i]!.flash = 1;
      }
    },
    type(x, y, strength) {
      plume(x, y, 2 + Math.round(3 * strength));
    },
  };
}
