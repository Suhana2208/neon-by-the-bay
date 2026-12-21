// All the sound in the game, made with maths by the browser (Web Audio): nothing is downloaded.
// Sound effects, the car engine, the police siren and three radio stations.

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
  /** background music on/off (N key) */
  mus: true,
  /** which radio station is playing (0 = off) */
  st: 1,
  step: 0,
  next: 0,
  master: null as unknown as GainNode,
  radio: null as unknown as GainNode,
  noise: null as unknown as AudioBuffer,
  /** the car engine and the police siren: always running, just turned up and down */
  eng: null as unknown as Loop,
  sir: null as unknown as Loop,
  /** squealing tyres and rain: noise that is always running, turned up and down */
  loops: null as null | ((skid: number, rain: number) => void),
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
    A.master.gain.value = 0.8;
    A.master.connect(c.destination);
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
    A.eng = loop('sawtooth', 400);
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
    const sq = noisy('bandpass', 1150, 9), ra = noisy('lowpass', 2600, 0.3);
    A.loops = (skid, rain) => { sq.gain.setTargetAtTime(skid * 0.55, c.currentTime, 0.06); ra.gain.setTargetAtTime(rain * 0.075, c.currentTime, 0.3); };
    A.next = c.currentTime + 0.1;
    setInterval(sched, 25);
  } catch {
    A.ctx = null;
  }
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
  crash: (k: number) => play((t) => { hiss(t, 0.35, 0.3 * k, 'lowpass', 900); tone(110, t, 0.25, 'sine', 0.35 * k, null, 40); }),
  boom: () => play((t) => { hiss(t, 1.4, 0.6, 'lowpass', 500); tone(70, t, 0.9, 'sine', 0.5, null, 25); }),
  alert: () => play((t) => { tone(440, t, 0.15, 'sawtooth', 0.06); tone(330, t + 0.15, 0.28, 'sawtooth', 0.06); }),
  bust: () => play((t) => [392, 311, 233].forEach((f, i) => tone(f, t + i * 0.3, i < 2 ? 0.3 : 0.7, 'sawtooth', 0.08))),
  door: () => play((t) => { hiss(t, 0.07, 0.25, 'bandpass', 1200); tone(180, t + 0.05, 0.08, 'square', 0.05); }),
  horn: () => play((t) => { tone(370, t, 0.4, 'square', 0.06); tone(466, t, 0.4, 'square', 0.06); }),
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
  if (!s || c.state !== 'running') {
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
