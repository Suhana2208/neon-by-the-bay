// What is under your wheels (road, sand, sea, grass) and how far out of town you can go.
// There is no wall round the town: past the edge something gently carries you back instead.

import { R, W } from './constants';

/** where the sand ends and the water begins */
export const SHORE = W + 70;
/** how far you can go out onto the grass and out to sea before you are turned back */
const GRASS = 95, SEA = SHORE + 34;
/** the very last line, far behind the gentle one: nothing gets past it */
const LAST = 30;

export type Ground = 'road' | 'grass' | 'sand' | 'sea';

/** How deep the sea is here: 0 on the beach, 1 as deep as it gets (you float). */
export function seaDepth(x: number): number {
  const t = Math.max(0, Math.min(1, (x - SHORE - 1) / 24));
  return t * t * (3 - 2 * t);
}

/** The ground outside the streets. Inside the town it is always 'road' (parks are checked separately). */
export function groundAt(x: number, z: number): Ground {
  if (x > SHORE + 1) return 'sea';
  if (x > W + R / 2) return 'sand';
  return x < -R / 2 || z < -R / 2 || z > W + R / 2 ? 'grass' : 'road';
}

/** Past the very last line? */
export const outside = (x: number, z: number): boolean =>
  x < -R / 2 - GRASS - LAST || x > SEA + LAST || z < -R / 2 - GRASS - LAST || z > W + R / 2 + GRASS + LAST;

/** How far you are past the gentle edge, as [x, z] (0, 0 = you are fine). */
export function overEdge(x: number, z: number): [number, number] {
  const a = -R / 2 - GRASS, b = W + R / 2 + GRASS;
  return [x < a ? x - a : x > SEA ? x - SEA : 0, z < a ? z - a : z > b ? z - b : 0];
}

/** How each kind of ground feels to drive on: share of the top speed, pick-up, grip, and how bumpy it is. */
export const FEEL: Record<Ground, { top: number; acc: number; grip: number; bump: number }> = {
  road: { top: 1, acc: 1, grip: 1, bump: 0 },
  grass: { top: 0.74, acc: 0.85, grip: 0.92, bump: 0.7 },
  sand: { top: 0.55, acc: 0.72, grip: 0.86, bump: 0.55 },
  sea: { top: 0.42, acc: 0.6, grip: 0.8, bump: 0.25 },
};
