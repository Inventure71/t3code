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
  sqrt,
  abs,
  max,
  min,
  bell,
  floor,
  PI,
} from "./field";
import scream from "./art/munch.txt?raw";
import composition from "./art/kandinsky.txt?raw";

// Six-bit fields from public-domain paintings. Interpolate the ink before
// projecting it onto the glyph lattice, just as in the other Art scenes.
function ink(source: string) {
  const values = Float32Array.from(
    [...source.replace(/\s/g, "")],
    (x) => "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_".indexOf(x) / 63,
  );
  return (u: number, v: number) => {
    const x = clamp(256 * u, 1, 253.99),
      y = clamp(224 * v, 1, 221.99);
    const i = floor(y) * 256 + floor(x),
      a = x - floor(x),
      b = y - floor(y);
    return mix(mix(values[i]!, values[i + 1]!, a), mix(values[i + 256]!, values[i + 257]!, a), b);
  };
}
const munchInk = ink(scream),
  kInk = ink(composition);

export const fjord = simulation(187, (s) => ({
  paint() {
    const t = s.t,
      w = s.w;
    s.wash((x, y) => {
      // Compress the outer landscape on wide screens without stretching the face.
      const q = (x / w - 0.5) * 2;
      const u = 0.525 + 0.463 * (q + 0.31 * q * (1 - q * q));
      const face = bell((u - 0.52) / 0.13) * bell((y - 0.64) / 0.196);
      const wave =
        s.press(x, y, 0.32) * 1.85 * sin(y * 16 - x * 6 + t * 3) +
        s.scroll * 1.52 * cos(u * 18 + y * 4);
      const d = hypot(x - 0.499 * w, y - 0.653);
      const rings = sin(d * 31 - t * 2.7) * bell((d - mod(t * 0.23, 2.4)) / 0.155);
      const dy =
        0.048 * s.event * sin(24 * d - t * 3) +
        0.018 * sin(12 * u - t * 0.6) +
        0.012 * sin(6 * u + 2 * t) +
        0.014 * rings +
        0.035 * wave +
        0.038 * s.near(x, y, 0.21) * sin(32 * d + t);
      const sky = 1 - smooth(0.22, 0.39, y);
      const f = 1 - 0.9 * face;
      const v = 0.014 + 0.958 * y + dy * f * (0.32 + 0.68 * sky);
      const vx = u + 0.019 * f * (sin(19 * y + t * 0.65) + wave + sin(t * 0.72 + 11 * u) * 0.4);
      const light = munchInk(vx, v);
      const edge =
        light -
        (munchInk(vx + 0.014, v) +
          munchInk(vx - 0.014, v) +
          munchInk(vx, v - 0.016) +
          munchInk(vx, v + 0.016)) *
          0.25;
      const stripe = y + 0.053 * sin(5 * u + 0.61 * t) + 0.026 * sin(9 * u - t * 0.44) + dy;
      const fx = (vx - 0.521) / 0.077,
        fy = (v - 0.625) / 0.121;
      const skull = hypot(fx * (1 + 0.19 * fy), fy);
      const cheeks = 0.42 * bell((skull - 0.92) / 0.17);
      const eyes = 0.75 * bell((abs(fx) - 0.33) / 0.22) * bell((fy + 0.15) / 0.17);
      const mouth = hypot(fx / 0.27, (fy - 0.36) / 0.33);
      const mask = cheeks + 0.36 * bell((mouth - 1) / 0.34) - eyes - 0.91 * bell(mouth);
      return max(
        0.026,
        mask +
          (light - 0.2) * (1.04 + face * 1.24) +
          edge * 1.5 +
          0.09 +
          sky * (0.124 * sin(72 * stripe + 0.9 * t) + 0.063 * sin(127 * stripe - t)) +
          0.16 * rings +
          0.37 * wave +
          0.19 * s.event * sin(37 * d - 4 * t),
      );
    });
  },
}));

export const compositionVIII = simulation(888, (s) => {
  const parts = [
    [0.123, 0.202, 0.128],
    [0.199, 0.339, 0.041],
    [0.293, 0.33, 0.06],
    [0.093, 0.716, 0.058],
    [0.379, 0.875, 0.044],
    [0.806, 0.448, 0.056],
    [0.721, 0.795, 0.041],
    [0.841, 0.792, 0.063],
  ];
  return {
    paint() {
      const { t, w } = s;
      const ratio = clamp(w, 1.22, 1.82);
      const scale = min(w / ratio, 1);
      const cx = w / 2,
        cy = 0.5;
      const pt = (u: number, v: number) =>
        [cx + (u - 0.5) * scale * ratio, cy + (v - 0.5) * scale] as const;
      const pieces = parts.map(([u = 0, v = 0, r = 0], i) => {
        const [x, y] = pt(u, v);
        const pulse = 1.8 * s.press(x, y, 0.36) + s.scroll * cos(i * 2.7);
        const pull = s.near(x, y, 0.29) * 0.23;
        return {
          u,
          v,
          r,
          dx: (s.mx - x) * pull + 0.016 * sin(t * 0.71 + i) * scale + pulse * 0.062 * cos(i),
          dy: (s.my - y) * pull + 0.022 * cos(t * 0.62 + i) * scale + pulse * 0.1 * sin(i),
        };
      });
      s.wash((x, y) => {
        let u = 0.5 + (x - cx) / (scale * ratio),
          v = 0.5 + (y - cy) / scale;
        const wave = s.press(x, y, 0.25) * sin(t * 4);
        for (const p of pieces) {
          const dx = u - p.u,
            dy = (v - p.v) / 1.43;
          const d2 = dx * dx + dy * dy;
          if (d2 > p.r * p.r * 3.4) continue;
          const k = 1 - smooth(p.r * 0.57, p.r * 1.83, sqrt(d2));
          u -= (p.dx * k) / (ratio * scale);
          v -= (p.dy * k) / scale;
        }
        const rot = 0.042 * sin(t * 0.58) + 0.03 * wave + 0.028 * s.scroll;
        const du = u + rot * (v - 0.5),
          dv = v - rot * (u - 0.5) + 0.011 * sin(t + 8 * u);
        if (du < 0 || du > 1 || dv < 0 || dv > 1) return 0.041 + 0.16 * abs(wave);
        const ink = kInk(du, dv);
        const edge =
          abs(kInk(du + 0.008, dv) - kInk(du - 0.008, dv)) +
          abs(kInk(du, dv + 0.01) - kInk(du, dv - 0.01));
        return 0.055 + 0.74 * ink + 0.23 * edge + 0.23 * wave;
      });
      pieces.forEach(({ u, v, r, dx, dy }, i) => {
        const [x, y] = pt(u, v),
          radius = r * scale * 1.41;
        const p = t * (i % 2 ? 0.46 : -0.55) + i * 4.49;
        dx += 0.19 * s.event * sin(2 * t + i * 3);
        dy += 0.21 * s.event * cos(1.6 * t + i);
        s.circle(x + dx, y + dy, radius, 0.39);
        s.circle(x + dx, y + dy, radius * 1.21, 0.56, 1, p, p + 1.66);
        s.dot(x + dx + radius * 1.21 * cos(p), y + dy + radius * 1.21 * sin(p), 0.014, 0.96);
      });
      for (let i = 0; i < 5; i++) {
        const [x, y] = pt(0.36 + i * 0.1, 0.59 - 0.07 * i);
        const a = t * 0.66 + i * 2.52,
          phi = 0.56 * sin(a) + i - 0.11;
        s.line(
          x - cos(phi) * 0.08 * scale,
          y - sin(phi) * 0.08 * scale,
          x + cos(phi) * 0.32 * scale,
          y + sin(phi) * 0.32 * scale,
          0.51,
        );
      }
    },
  };
});

export const express = simulation(163, (s) => {
  const w = s.w;
  const stars = Array.from({ length: Math.round(w * 72) }, () => [
    s.random() * w,
    s.random() * 0.46,
    s.random(),
  ]);
  const trees = Array.from({ length: 75 }, () => [s.random() * w, s.random() * 0.23 + 0.042]);
  const track = (x: number, lane: number) =>
    0.655 + 0.046 * sin((5 * x) / w + lane * 0.8) + lane * 0.06 - (0.051 * x) / w;
  return {
    paint() {
      const t = s.t;
      const moonX = w * 0.716,
        moonY = 0.218,
        moonR = min(0.135, 0.142 * w);
      const lap = floor((t + 10) / 22),
        lane = lap % 3,
        dir = lap % 2 ? -1 : 1;
      const head = mod((t + 10) / 22) * (w + 1.24) - 0.5;
      const X = dir === 1 ? head : w - head;
      const fogOffset = s.hover * (s.mx - w / 2) * 0.34 + s.travel * 0.89;
      s.wash((x, y) => {
        const v = x / w + 0.025 * s.scroll;
        const d = hypot(x - moonX, y - moonY);
        const moon =
          0.66 * smooth(moonR + 0.012, moonR - 0.008, d) + 0.255 * bell(d / (moonR * 1.57));
        const range1 =
          0.443 +
          0.084 * cos(v * 14) +
          0.058 * sin(24 * v) +
          0.089 * (noise(16 * v, 9) - 0.5) +
          0.113 * bell((v - 0.716) / 0.14);
        const range2 =
          0.62 + 0.078 * sin(14 * v) + 0.158 * (noise(12 * v + s.scroll * 0.69, 22) - 0.5);
        const rail = track(x, lane);
        let a = 0.071 + 0.157 * y + moon * (0.88 + 0.12 * noise(33 * x, y * 32));
        if (y > range1)
          a = 0.205 + 0.1 * noise(v * 31 + y * 5, y * 4) + 0.19 * bell((y - range1) / 0.022);
        if (y > range2) a = 0.077 + 0.12 * noise(x * 28, 12 * y);
        if (y > 0.739)
          a =
            0.122 +
            0.19 * noise(17 * x + 1.3 * t + s.travel * 2.7, 157 * y) +
            0.35 * bell((x - moonX + 0.031 * sin(y * 134 + t)) / 0.17) * noise(6 * x + t, y * 133);
        const mist =
          0.42 *
          bell((y - 0.535 + 0.026 * sin(8 * x + t * 0.37)) / 0.054) *
          noise(4 * x + t * 0.133 + fogOffset, 29 * y);
        a += mist * (1 - s.near(x, y, 0.24));
        if (y > rail && y < 0.894) {
          const span = 0.202,
            xx = (mod(x, span) - span / 2) / span;
          const arch = rail + 0.151 - 0.098 * sqrt(max(0, 1 - (xx / 0.416) ** 2));
          if (abs(xx) > 0.416 || y < arch) a = 0.045 + 0.044 * noise(x * 70, 50 * y);
          else if (y - arch < 0.018) a += 0.36;
          if (y < rail + 0.014) a = 0.48;
        }
        if (y > rail - 0.06 && y < rail + 0.02) a += s.press(x, y, 0.26) * 0.32;
        if (y > 0.85 + 0.058 * cos(v * 12) - 0.069 * noise(17 * v, 2) && (v < 0.17 || v > 0.9))
          a = 0.016;
        return a;
      });
      for (const [x, y, z] of stars)
        if (y! < 0.31) s.dot(x!, y!, 0, 0.21 + 0.51 * z! * (0.76 + 0.24 * cos(x! * 121 + t)));
      if (s.event > 0)
        for (let i = 0; i < 19; i++) {
          const q = mod(i * 0.618 + s.eventAge * (0.43 + 0.03 * (i % 4))),
            x = mod(i * 0.235) * w + 0.37 - 0.65 * q,
            y = q * 0.49 - 0.07;
          const a = sin(PI * q) * s.event;
          s.line(x, y, x + 0.21, y - 0.161, a * 0.66);
          s.dot(x, y, 0.016, a * 1.15);
        }
      for (let i = 0; i < 55; i++) {
        const v = mod(i * 2.35) * 0.81 + 0.1,
          x = v * w,
          y = 0.546 + 0.066 * sin(v * 14) + 0.087 * mod(i * 0.274);
        const glow = 2.3 * s.press(x, y, 0.33);
        if (i % 4 === 0 || glow > 0.17) s.dot(x, y, 0.006, 0.42 + 0.26 * cos(i + t) + glow * 0.52);
      }
      const car = min(0.154, w * 0.118);
      for (let j = 0; j < 7; j++) {
        const x = X - dir * j * car,
          y = track(x, lane);
        const inTunnel = abs(x / w - 0.235) < 0.066 || abs(x / w - 0.913) < 0.047;
        if (inTunnel) continue;
        const end = x - dir * car * 0.91,
          v = track(end, lane);
        s.line(x, y - 0.067, end, v - 0.067, 0.62);
        s.line(x, y - 0.014, end, v - 0.014, 0.48);
        for (let l = 0; l < 4; l++) {
          const u = mix(x, end, (l + 0.53) / 4);
          s.dot(u, track(u, lane) - 0.04, 0.008, 1.39 + 0.3 * sin(9 * j + l));
        }
        if (!j) {
          s.dot(x, y - 0.032, 0.058, 0.54);
          s.dot(x, y - 0.032, 0.023, 1.3);
          s.line(x, y - 0.045, x, y - 0.083, 0.46);
          for (let i = 0; i < 45; i++) {
            const q = mod(i / 45 + t * 0.28),
              u = x - dir * q * 0.52 + fogOffset * q;
            const v =
              track(u, lane) -
              0.082 -
              0.173 * sqrt(q) +
              0.028 * sin(14 * q + t * 2) +
              s.near(u, y - 0.212, 0.19) * 0.1;
            s.dot(u, v, 0.028 + 0.047 * q, 0.19 * (1 - q));
          }
        }
      }
      for (const [x = 0, h = 0] of trees) {
        if (x / w > 0.28 && x / w < 0.86) continue;
        const height = h * (1.39 - 0.89 * sin((x / w) * PI)),
          y = 1.016;
        for (let k = 0; k < 8; k++) {
          const v = y - height * (0.85 - k * 0.107),
            r = (0.048 + 0.025 * k) * height;
          s.line(x - r, v, x, v - 0.13 * height, -0.96);
          s.line(x + r, v, x, v - 0.13 * height, -0.96);
        }
      }
    },
  };
});
