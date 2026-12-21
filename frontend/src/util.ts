// Small helpers used all over the game.

/** Finds an element on the page by its id (like document.getElementById, just shorter). */
export const $ = (id: string): any => document.getElementById(id);

// Random numbers. While the town is being built they come from a fixed recipe instead, so that every player gets the SAME town.
let recipe: number | null = null;
export const seedRand = (n: number | null): void => { recipe = n; };
export const rand = (): number => {
  if (recipe === null) return Math.random();
  recipe = (recipe + 0x6d2b79f5) >>> 0;
  let t = Math.imul(recipe ^ (recipe >>> 15), 1 | recipe);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** A random number between a and b. */
export const rnd = (a: number, b: number): number => a + rand() * (b - a);

/** A random item from a list. */
export const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];

/** Keeps v between a and b. */
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

/** Turns angle a towards angle b by the fraction k, always the short way round. */
export const turn = (a: number, b: number, k: number): number =>
  a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
