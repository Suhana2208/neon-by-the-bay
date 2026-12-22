// Voice chat: players in the same room can talk to each other.
//
// The voice goes straight from one browser to the other (WebRTC). Our server, or the public
// message server, only passes on the short "handshake" that lets two browsers find each other.
// Everyone hears everyone in the room; your microphone is off until you press the 🎤 button.
//
// Some networks (strict office or school Wi-Fi) block direct connections; then voice stays silent
// for that player while the rest of the game keeps working.
//
// Loud and clear: your microphone goes through a compressor before it is sent (quiet words are lifted, loud ones
// held back, so everyone hears you at a steady, strong level), and while someone is talking the game turns its own
// music and noise down (see level()).

import type { Room } from './room';

const ICE: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
const GATHER_MS = 2500; // wait at most this long to collect our network addresses before sending them
const RETRY_MS = 8000;
/** above this loudness a player counts as talking */
export const TALK = 0.012;

interface Link {
  pc: RTCPeerConnection;
  audio: HTMLAudioElement;
  started: number;
  /** how loud this player is talking right now (0 = silent) */
  level?: () => number;
  stop?: () => void;
}

export interface Voice {
  /** true if voice can work here (it needs our server or the public one, not claude.ai) */
  supported: boolean;
  /** your microphone is on */
  readonly on: boolean;
  /** turns your microphone on or off; returns false if the browser said no */
  toggle(): Promise<boolean>;
  /** call a few times a second with the ids of the real players in the room */
  tick(peers: string[]): void;
  /** how many players you are connected to by voice */
  readonly links: number;
  readonly list: Map<string, Link>;
  /** how loud the loudest player is talking right now (0 = nobody is talking) */
  level(): number;
  /** true while this player is talking */
  talking(id: string): boolean;
  /** silences (or brings back) the other players' voices */
  mute(m: boolean): void;
}

/** Makes a microphone louder and steadier before it is sent: a compressor lifts quiet words and holds back
 *  loud ones, then a soft limiter makes sure it never crackles. It has a sound system of its own, so your voice
 *  keeps going while the game is paused (the game stops its own sound then). */
function louder(raw: MediaStream): MediaStreamTrack | null {
  const t0 = raw.getAudioTracks()[0] || null;
  const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const AC = W.AudioContext || W.webkitAudioContext;
  if (!AC || !t0) return t0;
  try {
    const ctx = new AC();
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    const src = ctx.createMediaStreamSource(raw), comp = ctx.createDynamicsCompressor(), g = ctx.createGain(), clip = ctx.createWaveShaper(), dst = ctx.createMediaStreamDestination();
    comp.threshold.value = -28;
    comp.knee.value = 10;
    comp.ratio.value = 5;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    g.gain.value = 1.5;
    const n = 512, k = new Float32Array(n), d = Math.tanh(1.4);
    for (let i = 0; i < n; i++) k[i] = Math.tanh(1.4 * ((i / (n - 1)) * 2 - 1)) / d;
    clip.curve = k;
    src.connect(comp);
    comp.connect(g);
    g.connect(clip);
    clip.connect(dst);
    return dst.stream.getAudioTracks()[0] || t0;
  } catch {
    return t0;
  }
}

/** ctxOf gives the game's sound system (it only exists after the first click); it is used to hear who is talking */
export function setupVoice(room: Room, ctxOf: () => AudioContext | null = () => null): Voice {
  const supported = !!(room.relay && room.onRelay && window.RTCPeerConnection && navigator.mediaDevices);
  const links = new Map<string, Link>();
  let mic: MediaStream | null = null;
  let sendT: MediaStreamTrack | null = null;
  let on = false;
  let muted = false;

  const track = () => (mic && on ? sendT : null);
  const send = (to: string, msg: unknown) => room.relay!(to, JSON.stringify(msg));

  /** waits until the browser has found its network addresses (so the whole handshake fits in one message) */
  const gathered = (pc: RTCPeerConnection) =>
    new Promise<void>((done) => {
      if (pc.iceGatheringState === 'complete') return done();
      const t = setTimeout(done, GATHER_MS);
      pc.addEventListener('icegatheringstatechange', () => {
        if (pc.iceGatheringState === 'complete') {
          clearTimeout(t);
          done();
        }
      });
    });

  function close(id: string) {
    const l = links.get(id);
    if (!l) return;
    links.delete(id);
    try {
      l.pc.close();
    } catch {
      /* already closed */
    }
    l.stop?.();
    l.audio.srcObject = null;
  }

  /** listens to a player's voice to know when they are talking (the voice itself plays through the <audio>) */
  function listen(l: Link, st: MediaStream) {
    const ctx = ctxOf();
    if (!ctx || l.level) return;
    try {
      const src = ctx.createMediaStreamSource(st), an = ctx.createAnalyser(), buf = new Float32Array(512);
      an.fftSize = 512;
      src.connect(an);
      l.level = () => {
        an.getFloatTimeDomainData(buf);
        let s = 0;
        for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
        return Math.sqrt(s / buf.length);
      };
      l.stop = () => src.disconnect();
    } catch {
      /* no listener: the voice still plays */
    }
  }

  function link(id: string): Link {
    close(id);
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const audio = new Audio();
    audio.autoplay = true;
    audio.volume = 1;
    audio.muted = muted;
    const l: Link = { pc, audio, started: Date.now() };
    pc.ontrack = (e) => {
      const st = e.streams[0] || new MediaStream([e.track]);
      audio.srcObject = st;
      audio.play().catch(() => {});
      listen(l, st);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') close(id); // try again on a later tick
    };
    links.set(id, l);
    return l;
  }

  /** the player whose id sorts first starts the call; the other answers */
  async function call(id: string) {
    const { pc } = link(id);
    const tr = pc.addTransceiver('audio', { direction: 'sendrecv' });
    await tr.sender.replaceTrack(track());
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    send(id, { k: 'offer', sdp: pc.localDescription!.sdp });
  }

  async function answer(id: string, sdp: string) {
    const { pc } = link(id);
    await pc.setRemoteDescription({ type: 'offer', sdp });
    for (const tr of pc.getTransceivers()) {
      tr.direction = 'sendrecv';
      await tr.sender.replaceTrack(track());
    }
    await pc.setLocalDescription(await pc.createAnswer());
    await gathered(pc);
    send(id, { k: 'answer', sdp: pc.localDescription!.sdp });
  }

  if (supported)
    room.onRelay!((from, data) => {
      if (!/^\w{1,16}$/.test(from)) return;
      let m: { k?: string; sdp?: unknown };
      try {
        m = JSON.parse(data);
      } catch {
        return;
      }
      if (typeof m.sdp !== 'string' || m.sdp.length > 15000) return;
      if (m.k === 'offer') answer(from, m.sdp).catch(() => close(from));
      else if (m.k === 'answer') links.get(from)?.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp }).catch(() => close(from));
    });

  return {
    supported,
    get on() {
      return on;
    },
    /** the connections, for checking things while developing */
    get list() {
      return links;
    },
    get links() {
      let n = 0;
      for (const l of links.values()) if (l.pc.connectionState === 'connected') n++;
      return n;
    },
    level() {
      let m = 0;
      if (!muted) for (const l of links.values()) if (l.level) m = Math.max(m, l.level());
      return m;
    },
    talking(id) {
      const l = links.get(id);
      return !!(l && l.level && !muted && l.level() > TALK);
    },
    mute(m) {
      if (m === muted) return;
      muted = m;
      for (const l of links.values()) l.audio.muted = m;
    },
    async toggle() {
      if (!supported) return false;
      if (!on && !mic) {
        try {
          mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        } catch {
          return false;
        }
        sendT = louder(mic);
      }
      on = !on;
      for (const l of links.values()) for (const s of l.pc.getSenders()) s.replaceTrack(track()).catch(() => {});
      return true;
    },
    tick(peers) {
      const me = room.id; // our id arrives from the server a moment after connecting
      if (!supported || !me) return;
      for (const l of links.values()) if (!l.level && l.audio.srcObject) listen(l, l.audio.srcObject as MediaStream); // the sound system was not ready yet
      const want = new Set(peers.slice(0, 12)); // talking with up to 12 others at once
      for (const [id, l] of links) if (!want.has(id) && Date.now() - l.started > 10000) close(id);
      for (const id of want) {
        const l = links.get(id);
        if (me < id && (!l || (l.pc.connectionState !== 'connected' && Date.now() - l.started > RETRY_MS))) call(id).catch(() => close(id));
      }
    },
  };
}
