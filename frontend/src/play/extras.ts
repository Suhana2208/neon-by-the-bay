// @ts-nocheck
// Things to do between missions, all reached from the phone (Tab):
//   combo      drifting, near misses, jumps and crashes earn points; the more you mix, the higher the multiplier
//   nitro      fills up when you drive with style, Shift burns it
//   races      three rivals, checkpoints through town, an entry fee and a prize
//   taxi       pick people up and drop them off in time; every happy passenger in a row pays more
//   garage     buy cars, tune engine / tyres / armour / nitro, and have your car brought to you
//   property   businesses that earn money, also while you are away
//   challenges three new ones every day
//   events     an armoured van or a bag thief shows up now and then
import * as THREE from 'three';
import { $, clamp, pick, rnd, turn } from '../util';
import { C, N, DX, DZ, W } from '../world/constants';
import { VT } from '../data/vehicles';
import { dice } from './versus';
import { BUSINESSES, CARS_FOR_SALE, CHALLENGES, UPGRADES } from '../data/extras';

export function setupExtras(G) {
  const { P, stats, cars, toast, banner, sfx, fx } = G;
  const S = { up: { engine: 0, tyres: 0, armour: 0, nitro: 0 }, owned: [], biz: {}, safeAt: Date.now(), wins: 0, bestCombo: 0, fares: 0, col: 0xd7263d };
  P.nos = 60;
  let active = null;   // the job you started from the phone: a race or a taxi shift
  const money = (n) => '$' + Math.round(n).toLocaleString();
  const say = (el, v) => { if (el._t !== v) { el._t = v; el.textContent = v; } };

  // ---------- daily challenges ----------
  const day = new Date().toDateString(), seed = [...day].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const today = CHALLENGES.map((c, k) => [((seed >>> (k % 13)) * (k * 2 + 3)) % 997, c]).sort((a, b) => a[0] - b[0]).slice(0, 3).map((q) => q[1]);
  let chal = { day, prog: {}, done: [] };
  try { const q = JSON.parse(localStorage.getItem('neon-bay-chal') || 'null'); if (q && q.day === day && q.prog && q.done) chal = q; } catch (_) { /* no storage */ }
  const keepChal = () => { try { localStorage.setItem('neon-bay-chal', JSON.stringify(chal)); } catch (_) { /* no storage */ } };
  function did(what, n = 1) {
    for (const c of today) {
      if (c.what !== what || chal.done.includes(c.id)) continue;
      const v = chal.prog[c.id] = c.best ? Math.max(chal.prog[c.id] || 0, n) : (chal.prog[c.id] || 0) + n;
      if (v >= c.goal) {
        chal.done.push(c.id); G.cash += c.pay; G.addXP(80); sfx.pay(); toast(`Daily challenge done: ${c.text} +${money(c.pay)}`);
        if (chal.done.length === today.length) { G.cash += 1000; setTimeout(() => { banner('ALL 3 DONE'); toast('Clean sweep bonus +$1,000. New ones tomorrow!'); sfx.pay(); }, 2600); }
      }
      keepChal();
    }
  }

  // ---------- style combo ----------
  const combo = { pts: 0, x: 1, t: 0, label: '', drift: 0 };
  function style(label, pts, bump = 1) {
    combo.pts += pts; combo.label = label; combo.t = 3.2;
    if (bump) combo.x = Math.min(10, combo.x + bump);
    P.nos = Math.min(100, P.nos + pts * 0.035);
  }
  function bank() {
    const total = Math.round(combo.pts * combo.x);
    if (total >= 150) {
      const pay = Math.round(total / 12);
      G.cash += pay; G.addXP(Math.min(120, Math.round(total / 60))); did('combo', total);
      const best = total > S.bestCombo;
      if (best) S.bestCombo = total;
      toast(`${best ? 'New best combo! ' : 'Combo '}${total.toLocaleString()} → +${money(pay)}`); sfx.coin();
      if (total >= 5000) G.unlock('style');
    }
    combo.pts = 0; combo.x = 1; combo.t = 0;
  }
  function crash() { if (combo.pts > 60) toast('Combo lost!'); combo.pts = 0; combo.x = 1; combo.t = 0; }
  function comboTick(dt) {
    const c = P.mode === 'car' ? P.car : null;
    if (c && !c.air) {
      const v = Math.abs(c.v), sl = Math.abs(c.slip || 0);
      if (sl > 0.16 && v > 9) { const q = sl * v * dt * 9; combo.drift += q; style('Drift', q, 0); if (combo.drift > 160) { combo.drift = 0; combo.x = Math.min(10, combo.x + 1); did('drift', 1); } }
      if (v > 15) for (const o of cars) { // passing close by another car without touching it
        if (o === c || o.kind === 'parked' || o.kind === 'wreck' || o.fly || (o.nm || 0) > G.clock) continue;
        const dx = o.x - c.x, dz = o.z - c.z;
        if (dx * dx + dz * dz > 30) continue;
        const s = Math.sin(c.h), k = Math.cos(c.h), along = Math.abs(dx * s + dz * k), sideways = Math.abs(dx * k - dz * s) - VT[c.t].wid - VT[o.t].wid;
        if (along < 1.6 && sideways > 0 && sideways < 1.5) { o.nm = G.clock + 4; style('Near miss', 60 + v * 2, 1); stats.near = (stats.near || 0) + 1; did('near'); sfx.whoosh(); }
      }
    }
    if (combo.t > 0 && (combo.t -= dt) <= 0) bank();
    const el = $('combo'), on = combo.pts > 20;
    el.hidden = !on;
    if (on) { say(el.children[0], combo.label); say(el.children[1], Math.round(combo.pts).toLocaleString()); say(el.children[2], '×' + combo.x); el.lastElementChild.firstElementChild.style.width = (combo.t / 3.2) * 100 + '%'; }
  }

  // ---------- markers ----------
  const mark = G.marker(0xff7a2f), mark2 = G.marker(0xff7a2f);
  const lane = (i, j, d, off) => { const h = (d * Math.PI) / 2; return { x: i * C - Math.cos(h) * off, z: j * C + Math.sin(h) * off }; };
  const inb = (i, j) => i >= 0 && i <= N && j >= 0 && j <= N;

  // ---------- street race ----------
  function startRace(withPlayers = false) {
    if (!withPlayers && (P.mode !== 'car' || VT[P.car.t].pedal)) return toast('Get in a car or on a motorbike first');
    if (P.mode === 'car' && P.car.air) return;
    const fee = withPlayers ? 0 : 100 + 50 * Math.min(6, S.wins);
    if (G.cash < fee) return toast(`The entry fee is ${money(fee)}`);
    G.cash -= fee;
    // a route: walk from crossing to crossing, turning often but never straight back. Racing other players,
    // everybody works out the same route from the race's name.
    const R = withPlayers ? dice([...mp.id].reduce((a, ch) => a * 37 + ch.charCodeAt(0), 11)) : Math.random, pickR = (a) => a[Math.floor(R() * a.length)];
    let i = withPlayers ? mp.i : clamp(Math.round(P.car.x / C), 1, N - 1), j = withPlayers ? mp.j : clamp(Math.round(P.car.z / C), 1, N - 1), d = 0, prev = -1;
    const path = [], start = [i, j];
    for (let k = 0; k < 13; k++) {
      const opt = [0, 1, 2, 3].filter((q) => q !== (prev + 2) % 4 && inb(i + DX[q], j + DZ[q]));
      d = prev >= 0 && R() < 0.5 && opt.includes(prev) ? prev : pickR(opt);
      i += DX[d]; j += DZ[d]; path.push({ i, j, d }); prev = d;
    }
    const d0 = path[0].d, h = (d0 * Math.PI) / 2, s = Math.sin(h), k = Math.cos(h), at = (along, off) => ({ x: start[0] * C + s * along - k * off, z: start[1] * C + k * along + s * off });
    for (const c of cars.slice()) if (c !== P.car && c.kind !== 'police' && Math.hypot(c.x - start[0] * C, c.z - start[1] * C) < 26) G.removeCar(c);
    if (withPlayers) {   // everybody gets their own place on the starting grid, in the same order on every computer
      const ids = [G.VS.gid, ...members().map((o) => o.gid)].sort(), n = ids.indexOf(G.VS.gid), g = at(10 - Math.floor(n / 2) * 6, n % 2 ? -3.4 : 3.4);
      if (P.inside) G.leave();
      Object.assign(P, { roof: null, alt: 0, y: 0, vy: 0, flyT: 0 });
      if (P.mode !== 'car' || VT[P.car.t].pedal) { if (P.mode === 'car') G.exitCar(); P.x = g.x; P.z = g.z; G.enterCar(G.makeCar('parked', g.x, g.z, h, 'sport', S.col, 'sport')); }
      Object.assign(P.car, g, { h, v: 0, slip: 0, air: null, toss: null });
      active = { kind: 'race', mp: true, path, rivals: [], k: 0, t: 0, wait: 3.2, fee: 0, prize: 1000, done: 0, last: 0 };
      G.fade(); G.hideMission(); toast(`Race against ${members().map((o) => o.name).join(', ')}: first to the last checkpoint wins!`); setCp(); return;
    }
    Object.assign(P.car, at(10, 3.4), { h, v: 0, slip: 0 });
    const rivals = [[10, -3.4], [4, 3.4], [4, -3.4]].map(([a, o], n) => {
      const c = G.makeCar('racer', 0, 0, h, n === 0 ? 'sport' : 'car', pick([0xff8c1a, 0x7a1fd1, 0x0aa06e, 0x1b1b1f, 0xe8e8ec]));
      Object.assign(c, at(a, o), { k: 0, off: rnd(-3.6, 3.6), top: 25 + Math.min(9, S.wins * 1.2) + n * 1.1, name: ['Rico', 'Nadia', 'Duke'][n] });
      return c;
    });
    active = { kind: 'race', path, rivals, k: 0, t: 0, wait: 3.2, fee, prize: fee * 4 + 150, done: 0, last: 0 };
    G.fade(); G.hideMission(); toast('Get ready…'); setCp();
  }
  const cpAt = (k) => { const q = active.path[k]; return { x: q.i * C, z: q.j * C }; };
  function setCp() {
    const a = cpAt(active.k), b = active.k + 1 < active.path.length ? cpAt(active.k + 1) : null;
    mark.position.set(a.x, 0, a.z); mark.visible = true; mark2.visible = !!b;
    if (b) mark2.position.set(b.x, 0, b.z);
  }
  function place() { // 1 = leading
    const score = (x, z, k) => { const q = active.path[Math.min(k, active.path.length - 1)]; return k * 1000 - Math.hypot(q.i * C - x, q.j * C - z); };
    const me = score(P.car ? P.car.x : P.x, P.car ? P.car.z : P.z, active.k);
    if (active.mp) return 1 + members().filter((o) => o.ra.go && (o.ra.fin || score(o.x, o.z, o.ra.k) > me)).length;
    return 1 + active.rivals.filter((r) => !r.out && (r.fin || score(r.x, r.z, r.k) > me)).length;
  }
  function raceTick(dt) {
    const a = active;
    if (a.wait > 0) {
      const n = Math.ceil(a.wait - 0.2);
      if (n !== a.last) { a.last = n; if (n > 0) { banner(String(n)); sfx.click(); } }
      if ((a.wait -= dt) <= 0.2) { a.wait = 0; banner('GO!'); sfx.whoop(); }
      return;
    }
    a.t += dt;
    if (P.mode !== 'car') { if ((a.out = (a.out || 0) + dt) > 6) return end('You left the race.'); } else a.out = 0;
    const pp = G.ppos(), cp = cpAt(a.k), mine = a.k * 1000 - Math.hypot(cp.x - pp.x, cp.z - pp.z);
    for (const r of a.rivals) {
      if (r.kind !== 'racer') { r.out = true; continue; }
      if (r.fin) { r.v *= 1 - dt; continue; }
      const q = a.path[r.k], nx = a.path[r.k + 1], T = lane(q.i, q.j, q.d, 0), hh = (q.d * Math.PI) / 2;
      const tx = T.x - Math.cos(hh) * r.off, tz = T.z + Math.sin(hh) * r.off, dx = tx - r.x, dz = tz - r.z, dist = Math.hypot(dx, dz);
      const his = r.k * 1000 - dist, gap = clamp((mine - his) / 90, -1, 1);   // rivals far behind push harder, far ahead ease off
      const corner = nx && nx.d !== q.d ? clamp((dist + 6) / 34, 0.42, 1) : 1;
      let want = (r.top + gap * 5) * corner;
      for (const o of cars) if (o !== r && !o.fly) { const ox = o.x - r.x, oz = o.z - r.z, f = ox * Math.sin(r.h) + oz * Math.cos(r.h), w = Math.abs(ox * Math.cos(r.h) - oz * Math.sin(r.h)); if (f > 0 && f < 11 && w < 2.1) { r.off = clamp(r.off + (r.off > 0 ? -9 : 9) * dt, -4.4, 4.4); want = Math.min(want, Math.abs(o.v) + 7); } }
      r.v += clamp(want - r.v, -26 * dt, 13 * dt);
      r.h = turn(r.h, Math.atan2(dx, dz), Math.min(1, dt * 5));
      const rx = r.x, rz = r.z; r.x += Math.sin(r.h) * r.v * dt; r.z += Math.cos(r.h) * r.v * dt;
      if (P.car && Math.hypot(P.car.x - r.x, P.car.z - r.z) < VT[r.t].r + VT[P.car.t].r && Math.hypot(P.car.x - r.x, P.car.z - r.z) < Math.hypot(P.car.x - rx, P.car.z - rz)) { r.x = rx; r.z = rz; r.v *= 0.5; r.off = clamp(-r.off, -4.4, 4.4); }   // rivals go round you, not through you
      if (dist < 9) { r.k++; if (r.k >= a.path.length) r.fin = ++a.done; else r.off = rnd(-3.6, 3.6); }
    }
    if (Math.hypot(cp.x - pp.x, cp.z - pp.z) < 11) {
      a.k++; sfx.coin();
      if (a.mp) { mp.k = a.k; urgent = true; }
      if (a.k >= a.path.length && a.mp) {
        const pos = 1 + members().filter((o) => o.ra.fin).length, pay = [0, 1000, 400, 200][pos] || 120;
        mp.fin = Math.min(9, pos); mp.doneT = G.clock + 25; urgent = true; G.cash += pay; G.addXP([0, 200, 90, 50][pos] || 30);
        if (pos === 1) { S.wins++; did('race'); G.unlock('racer'); sfx.pay(); G.speak('Winner!'); }
        banner(pos === 1 ? '1ST PLACE!' : `${pos}${['', 'ST', 'ND', 'RD'][pos] || 'TH'} PLACE`);
        return end(`You won ${money(pay)}.`);
      }
      if (a.k >= a.path.length) {
        const pos = a.rivals.filter((r) => r.fin).length + 1, pay = [0, a.prize, a.fee * 2, Math.round(a.fee * 1.1), 0][pos];
        G.cash += pay; G.addXP([0, 150, 70, 40, 20][pos]);
        if (pos === 1) { S.wins++; did('race'); G.unlock('racer'); sfx.pay(); G.speak('Winner!'); }
        banner(['', '1ST PLACE!', '2ND PLACE', '3RD PLACE', '4TH PLACE'][pos]);
        return end(pay ? `You won ${money(pay)}. ${pos === 1 ? 'Next race: faster rivals, bigger prize.' : ''}` : 'No prize this time. Rematch?');
      }
      setCp();
    }
    if (a.t > 240) end('Out of time.');
  }

  // ---------- racing other players ----------
  // No referee: every player says which race they are in ("ra" = name.i.j.go.checkpoint.place). Everybody builds the same route
  // from the race's name, the race starts when all players online have joined or someone presses Start, and each player
  // tells the others how far they got, so everybody can work out who is in front.
  let mp = null, urgent = false;
  const seenRooms = new Set();
  const realOthers = () => [...G.others.values()].filter((o) => !o.bot && o.gid);
  const members = () => (mp ? realOthers().filter((o) => o.ra && o.ra.id === mp.id) : []);
  function lobbies() {
    const L = new Map();
    for (const o of realOthers()) if (o.ra && !o.ra.go && !o.ra.fin && (!mp || o.ra.id !== mp.id)) { const q = L.get(o.ra.id) || { ...o.ra, names: [] }; q.names.push(o.name); L.set(o.ra.id, q); }
    return [...L.values()];
  }
  function makeRoom() {
    if (active) end('');
    const p = G.ppos(); mp = { id: Math.random().toString(36).slice(2, 7).padEnd(5, '0'), i: clamp(Math.round(p.x / C), 1, N - 1), j: clamp(Math.round(p.z / C), 1, N - 1), go: 0, k: 0, fin: 0 };
    urgent = true; banner('RACE'); toast('Waiting for the others to join (Tab → Jobs). It starts when everybody has joined, or press Start');
  }
  function joinRoom(q) { if (active) end(''); mp = { id: q.id, i: q.i, j: q.j, go: 0, k: 0, fin: 0 }; urgent = true; toast(`You joined ${q.names[0]}'s race. It starts soon!`); }
  function goRace() { if (!mp || mp.go || G.state === 'title') return; mp.go = 1; urgent = true; startRace(true); }
  function peer(o, s) {
    const m = typeof s === 'string' && /^([a-z0-9]{5})\.([1-7])\.([1-7])\.([01])\.(\d{1,2})\.(\d)$/.exec(s);
    o.ra = m ? { id: m[1], i: +m[2], j: +m[3], go: +m[4], k: +m[5], fin: +m[6] } : null;
    if (o.ra && !o.ra.go && !seenRooms.has(o.ra.id) && !(mp && mp.id === o.ra.id)) { seenRooms.add(o.ra.id); toast(`🏁 ${o.name} wants to race! Tab → Jobs → Join`); sfx.whoop(); }
  }
  function mpTick() {
    if (!mp) return;
    const M = members();
    if (!mp.go && G.state === 'play') { if (M.some((o) => o.ra.go) || (M.length && M.length >= realOthers().length)) goRace(); }   // somebody pressed Start, or everybody is in
    if (mp.go && !mp.fin && !(active && active.mp)) mp = null;   // left the race
    else if (mp.fin && G.clock > mp.doneT) mp = null;              // the result stays up a while so the others see it
  }

  // ---------- taxi ----------
  function startTaxi() {
    if (P.mode !== 'car' || VT[P.car.t].two || VT[P.car.t].heavy) return toast('You need a car for this: get in one first');
    active = { kind: 'taxi', stage: 0, streak: 0, earned: 0, wait: 0.5 };
    G.hideMission(); banner('TAXI SHIFT'); toast('Stop next to the passenger who is waving');
  }
  function nextFare() {
    const a = active, s = G.farFrom(G.ppos(), G.spot, 35, 130), side = s.h ? { x: s.x, z: s.z + (s.z % C > C / 2 ? -1 : 1) * 2.6 } : { x: s.x + (s.x % C > C / 2 ? -1 : 1) * 2.6, z: s.z };
    a.from = s; a.stage = 1; a.t = 60;
    a.ped = G.pedMesh(pick([0xff6b5b, 0x2b2d42, 0x9b5de5, 0xf4f4f0, 0x1fb5a8]), pick(['male', 'female']));
    a.ped.position.set(side.x, G.onWalk(side.x, side.z) ? 0.3 : 0, side.z);
    mark.position.set(s.x, 0, s.z); mark.visible = true;
  }
  function dropPed() { if (active && active.ped) { G.dropMesh(active.ped); active.ped = null; } }
  function taxiTick(dt) {
    const a = active, pp = G.ppos();
    if (a.ped) { const u = a.ped.userData; u.limbs[3].rotation.x = -2.7 + Math.sin(G.clock * 7) * 0.35; a.ped.rotation.y = Math.atan2(pp.x - a.ped.position.x, pp.z - a.ped.position.z); }
    if (P.mode !== 'car') { if ((a.out = (a.out || 0) + dt) > 15) return end(`Shift over. You earned ${money(a.earned)}.`); } else a.out = 0;
    if (!a.stage) { if ((a.wait -= dt) <= 0) nextFare(); return; }
    a.t -= dt;
    const near = (q, r) => Math.hypot(q.x - pp.x, q.z - pp.z) < r, stop = P.mode === 'car' && Math.abs(P.car.v) < 3;
    if (a.stage === 1) {
      if (near(a.from, 7) && stop) {
        dropPed(); sfx.door(); a.to = G.farFrom(a.from, G.spot, 130, 330); a.dist = Math.hypot(a.to.x - a.from.x, a.to.z - a.from.z);
        a.t = a.t0 = a.dist / 11 + 14; a.stage = 2; mark.position.set(a.to.x, 0, a.to.z);
        G.say(P.car.m, pick(['Hi! Step on it, I am late!', 'To the beach side, please.', 'Nice car! Let us go.', 'Quick, but gently please!']));
      } else if (a.t <= 0) { dropPed(); a.stage = 0; a.wait = 1; toast('They took another cab.'); a.streak = 0; }
    } else if (near(a.to, 7) && stop) {
      a.streak++; S.fares++; did('fare'); if (S.fares >= 10) G.unlock('cabbie');
      const mult = Math.min(2.5, 1 + (a.streak - 1) * 0.15), pay = Math.round((35 + a.dist * 0.4 + (a.t / a.t0) * 90) * mult);
      G.cash += pay; a.earned += pay; G.addXP(25); sfx.pay(); sfx.door(); banner('+' + money(pay)); toast(`Happy passenger ×${a.streak}. Tip multiplier ${mult.toFixed(2)}`);
      a.stage = 0; a.wait = 2.2; mark.visible = false;
    } else if (a.t <= 0) { a.stage = 0; a.wait = 2.5; a.streak = 0; mark.visible = false; toast('Too slow! The passenger got out without paying.'); sfx.alert(); }
  }
  function end(why) {
    if (!active) return;
    dropPed();
    if (active.kind === 'race' && active.mp && mp && !mp.fin) mp = null;
    if (active.kind === 'race') for (const r of active.rivals) if (r.kind === 'racer') { r.kind = 'parked'; r.v = 0; }
    active = null; mark.visible = mark2.visible = false; if (why) toast(why); G.showMission();
  }

  // ---------- things that happen by themselves ----------
  let ev = null, evT = rnd(45, 80);
  const bundles = [], bundleM = new THREE.MeshStandardMaterial({ color: 0x4fae62, roughness: 0.7, emissive: 0x1f7a2a, emissiveIntensity: 0.5 });
  function spill(x, z, n, worth) {
    for (let k = 0; k < n; k++) { const a = rnd(0, 6.3), r = rnd(1.5, 6), m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.28), bundleM); m.castShadow = true; m.position.set(x + Math.cos(a) * r, 0.5, z + Math.sin(a) * r); G.scene.add(m); bundles.push({ m, worth, t: 30 }); }
    fx.money(x, 1, z, 30);
  }
  function eventTick(dt) {
    const pp = G.ppos();
    for (let k = bundles.length; k--;) {
      const b = bundles[k]; b.t -= dt; b.m.rotation.y += dt * 2;
      const got = !P.inside && Math.hypot(pp.x - b.m.position.x, pp.z - b.m.position.z) < 2.6;
      if (got) { G.cash += b.worth; sfx.coin(); toast('+' + money(b.worth)); fx.money(b.m.position.x, 0.6, b.m.position.z, 5); }
      if (got || b.t <= 0) { G.scene.remove(b.m); b.m.geometry.dispose(); bundles.splice(k, 1); }
    }
    if (!ev) {
      if (P.inside || active || (evT -= dt) > 0) return;
      evT = rnd(70, 130);
      if (Math.random() < 0.5) {
        for (let k = 0; k < 40; k++) {
          const i = Math.floor(rnd(0, N + 1)), j = Math.floor(rnd(0, N + 1)), d = Math.hypot(i * C - pp.x, j * C - pp.z);
          if (d < 60 || d > 170) continue;
          const c = G.makeAI('traffic', i, j, 'truck', 0x4a5a3a); c.van = true; c.hp = 130; ev = { kind: 'van', c, t: 80 };
          banner('ARMOURED VAN'); toast('It is full of cash. Ram it or shoot it open before it gets away!'); sfx.alert(); break;
        }
      } else {
        const p = G.peds.filter((q) => q.st === 'walk' && !q.kid && q.m.userData.age !== 'elder' && Math.hypot(q.x - pp.x, q.z - pp.z) < 80).sort(() => Math.random() - 0.5)[0];
        if (!p) return;
        ev = { kind: 'thief', p, t: 45 }; p.st = 'flee'; p.timer = 60; p.fh = Math.atan2(p.x - pp.x, p.z - pp.z); G.say(p.m, 'Mine now!'); toast('Bag thief! Run them down on foot and grab them.'); sfx.alert();
      }
      return;
    }
    ev.t -= dt;
    if (ev.kind === 'van') {
      const c = ev.c, broke = c.kind === 'flying' || c.kind === 'wreck';
      if (broke) { spill(c.x, c.z, 9, 60 + 15 * Math.min(8, S.wins)); G.heat(2, 2); G.addXP(80); banner('JACKPOT!'); did('van'); G.unlock('heist'); c.van = false; ev = null; }
      else if (c.kind === 'player') { c.van = false; G.cash += 400; G.heat(2, 3); banner('+$400'); toast('You drove off with the money van!'); did('van'); ev = null; }
      else if (ev.t <= 0 || !cars.includes(c)) { c.van = false; ev = null; toast('The van got away.'); }
    } else {
      const p = ev.p, d = Math.hypot(p.x - P.x, p.z - P.z);
      if (p.st === 'flee') { p.timer = 5; if (d < 30 && Math.random() < dt * 1.2) p.fh = Math.atan2(p.x - pp.x, p.z - pp.z) + rnd(-0.7, 0.7); }
      if ((P.mode === 'foot' && !P.inside && d < 1.9) || p.st === 'down') { G.cash += 150; G.addXP(60); stats.good = (stats.good || 0) + 1; did('thief'); G.unlock('hero'); banner('HERO!'); toast('Bag returned. Reward +$150'); sfx.pay(); if (p.st !== 'down') G.knockDown(p, 8); ev = null; }
      else if (ev.t <= 0) { ev = null; p.timer = 0; toast('The thief got away.'); }
    }
  }

  // ---------- money from businesses ----------
  const perMin = () => BUSINESSES.reduce((a, b) => a + (S.biz[b.id] ? b.income * S.biz[b.id] : 0), 0);
  const CAP = 180; // the safe holds three hours of income
  const inSafe = () => Math.floor(perMin() * Math.min(CAP, (Date.now() - S.safeAt) / 60000));
  function collect() { const n = inSafe(); if (!n) return toast('The safe is still empty'); G.cash += n; S.safeAt = Date.now(); sfx.pay(); toast(`Collected ${money(n)} from your businesses`); G.save(); draw(); }

  // ---------- the phone ----------
  let tab = 'jobs';
  const TABS = { jobs: 'Jobs', garage: 'Garage', biz: 'Business', daily: 'Daily' };
  function row(title, text, btn, on, off) {
    const d = document.createElement('div'), t = document.createElement('div'), b = document.createElement('b'), s = document.createElement('span');
    d.className = 'prow'; b.textContent = title; s.textContent = text; t.append(b, s); d.append(t);
    if (btn) { const q = document.createElement('button'); q.textContent = btn; q.disabled = !!off; q.onclick = on; d.append(q); }
    return d;
  }
  function draw() {
    const box = $('phoneBody'), tabs = $('phoneTabs'); box.textContent = ''; tabs.textContent = ''; $('phoneCash').textContent = money(G.cash);
    for (const id in TABS) { const b = document.createElement('button'); b.textContent = TABS[id]; b.setAttribute('aria-pressed', String(id === tab)); b.onclick = () => { tab = id; draw(); }; tabs.append(b); }
    const go = (f) => () => { closePhone(); f(); };
    if (tab === 'jobs') {
      box.append(row('Delivery battle', G.VS.on ? `Running: you delivered ${G.VS.score}. Most packages in 4½ minutes wins $1,000` : 'Most packages wins, against everyone online (or the bots). Superpowers, bumping and car stealing allowed', G.VS.on ? 'Leave' : 'Join', go(() => { if (active) end(''); G.VS.toggle(); }), false));
      if (realOthers().length) {
        if (!mp) {
          box.append(row('🏁 Race other players', 'Starts when everybody online has joined, or press Start once one more player is in. Winner gets $1,000', 'Make', go(makeRoom)));
          for (const q of lobbies()) box.append(row(`🏁 ${q.names[0]}'s race`, `${q.names.length} waiting. Join and it starts soon`, 'Join', go(() => joinRoom(q))));
        } else if (!mp.go) {
          const n = members().length;
          box.append(row('🏁 Your race', `${n + 1} of ${realOthers().length + 1} players ready${n ? ': ' + members().map((o) => o.name).join(', ') : '. Waiting for others…'}`, 'Start', go(goRace), !n));
          box.append(row('Leave the race', 'Cancel and go back', 'Leave', go(() => { mp = null; urgent = true; })));
        }
      }
      if (active) box.append(row(active.kind === 'race' ? 'Street race running' : 'Taxi shift running', 'Stop it and go back to your missions', 'Stop', go(() => end('Stopped.'))));
      else box.append(
        row('Street race (computer rivals)', `Entry ${money(100 + 50 * Math.min(6, S.wins))}, prize ${money((100 + 50 * Math.min(6, S.wins)) * 4 + 150)}. Three rivals. Won so far: ${S.wins}`, 'Race', go(startRace)),
        row('Taxi shift', `Every happy passenger in a row pays more. Fares so far: ${S.fares}`, 'Start', go(startTaxi)));
      box.append(row('Best combo', `${S.bestCombo.toLocaleString()} points. Drift (Space while turning), near misses and jumps build it up; it pays out when you stop, and a crash loses it`));
    } else if (tab === 'garage') {
      for (const q of CARS_FOR_SALE) {
        const own = S.owned.includes(q.id);
        box.append(row(q.name, own ? 'Yours. A valet brings it to you, repaired' : q.text, own ? 'Bring it' : money(q.price), own ? go(() => valet(q)) : () => { G.cash -= q.price; S.owned.push(q.id); sfx.pay(); G.unlock('owner'); G.save(); draw(); }, !own && G.cash < q.price));
      }
      for (const id in UPGRADES) {
        const u = UPGRADES[id], lv = S.up[id], cost = u.price * (lv + 1);
        box.append(row(`${u.name} ${'●'.repeat(lv)}${'○'.repeat(3 - lv)}`, u.text, lv < 3 ? money(cost) : 'Max', () => { G.cash -= cost; S.up[id]++; sfx.pay(); G.save(); draw(); }, lv >= 3 || G.cash < cost));
      }
      const p = document.createElement('div'); p.className = 'pcols';
      for (const c of [0xd7263d, 0xff8c1a, 0xf2c230, 0x0aa06e, 0x1f6fd6, 0x7a1fd1, 0xe8e8ec, 0x17181b]) { const b = document.createElement('button'); b.style.background = '#' + c.toString(16).padStart(6, '0'); b.setAttribute('aria-label', 'Paint colour'); b.setAttribute('aria-pressed', String(S.col === c)); b.onclick = () => { S.col = c; draw(); }; p.append(b); }
      box.append(row('Paint', 'The colour of the next car the valet brings'), p);
    } else if (tab === 'biz') {
      box.append(row(`In the safe: ${money(inSafe())}`, `Your businesses make ${money(perMin())} a minute, also while you are away (up to 3 hours)`, 'Collect', collect, !inSafe()));
      for (const b of BUSINESSES) {
        const lv = S.biz[b.id] || 0, cost = b.price * (lv + 1);
        box.append(row(b.name + (lv ? ` · level ${lv}` : ''), `${b.text} ${money(b.income)} a minute${lv ? ' per level' : ''}`, lv >= 3 ? 'Max' : (lv ? 'Upgrade ' : '') + money(cost), () => { const n = inSafe(); G.cash += n - cost; S.safeAt = Date.now(); S.biz[b.id] = lv + 1; sfx.pay(); G.unlock('boss'); G.save(); draw(); }, lv >= 3 || G.cash < cost));
      }
    } else {
      for (const c of today) { const v = Math.min(c.goal, chal.prog[c.id] || 0), ok = chal.done.includes(c.id); box.append(row((ok ? '✓ ' : '') + c.text, ok ? 'Done!' : `${Math.floor(v).toLocaleString()} of ${c.goal.toLocaleString()} · pays ${money(c.pay)}`)); }
      box.append(row('Do all three', 'Bonus $1,000. Three new challenges every day'));
    }
  }
  function openPhone() { if (G.state !== 'play') return; G.state = 'phone'; $('phone').hidden = false; draw(); sfx.click(); if (document.exitPointerLock) document.exitPointerLock(); }
  function closePhone() { if (G.state === 'phone') G.state = 'play'; $('phone').hidden = true; }
  $('phoneClose').onclick = closePhone;
  $('phoneBtn').onclick = openPhone;
  function valet(q) {
    if (P.inside || P.roof || P.mode === 'car') return toast('Stand on the street, outside, to get your car');
    for (const c of cars.slice()) if (c.mine && c !== P.car) G.removeCar(c);
    let best = null, bd = 1e9;
    for (let k = 0; k < 300; k++) { const s = G.spot(), d = Math.hypot(s.x - P.x, s.z - P.z); if (d < bd && d > 4 && !cars.some((c) => Math.hypot(c.x - s.x, c.z - s.z) < 6)) { bd = d; best = s; } }
    const c = G.makeCar('parked', best.x, best.z, best.h, q.type, S.col, q.style); c.mine = true; c.hp = VT[q.type].hp * (q.hp || 1);
    toast(`Your ${q.name} is parked ${Math.round(bd)} m away: the white dot on the map`); sfx.door();
  }

  return {
    showMission: () => { if (!active) G.showMission(); },
    S, combo, today, get active() { return active; }, get frozen() { return !!active && active.kind === 'race' && active.wait > 0; },
    did, chal: (c) => [chal.prog[c.id] || 0, chal.done.includes(c.id)], crash, style, startRace, startTaxi, end, openPhone, closePhone, peer,
    data: () => (mp ? { ra: `${mp.id}.${mp.i}.${mp.j}.${mp.go}.${Math.min(99, mp.k)}.${mp.fin}` } : {}),
    get urgent() { const u = urgent; urgent = false; return u; },
    get mp() { return mp; }, makeRoom, joinRoom, goRace, lobbies,
    /** how the car you drive is tuned */
    tune: () => ({ acc: 1 + S.up.engine * 0.12, max: 1 + S.up.engine * 0.05, grip: 1 + S.up.tyres * 0.1, hurt: 1 - S.up.armour * 0.18, nos: 1 + S.up.nitro * 0.35 }),
    tick(dt) { mpTick(); if (active) (active.kind === 'race' ? raceTick : taxiTick)(dt); comboTick(dt); eventTick(dt); if (mark.visible) mark.rotation.y += dt; P.nos = Math.min(100, P.nos + dt * 1.2); },
    /** the line at the top of the screen while a job from the phone is running */
    text() {
      const a = active, pp = G.ppos(), d = (q) => Math.round(Math.hypot(q.x - pp.x, q.z - pp.z));
      if (a.kind === 'race') return a.wait > 0 ? 'Get ready…' : `Position ${place()}/${1 + (a.mp ? members().filter((o) => o.ra.go).length : a.rivals.filter((r) => !r.out).length)} · Checkpoint ${Math.min(a.k + 1, a.path.length)}/${a.path.length} · ${d(cpAt(Math.min(a.k, a.path.length - 1)))} m`;
      return a.stage === 1 ? `Taxi · Pick up the passenger · ${d(a.from)} m` : a.stage === 2 ? `Taxi · Drop off · ${d(a.to)} m · ${Math.max(0, Math.ceil(a.t))} s` : `Taxi · ${a.streak} in a row · earned ${money(a.earned)}`;
    },
    event: () => ev && (ev.kind === 'van' ? `Armoured van · ${Math.round(Math.hypot(ev.c.x - G.ppos().x, ev.c.z - G.ppos().z))} m · ${Math.ceil(ev.t)} s` : `Bag thief · ${Math.round(Math.hypot(ev.p.x - G.ppos().x, ev.p.z - G.ppos().z))} m · ${Math.ceil(ev.t)} s`),
    dots(dot) {
      if (mark.visible) dot(mark.position.x, mark.position.z, 9, '#ff7a2f');
      if (active && active.kind === 'race') for (const r of active.rivals) if (r.kind === 'racer') dot(r.x, r.z, 5, '#ffb070');
      if (ev) { const q = ev.kind === 'van' ? ev.c : ev.p; dot(q.x, q.z, 8, (G.clock * 4 | 0) % 2 ? '#ffffff' : '#2f9e44'); }
      for (const c of cars) if (c.mine && c !== P.car) dot(c.x, c.z, 5, '#ffffff');
    },
    save: () => S,
    load(d) { if (!d) return; Object.assign(S, d, { up: { ...S.up, ...(d.up || {}) }, biz: { ...(d.biz || {}) }, owned: [...(d.owned || [])] }); const n = inSafe(); if (n > 50) setTimeout(() => toast(`Your businesses made ${money(n)} while you were away. Collect it on your phone (Tab)`), 6500); },
  };
}
