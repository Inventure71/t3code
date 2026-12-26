import { createWaves } from "../sim/waves";
import type { SimulationFactory, SceneFrame } from "./types";
import type { RippleGrid } from "../grid";
import { clamp, createRandom, smooth, stamp, stroke, noise } from "../sim/util";
export { clamp, smooth, noise, createRandom };
export const { sin, cos, hypot, sqrt, exp, abs, max, min, atan2, PI, floor, pow } = Math;
export const tau = PI * 2;
export const bell = (x: number) => exp(-x * x);
export const mod = (x: number, p = 1) => x - p * floor(x / p);
export const mix = (a: number, b: number, q: number) => a + (b - a) * q;
export type Pulse = { x: number; y: number; age: number; amp: number };
type Behavior = {
  write?(x: number, y: number, strength: number): void;
  sonar?: boolean;
  advance?(): void;
  paint(): void;
  kick?(e: Pulse): void;
};

// One world unit is a screen height. The projected coordinates and the mouse
// share this metric so circles stay circular in tall and wide windows.
export class Field {
  g: RippleGrid;
  w: number;
  h: number;
  cell: number;
  dt = 0;
  t = 0;
  mx: number;
  my = 0.5;
  hover = 0;
  down = false;
  eventAge = 99;
  event = 0;
  pulses: Pulse[] = [];
  pixels!: Float32Array;
  frame!: SceneFrame;
  random: () => number;
  constructor(grid: RippleGrid, seed: number) {
    this.g = grid;
    this.h = grid.height;
    this.w = grid.width / grid.height;
    this.mx = this.w / 2;
    this.cell = grid.cellHeight / grid.height;
    this.random = createRandom(seed);
  }
  wash(fn: (x: number, y: number, i: number) => number) {
    const { columns, rows } = this.g;
    const sx = this.w / columns,
      sy = 1 / rows;
    for (let j = 0, k = 0; j < rows; j++)
      for (let i = 0; i < columns; i++, k++) this.pixels[k] = fn((i + 0.5) * sx, (j + 0.5) * sy, k);
  }
  dot(x: number, y: number, r: number, a: number) {
    stamp(this.pixels, this.g, x * this.h, y * this.h, r * this.h, a);
  }
  line(x: number, y: number, u: number, v: number, a: number) {
    stroke(this.pixels, this.g, x * this.h, y * this.h, u * this.h, v * this.h, a);
  }
  circle(x: number, y: number, r: number, a: number, ratio = 1, start = 0, end = tau) {
    const n = max(10, Math.ceil((r * (end - start) * this.h) / 9));
    let xx = x + r * cos(start),
      yy = y + r * ratio * sin(start);
    for (let i = 1; i <= n; i++) {
      const t = start + ((end - start) * i) / n,
        u = x + r * cos(t),
        v = y + r * ratio * sin(t);
      this.line(xx, yy, u, v, a);
      xx = u;
      yy = v;
    }
  }
  blocked(x: number, y: number) {
    return this.frame.surfaces.isSolid(x * this.h, y * this.h);
  }
  distance(x: number, y: number) {
    return this.frame.surfaces.distanceAt(x * this.h, y * this.h) / this.h;
  }
  scroll = 0;
  travel = 0;
  speed = 0;
  visible(x: number, y: number, u: number, v: number) {
    return this.frame.surfaces.visible(x * this.h, y * this.h, u * this.h, v * this.h);
  }
  near(x: number, y: number, r: number) {
    if (!this.hover) return 0;
    const d = ((x - this.mx) ** 2 + (y - this.my) ** 2) / (r * r);
    return d < 8 && this.visible(this.mx, this.my, x, y)
      ? this.hover * (1 + this.speed * 0.42) * exp(-d)
      : 0;
  }
  // Heat, gravity and painted features are anchored to the point of contact.
  press(x: number, y: number, r: number) {
    let amp = 0;
    for (const e of this.pulses) {
      const q = ((x - e.x) ** 2 + (y - e.y) ** 2) / (r * r);
      if (q < 6 && this.visible(e.x, e.y, x, y)) amp += exp(-q - e.age * 1.35) * e.amp;
    }
    return min(1.3, amp);
  }
  // A true reflected pressure field for the three sonar/water scenes.
  wave(i: number) {
    return this.waveRemaining > 0 ? (this.water?.height[i] ?? 0) : 0;
  }
  waveRemaining = 0;
  water?: ReturnType<typeof createWaves>;
  ping(x: number, y: number, power = 2.4) {
    this.waveRemaining = 5;
    const waves = (this.water ??= createWaves());
    waves.syncSurfaces(this.g, this.frame.surfaces);
    waves.splash(this.g, x * this.h, y * this.h, clamp(0.055 * this.h, 17, 31), power);
  }
}

export function simulation(seed: number, init: (s: Field) => Behavior): SimulationFactory {
  return (g) => {
    const f = new Field(g, seed),
      b = init(f);
    function fire(x: number, y: number, amp: number) {
      const e = { x: x / f.h, y: y / f.h, age: 0, amp };
      if (f.pulses.length >= 6) f.pulses.shift();
      f.pulses.push(e);
      b.kick?.(e);
    }
    return {
      step(frame) {
        f.frame = frame;
        f.scroll = frame.scroll;
        f.travel = frame.travel;
        f.speed = min(1, hypot(frame.pointer.vx, frame.pointer.vy) / 620);
        f.dt = frame.dt;
        f.t += f.dt;
        f.event = frame.special;
        f.eventAge = frame.age;
        if (f.water && f.waveRemaining > 0) {
          f.water.step(f.dt, g, frame.surfaces, {
            speed: clamp(g.height * 0.56, 145, 328),
            damping: 1.04,
            wallLoss: 1.5,
            margin: 2,
          });
          f.waveRemaining -= frame.dt;
          if (f.waveRemaining <= 0) f.water.clear();
        }
        const p = frame.pointer;
        if (p.present) {
          f.mx = p.x / f.h;
          f.my = p.y / f.h;
        }
        f.hover = mix(f.hover, Number(p.present), 1 - exp(-f.dt * 10));
        f.down = p.pressed;
        for (const e of f.pulses) e.age += f.dt;
        while (f.pulses.length && f.pulses[0]!.age >= 2.5) f.pulses.shift();
        b.advance?.();
      },
      paint(field) {
        f.pixels = field;
        b.paint();
      },
      click(x, y, frame) {
        f.frame = frame;
        fire(x, y, 1);
      },
      type(x, y, strength, frame) {
        f.frame = frame;
        if (b.write) b.write(x / f.h, y / f.h, strength);
        else if (b.sonar) f.ping(x / f.h, y / f.h, 0.66 * strength);
        else {
          if (f.pulses.length >= 6) f.pulses.shift();
          f.pulses.push({
            x: x / f.h,
            y: y / f.h,
            age: 0,
            amp: 0.17 * strength,
          });
        }
      },
    };
  };
}
