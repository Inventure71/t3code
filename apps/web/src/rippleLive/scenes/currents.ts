import {
  simulation,
  createRandom,
  noise,
  smooth,
  mod,
  mix,
  bell,
  sin,
  cos,
  hypot,
  exp,
  abs,
  max,
  min,
  sqrt,
  pow,
  floor,
  tau,
} from "./field";

// Light accumulates along the moving creases between wavelets.
export const caustics = simulation(220, (s) => ({
  sonar: true,
  kick(p) {
    s.ping(p.x, p.y, 2.9);
  },
  paint() {
    const t = s.t;
    s.wash((x, y, i) => {
      if (s.event > 0) {
        const dx = x - s.w / 2,
          dy = y - 0.49;
        const a = s.event * 6 * exp(-4 * (dx * dx + dy * dy)) * (0.88 + 0.12 * sin(t));
        x = s.w / 2 + dx * cos(a) - dy * sin(a);
        y = 0.49 + dy * cos(a) + dx * sin(a);
      }
      const r = hypot(x - s.mx, y - s.my),
        q = s.near(x, y, 0.23) * (s.down ? 1.9 : 1);
      const crest = s.wave(i);
      const bend = q * 0.75 + (0.026 * crest) / (r + 0.04);
      const u =
        x +
        (x - s.mx) * bend +
        0.045 * sin(10 * y + 1.1 * t) +
        0.019 * sin(21 * x - 7 * y - t * 0.5) +
        0.018 * crest +
        (y - 0.5) * 0.24 * s.scroll +
        0.11 * s.travel;
      const v =
        y +
        (y - s.my) * bend +
        0.049 * cos(9 * x - 0.87 * t) +
        0.026 * sin(14 * y + 9 * x + 0.5 * t) -
        0.013 * crest;
      const a = 3.7 * u + 0.28 * sin(0.5 * t),
        b = 4 * v + 0.26 * cos(0.44 * t);
      let best = 10,
        next = 11;
      for (let j = floor(b) - 1; j <= floor(b) + 1; j++)
        for (let i = floor(a) - 1; i <= floor(a) + 1; i++) {
          const phase = 3.7 * i + 11.8 * j;
          const dx = a - i - 0.5 - 0.37 * cos(phase + 0.44 * t + sin(i * 4.4 - j));
          const dy = b - j - 0.5 - 0.38 * sin(phase * 3.67 + t * 0.38);
          const d = dx * dx + dy * dy;
          if (d < best) {
            next = best;
            best = d;
          } else if (d < next) next = d;
        }
      const z = sqrt(next) - sqrt(best);
      const caustic = 0.63 * bell(z / 0.095) + 0.24 * bell(z / 0.27);
      return (
        0.06 +
        0.12 * noise(u * 7, v * 7 + t * 0.2) +
        caustic * (0.57 + 0.51 * noise(4 * u - 0.5 * t, 5 * v)) +
        0.11 * best +
        0.074 * crest +
        0.1 * q * sin(82 * r - t * 7)
      );
    });
  },
}));

export const leviathan = simulation(41, (s) => {
  const fish = Array.from({ length: 138 }, (_, i) => ({
    k: i % 4,
    seed: s.random() * tau,
    x: s.random() * s.w,
    y: s.random(),
    vx: 0,
    vy: 0,
  }));

  const size = min(1.04, s.w * 0.53);
  return {
    sonar: true,
    kick(p) {
      s.ping(p.x, p.y, 3.8);
    },
    advance() {
      const { dt, t, w } = s;

      for (const f of fish) {
        const a = t * 0.3 + f.k * 1.9;
        const ax =
          w * (0.5 + 0.43 * sin(a * 0.6)) + 0.14 * cos(f.seed * 33 + a) + 0.09 * sin(f.seed * 22);
        const ay = 0.5 + 0.36 * cos(a) + 0.045 * sin(f.seed * 8 + 2 * a) + 0.08 * cos(f.seed * 3);
        const dx = f.x - s.mx,
          dy = f.y - s.my;
        let vx = s.scroll * 0.65 + (ax - f.x) * 1.8 + dx * s.near(f.x, f.y, 0.17) * 11;
        let vy = (ay - f.y) * 1.8 + dy * s.near(f.x, f.y, 0.17) * 11;
        for (const e of s.pulses) {
          if (!s.visible(e.x, e.y, f.x, f.y)) continue;
          const ex = f.x - e.x,
            ey = f.y - e.y,
            k = e.amp * max(0, 1 - e.age * 1.8) * 32 * bell(hypot(ex, ey) / 0.32);
          vx += ex * k;
          vy += ey * k;
        }
        f.vx = mix(f.vx, vx, dt * 3);
        f.vy = mix(f.vy, vy, dt * 3);
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        if (!s.visible(f.x - f.vx * dt, f.y - f.vy * dt, f.x, f.y)) {
          f.x -= f.vx * dt;
          f.y -= f.vy * dt;
          f.vx *= -0.42;
          f.vy *= -0.42;
        }
        if (s.blocked(f.x, f.y)) {
          const p = s.frame.surfaces.nearestOpen(f.x * s.h, f.y * s.h);
          if (p) {
            f.x = p.x / s.h;
            f.y = p.y / s.h;
          }
        }
      }
    },
    paint() {
      const { w, t } = s;
      const pass = mod(t - 1.6 + 14, 28) - 14;
      const cx = w * 0.5 + (pass * (w + 1.85 * size)) / 26;
      const cy = 0.47 + 0.12 * sin(pass * 0.41);
      const angle = -0.14 + 0.15 * sin(pass * 0.47),
        ca = cos(angle),
        sa = sin(angle);
      const dive = 0.65 + 0.35 * cos(0.53 * pass);
      s.wash((x, y, i) => {
        const scan = s.wave(i);
        const beams = pow(
          max(
            0,
            0.5 + 0.28 * sin(10 * x + 2 * y + t * 0.6) + 0.22 * cos(14 * x + 4 * y - t * 0.42),
          ),
          3,
        );
        const haze =
          0.037 +
          0.26 * (1 - y * 0.81) * beams +
          0.1 * noise(x * 5 + 0.05 * t, y * 3) +
          0.035 * sin(40 * x + 6 * y + t) * (1 - y);
        function whaleAt(cx: number, cy: number, size: number, visibility = dive) {
          const u = ((x - cx) * ca + (y - cy) * sa) / size;
          const v = abs(
            (-(x - cx) * sa + (y - cy) * ca) / size +
              0.062 * sin(t * 1.72 + u * 5) * smooth(0.1, -0.77, u),
          );
          let whale = 0;
          if (u > -0.9 && u < 0.74 && v < 0.4) {
            const b =
              u < 0.25
                ? 0.035 + 0.129 * smooth(-0.69, 0.18, u)
                : 0.164 * sqrt(max(0, 1 - ((u - 0.25) / 0.49) ** 2));
            const body = min(b - v, u + 0.72, 0.73 - u);
            const fin =
              0.06 * sqrt(max(0, 1 - ((v - 0.208) / 0.17) ** 2)) - abs(u - (0.34 - 1.15 * v));
            const tail =
              0.062 * sqrt(max(0, 1 - ((v - 0.123) / 0.139) ** 2)) -
              abs(u + 0.67 + 0.14 * v + 0.109 * (v / 0.259) ** 3);
            const d = max(body, fin, tail);
            const stripe = pow(0.5 + 0.5 * cos(171 * v + 8 * u), 3) * smooth(0.26, 0.64, u);
            const light =
              0.25 + noise(x * 9 + t * 0.12, 5 * y) * 0.24 + 0.25 * stripe + 0.12 * bell(v / 0.04);
            const skin =
              light +
              0.37 * bell((d - 0.014) / 0.016) -
              0.26 * bell(v / 0.016) * bell((u - 0.37) / 0.025);
            whale =
              smooth(-0.012, 0.013, d) * (skin * (visibility + 1.8 * abs(scan)) - haze * 0.68) +
              0.12 * bell((d + 0.023) / 0.034) * visibility;
          }
          return whale;
        }
        let whale = whaleAt(cx, cy, size);
        if (s.event > 0)
          whale +=
            s.event *
            whaleAt(
              ((w + 0.93) * s.eventAge) / 8 - 0.46,
              0.265 + 0.095 * cos(t * 0.76),
              0.535 * size,
              1.22,
            );
        return max(
          0.02,
          haze +
            whale +
            scan * (0.5 + whale) +
            0.14 * s.near(x, y, 0.21) * noise(x * 21, y * 16 + t * 0.31),
        );
      });
      for (const f of fish) {
        const k = 0.48 + 0.33 * sin(f.seed + 2.2 * t);
        s.dot(f.x, f.y, 0.005, k + 0.16);
        s.line(f.x, f.y, f.x - 0.044 * f.vx, f.y - 0.044 * f.vy, k * 0.4);
      }
      for (let i = 0; i < 118; i++)
        s.dot(
          mod(0.277 * i + sin(i) * 0.08 + 0.012 * t) * w,
          mod(i * 0.618 - t * (0.012 + 0.006 * cos(i))),
          0.004,
          0.14 + 0.21 * noise(i, 0.43 * t),
        );
    },
  };
});

export const falls = simulation(54, (s) => {
  const drops = 2600,
    spray = 420;
  const water = Array.from({ length: drops + spray }, (_, i) => ({
    x: 0,
    y: -4,
    vx: 0,
    vy: 0,
    b: 0,
    k: i % 7,
    mist: false,
    slide: 0,
  }));
  let cursor = 0,
    sprayIndex = 0,
    carry = 0;
  const emit = (x: number, y: number, vx: number, vy: number, b: number, mist: boolean) => {
    const d = water[mist ? drops + (sprayIndex++ % spray) : cursor++ % drops]!;
    d.x = x;
    d.y = y;
    d.vx = vx;
    d.vy = vy;
    d.b = b;
    if (mist) d.k = floor((x + y) * 351) % 7;
    d.mist = mist;
    d.slide = 0;
  };
  const sources = [0.075, 0.23, 0.37, 0.605, 0.83, 0.92];

  function splash(x: number, y: number, n: number) {
    // Impacts are independent, so adding a drop does not re-roll the waterfall.
    const impact = createRandom(42 + floor(x * 3517 + y * 217 + s.t * 37));
    for (let i = 0; i < n; i++)
      emit(x, y, (impact() - 0.5) * 0.49, -0.08 - 0.32 * impact(), 0.32 + impact() * 0.52, true);
  }
  return {
    write(x, y, strength) {
      splash(x, y, Math.ceil(13 * strength));
    },
    kick(p) {
      splash(p.x, p.y, Math.ceil(82 * p.amp));
    },
    advance() {
      const { w, t, dt } = s;
      carry += dt * min(1040, w * (360 + s.event * 245));
      while (carry >= 1) {
        carry--;
        const k = floor(s.random() * 6),
          f = sources[k]!;
        const x =
          (f +
            0.014 * cos(1.5 * t + k * 5) +
            (0.055 + s.event * 0.22) * (s.random() - 0.5) * (1 + 0.59 * sin(k + t * 0.4))) *
          w;
        emit(
          x,
          0,
          0.092 * sin(t * 1.33 + k * 4) + 0.04 * (s.random() - 0.5),
          0.17 + 0.24 * s.random(),
          0.27 + 0.55 * s.random(),
          false,
        );
      }
      for (const d of water) {
        if (!d.b) continue;
        const side = d.x - s.mx,
          force = s.near(d.x, d.y, 0.128);
        d.vx +=
          dt *
          (s.event * 0.74 * sin(t * 2.7 + 6 * d.y) +
            force * (side < 0 ? -1 : 1) * 4.7 -
            d.vx * 1.3 +
            0.045 * sin(t * 4 + d.y * 6 + d.k * 0.11));
        d.vy += dt * (1.28 - 2.1 * force + s.scroll * (d.mist ? 3.5 : 1.42));
        if (!d.mist)
          for (const rock of s.pulses) {
            if (rock.amp < 0.5) continue;
            const dx = d.x - rock.x,
              dy = d.y - rock.y;
            const radius = 0.106 * (1 - smooth(1.4, 2.5, rock.age));
            if (
              dy < 0 &&
              dx * dx + dy * dy < radius * radius &&
              s.visible(rock.x, rock.y, d.x, d.y)
            ) {
              d.vx += dt * (dx < 0 ? -6 : 6);
              d.vy = min(d.vy, 0.045);
            }
          }
        const xx = d.x + d.vx * dt,
          yy = d.y + d.vy * dt;
        if (!s.visible(d.x, d.y, xx, yy)) {
          if (d.mist) {
            d.b = 0;
            continue;
          }
          if (!d.slide) {
            let j = 0;
            while (j < 0.51 && s.blocked(xx - j, yy) && s.blocked(xx + j, yy)) j += 0.017;
            d.slide = s.blocked(xx - j, yy) ? 1 : s.blocked(xx + j, yy) ? -1 : d.k % 2 ? 1 : -1;
            if (d.k === 2) splash(xx, d.y, 2);
          }
          d.vx = d.slide * 0.62;
          d.vy = 0;
          if (s.blocked(d.x, d.y)) {
            const free = s.frame.surfaces.nearestOpen(d.x * s.h, d.y * s.h);
            if (free) {
              d.x = free.x / s.h;
              d.y = free.y / s.h;
            } else d.b = 0;
          } else if (s.visible(d.x, d.y, xx, d.y)) d.x = xx;
          else {
            d.slide *= -1;
            d.vx *= -1;
          }
        } else {
          d.x = xx;
          d.y = yy;
          if (d.slide) {
            d.vx *= 0.76;
            if (d.vy > 0.16) d.slide = 0;
          }
        }
        if (d.mist) d.b *= exp(-2.2 * dt);
        if (
          (d.y > 0.912 + 0.009 * sin(18 * d.x + t) && d.vy > 0) ||
          d.x < 0 ||
          d.x > w ||
          d.b < 0.044
        ) {
          if (!d.mist && d.y > 0.8 && d.k === 3) splash(d.x, d.y, 2);
          d.b = 0;
        }
      }
    },
    paint() {
      s.wash((x, y) => {
        const pedestal = bell((y - 0.916 - 0.009 * sin(18 * x + s.t)) / 0.014);
        const pool = 0.35 * noise(x * 9 + s.t, y * 112) * smooth(0.885, 0.933, y);
        return (
          0.02 +
          0.09 * noise(x * 4, y * 2 - s.t * 0.45) +
          pool +
          pedestal * 0.27 +
          0.15 * bell((y - 0.89) / 0.07) * noise(14 * x, y * 32 - s.t)
        );
      });
      for (const d of water)
        if (d.b) {
          if (d.mist || d.vy < 0.08) s.dot(d.x, d.y, 0.006, d.b);
          else s.line(d.x, d.y, d.x - 0.051 * d.vx, d.y - 0.051 * d.vy, d.b * 0.62);
        }
      for (let i = 0; i < s.g.rows * s.g.columns; i++) s.pixels[i] = 1 - exp(-1.3 * s.pixels[i]!);
      for (const rock of s.pulses) {
        if (rock.amp < 0.5) continue;
        const q = 1 - smooth(1.4, 2.5, rock.age);
        for (let i = -6; i <= 6; i++) {
          const x = rock.x + i * 0.016 * q,
            y = rock.y - 0.081 * q * sqrt(1 - (i / 6) ** 2);
          if (s.visible(rock.x, rock.y, x, y)) s.dot(x, y, 0.019, q * 0.66);
        }
      }
    },
  };
});
