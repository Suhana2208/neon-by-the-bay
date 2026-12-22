// All the sound in the game, made with maths by the browser (Web Audio): nothing is downloaded.
// Sound effects, engines (each kind of vehicle has its own), the police siren and three radio stations.
// The music can be switched off on its own (🎵 button or N): engines, crashes and voices keep playing.

import { pick } from '../util';

interface Loop {
  o: OscillatorNode;
  fl: BiquadFilterNode;
  g: GainNode;
}

/** The sound system. ctx is empty until the player first clicks (browsers only allow sound after a click). */
export const A = {
  ctx: null as AudioContext | null,
  /** sound on/off (M key) */
  on: true,
  /** background music on/off (🎵 button or N key); remembered for next time */
  mus: (() => { try { return localStorage.getItem('neon-bay-music') !== 'off'; } catch { return true; } })(),
  /** which radio station is playing (0 = off) */
  st: 1,
  step: 0,
  next: 0,
  master: null as unknown as GainNode,
  radio: null as unknown as GainNode,
  noise: null as unknown as AudioBuffer,
  /** your engine, and the engine of the nearest car, bus or bike going past */
  me: null as unknown as EngineVoice,
  near: null as unknown as EngineVoice,
  /** the police siren: always running, just turned up and down */
  sir: null as unknown as Loop,
  /** squealing tyres, rain and tyre noise on the road: noise that is always running, turned up and down */
  loops: null as null | ((skid: number, rain: number, road?: number) => void),
  /** the ground under the car: hissing sand, swishing grass, rushing water (how low or high it sounds, how loud) */
  ground: null as null | ((freq: number, level: number) => void),
  /** slow motion: everything sounds as if under water while this is on */
  slow: null as null | ((on: boolean) => void),
  /** sounds that stay clear in slow motion */
  film: null as unknown as GainNode,
  skidV: 0,
  rainV: 0,
};

export interface Station {
  name: string;
  bpm: number;
  /** the chord root for each of the 4 bars (MIDI note numbers) */
  root: number[];
  /** the chord shape for each bar */
  q: number[][];
  /** on which of the 16 steps each drum plays */
  kick: number[];
  snare: number[];
  hat: number[];
  bass: number[];
  lead: 'arp' | 'stab' | 'melody';
  pad: OscillatorType;
}

export const STATIONS: (Station | null)[] = [
  null,
  { name: 'Sunset 88.3', bpm: 100, root: [57, 53, 48, 55], q: [[0, 3, 7], [0, 4, 7], [0, 4, 7], [0, 4, 7]], kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14], bass: [0, 2, 4, 6, 8, 10, 12, 14], lead: 'arp', pad: 'sawtooth' },
  { name: 'Bay Bounce 101.7', bpm: 88, root: [50, 46, 43, 45], q: [[0, 3, 7], [0, 4, 7], [0, 3, 7], [0, 4, 7]], kick: [0, 3, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14, 15], bass: [0, 3, 10], lead: 'stab', pad: 'square' },
  { name: 'Low Tide 94.1', bpm: 74, root: [53, 52, 50, 48], q: [[0, 4, 7, 11], [0, 3, 7, 10], [0, 3, 7, 10], [0, 4, 7, 11]], kick: [0, 9], snare: [4, 12], hat: [0, 4, 8, 12], bass: [0, 8], lead: 'melody', pad: 'triangle' },
];

/** MIDI note number -> frequency in Hz (69 is the A at 440 Hz). */
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** Starts the sound system. Called on the first click or key press. */
export function audioInit(): void {
  if (A.ctx) return;
  try {
    const W = window as unknown as { AudioContext: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const c = new (W.AudioContext || W.webkitAudioContext!)();
    A.ctx = c;
    A.master = c.createGain();
    A.master.gain.value = 0.6;
    // a limiter at the end: many loud sounds at once (a pile-up) get squeezed instead of crackling
    const lim = c.createDynamicsCompressor();
    lim.threshold.value = -8;
    lim.knee.value = 6;
    lim.ratio.value = 10;
    lim.attack.value = 0.003;
    lim.release.value = 0.2;
    const muf = c.createBiquadFilter();
    muf.type = 'lowpass';
    muf.frequency.value = 20000;
    A.master.connect(muf);
    muf.connect(lim);
    A.film = c.createGain();
    A.film.gain.value = 0.6;
    A.film.connect(lim);
    A.slow = (on) => { muf.frequency.cancelScheduledValues(c.currentTime); muf.frequency.setTargetAtTime(on ? 420 : 20000, c.currentTime, on ? 0.05 : 0.25); };
    lim.connect(c.destination);
    A.radio = c.createGain();
    A.radio.gain.value = 0;
    A.radio.connect(A.master);
    // one second of random noise, used for drums, crashes and gunshots
    const nb = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    A.noise = nb;
    const loop = (type: OscillatorType, f: number): Loop => {
      const o = c.createOscillator(), fl = c.createBiquadFilter(), g = c.createGain();
      o.type = type;
      fl.type = 'lowpass';
      fl.frequency.value = f;
      g.gain.value = 0;
      o.connect(fl);
      fl.connect(g);
      g.connect(A.master);
      o.start();
      return { o, fl, g };
    };
    A.me = engineVoice(c, true);
    A.near = engineVoice(c);
    A.sir = loop('square', 2200);
    const noisy = (type: BiquadFilterType, f: number, q: number) => {
      const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
      s.buffer = nb;
      s.loop = true;
      fl.type = type;
      fl.frequency.value = f;
      fl.Q.value = q;
      g.gain.value = 0;
      s.connect(fl);
      fl.connect(g);
      g.connect(A.master);
      s.start();
      return g;
    };
    const sq = noisy('bandpass', 1150, 9), ra = noisy('lowpass', 2600, 0.3), rd = noisy('lowpass', 620, 0.7);
    A.loops = (skid, rain, road = 0) => {
      const t = c.currentTime;
      sq.gain.setTargetAtTime(skid * 0.55, t, 0.06);
      ra.gain.setTargetAtTime(rain * 0.075, t, 0.3);
      rd.gain.setTargetAtTime(road * 0.12, t, 0.15);
    };
    const gs = c.createBufferSource(), gf = c.createBiquadFilter(), gg = c.createGain();
    gs.buffer = nb;
    gs.loop = true;
    gf.type = 'bandpass';
    gf.Q.value = 0.5;
    gg.gain.value = 0;
    gs.connect(gf);
    gf.connect(gg);
    gg.connect(A.master);
    gs.start();
    A.ground = (freq, level) => { gf.frequency.setTargetAtTime(freq, c.currentTime, 0.1); gg.gain.setTargetAtTime(level, c.currentTime, 0.12); };
    A.next = c.currentTime + 0.1;
    setInterval(sched, 25);
  } catch {
    A.ctx = null;
  }
}

/** A soft "saturation" curve: loud sound gets rounded off instead of clipping, which also adds grit to engines. */
function softClip(k: number): Float32Array<ArrayBuffer> {
  const n = 512, a = new Float32Array(n), d = Math.tanh(k);
  for (let i = 0; i < n; i++) a[i] = Math.tanh(k * ((i / (n - 1)) * 2 - 1)) / d;
  return a;
}

// ---------- engines ----------
// An engine is a deep buzzing note (the cylinders firing) plus a note an octave lower (rumble) plus rushing noise
// (air and exhaust), all through a filter that opens up as the engine revs. Each kind of vehicle has its own range:
// a bus or truck is slow and deep, a sports car high and sharp, a motorbike a thin high buzz.
interface EngSpec { idle: number; top: number; gears: number; sub: number; roar: number; bright: number; vol: number; wave: OscillatorType; pop: number }
const ENG: Record<string, EngSpec> = {
  car: { idle: 27, top: 140, gears: 5, sub: 0.55, roar: 0.35, bright: 1, vol: 1, wave: 'sawtooth', pop: 0 },
  sport: { idle: 36, top: 205, gears: 6, sub: 0.4, roar: 0.55, bright: 1.45, vol: 1.15, wave: 'sawtooth', pop: 1 },
  truck: { idle: 19, top: 74, gears: 8, sub: 1, roar: 0.6, bright: 0.6, vol: 1.2, wave: 'sawtooth', pop: 0 },
  bus: { idle: 17, top: 64, gears: 6, sub: 1, roar: 0.5, bright: 0.55, vol: 1.2, wave: 'sawtooth', pop: 0 },
  moto: { idle: 44, top: 270, gears: 5, sub: 0.25, roar: 0.45, bright: 1.9, vol: 0.85, wave: 'square', pop: 1 },
};
/** the engine sound for a vehicle type (bicycles have none) */
export const engOf = (t: string): string => (ENG[t] ? t : 'car');

/** Which gear the engine is in at this speed and how high it revs in it: [gear, rpm 0..1].
 *  Low gears are short, high gears long, and the revs drop each time it changes up. */
export function gearRpm(t: string, speed: number, max: number): [number, number] {
  const e = ENG[engOf(t)], n = e.gears, s = Math.min(1.05, Math.abs(speed) / max), edge = (g: number) => (g / n) ** 1.35;
  let g = 0;
  while (g < n - 1 && s > edge(g + 1)) g++;
  const f = Math.min(1.1, (s - edge(g)) / (edge(g + 1) - edge(g)));
  return [g, g ? 0.36 + 0.6 * f : 0.07 + 0.88 * f];
}

export interface EngineVoice {
  /** t: vehicle type, rpm 0..1, load 0..1 (how hard the throttle is pressed), level: loudness (0 = silent),
   *  pan: -1 left .. 1 right, pitch: extra pitch (a car coming towards you sounds higher), gear: to hear gear changes */
  set(t: string, rpm: number, load: number, level: number, pan?: number, pitch?: number, gear?: number): void;
}
function engineVoice(c: AudioContext, mine = false): EngineVoice {
  const o1 = c.createOscillator(), o2 = c.createOscillator(), n = c.createBufferSource();
  const g1 = c.createGain(), g2 = c.createGain(), gn = c.createGain(), bp = c.createBiquadFilter(), lp = c.createBiquadFilter(), sh = c.createWaveShaper(), out = c.createGain();
  const pn = 'createStereoPanner' in c ? c.createStereoPanner() : null;
  o2.type = 'square';
  n.buffer = A.noise;
  n.loop = true;
  bp.type = 'bandpass';
  bp.Q.value = 1.2;
  lp.type = 'lowpass';
  lp.Q.value = 3; // a little resonance gives the growl
  sh.curve = softClip(2.2);
  g1.gain.value = 0.55;
  out.gain.value = 0;
  o1.connect(g1);
  o2.connect(g2);
  n.connect(bp);
  bp.connect(gn);
  for (const x of [g1, g2, gn]) x.connect(lp);
  lp.connect(sh);
  sh.connect(out);
  if (pn) { out.connect(pn); pn.connect(A.master); } else out.connect(A.master);
  o1.start();
  o2.start();
  n.start();
  let kind = '', lastG = 0, dipT = 0, silent = true;
  return {
    set(t, rpm, load, level, pan = 0, pitch = 1, gear = 0) {
      const now = c.currentTime;
      // a bad number would stop the sound system with an error, so anything odd counts as "nothing"
      if (!(rpm >= 0)) rpm = 0;
      if (!(load >= 0)) load = 0;
      if (!(pitch > 0)) pitch = 1;
      if (!(pan >= -1 && pan <= 1)) pan = 0;
      if (!(level > 0)) {
        if (!silent) out.gain.setTargetAtTime(0, now, 0.08);
        silent = true;
        lastG = 0;
        return;
      }
      silent = false;
      const e = ENG[engOf(t)];
      if (t !== kind) { kind = t; o1.type = e.wave; lastG = gear; }
      if (gear > lastG) { dipT = now + 0.11; if (mine && e.pop && load > 0.5) play((q) => { hiss(q + 0.03, 0.06, 0.22, 'lowpass', 700); tone(85, q + 0.03, 0.06, 'square', 0.05); }); } // changing up: a short dip (and a crackle from sporty exhausts)
      lastG = gear;
      const f = (e.idle + (e.top - e.idle) * rpm) * pitch, dip = now < dipT;
      o1.frequency.setTargetAtTime(f, now, 0.045);
      o2.frequency.setTargetAtTime(f / 2, now, 0.045);
      bp.frequency.setTargetAtTime(300 + f * 3.5, now, 0.05);
      lp.frequency.setTargetAtTime((350 + rpm * 2300 * e.bright) * (0.6 + 0.4 * load), now, 0.05); // never below ~300 Hz, so small speakers still play it
      g2.gain.setTargetAtTime(0.5 * e.sub, now, 0.05);
      gn.gain.setTargetAtTime(e.roar * (0.2 + 0.8 * load), now, 0.05);
      out.gain.setTargetAtTime(level * e.vol * (0.45 + 0.45 * rpm) * (0.65 + 0.35 * load) * (dip ? 0.4 : 1), now, dip ? 0.015 : 0.05);
      if (pn) pn.pan.setTargetAtTime(pan, now, 0.06);
    },
  };
}

/** A single beep: frequency f at time t for dur seconds (slide = glide to this frequency). */
function tone(f: number, t: number, dur: number, type: OscillatorType, vol: number, dest?: AudioNode | null, slide?: number): void {
  const c = A.ctx!, o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(dest || A.master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

/** A burst of filtered noise (drums, crashes, gunshots). */
function hiss(t: number, dur: number, vol: number, ft: BiquadFilterType, freq: number, dest?: AudioNode | null): void {
  const c = A.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = A.noise;
  f.type = ft;
  f.frequency.value = freq;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f);
  f.connect(g);
  g.connect(dest || A.master);
  s.start(t, Math.random() * 0.5);
  s.stop(t + dur + 0.05);
}

const play = (f: (t: number) => void) => {
  if (A.ctx) f(A.ctx.currentTime);
};

/** Sound effects. */
export const sfx = {
  coin: () => play((t) => { tone(988, t, 0.08, 'square', 0.07); tone(1319, t + 0.07, 0.2, 'square', 0.07); }),
  pay: () => play((t) => [784, 988, 1175, 1568].forEach((f, i) => tone(f, t + i * 0.09, 0.3, 'square', 0.07))),
  // a crash: a deep thump, crunching and tearing metal, panels ringing, and on a big hit breaking glass and bits falling
  crash: (k: number) => play((t) => {
    k = Math.min(1.2, k);
    tone(95, t, 0.35, 'sine', 0.55 * k, null, 32);
    hiss(t, 0.45, 0.42 * k, 'lowpass', 1100);
    for (let i = 0; i < 4; i++) hiss(t + 0.015 + i * 0.035 + Math.random() * 0.02, 0.07, 0.28 * k, 'bandpass', 1400 + Math.random() * 2600);
    for (const f of [415, 587, 932]) tone(f * (0.95 + Math.random() * 0.1), t + 0.01, 0.5 + Math.random() * 0.3, 'triangle', 0.035 * k);
    if (k > 0.55) for (let i = 0; i < 9; i++) hiss(t + 0.04 + Math.random() * 0.45, 0.04, 0.15 * k, 'highpass', 5000 + Math.random() * 3000);
    hiss(t + 0.18 + Math.random() * 0.1, 0.25, 0.12 * k, 'bandpass', 600);
  }),
  // the "pssssh" of a bus or truck's air brakes when it stops
  airbrake: () => play((t) => { tone(1300, t, 0.02, 'square', 0.03); hiss(t + 0.02, 0.9, 0.2, 'highpass', 2600); hiss(t + 0.02, 0.5, 0.1, 'bandpass', 4300); }),
  boom: () => play((t) => { hiss(t, 1.4, 0.6, 'lowpass', 500); tone(70, t, 0.9, 'sine', 0.5, null, 25); }),
  alert: () => play((t) => { tone(440, t, 0.15, 'sawtooth', 0.06); tone(330, t + 0.15, 0.28, 'sawtooth', 0.06); }),
  bust: () => play((t) => [392, 311, 233].forEach((f, i) => tone(f, t + i * 0.3, i < 2 ? 0.3 : 0.7, 'sawtooth', 0.08))),
  door: () => play((t) => { hiss(t, 0.07, 0.25, 'bandpass', 1200); tone(180, t + 0.05, 0.08, 'square', 0.05); }),
  // every vehicle has its own horn: a deep blast on a bus or truck, a short beep on a motorbike, a bell on a bicycle
  horn: (kind = 'car') => play((t) => {
    if (kind === 'bike') { for (const k of [0, 0.16]) { tone(2350, t + k, 0.25, 'triangle', 0.07); tone(3520, t + k, 0.18, 'sine', 0.03); } return; }
    const big = kind === 'truck' || kind === 'bus', d = big ? 0.75 : kind === 'moto' ? 0.25 : 0.4;
    for (const f of big ? [196, 247] : kind === 'moto' ? [520, 620] : [370, 466]) tone(f, t, d, big ? 'sawtooth' : 'square', big ? 0.08 : 0.06);
  }),
  till: () => play((t) => { tone(1568, t, 0.08, 'square', 0.06); tone(2093, t + 0.08, 0.3, 'square', 0.06); hiss(t + 0.02, 0.12, 0.08, 'highpass', 5000); }),
  shot: (id: string, vol = 1) => play((t) => {
    const big = id === 'shotgun', small = id === 'smg';
    hiss(t, big ? 0.4 : small ? 0.08 : 0.14, (big ? 0.7 : small ? 0.35 : 0.5) * vol, 'lowpass', big ? 1100 : small ? 3200 : 2400);
    tone(big ? 90 : small ? 220 : 150, t, big ? 0.25 : 0.1, 'square', (big ? 0.25 : 0.15) * vol, null, big ? 35 : 60);
  }),
  reload: () => play((t) => { tone(900, t, 0.04, 'square', 0.05); hiss(t + 0.03, 0.05, 0.15, 'highpass', 3000); tone(600, t + 0.35, 0.05, 'square', 0.06); hiss(t + 0.38, 0.06, 0.2, 'highpass', 2500); }),
  whoosh: () => play((t) => hiss(t, 0.28, 0.22, 'bandpass', 700)),
  thunder: () => play((t) => { hiss(t, 2.6, 0.5, 'lowpass', 190); hiss(t + 0.35, 2, 0.3, 'lowpass', 120); }),
  click: () => play((t) => tone(1800, t, 0.03, 'square', 0.05)),
  pickup: () => play((t) => [523, 784, 1047].forEach((f, i) => tone(f, t + i * 0.06, 0.15, 'square', 0.06))),
  hurt: () => play((t) => { tone(220, t, 0.15, 'sawtooth', 0.08, null, 120); hiss(t, 0.08, 0.15, 'lowpass', 800); }),
  // police "whoop whoop"
  whoop: () => play((t) => { for (let k = 0; k < 2; k++) { tone(450, t + k * 0.6, 0.3, 'square', 0.07, null, 1300); tone(1300, t + k * 0.6 + 0.3, 0.28, 'square', 0.07, null, 450); } }),
  // eating and drinking: a wet slurp (ice cream, drinks), a crunchy bite, a gulp
  slurp: () => play((t) => { for (let k = 0; k < 3; k++) hiss(t + k * 0.09, 0.12, 0.22, 'bandpass', 900 + k * 500); tone(520, t, 0.32, 'sine', 0.05, null, 260); }),
  crunch: () => play((t) => { for (let k = 0; k < 4; k++) hiss(t + k * 0.05, 0.05, 0.3, 'highpass', 2500 + Math.random() * 2500); }),
  gulp: () => play((t) => { tone(300, t, 0.12, 'sine', 0.2, null, 140); tone(260, t + 0.2, 0.12, 'sine', 0.18, null, 120); }),
  // a bullet flying just past you, and one that hits you
  whiz: () => play((t) => { tone(2600, t, 0.16, 'sawtooth', 0.04, null, 700); hiss(t, 0.14, 0.18, 'bandpass', 3500); }),
  thud: () => play((t) => { tone(95, t, 0.18, 'sine', 0.5, null, 45); hiss(t, 0.1, 0.4, 'lowpass', 600); }),
  // your car is sent flying: rising wind, a metal crunch, a deep slow boom
  flung: () => play((t) => { hiss(t, 1.1, 0.35, 'bandpass', 500); tone(180, t, 0.9, 'sawtooth', 0.06, null, 900); hiss(t + 0.02, 0.5, 0.5, 'lowpass', 1500); tone(55, t, 1.4, 'sine', 0.55, null, 28); for (let k = 0; k < 5; k++) hiss(t + 0.03 + k * 0.04, 0.08, 0.3, 'highpass', 3000); }),
  // knocked out: a heavy hit, then a falling tone like everything slowing down
  knocked: () => play((t) => { tone(60, t, 1.2, 'sine', 0.6, null, 22); hiss(t, 0.9, 0.5, 'lowpass', 400); tone(660, t + 0.1, 1.3, 'triangle', 0.08, null, 110); tone(880, t + 0.2, 1.1, 'sine', 0.04, null, 140); }),
  // into the sea at speed: a slap, then water falling back
  splash: (k = 1) => play((t) => { tone(80, t, 0.3, 'sine', 0.4 * k, null, 35); hiss(t, 0.5, 0.5 * k, 'lowpass', 1500); hiss(t + 0.06, 1.3, 0.28 * k, 'bandpass', 2600); hiss(t + 0.25, 1.5, 0.16 * k, 'highpass', 4200); }),
  wade: () => play((t) => { hiss(t, 0.28, 0.1, 'bandpass', 900 + Math.random() * 700); }),
  // a car sent flying in slow motion: one huge stretched-out hit, a deep note sinking away, wind, and a slow heartbeat
  slowmo: () => play((t) => {
    const f = A.film;
    tone(110, t, 2.6, 'sine', 0.6, f, 24);
    tone(55, t, 3.2, 'triangle', 0.3, f, 30);
    hiss(t, 1.6, 0.5, 'lowpass', 420, f);
    for (let i = 0; i < 12; i++) hiss(t + 0.05 + i * 0.09 + Math.random() * 0.05, 0.3, 0.1, 'bandpass', 2200 + Math.random() * 3200, f); // glass, slowly
    hiss(t + 0.35, 0.9, 0.16, 'bandpass', 480, f);
    hiss(t + 1.1, 0.95, 0.2, 'bandpass', 330, f);
    for (const b of [0.95, 1.85, 2.7]) { tone(58, t + b, 0.2, 'sine', 0.55, f, 38); tone(52, t + b + 0.22, 0.22, 'sine', 0.4, f, 34); }
  }),
  // and when it comes down
  slam: () => play((t) => {
    const f = A.film;
    tone(75, t, 1.1, 'sine', 0.8, f, 22);
    hiss(t, 0.8, 0.6, 'lowpass', 700, f);
    for (let i = 0; i < 7; i++) hiss(t + i * 0.05 + Math.random() * 0.03, 0.12, 0.26, 'bandpass', 900 + Math.random() * 2800, f);
    for (const q of [233, 349, 523]) tone(q, t + 0.02, 1, 'triangle', 0.04, f);
  }),
  jump: () => play((t) => { hiss(t, 0.08, 0.12, 'lowpass', 900); tone(240, t, 0.12, 'sine', 0.06, null, 420); }),
  land: () => play((t) => { hiss(t, 0.09, 0.2, 'lowpass', 500); }),
  rung: () => play((t) => { tone(1240 + Math.random() * 200, t, 0.09, 'triangle', 0.04); hiss(t, 0.03, 0.1, 'highpass', 4000); }),
  cash: () => play((t) => { [1319, 1760, 2093].forEach((f, i) => tone(f, t + i * 0.05, 0.12, 'square', 0.05)); hiss(t, 0.06, 0.08, 'highpass', 6000); }),
};

/** A real voice, using the browser's built-in text-to-speech. */
export function speak(text: string): void {
  if (!A.on || !window.speechSynthesis) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    u.pitch = 0.7;
    speechSynthesis.speak(u);
  } catch {
    /* some browsers have no voices */
  }
}

/** The radio: plans the next few beats of music ahead of time, 40 times a second. */
function sched(): void {
  const c = A.ctx!, s = STATIONS[A.st];
  if (!s || !A.mus || c.state !== 'running') { // music off: nothing is played at all (and it costs nothing)
    A.next = c.currentTime + 0.05;
    return;
  }
  const sp = 60 / s.bpm / 4, d = A.radio; // sp = length of one 16th note
  if (A.next < c.currentTime) A.next = c.currentTime + 0.05;
  while (A.next < c.currentTime + 0.12) {
    const t = A.next, i = A.step % 16, bar = (A.step >> 4) % 4, r = s.root[bar], q = s.q[bar];
    if (s.kick.includes(i)) tone(150, t, 0.28, 'sine', 0.55, d, 45);
    if (s.snare.includes(i)) hiss(t, 0.16, 0.28, 'highpass', 1500, d);
    if (s.hat.includes(i)) hiss(t, 0.04, 0.1, 'highpass', 7000, d);
    if (s.bass.includes(i)) tone(hz(r - 12), t, sp * (s.bass.length < 4 ? 6 : 1.8), s.pad === 'triangle' ? 'triangle' : 'sawtooth', 0.15, d);
    if (i === 0) for (const n of q) tone(hz(r + 12 + n), t, sp * 15, s.pad, 0.03, d);
    if (s.lead === 'arp') tone(hz(r + 24 + q[i % 3]), t, sp * 0.9, 'square', 0.03, d);
    else if (s.lead === 'stab' && (i === 6 || i === 14)) for (const n of q) tone(hz(r + 12 + n), t, sp * 0.8, 'square', 0.03, d);
    else if (s.lead === 'melody' && i % 4 === 2 && Math.random() < 0.6) tone(hz(r + 24 + pick([0, 2, 4, 7, 9])), t, sp * 3, 'triangle', 0.06, d);
    A.next += sp;
    A.step++;
  }
}
