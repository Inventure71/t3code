import type { RippleGrid } from "../grid";
import type { Surfaces } from "../sim/surfaces";

export interface RipplePointer {
  x: number;
  y: number;
  /** Smoothed pointer velocity in grid px/s. */
  vx: number;
  vy: number;
  /** The pointer is over the field and allowed to act on it. */
  present: boolean;
  /** The primary button is held. */
  pressed: boolean;
}

export interface SceneFrame {
  grid: RippleGrid;
  surfaces: Surfaces;
  /** Seconds since the animation started, excluding paused time. */
  time: number;
  /** Seconds since the previous frame, at most two frames. */
  dt: number;
  pointer: RipplePointer;
  /** Signed smoothed scrolling, and the integral of the motion. */
  scroll: number;
  travel: number;
  /** Optional event, separate from ordinary ambient motion. */
  special: number;
  age: number;
}

/**
 * One Ripple scene. Coordinates are grid pixels. `paint` writes brightness in
 * [0, 1] for every cell; values above ~0.12 start to show glyphs.
 */
export interface Simulation {
  prepareSurfaces?(grid: RippleGrid, surfaces: Surfaces): void;
  step(frame: SceneFrame): void;
  paint(target: Float32Array, frame: SceneFrame): void;
  click(x: number, y: number, frame: SceneFrame): void;
  type(x: number, y: number, strength: number, frame: SceneFrame): void;
}

export type SimulationFactory = (grid: RippleGrid) => Simulation;
