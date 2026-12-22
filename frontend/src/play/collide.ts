// What happens when the vehicle you drive touches something. The rule is: be forgiving.
//   - your car has its real shape (a long box), not a wide circle, so you can pass close to things
//   - brushing a pole, a wall or another car slides you along it; only a hit in the middle of the bumper stops you
//   - you are always pushed OUT of what you touch, never frozen in place, so you cannot get locked in

import type { VehicleSpec } from '../data/vehicles';

export interface Box { x0: number; x1: number; z0: number; z1: number; top: number }
export interface Spot { x: number; z: number; h: number }
export type Post = [x: number, z: number, r: number];

/** Pushes the vehicle out of every building it touches. Gives back the direction it was pushed, or null. */
export function outOfWalls(c: Spot, T: VehicleSpec, boxes: Box[], y = 0): { nx: number; nz: number } | null {
  const reach = T.len + 1, s = Math.sin(c.h), k = Math.cos(c.h), arm = T.len - T.wid, n = Math.max(1, Math.ceil(arm / (T.wid * 1.3)));
  let best = 0, nx = 0, nz = 0;
  for (const b of boxes) {
    if (c.x < b.x0 - reach || c.x > b.x1 + reach || c.z < b.z0 - reach || c.z > b.z1 + reach) continue;
    if (y > 0.6 && b.top <= y + 0.05) continue; // flying over it
    for (let i = -n; i <= n; i++) { // the vehicle as a row of circles from its tail to its nose
      const x = c.x + (s * arm * i) / n, z = c.z + (k * arm * i) / n;
      const qx = Math.max(b.x0, Math.min(b.x1, x)), qz = Math.max(b.z0, Math.min(b.z1, z));
      let dx = x - qx, dz = z - qz, d = Math.hypot(dx, dz), push: number;
      if (d >= T.wid) continue;
      if (d > 1e-6) { push = T.wid - d; dx /= d; dz /= d; } else { // its centre is inside the wall: out through the nearest side
        const l = x - b.x0, r = b.x1 - x, u = z - b.z0, v = b.z1 - z, m = Math.min(l, r, u, v);
        dx = m === l ? -1 : m === r ? 1 : 0; dz = dx ? 0 : m === u ? -1 : 1; push = m + T.wid;
      }
      c.x += dx * push; c.z += dz * push;
      if (push > best) { best = push; nx = dx; nz = dz; }
    }
  }
  return best ? { nx, nz } : null;
}

export interface PostTouch {
  /** a pole right in front of the bumper (or behind it when reversing) */
  head: boolean;
  /** how far to move along the vehicle to be clear of it */
  back: number;
  /** which way is the short way round it, and how far: + is the vehicle's own +x side */
  side: number;
}

/** Looks for poles, trees and benches touching the vehicle. */
export function touchPosts(c: Spot, T: VehicleSpec, posts: Post[], dir: number): PostTouch | null {
  const s = Math.sin(c.h), k = Math.cos(c.h);
  let out: PostTouch | null = null;
  for (const [px, pz, r] of posts) {
    const dx = px - c.x, dz = pz - c.z, a = dx * s + dz * k, b = dx * k - dz * s;
    if (Math.abs(a) >= T.len + r || Math.abs(b) >= T.wid + r) continue;
    const head = Math.abs(b) < T.wid * 0.45 + r * 0.5 && a * dir > 0, side = (b > 0 ? -1 : 1) * (T.wid + r - Math.abs(b));
    if (!out || (head && !out.head)) out = { head, back: (a > 0 ? -1 : 1) * (T.len + r - Math.abs(a)), side: out && !head ? out.side + side : side };
    else if (!head) out.side += side; // a pole on each side: the two pushes cancel and you drive straight on between them
  }
  return out;
}

/** Does vehicle o touch vehicle c? head: with the end that is moving; (nx, nz) points from c to o, pen is how deep. */
export function touchCar(c: Spot, T: VehicleSpec, o: Spot, U: VehicleSpec, dir: number): { head: boolean; nx: number; nz: number; pen: number } | null {
  const s = Math.sin(c.h), k = Math.cos(c.h), arm = U.len - U.wid, os = Math.sin(o.h), ok = Math.cos(o.h), r = U.wid * 0.95, n = Math.max(1, Math.ceil(arm / (U.wid * 1.5)));
  let out: { head: boolean; nx: number; nz: number; pen: number } | null = null;
  for (let i = -n; i <= n; i++) {
    const dx = o.x + (os * arm * i) / n - c.x, dz = o.z + (ok * arm * i) / n - c.z, a = dx * s + dz * k, b = dx * k - dz * s;
    let na = a - Math.max(-T.len, Math.min(T.len, a)), nb = b - Math.max(-T.wid, Math.min(T.wid, b)), pen: number;
    const d = Math.hypot(na, nb);
    if (d >= r) continue;
    if (d > 1e-6) { na /= d; nb /= d; pen = r - d; } else if (T.len - Math.abs(a) < T.wid - Math.abs(b)) { na = a < 0 ? -1 : 1; nb = 0; pen = T.len - Math.abs(a) + r; } else { na = 0; nb = b < 0 ? -1 : 1; pen = T.wid - Math.abs(b) + r; }
    const head = na * dir > 0.6 && Math.abs(b) < (T.wid + U.wid) * 0.72;
    if (!head && Math.abs(na) > 0.6 && Math.abs(b) > T.wid * 0.5) { na = 0; nb = b < 0 ? -1 : 1; pen = Math.max(0, T.wid + r - Math.abs(b)); } // only the corners met: slip past sideways
    if (!out || (head && !out.head) || (head === out.head && pen > out.pen)) out = { head, nx: na * s + nb * k, nz: na * k - nb * s, pen };
  }
  return out;
}
