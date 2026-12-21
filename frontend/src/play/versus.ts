// @ts-nocheck
// Playing against each other: the delivery battle, superpowers, bumping, and stealing cars from other players.
//
// There is no referee computer. Instead:
//  * the clock decides the round: every five minutes a new battle starts, for everybody at the same moment;
//  * places come from a formula (round number + how often that spot was taken), so everybody sees the same packages;
//  * each player tells the others only about themselves: score, what they picked up, which power is on;
//  * whoever gets hit decides what happens to them. A message "I hit you" is only believed if that player really is close.
import { $, clamp, pick, rnd } from '../util';
import { C, N } from '../world/constants';
import { VT } from '../data/vehicles';

const ROUND = 300000, PLAY = 270000;      // five minutes: 4:30 of battle, then 30 seconds of results
const PACKS = 2, SLOTS = 8;               // spots 0-1 hold packages, spots 2-7 hold superpowers
export const POWERS = {
  g: { icon: '👻', name: 'Invisible', secs: 15, text: 'Nobody can see you, not even on the map' },
  f: { icon: '🕊️', name: 'Fly', secs: 14, text: 'You fly, even with your car! Hold Space to go higher' },
  t: { icon: '⚡', name: 'Turbo', secs: 10, text: 'Much faster' },
  s: { icon: '🛡️', name: 'Shield', secs: 20, text: 'Nobody can wreck you or steal your car' },
  w: { icon: '💥', name: 'Shockwave', secs: 0, text: 'Throws every car near you into the air' },
};
const KEYS = Object.keys(POWERS);

/** The same numbers for everybody who starts from the same seed. */
function dice(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Where spot number `slot` is in this round after it has been taken `count` times: always on a road. */
export function placeOf(round: number, slot: number, count: number) {
  const d = dice(round * 1009 + slot * 104729 + count * 7919), line = 1 + Math.floor(d() * (N - 1)), along = 12 + d() * (N * C - 24), side = d() < 0.5 ? -3.4 : 3.4, z = d() < 0.5;
  return { x: z ? line * C + side : along, z: z ? along : line * C + side, power: KEYS[Math.floor(d() * KEYS.length)] };
}

export function setupVersus(G) {
  const { P, others, cars, toast, banner, sfx, fx, stats } = G;
  const gid = Math.random().toString(36).slice(2, 8).padEnd(6, 'x');
  let round = -1, over = true, score = 0, taken = new Array(SLOTS).fill(0), carry = null;
  let choice = null, wasOn = false, evN = 0, safeT = 0, askT = 0, askWho = '', shoveT = 0, sendSoon = false;
  let held = null, power = null, powerT = 0;
  const evs = {}, botS = new Map(), clk = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const rivals = () => [...others.values()].filter((o) => !o.bot && o.gid);
  const isOn = () => (choice === null ? rivals().length > 0 : choice);
  const left = () => (round + 1) * ROUND - Date.now() - (ROUND - PLAY);   // milliseconds of battle left (below zero: results)
  const near = (o, r) => { const p = G.ppos(); return Math.hypot(o.tx - p.x, o.tz - p.z) < r; };
  const roadSpot = () => placeOf(Math.floor(rnd(0, 1e6)), 0, 0);

  // ---------- messages to one player ("*" = everybody) ----------
  function tell(type, to, ...more) { evs['e' + (evN % 2 + 1)] = [++evN, type, to, ...more].join('|'); sendSoon = true; }

  // ---------- packages ----------
  const box = G.marker(0xffa02f), box2 = G.marker(0xffa02f), goal = G.marker(0x2fe6d3), packM = [box, box2];
  function take(from) {
    carry = { to: G.farFrom(G.ppos(), roadSpot, 150, 300) };
    goal.position.set(carry.to.x, 0, carry.to.z); sfx.coin(); banner('PACKAGE!');
    toast(from ? `You took the package from ${from}! Deliver it` : 'Deliver it to the blue light. The others are faster now, so watch out!'); sendSoon = true;
  }
  function lose(why) { if (!carry) return false; carry = null; if (why) toast(why); sendSoon = true; return true; }

  // ---------- superpowers ----------
  const icons = {}, T = G.THREE;
  for (const k of KEYS) icons[k] = new T.SpriteMaterial({ depthWrite: false, map: G.tex(128, 128, (g) => { const q = g.createRadialGradient(64, 64, 20, 64, 64, 62); q.addColorStop(0, 'rgba(120,230,255,.95)'); q.addColorStop(0.7, 'rgba(60,130,255,.6)'); q.addColorStop(1, 'rgba(60,130,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 128, 128); g.font = '64px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(POWERS[k].icon, 64, 70); }) });
  const orbs = [];
  for (let k = PACKS; k < SLOTS; k++) { const s = new T.Sprite(icons.g); s.scale.set(2.6, 2.6, 1); G.scene.add(s); orbs.push(s); }
  const bubble = new T.Mesh(new T.SphereGeometry(1, 24, 16), new T.MeshBasicMaterial({ color: 0x6fd0ff, transparent: true, opacity: 0.22, depthWrite: false }));
  bubble.visible = false; G.scene.add(bubble);
  const ghostM = new T.MeshStandardMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.22, depthWrite: false });
  let ghosted = null, kept = [];
  function ghostLook(m) { // you still see yourself, as if made of glass
    if (ghosted === m) return;
    for (const [o, was] of kept) if (o.material === ghostM) o.material = was;
    kept = []; ghosted = m;
    if (m) m.traverse((o) => { if (o.isMesh && !o.userData.blob) { kept.push([o, o.material]); o.material = ghostM; } });
  }
  function usePower() {
    if (!held || G.state !== 'play') return;
    if (P.inside) return toast('Use it outside');
    const k = held, q = POWERS[k]; held = null; banner(q.name.toUpperCase() + '!'); toast(q.text); sfx.whoop(); sendSoon = true;
    if (k === 'w') return wave();
    stopPower(); power = k; powerT = q.secs;
    if (k === 'f') { P.flyT = q.secs; P.alt = Math.max(P.alt || 0, P.roof ? P.y : 0, P.car && P.car.py || 0, 0.05); P.roof = null; if (P.car) { P.car.air = null; P.car.onRamp = null; } }
  }
  function stopPower() { if (power === 'f') P.flyT = 0; power = null; powerT = 0; sendSoon = true; }
  function wave() {
    const p = G.ppos(); fx.boom(p.x, 0.5, p.z); sfx.boom(); tell('wave', '*');
    for (const c of cars.slice()) if (c !== P.car && !c.fly && c.kind !== 'wreck' && Math.hypot(c.x - p.x, c.z - p.z) < 18) G.launch(c, { x: p.x, z: p.z, h: Math.atan2(c.x - p.x, c.z - p.z) }, 20, true);
    for (const o of [...others.values()]) if (o.bot && Math.hypot(o.x - p.x, o.z - p.z) < 25) botHit(o, 25);
  }

  // ---------- bumping ----------
  const hardHit = (t) => (VT[t].heavy ? 26 : 15);
  /** Called for the car you drive. Gives back your new speed if you ran into another player, otherwise null. */
  function ram(c, v, ox, oz) {
    const imp = Math.abs(v), vt = VT[c.t];
    for (const o of others.values()) {
      if (o.ghost || o.mode === 'in' || Math.abs((o.y || 0) - (P.alt || 0)) > 2.5) continue;
      const car = o.mode === 'car', dx = o.x - c.x, dz = o.z - c.z, d = Math.hypot(dx, dz);
      if (d > (car ? (vt.r + VT[o.vt || 'car'].r) * 0.95 : vt.r + 0.5) || (dx * Math.sin(c.h) + dz * Math.cos(c.h)) * Math.sign(v || 1) < 0) continue;
      if (!((o.hitT || 0) > G.clock)) {
        if (imp < 5) { if (car) { c.x = ox; c.z = oz; return 0; } continue; }
        o.hitT = G.clock + 1.4; o.hardT = 0;
        const f = Math.min(70, imp * (vt.heavy ? 1.5 : 1));
        sfx.crash(Math.min(1, imp / 30)); fx.sparks((c.x + o.x) / 2, 0.7, (c.z + o.z) / 2, 18); G.shake(0.35);
        if (o.bot) botHit(o, f); else tell('hit', o.gid, f.toFixed(1));
        if (!car || f >= hardHit(o.vt || 'car')) { o.hardT = G.clock + 1.4; return v * 0.65; }
      }
      if ((o.hardT || 0) > G.clock || !car) continue;    // you are ploughing through
      c.x = ox; c.z = oz; return v * -0.25;
    }
    return null;
  }
  function gotHit(o, f, wave) {
    if (G.state === 'title' || P.inside || G.clock < safeT || !near(o, wave ? 30 : 18)) return;
    if (power === 's') { toast(`Your shield stopped ${o.name}!`); sfx.click(); safeT = G.clock + 0.8; return; }
    const c = P.mode === 'car' ? P.car : null;
    if (c ? f >= hardHit(c.t) : f > 12) {
      safeT = G.clock + 5;
      if (lose()) tell('pkg', o.gid);
      if (c) {
        const t = c.t, col = c.col ?? 0xffffff;
        G.exitCar(); G.launch(c, { x: o.tx, z: o.tz, h: o.th }, clamp(f, 16, 34), true);
        tell('wrk', '*', o.gid, t, col); banner('WRECKED!');
      } else banner('OUCH!');
      toast(`${o.name} ${c ? 'wrecked your car' : 'knocked you over'}! Get even`);
      P.slowT = 2; G.hurt(c ? 12 : 18);
    } else {
      safeT = G.clock + 0.8; P.slowT = 2.5; sfx.crash(0.5); G.shake(0.3); toast(`${o.name} bumped you: slower for a moment`);
      if (c) { c.v *= 0.4; const a = Math.atan2(c.x - o.tx, c.z - o.tz), x = c.x + Math.sin(a) * 0.8, z = c.z + Math.cos(a) * 0.8; if (!G.hit(x, z, VT[c.t].r)) { c.x = x; c.z = z; } }
    }
  }
  function takedown(name) { G.cash += 100; G.addXP(30); stats.take = (stats.take || 0) + 1; G.unlock('takedown'); toast(`You wrecked ${name}! +$100`); G.EX.style('Takedown', 400, 2); }
  /** Another player's car flying off, as seen from here. */
  function showWreck(o, t, col) {
    if (cars.length > 70 || !near(o, 250)) return;
    const c = G.makeCar('parked', o.x, o.z, o.h, t, col), p = G.ppos(); if (c.rider) c.rider.visible = false;
    G.launch(c, near(o, 12) ? { x: p.x, z: p.z, h: P.car ? P.car.h : P.h } : { x: o.x - Math.sin(o.h), z: o.z - Math.cos(o.h), h: o.h }, 24, true);
  }
  function botHit(o, f) {
    const b = G.bots.find((q) => q.id === o.id), s = botS.get(o.id); if (!b) return;
    if (o.mode !== 'car' || f < hardHit(o.vt || 'car')) { G.say(o.veh || o.m, pick(['Hey!', 'Watch it!', 'Ouch!'])); return; }
    showWreck(o, b.ride, b.col); takedown(b.name);
    if (s && s.carry) { s.carry = false; s.t = rnd(15, 30); if (!carry && playing()) take(b.name); }
    G.botReset(b);
  }

  // ---------- stealing a car from another player ----------
  function victim() {
    if (P.mode !== 'foot' || P.inside || P.roof || (P.alt || 0) > 1) return null;
    let best = null, bd = 2.6;
    for (const o of others.values()) if (o.mode === 'car' && o.veh && !o.ghost && (o.y || 0) < 1) { const d = Math.hypot(o.x - P.x, o.z - P.z) - VT[o.vt].len; if (d < bd) { bd = d; best = o; } }
    return best;
  }
  function steal() {
    const o = victim(); if (!o) return false;
    if ((o.sp || 0) > 9) { toast('Too fast! Bump them first, or wait until they slow down'); return true; }
    if (o.bot) {
      const b = G.bots.find((q) => q.id === o.id), s = botS.get(o.id), c = G.makeCar('parked', o.x, o.z, o.h, b.ride, b.col);
      if (c.rider) c.rider.visible = false; G.botReset(b, true); G.enterCar(c); got(b.name);
      if (s && s.carry) { s.carry = false; s.t = rnd(15, 30); if (!carry && playing()) take(b.name); }
    } else if (G.clock > askT) { askT = G.clock + 1.5; askWho = o.gid; tell('st', o.gid); }
    return true;
  }
  function got(name) { banner('STOLEN!'); toast(`You took ${name}'s ride!`); stats.stole = (stats.stole || 0) + 1; G.unlock('thief'); G.addXP(30); }

  // ---------- what the others tell us ----------
  function heard(o, str) {
    const [, type, to, a, b, c] = str.split('|');
    if (to !== '*' && to !== gid) return;
    if (type === 'hit') gotHit(o, clamp(+a || 0, 0, 70));
    else if (type === 'wave') gotHit(o, 25, true);
    else if (type === 'pkg') { if (!carry && playing() && near(o, 60)) take(o.name); }
    else if (type === 'wrk') {
      if ((o.wrkT || 0) > G.clock) return; o.wrkT = G.clock + 2;
      showWreck(o, VT[b] ? b : 'car', clamp(+c || 0, 0, 0xffffff) | 0); if (a === gid) takedown(o.name);
    } else if (type === 'st') {
      if (P.mode !== 'car' || !near(o, 16)) return;
      if (power === 's' || G.clock < safeT || (P.alt || 0) > 2) return tell('no', o.gid);
      const q = P.car, had = lose() ? 1 : 0, t = q.t, col = q.col ?? 0xffffff;
      G.exitCar(); G.removeCar(q); safeT = G.clock + 3; sfx.door(); banner('CARJACKED!'); toast(`${o.name} stole your ${had ? 'car and your package' : 'car'}! Take it back`);
      tell('ok', o.gid, t, col, had);
    } else if (type === 'no') { if (o.gid === askWho) toast('Their shield is too strong right now'); }
    else if (type === 'ok') {
      if (o.gid !== askWho || G.clock > askT + 3) return; askWho = '';
      if (P.mode !== 'foot' || P.inside) return;
      const k = G.makeCar('parked', o.x, o.z, o.h, VT[a] ? a : 'car', clamp(+b || 0, 0, 0xffffff) | 0);
      if (k.rider) k.rider.visible = false; G.enterCar(k); got(o.name); if (+c && !carry && playing()) take(o.name);
    }
  }
  /** Reads the battle part of another player's update. */
  function peer(o, q) {
    if (o.bot) return;
    const ok = typeof q.g === 'string' && /^\w{6}$/.test(q.g); o.gid = ok ? q.g : null; if (!ok) return;
    o.rn = +q.rn || 0; o.sc = clamp(Math.floor(+q.sc) || 0, 0, 99); o.bt = !!q.bt; o.gr = typeof q.gr === 'string' && /^[0-9a-z]{1,8}$/.test(q.gr) ? q.gr : '';
    const had = o.carry; o.carry = !!q.pk; o.pw = POWERS[q.pw] ? q.pw : ''; o.ghost = o.pw === 'g';
    if (o.carry && !had && o.evs && playing()) toast(`${o.name} has a package! Everyone else is a bit faster: catch them`);
    const first = !o.evs; o.evs = o.evs || {};
    for (const k of ['e1', 'e2']) if (typeof q[k] === 'string' && q[k] !== o.evs[k]) { o.evs[k] = q[k]; if (!first) heard(o, q[k]); }   // old messages from before we met don't count
  }

  // ---------- the battle ----------
  const playing = () => isOn() && !over && !G.EX.active;
  function board() {
    if (!isOn()) return null;
    const L = [{ name: G.myName() + ' (you)', sc: score, carry: !!carry, me: true }], real = rivals().filter((o) => o.bt && o.rn === round);
    if (real.length) for (const o of real) L.push({ name: o.name, sc: o.sc, carry: o.carry });
    else if (!rivals().length) for (const b of G.bots) { const s = botS.get(b.id); L.push({ name: b.name, sc: s ? s.sc : 0, carry: !!s && s.carry }); }
    return L.sort((a, b) => b.sc - a.sc);
  }
  function result() {
    const L = board(); if (!L) return;
    const best = L[0].sc, won = score > 0 && score === best;
    if (!best) toast('Battle over. Nobody delivered anything!');
    else if (won) { G.cash += 1000; G.addXP(150); stats.wins = (stats.wins || 0) + 1; G.unlock('champ'); banner('YOU WIN!'); toast(`${score} ${score === 1 ? 'package' : 'packages'}: the most in town! +$1,000`); sfx.pay(); G.speak('You win!'); }
    else { const pay = score * 50; G.cash += pay; banner(`${L[0].name} WINS`); toast(`${L[0].name}: ${best}, you: ${score}.${pay ? ` +$${pay} for trying.` : ''} Next battle soon`); sfx.alert(); }
  }
  function tick(dt) {
    const now = Date.now(), r = Math.floor(now / ROUND), on = isOn();
    if (r !== round) { round = r; over = left() <= 0; score = 0; carry = null; taken = new Array(SLOTS).fill(0); botS.clear(); sendSoon = true; if (on && !over && wasOn) { banner('BATTLE!'); toast('New delivery battle: most packages wins!'); sfx.whoop(); } }
    if (!over && left() <= 0) { over = true; carry = null; result(); }
    if (on !== wasOn) {
      wasOn = on; sendSoon = true;
      if (on) { G.hideMission(); banner('DELIVERY BATTLE'); toast('Grab packages at the orange lights and deliver them. Most deliveries wins!'); } else { carry = null; if (!G.EX.active) G.showMission(); }
    }
    if (P.slowT > 0) P.slowT -= dt;
    const p = G.ppos(), alt = P.alt || 0, live = playing(), reach = P.mode === 'car' ? 5 : 2.6;
    const count = (s) => { let n = taken[s]; for (const o of others.values()) if (o.gid && o.rn === round && o.gr[s]) n += parseInt(o.gr[s], 36) || 0; return n; };
    const free = !P.inside && alt < 4 && G.state === 'play';
    for (let s = 0; s < SLOTS; s++) {
      const q = placeOf(round, s, count(s)), here = free && Math.hypot(q.x - p.x, q.z - p.z) < reach && taken[s] < 35;
      if (s < PACKS) {
        const m = packM[s]; m.visible = live && !carry; m.position.set(q.x, 0, q.z); m.rotation.y += dt;
        if (here && live && !carry) { taken[s]++; take(); }
      } else {
        const o = orbs[s - PACKS]; o.material = icons[q.power]; o.position.set(q.x, 1.6 + Math.sin(G.clock * 2 + s) * 0.25, q.z); o.visible = !P.inside;
        if (here && !held) { taken[s]++; held = q.power; sendSoon = true; sfx.coin(); banner(POWERS[held].icon + ' ' + POWERS[held].name); toast(`${POWERS[held].text}. Press X to use it`); }
      }
    }
    goal.visible = !!carry && !G.EX.active; goal.rotation.y += dt;
    if (carry && live && free && Math.hypot(carry.to.x - p.x, carry.to.z - p.z) < reach + 1) {
      carry = null; score++; sendSoon = true; G.cash += 150; G.addXP(40); stats.deliv++; G.unlock('first'); G.EX.did('deliver'); sfx.pay(); fx.money(p.x, 1, p.z, 16); banner(`${score} DELIVERED`); toast('+$150. Grab the next one!');
    }
    // the bots play too, but only while no real players are here
    if (live && !rivals().length) for (const b of G.bots) {
      let s = botS.get(b.id); if (!s) botS.set(b.id, s = { sc: 0, carry: false, t: rnd(8, 25) });
      if ((s.t -= dt) > 0) continue;
      if (s.carry) { s.carry = false; s.sc++; s.t = rnd(14, 28); toast(`${b.name} delivered a package (${s.sc})`); } else { s.carry = true; s.t = rnd(30, 52); toast(`${b.name} has a package! Everyone else is a bit faster: catch them`); }
    }
    // on foot you can shove people by running into them
    if (P.mode === 'foot' && free && alt < 1 && G.clock > shoveT && (G.keys.ShiftLeft || G.keys.ShiftRight) && G.keys.KeyW)
      for (const o of others.values()) if (o.mode === 'foot' && !o.ghost && Math.hypot(o.x - P.x, o.z - P.z) < 1.1) { shoveT = G.clock + 1.5; sfx.crash(0.2); if (o.bot) botHit(o, 8); else tell('hit', o.gid, 8); break; }
    if (power && (powerT -= dt) <= 0) { toast(`${POWERS[power].name} is over`); stopPower(); }
    const body = P.car ? P.car.m : P.m; ghostLook(power === 'g' ? body : null);
    bubble.visible = power === 's' && !P.inside; if (bubble.visible) { bubble.position.copy(body.position); bubble.position.y += 0.9; bubble.scale.setScalar(P.car ? VT[P.car.t].len + 0.7 : 1.3); }
    if (power === 't' && Math.random() < dt * 30 && !P.inside) fx.nitro(p.x, alt + 0.5, p.z, 0, 0);
    if (power === 'f' && Math.random() < dt * 25) fx.smoke(p.x, Math.max(0, alt - 0.2), p.z, 0.4);
    const el = $('power'), n = power ? `${POWERS[power].icon} ${POWERS[power].name} ${Math.ceil(powerT)} s` : held ? `${POWERS[held].icon} ${POWERS[held].name} · X` : '';
    if (el._t !== n) { el._t = n; el.textContent = n; el.hidden = !n; el.classList.toggle('on', !!power); }
  }
  $('power').onclick = usePower;

  const someoneCarries = () => [...others.values()].some((o) => (o.bot ? (botS.get(o.id) || {}).carry && !rivals().length : o.carry && o.bt));
  return {
    gid, tick, peer, ram, steal, victim, usePower, board, lose: () => { lose(); if (power) stopPower(); },
    get on() { return isOn(); }, get carry() { return carry; }, get over() { return over; }, get score() { return score; }, get held() { return held; }, set held(v) { held = v; }, get power() { return power; }, get taken() { return taken; }, placeNow: (s) => placeOf(round, s, taken[s]),
    /** how much faster or slower you are right now */
    speed: () => (P.slowT > 0 ? 0.5 : 1) * (power === 't' ? 1.45 : 1) * (playing() && !carry && someoneCarries() ? 1.1 : 1),
    toggle() { choice = !isOn(); return choice; },
    carries: (o) => (o.bot ? !!(botS.get(o.id) || {}).carry && isOn() && !rivals().length : !!o.carry),
    text() {
      const p = G.ppos(), d = (q) => Math.round(Math.hypot(q.x - p.x, q.z - p.z));
      if (over) return `Next battle in ${clk((round + 1) * ROUND - Date.now())}`;
      const L = board() || [], place = 1 + L.filter((q) => q.sc > score).length;
      return `Battle ${clk(left())} · ${carry ? `Deliver · ${d(carry.to)} m` : `Grab a package · ${Math.min(...packM.map((m) => d(m.position)))} m`} · 📦 ${score} · #${place}`;
    },
    clock: () => (over ? 'Results' : clk(left())),
    dots(dot) { if (!isOn() || G.EX.active) { /* only powers */ } else if (carry) dot(goal.position.x, goal.position.z, 9, '#2fe6d3'); else for (const m of packM) if (m.visible) dot(m.position.x, m.position.z, 9, '#ffa02f'); for (const o of orbs) dot(o.position.x, o.position.z, 4, '#5fd3ff'); },
    /** what we tell the others about ourselves */
    data: () => ({ g: gid, rn: round, sc: score, bt: isOn() ? 1 : 0, pk: carry ? 1 : 0, pw: power || '', gr: taken.map((n) => Math.min(35, n).toString(36)).join(''), ...evs }),
    get urgent() { const s = sendSoon; sendSoon = false; return s; },
  };
}
