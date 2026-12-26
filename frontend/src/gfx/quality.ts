// How much detail this device can draw smoothly. The game starts at a level that suits the graphics chip,
// then watches the real frame times: it steps down quickly when they are too long and back up carefully.

export interface Level {
  /** most pixels drawn, in millions, and the most per page pixel */
  mp: number; pr: number;
  /** 2 = everything, 1 = no contact shadows, reflections or sun rays, 0 = straight to the screen (phones) */
  post: number;
  /** edge smoothing samples */
  aa: number;
  /** shadow picture: size in pixels, and how many metres it reaches */
  shadow: number; reach: number;
  /** how far you can see (1 = all the way) */
  far: number;
  /** draw the shadows only every second frame */
  half?: boolean;
}
// A computer never changes between post 1 and 0 (or a phone between 0 and 1): that would rebuild every shader and freeze the game.
const PC: Level[] = [
  { mp: 3.6, pr: 1.75, post: 2, aa: 4, shadow: 2048, reach: 60, far: 1 },
  { mp: 2.1, pr: 1.5, post: 2, aa: 4, shadow: 2048, reach: 60, far: 1 },
  { mp: 1.5, pr: 1.25, post: 1, aa: 4, shadow: 2048, reach: 60, far: 0.9 },
  { mp: 1.1, pr: 1.25, post: 1, aa: 4, shadow: 1024, reach: 42, far: 0.75 },
  { mp: 0.8, pr: 1, post: 1, aa: 2, shadow: 1024, reach: 42, far: 0.6 },
  { mp: 0.55, pr: 1, post: 1, aa: 2, shadow: 1024, reach: 36, far: 0.5, half: true },
];
const PHONE: Level[] = [
  { mp: 0.9, pr: 1.5, post: 0, aa: 0, shadow: 1024, reach: 42, far: 0.75 },
  { mp: 0.6, pr: 1.25, post: 0, aa: 0, shadow: 1024, reach: 36, far: 0.55 },
  { mp: 0.45, pr: 1, post: 0, aa: 0, shadow: 1024, reach: 32, far: 0.45, half: true },
  { mp: 0.3, pr: 1, post: 0, aa: 0, shadow: 512, reach: 24, far: 0.36, half: true },
];
const KEY = 'neon-bay-quality-';

/** Small graphics chips: the ones built into laptop processors and phones. */
export const isWeak = (gl: WebGLRenderingContext, phone: boolean): boolean => {
  if (phone) return true;
  const e = gl.getExtension('WEBGL_debug_renderer_info');
  const n = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return /intel(?!.*\barc\b)|radeon(\(tm\))? (vega|graphics)|mali|adreno|powervr|swiftshader|basic render|llvmpipe/i.test(n);
};

export function makeQuality(phone: boolean, weak: boolean, apply: (l: Level) => void) {
  const L = phone ? PHONE : PC;
  let k = phone ? 1 : weak ? 3 : 1, auto = true, top = 0;
  try { const s = localStorage.getItem(KEY + L.length); if (s !== null && L[+s]) k = +s; } catch { /* private window */ }
  const T: number[] = [];
  let sum = 0, wait = 2, good = 0, sinceUp = 99, before = 0, noGain = 0;
  const go = (n: number) => {
    k = Math.max(0, Math.min(L.length - 1, n));
    T.length = 0; sum = 0; wait = 0.7; good = 0;
    apply(L[k]);
    try { localStorage.setItem(KEY + L.length, String(k)); } catch { /* fine */ }
  };
  return {
    get level() { return L[k]; }, get index() { return k; }, get count() { return L.length; },
    get auto() { return auto; }, set auto(v: boolean) { auto = v; },
    start() { apply(L[k]); },
    set(n: number) { auto = false; go(n); },
    /** dt: how long the last frame really took, in seconds */
    tick(dt: number) {
      if (!auto) return;
      if ((wait -= dt) > 0) return;
      T.push(dt); sum += dt; sinceUp += dt;
      if (sum < 1.2 || T.length < 12) return;
      const m = T.sort((a, b) => a - b)[T.length >> 1] * 1000; // the middle value: one hiccup doesn't count
      T.length = 0; sum = 0;
      if (m > 20) {
        good = 0;
        // lower detail twice and nothing got faster: the screen itself is limited (battery saver), so give the detail back
        noGain = before && Math.abs(m - before) < before * 0.05 ? noGain + 1 : 0;
        before = m;
        if (noGain >= 2) { auto = false; go(k - 2); return; }
        if (sinceUp < 15) top = Math.max(top, k + 1); // that step up was too much: don't try it again
        if (k < L.length - 1) go(k + (m > 36 && k < L.length - 2 ? 2 : 1));
      } else {
        before = 0; noGain = 0;
        good = m < 17.6 ? good + 1 : 0;
        if (good >= 8 && k > top) { sinceUp = 0; go(k - 1); }
      }
    },
  };
}
