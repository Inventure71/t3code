import type { RippleGrid } from "../grid";
import { clamp, createRandom, smooth, stamp, stroke } from "../sim/util";
import type { Simulation } from "./types";

export function createEventHorizon(grid: RippleGrid): Simulation {
  const { columns, rows, width, height, cellWidth, cellHeight } = grid;
  const random = createRandom(901);
  const radius = Math.min(width * 0.18, height * 0.215);
  const sky = Array.from({ length: Math.ceil((width * height) / 1750) }, () => ({
    x: random() * width,
    y: random() * height,
    light: random(),
    phase: random() * 6.28,
  }));
  const points = new Float32Array(144);
  const speed = new Float32Array(points.length);
  const life = new Float32Array(points.length / 2);
  let next = 0;
  let cx = width * 0.54;
  let cy = height * 0.47;
  let anchorX = cx;
  let anchorY = cy;
  let size = radius;
  let target = size;
  let revision = -1;
  let flare = 0;
  let angle = -0.21;

  function scatter(x: number, y: number, amount: number) {
    for (let n = 0; n < amount; n++) {
      const k = next * 2;
      points[k] = x;
      points[k + 1] = y;
      speed[k] = 88 * Math.cos(n * 2.4);
      speed[k + 1] = 88 * Math.sin(n * 2.4) - 25;
      life[next] = 2.4;
      next = (next + 1) % life.length;
    }
  }

  return {
    step({ surfaces, pointer, time, dt, scroll }) {
      if (revision !== surfaces.version) {
        revision = surfaces.version;
        // Put the ring in a visible clearing, even when both ends of a reply are offscreen.
        let best = -Infinity;
        for (let r = 0; r < rows; r += 2) {
          const y = (r + 0.5) * cellHeight;
          for (let c = 0; c < columns; c += 2) {
            const x = (c + 0.5) * cellWidth;
            const room = Math.min(
              radius * 1.5,
              x,
              width - x,
              y,
              height - y,
              surfaces.any ? surfaces.distance[r * columns + c]! : Infinity,
            );
            const score =
              room -
              0.14 * Math.abs(y - height * 0.47) -
              0.09 * Math.abs(x - width * 0.54) -
              0.08 * Math.abs(x - cx);
            if (score <= best) continue;
            best = score;
            anchorX = x;
            anchorY = y;
            target = clamp(room / 1.42, 0.36 * radius, radius);
          }
        }
      }
      const drag = pointer.present && pointer.pressed;
      const ease = Math.min(1, dt * (drag ? 5 : 2.1));
      cx += ((drag ? pointer.x : anchorX) - cx) * ease;
      cy += ((drag ? pointer.y : anchorY) - cy) * ease;
      size += (target - size) * ease;
      const tilt = pointer.present
        ? clamp((pointer.y - cy) / height, -0.41, 0.41)
        : 0.13 * Math.sin(time * 0.37);
      angle += (-0.21 + scroll * 0.64 + tilt - angle) * ease;
      flare = Math.max(0, flare - dt * 0.84);
      for (let i = 0; i < life.length; i++) {
        if (life[i]! <= 0) continue;
        const k = 2 * i;
        const dx = cx - points[k]!;
        const dy = cy - points[k + 1]!;
        const d = Math.max(1, Math.hypot(dx, dy));
        if (d < size * 0.6 && life[i]! < 2.23) {
          life[i] = 0;
          continue;
        }
        const pull = Math.min(320, 80 + d);
        speed[k] = speed[k]! + dt * ((pull * (dx - 0.63 * dy)) / d - 1.12 * speed[k]!);
        speed[k + 1] = speed[k + 1]! + dt * ((pull * (dy + 0.63 * dx)) / d - 1.12 * speed[k + 1]!);
        points[k] = points[k]! + dt * speed[k]!;
        points[k + 1] = points[k + 1]! + dt * speed[k + 1]!;
        surfaces.collide(points, speed, i, 3, 0.25, 0.99, dt);
        life[i] = life[i]! - dt;
      }
    },
    paint(field, { time, surfaces, special }) {
      const cos = Math.cos(angle) / size;
      const sin = Math.sin(angle) / size;
      for (const p of sky) {
        const dx = p.x - cx;
        const dy = p.y - cy;
        const lens = (size * size) / (size * size + dx * dx + dy * dy);
        const light = p.light * (0.53 + 0.26 * Math.cos(p.phase + time * 1.6));
        stamp(field, grid, p.x + lens * dx, p.y + lens * dy, 3, light);
      }
      for (let r = 0, i = 0; r < rows; r++) {
        const dy = (r + 0.5) * cellHeight - cy;
        for (let c = 0; c < columns; c++, i++) {
          if (surfaces.solid[i]) continue;
          const dx = (c + 0.5) * cellWidth - cx;
          const x = dx * cos + dy * sin;
          const y = dy * cos - dx * sin;
          const d = Math.sqrt(x * x + y * y);
          const glow = 1 / (1 + 1.6 * (d - 1) ** 2);
          const outside = smooth(0.9, 1.07, d);
          const ring = smooth(0.115, 0, Math.abs(d - 1));
          const rim = (0.14 + 0.11 * flare) * glow + 0.66 * ring;
          // The far side of the tilted disk bends over the shadow. The near side crosses in front.
          const lift = 1.32 * smooth(1.75, 0, Math.abs(x));
          const track = y < -0.06 ? Math.abs(y + lift) : Math.abs(y - lift * 0.38);
          const band = track / (0.14 + 0.092 * Math.abs(x));
          const halo = smooth(2.2, 0, band) * smooth(4.5, 1.1, Math.abs(x));
          const filament =
            halo > 0
              ? Math.sin(12 * band + 2.2 * x + time * 2.2) * Math.sin(5 * x + 2.5 * time)
              : 0;
          const light =
            (0.36 + 0.42 * smooth(0.65, 0, band) + 0.25 * filament + 0.2 * flare) *
            (1 - 0.15 * x) *
            halo *
            (y < 0 ? outside : 1);
          const jet =
            special *
            Math.exp((-Math.abs(x) * 9) / (1 + 0.38 * Math.abs(y))) *
            smooth(0.6, 1.3, Math.abs(y)) *
            (0.69 + 0.27 * Math.sin(14 * Math.abs(y) - 9 * time));
          field[i] = jet + 0.025 + outside * (field[i]! + 0.023) + rim * smooth(0.85, 1, d) + light;
        }
      }
      for (let i = 0; i < life.length; i++) {
        if (life[i]! <= 0) continue;
        const x = points[i * 2]!;
        const y = points[i * 2 + 1]!;
        const light = smooth(0, 0.7, life[i]!);
        stroke(
          field,
          grid,
          x,
          y,
          x - speed[i * 2]! * 0.1,
          y - speed[i * 2 + 1]! * 0.1,
          0.61 * light,
        );
        stamp(field, grid, x, y, 3, light);
      }
    },
    click(x, y) {
      flare = 1;
      scatter(x, y, 21);
    },
    type(x, y, strength) {
      scatter(x, y, 2 + Math.round(3 * strength));
    },
  };
}
