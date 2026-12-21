// Voice chat: players in the same room can talk to each other.
//
// The voice goes straight from one browser to the other (WebRTC). Our server, or the public
// message server, only passes on the short "handshake" that lets two browsers find each other.
// Everyone hears everyone in the room; your microphone is off until you press the 🎤 button.
//
// Some networks (strict office or school Wi-Fi) block direct connections; then voice stays silent
// for that player while the rest of the game keeps working.

import type { Room } from './room';

const ICE: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
const GATHER_MS = 2500; // wait at most this long to collect our network addresses before sending them
const RETRY_MS = 8000;

interface Link {
  pc: RTCPeerConnection;
  audio: HTMLAudioElement;
  started: number;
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
}

export function setupVoice(room: Room): Voice {
  const supported = !!(room.relay && room.onRelay && window.RTCPeerConnection && navigator.mediaDevices);
  const links = new Map<string, Link>();
  let mic: MediaStream | null = null;
  let on = false;

  const track = () => (mic && on ? mic.getAudioTracks()[0] || null : null);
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
    l.audio.srcObject = null;
  }

  function link(id: string): Link {
    close(id);
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const audio = new Audio();
    audio.autoplay = true;
    pc.ontrack = (e) => {
      audio.srcObject = e.streams[0] || new MediaStream([e.track]);
      audio.play().catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') close(id); // try again on a later tick
    };
    const l = { pc, audio, started: Date.now() };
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
    async toggle() {
      if (!supported) return false;
      if (!on && !mic) {
        try {
          mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        } catch {
          return false;
        }
      }
      on = !on;
      for (const l of links.values()) for (const s of l.pc.getSenders()) s.replaceTrack(track()).catch(() => {});
      return true;
    },
    tick(peers) {
      const me = room.id; // our id arrives from the server a moment after connecting
      if (!supported || !me) return;
      const want = new Set(peers.slice(0, 12)); // talking with up to 12 others at once
      for (const [id, l] of links) if (!want.has(id) && Date.now() - l.started > 10000) close(id);
      for (const id of want) {
        const l = links.get(id);
        if (me < id && (!l || (l.pc.connectionState !== 'connected' && Date.now() - l.started > RETRY_MS))) call(id).catch(() => close(id));
      }
    },
  };
}
