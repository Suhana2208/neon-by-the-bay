// What every way of playing together looks like to the game: claude.ai's room, our own Python server
// (serverRoom.ts) and the free public message server (mqttRoom.ts) all give the game this same "Room".

/** One other player, as the game sees them. */
export interface Peer {
  peer: string;
  kind: 'viewer';
  isMe: false;
  sameTab: false;
  presence: Record<string, unknown>;
}

/** What changed since last time: who arrived, who moved, who left. */
export interface PeerChange {
  joined: Peer[];
  updated: Peer[];
  left: { peer: string }[];
}

export interface Room {
  /** How often (seconds) the game should send its position. */
  every: number;
  presence(patch: Record<string, unknown>): Promise<void>;
  onPeers(fn: (change: PeerChange) => void): void;
  /** our own id in the room (what the others know us by) */
  id?: string;
  /** sends a short private message to one other player (the voice-chat handshake) */
  relay?(to: string, data: string): void;
  onRelay?(fn: (from: string, data: string) => void): void;
}

export const makePeer = (id: string, presence: Record<string, unknown>): Peer => ({
  peer: id,
  kind: 'viewer',
  isMe: false,
  sameTab: false,
  presence,
});

/** The town to join: ?room=myfriends in the link gives a town of your own; everyone else is in "town". */
export function roomFromLink(): string {
  return (new URLSearchParams(location.search).get('room') || 'town').replace(/[^\w-]/g, '').slice(0, 24) || 'town';
}
