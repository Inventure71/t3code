import type { PaintedScene } from "../../rippleRotation";
import type { RippleGrid } from "../grid";
import { clamp, smooth, stamp } from "../sim/util";

import type { SimulationFactory } from "./types";
import night from "./art/night.txt?raw";
import sky from "./art/sky.txt?raw";
import wave from "./art/wave.txt?raw";

const TAU = Math.PI * 2;
const { sin, cos, abs, sqrt, atan2 } = Math;
type Brush = (x: number, y: number, time: number) => number;

// Reduce the source to a grid of tones. Preserve isolated stars and foam
// with a little of the peak value, then sharpen the contours before motion.
// The reference is never drawn. Every frame only emits one tone per glyph.
function painting(source: string): Brush {
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";
  const rows = source.trim().split(/\r?\n/);
  const w = rows[0]!.length / 2;
  const h = rows.length / 4;
  const tones = new Float32Array(w * h);
  const ink = new Float32Array(w * h);
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      let total = 0,
        peak = 0;
      for (let j = 0; j < 4; j++) {
        const line = rows[row * 4 + j]!;
        const a = alphabet.indexOf(line[2 * col]!);
        const b = alphabet.indexOf(line[2 * col + 1]!);
        total += a + b;
        peak = Math.max(peak, a, b);
      }
      tones[row * w + col] = ((0.82 * total) / 8 + 0.18 * peak) / 63;
    }
  }
  for (let i = 0; i < tones.length; i++) {
    const v = tones[i]!;
    const around =
      i < w || i >= tones.length - w || i % w < 2 || i % w >= w - 2
        ? v
        : (tones[i - 2]! + tones[i + 2]! + tones[i - w]! + tones[i + w]!) * 0.25;
    ink[i] = clamp((v - 0.085) * 1.32 + (v - around) * 0.62, 0, 1);
  }
  return (u, v) => {
    const x = clamp(u * w - 0.5, 0, w - 1.001);
    const y = clamp(v * h - 0.5, 0, h - 1.001);
    const col = Math.floor(x),
      row = Math.floor(y);
    const i = row * w + col;
    const a = ink[i]! + (ink[i + 1]! - ink[i]!) * (x - col);
    const b = ink[i + w]! + (ink[i + w + 1]! - ink[i + w]!) * (x - col);
    return a + (b - a) * (y - row);
  };
}

function starrySky(): Brush {
  const paint = painting(sky);
  return (x, y, t) => {
    const small = x > 0.59 && y > 0.34;
    const u = (x - (small ? 0.689 : 0.488)) * 1.28;
    const v = y - (small ? 0.475 : 0.338);
    const r2 = u * u + v * v;
    const strength = Math.max(0, 1 - r2 / (small ? 0.011 : 0.048));
    // Two counter-rotating currents follow the brushwork above the village.
    const twist =
      strength * strength * (small ? -1 : 1) * (1.25 * sin(0.47 * t) + 0.55 * sin(1.13 * t));
    const dx = (u * cos(twist) - v * sin(twist) - u) / 1.28;
    const dy = u * sin(twist) + v * cos(twist) - v;
    const light = paint(x + dx, y + dy, t);
    const current = 1 - smooth(0.56, 0.74, y);
    const stroke = 0.078 * sin(48 * sqrt(r2) - t * 1.6 + 3 * atan2(v, u)) * strength;
    const glow = 0.12 * sin(2 * t + x * 28 + y * 16) * smooth(0.53, 0.86, light);
    return light * (0.88 + current * (0.05 * sin(25 * y + 12 * x - t) + glow)) + stroke;
  };
}

function river(): Brush {
  const paint = painting(night);
  return (x, y, t) => {
    const water = smooth(0.463, 0.49, y) * (1 - smooth(0.68, 0.755, y)) * smooth(0.045, 0.15, x);
    const ripple =
      sin(147 * y - 2.3 * t + sin(15 * x + t)) + 0.52 * cos(218 * y + 25 * x - 3.5 * t);
    const value = paint(x + 0.005 * water * ripple, y + 0.003 * water * sin(83 * x + 2 * t), t);
    const shimmer = water * 0.17 * ripple + (y < 0.41 ? 0.24 * sin(2 * t + 39 * x + 5 * y) : 0);
    return value * (1 + shimmer);
  };
}

function printWave(): Brush {
  const paint = painting(wave);
  return (x, y, t) => {
    const dx = (x - 0.404) * 1.5,
      dy = y - 0.34;
    const crest = Math.max(0, 1 - 5 * (dx * dx + dy * dy)) ** 2;
    const phase = t * 1.32;
    const swell = smooth(0.71, 0.95, y) * sin(20 * x - phase);
    const curl = 0.13 * crest * sin(phase - 0.6);
    const value = paint(
      x - 0.022 * crest * sin(phase) - curl * dy,
      y + 0.028 * crest * cos(phase) + curl * dx + 0.009 * swell,
      t,
    );
    return (
      value * (0.94 + 0.08 * cos(54 * x + 8 * y - t * 2.7)) + 0.06 * crest * sin(40 * y - phase)
    );
  };
}

// A slowly precessing rosette with woven, crossing strands of light.
const loom: Brush = (x, y, t) => {
  const dx = 1.62 * (x - 0.5),
    dy = y - 0.5;
  const r = sqrt(dx * dx + dy * dy);
  const angle = atan2(dy, dx);
  let thread = 0;
  for (let k = 0; k < 3; k++) {
    const a = angle + (k * TAU) / 3;
    const curve = 0.316 + 0.139 * sin(5 * a + 0.28 * t) + 0.068 * cos(3 * a - 0.43 * t);
    const width = 0.052 + 0.028 * sin(2 * a + 0.5 * t);
    const d = (r - curve) / width;
    if (abs(d) < 1) {
      const silk = 0.62 + 0.27 * cos(15 * d + 0.85 * t) + 0.11 * sin(12 * a - t);
      thread += (1 - d * d) * silk;
    }
  }
  return 0.04 + thread * 0.75 + 0.44 * Math.max(0, 1 - r * 12);
};

// Cut-paper archways open onto a low sun. The lower quarter is reflected in the tide.
const gates: Brush = (x, y, t) => {
  const reflection = Math.max(0, y - 0.74);
  const v = y - 2 * reflection;
  const u =
    (x - 0.5) * 1.6 + reflection * (0.062 * sin(199 * y - t * 1.6) + 0.024 * sin(340 * y + 3 * t));
  const top = Math.min(0, v - 0.558);
  const radius = sqrt(u * u + top * top);
  const arch = 7.5 * radius + 0.115 * sin(0.6 * t - 8 * radius);
  const edge = arch - Math.floor(arch);
  const disc = 1 - smooth(0.083, 0.092, sqrt(u * u + (v - 0.602) ** 2));
  const rim = 1 - smooth(0.012, 0.036, abs(radius - 0.24));
  const layer =
    (0.088 + 0.4 * edge * edge + 0.17 * sin(arch * 1.24 - 0.4 * t)) *
    (1 - smooth(0.43, 0.88, radius));
  const ink = radius < 0.16 ? 0.18 + 0.8 * disc : 0.08 + layer + 0.34 * rim;
  return reflection > 0 ? ink * (0.48 + 0.22 * sin(190 * y - t * 2 + 10 * x)) : ink;
};

// Three ink ridges move at different speeds through drifting valley mist.
// The foreground interrupts the sun and folds back into the water below.
const silkPeaks: Brush = (x, y, t) => {
  const reflection = Math.max(0, y - 0.74);
  const v = y - 2 * reflection;
  const u =
    x + reflection * (0.05 * sin(166 * y - 1.6 * t) + 0.03 * cos(94 * y + 11 * x + 2.2 * t));
  const dx = (u - 0.68) * 1.62,
    dy = v - 0.276 + 0.026 * sin(0.27 * t);
  const r = sqrt(dx * dx + dy * dy);
  let ink = 0.035 + 0.12 * v + 0.15 * Math.exp(-10 * r) + 0.79 * (1 - smooth(0.087, 0.1, r));
  for (let i = 0; i < 3; i++) {
    const q = u * 11 + 4.7 * i + 0.18 * (i + 1) * sin(0.15 * t + 0.8 * i);
    const ridge =
      0.39 +
      0.127 * i +
      0.09 * sin(q + sin(1.7 * q)) +
      0.047 * cos(2.28 * q) +
      0.012 * sin(7 * q + cos(6 * q));
    const d = v - ridge;
    const edge = 1 - smooth(0, 0.032, abs(d));
    const fog =
      smooth(0.012, 0.176, d) *
      (0.42 + 0.12 * sin(39 * v + 6 * u + 0.34 * t + i) + 0.12 * cos(16 * u - t * 0.48));
    ink =
      ink * (1 - smooth(-0.006, 0.006, d)) +
      (0.055 + fog) * smooth(-0.006, 0.006, d) +
      edge * (0.52 - 0.1 * i);
  }
  if (reflection > 0)
    return (
      ink * (0.41 + 0.19 * sin(204 * y + 7 * u + 2.2 * t)) +
      0.5 * Math.exp(-32 * abs(u - 0.68)) * (0.6 + 0.4 * cos(180 * y - 2 * t))
    );
  return ink;
};

// Eclipsing discs surrounded by a moving corona of engraved sun rays.
const goldenEclipse: Brush = (x, y, t) => {
  const u = (x - 0.5) * 1.62,
    v = y - 0.49;
  const a = atan2(v, u),
    r = sqrt(u * u + v * v);
  const dx = u - 0.069 * sin(t * 0.34),
    dy = v + 0.027 * cos(t * 0.34);
  const moon = sqrt(dx * dx + dy * dy);
  const d = r - 0.217;
  const rays = 0.5 + 0.5 * cos(42 * a + 0.85 * sin(5 * a + 0.6 * t) + 2 * r - 0.21 * t);
  const length = 0.103 + 0.07 * cos(9 * a - 0.38 * t) + 0.036 * sin(18 * a + t) + 0.112 * rays;
  const beam = (0.15 + 0.56 * rays) * (1 - smooth(0.025, length + 0.065, d));
  const arc = 1 - smooth(0.002, 0.012, abs(r - 0.413 - 0.018 * cos(4 * a + t * 0.47)));
  const rim = 1 - smooth(0.004, 0.023, abs(d));
  const phase = a + 0.17 * t;
  const bead = (0.5 + 0.5 * cos(12 * phase)) ** 9;
  const sky = 0.027 + 0.075 * rays * Math.exp(-5 * Math.max(0, d)) + arc * (0.24 + 0.68 * bead);
  const sun = sky + beam + rim * 0.44 + 0.33 * (1 - smooth(-0.01, 0.01, d));
  return sun * smooth(0.19, 0.208, moon) + 0.19 * (1 - smooth(0, 0.017, abs(moon - 0.2)));
};

function brushFor(scene: PaintedScene) {
  switch (scene) {
    case "starry-night":
      return starrySky();
    case "great-wave":
      return printWave();
    case "rhone":
      return river();
    case "orbital-loom":
      return loom;
    case "paper-gates":
      return gates;
    case "silk-peaks":
      return silkPeaks;
    case "golden-eclipse":
      return goldenEclipse;
  }
}

function spray(target: Float32Array, grid: RippleGrid, t: number) {
  // A fan of foam falls under gravity from the moving lip.
  for (let i = 0; i < 42; i++) {
    const age = (t * 0.74 + i * 0.618) % 1;
    const phase = (t - age / 0.74) * 1.32;
    const x = 0.46 + 0.022 * sin(phase) + 0.064 * cos(i * 13) + age * (0.07 + 0.095 * sin(i * 8));
    const y = 0.275 - 0.028 * cos(phase) + 0.086 * sin(i * 5) - 0.28 * age + 0.495 * age * age;
    stamp(target, grid, x * grid.width, y * grid.height, 10, 0.68 * sin(age * Math.PI));
  }
}

// Paint into the glyph field, using different local deformations on each
// work. A stroke changes the pigment only on its own side of a message.
export function createArt(scene: PaintedScene): SimulationFactory {
  return (grid) => {
    const brush = brushFor(scene),
      { columns, rows, width, height } = grid;
    const touches: { x: number; y: number; age: number; power: number }[] = [];
    function touch(x: number, y: number, power: number) {
      if (touches.length === 5) touches.shift();
      touches.push({ x, y, age: 0, power });
    }
    let wait = 0;
    return {
      click(x, y) {
        touch(x, y, 1.15);
      },
      type(x, y, strength) {
        touch(x, y, 0.44 * strength);
      },
      step({ dt, pointer }) {
        for (const p of touches) p.age += dt;
        while (touches.length && touches[0]!.age > 2.65) touches.shift();
        wait -= dt;
        if (
          pointer.present &&
          wait <= 0 &&
          (pointer.pressed || Math.hypot(pointer.vx, pointer.vy) > 55)
        ) {
          touch(pointer.x, pointer.y, pointer.pressed ? 0.42 : 0.19);
          wait = 0.115;
        }
      },
      paint(target, { time: t, special: k, age, scroll, travel, surfaces }) {
        const twist = travel * 1.65;
        for (let row = 0, i = 0; row < rows; row++) {
          const v = (row + 0.5) / rows;
          for (let col = 0; col < columns; col++, i++) {
            if (surfaces.solid[i]) continue;
            const u = (col + 0.5) / columns;
            let press = 0,
              x = u,
              y = v,
              ink = 0;
            for (const p of touches) {
              const dx = (u * width - p.x) / height,
                dy = v - p.y / height,
                q = dx * dx + dy * dy;
              if (q > 0.12 || !surfaces.visible(p.x, p.y, u * width, v * height)) continue;
              const a =
                p.power * Math.exp(-32 * q - p.age * 1.42) * (0.45 + 0.55 * sin(0.8 + p.age * 4));
              press += a;
              if (scene === "starry-night" || scene === "orbital-loom") {
                const angle = a * (scene === "starry-night" ? 2.45 : -1.6);
                x += ((dx * (cos(angle) - 1) - dy * sin(angle)) * height) / width;
                y += dy * (cos(angle) - 1) + dx * sin(angle);
              }
            }
            switch (scene) {
              case "starry-night": {
                const dx = (u - 0.51) * 1.58,
                  dy = v - 0.32,
                  r = dx * dx + dy * dy;
                const a = (scroll * 0.86 + k * (1.9 + 0.7 * sin(age * 1.53))) * Math.exp(-5 * r);
                x += ((cos(a) - 1) * dx - dy * sin(a)) / 1.58;
                y += dy * (cos(a) - 1) + dx * sin(a);
                ink = 0.24 * press;
                break;
              }
              case "great-wave": {
                const lip = Math.exp(-10 * ((u - 0.43) ** 2 + (v - 0.33) ** 2));
                const crest = press + 0.68 * scroll * lip + k * lip * (1 + 0.36 * sin(3 * age));
                x -= 0.06 * crest;
                y += 0.115 * crest * cos(u * 6 - 2.7);
                ink = 0.53 * Math.abs(crest) * (0.5 + 0.5 * cos(v * 76 + u * 43 - t * 7));
                break;
              }
              case "rhone": {
                const water = smooth(0.3, 0.56, v);
                y -= 0.084 * press + (v - 0.52) * scroll * 0.26 * water;
                x += 0.014 * (press * 4 + water * (1.7 * k + scroll)) * sin(137 * v - t * 4);
                ink =
                  0.36 * press +
                  k *
                    water *
                    (0.38 + 0.24 * sin(192 * v + t * 4)) *
                    Math.max(0, cos(40 * u + t)) ** 10;
                break;
              }
              case "orbital-loom": {
                const dx = (u - 0.5) * 1.62,
                  dy = v - 0.5,
                  a = twist + k * 1.4 * sin(6 * atan2(dy, dx) + age * 1.25);
                x += ((cos(a) - 1) * dx - dy * sin(a)) / 1.62;
                y += dy * (cos(a) - 1) + dx * sin(a);
                ink = 0.18 * press;
                break;
              }
              case "paper-gates": {
                const zoom =
                  1 + 0.22 * scroll + 0.33 * press + 0.24 * k * sin(2.4 * age + 9 * abs(u - 0.5));
                x = 0.5 + (u - 0.5) * zoom;
                y = 0.55 + (v - 0.55) * zoom;
                ink = 0.27 * press;
                break;
              }
              case "silk-peaks": {
                x += 0.12 * scroll * (0.16 + v * v);
                y += 0.128 * press + 0.024 * k * sin(14 * u + 2 * age);
                ink =
                  0.17 * press +
                  k * 0.52 * Math.exp(-(((v - 0.58 + 0.09 * sin(u * 6 + age)) / 0.09) ** 2));
                break;
              }
              case "golden-eclipse": {
                const dx = (u - 0.5) * 1.62,
                  dy = v - 0.49;
                const a = twist + 0.36 * press;
                x = 0.5 + ((dx * cos(a) - dy * sin(a)) * (1 - 0.28 * press)) / 1.62;
                y = 0.49 + (dy * cos(a) + dx * sin(a)) * (1 - 0.28 * press);
                const d = (dx - 0.221 * cos(age * 1.3)) ** 2 + (dy - 0.221 * sin(age * 1.3)) ** 2;
                ink =
                  0.46 * press +
                  k *
                    (1.65 * Math.exp(-d * 132) +
                      0.62 * Math.exp(-55 * abs(sqrt(dx * dx + dy * dy) - 0.22)));
                break;
              }
            }
            target[i] = clamp(brush(x, y, t) + ink, 0, 1.25);
          }
        }
        if (scene === "great-wave") {
          spray(target, grid, t);
          if (k > 0.15) spray(target, grid, t + 0.29 * k);
        }
      },
    };
  };
}
