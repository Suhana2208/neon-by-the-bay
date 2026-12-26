// Realistic car bodies, made with maths. A car body is a "loft": we walk from the back bumper to the front and at
// every step work out the outline of a slice (how wide, how high, where the wheel arch cuts in, how round the
// shoulders are). Joining the slices gives a smooth, curved body like pressed metal. The cabin is made the same way,
// and each part of it is either glass, painted metal (roof and pillars) or black trim.
// Details that make a car read as real at a glance: wide shoulders over the back wheels, a thin light bar right
// across the back, white running lights, a diffuser and four pipes on the sports car, and brake discs with
// calipers behind the wheel spokes (red ones on the sports car).

import * as THREE from 'three';
import { clamp } from '../util';

export type CarStyle = 'sedan' | 'hatch' | 'suv' | 'sport';

interface Spec {
  L: number; W: number; rw: number; wf: number; wr: number; ra: number; sill: number;
  /** height of the bonnet, doors and boot along the car: [z, y] from back to front */
  belt: [number, number][];
  /** windscreen base, roof front, roof back, rear window base */
  cab: [number, number, number, number];
  roof: number;
  /** where the side glass ends and the rear pillar starts */
  cPillar: number;
}

const SPEC: Record<CarStyle, Spec> = {
  sedan: { L: 2.32, W: 0.93, rw: 0.345, wf: 1.42, wr: -1.38, ra: 0.42, sill: 0.24, belt: [[-2.32, 0.88], [-1.7, 0.98], [-0.6, 0.95], [0.9, 0.92], [1.6, 0.86], [2.32, 0.66]], cab: [1.12, 0.28, -0.92, -1.78], roof: 1.44, cPillar: -1.2 },
  hatch: { L: 2.05, W: 0.9, rw: 0.335, wf: 1.3, wr: -1.27, ra: 0.41, sill: 0.25, belt: [[-2.05, 0.96], [-1.5, 1.0], [0.8, 0.95], [1.4, 0.89], [2.05, 0.68]], cab: [1.1, 0.35, -1.45, -1.98], roof: 1.5, cPillar: -1.42 },
  suv: { L: 2.32, W: 0.98, rw: 0.4, wf: 1.42, wr: -1.4, ra: 0.49, sill: 0.34, belt: [[-2.32, 1.08], [-1.8, 1.14], [0.9, 1.12], [1.6, 1.07], [2.32, 0.88]], cab: [1.05, 0.38, -1.75, -2.22], roof: 1.76, cPillar: -1.72 },
  sport: { L: 2.26, W: 0.98, rw: 0.35, wf: 1.36, wr: -1.34, ra: 0.42, sill: 0.17, belt: [[-2.26, 0.88], [-1.6, 0.94], [-0.7, 0.86], [0.6, 0.8], [1.35, 0.79], [2.26, 0.52]], cab: [0.95, -0.05, -0.62, -1.75], roof: 1.2, cPillar: -0.78 },
};

/** Smooth curve through [z, y] points. */
function curve(pts: [number, number][], z: number): number {
  let k = 0;
  while (k < pts.length - 2 && z > pts[k + 1][0]) k++;
  const [z0, y0] = pts[k], [z1, y1] = pts[k + 1], t = clamp((z - z0) / (z1 - z0), 0, 1), h = z1 - z0;
  const m = (i: number) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; return (b[1] - a[1]) / (b[0] - a[0]); };
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m(k) + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m(k + 1);
}

function geo(pos: number[], idx: number[], uv?: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv || new Array((pos.length / 3) * 2).fill(0), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
export function merge(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const g of gs) {
    const v = pos.length / 3, p = g.attributes.position as THREE.BufferAttribute, n = g.attributes.normal as THREE.BufferAttribute, u = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0); }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + v); else for (let i = 0; i < p.count; i++) idx.push(i + v);
    g.dispose();
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  m.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  m.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  m.setIndex(idx);
  m.computeBoundingSphere();
  return m;
}
const bx = (w: number, h: number, d: number, x: number, y: number, z: number, ry = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (ry) g.rotateY(ry);
  return g.translate(x, y, z);
};

export interface CarParts {
  spec: Spec;
  paint: THREE.BufferGeometry; glass: THREE.BufferGeometry; trim: THREE.BufferGeometry; chrome: THREE.BufferGeometry;
  head: THREE.BufferGeometry; tail: THREE.BufferGeometry; plate: THREE.BufferGeometry; doors: THREE.BufferGeometry;
  /** the thin white running lights along the top of the headlamps */
  drl: THREE.BufferGeometry;
  wheels: [number, number, number, number][];
  /** colours of the brake calipers and the rims */
  look: WheelLook;
}
export interface WheelLook { cal: number; rim: number }

function build(style: CarStyle): CarParts {
  const s = SPEC[style], { L, W } = s, RD = 0.42, sport = style === 'sport';
  const nose = (z: number) => { const e = clamp((Math.abs(z) - (L - RD)) / RD, 0, 1); return Math.sqrt(Math.max(0, 1 - e * e)); };
  const half = (z: number) => W * (0.76 + 0.24 * nose(z)) * (1 - 0.035 * (z / L) ** 2);
  const top = (z: number) => curve(s.belt, z) - (1 - nose(z)) * 0.1;
  const bot = (z: number) => {
    let y = s.sill + (1 - nose(z)) * 0.08;
    for (const w of [s.wf, s.wr]) { const d = s.ra * s.ra - (z - w) ** 2; if (d > 0) y = Math.max(y, s.rw + Math.sqrt(d)); }
    return y;
  };
  // how far out the side of the body is at height y: fullest at the waist, a crease under the windows, flared wheel arches
  const side = (z: number, y: number) => {
    const t = (y - 0.58) / 0.45, crease = 0.012 * Math.exp(-(((y - (top(z) - 0.17)) / 0.03) ** 2));
    let x = half(z) * (1 - 0.075 * t * t) + crease;
    for (const w of [s.wf, s.wr]) { const d = Math.hypot(z - w, y - s.rw) - s.ra; if (d > -0.02) x += 0.03 * Math.exp(-(d * d) / 0.012); }
    // shoulders over the wheels: wide hips over the back wheels (a lot on the sports car), a little over the front ones
    const band = Math.exp(-(((y - (top(z) - 0.26)) / 0.2) ** 2));
    x += band * ((sport ? 0.065 : 0.02) * Math.exp(-(((z - s.wr) / 0.7) ** 2)) + (sport ? 0.025 : 0.01) * Math.exp(-(((z - s.wf) / 0.55) ** 2)));
    return x;
  };
  // ---- the body shell
  const zs: number[] = [];
  for (let k = 0; k <= 72; k++) zs.push(-L * Math.cos((k / 72) * Math.PI) * 0.35 + (-L + (2 * L * k) / 72) * 0.65);
  const SIDE = 9, SH = 4, TOP = 5, rows = SIDE + SH + TOP;
  const slice = (z: number): [number, number][] => {
    const yb = bot(z), yt = Math.max(top(z), yb + 0.04), r = Math.min(0.09, (yt - yb) * 0.5), out: [number, number][] = [];
    for (let i = 0; i < SIDE; i++) { const y = yb + ((yt - r - yb) * i) / (SIDE - 1); out.push([side(z, y), y]); }
    const x0 = side(z, yt - r);
    for (let i = 1; i <= SH; i++) { const a = (i / SH) * Math.PI / 2; out.push([x0 - r * 1.3 * (1 - Math.cos(a)), yt - r + r * Math.sin(a)]); }
    const x1 = x0 - r * 1.3;
    for (let i = 1; i <= TOP; i++) { const t = i / TOP; out.push([x1 * (1 - t), yt + 0.045 * (1 - (1 - t) ** 2) * nose(z)]); }
    return out;
  };
  const loft = (stations: number[], sl: (z: number) => [number, number][], n: number) => {
    const pos: number[] = [], cols = n * 2 - 1;
    for (const z of stations) { const p = sl(z); for (let i = 0; i < n; i++) pos.push(p[i][0], p[i][1], z); for (let i = n - 2; i >= 0; i--) pos.push(-p[i][0], p[i][1], z); }
    return { pos, cols };
  };
  const cells = (g: { pos: number[]; cols: number }, ns: number, want: (k: number, row: number) => boolean) => {
    const idx: number[] = [];
    for (let k = 0; k < ns - 1; k++) for (let c = 0; c < g.cols - 1; c++) {
      const row = Math.min(c, g.cols - 2 - c);
      if (!want(k, row)) continue;
      const a = k * g.cols + c, b = a + 1, d = a + g.cols, e = d + 1;
      idx.push(a, b, d, b, e, d);
    }
    return idx;
  };
  const shell = loft(zs, slice, rows), paint = [geo(shell.pos, cells(shell, zs.length, () => true))];
  for (const end of [0, zs.length - 1]) { // close the nose and the tail
    const pos: number[] = [], idx: number[] = [], z = zs[end], o = end * shell.cols * 3;
    let cy = 0;
    for (let c = 0; c < shell.cols; c++) { pos.push(shell.pos[o + c * 3], shell.pos[o + c * 3 + 1], z); cy += shell.pos[o + c * 3 + 1] / shell.cols; }
    pos.push(0, cy, z);
    for (let c = 0; c < shell.cols; c++) { const d = (c + 1) % shell.cols; if (end) idx.push(c, shell.cols, d); else idx.push(c, d, shell.cols); }
    const g = geo(pos, idx), n = g.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 0, end ? 1 : -1);
    paint.push(g);
  }
  // ---- the cabin: windscreen, roof, rear window, side windows and pillars
  const [zW, zF, zR, zB] = s.cab, cz: number[] = [];
  const span = (a: number, b: number, n: number, last = false) => { for (let k = 0; k < n + (last ? 1 : 0); k++) cz.push(a + ((b - a) * k) / n); };
  span(zB, zR, 9); span(zR, zF, 12); span(zF, zW, 9, true);
  const roofY = (z: number) => {
    const ease = (t: number) => Math.sin((clamp(t, 0, 1) * Math.PI) / 2) ** 0.92;
    const base = top(z) - 0.02;
    if (z > zF) return base + (s.roof - base) * ease((zW - z) / (zW - zF));
    if (z < zR) return base + (s.roof - base) * ease((z - zB) / (zR - zB));
    const m = (z - (zF + zR) / 2) / ((zF - zR) / 2);
    return s.roof + 0.03 * (1 - m * m);
  };
  const CS = 6, CC = 3, CT = 5, crow = CS + CC + CT;
  const cabSlice = (z: number): [number, number][] => {
    const y0 = top(z) - 0.03, h = Math.max(roofY(z), y0 + 0.01), H = h - y0, bw = half(z) * (sport ? 0.85 : 0.9), r = Math.min(0.11, H * 0.45), out: [number, number][] = [];
    const xAt = (y: number) => bw - (y - y0) * 0.36 - Math.max(0, y - y0) ** 2 * 0.14;
    for (let i = 0; i < CS; i++) { const y = y0 + ((H - r) * i) / (CS - 1); out.push([xAt(y), y]); }
    const x0 = xAt(y0 + H - r);
    for (let i = 1; i <= CC; i++) { const a = (i / CC) * Math.PI / 2; out.push([x0 - r * (1 - Math.cos(a)), y0 + H - r + r * Math.sin(a)]); }
    for (let i = 1; i <= CT; i++) { const t = i / CT; out.push([(x0 - r) * (1 - t), h + 0.03 * Math.min(1, H * 2) * (1 - (1 - t) ** 2)]); }
    return out;
  };
  const cab = loft(cz, cabSlice, crow), mid = (k: number) => (cz[k] + cz[k + 1]) / 2, bz = (zF + zR) / 2 + (style === 'sport' ? 0.9 : 0.05);
  const isRail = (row: number) => row >= CS - 1 && row < CS + CC - 1;
  const isB = (k: number, row: number) => row < CS - 1 && Math.abs(mid(k) - bz) < 0.07;
  const isPaint = (k: number, row: number) => isRail(row) || (row >= CS + CC - 1 && mid(k) < zF && mid(k) > zR) || (row < CS - 1 && mid(k) < s.cPillar);
  paint.push(geo(cab.pos.slice(), cells(cab, cz.length, (k, r) => isPaint(k, r))));
  const glass = [geo(cab.pos.slice(), cells(cab, cz.length, (k, r) => !isPaint(k, r) && !isB(k, r)))];
  const trim = [geo(cab.pos.slice(), cells(cab, cz.length, (k, r) => isB(k, r)))];
  // ---- pieces that lie on the side of the body, a hair in front of the paint
  const patch = (z0: number, z1: number, y0: (z: number) => number, y1: (z: number) => number, off: number, nz = 6, ny = 3) => [1, -1].map((sd) => {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let i = 0; i <= nz; i++) for (let j = 0; j <= ny; j++) {
      const z = z0 + ((z1 - z0) * i) / nz, a = y0(z), y = a + ((y1(z) - a) * j) / ny;
      pos.push(sd * (side(z, y) + off), y, z); uv.push(sd > 0 ? 1 - i / nz : i / nz, j / ny);
    }
    for (let i = 0; i < nz; i++) for (let j = 0; j < ny; j++) { const a = i * (ny + 1) + j, b = a + 1, c = a + ny + 1, d = c + 1; if (sd > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d); }
    return geo(pos, idx, uv);
  });
  const k = (v: number) => () => v, sill = s.sill;
  for (const z of [zW - 0.12, bz, s.cPillar + 0.12]) trim.push(...patch(z - 0.007, z + 0.007, k(sill + 0.1), (q) => top(q) - 0.09, 0.004, 1, 8));   // gaps between the doors
  trim.push(...patch(s.wr + s.ra + 0.06, s.wf - s.ra - 0.06, k(sill), k(sill + 0.075), 0.008, 8, 1));                                           // black sill
  trim.push(bx((W - 0.2) * 2, 0.5, (L - 0.2) * 2, 0, sill + 0.27, 0));                                                                              // dark underside: you see it inside the wheel arches
  const fy = (z: number) => top(z) - 0.1, hw = half(L - 0.02), nY = top(L) - 0.09, tY = top(-L) - 0.1, big = style === 'suv' ? 1.3 : 1;
  const thin = style === 'sport' ? 0.07 : 0.12 * big;
  // head lamps wrap round the front corners; tail lamps round the back
  const head = [...patch(L - 0.4, L - 0.005, (z) => fy(z) - thin * (0.5 + 0.5 * ((z - L + 0.4) / 0.4)), fy, 0.007), ...[1, -1].map((d) => bx(0.36, thin, 0.03, d * (hw - 0.2), nY - thin / 2 - 0.01, L + 0.002))];
  // slim tail lamps; on the sports car and the saloon one thin light bar joins them right across the back
  const tl = sport ? 0.06 : 0.095 * big;
  const tail = [...patch(-L + 0.005, -L + 0.36, (z) => fy(z) - (sport ? 0.075 : 0.11 * big), fy, 0.007), ...[1, -1].map((d) => bx(0.34, tl, 0.03, d * (hw - 0.19), tY - 0.025 - tl / 2, -L - 0.002))];
  if (sport || style === 'sedan') tail.push(bx(hw * 2 - 0.36, 0.026, 0.022, 0, tY - 0.03, -L - 0.004));
  // white running lights along the top of each headlamp
  const drl = [1, -1].map((d) => bx(0.38, 0.016, 0.022, d * (hw - 0.2), nY - 0.002, L + 0.008));
  const gH = style === 'suv' ? 0.24 : 0.13;
  trim.push(bx(hw * 1.05, gH, 0.04, 0, nY - 0.09 - gH / 2, L + 0.004), bx(hw * 1.5, 0.1, 0.05, 0, sill + 0.17, L), bx(hw * 1.6, 0.12, 0.05, 0, sill + 0.16, -L));
  const chrome = [bx(hw * 1.08, 0.014, 0.03, 0, nY - 0.085, L + 0.016), bx(0.09, 0.07, 0.02, 0, nY - 0.09 - gH / 2, L + 0.024)];
  for (let i = 1; i < 4; i++) chrome.push(bx(hw * 1.0, 0.009, 0.02, 0, nY - 0.09 - (gH * i) / 4, L + 0.018));
  // exhaust pipes, dark inside: four on the sports car, one on the hatchback, two on the others
  for (const d of style === 'hatch' ? [1] : [1, -1]) for (const px of sport ? [0.5, 0.66] : [0.62]) {
    const r = 0.042, pipe = new THREE.CylinderGeometry(r, r, 0.14, 14), hole = new THREE.CircleGeometry(r * 0.78, 12);
    pipe.rotateX(Math.PI / 2);
    chrome.push(pipe.translate(d * hw * px, sill + 0.09, -L));
    hole.rotateY(Math.PI);
    trim.push(hole.translate(d * hw * px, sill + 0.09, -L - 0.071));
  }
  if (sport) {
    // a diffuser (fins under the back bumper that guide the air out) and a splitter under the nose
    trim.push(bx(hw * 1.25, 0.014, 0.36, 0, sill + 0.03, -L + 0.15), bx(hw * 1.75, 0.022, 0.2, 0, sill + 0.035, L - 0.06));
    for (let i = -2; i <= 2; i++) trim.push(bx(0.014, 0.1, 0.3, i * hw * 0.2, sill + 0.075, -L + 0.12));
  }
  for (const d of [1, -1]) {
    for (const z of [zW - 0.95, bz - 0.75]) { if (z < s.cPillar + 0.2) continue; const y = top(z) - 0.17; chrome.push(bx(0.03, 0.025, 0.17, d * (side(z, y) + 0.018), y, z)); } // door handles
    const mz = zW - 0.32, my = top(mz) + 0.09, mx = half(mz) * 0.93 + 0.09;
    const mir = new THREE.SphereGeometry(1, 12, 8);
    mir.scale(0.1, 0.065, 0.075);
    paint.push(mir.translate(d * mx, my, mz));
    glass.push(bx(0.15, 0.085, 0.01, d * mx, my, mz - 0.062));
    trim.push(bx(0.12, 0.025, 0.05, d * (mx - 0.1), my - 0.045, mz));
  }
  // wipers and an aerial
  for (const x of [-0.42, 0.18]) { const w = new THREE.BoxGeometry(0.5, 0.012, 0.018); w.rotateZ(0.09); trim.push(w.translate(x, top(zW) + 0.035, zW - 0.05)); }
  if (style === 'sport') { trim.push(bx(W * 1.62, 0.025, 0.24, 0, 1.12, -L + 0.2)); for (const d of [1, -1]) trim.push(bx(0.03, 0.24, 0.14, d * 0.55, 1.0, -L + 0.22)); }
  if (style === 'suv') for (const d of [1, -1]) chrome.push(bx(0.035, 0.035, 1.9, d * 0.56, s.roof + 0.045, -0.7));
  const plate = [bx(0.5, 0.115, 0.012, 0, sill + 0.19, L + 0.032), bx(0.5, 0.115, 0.012, 0, tY - 0.2, -L - 0.012, Math.PI)];
  const doors = patch(s.wr + s.ra + 0.07, s.wf - s.ra - 0.07, k(sill + 0.12), (z) => top(z) - 0.11, 0.006, 12, 4);
  const wx = W - 0.115;
  return {
    spec: s, paint: merge(paint), glass: merge(glass), trim: merge(trim), chrome: merge(chrome), head: merge(head), tail: merge(tail), plate: merge(plate), doors: merge(doors), drl: merge(drl),
    wheels: [[wx, s.rw, s.wf, s.rw], [-wx, s.rw, s.wf, s.rw], [wx, s.rw, s.wr, s.rw], [-wx, s.rw, s.wr, s.rw]],
    look: sport ? { cal: 0xc8161d, rim: 0x3b3f45 } : { cal: 0x5a5e64, rim: 0xaab0b8 },
  };
}
const parts: Partial<Record<CarStyle, CarParts>> = {};
export const carParts = (s: CarStyle): CarParts => parts[s] || (parts[s] = build(s));

/** The same colour always gives the same body, so every player sees the same car without sending more data. */
export const styleOf = (col: number): CarStyle => (['sedan', 'hatch', 'suv', 'sedan'] as const)[((col >> 3) ^ (col >> 9) ^ (col >> 17)) & 3];

// ---------- wheels: every wheel in town is one tyre shape and one rim shape, drawn all at once ----------
const MAXW = 420;
const wheelSet = new Set<THREE.Object3D>();
let tyres: THREE.InstancedMesh, rims: THREE.InstancedMesh, rotors: THREE.InstancedMesh, calipers: THREE.InstancedMesh;
const PLAIN: WheelLook = { cal: 0x4a4e54, rim: 0xaab0b8 };
export function initWheels(scene: THREE.Scene): void {
  const V = (x: number, y: number) => new THREE.Vector2(x, y);
  const lathe = (p: THREE.Vector2[], n = 28): THREE.BufferGeometry => { const g = new THREE.LatheGeometry(p, n); g.rotateZ(-Math.PI / 2); g.computeVertexNormals(); return g; };
  // radius 1; the outside of the wheel faces +x
  const tyre = lathe([V(0.68, -0.3), V(0.9, -0.33), V(0.985, -0.26), V(1, -0.1), V(1, 0.1), V(0.985, 0.26), V(0.9, 0.33), V(0.68, 0.3), V(0.62, 0.1), V(0.62, -0.2)]);
  const back = new THREE.CylinderGeometry(0.62, 0.62, 0.05, 24);
  back.rotateZ(Math.PI / 2);
  const rim: THREE.BufferGeometry[] = [lathe([V(0.6, 0.1), V(0.66, 0.29), V(0.71, 0.32), V(0.7, 0.27)])], hub = new THREE.CylinderGeometry(0.14, 0.17, 0.12, 14);
  hub.rotateZ(-Math.PI / 2);
  rim.push(hub.translate(0.24, 0, 0));
  // five wide spokes that get thinner towards the rim and dish inwards (a "concave" wheel)
  for (let k = 0; k < 5; k++) {
    const sp = new THREE.BoxGeometry(0.07, 0.5, 0.17, 1, 4, 1), p = sp.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const f = p.getY(i) / 0.5 + 0.5; // 0 at the hub, 1 at the rim
      p.setXYZ(i, p.getX(i) + 0.235 - 0.07 * f * f, 0.14 + f * 0.5, p.getZ(i) * (1 - 0.45 * f));
    }
    sp.computeVertexNormals();
    sp.rotateX((k * Math.PI * 2) / 5);
    rim.push(sp);
  }
  const disc = new THREE.CylinderGeometry(0.3, 0.3, 0.04, 20);
  disc.rotateZ(Math.PI / 2);
  rim.push(disc.translate(0.03, 0, 0));
  tyres = new THREE.InstancedMesh(merge([tyre, back.translate(-0.05, 0, 0)]), new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.88 }), MAXW);
  rims = new THREE.InstancedMesh(merge(rim), new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.9, roughness: 0.28 }), MAXW);
  // brakes behind the spokes: a metal disc and a caliper. They turn with the steering but don't spin with the wheel.
  const rotor = new THREE.CylinderGeometry(0.56, 0.56, 0.03, 28), hat = new THREE.CylinderGeometry(0.25, 0.25, 0.08, 16), cal = new THREE.BoxGeometry(0.16, 0.2, 0.36);
  rotor.rotateZ(Math.PI / 2);
  hat.rotateZ(Math.PI / 2);
  rotors = new THREE.InstancedMesh(merge([rotor, hat.translate(0.05, 0, 0)]), new THREE.MeshStandardMaterial({ color: 0x77797d, metalness: 0.75, roughness: 0.42 }), MAXW);
  calipers = new THREE.InstancedMesh(merge([cal.translate(0.09, 0.47, 0)]), new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.3, roughness: 0.42 }), MAXW);
  const c = new THREE.Color();
  for (let i = 0; i < MAXW; i++) { rims.setColorAt(i, c.setHex(PLAIN.rim)); calipers.setColorAt(i, c.setHex(PLAIN.cal)); } // makes room for a colour per wheel
  for (const m of [tyres, rims, rotors, calipers]) { m.frustumCulled = false; m.castShadow = m === tyres; m.receiveShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); }
}
export interface WheelInfo { list: number[][]; spin: number; steer: number; wide?: number; cal: THREE.Color; rim: THREE.Color }
export function addWheels(g: THREE.Object3D, list: number[][], wide = 1, look: WheelLook = PLAIN): void {
  g.userData.wheels = { list, spin: 0, steer: 0, wide, cal: new THREE.Color(look.cal), rim: new THREE.Color(look.rim) } as WheelInfo;
  wheelSet.add(g);
}
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), Pv = new THREE.Vector3(), Sv = new THREE.Vector3();
export function wheelsTick(scene: THREE.Scene, eye: THREE.Vector3): void {
  let n = 0;
  for (const g of wheelSet) {
    if (g.parent !== scene) { wheelSet.delete(g); continue; }
    if (!g.visible || g.position.distanceToSquared(eye) > 48400) continue;
    g.updateMatrixWorld();
    const w = g.userData.wheels as WheelInfo;
    const sp = g.userData.spinners as THREE.Object3D[] | undefined; // a bicycle's own spoked wheels
    if (sp) for (const s of sp) { s.rotation.x = w.spin; s.rotation.y = s.userData.front ? w.steer : 0; }
    for (const [x, y, z, r] of w.list) {
      if (n >= MAXW) break;
      const left = x < 0;
      const yaw = (z > 0 ? w.steer : 0) + (left ? Math.PI : 0);
      E.set(left ? -w.spin : w.spin, yaw, 0);
      M.compose(Pv.set(x, y, z), Q.setFromEuler(E), Sv.set(r * (w.wide || 1), r, r)).premultiply(g.matrixWorld);
      tyres.setMatrixAt(n, M);
      rims.setMatrixAt(n, M);
      rims.setColorAt(n, w.rim);
      E.set(0, yaw, 0);
      M.compose(Pv, Q.setFromEuler(E), Sv).premultiply(g.matrixWorld);
      rotors.setMatrixAt(n, M);
      calipers.setMatrixAt(n, M);
      calipers.setColorAt(n++, w.cal);
    }
  }
  tyres.count = rims.count = rotors.count = calipers.count = n;
  if (!n) return;
  for (const m of [tyres, rims, rotors, calipers]) { m.instanceMatrix.updateRange.count = n * 16; m.instanceMatrix.needsUpdate = true; }
  rims.instanceColor!.updateRange.count = calipers.instanceColor!.updateRange.count = n * 3;
  rims.instanceColor!.needsUpdate = calipers.instanceColor!.needsUpdate = true;
}
