/* Dylan's Shipment Yard 6-7 - multiplayer server
   Node.js + Socket.IO. Rooms with 4-letter codes, 1v1 duels or free-for-all (up to 8).
   The server owns health, damage, kills, loot, pickups, grenades and admin actions,
   and checks every shot against the map with lag compensation. */
'use strict';
const http = require('http');
const { Server } = require('socket.io');
const CY = require('../client/shared.js');

const PORT = process.env.PORT || 3000;
const ORIGINS = process.env.CLIENT_ORIGIN ? process.env.CLIENT_ORIGIN.split(',').map(s => s.trim()).filter(Boolean) : '*';
const TICK = 50; // ms, 20 updates per second
// collision boxes, walkable cells and pickup spots for each map (built once, shared by all rooms on that map)
const MAPC = {};
const mapc = id => { id = CY.MAPS[id] ? id : 'yard'; if (!MAPC[id]) { const M = CY.mapDef(id), boxes = CY.mapBoxes(id); MAPC[id] = { id, half: M.half, boxes, nav: CY.navGrid(boxes, M.half), spots: M.spots }; } return MAPC[id]; };
const { WEAPONS, clamp } = CY;
const now = () => Date.now();
const clone = o => JSON.parse(JSON.stringify(o));
const rooms = new Map();

const server = http.createServer((req, res) => {
  res.setHeader('access-control-allow-origin', '*');
  if (req.url.startsWith('/health')) { res.end('ok'); return; }
  res.setHeader('content-type', 'text/plain; charset=utf-8');
  res.end(`Dylan's Shipment Yard 6-7 game server is running.\nRooms: ${rooms.size}\nPlayers online: ${io.engine.clientsCount}\n`);
});
const io = new Server(server, { cors: { origin: ORIGINS }, transports: ['websocket', 'polling'], pingInterval: 10000, pingTimeout: 8000, maxHttpBufferSize: 64e3 });

/* ---------- helpers ---------- */
const vec = a => Array.isArray(a) && a.length >= 3 && a.slice(0, 3).every(Number.isFinite) ? { x: +a[0], y: +a[1], z: +a[2] } : null;
const r2 = n => Math.round(n * 100) / 100;
const arr = p => [r2(p.x), r2(p.y), r2(p.z)];
const eyeOf = P => ({ x: P.pos.x, y: P.pos.y + (P.crouch ? 1.15 : 1.6), z: P.pos.z });
const cleanName = s => String(s || '').replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 16) || 'Player';
const num = (v, d, a, b) => { v = +v; return Number.isFinite(v) ? clamp(v, a, b) : d; };
const bool = (v, d) => typeof v === 'boolean' ? v : d;
const okWep = (id, prim) => !!WEAPONS[id] && (!prim || WEAPONS[id].slot === 'primary');

function sanitizeSettings(s, prev) {
  s = s || {}; const D = prev || CY.DEFAULTS, out = clone(D);
  out.scoreLimit = num(s.scoreLimit, D.scoreLimit, 1, 200); out.timeMin = num(s.timeMin, D.timeMin, 1, 60); out.maxHp = num(s.maxHp, D.maxHp, 10, 500);
  out.regen = bool(s.regen, D.regen); out.headOnly = bool(s.headOnly, D.headOnly); out.infAmmo = bool(s.infAmmo, D.infAmmo);
  out.lootOn = bool(s.lootOn, D.lootOn); out.lootEvery = num(s.lootEvery, D.lootEvery, 5, 600); out.pickupsOn = bool(s.pickupsOn, D.pickupsOn); out.lock = bool(s.lock, D.lock);
  for (const k of ['common', 'rare', 'epic', 'legendary']) out.odds[k] = num(s.odds && s.odds[k], D.odds[k], 0, 100);
  for (const k of CY.WIDS) out.allowed[k] = bool(s.allowed && s.allowed[k], D.allowed[k]);
  if (!CY.WIDS.some(k => out.allowed[k] && k !== 'rail')) out.allowed.pistol = true;
  out.superMode = ['off', 'admin', 'all', 'list'].includes(s.superMode) ? s.superMode : (D.superMode || 'admin');
  out.superList = Array.isArray(s.superList) ? s.superList.slice(0, 16).map(n => String(n).slice(0, 16)) : (D.superList || []);
  out.map = CY.MAPS[s.map] ? s.map : (D.map || 'yard');
  if (Array.isArray(s.spots)) out.spots = CY.SPOTS.map((_, i) => okWep(s.spots[i], true) && s.spots[i] !== 'rail' ? s.spots[i] : D.spots[i]);
  return out;
}
function cleanLo(lo) {
  lo = lo || {};
  return { primary: okWep(lo.primary, true) ? lo.primary : null, secondary: lo.secondary === 'pistol' ? 'pistol' : null, grenades: num(lo.grenades, 2, 0, 10), armor: num(lo.armor, 0, 0, 200) };
}
function sanitizeAssigned(as) { const out = {}; if (as && typeof as === 'object') for (const k of Object.keys(as).slice(0, 20)) out[String(k).slice(0, 16)] = cleanLo(as[k]); return out; }
function sanitizeMe(m) {
  m = m || {}; const D = CY.ME_DEFAULT, o = clone(D);
  o.on = bool(m.on, D.on); o.maxHp = num(m.maxHp, D.maxHp, 1, 5000); o.regen = num(m.regen, D.regen, 0, 1000); o.regenDelay = num(m.regenDelay, D.regenDelay, 0, 15);
  o.armor = num(m.armor, D.armor, 0, 200); o.god = bool(m.god, D.god); o.speed = num(m.speed, D.speed, .5, 3); o.jump = num(m.jump, D.jump, .5, 3); o.doubleJump = bool(m.doubleJump, D.doubleJump);
  o.dmg = num(m.dmg, D.dmg, .5, 5); o.rof = num(m.rof, D.rof, .5, 3); o.infAmmo = bool(m.infAmmo, D.infAmmo); o.noRecoil = bool(m.noRecoil, D.noRecoil); o.radar = bool(m.radar, D.radar); o.xray = bool(m.xray, D.xray);
  for (const k of Object.keys(D.ab)) { const a = (m.ab && m.ab[k]) || {}; o.ab[k].on = bool(a.on, D.ab[k].on); o.ab[k].cd = num(a.cd, D.ab[k].cd, 0, 120); }
  o.ab.overdrive.dur = num(m.ab && m.ab.overdrive && m.ab.overdrive.dur, D.ab.overdrive.dur, 1, 30); o.ab.shockwave.dmg = num(m.ab && m.ab.shockwave && m.ab.shockwave.dmg, D.ab.shockwave.dmg, 0, 500);
  return o;
}

/* ---------- rooms & players ---------- */
function newCode() { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; let c; do { c = Array.from({ length: 4 }, () => A[Math.random() * A.length | 0]).join(''); } while (rooms.has(c)); return c; }
const cleanPass = p => String(p || '').trim().slice(0, 24);
function newRoom(mode, pass) {
  const duel = mode === '1v1';
  return { code: newCode(), mode: duel ? '1v1' : 'ffa', max: duel ? 2 : 8, pass: cleanPass(pass), admin: null, players: new Map(), started: false, startAt: 0, endsAt: 0,
    settings: { ...clone(CY.DEFAULTS), scoreLimit: duel ? 10 : 30, timeMin: duel ? 5 : 10 }, assigned: {},
    mc: mapc('yard'), loots: [], lootSeq: 1, lootT: 0, pickups: CY.SPOTS.map((_, i) => ({ i, active: true, t: 0 })), items: [], itemSeq: 1, nades: [], nadeSeq: 1, colorSeq: 0 };
}
function uniqueName(R, n) { let name = n, i = 2; const taken = new Set([...R.players.values()].map(p => p.name.toLowerCase())); while (taken.has(name.toLowerCase())) name = n.slice(0, 13) + ' ' + i++; return name; }
function addPlayer(R, sock, m) {
  const P = { id: sock.id, sock, name: uniqueName(R, cleanName(m && m.name)), color: R.colorSeq++ % CY.COLORS.length, pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, crouch: false, cur: 0,
    alive: false, hp: 100, armor: 0, kills: 0, deaths: 0, streak: 0, weps: [], grenades: 2, lastShot: 0, lastKnife: 0, lastHit: 0, respawnAt: 0, protectUntil: 0,
    hist: [], budget: 5, lastSt: now(), loadout: cleanLo(m && m.loadout), me: sanitizeMe(m && m.me), ab: {}, odUntil: 0, dashUntil: 0, pushUntil: 0, lastChat: 0 };
  if (!P.loadout.primary) P.loadout.primary = 'ar';
  if (superPassOk(m && m.superPass)) sock.data.super = true;
  P.superUnlocked = !!sock.data.super;
  R.players.set(P.id, P); sock.join(R.code); sock.data.room = R.code; return P;
}
const pub = P => ({ id: P.id, name: P.name, color: P.color, kills: P.kills, deaths: P.deaths });
const isAdmin = (R, P) => R.admin === P.id;
// Superpower mode is password protected. The server checks the password, so it can't be skipped in the browser.
const SUPER_PASSWORD = process.env.SUPER_PASSWORD || '';
const superPassOk = p => typeof p === 'string' && p.length > 0 && (SUPER_PASSWORD ? p === SUPER_PASSWORD : CY.hash(p) === CY.SUPER_HASH);
const superOk = (R, P) => !!P.superUnlocked;
const powers = (R, P) => superOk(R, P) && P.me && P.me.on;
const maxHp = (R, P) => powers(R, P) ? P.me.maxHp : R.settings.maxHp;
const infAmmo = (R, P) => R.settings.infAmmo || (powers(R, P) && P.me.infAmmo);
function lobby(R) {
  io.to(R.code).emit('lobby', { code: R.code, map: R.mc.id, mode: R.mode, max: R.max, admin: R.admin, started: R.started, hasPass: !!R.pass, settings: R.settings, assigned: R.assigned, players: [...R.players.values()].map(pub) });
  const A = R.players.get(R.admin); if (A) A.sock.emit('roomPass', { pass: R.pass });
}
function leave(sock) {
  const code = sock.data.room; if (!code) return; sock.data.room = null; sock.leave(code);
  const R = rooms.get(code); if (!R) return;
  const P = R.players.get(sock.id); R.players.delete(sock.id);
  io.to(code).emit('left', { id: sock.id, name: P && P.name });
  if (!R.players.size) { rooms.delete(code); return; }
  if (R.admin === sock.id) { R.admin = R.players.keys().next().value; io.to(code).emit('chat', { n: '', t: `${R.players.get(R.admin).name} is now the room admin` }); }
  if (R.started && R.players.size < 2 && R.mode === '1v1') endMatch(R);
  lobby(R);
}

/* ---------- match ---------- */
function syncPayload(R) {
  return { map: R.mc.id, settings: R.settings, assigned: R.assigned, endsAt: R.endsAt, now: now(), players: [...R.players.values()].map(pub),
    loots: R.loots.map(l => ({ id: l.id, rar: l.rar, p: arr(l.p) })), items: R.items.map(i => ({ id: i.id, p: arr(i.p) })), pickups: R.pickups.map(p => p.active ? 1 : 0),
    alive: [...R.players.values()].filter(p => p.alive).map(p => ({ id: p.id, p: arr(p.pos), yaw: p.yaw, hp: p.hp, ar: p.armor, weps: p.weps.map(w => ({ id: w.id, up: w.up })), gr: p.grenades })) };
}
function startMatch(R) {
  R.mc = mapc(R.settings.map); R.started = true; R.startAt = now(); R.endsAt = R.startAt + R.settings.timeMin * 60000; R.loots = []; R.items = []; R.nades = []; R.lootT = now() + R.settings.lootEvery * 1000;
  R.pickups.forEach(p => { p.active = true; p.t = 0; });
  for (const P of R.players.values()) { P.kills = P.deaths = P.streak = 0; P.alive = false; P.ab = {}; P.odUntil = 0; }
  io.to(R.code).emit('start', syncPayload(R));
  for (const P of R.players.values()) spawn(R, P);
  if (R.settings.lootOn) { spawnLoot(R); spawnLoot(R); }
  lobby(R);
}
function endMatch(R) {
  if (!R.started) return; R.started = false; R.nades = [];
  io.to(R.code).emit('end', { players: [...R.players.values()].map(pub) }); lobby(R);
}
function resolveLoadout(R, P) {
  const S = R.settings; let lo = R.assigned[P.name] || R.assigned['*'];
  const prims = CY.PRIMS.filter(k => S.allowed[k] && k !== 'rail'), first = prims[0] || null, sec = S.allowed.pistol ? 'pistol' : null;
  if (!lo) {
    if (S.lock) lo = { primary: first, secondary: sec };
    else { lo = { primary: P.loadout.primary, secondary: P.loadout.secondary }; if (!S.allowed[lo.primary] || lo.primary === 'rail') lo.primary = first; if (lo.secondary && !S.allowed[lo.secondary]) lo.secondary = sec; }
  }
  return { grenades: 2, armor: 0, ...lo };
}
const mkW = (id, up = false) => { const W = WEAPONS[id]; return { id, up: !!up, ammo: W.legend ? W.mag : Math.round((W.mag + W.res) * (up ? 1.5 : 1)) }; };
const fullAmmo = w => mkW(w.id, w.up).ammo;
function equipLo(R, P, lo) {
  P.weps = [lo.primary, lo.secondary].filter(Boolean).map(id => mkW(id)); if (!P.weps.length) P.weps = [mkW('pistol')];
  P.cur = 0; P.grenades = lo.grenades; P.armor = Math.max(lo.armor || 0, powers(R, P) ? P.me.armor : 0);
}
function spawn(R, P) {
  let best = null, bs = -1;
  for (let k = 0; k < 30; k++) { const c = CY.pick(R.mc.nav.cells); let m = 99; for (const o of R.players.values()) if (o !== P && o.alive) m = Math.min(m, Math.hypot(o.pos.x - c.x, o.pos.z - c.z)); if (m > bs) { bs = m; best = c; } }
  P.pos = { x: best.x, y: 0, z: best.z }; P.yaw = Math.atan2(best.x, best.z); P.hp = maxHp(R, P); P.alive = true; P.protectUntil = now() + 2000; P.hist = []; P.budget = 5; P.lastSt = now();
  equipLo(R, P, resolveLoadout(R, P));
  io.to(R.code).emit('spawn', { id: P.id, p: arr(P.pos), yaw: P.yaw, hp: P.hp, ar: P.armor, weps: P.weps.map(w => ({ id: w.id, up: w.up })), gr: P.grenades });
}
function sendInv(R, P, msg, extra) {
  P.sock.emit('inv', { weps: P.weps.map(w => ({ id: w.id, up: w.up })), sel: P.cur, gr: P.grenades, msg: msg || '', ...extra });
}
function sendHp(R, P) { io.to(R.code).emit('hp', { id: P.id, hp: Math.max(0, Math.round(P.hp)), ar: Math.round(P.armor) }); }
function givePrimary(P, w) { const i = P.weps.findIndex(x => WEAPONS[x.id].slot === 'primary'); if (i >= 0) P.weps[i] = w; else P.weps.unshift(w); P.cur = P.weps.indexOf(w); }
function giveWeapon(P, w) { if (WEAPONS[w.id].slot === 'primary') givePrimary(P, w); else { const i = P.weps.findIndex(x => x.id === w.id); if (i >= 0) P.weps[i] = w; else P.weps.push(w); P.cur = P.weps.indexOf(w); } }

function damage(R, T, amt, A, wid, head) {
  if (!T.alive || now() < T.protectUntil) return;
  if (powers(R, T) && T.me.god) return;
  const a = Math.min(T.armor, amt * .6); T.armor -= a; amt -= a; T.hp -= amt; T.lastHit = now();
  io.to(R.code).emit('hit', { t: T.id, a: A ? A.id : null, d: Math.round(amt), hp: Math.max(0, Math.round(T.hp)), ar: Math.round(T.armor), h: head ? 1 : 0 });
  if (T.hp <= 0) kill(R, T, A, wid, head);
}
function kill(R, T, A, wid, head) {
  T.alive = false; T.hp = 0; T.deaths++; T.streak = 0; T.respawnAt = now() + 3000;
  if (A && A !== T) { A.kills++; A.streak++; }
  const id = R.itemSeq++; R.items.push({ id, p: { ...T.pos }, until: now() + 25000 });
  io.to(R.code).emit('itemAdd', { id, p: arr(T.pos) });
  io.to(R.code).emit('kill', { t: T.id, a: A ? A.id : null, w: wid, h: head ? 1 : 0 });
  if (A && A !== T && A.kills >= R.settings.scoreLimit) endMatch(R);
}
function explode(R, c0, owner, wid, rad, dmg, push) {
  const c = { x: c0.x, y: c0.y + .2, z: c0.z };
  for (const T of [...R.players.values()]) {
    if (!T.alive || (wid === 'shock' && T === owner)) continue;
    const ch = { x: T.pos.x, y: T.pos.y + 1, z: T.pos.z }, v = { x: ch.x - c.x, y: ch.y - c.y, z: ch.z - c.z }, d = Math.hypot(v.x, v.y, v.z);
    if (d > rad) continue; const n = CY.norm(v); if (CY.rayWorld(R.mc.boxes, c, n) < d - .2) continue;
    damage(R, T, dmg * (1 - d / rad * .7), owner, wid, false);
    if (push && T.alive) { T.pushUntil = now() + 1500; T.budget += push; T.sock.emit('push', { v: [r2(n.x * push), 6, r2(n.z * push)] }); }
  }
}
// where was this player at time t (for lag compensation)
function posAt(P, t) {
  const h = P.hist;
  if (!h.length || t >= h[h.length - 1].t) return { x: P.pos.x, y: P.pos.y, z: P.pos.z, c: P.crouch };
  for (let i = h.length - 1; i > 0; i--) if (h[i - 1].t <= t) { const a = h[i - 1], b = h[i], k = (t - a.t) / ((b.t - a.t) || 1); return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, c: b.c }; }
  return { x: h[0].x, y: h[0].y, z: h[0].z, c: h[0].c };
}
function spawnLoot(R, rar, p) {
  rar = rar || CY.rollRarity(R.settings.odds); p = p || CY.pick(R.mc.nav.cells);
  const L = { id: R.lootSeq++, rar, p: { x: p.x, y: p.y || 0, z: p.z } }; R.loots.push(L);
  if (R.loots.length > 6) { const o = R.loots.shift(); io.to(R.code).emit('lootDel', { id: o.id }); }
  io.to(R.code).emit('lootAdd', { id: L.id, rar, p: arr(L.p) });
}
function giveLoot(R, P, rar) {
  if (rar === 'legendary' && !R.settings.allowed.rail) rar = 'epic';
  if (rar === 'common') { if (Math.random() < .5) { P.weps.forEach(w => w.ammo = fullAmmo(w)); return { msg: 'Ammo refilled', refill: true }; } P.hp = maxHp(R, P); sendHp(R, P); return { msg: 'Health restored' }; }
  if (rar === 'rare') { if (Math.random() < .55) { P.armor = Math.min(100, P.armor + 50); sendHp(R, P); return { msg: '+50 armour' }; } P.grenades += 2; return { msg: '+2 frag grenades' }; }
  if (rar === 'epic') { const p = CY.PRIMS.filter(k => R.settings.allowed[k] && k !== 'rail'); const id = p.length ? CY.pick(p) : 'pistol'; giveWeapon(P, mkW(id, true)); return { msg: 'Gilded ' + WEAPONS[id].name + ' · faster fire, bigger mag' }; }
  givePrimary(P, mkW('rail')); return { msg: 'Railgun · 8 piercing shots' };
}
const emitPickups = R => io.to(R.code).emit('pickups', R.pickups.map(p => p.active ? 1 : 0));

/* ---------- game loop ---------- */
setInterval(() => {
  const t = now(), dt = TICK / 1000;
  for (const R of rooms.values()) {
    if (!R.started) continue;
    for (const P of R.players.values()) {
      if (!P.alive) { if (t >= P.respawnAt) spawn(R, P); continue; }
      const me = powers(R, P), mh = maxHp(R, P); if (P.hp > mh) P.hp = mh;
      if ((me || R.settings.regen) && t - P.lastHit > (me ? P.me.regenDelay : 4) * 1000 && P.hp < mh) P.hp = Math.min(mh, P.hp + (me ? P.me.regen : R.settings.maxHp * .25) * dt);
      for (let i = R.items.length - 1; i >= 0; i--) {
        const it = R.items[i]; if (Math.hypot(it.p.x - P.pos.x, it.p.z - P.pos.z) > 1.1 || Math.abs(it.p.y - P.pos.y) > 1.2) continue;
        R.items.splice(i, 1); io.to(R.code).emit('itemDel', { id: it.id, by: P.id });
        P.hp = Math.min(mh, P.hp + 50); const w = P.weps[P.cur]; if (w) { const add = Math.round(WEAPONS[w.id].mag * (w.up ? 1.5 : 1)); if (!WEAPONS[w.id].legend) w.ammo += add; P.sock.emit('ammo', { n: WEAPONS[w.id].legend ? 0 : add }); }
        sendHp(R, P);
      }
    }
    for (let i = R.items.length - 1; i >= 0; i--) if (t > R.items[i].until) { io.to(R.code).emit('itemDel', { id: R.items[i].id }); R.items.splice(i, 1); }
    let pk = false; for (const p of R.pickups) if (!p.active && t >= p.t) { p.active = true; pk = true; } if (pk) emitPickups(R);
    if (R.settings.lootOn && t >= R.lootT) { R.lootT = t + R.settings.lootEvery * 1000; spawnLoot(R); }
    for (let i = R.nades.length - 1; i >= 0; i--) {
      const n = R.nades[i]; CY.nadeStep(R.mc.boxes, n, dt); n.t -= dt;
      if (n.t <= 0) { R.nades.splice(i, 1); io.to(R.code).emit('boom', { id: n.id, p: arr(n.pos), w: 'frag' }); explode(R, n.pos, R.players.get(n.owner) || null, 'frag', 6, 140, 0); }
    }
    if (!R.started) continue;
    if (t >= R.endsAt) { endMatch(R); continue; }
    io.to(R.code).volatile.emit('snap', { t, p: [...R.players.values()].map(P => [P.id, r2(P.pos.x), r2(P.pos.y), r2(P.pos.z), r2(P.yaw), r2(P.pitch), P.crouch ? 1 : 0, (P.weps[P.cur] || {}).id || '', P.alive ? 1 : 0, Math.max(0, Math.round(P.hp)), Math.round(P.armor), P.kills, P.deaths, t < P.odUntil ? 1 : 0]) });
  }
}, TICK);

/* ---------- connections ---------- */
io.on('connection', sock => {
  sock.data.room = null;
  const ctx = () => { const R = rooms.get(sock.data.room); return { R, P: R && R.players.get(sock.id) }; };
  const reply = (ack, v) => { if (typeof ack === 'function') ack(v); };

  sock.on('png', (_, ack) => reply(ack, now()));
  sock.data.superTries = [];
  sock.on('superAuth', (m, ack) => {
    const t = now(); sock.data.superTries = sock.data.superTries.filter(x => t - x < 60000);
    if (sock.data.superTries.length >= 6) return reply(ack, { ok: false, err: 'Too many tries. Wait a minute and try again.' });
    sock.data.superTries.push(t);
    const ok = superPassOk(m && m.pass); if (ok) sock.data.super = true;
    const { P } = ctx(); if (P && ok) P.superUnlocked = true;
    reply(ack, ok ? { ok: true } : { ok: false, err: 'Wrong password.' });
  });
  sock.on('superLock', () => { sock.data.super = false; const { P } = ctx(); if (P) P.superUnlocked = false; });
  sock.on('create', (m, ack) => {
    leave(sock); const R = newRoom(m && m.mode, m && m.pass); rooms.set(R.code, R);
    const P = addPlayer(R, sock, m); R.admin = P.id;
    reply(ack, { ok: true, code: R.code, id: P.id, name: P.name }); lobby(R);
  });
  sock.on('join', (m, ack) => {
    const R = rooms.get(String(m && m.code || '').toUpperCase().trim());
    if (!R) return reply(ack, { ok: false, err: 'No room with that code. Check it and try again.' });
    if (R.pass && cleanPass(m && m.pass) !== R.pass && !R.players.has(sock.id)) return reply(ack, { ok: false, err: m && m.pass ? 'Wrong room password.' : 'This room has a password. Enter it to join.', needPass: true });
    if (R.players.size >= R.max && !R.players.has(sock.id)) return reply(ack, { ok: false, err: R.mode === '1v1' ? 'That 1v1 room already has two players. The admin can switch it to free-for-all to let more people in.' : 'That room is full (8 players).' });
    leave(sock); const P = addPlayer(R, sock, m);
    reply(ack, { ok: true, code: R.code, id: P.id, name: P.name }); lobby(R);
    if (R.started) { sock.emit('start', syncPayload(R)); spawn(R, P); }
  });
  sock.on('leave', () => leave(sock));
  sock.on('disconnect', () => leave(sock));
  // each player's own superpower settings (only used if the admin allows them)
  sock.on('me', m => { const { R, P } = ctx(); if (!P || !m) return; P.me = sanitizeMe(m.me); if (P.hp > maxHp(R, P)) P.hp = maxHp(R, P); });
  sock.on('sp', m => {
    const { R, P } = ctx(); if (!R || !R.started || !powers(R, P) || !m) return;
    if (m.a === 'fill' && P.alive) { P.hp = maxHp(R, P); sendHp(R, P); }
    if (m.a === 'respawnMe') spawn(R, P);
  });
  sock.on('loadout', m => { const { P } = ctx(); if (P) { const lo = cleanLo(m); P.loadout = { primary: lo.primary || 'ar', secondary: lo.secondary }; } });
  sock.on('chat', m => {
    const { R, P } = ctx(); if (!R || now() - P.lastChat < 400) return; P.lastChat = now();
    const t = String(m && m.t || '').slice(0, 140).trim(); if (t) io.to(R.code).emit('chat', { n: P.name, t });
  });

  // movement, sent 20 times a second by each client
  sock.on('st', m => {
    const { R, P } = ctx(); if (!R || !R.started || !P.alive || !m) return;
    const p = vec(m.p); if (!p) return;
    const t = now(), dt = Math.min(1, (t - P.lastSt) / 1000); P.lastSt = t;
    const sp = 7.2 * (powers(R, P) ? P.me.speed : 1) * 1.4 + ((t < P.dashUntil || t < P.pushUntil) ? 22 : 0);
    P.budget = Math.min(sp * .6 + 2, P.budget + sp * dt);
    const d = Math.hypot(p.x - P.pos.x, p.z - P.pos.z);
    if (d > P.budget + .3 || Math.abs(p.x) > R.mc.half || Math.abs(p.z) > R.mc.half || p.y < -.1 || p.y > 12) { sock.emit('corr', { p: arr(P.pos) }); return; }
    P.budget -= d; P.pos = p; P.yaw = num(m.y, 0, -1e4, 1e4); P.pitch = num(m.pi, 0, -1.6, 1.6); P.crouch = !!m.c;
    const c = m.w | 0; if (c >= 0 && c < P.weps.length) P.cur = c;
    P.hist.push({ t, x: p.x, y: p.y, z: p.z, c: P.crouch }); while (P.hist.length && P.hist[0].t < t - 1000) P.hist.shift();
  });

  sock.on('shot', m => {
    const { R, P } = ctx(); if (!R || !R.started || !P.alive || !m) return;
    const t = now(), w = P.weps[P.cur]; if (!w || w.id !== m.w) return;
    const W = WEAPONS[w.id], me = powers(R, P), od = me && t < P.odUntil;
    const minI = 60000 / (W.rpm * (w.up ? 1.25 : 1) * (me ? P.me.rof : 1) * (od ? 2 : 1)) * .7;
    if (t - P.lastShot < minI) return; P.lastShot = t;
    if (!infAmmo(R, P) || W.legend) { if (w.ammo <= 0) return; w.ammo--; }
    const o = vec(m.o); if (!o || CY.dist3(o, eyeOf(P)) > 2.2) return;
    const dirs = (Array.isArray(m.d) ? m.d : []).slice(0, W.pellets).map(vec).filter(Boolean).map(CY.norm); if (!dirs.length) return;
    const rt = clamp(+m.rt || t, t - 350, t); P.protectUntil = 0;
    const dmul = (w.up ? 1.1 : 1) * (me ? P.me.dmg : 1) * (od ? 1.5 : 1), ends = [];
    const targets = [...R.players.values()].filter(T => T !== P && T.alive).map(T => ({ T, p: posAt(T, rt) }));
    for (const d of dirs) {
      const maxR = W.pellets > 1 ? 40 : 260, tw = Math.min(CY.rayWorld(R.mc.boxes, o, d), maxR), hits = [];
      for (const { T, p } of targets) { const r = CY.rayEnt(o, d, p, p.c); if (r.d < tw) hits.push({ T, ...r }); }
      hits.sort((a, b) => a.d - b.d);
      for (const h of (W.pierce ? hits : hits.slice(0, 1))) {
        let dmg = W.dmg * dmul * (h.d > W.range ? W.fall : 1);
        if (h.part === 'head') dmg *= W.pellets > 1 ? 1.5 : 2; else if (R.settings.headOnly) dmg = 0; else if (h.part === 'legs') dmg *= .75;
        if (dmg > 0) damage(R, h.T, dmg, P, w.id, h.part === 'head');
      }
      const end = (!W.pierce && hits.length) ? hits[0].d : tw;
      ends.push([r2(o.x + d.x * end), r2(o.y + d.y * end), r2(o.z + d.z * end), hits.length ? 1 : 0]);
    }
    sock.to(R.code).emit('fx', { s: P.id, o: arr(o), e: ends, w: w.id });
    if (W.legend && w.ammo <= 0) {
      const prims = CY.PRIMS.filter(k => R.settings.allowed[k] && k !== 'rail'), i = P.weps.indexOf(w);
      if (prims.length) P.weps[i] = mkW(prims[0]); else P.weps.splice(i, 1);
      if (!P.weps.length) P.weps = [mkW('pistol')]; P.cur = Math.min(i, P.weps.length - 1); sendInv(R, P, '');
    }
  });

  sock.on('knife', () => {
    const { R, P } = ctx(); if (!R || !R.started || !P.alive) return; const t = now(); if (t - P.lastKnife < 550) return; P.lastKnife = t;
    sock.to(R.code).emit('sfx', { k: 'knife', p: arr(P.pos) });
    let best = null;
    for (const T of R.players.values()) {
      if (T === P || !T.alive) continue; const p = posAt(T, t - 120), dx = p.x - P.pos.x, dz = p.z - P.pos.z, d = Math.hypot(dx, dz);
      if (d > 2.4 || Math.abs(p.y - P.pos.y) > 1.3 || Math.abs(CY.angDiff(P.yaw, Math.atan2(-dx, -dz))) > .7) continue; if (!best || d < best.d) best = { T, d };
    }
    if (best && CY.rayWorld(R.mc.boxes, eyeOf(P), CY.fwd(P.yaw, P.pitch)) > .3) damage(R, best.T, 100 * (powers(R, P) ? P.me.dmg : 1), P, 'knife', false);
  });

  sock.on('nade', (m, ack) => {
    const { R, P } = ctx(); if (!R || !R.started || !P.alive || !m || P.grenades <= 0) return;
    const o = vec(m.o), v = vec(m.v); if (!o || !v || CY.dist3(o, eyeOf(P)) > 2.2 || Math.hypot(v.x, v.y, v.z) > 32) return;
    P.grenades--; const n = { id: R.nadeSeq++, owner: P.id, pos: o, vel: v, t: 2.2 }; R.nades.push(n);
    sock.to(R.code).emit('nade', { id: n.id, o: arr(o), v: arr(v) }); reply(ack, n.id);
  });

  sock.on('open', m => {
    const { R, P } = ctx(); if (!R || !R.started || !P.alive || !m) return;
    const i = R.loots.findIndex(l => l.id === m.id); if (i < 0) return; const L = R.loots[i];
    if (CY.dist3(P.pos, L.p) > 2.6) return; R.loots.splice(i, 1); io.to(R.code).emit('lootDel', { id: L.id, by: P.id });
    const res = giveLoot(R, P, L.rar); sendInv(R, P, CY.RAR[L.rar].name + ' · ' + res.msg, { rar: L.rar, refill: !!res.refill });
  });

  sock.on('pick', m => {
    const { R, P } = ctx(); if (!R || !R.started || !P.alive || !m) return;
    const i = m.i | 0, p = R.pickups[i], s = R.mc.spots[i]; if (!p || !p.active || !R.settings.pickupsOn) return;
    const wid = R.settings.spots[i]; if (!R.settings.allowed[wid]) return;
    if (Math.hypot(s.x - P.pos.x, s.z - P.pos.z) > 2.2 || Math.abs(s.y - P.pos.y) > 1.6) return;
    p.active = false; p.t = now() + 30000; givePrimary(P, mkW(wid)); sendInv(R, P, 'Picked up ' + WEAPONS[wid].name); emitPickups(R);
  });

  // admin special abilities (server applies the effects)
  sock.on('ab', m => {
    const { R, P } = ctx(); if (!R || !R.started || !P.alive || !powers(R, P) || !m) return;
    const k = m.k, cfg = P.me.ab[k]; if (!cfg || !cfg.on) return; const t = now(); if (t < (P.ab[k] || 0)) return; P.ab[k] = t + cfg.cd * 900;
    if (k === 'dash') P.dashUntil = t + 700;
    if (k === 'heal') { P.hp = maxHp(R, P); P.armor = Math.min(200, P.armor + 50); sendHp(R, P); }
    if (k === 'overdrive') P.odUntil = t + cfg.dur * 1000;
    if (k === 'shockwave') { io.to(R.code).emit('boom', { id: 0, p: arr(P.pos), w: 'shock', s: P.id }); explode(R, P.pos, P, 'shock', 8, cfg.dmg, 14); }
  });

  // everything the room admin can do
  sock.on('admin', m => {
    const { R, P } = ctx(); if (!R || !P || !isAdmin(R, P) || !m) return;
    const who = n => [...R.players.values()].find(x => x.name === n);
    const T = m.who ? who(m.who) : null;
    switch (m.a) {
      case 'settings': {
        const oldTime = R.settings.timeMin; R.settings = sanitizeSettings(m.s, R.settings); R.assigned = sanitizeAssigned(m.as);
        if (R.started && R.settings.timeMin !== oldTime) R.endsAt = R.startAt + R.settings.timeMin * 60000;
        for (const X of R.players.values()) if (X.hp > maxHp(R, X)) X.hp = maxHp(R, X);
        io.to(R.code).emit('settings', { s: R.settings, as: R.assigned, endsAt: R.endsAt }); lobby(R); break;
      }
      case 'assign': {
        const key = m.who === '*' ? '*' : (T ? T.name : null); if (!key) return; const lo = cleanLo(m.lo); R.assigned[key] = lo;
        const targets = key === '*' ? [...R.players.values()].filter(X => !R.assigned[X.name]) : [T];
        for (const X of targets) if (X.alive) { equipLo(R, X, lo); sendInv(R, X, X === P ? '' : 'The admin set your loadout'); sendHp(R, X); }
        io.to(R.code).emit('settings', { s: R.settings, as: R.assigned, endsAt: R.endsAt }); break;
      }
      case 'room': {
        if (typeof m.pass === 'string') R.pass = cleanPass(m.pass);
        if (m.mode === '1v1' || m.mode === 'ffa') {
          if (m.mode === '1v1' && R.players.size > 2) { P.sock.emit('chat', { n: '', t: 'Can\'t switch to 1v1 while more than 2 players are in the room.' }); }
          else { R.mode = m.mode; R.max = m.mode === '1v1' ? 2 : 8; }
        }
        lobby(R); break;
      }
      case 'clearAssign': delete R.assigned[String(m.k)]; io.to(R.code).emit('settings', { s: R.settings, as: R.assigned, endsAt: R.endsAt }); break;
      case 'me': P.me = sanitizeMe(m.me); if (P.hp > maxHp(R, P)) P.hp = maxHp(R, P); break;
      case 'fill': if (P.alive) { P.hp = maxHp(R, P); sendHp(R, P); } break;
      case 'respawnMe': if (R.started) spawn(R, P); break;
      case 'give': if (T && T.alive && okWep(m.wid)) { const w = mkW(m.wid, !!m.up); giveWeapon(T, w); sendInv(R, T, T === P ? '' : `The admin gave you ${m.up ? 'a Gilded ' : 'a '}${WEAPONS[m.wid].name}`); } break;
      case 'heal': if (T && T.alive) { T.hp = maxHp(R, T); sendHp(R, T); } break;
      case 'armor': if (T && T.alive) { T.armor = Math.min(200, T.armor + 50); sendHp(R, T); } break;
      case 'respawn': if (T && R.started) spawn(R, T); break;
      case 'kick': if (T && T !== P) { T.sock.emit('kicked'); leave(T.sock); } break;
      case 'forceLoot': if (R.started) {
        const rar = CY.RAR[m.rar] ? m.rar : 'legendary'; let p = null;
        if (m.where === 'centre') p = { x: 0, y: 0, z: 1.2 };
        if (m.where === 'me' && P.alive) { const f = CY.fwd(P.yaw, 0); p = { x: clamp(P.pos.x + f.x * 1.5, 1 - R.mc.half, R.mc.half - 1), y: P.pos.y, z: clamp(P.pos.z + f.z * 1.5, 1 - R.mc.half, R.mc.half - 1) }; }
        spawnLoot(R, rar, p);
      } break;
      case 'respawnPickups': R.pickups.forEach(p => { p.active = true; p.t = 0; }); emitPickups(R); break;
      case 'start': if (!R.started) startMatch(R); break;
      case 'restart': startMatch(R); break;
      case 'end': endMatch(R); break;
    }
  });
});

server.listen(PORT, () => console.log(`Dylan's Shipment Yard 6-7 server listening on port ${PORT}`));
