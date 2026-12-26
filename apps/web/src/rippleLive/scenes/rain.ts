import type { RippleGrid } from "../grid";
import { clamp, createRandom, smooth, stamp } from "../sim/util";
import { createWaves } from "../sim/waves";
import type { SceneFrame, Simulation } from "./types";
import { wake } from "./water";

const MAX_RUNOFF = 24;

/**
 * A still pond in passing showers. Rings reflect off cards rather than
 * crossing them. Drops that land on a card bead up, run to its nearest edge and
 * fall into the water there, so the card visibly sheds the rain.
 */
export function createRain(_grid: RippleGrid): Simulation {
  const waves = createWaves();
  const random = createRandom(9241);
  // Beads running off cards: position, velocity, delay before they move.
  const beads = new Float32Array(MAX_RUNOFF * 2);
  const beadVelocity = new Float32Array(MAX_RUNOFF * 2);
  const beadWait = new Float32Array(MAX_RUNOFF);
  let beadCount = 0;
  let nextDrop = 0;

  function drop(frame: SceneFrame, x: number, y: number, size: number) {
    if (frame.surfaces.isSolid(x, y)) {
      if (beadCount >= MAX_RUNOFF) return false;
      beads[beadCount * 2] = x;
      beads[beadCount * 2 + 1] = y;
      beadVelocity[beadCount * 2] = 0;
      beadVelocity[beadCount * 2 + 1] = 0;
      beadWait[beadCount] = 0.25 + 0.9 * random();
      beadCount++;
      return true;
    }
    waves.splash(frame.grid, x, y, 13 + 5 * size, -3.4 * size);
    return true;
  }

  function runOff(frame: SceneFrame) {
    const { surfaces, dt, grid } = frame;
    for (let i = 0; i < beadCount; i++) {
      beadWait[i] = beadWait[i]! - dt;
      if (beadWait[i]! > 0) continue;
      const x = beads[i * 2]!;
      const y = beads[i * 2 + 1]!;
      const inside = surfaces.distanceAt(x, y);
      if (inside > 2 || !surfaces.isSolid(x, y)) {
        waves.splash(grid, x, y, 6, -1.6);
        beadCount--;
        beads[i * 2] = beads[beadCount * 2]!;
        beads[i * 2 + 1] = beads[beadCount * 2 + 1]!;
        beadVelocity[i * 2] = beadVelocity[beadCount * 2]!;
        beadVelocity[i * 2 + 1] = beadVelocity[beadCount * 2 + 1]!;
        beadWait[i] = beadWait[beadCount]!;
        i--;
        continue;
      }
      const step = 4;
      const gx = surfaces.distanceAt(x + step, y) - surfaces.distanceAt(x - step, y);
      const gy = surfaces.distanceAt(x, y + step) - surfaces.distanceAt(x, y - step);
      const length = Math.hypot(gx, gy);
      if (length < 0.001) {
        const edge = surfaces.nearestOpen(x, y);
        if (edge) {
          beads[i * 2] = edge.x;
          beads[i * 2 + 1] = edge.y;
        }
        continue;
      }
      const speed = Math.min(
        160,
        Math.hypot(beadVelocity[i * 2]!, beadVelocity[i * 2 + 1]!) + 300 * dt,
      );
      beadVelocity[i * 2] = (speed * gx) / length;
      beadVelocity[i * 2 + 1] = (speed * gy) / length;
      beads[i * 2] = x + beadVelocity[i * 2]! * dt;
      beads[i * 2 + 1] = y + beadVelocity[i * 2 + 1]! * dt;
    }
  }

  return {
    prepareSurfaces: waves.syncSurfaces,
    step(frame) {
      const { time, dt, grid } = frame;
      if (Math.abs(nextDrop - time) > 2) nextDrop = time;
      const shower = Math.max(
        frame.special,
        smooth(0.35, 0.9, 0.57 * Math.sin(time * 0.21) + 0.43 * Math.cos(time * 0.37)),
      );
      while (nextDrop <= time) {
        // Rain falls on the whole window; once the cards are busy shedding
        // beads, the drop lands in open water so the pond never goes still.
        const size = 0.55 + 0.42 * frame.special + 0.6 * random() * random();
        for (let tries = 0; tries < 4; tries++) {
          if (
            drop(
              frame,
              grid.width *
                (random() * (1 - 0.79 * frame.special) +
                  0.79 * frame.special * (0.5 - 0.43 * Math.cos(0.74 * frame.age))),
              grid.height * random(),
              size,
            )
          )
            break;
        }
        nextDrop += (0.08 + 0.42 * random()) * (1.05 - 0.85 * shower);
      }
      runOff(frame);
      wake(waves, frame, 1.6);
      waves.step(dt, grid, frame.surfaces, {
        speed: 92 + 22 * frame.scroll,
        damping: 0.45,
        margin: 3,
        viscosity: 280,
      });
    },
    paint(target, { grid, scroll: frameScroll }) {
      const { columns, rows } = grid;
      const height = waves.height;
      for (let row = 0, i = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++, i++) {
          const h = height[i]!;
          const left = column > 0 ? height[i - 1]! : h;
          const right = column + 1 < columns ? height[i + 1]! : h;
          const up = row > 0 ? height[i - columns]! : h;
          const down = row + 1 < rows ? height[i + columns]! : h;
          const slope = Math.hypot(right - left + frameScroll * (down - up) * 0.8, down - up);
          target[i] = 0.075 + 0.7 * smooth(0.03, 0.4, slope) + 0.12 * clamp(h, 0, 1);
        }
      }
      for (let i = 0; i < beadCount; i++) {
        if (beadWait[i]! > 0.15) continue;
        stamp(target, grid, beads[i * 2]!, beads[i * 2 + 1]!, 5, 2.4);
      }
    },
    click(x, y, frame) {
      waves.splash(frame.grid, x, y, 13, -4.2);
    },
    type(x, y, strength, frame) {
      const count = 1 + Math.round(3 * strength);
      for (let n = 0; n < count; n++) {
        drop(frame, x + (random() - 0.5) * 70, y - 6 - 22 * random(), 0.45 + 0.4 * strength);
      }
    },
  };
}
