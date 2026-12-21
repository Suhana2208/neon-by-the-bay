// Playing together through OUR OWN game server (the Python server in the backend folder).
//
// Which server: the build setting VITE_GAME_SERVER (for the online game), or ?server=... in the link
// (handy for testing, e.g. ?server=ws://localhost:8000 while the server runs on your computer).
// If neither is set, or the server can't be reached, the game uses the free public server instead.

import { makePeer, roomFromLink, type PeerChange, type Room } from './room';

const RETRY_MS = 3000;
const FIRST_CONNECT_MS = 6000;

/** The game server's address, or null if none is set (or it isn't a safe address). */
export function gameServerUrl(): string | null {
  const url = new URLSearchParams(location.search).get('server') || import.meta.env.VITE_GAME_SERVER || '';
  if (!url) return null;
  try {
    const u = new URL(url);
    // secure connections anywhere; plain ws:// only to this computer (while developing)
    if (u.protocol === 'wss:' || (u.protocol === 'ws:' && ['localhost', '127.0.0.1'].includes(u.hostname))) return u.origin;
  } catch {
    /* not an address */
  }
  return null;
}

/** Connects to the game server. Fails (so the game can use the public server) if the first connection doesn't work. */
export function serverRoom(server: string, onStatus: (text: string) => void): Promise<Room> {
  const url = `${server}/ws/${roomFromLink()}`;
  const seen = new Set<string>(); // ids of the players we know about
  const pres: Record<string, unknown> = {}; // everything we have told the others about ourselves
  let ws: WebSocket | null = null;
  let listener: ((change: PeerChange) => void) | null = null;
  let everOpen = false;
  let relayFn: ((from: string, data: string) => void) | null = null;

  const emit = (ch: Partial<PeerChange>) => listener?.({ joined: [], updated: [], left: [], ...ch });
  const send = () => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'p', d: pres }));
  };

  // the server tells us about other players: everyone at the start ("hello"), then what changed ("s")
  const room = {} as Room;
  const onMessage = (ev: MessageEvent) => {
    let msg: { t?: string; peers?: Record<string, unknown>; left?: unknown; id?: unknown; from?: unknown; d?: unknown };
    try {
      msg = JSON.parse(String(ev.data));
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'r') {
      // a private message from one player (voice-chat handshake)
      if (typeof msg.from === 'string' && typeof msg.d === 'string') relayFn?.(msg.from, msg.d);
      return;
    }
    if (msg.t === 'hello' && typeof msg.id === 'string') room.id = msg.id;
    const peers = msg.peers && typeof msg.peers === 'object' ? msg.peers : {};
    const ch: PeerChange = { joined: [], updated: [], left: [] };
    for (const [id, q] of Object.entries(peers)) {
      if (!/^\w{1,16}$/.test(id) || !q || typeof q !== 'object' || Array.isArray(q)) continue;
      const p = makePeer(id, q as Record<string, unknown>);
      if (seen.has(id)) ch.updated.push(p);
      else {
        seen.add(id);
        ch.joined.push(p);
      }
    }
    if (Array.isArray(msg.left))
      for (const id of msg.left) if (typeof id === 'string' && seen.delete(id)) ch.left.push({ peer: id });
    if (msg.t === 'hello' && pres.n) send(); // back after a reconnect: let everyone see us straight away
    emit(ch);
  };

  return new Promise<Room>((resolve, reject) => {
    Object.assign(room, {
      every: 0.1,
      presence(patch) {
        Object.assign(pres, patch);
        send();
        return Promise.resolve();
      },
      onPeers(fn) {
        listener = fn;
      },
      relay(to, data) {
        if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'r', to, d: data }));
      },
      onRelay(fn: (from: string, data: string) => void) {
        relayFn = fn;
      },
    } as Room);

    const connect = () => {
      onStatus(everOpen ? 'Reconnecting…' : 'Connecting to the game server…');
      const sock = new WebSocket(url);
      ws = sock;
      const firstTry = !everOpen && setTimeout(() => sock.close(), FIRST_CONNECT_MS);
      sock.onopen = () => {
        if (firstTry) clearTimeout(firstTry);
        everOpen = true;
        onStatus('');
        resolve(room);
      };
      sock.onmessage = onMessage;
      sock.onclose = () => {
        if (firstTry) clearTimeout(firstTry);
        if (!everOpen) {
          reject(new Error('game server not reachable'));
          return;
        }
        // lost the connection: everyone disappears until we are back, then the server sends them again
        if (seen.size) emit({ left: [...seen].map((peer) => ({ peer })) });
        seen.clear();
        onStatus('Reconnecting…');
        setTimeout(connect, RETRY_MS);
      };
    };
    connect();

    setInterval(() => {
      if (pres.n) send(); // still here, even while paused
    }, 2000);
    addEventListener('pagehide', () => ws?.close());
  });
}
