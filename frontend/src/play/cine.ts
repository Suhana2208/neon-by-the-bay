// The film shot when you send a car flying: the picture cuts to a low camera beside the road, time slows down,
// the car sails over you in slow motion, and when it lands the game carries on where you were.

import * as THREE from 'three';
import { clamp } from '../util';

export interface Flyer { x: number; y: number; z: number; fly: { vx: number; vz: number; down?: boolean } | null }

export function makeCine(G: {
  /** is this spot inside a building? */
  solid: (x: number, z: number, r: number) => boolean;
  groundY: (x: number, z: number) => number;
  onStart: () => void;
  onLand: (c: Flyer) => void;
  onEnd: () => void;
}) {
  let car: Flyer | null = null, t = 0, landT = 0, rest = 0, back = 1, zoom = 48;
  const at = new THREE.Vector3(), eye = new THREE.Vector3(), slide = new THREE.Vector3();
  const clear = (x0: number, z0: number, x1: number, z1: number) => { for (let k = 0; k <= 10; k++) if (G.solid(x0 + ((x1 - x0) * k) / 10, z0 + ((z1 - z0) * k) / 10, 0.4)) return false; return true; };

  /** Starts the shot. Says no if one was shown a moment ago, or if no camera spot has a clear view. */
  function start(c: Flyer): boolean {
    if (car || rest > 0 || !c.fly) return false;
    const L = Math.hypot(c.fly.vx, c.fly.vz) || 1, fx = c.fly.vx / L, fz = c.fly.vz / L;
    let best = 0;
    for (const [ahead, side] of [[9, 6], [9, -6], [7, 4], [7, -4], [12, 3], [12, -3], [5, 7], [5, -7], [-6, 2.5], [-6, -2.5]]) {
      const x = c.x + fx * ahead + fz * side, z = c.z + fz * ahead - fx * side;
      if (G.solid(x, z, 0.8)) continue;
      let n = 0;
      for (const f of [1, 5, 10, 15]) if (clear(x, z, c.x + fx * f, c.z + fz * f)) n++;
      if (n > best) { best = n; eye.set(x, G.groundY(x, z) + 0.75, z); }
    }
    if (best < 2) return false;
    car = c; t = 0; landT = 0; zoom = 62; at.set(c.x, c.y + 0.8, c.z); slide.set(fx * 0.5, 0.12, fz * 0.5);
    G.onStart();
    return true;
  }
  function end() {
    if (!car) return;
    car = null; rest = 7; back = 0;
    G.onEnd();
  }
  /** Called once a frame with the real time that passed; gives back how fast game time runs (1 = normal). */
  function scale(dt: number): number {
    if (rest > 0) rest -= dt;
    if (!car) { back = Math.min(1, back + dt * 1.8); return 0.35 + 0.65 * back; } // time comes back up gently, so you have the wheel in hand again
    t += dt;
    if ((!car.fly || car.fly.down) && !landT) { landT = t; G.onLand(car); }
    if ((landT && t > landT + 0.7) || t > 4.5) { end(); return 0.35; }
    return t < 0.1 ? 0.8 : t < 1.2 ? 0.25 : 0.25 + 0.35 * clamp((t - 1.2) / 0.7, 0, 1);
  }
  /** Points the camera while the shot is on. */
  function aim(cam: THREE.PerspectiveCamera, dt: number): boolean {
    if (!car) return false;
    eye.addScaledVector(slide, dt);
    const k = 1 - Math.exp(-dt * 9);
    at.x += (car.x - at.x) * k; at.y += (car.y + 0.7 - at.y) * k; at.z += (car.z - at.z) * k;
    zoom += (50 - zoom) * Math.min(1, dt * 0.8);
    cam.position.copy(eye);
    cam.fov = zoom;
    cam.lookAt(at);
    return true;
  }
  return { start, end, scale, aim, get on() { return !!car; }, get car() { return car; } };
}
