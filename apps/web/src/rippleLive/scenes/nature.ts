import {
  createRandom,
  simulation,
  noise,
  smooth,
  mix,
  bell,
  sin,
  cos,
  hypot,
  exp,
  max,
  min,
  clamp,
  floor,
} from "./field";

// Local flocking uses a short-range spatial hash, with a drifting, splitting
// formation as the long-range goal. No all-pairs pass.
export const murmuration = simulation(261, (s) => {
  const n = clamp(floor(s.g.columns * s.g.rows * 0.18), 335, 1260),
    w = s.w,
    r = 0.075;
  const cols = Math.ceil(w / r) + 2,
    rows = Math.ceil(1 / r) + 2;
  const head = new Int32Array(cols * rows),
    next = new Int32Array(n);
  const pos = new Float32Array(2 * n),
    vel = new Float32Array(2 * n);
  const tilt = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = s.random();
    tilt[i] = u;
    pos[i * 2] = u * w;
    pos[i * 2 + 1] = 0.5 + 0.2 * cos(u * 6) + (s.random() - 0.5) * 0.24;
  }
  return {
    advance() {
      const { t, dt } = s;
      head.fill(-1);
      for (let i = 0; i < n; i++) {
        const key = (1 + floor(pos[i * 2 + 1]! / r)) * cols + 1 + floor(pos[i * 2]! / r);
        next[i] = head[key]!;
        head[key] = i;
      }
      const split = 0.22 * pow4(max(0, sin(0.61 * t - 1.6)));
      for (let i = 0; i < n; i++) {
        const k = i * 2,
          x = pos[k]!,
          y = pos[k + 1]!,
          u = tilt[i]!;
        const key = (1 + floor(y / r)) * cols + 1 + floor(x / r);
        let ax = 0,
          ay = 0,
          sx = 0,
          sy = 0,
          count = 0;
        for (let cy = key - cols; cy <= key + cols; cy += cols)
          for (let c = cy - 1; c <= cy + 1; c++) {
            for (let j = head[c]!; j >= 0; j = next[j]!) {
              if (j === i) continue;
              const dx = pos[2 * j]! - x,
                dy = pos[2 * j + 1]! - y,
                d = dx * dx + dy * dy;
              if (d > r * r) continue;
              if (d < 0.00036) {
                sx -= dx / (0.00003 + d);
                sy -= dy / (0.00003 + d);
              }
              ax += dx * 2 + vel[j * 2]!;
              ay += dy * 2 + vel[j * 2 + 1]!;
              count++;
            }
          }
        const phi = t * 0.57 + u * 5.7;
        const reach = mix(0.81, 0.22, 0.5 + 0.5 * cos(0.7 * t));
        const xgoal =
          w *
          (0.5 +
            0.34 * sin(phi * 0.75 + 1.93) * reach +
            0.61 * (u - 0.5) * (1.33 - reach) +
            0.07 * sin(i * 213.31));
        const ygoal = mix(
          0.49 +
            0.24 * sin(phi * 1.35) +
            0.1 * cos(6 * u - 1.4 * t) +
            0.126 * cos(i * 61.274 + t * 0.37) +
            split * (i % 2 ? 1 : -1),
          0.47 + (i % 2 ? 1 : -1) * (0.21 + 0.106 * sin(6 * u + t * 2)) + 0.067 * sin(i * 163),
          s.event,
        );
        const avoid = s.near(x, y, 0.19) * (s.down ? 84 : 36);
        let vx = vel[k]!,
          vy = vel[k + 1]!;
        let fx =
          s.scroll * 2.7 * (1.25 - y) +
          (xgoal - x) * 4.5 -
          vx * 2.7 +
          0.011 * sx +
          (x - s.mx) * avoid;
        let fy = (ygoal - y) * 4.5 - vy * 2.7 + 0.011 * sy + (y - s.my) * avoid;
        if (count) {
          fx += (ax / count - vx) * 2.8;
          fy += (ay / count - vy) * 2.8;
        }
        for (const p of s.pulses) {
          if (!s.visible(p.x, p.y, x, y)) continue;
          const dx = x - p.x,
            dy = y - p.y,
            k = exp(-19 * (dx * dx + dy * dy) - 5 * p.age) * 145 * p.amp;
          fx += k * dx;
          fy += k * dy;
        }
        vx += fx * dt;
        vy += fy * dt;
        const cap = max(1, hypot(vx, vy) / 0.76);
        vel[k] = vx / cap;
        vel[k + 1] = vy / cap;
        pos[k] = x + vel[k]! * dt;
        pos[k + 1] = y + vel[k + 1]! * dt;
        if (s.frame.surfaces.any) {
          pos[k] = pos[k]! * s.h;
          pos[k + 1] = pos[k + 1]! * s.h;
          vel[k] = vel[k]! * s.h;
          vel[k + 1] = vel[k + 1]! * s.h;
          s.frame.surfaces.collide(pos, vel, i, 4, 0.28, 0.96, dt);
          pos[k] = pos[k]! / s.h;
          pos[k + 1] = pos[k + 1]! / s.h;
          vel[k] = vel[k]! / s.h;
          vel[k + 1] = vel[k + 1]! / s.h;
        }
        pos[k] = clamp(pos[k]!, 0, w);
        pos[k + 1] = clamp(pos[k + 1]!, 0, 1);
      }
    },
    paint() {
      const { t } = s;
      s.wash(
        (x, y) =>
          0.032 +
          0.13 * y +
          0.125 * bell((y - 0.82) / 0.12) * noise(3 * x + t * 0.12, 21 * y) +
          0.037 * noise(x * 4 + t * 0.12, y * 5),
      );
      for (let i = 0; i < n; i++) {
        const x = pos[i * 2]!,
          y = pos[i * 2 + 1]!,
          a = 0.39 + 0.23 * cos(tilt[i]! * 5 + t * 2);
        s.dot(x, y, 0.006, a * 1.23);
        if (i % 13 === 0) {
          const dy = 0.013 * sin(9 * t + i);
          s.line(x - 0.016, y + dy, x, y, 0.54);
          s.line(x, y, x + 0.016, y + dy, 0.54);
        }
      }
    },
  };
});
function pow4(x: number) {
  return x * x * x * x;
}

// Freeze a branching skeleton once per change of surface layout. Each segment
// remembers its distance from the root, so the freeze front travels along it.
export const frost = simulation(79, (s) => {
  type Stem = {
    x: number;
    y: number;
    u: number;
    v: number;
    length: number;
    phase: number;
    depth: number;
    dist: number;
  };
  let stems: Stem[] = [],
    revision = -1;
  const heat = new Float32Array(s.g.columns * s.g.rows);
  function grow(
    x: number,
    y: number,
    a: number,
    l: number,
    depth: number,
    d: number,
    phase: number,
  ) {
    const u = x + l * cos(a),
      v = y + l * sin(a);
    if (x < -0.06 || x > s.w + 0.06 || y < -0.06 || y > 1.06 || stems.length > 9400) return;
    stems.push({ x, y, u, v, phase, length: l, depth, dist: d });
    if (depth === 0) return;
    for (let i = 1; i <= 6; i++) {
      const side = i % 2 === 0 ? 1 : -1,
        q = 0.132 * i;
      const next = a + side * (0.88 + 0.13 * s.random());
      grow(
        mix(x, u, q),
        mix(y, v, q),
        next,
        l * (0.56 - 0.32 * q) * (0.8 + 0.25 * s.random()),
        depth - 1,
        d + l * q,
        phase,
      );
    }
  }
  function seed() {
    stems = [];
    s.random = createRandom(79);
    for (let j = 0; j < 10; j++) {
      const x = j < 4 ? (j % 2 ? s.w : 0) : (s.w * (j - 3.5)) / 6;
      const y = j < 4 ? (j < 2 ? 0 : 1) : j % 2;
      const a =
        j < 4
          ? (j % 2 ? 2.45 : 0.69) * (j < 2 ? 1 : -1)
          : (y ? -0.5 : 0.5) * Math.PI + 0.55 * cos(j);
      grow(x, y, a, 0.55 + 0.28 * s.random(), 2, 0, j * 1.732);
    }
    for (let k = 0; k < 6; k++)
      grow(s.w * 0.52, 0.488, (k * Math.PI) / 3 + 0.26, min(0.31, s.w * 0.25), 2, 0, 0.62);
    if (!s.frame.surfaces.any) return;
    for (let y = 0.04; y < 1; y += 0.021)
      for (let x = 0.035; x < s.w; x += 0.108) {
        if (!s.blocked(x, y) && s.blocked(x, y + 0.022))
          grow(x, y, -1.55 + 0.67 * sin(44 * x), 0.09 + 0.13 * s.random(), 2, 0, x * 3.1);
      }
  }
  return {
    advance() {
      if (revision !== s.frame.surfaces.version) {
        seed();
        revision = s.frame.surfaces.version;
      }
    },
    paint() {
      s.wash((x, y, i) => {
        const local = s.near(x, y, 0.126) * (s.down ? 4 : 2);
        let temp = max(0, heat[i]! - s.dt * 0.29, local);
        for (const e of s.pulses) {
          const d = hypot(e.x - x, e.y - y);
          if (d > 0.24 || !s.visible(e.x, e.y, x, y)) continue;
          temp = max(temp, (1 - smooth(0.03, 0.24, d)) * max(0, 1 - e.age * 1.45) * e.amp * 2.7);
        }
        heat[i] = min(1, temp);
        const edges = min(x, y, 1 - y, s.w - x, s.distance(x, y));
        return 0.055 + 0.32 * exp(-edges * 7) * noise(32 * x, 32 * y);
      });
      for (const b of stems) {
        const front =
          0.18 * s.scroll * sin(b.phase * 4 + b.dist * 17) +
          0.52 +
          0.399 * sin(b.phase + s.t * 0.38);
        const q = smooth(b.dist, b.dist + b.length, front);
        if (!q) continue;
        const shine = bell((front - b.dist - b.length) / 0.061);
        s.line(b.x, b.y, mix(b.x, b.u, q), mix(b.y, b.v, q), 0.34 + b.depth * 0.17 + 0.31 * shine);
        if (b.depth > 1) s.dot(mix(b.x, b.u, q), mix(b.y, b.v, q), 0.013, 0.51 * shine);
      }
      if (s.event > 0)
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI * i) / 3 + 0.26,
            l = s.event * 0.466;
          const x = s.w * 0.52,
            y = 0.488;
          s.line(x, y, x + l * cos(a), y + l * sin(a), 1.85);
          for (let j = 1; j <= 6; j++)
            for (const d of [-1, 1]) {
              const u = x + (cos(a) * l * j) / 7,
                v = y + (sin(a) * l * j) / 7;
              const r = l * (0.36 - 0.04 * j);
              s.line(u, v, u + r * cos(a + d), v + r * sin(a + d), 1.28);
            }
        }
      for (let i = 0; i < heat.length; i++)
        s.pixels[i] = (1 - exp(-1.07 * s.pixels[i]!)) * (1 - 0.96 * heat[i]!);
    },
  };
});
