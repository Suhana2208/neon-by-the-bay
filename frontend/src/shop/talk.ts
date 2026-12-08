// Talking to the shopkeeper at the counter.
//
// You type anything; the shopkeeper answers. With our game server (and Ollama running next to it) the answer
// comes from a free local AI that first looks up the town's knowledge (RAG), in character for each shop.
// Without it, the shopkeeper still answers with simple lines.
// If they offer you something, a Buy button appears. Buying always goes through the game's normal shop,
// so the price is the shop's price: the AI can't change it.

import { ITEMS, PLACE, SHOPKEEPERS, STOCK, type ItemId, type Place, type ShopName } from '../data/shops';
import { gameServerUrl } from '../net/serverRoom';
import { $, pick } from '../util';

export interface TalkContext {
  shop: ShopName;
  place: Place;
  playerName: string;
  cash: number;
}

interface ItemForServer {
  id: string;
  name: string;
  price: number;
  desc: string;
  place: string;
}

interface Reply {
  reply: string;
  offer: string | null;
  ai: boolean;
}

interface Turn {
  who: 'player' | 'shopkeeper';
  text: string;
}

/** Everything the shop sells, and where. */
function shopItems(shop: ShopName): ItemForServer[] {
  const stock = STOCK[shop];
  const out: ItemForServer[] = [];
  for (const place of ['counter', 'fridge', 'freezer', 'shelf'] as Place[])
    for (const id of stock[place] ?? []) {
      const it = ITEMS[id];
      out.push({ id, name: it.n, price: it.p, desc: it.d, place: PLACE[place] });
    }
  return out;
}

/** The game server's web address (http/https), from its WebSocket address (ws/wss). */
function serverHttp(): string | null {
  const ws = gameServerUrl();
  return ws ? ws.replace(/^ws/, 'http') : null;
}

/** A simple answer without AI: if they name something sold here, offer it. */
function builtinReply(message: string, items: ItemForServer[], here: string): Reply {
  const text = message.toLowerCase();
  const words = (name: string) => (name.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => w.length > 3);
  for (const it of items)
    if (it.place === here && [...words(it.name), it.id].some((w) => text.includes(w)))
      return { reply: `${it.name}? Sure, that's $${it.price}.`, offer: it.id, ai: false };
  for (const it of items)
    if (it.place !== here && words(it.name).some((w) => text.includes(w)))
      return { reply: `The ${it.name.toLowerCase()} is at ${it.place}.`, offer: null, ai: false };
  return { reply: pick(['Hi! What can I get you?', 'Welcome in! Have a look around.', 'Hey there! Need anything?']), offer: null, ai: false };
}

async function ask(ctx: TalkContext, message: string, history: Turn[]): Promise<Reply> {
  const items = shopItems(ctx.shop);
  const here = PLACE[ctx.place];
  const server = serverHttp();
  if (server) {
    try {
      const r = await fetch(`${server}/ai/shopkeeper`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shop: ctx.shop,
          place: here,
          items,
          message,
          history: history.slice(-8),
          player_name: ctx.playerName.slice(0, 14),
          cash: Math.max(0, Math.floor(ctx.cash)),
        }),
        signal: AbortSignal.timeout(45000),
      });
      if (r.ok) {
        const d = await r.json();
        if (d && typeof d.reply === 'string')
          return { reply: d.reply.slice(0, 300), offer: typeof d.offer === 'string' ? d.offer : null, ai: !!d.ai };
      }
    } catch {
      /* server asleep or offline: answer without it */
    }
  }
  return builtinReply(message, items, here);
}

/**
 * Sets up the talk box once. The game passes:
 *  - context(): which shop, where, the player's name and cash (null if not at a counter)
 *  - say(text): show the shopkeeper's speech bubble
 *  - buy(id): buy that item through the normal shop (returns false if it isn't sold here)
 */
export function setupShopTalk(game: {
  context: () => TalkContext | null;
  say: (text: string) => void;
  buy: (id: ItemId) => boolean;
}) {
  const box = $('talk') as HTMLDivElement, log = $('talkLog') as HTMLDivElement;
  const form = $('talkForm') as HTMLFormElement, input = $('talkIn') as HTMLInputElement, sendBtn = form.querySelector('button')!;
  let history: Turn[] = [];
  let busy = false;

  const line = (who: string, text: string, cls: string) => {
    const d = document.createElement('div');
    d.className = cls;
    const b = document.createElement('b');
    b.textContent = who + ': ';
    d.append(b, text); // plain text only: what anyone types is never treated as code
    log.appendChild(d);
    while (log.children.length > 12) log.firstChild!.remove();
    log.scrollTop = log.scrollHeight;
    return d;
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ctx = game.context();
    const message = input.value.trim().slice(0, 200);
    if (!ctx || !message || busy) return;
    busy = true;
    sendBtn.disabled = true;
    input.value = '';
    line('You', message, 'me');
    const name = SHOPKEEPERS[ctx.shop];
    const thinking = line(name, '…', 'them');
    const ans = await ask(ctx, message, history);
    thinking.remove();
    history.push({ who: 'player', text: message }, { who: 'shopkeeper', text: ans.reply });
    history = history.slice(-8);
    const d = line(name, ans.reply, 'them');
    if (ans.ai) d.title = 'Answered by AI';
    game.say(ans.reply.length > 70 ? ans.reply.slice(0, 67) + '…' : ans.reply);
    const id = ans.offer as ItemId | null;
    if (id && id in ITEMS) {
      const it = ITEMS[id];
      const b = document.createElement('button');
      b.className = 'offer';
      b.textContent = `Buy ${it.n} · $${it.p}`;
      b.onclick = () => {
        if (game.buy(id)) b.disabled = true;
      };
      d.appendChild(b);
    }
    busy = false;
    sendBtn.disabled = false;
    input.focus();
  });

  return {
    /** Call when the shop menu opens: the talk box shows only at the counter, where someone is. */
    open(ctx: TalkContext | null) {
      box.hidden = !ctx || ctx.place !== 'counter';
      if (box.hidden || !ctx) return;
      history = [];
      log.textContent = '';
      input.placeholder = `Say something to ${SHOPKEEPERS[ctx.shop]}…`;
    },
  };
}
