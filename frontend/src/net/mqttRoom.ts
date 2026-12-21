// Playing together outside claude.ai (GitHub Pages, your own computer).
//
// Players meet through a free public message server (MQTT). Each player posts where they are
// to the topic  neon-by-the-bay/v1/<room>/<their id>  and listens to everyone else in the same room.
// Add ?room=myfriends to the link for a town of your own.
//
// What other players send is only data: the game checks every number and shows names as plain text.

import type { MqttClient } from 'mqtt';
import { makePeer, roomFromLink, type PeerChange, type Room } from './room';

export type { Room } from './room';

const SERVERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];
const GONE_AFTER_MS = 6000; // not heard from for this long = left (closed the laptop)
const MAX_MESSAGE = 2000; // bytes; anything bigger is ignored
const MAX_RELAY = 16000; // a voice-chat handshake is a few thousand bytes

export async function mqttRoom(onStatus: (text: string) => void): Promise<Room> {
  // mqtt.js is only downloaded when it is needed (not on claude.ai)
  const mqtt = (await import('mqtt')).default;

  const base = `neon-by-the-bay/v1/${roomFromLink()}/`;
  const id = Math.random().toString(36).slice(2, 10);
  const me = base + id;

  const seen = new Map<string, number>(); // player id -> last time we heard from them
  const pres: Record<string, unknown> = {}; // everything we have told the others about ourselves
  let server = 0;
  let cli: MqttClient | null = null;
  let listener: ((change: PeerChange) => void) | null = null;
  let fails = 0;
  let relayFn: ((from: string, data: string) => void) | null = null;
  const inbox = `${base}r/${id}`; // private messages to us (voice-chat handshakes)

  const emit = (ch: Partial<PeerChange>) => listener?.({ joined: [], updated: [], left: [], ...ch });

  const connect = () => {
    onStatus('Connecting to the town…');
    fails = 0;
    const c = mqtt.connect(SERVERS[server], {
      clientId: `nbb_${id}_${server}`,
      clean: true,
      keepalive: 30,
      reconnectPeriod: 3000,
      connectTimeout: 8000,
      will: { topic: me, payload: '', qos: 0, retain: false }, // the server tells everyone if we vanish
    });
    cli = c;
    c.on('connect', () => {
      onStatus('');
      fails = 0;
      c.subscribe([base + '+', inbox]);
    });
    c.on('error', () => {});
    c.on('close', () => {
      if (c.connected) return;
      onStatus('Reconnecting…');
      if (++fails >= 2) {
        // this server isn't answering: try the next one
        cli = null;
        c.end(true);
        server = (server + 1) % SERVERS.length;
        connect();
      }
    });
    c.on('message', (topic, buf) => {
      if (topic === inbox) {
        if (buf.length > MAX_RELAY) return;
        try {
          const m = JSON.parse(new TextDecoder().decode(buf));
          if (m && typeof m.f === 'string' && /^\w{1,16}$/.test(m.f) && typeof m.d === 'string') relayFn?.(m.f, m.d);
        } catch {
          /* not ours */
        }
        return;
      }
      if (topic === me || !topic.startsWith(base) || buf.length > MAX_MESSAGE) return;
      const pid = topic.slice(base.length);
      if (!/^\w{1,16}$/.test(pid)) return;
      if (!buf.length) {
        // an empty message means that player left
        if (seen.delete(pid)) emit({ left: [{ peer: pid }] });
        return;
      }
      let q: unknown;
      try {
        q = JSON.parse(new TextDecoder().decode(buf));
      } catch {
        return;
      }
      if (!q || typeof q !== 'object' || Array.isArray(q)) return;
      const p = makePeer(pid, q as Record<string, unknown>);
      const isNew = !seen.has(pid);
      seen.set(pid, Date.now());
      emit(isNew ? { joined: [p] } : { updated: [p] });
    });
  };
  connect();

  setInterval(() => {
    const now = Date.now();
    if (cli?.connected && pres.n) cli.publish(me, JSON.stringify(pres)); // still here, even while paused
    for (const [pid, t] of seen)
      if (now - t > GONE_AFTER_MS) {
        seen.delete(pid);
        emit({ left: [{ peer: pid }] });
      }
  }, 2000);

  addEventListener('pagehide', () => {
    if (cli?.connected) {
      cli.publish(me, '');
      cli.end();
    }
  });

  return {
    every: 0.15,
    presence(patch) {
      Object.assign(pres, patch);
      if (cli?.connected) cli.publish(me, JSON.stringify(pres));
      return Promise.resolve();
    },
    onPeers(fn) {
      listener = fn;
    },
    id,
    relay(to, data) {
      if (cli?.connected && /^\w{1,16}$/.test(to)) cli.publish(`${base}r/${to}`, JSON.stringify({ f: id, d: data }));
    },
    onRelay(fn) {
      relayFn = fn;
    },
  };
}
