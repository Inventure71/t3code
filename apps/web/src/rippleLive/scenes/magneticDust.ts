import { MAX_GRID_CELLS, type RippleGrid } from "../grid";
import { createRandom, smooth, stamp } from "../sim/util";
import type { Surfaces } from "../sim/surfaces";
import type { SceneFrame, Simulation } from "./types";

const GRAINS = 560;
const SPEED = 58;
const LINES = 16;

interface Pole {
  x: number;
  y: number;
  charge: number;
}

/**
 * Copper filings streaming along the field lines between two drifting poles.
 * The pointer is a magnet that the filings stream into and bristle around.
 * Magnetism passes through cards but the filings cannot: they pile against
 * the face the field drives them into and slide along it to get around.
 */
export function createMagneticDust(_grid: RippleGrid): Simulation {
  const random = createRandom(5179);
  const position = new Float32Array(GRAINS * 2);
  const velocity = new Float32Array(GRAINS * 2);
  const age = new Float32Array(GRAINS);
  const life = new Float32Array(GRAINS);
  const ink = new Float32Array(MAX_GRID_CELLS);
  const source: Pole = { x: 0, y: 0, charge: 1 };
  const sink: Pole = { x: 0, y: 0, charge: -1 };
  const hand: Pole = { x: 0, y: 0, charge: 0 };
  const pulse: Pole = { x: 0, y: 0, charge: 0 };
  const poles = [source, sink, hand, pulse];
  let seeded: RippleGrid | undefined;
  let spin = 0;
  const lines = new Float32Array(MAX_GRID_CELLS);
  let linesGrid: RippleGrid | undefined;
  let linesAge = 0;

  function placePoles(grid: RippleGrid, time: number, offset: number) {
    const { width, height } = grid;
    const unit = Math.min(width, height);
    const rearranging = (0.5 + 0.5 * Math.sin(time * 0.21 + 0.4 * Math.cos(time * 0.083))) ** 2;
    const angle =
      offset +
      0.29 * Math.sin(time * 0.11) +
      (0.28 + 0.72 * rearranging) * Math.sin(time * 0.27 + 0.6 * Math.cos(time * 0.13));
    const separation = unit * (0.3 + 0.1 * rearranging);
    const cx = width * (0.5 + 0.06 * Math.sin(time * 0.14));
    const cy = height * (0.5 + 0.07 * Math.sin(time * 0.18 + 1.1));
    source.x = cx - separation * Math.cos(angle);
    source.y = cy - separation * Math.sin(angle);
    sink.x = cx + separation * Math.cos(angle);
    sink.y = cy + separation * Math.sin(angle);
  }

  function respawn(i: number, surfaces: Surfaces) {
    // Filings settle into distinct lines, so grains leave along a fixed fan of angles.
    const line = Math.floor(random() * LINES);
    const angle = ((line + 0.12 * (random() - 0.5)) * 2 * Math.PI) / LINES + spin;
    let radius = 10 + 6 * random();
    // A pole under a card still drives its lines out through the card; the
    // filings appear where each line leaves it instead of bunching at one face.
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (
      let n = 0;
      n < 80 && surfaces.isSolid(source.x + radius * cos, source.y + radius * sin);
      n++
    )
      radius += 6;
    position[i * 2] = source.x + radius * cos;
    position[i * 2 + 1] = source.y + radius * sin;
    age[i] = 0;
    life[i] = 5 + 9 * random();
  }

  let mask: import("../sim/surfaces").Surfaces | undefined;
  function field(x: number, y: number) {
    let bx = 0;
    let by = 0;
    for (const pole of poles) {
      if (
        !pole.charge ||
        ((pole === pulse || pole === hand) && mask?.any && !mask.visible(pole.x, pole.y, x, y))
      )
        continue;
      const dx = x - pole.x;
      const dy = y - pole.y;
      const falloff = pole === pulse ? smooth(148, 39, Math.hypot(dx, dy)) : 1;
      const scale = (falloff * pole.charge) / (dx * dx + dy * dy + 120);
      bx += dx * scale;
      by += dy * scale;
    }
    fieldX = bx;
    fieldY = by;
  }
  let fieldX = 0;
  let fieldY = 0;

  function moveGrains({ dt, grid, surfaces }: SceneFrame) {
    const { width, height } = grid;
    for (let i = 0; i < GRAINS; i++) {
      age[i] = age[i]! + dt;
      let x = position[i * 2]!;
      let y = position[i * 2 + 1]!;
      const nearSink = Math.hypot(x - sink.x, y - sink.y) < 14;
      if (
        nearSink ||
        age[i]! > life[i]! ||
        x < -20 ||
        y < -20 ||
        x > width + 20 ||
        y > height + 20
      ) {
        respawn(i, surfaces);
        continue;
      }
      field(x, y);
      const strength = Math.hypot(fieldX, fieldY);
      if (strength < 1e-6) continue;
      // Filings held by the hand bristle round it instead of vanishing.
      const held =
        hand.charge < -0.2 && Math.hypot(x - hand.x, y - hand.y) < 13 + (9 * ((i * 7) % 5)) / 5;
      const pace = held ? 0 : SPEED * (0.55 + 0.45 * Math.min(1, strength * 160));
      velocity[i * 2] = (pace * fieldX) / strength;
      velocity[i * 2 + 1] = (pace * fieldY) / strength;
      x += velocity[i * 2]! * dt;
      y += velocity[i * 2 + 1]! * dt;
      position[i * 2] = x;
      position[i * 2 + 1] = y;
      const contact = surfaces.collide(position, velocity, i, 2.5, 0, 0.85, dt);
      if (contact && !held) {
        // A grain driven square into a face would only crawl; it streams round the
        // card at full pace instead, and the pile thins out rather than caking.
        const tx = -contact.ny;
        const ty = contact.nx;
        const along = fieldX * tx + fieldY * ty;
        const side = Math.abs(along) > 0.2 * strength ? Math.sign(along) : i % 2 ? 1 : -1;
        position[i * 2] = position[i * 2]! + side * tx * pace * 0.8 * dt;
        position[i * 2 + 1] = position[i * 2 + 1]! + side * ty * pace * 0.8 * dt;
        age[i] = age[i]! + dt;
      }
    }
  }

  return {
    step(frame) {
      const { grid, dt, time, pointer } = frame;
      mask = frame.surfaces;
      placePoles(grid, time, frame.travel * 2 + Math.PI * frame.special);
      spin = 0.25 * Math.sin(time * 0.07);
      if (seeded !== grid) {
        seeded = grid;
        for (let i = 0; i < GRAINS; i++) {
          respawn(i, frame.surfaces);
          age[i] = life[i]! * random();
        }
        ink.fill(0);
      }
      const target = pointer.present ? (pointer.pressed ? -1.7 : -1.1) : 0;
      hand.charge += (target - hand.charge) * Math.min(1, (target ? 6 : 2.5) * dt);
      if (pointer.present) {
        hand.x = pointer.x;
        hand.y = pointer.y;
      }
      pulse.charge *= Math.exp(-dt / 0.45);
      moveGrains(frame);
      const keep = Math.exp(-dt / 0.55);
      const cells = grid.columns * grid.rows;
      for (let i = 0; i < cells; i++) ink[i] = ink[i]! * keep;
      for (let i = 0; i < GRAINS; i++) {
        const fade = smooth(0, 0.4, age[i]!) * (1 - smooth(life[i]! - 0.8, life[i]!, age[i]!));
        stamp(ink, grid, position[i * 2]!, position[i * 2 + 1]!, 2, 0.11 * fade);
      }
    },
    paint(target, { grid }) {
      const { columns, rows, cellWidth, cellHeight } = grid;
      // The poles drift slowly, so the faint lines of force are redrawn a few times a second.
      if (linesGrid !== grid || ++linesAge >= 4) {
        linesGrid = grid;
        linesAge = 0;
        for (let row = 0, i = 0; row < rows; row++) {
          const y = (row + 0.5) * cellHeight;
          for (let column = 0; column < columns; column++, i++) {
            const x = (column + 0.5) * cellWidth;
            const ax = x - source.x;
            const ay = y - source.y;
            const bx = x - sink.x;
            const by = y - sink.y;
            // Curves of equal angle difference to the two poles.
            const flux = Math.atan2(ay * bx - ax * by, ax * bx + ay * by);
            const near = Math.min(
              1,
              90 / (40 + Math.sqrt(Math.min(ax * ax + ay * ay, bx * bx + by * by))),
            );
            const comb = 0.5 + 0.5 * Math.cos(flux * LINES);
            const squared = comb * comb;
            lines[i] = 0.1 * squared * squared * squared * near;
          }
        }
      }
      const cells = columns * rows;
      for (let i = 0; i < cells; i++) target[i] = 0.045 + lines[i]! + Math.min(0.9, ink[i]!);
      stamp(target, grid, source.x, source.y, 34, 0.32);
      stamp(target, grid, sink.x, sink.y, 30, 0.26);
      if (hand.charge < -0.05) stamp(target, grid, hand.x, hand.y, 26, -0.2 * hand.charge);
    },
    click(x, y) {
      pulse.x = x;
      pulse.y = y;
      pulse.charge = -2.4;
    },
    type(x, y, strength) {
      pulse.x = x;
      pulse.y = y - 6;
      pulse.charge = Math.min(pulse.charge, -0.6 * strength);
    },
  };
}
