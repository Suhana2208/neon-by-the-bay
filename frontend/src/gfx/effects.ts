// Things that fly about: tyre smoke, sparks, dust, exhaust flames, rain, splashes, and the skid marks left on the road.
// Everything lives in a few fixed-size pools drawn in one go, so a big crash costs no more than a small one.

import * as THREE from 'three';
import { rnd } from '../util';

const MAXP = 1200, MAXS = 900, RAIN = 2600;

export function makeEffects(scene: THREE.Scene) {
  // ---------- soft particles ----------
  const pos = new Float32Array(MAXP * 3), col = new Float32Array(MAXP * 4), size = new Float32Array(MAXP);
  const vel = new Float32Array(MAXP * 3), life = new Float32Array(MAXP), span = new Float32Array(MAXP), grow = new Float32Array(MAXP), grav = new Float32Array(MAXP), alpha = new Float32Array(MAXP);
  let at = 0;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('pcol', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('psize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  const pU = { h: { value: 700 }, light: { value: 1 } };
  const pts = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: pU, transparent: true, depthWrite: false,
    vertexShader: 'attribute vec4 pcol;attribute float psize;varying vec4 vC;uniform float h;void main(){vC=pcol;vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_PointSize=min(260.,psize*h/max(.3,-p.z));}',
    fragmentShader: `varying vec4 vC;uniform float light;void main(){vec2 q=gl_PointCoord-.5;float r=length(q)*2.;if(r>1.||vC.a<.004)discard;float a=vC.a*pow(1.-r,1.4);
 float hot=step(1.01,max(vC.r,max(vC.g,vC.b)))*step(vC.b,max(vC.r,vC.g)+step(6.,vC.b)*9.);gl_FragColor=vec4(vC.rgb*mix(light,1.,hot),a);
 #include <tonemapping_fragment>
 #include <encodings_fragment>
}`,
  }));
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  scene.add(pts);
  function put(x: number, y: number, z: number, vx: number, vy: number, vz: number, t: number, s: number, gr: number, gv: number, r: number, gg: number, b: number, a: number) {
    const k = at = (at + 1) % MAXP;
    pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
    vel[k * 3] = vx; vel[k * 3 + 1] = vy; vel[k * 3 + 2] = vz;
    life[k] = span[k] = t; size[k] = s; grow[k] = gr; grav[k] = gv; alpha[k] = a;
    col[k * 4] = r; col[k * 4 + 1] = gg; col[k * 4 + 2] = b;
  }
  const smoke = (x: number, y: number, z: number, k = 1) => put(x + rnd(-0.1, 0.1), y + 0.1, z + rnd(-0.1, 0.1), rnd(-0.5, 0.5), rnd(0.4, 1), rnd(-0.5, 0.5), rnd(0.7, 1.5), 0.5, 2.4, 0, 0.78, 0.78, 0.8, 0.3 * k);
  const dust = (x: number, y: number, z: number) => put(x, y + 0.1, z, rnd(-0.6, 0.6), rnd(0.3, 0.8), rnd(-0.6, 0.6), rnd(0.6, 1.1), 0.4, 1.8, 0, 0.72, 0.6, 0.42, 0.25);
  const fire = (x: number, y: number, z: number, vx = 0, vz = 0) => put(x, y, z, vx + rnd(-0.3, 0.3), rnd(0.2, 1.4), vz + rnd(-0.3, 0.3), rnd(0.12, 0.3), 0.3, 0.6, 0, 5, 1.9, 0.4, 0.8);
  const nitro = (x: number, y: number, z: number, vx: number, vz: number) => put(x, y, z, vx, 0.1, vz, rnd(0.06, 0.13), 0.34, -0.6, 0, 0.7, 2.6, 8, 0.85);
  // driving off the road: [vx, vz] is how the car moves, k 0..1 how hard the wheels throw things up
  function sand(x: number, y: number, z: number, vx: number, vz: number, k: number) {
    for (let i = 0; i < 2; i++) put(x + rnd(-0.15, 0.15), y + 0.06, z + rnd(-0.15, 0.15), -vx * rnd(0.05, 0.3) + rnd(-1, 1), rnd(1.4, 4.6) * k, -vz * rnd(0.05, 0.3) + rnd(-1, 1), rnd(0.4, 0.95), rnd(0.08, 0.2), 0, -9, 0.27, 0.17, 0.08, 1); // grains
    const g = rnd(0.75, 1.3);
    put(x, y + 0.3, z, vx * 0.12 + rnd(-0.8, 0.8), rnd(0.8, 2.4) * k, vz * 0.12 + rnd(-0.8, 0.8), rnd(0.9, 1.9), 0.9, 3.1, 0, 0.36 * g, 0.25 * g, 0.13 * g, 0.75 * k); // the cloud that hangs behind you
  }
  function grass(x: number, y: number, z: number, vx: number, vz: number, k: number) {
    for (let i = 0; i < 2; i++) { const g = rnd(0.7, 1.25); put(x + rnd(-0.15, 0.15), y + 0.05, z + rnd(-0.15, 0.15), -vx * rnd(0, 0.25) + rnd(-1.4, 1.4), rnd(1.5, 4.4) * k, -vz * rnd(0, 0.25) + rnd(-1.4, 1.4), rnd(0.4, 1), rnd(0.09, 0.2), 0, -8, 0.09 * g, 0.2 * g, 0.04 * g, 1); } // cut blades
    if (Math.random() < 0.5) put(x, y + 0.05, z, -vx * 0.15 + rnd(-1, 1), rnd(1.2, 3) * k, -vz * 0.15 + rnd(-1, 1), rnd(0.4, 0.8), rnd(0.12, 0.26), 0, -10, 0.11, 0.065, 0.03, 1); // clods of earth
    else put(x, y + 0.15, z, vx * 0.1, rnd(0.3, 0.8), vz * 0.1, rnd(0.5, 1), 0.5, 2, 0, 0.34, 0.33, 0.2, 0.34 * k);
  }
  /** a sheet of water thrown out to one side (sx, sz), like the wake of a boat */
  function spray(x: number, z: number, sx: number, sz: number, vx: number, vz: number, k: number) {
    for (let i = 0; i < 4; i++) { const o = rnd(1.5, 5.2) * k; put(x + rnd(-0.2, 0.2), 0.12, z + rnd(-0.2, 0.2), sx * o + vx * 0.35, rnd(2, 6.6) * k, sz * o + vz * 0.35, rnd(0.5, 1.15), rnd(0.1, 0.27), 0.08, -11, 1.25, 1.35, 1.45, 1); }
    put(x, 0.25, z, sx * 2.6 * k + vx * 0.4, rnd(2.2, 4.2) * k, sz * 2.6 * k + vz * 0.4, rnd(0.5, 0.95), 0.8, 2.6, -7, 1.05, 1.15, 1.25, 0.7);
  }
  const foam = (x: number, z: number, k = 1) => put(x + rnd(-0.4, 0.4), 0.4, z + rnd(-0.4, 0.4), rnd(-0.3, 0.3), 0, rnd(-0.3, 0.3), rnd(1.4, 2.8), 0.8, 1.2, 0, 1.05, 1.15, 1.2, 0.55 * k);
  /** something big hits the water */
  function splash(x: number, z: number, k = 1) {
    for (let i = 0; i < 46 * k; i++) { const a = rnd(0, 6.3), v = rnd(1, 6) * k; put(x + Math.cos(a) * 1.2, 0.15, z + Math.sin(a) * 1.2, Math.cos(a) * v, rnd(2.5, 9) * k, Math.sin(a) * v, rnd(0.6, 1.4), rnd(0.08, 0.22), 0, -11, 1.5, 1.6, 1.7, 1); }
    for (let i = 0; i < 14 * k; i++) { const a = rnd(0, 6.3); put(x + Math.cos(a), 0.4, z + Math.sin(a), Math.cos(a) * 2.5, rnd(2, 5) * k, Math.sin(a) * 2.5, rnd(0.6, 1.1), 0.9, 2.4, -7, 1.3, 1.4, 1.5, 0.6); foam(x + rnd(-2, 2), z + rnd(-2, 2)); }
  }
  /** bits of glass, trim and metal knocked off in a crash */
  function debris(x: number, y: number, z: number, vx: number, vz: number, n = 26) {
    for (let i = 0; i < n; i++) { const g = i % 3 ? rnd(0.05, 0.2) : rnd(0.7, 1); put(x + rnd(-0.6, 0.6), y + rnd(-0.2, 0.6), z + rnd(-0.6, 0.6), vx * rnd(0.1, 0.9) + rnd(-3.5, 3.5), rnd(2, 9), vz * rnd(0.1, 0.9) + rnd(-3.5, 3.5), rnd(0.9, 1.9), rnd(0.05, 0.16), 0, -13, g, g, g * 1.05, 1); }
  }
  function sparks(x: number, y: number, z: number, n = 14) {
    for (let k = 0; k < n; k++) { const a = rnd(0, 6.3), v = rnd(2, 9); put(x, y, z, Math.cos(a) * v, rnd(1, 7), Math.sin(a) * v, rnd(0.25, 0.7), 0.09, 0, -16, 7, 3.4, 0.9, 1); }
  }
  function boom(x: number, y: number, z: number) {
    for (let k = 0; k < 26; k++) put(x + rnd(-1, 1), y + rnd(0, 1), z + rnd(-1, 1), rnd(-4, 4), rnd(1, 6), rnd(-4, 4), rnd(0.3, 0.8), 1.3, 2.6, 0, 5.5, 2, 0.5, 0.75);
    for (let k = 0; k < 22; k++) put(x + rnd(-1, 1), y + rnd(0.5, 1.5), z + rnd(-1, 1), rnd(-1.6, 1.6), rnd(1, 3.4), rnd(-1.6, 1.6), rnd(1.4, 3), 1.4, 2.8, 0, 0.07, 0.07, 0.075, 0.6);
    sparks(x, y + 0.5, z, 34);
  }
  function money(x: number, y: number, z: number, n = 10) { for (let k = 0; k < n; k++) put(x, y, z, rnd(-3, 3), rnd(2, 6), rnd(-3, 3), rnd(0.6, 1.1), 0.2, 0, -9, 0.35, 1.02, 0.45, 1); }

  // ---------- skid marks ----------
  const sp = new Float32Array(MAXS * 12), sa = new Float32Array(MAXS * 4), si = new Uint16Array(MAXS * 6);
  for (let k = 0; k < MAXS; k++) si.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 1, k * 4 + 3, k * 4 + 2], k * 6);
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3).setUsage(THREE.DynamicDrawUsage));
  sg.setAttribute('sa', new THREE.BufferAttribute(sa, 1).setUsage(THREE.DynamicDrawUsage));
  sg.setIndex(new THREE.BufferAttribute(si, 1));
  const skids = new THREE.Mesh(sg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: 'attribute float sa;varying float vA;void main(){vA=sa;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying float vA;void main(){gl_FragColor=vec4(.012,.012,.014,vA);}',
  }));
  skids.frustumCulled = false;
  skids.renderOrder = 1;
  scene.add(skids);
  let sk = 0;
  const lastSkid = new Map<string, [number, number, number]>();
  /** Draws tyre rubber from where this wheel was last frame to where it is now. */
  function skid(id: string, x: number, y: number, z: number, strength: number) {
    const o = lastSkid.get(id);
    if (strength <= 0) { lastSkid.delete(id); return; }
    if (!o) { lastSkid.set(id, [x, z, y]); return; }
    const dx = x - o[0], dz = z - o[1], L = Math.hypot(dx, dz);
    if (L < 0.35) return;
    if (L < 6) {
      const nx = (-dz / L) * 0.11, nz = (dx / L) * 0.11, k = (sk = (sk + 1) % MAXS) * 12;
      sp.set([o[0] + nx, o[2] + 0.034, o[1] + nz, o[0] - nx, o[2] + 0.034, o[1] - nz, x + nx, y + 0.034, z + nz, x - nx, y + 0.034, z - nz], k);
      sa.fill(Math.min(0.55, strength), sk * 4, sk * 4 + 4);
      sg.attributes.position.needsUpdate = sg.attributes.sa.needsUpdate = true;
    }
    lastSkid.set(id, [x, z, y]);
  }

  // ---------- rain: streaks in a box that travels with the camera ----------
  const rp = new Float32Array(RAIN * 6), re = new Float32Array(RAIN * 2);
  for (let k = 0; k < RAIN; k++) { const x = rnd(0, 40), y = rnd(0, 22), z = rnd(0, 40); rp.set([x, y, z, x, y, z], k * 6); re[k * 2 + 1] = 1; }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
  rg.setAttribute('end', new THREE.BufferAttribute(re, 1));
  const rU = { t: { value: 0 }, eye: { value: new THREE.Vector3() }, a: { value: 0 }, light: { value: 1 } };
  const rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({
    uniforms: rU, transparent: true, depthWrite: false,
    vertexShader: `attribute float end;uniform float t;uniform vec3 eye;varying float vE;void main(){vE=end;vec3 q=position-vec3(t*2.2,t*19.,0.);
 vec3 b=eye-vec3(20.,8.,20.);q=mod(q-b,vec3(40.,22.,40.))+b;q+=vec3(-.05,-.55,0.)*-end;gl_Position=projectionMatrix*viewMatrix*vec4(q,1.);}`,
    fragmentShader: 'varying float vE;uniform float a,light;void main(){gl_FragColor=vec4(vec3(.72,.78,.86)*light,a*(.06+.24*vE));}',
  }));
  rain.frustumCulled = false;
  rain.visible = false;
  rain.renderOrder = 6;
  scene.add(rain);

  function tick(dt: number, cam: THREE.PerspectiveCamera, height: number, light: number, raining: number, dry: boolean) {
    pU.h.value = height / (2 * Math.tan((cam.fov * Math.PI) / 360)) * 1.0;
    pU.light.value = light;
    for (let k = 0; k < MAXP; k++) {
      if (life[k] <= 0) continue;
      life[k] -= dt;
      const j = k * 3;
      vel[j + 1] += grav[k] * dt;
      pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
      if (grav[k] && pos[j + 1] < 0.04) { pos[j + 1] = 0.04; vel[j + 1] *= -0.35; }
      size[k] = Math.max(0, size[k] + grow[k] * dt);
      col[k * 4 + 3] = life[k] > 0 ? alpha[k] * Math.min(1, (life[k] / span[k]) * 1.6) : 0;
    }
    g.attributes.position.needsUpdate = g.attributes.pcol.needsUpdate = g.attributes.psize.needsUpdate = true;
    rain.visible = raining > 0.02 && !dry;
    if (rain.visible) {
      rU.t.value += dt; rU.eye.value.copy(cam.position); rU.a.value = raining; rU.light.value = Math.max(0.25, light);
      for (let k = 0; k < raining * 5; k++) { const a = rnd(0, 6.3), r = rnd(2, 15); put(cam.position.x + Math.cos(a) * r, 0.06, cam.position.z + Math.sin(a) * r, 0, rnd(0.5, 1.2), 0, 0.16, 0.1, 0.5, 0, 0.7, 0.76, 0.84, 0.3); } // splashes
    }
  }
  return { smoke, dust, sand, grass, spray, foam, splash, debris, fire, nitro, sparks, boom, money, skid, tick };
}
