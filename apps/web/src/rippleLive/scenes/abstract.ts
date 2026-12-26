import {
  simulation,
  smooth,
  noise,
  mix,
  mod,
  clamp,
  sin,
  cos,
  hypot,
  tau,
  atan2,
  abs,
  exp,
  max,
  min,
  bell,
  floor,
  PI,
} from "./field";

export const plate = simulation(71, (s) => {
  const modes = [
    [4, 7],
    [3, 5],
    [6, 9],
    [2, 8],
    [5, 11],
    [4, 6],
    [3, 9],
  ];
  let a = 0,
    b = 0,
    blend = 1,
    beat = 0,
    until = 9;
  function tune() {
    a = b;
    b = (b + 1) % modes.length;
    blend = 0;
    until = s.t + 9;
  }
  return {
    kick(p) {
      beat = p.amp;
      tune();
    },
    advance() {
      if (s.t > until) tune();
      blend = min(1, blend + s.dt * 0.67);
      beat *= exp(-s.dt * 2.7);
    },
    paint() {
      const k = smooth(0, 1, blend),
        p0 = modes[a]!,
        p1 = modes[b]!;
      const factor = PI * (1.03 + 0.16 * s.scroll + 0.036 * sin(s.travel * 5)),
        phase = s.t * 0.42;
      const ca = 0.17 * sin(phase) + 0.055 * cos(0.7 * phase);
      s.wash((x, y) => {
        const rim = exp(-max(0, s.distance(x, y)) * 26);
        const local = s.near(x, y, 0.38) + rim * 0.11 + s.press(x, y, 0.12) * 1.8;
        const u =
          (x - s.w * 0.5) * (1 + 0.3 * local) +
          0.047 * cos(0.57 * s.t) +
          0.034 * beat * cos(y * 14 + s.t * 6);
        const v = (y - 0.5) * (1 + 0.3 * local) + 0.045 * sin(0.43 * s.t);
        const field = (m: number, n: number) =>
          cos(m * factor * u) * cos(n * factor * v) -
          (1 + ca) * cos(n * factor * u) * cos(m * factor * v);
        const z = mix(
          mix(field(p0[0]!, p0[1]!), field(p1[0]!, p1[1]!), k),
          sin(hypot(u, v) * 22 - s.t) * cos(7 * atan2(v, u)),
          s.event,
        );
        const sand = noise(134 * x + 0.47 * s.t, 137 * y);
        const width = 0.18 + 0.035 * sin(s.t * 1.8) + 0.065 * beat;
        return (
          0.035 +
          0.31 * rim * (0.5 + 0.5 * cos(z * 4)) +
          (0.63 * bell(z / width) + 0.23 * bell(z / 0.39)) * (0.5 + 0.78 * sand) +
          0.09 * sand +
          0.21 * beat * noise(x * 124, s.t * 4 + y * 90)
        );
      });
    },
  };
});

export const echo = simulation(230, (s) => {
  let anchorX = s.w * 0.33,
    anchorY = 0.46;
  function beacon(x: number, y: number) {
    const edge = s.frame.surfaces.nearestOpen(x * s.h, y * s.h);
    return edge && { x: edge.x / s.h, y: edge.y / s.h };
  }
  const buoys = Array.from({ length: 36 }, () => [s.random() * s.w, s.random()]);
  let pingIndex = -1;
  return {
    advance() {
      if (!s.event) {
        pingIndex = -1;
        return;
      }
      const count = floor(s.eventAge / 0.59);
      if (pingIndex !== count) {
        pingIndex = count;
        const origin = count % 2 ? beacon(anchorX, anchorY) : beacon(s.w - anchorX, 1 - anchorY);
        if (origin) s.ping(origin.x, origin.y, 5.1 * s.event);
      }
    },
    sonar: true,
    kick(p) {
      s.ping(p.x, p.y, 4.2);
      anchorX = p.x;
      anchorY = p.y;
    },
    paint() {
      // Keep the scanner on the nearest visible edge as messages cross it.
      const origin = beacon(anchorX, anchorY);
      if (!origin) return;
      const { x: cx, y: cy } = origin;
      const mirror = s.event ? beacon(s.w - anchorX, 1 - anchorY) : undefined;
      const { t } = s;
      const angle = t * 0.84 + s.travel * 3.3;
      s.wash((x, y, i) => {
        if (s.frame.surfaces.solid[i]) return 0;
        const dx = x - cx,
          dy = y - cy,
          d = hypot(dx, dy);
        const ang = mod(angle - atan2(dy, dx), tau);
        const radar = exp(-ang * 1.9);
        const r = mod(t * 0.32 - d, 1.05);
        const pulse = exp(-r * 4.8);
        const wave = s.wave(i);
        const clear = s.visible(cx, cy, x, y) ? 1 : 0;
        const env =
          noise(3.2 * x + t * 0.034, y * 3.2) +
          0.32 * noise(9 * x + 23, 9 * y + t * 0.09) +
          0.045 * sin(x * 12 + y * 9 + t);
        const contour = bell(sin(env * 22) / 0.48);
        const edge = s.frame.surfaces.any
          ? exp(-max(0, s.frame.surfaces.distance[i]! / s.h) * 44)
          : 0;
        const reach =
          clear * (radar + 0.92 * pulse) +
          abs(wave) +
          s.near(x, y, 0.176) +
          (mirror && s.visible(mirror.x, mirror.y, x, y)
            ? s.event * exp(-mod(-angle - atan2(y - mirror.y, x - mirror.x), tau) * 1.75)
            : 0);
        return (
          0.025 +
          0.093 * contour +
          reach * (0.13 + 0.62 * contour) +
          clear *
            (0.49 * bell(r / 0.029) +
              0.54 * bell(ang / 0.046) +
              0.17 * bell(sin((PI * d) / 0.16) / 0.18)) +
          0.55 * edge * (0.2 + reach) +
          max(0, wave) * 0.32
        );
      });

      s.dot(cx, cy, 0.028, 1);
      for (const [x, y] of buoys) {
        const q =
          Number(s.visible(cx, cy, x!, y!)) *
            exp(-mod(angle - atan2(y! - cy, x! - cx), tau) * 1.44) +
          s.near(x!, y!, 0.14);
        if (q > 0.045) {
          s.dot(x!, y!, 0.028, q * 1.25);
          s.circle(x!, y!, 0.006 + 0.048 * (1 - q), 0.83 * q);
        }
      }
      if (mirror) s.dot(mirror.x, mirror.y, 0.034, s.event);
    },
  };
});

export const tesseract = simulation(901, (s) => {
  let yaw = 0.3,
    roll = 0.1,
    turn = 0,
    aim = 0;
  const stars = Array.from({ length: 196 }, () => [s.random() * s.w, s.random(), s.random()]);
  // Project each bright edge into open spans. Contacts catch the
  // travelling highlight while the rest of the cube continues to rotate.
  function beam(x: number, y: number, u: number, v: number, power: number) {
    if (!s.frame.surfaces.any || s.visible(x, y, u, v)) {
      s.line(x, y, u, v, power);
      return;
    }
    const n = Math.max(2, Math.ceil((hypot(u - x, v - y) * s.h) / 5));
    let clear = !s.blocked(x, y),
      start = 0;
    for (let i = 1; i <= n; i++) {
      const q = i / n,
        open = !s.blocked(mix(x, u, q), mix(y, v, q));
      if (open === clear) continue;
      if (clear) {
        const end = (i - 1) / n,
          ex = mix(x, u, end),
          ey = mix(y, v, end);
        s.line(mix(x, u, start), mix(y, v, start), ex, ey, power);
        s.dot(ex, ey, 0.025, power * 1.6);
      } else {
        start = q;
        s.dot(mix(x, u, q), mix(y, v, q), 0.025, power * 1.6);
      }
      clear = open;
    }
    if (clear) s.line(mix(x, u, start), mix(y, v, start), u, v, power);
  }
  const edges: [number, number][] = [];
  for (let i = 0; i < 16; i++) for (let d = 1; d < 16; d *= 2) if (!(i & d)) edges.push([i, i | d]);
  return {
    kick(p) {
      aim += PI * (p.x < s.w * 0.5 ? -1 : 1) * (0.33 + 0.3 * p.y);
    },
    advance() {
      turn = mix(turn, aim, 1 - exp(-s.dt * 2.7));
      yaw = mix(yaw, s.hover * (s.mx / s.w - 0.5) * 2.5, 1 - exp(-s.dt * 4));
      roll = mix(roll, s.hover * (s.my - 0.5) * 2.8, 1 - exp(-s.dt * 4));
    },
    paint() {
      for (const [x, y, q] of stars)
        s.dot(x!, mod(y! + s.t * q! * 0.009), 0.004, 0.16 + 0.15 * sin(s.t + q! * 15));
      // Each keystroke releases a small spinning projection beside the caret.
      for (const p of s.pulses) {
        if (p.amp > 0.5 || p.age > 1.3) continue;
        const size = 0.034 + 0.035 * p.age;
        for (let j = 0; j < 4; j++) {
          const a = p.age * 2 + PI * 0.5 * j,
            x = p.x + cos(a) * size,
            y = p.y - 0.13 * p.age + sin(a) * size;
          const u = p.x - sin(a) * size,
            v = p.y - 0.13 * p.age + cos(a) * size;
          if (s.visible(p.x, p.y, x, y) && s.visible(x, y, u, v))
            s.line(x, y, u, v, p.amp * 5 * (1 - p.age / 1.3));
        }
      }
      const scale = min(0.204, s.w * 0.191);
      for (let pass = 4; pass >= 0; pass--) {
        const t = s.t - pass * 0.16;
        const p = Array.from({ length: 16 }, (_, i) => {
          const v = [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1, i & 8 ? 1 : -1];
          function rotate(a: number, b: number, q: number) {
            const x = v[a]!,
              y = v[b]!;
            v[a] = x * cos(q) - y * sin(q);
            v[b] = x * sin(q) + y * cos(q);
          }
          rotate(0, 3, t * 0.47 + turn);
          rotate(1, 3, t * 0.28 - 0.68 + 2 * s.travel);
          rotate(0, 2, t * 0.29 + yaw);
          rotate(1, 2, -0.44 * t + roll);
          rotate(0, 1, -0.28);
          const depth = 1 / (1 - 0.18 * v[3]! - 0.128 * v[2]!);
          return {
            x: s.w * 0.5 + scale * depth * v[0]!,
            y: 0.5 + scale * depth * v[1]!,
            z: depth,
          };
        });
        for (const [i, j] of edges) {
          const a = p[i]!,
            b = p[j]!,
            k = pass === 0 ? 0.37 * (a.z + b.z) : 0.115 * (1 - pass / 5);
          beam(a.x, a.y, b.x, b.y, k);
          if (s.event > 0 && pass === 0)
            for (const d of [-1, 1]) {
              const project = (x: number) =>
                s.w * 0.5 + d * s.w * 0.319 * s.event + (s.w * 0.5 - x) * 0.67;
              beam(project(a.x), 0.17 + a.y * 0.67, project(b.x), 0.17 + b.y * 0.67, k * s.event);
            }
          if (!pass) {
            const q = mod(t * 0.46 + 0.218 * j + 0.42 * i);
            s.dot(mix(a.x, b.x, q), mix(a.y, b.y, q), 0.018, 0.66);
          }
        }
        if (!pass)
          for (const { x, y, z } of p) {
            s.dot(x, y, 0.068, 0.23 * z);
            s.dot(x, y, 0.022, 1.12 * z);
          }
      }
    },
  };
});

export const city = simulation(153, (s) => {
  const w = s.w;
  const size = clamp(w / 10, 0.108, 0.208),
    rise = size * 0.48;
  const buildings = Array.from({ length: Math.ceil(w / size) + 3 }, (_, col) =>
    Array.from({ length: Math.ceil(1.7 / rise) + 2 }, (_, row) => ({
      x: (col - 1) * size,
      y: row * rise + 0.34,
      empty: s.random() < 0.17,
      seed: s.random(),
      phase: s.random() * tau,
      lift: 0,
    })),
  )
    .flat()
    .filter((b) => (Math.round(b.x / size) + Math.round((b.y - 0.34) / rise)) % 2 === 0)
    .sort((a, b) => a.y - b.y);
  const height = (q: number, a: number) =>
    0.038 + q * q * (0.345 + 0.119 * cos(a * 0.41 + s.t * 0.6));
  return {
    kick(p) {
      let nearest = Infinity,
        chosen: (typeof buildings)[number] | undefined;
      for (const b of buildings) {
        const gap = hypot(b.x - p.x, b.y - 0.07 - p.y);
        if (gap < nearest && s.visible(p.x, p.y, b.x, b.y - 0.07)) {
          nearest = gap;
          chosen = b;
        }
      }
      if (!chosen) return;
      chosen.empty = false;
      chosen.lift = 1;
    },
    advance() {
      for (const b of buildings) b.lift *= exp(-s.dt * 0.48);
    },
    paint() {
      const { columns: n, rows: m } = s.g;
      s.wash(
        (x, y) =>
          0.036 +
          0.13 * bell((y - 0.31) / 0.13) +
          smooth(0.31, 0.44, y) *
            (0.039 * noise(x * 12, y * 12) +
              0.48 *
                powPulse((x - y / 0.48) * 2.4 + s.t * 0.77 + s.travel * 3) *
                powPulse((x + y / 0.48) / (2 * size) + 0.4)),
      );
      function powPulse(a: number) {
        return bell(sin(PI * a) / 0.33);
      }
      for (const b of buildings) {
        if (b.empty) continue;
        const light = s.near(b.x, b.y - 0.11, 0.19) + s.press(b.x, b.y - 0.11, 0.095) * 1.9;
        const desiredHeight =
          height(b.seed, b.phase) * smooth(0.21, 0.6, b.y) +
          b.lift * 0.38 +
          light * 0.075 +
          0.048 * s.scroll * cos(b.phase + 8 * b.y) +
          0.019 * sin(1.1 * s.t + b.phase);
        let h = desiredHeight;
        if (s.frame.surfaces.any) {
          if (s.blocked(b.x, b.y)) continue;
          for (let q = 0; q < desiredHeight; q += s.cell * 0.72) {
            if (s.blocked(b.x, b.y - q)) {
              h = q;
              break;
            }
          }
        }
        const r = size * 0.758,
          roof = b.y - h;
        if (roof > 1.1) continue;
        const boost = 0.27 * light + 0.19 * b.lift;
        for (
          let i = max(0, floor(((b.x - r) * n) / w));
          i < min(n, Math.ceil(((b.x + r) * n) / w));
          i++
        ) {
          const dx = (((i + 0.5) * w) / n - b.x) / r;
          if (abs(dx) > 1) continue;
          const a = 0.48 * r * (1 - abs(dx)),
            key = floor(abs(dx) * 6);
          for (let j = max(0, floor((roof - a) * m)); j < min(m, Math.ceil((b.y + a) * m)); j++) {
            const dy = (j + 0.5) / m - roof;
            if (dy < -a || dy > h + a) continue;
            const floorNo = floor((dy - a) * m);
            const lit = sin(
              floorNo * 34.7 + b.phase + key * 11.11 + sin(b.phase + floorNo + s.t * 0.85),
            );
            s.pixels[j * n + i] =
              (dy < a
                ? 0.34 + 0.21 * b.seed + boost
                : (dx > 0 ? 0.24 : 0.067) + boost + (floorNo & 1 && lit > 0.5 ? 0.59 : 0)) *
              smooth(0.24, 0.57, b.y);
          }
        }
        s.line(b.x - r, roof, b.x, roof + rise * 0.758, 0.43);
        s.line(b.x, roof + rise * 0.758, b.x + r, roof, 0.38);
        if ((b.seed > 0.89 && b.y > 0.5) || b.lift > 0.12) {
          s.line(b.x, roof, b.x, roof - 0.066, 0.35);
          s.dot(b.x, roof - 0.064, 0.016, 0.86 + 0.48 * sin(3 * s.t + b.phase));
        }
      }
      if (s.event > 0) {
        const gate = mod(s.eventAge * 0.3, 1.5) - 0.25;
        for (let i = 0; i < s.pixels.length; i++) {
          const u = (i % n) / n;
          s.pixels[i] = s.pixels[i]! * (1 - 0.87 * s.event * bell((u - gate) / 0.19));
          if (s.pixels[i]! > 0.14)
            s.pixels[i] = s.pixels[i]! + 0.45 * s.event * bell((u - gate + 0.218) / 0.036);
        }
      }
    },
  };
});

export const fabric = simulation(960, (s) => ({
  paint() {
    const { w, t } = s;
    const a = w * (0.5 + 0.31 * sin(0.6 * t)),
      b = 0.49 + 0.18 * sin(0.72 * t);
    const c = w * (0.5 + 0.35 * cos(0.42 * t + 0.43)),
      d = 0.5 + 0.24 * cos(0.59 * t);
    const N = clamp(floor(s.g.columns / 4.5), 12, 33),
      M = clamp(floor(s.g.rows / 3.5), 8, 16);
    const prev = new Float32Array((N + 1) * 2);
    for (let j = 0; j <= M; j++) {
      const v = j / M;
      let lastX = 0,
        lastY = 0;
      for (let i = 0; i <= N; i++) {
        const u = i / N;
        const x = w * (0.5 + (u - 0.5) * (1.02 + 0.53 * v)),
          y = 0.12 + 0.71 * v;
        const da = hypot(x - a, y - b),
          db = hypot(x - c, y - d);
        const mouse = s.near(x, y, 0.235);
        const z =
          0.164 * s.event * sin(hypot(x - w * 0.5, y - 0.5) * 18 - 3 * t) +
          0.31 * bell(da / 0.26) -
          0.275 * bell(db / 0.22) +
          0.04 * sin(8 * x - 4 * v + t) +
          0.021 * cos(5 * v + 7 * x - 2 * t) +
          mouse * (s.down ? -0.34 : 0.255) +
          -0.32 * s.press(x, y, 0.19) +
          0.092 * s.scroll * sin(x * 11 + y * 4 - s.t * 6);
        const X = x - 0.16 * (x - a) * bell(da / 0.28) + mouse * (s.mx - x) * 0.26,
          Y = y + z;
        const lum = 0.29 + 0.26 * v + 0.31 * abs(z) + 0.19 * mouse;
        if (i) s.line(lastX, lastY, X, Y, lum);
        if (j) s.line(prev[2 * i]!, prev[2 * i + 1]!, X, Y, lum * 0.91);
        if ((i + j) % 3 === 0) s.dot(X, Y, 0.005, 0.26);
        prev[2 * i] = X;
        prev[2 * i + 1] = Y;
        lastX = X;
        lastY = Y;
      }
    }
  },
}));
