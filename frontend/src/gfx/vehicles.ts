// Trucks, buses, bicycles and motorbikes, made from many small rounded shapes: a delivery truck with a sloping
// windscreen, wheel arches, a chrome grille, mirrors on arms, a fuel tank and a ribbed cargo box with locking bars;
// a city bus with big side windows, glass doors, "rabbit ear" mirrors and a roof air-con unit; a bicycle with a
// thin tube frame, spoked wheels, chain and pedals; a motorbike with a tank, engine fins and an exhaust.
// Each kind is built once and its pieces are glued together by material (paint, glass, dark trim, chrome, lights),
// so even the detailed bus costs only a handful of draw calls. The game paints them and adds the wheels.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry';
import { merge } from './cars';

type G = THREE.BufferGeometry;
/** paint: the vehicle's colour; body: a fixed second colour (bus livery); metal: unpainted grey metal */
export type Slot = 'paint' | 'body' | 'stripe' | 'glass' | 'trim' | 'chrome' | 'metal' | 'lamp' | 'drl' | 'tail' | 'amber' | 'box' | 'sign' | 'plate';
export interface VehParts {
  slots: Partial<Record<Slot, G>>;
  /** wheels drawn by the shared tyre and rim shapes: [x, y, z, radius] */
  wheels: number[][];
  wide: number;
  look: { cal: number; rim: number };
  /** bicycles have their own spoked wheels: one wheel (tyre, rim and spokes) and where the axles are */
  spoked?: { tyre: G; spokes: G; y: number; fz: number; rz: number };
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

class Kit {
  private L: Partial<Record<Slot, G[]>> = {};
  add(s: Slot, ...g: G[]): void { (this.L[s] = this.L[s] || []).push(...g); }
  done(): Partial<Record<Slot, G>> {
    const o: Partial<Record<Slot, G>> = {};
    for (const k of Object.keys(this.L) as Slot[]) o[k] = merge(this.L[k]!);
    return o;
  }
}

/** a box with rounded edges and corners */
function rb(w: number, h: number, d: number, r: number, x: number, y: number, z: number, rx = 0): G {
  const g = new RoundedBoxGeometry(w, h, d, 2, Math.max(0.002, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001)));
  if (rx) g.rotateX(rx);
  return g.translate(x, y, z);
}
/** a plain box; rx tilts it forwards or back, ry turns it round */
function bx(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0): G {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  return g.translate(x, y, z);
}
/** a round rod from a to b */
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 8, r2 = r): G {
  const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r2, r, d.length(), seg);
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize())));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
/** a short cylinder lying across the vehicle (like a wheel or a disc) */
function disc(r: number, len: number, x: number, y: number, z: number, seg = 18): G {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.rotateZ(Math.PI / 2);
  return g.translate(x, y, z);
}
/** a cylinder lying along the vehicle (a lamp facing forwards, a tank) */
function along(r: number, len: number, x: number, y: number, z: number, seg = 18): G {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.rotateX(Math.PI / 2);
  return g.translate(x, y, z);
}
/** part of a tube bent round a wheel (a mudguard): angles measured from the front (+z) up over the top */
function guard(r: number, w: number, a0: number, a1: number, y: number, z: number): G {
  const g = new THREE.CylinderGeometry(r, r, w, 16, 1, true, a0, a1 - a0);
  g.rotateZ(Math.PI / 2);
  // after the turn a point at angle a sits at (y, z) = (r sin a, r cos a): a = 0 is straight ahead
  return g.translate(0, y, z);
}

/** Smooth shading on curved surfaces while sharp edges (more than ~50 degrees) stay sharp. */
function smooth(src: G, crease = 0.64): G {
  const g = src.index ? src.toNonIndexed() : src, p = g.attributes.position as THREE.BufferAttribute, n = p.count;
  const fn = new Float32Array(n * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    b.sub(a); c.sub(a); b.cross(c).normalize();
    for (let k = 0; k < 3; k++) fn.set([b.x, b.y, b.z], (i + k) * 3);
  }
  const at = new Map<string, number[]>(), key = (i: number) => `${Math.round(p.getX(i) * 1e3)},${Math.round(p.getY(i) * 1e3)},${Math.round(p.getZ(i) * 1e3)}`;
  for (let i = 0; i < n; i++) { const k = key(i), l = at.get(k); if (l) l.push(i); else at.set(k, [i]); }
  const out = new Float32Array(n * 3);
  for (const l of at.values()) for (const i of l) {
    let x = 0, y = 0, z = 0;
    for (const j of l) { const d = fn[i * 3] * fn[j * 3] + fn[i * 3 + 1] * fn[j * 3 + 1] + fn[i * 3 + 2] * fn[j * 3 + 2]; if (d > crease) { x += fn[j * 3]; y += fn[j * 3 + 1]; z += fn[j * 3 + 2]; } }
    const L = Math.hypot(x, y, z) || 1;
    out.set([x / L, y / L, z / L], i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  return g;
}
/** A body seen from the side: the outline (x = along the vehicle, forwards; y = up) is pushed out sideways to the
 *  full width w, and its edges are rounded off by b. */
function sideBody(shape: THREE.Shape, w: number, b: number): G {
  const g = new THREE.ExtrudeGeometry(shape, { depth: w - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 16 });
  g.rotateY(-Math.PI / 2);
  g.translate(w / 2 - b, 0, 0);
  return smooth(g);
}
/** where a wheel arch of radius r round a wheel at (z, y) crosses the line y = base: [front z, back z, angles] */
function arch(s: THREE.Shape, z: number, y: number, r: number, base: number, forwards: boolean): void {
  const dz = Math.sqrt(Math.max(0, r * r - (base - y) ** 2)), a = Math.atan2(base - y, dz);
  // going forwards along the bottom (towards +z) the arch runs from its back end over the top to its front end
  if (forwards) { s.lineTo(z - dz, base); s.absarc(z, y, r, Math.PI - a, a, true); }
  else { s.lineTo(z + dz, base); s.absarc(z, y, r, a, Math.PI - a, false); }
}

// ---------------------------------------------------------------- the delivery truck
function truck(): VehParts {
  const K = new Kit(), B = 0.05;
  // the cab, seen from the side: an arch over the front wheel, a windscreen leaning back, a rounded roof
  const s = new THREE.Shape();
  s.moveTo(1.95, 1.0);
  arch(s, 2.7, 0.5, 0.64, 1.0, true);
  s.lineTo(3.68, 1.0);
  s.lineTo(3.7, 1.72);
  s.lineTo(3.55, 2.47);
  s.quadraticCurveTo(3.5, 2.58, 3.36, 2.58);
  s.lineTo(2.08, 2.58);
  s.quadraticCurveTo(1.95, 2.58, 1.95, 2.45);
  s.lineTo(1.95, 1.0);
  K.add('paint', sideBody(s, 2.3, B));
  // windscreen (leaning back like the cab front), side windows, a dark band where the windows meet the roof
  const lean = Math.atan2(0.15, 0.75);
  K.add('glass', bx(2.02, 0.62, 0.02, 0, 2.145, 3.68, -lean));
  for (const d of [1, -1]) K.add('glass', bx(0.02, 0.6, 1.02, d * 1.205, 2.11, 2.93));
  K.add('trim', bx(2.1, 0.05, 0.03, 0, 1.79, 3.72, -lean)); // rubber seal under the windscreen
  for (const x of [-0.5, 0.45]) K.add('trim', bx(0.62, 0.014, 0.02, x, 1.86, 3.725, 0, 0.1)); // wipers
  // grille with chrome bars, headlamps with a running-light strip, indicators, bumper, fog lamps
  K.add('trim', rb(1.5, 0.52, 0.05, 0.02, 0, 1.36, 3.745));
  for (let i = 0; i < 5; i++) K.add('chrome', bx(1.44, 0.024, 0.02, 0, 1.16 + i * 0.1, 3.775));
  K.add('chrome', rb(1.58, 0.06, 0.05, 0.02, 0, 1.64, 3.75));
  for (const d of [1, -1]) {
    K.add('lamp', rb(0.36, 0.2, 0.05, 0.03, d * 0.93, 1.33, 3.755));
    K.add('drl', bx(0.34, 0.02, 0.02, d * 0.93, 1.445, 3.77));
    K.add('amber', rb(0.1, 0.1, 0.05, 0.02, d * 1.14, 1.33, 3.75));
    K.add('lamp', along(0.05, 0.03, d * 0.85, 0.85, 3.9)); // fog lamps sit in the bumper
  }
  K.add('trim', rb(2.42, 0.36, 0.3, 0.07, 0, 0.86, 3.76));
  // roof marker lamps, mirrors on arms, door handles, steps up to the doors
  for (const x of [-0.4, 0, 0.4]) K.add('amber', rb(0.1, 0.05, 0.06, 0.02, x, 2.64, 3.3));
  for (const d of [1, -1]) {
    K.add('trim', rod(V(d * 1.18, 2.3, 3.3), V(d * 1.48, 2.36, 3.42), 0.022), rod(V(d * 1.18, 1.75, 3.3), V(d * 1.46, 1.95, 3.42), 0.018));
    K.add('trim', rb(0.09, 0.46, 0.2, 0.03, d * 1.5, 2.12, 3.42));
    K.add('chrome', bx(0.03, 0.03, 0.16, d * 1.215, 1.85, 2.32));
    K.add('trim', bx(0.32, 0.05, 0.26, d * 1.06, 0.74, 2.1), bx(0.32, 0.05, 0.26, d * 1.06, 0.46, 2.1));
    K.add('trim', bx(0.012, 1.25, 0.012, d * 1.205, 1.72, 3.32)); // door gap
  }
  // chassis, fuel tank, battery box, exhaust stack, side guards, mudflaps, under-run bar
  for (const d of [1, -1]) K.add('trim', bx(0.18, 0.24, 6.9, d * 0.48, 0.78, -0.15));
  K.add('chrome', along(0.27, 1.05, -0.98, 0.78, 0.75, 20));
  for (const z of [0.3, 1.2]) K.add('trim', rb(0.58, 0.58, 0.05, 0.02, -0.98, 0.78, z));
  K.add('trim', rb(0.42, 0.42, 0.7, 0.04, 0.98, 0.78, 0.75));
  K.add('chrome', rod(V(1.0, 0.95, 1.84), V(1.0, 3.12, 1.84), 0.055, 12));
  K.add('trim', rod(V(1.0, 3.12, 1.84), V(1.0, 3.2, 1.8), 0.06, 12));
  for (const d of [1, -1]) {
    K.add('trim', bx(0.04, 0.06, 1.2, d * 1.17, 0.56, -0.45), bx(0.04, 0.06, 1.2, d * 1.17, 0.76, -0.45));
    K.add('trim', bx(0.42, 0.44, 0.02, d * 1.05, 0.62, -3.2));
  }
  K.add('trim', bx(2.2, 0.14, 0.12, 0, 0.62, -3.66), bx(2.44, 0.1, 5.2, 0, 0.92, -1.05));
  // the cargo box: rounded corners, corner posts, rails, ribs down the sides; two doors at the back with locking bars
  K.add('box', rb(2.44, 2.5, 5.2, 0.06, 0, 2.2, -1.05));
  for (const d of [1, -1]) {
    for (const z of [1.53, -3.63]) K.add('metal', rb(0.09, 2.5, 0.09, 0.02, d * 1.205, 2.2, z));
    for (const y of [0.99, 3.41]) K.add('metal', bx(0.05, 0.08, 5.2, d * 1.225, y, -1.05));
    for (let k = 1; k < 8; k++) K.add('metal', bx(0.03, 2.36, 0.05, d * 1.233, 2.2, 1.53 - k * 0.645));
    for (const z of [1.15, -0.4, -2.0, -3.4]) K.add('amber', bx(0.02, 0.05, 0.1, d * 1.235, 1.06, z));
  }
  for (const z of [1.53, -3.63]) K.add('metal', bx(2.46, 0.08, 0.06, 0, 3.41, z));
  K.add('trim', bx(0.02, 2.38, 0.02, 0, 2.2, -3.665));
  for (const x of [-0.85, -0.35, 0.35, 0.85]) {
    K.add('chrome', rod(V(x, 1.08, -3.69), V(x, 3.32, -3.69), 0.018));
    for (const y of [1.5, 2.9]) K.add('metal', bx(0.08, 0.05, 0.05, x, y, -3.69));
  }
  for (const d of [1, -1]) for (const y of [1.3, 2.2, 3.1]) K.add('metal', bx(0.1, 0.08, 0.04, d * 1.17, y, -3.67));
  // lights at the back, number plate
  for (const d of [1, -1]) {
    K.add('tail', rb(0.24, 0.13, 0.05, 0.02, d * 0.95, 1.08, -3.69));
    K.add('amber', rb(0.1, 0.13, 0.05, 0.02, d * 1.13, 1.08, -3.69));
    K.add('lamp', rb(0.08, 0.08, 0.04, 0.015, d * 0.74, 1.08, -3.69));
  }
  K.add('plate', bx(0.5, 0.12, 0.012, 0, 0.74, -3.73, 0, Math.PI));
  const wl: number[][] = [];
  for (const z of [2.7, -1.6, -2.6]) for (const x of [-1.05, 1.05]) wl.push([x, 0.5, z, 0.5]);
  return { slots: K.done(), wheels: wl, wide: 1.15, look: { cal: 0x2b2d30, rim: 0xc9ced6 } };
}

// ---------------------------------------------------------------- the city bus
function bus(): VehParts {
  const K = new Kit(), B = 0.06, W = 2.55, X = W / 2 + 0.012; // X: just outside the body side
  const s = new THREE.Shape();
  s.moveTo(-5.62, 0.55);
  s.quadraticCurveTo(-5.62, 0.36, -5.4, 0.36);
  arch(s, -3.6, 0.52, 0.66, 0.36, true);
  arch(s, 3.8, 0.52, 0.66, 0.36, true);
  s.lineTo(5.4, 0.36);
  s.quadraticCurveTo(5.66, 0.36, 5.66, 0.62);
  s.lineTo(5.62, 2.85);
  s.quadraticCurveTo(5.6, 3.12, 5.25, 3.12);
  s.lineTo(-5.3, 3.12);
  s.quadraticCurveTo(-5.62, 3.12, -5.62, 2.85);
  s.lineTo(-5.62, 0.55);
  K.add('body', sideBody(s, W, B));
  K.add('trim', bx(2.3, 0.3, 10.6, 0, 0.52, 0)); // dark underside, seen through the wheel arches
  // the doors are on the kerb side (-x): one in front of the front wheels, one in the middle
  const doors: [number, number][] = [[4.5, 5.42], [-0.6, 0.7]];
  // a band of dark glass down each side, with pillars between the windows; a coloured stripe under the windows
  for (const d of [1, -1]) {
    const gaps = d < 0 ? doors : [];
    const runs: [number, number][] = [];
    let z0 = -5.15;
    for (const [a, b] of [...gaps].sort((p, q) => p[0] - q[0])) { if (a > z0) runs.push([z0, a - 0.08]); z0 = b + 0.08; }
    runs.push([z0, d < 0 ? 4.42 : 5.2]);
    for (const [a, b] of runs) {
      K.add('glass', bx(0.02, 1.17, b - a, d * X, 2.135, (a + b) / 2));
      K.add('stripe', bx(0.02, 0.17, b - a, d * X, 1.33, (a + b) / 2));
      K.add('trim', bx(0.022, 0.1, b - a, d * X, 0.5, (a + b) / 2)); // rubbing strip low down
      for (let z = a + 1.25; z < b - 0.4; z += 1.25) K.add('body', bx(0.03, 1.17, 0.09, d * (X + 0.002), 2.135, z));
    }
    K.add('trim', bx(0.02, 0.06, 10.8, d * X, 2.75, 0)); // rain gutter over the windows
  }
  for (const [a, b] of doors) {
    const m = (a + b) / 2, w = b - a;
    K.add('glass', bx(0.02, 2.35, w - 0.04, -X, 1.6, m));
    K.add('trim', bx(0.026, 2.4, 0.04, -X, 1.62, a), bx(0.026, 2.4, 0.04, -X, 1.62, b), bx(0.026, 2.4, 0.03, -X, 1.62, m), bx(0.026, 0.05, w, -X, 2.8, m));
    K.add('chrome', bx(0.03, 1.2, 0.02, -X - 0.01, 1.4, m - 0.08), bx(0.03, 1.2, 0.02, -X - 0.01, 1.4, m + 0.08)); // grab rails behind the glass
  }
  // the front: a huge windscreen, the destination sign above it, mirrors on long arms, lamps, bumper
  const F = 5.71;
  K.add('glass', bx(2.3, 1.6, 0.03, 0, 1.95, F));
  K.add('trim', bx(2.36, 0.06, 0.035, 0, 1.13, F), bx(2.36, 0.06, 0.035, 0, 2.77, F));
  K.add('sign', bx(1.7, 0.27, 0.02, 0, 2.94, F));
  K.add('trim', bx(2.0, 0.36, 0.025, 0, 2.94, F - 0.004));
  for (const x of [-0.55, 0.5]) K.add('trim', bx(0.85, 0.018, 0.02, x, 1.22, F + 0.02, 0, 0.12));
  for (const d of [1, -1]) {
    K.add('trim', rod(V(d * 1.1, 2.98, 5.6), V(d * 1.42, 2.82, 5.95), 0.025));
    K.add('trim', rb(0.1, 0.4, 0.22, 0.03, d * 1.44, 2.55, 5.97));
    K.add('lamp', rb(0.42, 0.18, 0.05, 0.03, d * 0.86, 0.8, F));
    K.add('drl', bx(0.4, 0.02, 0.02, d * 0.86, 0.92, F + 0.01));
    K.add('amber', rb(0.1, 0.12, 0.05, 0.02, d * 1.13, 0.8, F));
  }
  K.add('trim', rb(2.52, 0.32, 0.18, 0.06, 0, 0.5, F - 0.02));
  K.add('chrome', bx(0.32, 0.06, 0.02, 0, 1.0, F + 0.005));
  K.add('plate', bx(0.5, 0.12, 0.012, 0, 0.5, F + 0.08));
  // the roof: air-conditioning unit and hatches
  K.add('metal', rb(1.7, 0.26, 2.6, 0.06, 0, 3.27, -0.8), bx(0.72, 0.06, 0.72, 0, 3.19, 2.6), bx(0.72, 0.06, 0.72, 0, 3.19, -3.6));
  // the back: window, tall tail lamps, engine grille, number plate
  K.add('glass', bx(2.0, 0.78, 0.03, 0, 2.38, -F));
  K.add('sign', bx(0.6, 0.18, 0.02, 0, 2.92, -F, 0, Math.PI));
  for (const d of [1, -1]) { K.add('tail', rb(0.16, 0.52, 0.05, 0.03, d * 1.1, 1.05, -F)); K.add('amber', rb(0.16, 0.12, 0.05, 0.02, d * 1.1, 0.68, -F)); }
  for (let i = 0; i < 6; i++) K.add('trim', bx(1.5, 0.035, 0.03, 0, 0.72 + i * 0.09, -F));
  K.add('trim', rb(2.52, 0.3, 0.16, 0.06, 0, 0.5, -F + 0.02));
  K.add('plate', bx(0.5, 0.12, 0.012, 0, 1.4, -F - 0.02, 0, Math.PI));
  const wl: number[][] = [];
  for (const z of [3.8, -3.6]) for (const x of [-1.13, 1.13]) wl.push([x, 0.52, z, 0.52]);
  return { slots: K.done(), wheels: wl, wide: 1.15, look: { cal: 0x2b2d30, rim: 0xd0d4da } };
}

// ---------------------------------------------------------------- the bicycle
function bicycle(): VehParts {
  const K = new Kit(), fz = 0.55, rz = -0.52, y = 0.33;
  const bb = V(0, 0.31, 0), seat = V(0, 0.8, -0.12), headB = V(0, 0.7, 0.4), headT = V(0, 0.86, 0.37);
  // the frame: two triangles of thin tubes, and the fork
  K.add('paint', rod(seat, V(0, 0.83, 0.375), 0.019), rod(bb, headB, 0.024), rod(bb, V(0, 0.84, -0.13), 0.021), rod(headB, headT, 0.027, 10));
  for (const d of [1, -1]) {
    K.add('paint', rod(bb, V(d * 0.055, y, rz), 0.012), rod(V(d * 0.02, 0.79, -0.12), V(d * 0.055, y, rz), 0.011));
    K.add('paint', rod(V(d * 0.035, 0.69, 0.405), V(d * 0.05, y, fz), 0.013));
  }
  K.add('paint', rb(0.12, 0.035, 0.06, 0.012, 0, 0.69, 0.405));
  // saddle, seat post, stem, handlebar and grips, a lamp and a red reflector
  K.add('chrome', rod(V(0, 0.83, -0.13), V(0, 0.93, -0.152), 0.013), rod(headT, V(0, 0.93, 0.43), 0.016));
  K.add('trim', rb(0.15, 0.055, 0.27, 0.025, 0, 0.955, -0.16), rb(0.08, 0.04, 0.1, 0.018, 0, 0.955, -0.04));
  K.add('chrome', rod(V(-0.23, 0.95, 0.43), V(0.23, 0.95, 0.43), 0.012));
  for (const d of [1, -1]) K.add('trim', rod(V(d * 0.17, 0.95, 0.43), V(d * 0.27, 0.95, 0.43), 0.017));
  K.add('lamp', rb(0.06, 0.045, 0.05, 0.012, 0, 0.9, 0.48));
  K.add('tail', rb(0.06, 0.03, 0.012, 0.005, 0, 0.78, -0.15));
  // chainring, cranks, pedals, the chain and the little rear sprocket
  K.add('chrome', disc(0.095, 0.008, 0.06, 0.31, 0, 28), disc(0.045, 0.008, 0.06, y, rz, 18));
  K.add('chrome', rod(V(0.08, 0.31, 0), V(0.08, 0.24, 0.155), 0.011), rod(V(-0.08, 0.31, 0), V(-0.08, 0.38, -0.155), 0.011));
  K.add('trim', rb(0.09, 0.02, 0.06, 0.008, 0.13, 0.24, 0.155), rb(0.09, 0.02, 0.06, 0.008, -0.13, 0.38, -0.155));
  K.add('trim', rod(V(0.06, 0.405, 0.0), V(0.06, 0.375, rz), 0.005, 5), rod(V(0.06, 0.215, 0.0), V(0.06, 0.285, rz), 0.005, 5));
  // one wheel: tyre and rim, hub and 18 spokes laced from both sides of the hub
  const tyre = new THREE.TorusGeometry(0.315, 0.021, 8, 40); tyre.rotateY(Math.PI / 2);
  const rim = new THREE.TorusGeometry(0.292, 0.009, 6, 40); rim.rotateY(Math.PI / 2);
  const sp: G[] = [rim, disc(0.022, 0.1, 0, 0, 0, 12)];
  for (let k = 0; k < 18; k++) { const a = (k / 18) * Math.PI * 2, f = k % 2 ? 0.035 : -0.035; sp.push(rod(V(f, Math.sin(a + 0.25) * 0.02, Math.cos(a + 0.25) * 0.02), V(0, Math.sin(a) * 0.288, Math.cos(a) * 0.288), 0.0022, 4)); }
  return { slots: K.done(), wheels: [], wide: 1, look: { cal: 0, rim: 0 }, spoked: { tyre: merge([tyre]), spokes: merge(sp), y, fz, rz } };
}

// ---------------------------------------------------------------- the motorbike
function motorbike(): VehParts {
  const K = new Kit(), fz = 0.72, rz = -0.68, y = 0.34;
  // fork (two chrome legs), triple clamps, handlebar with grips and mirrors, a round headlamp
  for (const d of [1, -1]) K.add('chrome', rod(V(d * 0.075, 0.98, 0.47), V(d * 0.075, y, fz), 0.022, 10));
  K.add('trim', rb(0.22, 0.035, 0.07, 0.01, 0, 0.98, 0.47), rb(0.22, 0.035, 0.07, 0.01, 0, 0.88, 0.51));
  K.add('chrome', rod(V(-0.34, 1.06, 0.42), V(0.34, 1.06, 0.42), 0.014), rod(V(0, 0.98, 0.47), V(0, 1.06, 0.43), 0.02));
  for (const d of [1, -1]) {
    K.add('trim', rod(V(d * 0.26, 1.06, 0.42), V(d * 0.37, 1.06, 0.42), 0.021));
    K.add('chrome', rod(V(d * 0.27, 1.06, 0.42), V(d * 0.31, 1.24, 0.4), 0.006, 5));
    K.add('trim', rb(0.1, 0.055, 0.02, 0.01, d * 0.31, 1.26, 0.4));
  }
  K.add('chrome', along(0.088, 0.1, 0, 0.93, 0.6, 22));
  K.add('lamp', along(0.075, 0.02, 0, 0.93, 0.655, 22));
  for (const d of [1, -1]) K.add('amber', rb(0.05, 0.035, 0.05, 0.01, d * 0.16, 0.92, 0.58));
  // mudguards over both wheels
  K.add('paint', guard(0.38, 0.11, 0.35, 2.05, y, fz));
  K.add('trim', guard(0.39, 0.15, 1.55, 2.75, y, rz));
  // the tank (a squashed ball), its filler cap, the seat, the rising tail with its lamp, side panels
  const tank = new THREE.SphereGeometry(1, 20, 14); tank.scale(0.17, 0.12, 0.3); tank.translate(0, 0.96, 0.2);
  K.add('paint', tank, rb(0.21, 0.13, 0.32, 0.05, 0, 0.95, -0.56, 0.28), rb(0.25, 0.18, 0.3, 0.05, 0, 0.74, -0.26));
  K.add('chrome', new THREE.CylinderGeometry(0.035, 0.035, 0.02, 16).translate(0, 1.08, 0.22));
  K.add('trim', rb(0.27, 0.08, 0.5, 0.04, 0, 0.91, -0.24, -0.05));
  K.add('tail', rb(0.12, 0.05, 0.03, 0.01, 0, 0.98, -0.73));
  K.add('plate', bx(0.18, 0.1, 0.01, 0, 0.82, -0.74, 0, Math.PI));
  // the frame, the swinging arm and shock, the engine with cooling fins, the side covers, the exhaust
  K.add('trim', rod(V(0, 0.98, 0.46), V(0, 0.82, -0.05), 0.03), rod(V(0, 0.86, 0.5), V(0, 0.42, 0.05), 0.028), rod(V(0, 0.42, 0.05), V(0, 0.48, -0.2), 0.026));
  for (const d of [1, -1]) K.add('trim', rod(V(d * 0.09, 0.48, -0.18), V(d * 0.09, y, rz), 0.025));
  K.add('chrome', rod(V(0.1, 0.48, -0.5), V(0.08, 0.86, -0.3), 0.022));
  K.add('metal', rb(0.26, 0.26, 0.34, 0.04, 0, 0.52, 0.02));
  const cy0 = V(0, 0.6, 0.12), cy1 = V(0, 0.84, 0.29), ax = cy1.clone().sub(cy0);
  K.add('metal', rod(cy0, cy1, 0.085, 14));
  for (let k = 0; k < 5; k++) { const c = cy0.clone().addScaledVector(ax, 0.15 + k * 0.17); K.add('metal', rod(c.clone().addScaledVector(ax, -0.012), c.clone().addScaledVector(ax, 0.012), 0.115, 16)); }
  for (const d of [1, -1]) K.add('chrome', disc(0.1, 0.03, d * 0.145, 0.48, 0.0, 20));
  K.add('chrome', rod(V(0.08, 0.66, 0.3), V(0.13, 0.3, 0.12), 0.025), rod(V(0.13, 0.3, 0.12), V(0.16, 0.36, -0.3), 0.03), rod(V(0.17, 0.38, -0.3), V(0.19, 0.52, -0.8), 0.058, 16));
  K.add('trim', rod(V(0.19, 0.52, -0.8), V(0.192, 0.53, -0.82), 0.045, 12));
  K.add('trim', rod(V(-0.06, 0.4, 0.02), V(-0.07, 0.4, rz), 0.006, 5), rod(V(-0.06, 0.29, 0.02), V(-0.07, 0.28, rz), 0.006, 5));
  return { slots: K.done(), wheels: [[0.001, y, fz, y], [0.001, y, rz, y]], wide: 0.62, look: { cal: 0x3b3f45, rim: 0x2c2f33 } };
}

const made: Partial<Record<string, VehParts>> = {};
/** the parts of a truck, bus, bicycle ("bike") or motorbike ("moto"), built the first time they are needed */
export function vehParts(t: 'truck' | 'bus' | 'bike' | 'moto'): VehParts {
  return made[t] || (made[t] = t === 'truck' ? truck() : t === 'bus' ? bus() : t === 'bike' ? bicycle() : motorbike());
}
