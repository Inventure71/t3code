import { MAX_GRID_CELLS, type RippleGrid } from "../grid";
import type { Surfaces } from "../sim/surfaces";
import type { Waves } from "../sim/waves";
import type { SceneFrame } from "./types";

/**
 * Drags a hand or finger through the water: a moving dip that leaves a wake.
 * Slow moves only dimple the surface; fast ones throw a V behind the pointer.
 */
export function wake(waves: Waves, { pointer, grid, dt }: SceneFrame, strength: number) {
  if (!pointer.present) return;
  const speed = Math.hypot(pointer.vx, pointer.vy);
  if (speed < 8) return;
  const press = pointer.pressed ? 1 : 0.55;
  waves.push(
    grid,
    pointer.x,
    pointer.y,
    pointer.pressed ? 20 : 15,
    -strength * press * Math.min(1, speed / 420) * dt * 60,
  );
}

/**
 * Foam where moving water meets a card face. Energy that a wall reflects is
 * partly lost as white water, which is what makes the surface read as hard.
 */
export function createSurfaceFoam() {
  const foam = new Float32Array(MAX_GRID_CELLS);
  return {
    foam,
    /** Foam forms where a rising crest climbs a face higher than `threshold`. */
    step(
      waves: Waves,
      grid: RippleGrid,
      surfaces: Surfaces,
      dt: number,
      gain: number,
      life: number,
      threshold: number,
    ) {
      const { columns, rows } = grid;
      const keep = Math.exp(-dt / life);
      const solid = surfaces.solid;
      const blocked = surfaces.any;
      for (let row = 0, i = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++, i++) {
          let value = foam[i]! * keep;
          if (blocked && !solid[i]) {
            const face =
              (column > 0 && solid[i - 1]) ||
              (column + 1 < columns && solid[i + 1]) ||
              (row > 0 && solid[i - columns]) ||
              (row + 1 < rows && solid[i + columns]);
            if (face && waves.velocity[i]! > 0)
              value += gain * dt * Math.max(0, waves.height[i]! - threshold);
          }
          foam[i] = Math.min(1.2, value);
        }
      }
    },
    clear() {
      foam.fill(0);
    },
  };
}
