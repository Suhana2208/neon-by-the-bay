// Small helpers used all over the game.

/** Finds an element on the page by its id (like document.getElementById, just shorter). */
export const $ = (id: string): any => document.getElementById(id);

/** A random number between a and b. */
export const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

/** A random item from a list. */
export const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

/** Keeps v between a and b. */
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

/** Turns angle a towards angle b by the fraction k, always the short way round. */
export const turn = (a: number, b: number, k: number): number =>
  a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
