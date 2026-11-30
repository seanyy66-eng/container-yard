/* Dylan's Shipment Yard 6-7 - shared game rules.
   Loaded by the browser (window.CY) and by the Node server (require).
   Weapon stats, the map's collision boxes and the hit maths live here so
   the client and the server always agree. */
(function (root) {
  'use strict';

  const WEAPONS = {
    ar:      { name: 'M4 Carbine',         slot: 'primary',   dmg: 30, rpm: 750, mag: 30,  res: 120, reload: 2.3, spread: .02,  ads: .0025, pellets: 1, auto: true,  range: 45,  fall: .75, zoom: 1.45, kick: .013, hkick: .006, hip: [.17, -.19, -.4],  adsZ: .28 },
    smg:     { name: 'PDW-9 SMG',          slot: 'primary',   dmg: 24, rpm: 900, mag: 30,  res: 150, reload: 2.0, spread: .024, ads: .006,  pellets: 1, auto: true,  range: 18,  fall: .6,  zoom: 1.3,  kick: .009, hkick: .007, hip: [.16, -.18, -.36], adsZ: .26 },
    shotgun: { name: 'Breacher 12ga Pump', slot: 'primary',   dmg: 17, rpm: 70,  mag: 7,   res: 28,  reload: .55, perShell: true, spread: .065, ads: .05, pellets: 9, auto: false, range: 11, fall: .35, zoom: 1.15, kick: .065, hkick: .012, hip: [.17, -.19, -.4], adsZ: .3 },
    sniper:  { name: 'Longshot .338 Bolt', slot: 'primary',   dmg: 80, rpm: 42,  mag: 5,   res: 20,  reload: 3.0, spread: .09,  ads: 0,     pellets: 1, auto: false, range: 250, fall: 1,   zoom: 4,    kick: .07,  hkick: .01,  scope: true, bolt: true, hip: [.17, -.2, -.42], adsZ: .3 },
    lmg:     { name: 'M249 SAW',           slot: 'primary',   dmg: 30, rpm: 800, mag: 100, res: 200, reload: 4.8, spread: .03,  ads: .009,  pellets: 1, auto: true,  range: 50,  fall: .75, zoom: 1.35, kick: .011, hkick: .009, hip: [.18, -.21, -.4],  adsZ: .28 },
    pistol:  { name: 'P9 Pistol',          slot: 'secondary', dmg: 32, rpm: 420, mag: 15,  res: 60,  reload: 1.5, spread: .018, ads: .006,  pellets: 1, auto: false, range: 22,  fall: .6,  zoom: 1.15, kick: .035, hkick: .008, hip: [.13, -.16, -.33], adsZ: .34 },
    rail:    { name: 'Railgun',            slot: 'primary',   dmg: 150, rpm: 60, mag: 8,   res: 0,   reload: .1,  spread: .002, ads: 0,     pellets: 1, auto: false, range: 300, fall: 1,   zoom: 1.5,  kick: .05,  hkick: .005, pierce: true, legend: true, hip: [.17, -.2, -.4], adsZ: .28 }
  };
  const WIDS = Object.keys(WEAPONS);
  const PRIMS = WIDS.filter(k => WEAPONS[k].slot === 'primary');
  const RAR = { common: { col: 0xc9ced6, name: 'Common' }, rare: { col: 0x3d8bff, name: 'Rare' }, epic: { col: 0xb45cff, name: 'Epic' }, legendary: { col: 0xffb627, name: 'Legendary' } };
  const COLORS = [0xc0392b, 0x2e86de, 0x27ae60, 0x8e44ad, 0xd35400, 0x16a085, 0x95a5a6, 0xf1c40f, 0xe84393, 0x6c5ce7, 0x00b894];
  const DEFAULTS = { scoreLimit: 30, timeMin: 10, maxHp: 100, regen: true, headOnly: false, infAmmo: false, bots: 7, diff: 'medium', lootOn: true, lootEvery: 60,
    odds: { common: 55, rare: 28, epic: 13, legendary: 4 }, pickupsOn: true,
    allowed: { ar: true, smg: true, shotgun: true, sniper: true, lmg: true, pistol: true, rail: true }, lock: false, spots: ['sniper', 'shotgun', 'lmg', 'smg', 'ar'],
    // who may use Superpower mode: 'off' | 'admin' | 'all' | 'list' (names in superList)
    superMode: 'admin', superList: [] };
  const ME_DEFAULT = { on: false, maxHp: 250, regen: 40, regenDelay: 3, armor: 50, god: false, speed: 1.15, jump: 1.2, doubleJump: true, dmg: 1.25, rof: 1, infAmmo: false, noRecoil: false, radar: true, xray: false,
    ab: { dash: { on: true, cd: 4 }, heal: { on: true, cd: 20 }, overdrive: { on: true, cd: 30, dur: 6 }, shockwave: { on: true, cd: 15, dmg: 90 } } };
  const SPOTS = [
    { name: 'North container roof', x: 1, y: 2.6, z: 13 }, { name: 'West corner', x: -17, y: 0, z: -9 }, { name: 'Under the crane', x: 0, y: 0, z: 0 },
    { name: 'East lane', x: 17.5, y: 0, z: 10 }, { name: 'South-west yard', x: -10, y: 0, z: -11 }];

  // ---- map: everything you can collide with ----
  const MAP = {
    walls: [[0, 4, -20.5, 42, 8, 1], [0, 4, 20.5, 42, 8, 1], [-20.5, 4, 0, 1, 8, 42], [20.5, 4, 0, 1, 8, 42]],
    // x, z, horizontal(1)/vertical(0), levels, colour
    containers: [[-13, -14, 1, 2, 'red'], [-3, -15.5, 1, 1, 'blue'], [9, -13, 0, 1, 'green'], [15, -5, 0, 2, 'orange'], [-15, -3, 0, 1, 'teal'], [-7, -7, 1, 1, 'orange'], [6, -6, 1, 1, 'red'],
      [-8, 5, 0, 1, 'blue'], [8, 5, 0, 1, 'yellow'], [-13, 13, 1, 1, 'green'], [1, 13, 1, 1, 'white'], [13, 13, 1, 2, 'blue'], [15, 4, 0, 1, 'grey'], [-1, 7, 1, 1, 'teal']],
    stairs: [[-3.5, 13, -1], [.5, -15.5, 1]],
    crates: [[-3, .6, -3], [4, .6, 2], [-11, .6, 0], [11, .6, -1], [0, .6, -12], [-10, .6, 9], [10, .6, 9], [5, .6, 9.6], [-17.5, .6, 7], [17.5, .6, -12], [-4, .6, 2.6], [12, .6, -9], [-4, 1.8, 2.6]],
    barrels: [[3, -1.8, 0xb23a2a], [-2, -10, 0x2d5f9a], [16.8, -9.6, 0xb23a2a], [-17, -11.5, 0x3f7a3a], [-6, 10.5, 0xc9a227], [-5.2, 10.9, 0x2d5f9a]],
    pillars: [[-6.6, 5, -1, .9, 10, .9], [6.6, 5, -1, .9, 10, .9]],
    poles: [[-19, -19], [19, -19], [-19, 19], [19, 19]]
  };
  const STEP_H = [1.95, 1.3, .65];
  function box(cx, cy, cz, sx, sy, sz) { return { min: { x: cx - sx / 2, y: cy - sy / 2, z: cz - sz / 2 }, max: { x: cx + sx / 2, y: cy + sy / 2, z: cz + sz / 2 } }; }
  function mapBoxes() {
    const b = [];
    MAP.walls.forEach(w => b.push(box(...w)));
    MAP.containers.forEach(([x, z, h, l]) => { for (let i = 0; i < l; i++) b.push(box(x, 1.3 + i * 2.6, z, h ? 6 : 2.4, 2.6, h ? 2.4 : 6)); });
    MAP.stairs.forEach(([x0, z, dir]) => STEP_H.forEach((hh, i) => b.push(box(x0 + dir * i, hh / 2, z, 1, hh, 1.4))));
    MAP.crates.forEach(([x, y, z]) => b.push(box(x, y, z, 1.2, 1.2, 1.2)));
    MAP.barrels.forEach(([x, z]) => b.push(box(x, .55, z, .84, 1.1, .84)));
    MAP.pillars.forEach(p => b.push(box(...p)));
    MAP.poles.forEach(([x, z]) => b.push(box(x, 4, z, .25, 8, .25)));
    return b;
  }
  // walkable ground cells, used for spawns, loot and bot paths
  function navGrid(boxes) {
    const N = 40, OFF = 19.5, free = new Uint8Array(N * N), cells = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = i - OFF, z = j - OFF; let ok = true;
      for (const b of boxes) { if (b.min.y > 1.5) continue; if (x > b.min.x - .55 && x < b.max.x + .55 && z > b.min.z - .55 && z < b.max.z + .55) { ok = false; break; } }
      free[j * N + i] = ok ? 1 : 0; if (ok) cells.push({ x, z });
    }
    return { N, OFF, free, cells };
  }

  // ---- maths (plain {x,y,z} objects, no three.js) ----
  const AX = ['x', 'y', 'z'];
  function rayBox(o, d, mn, mx) {
    let t0 = 0, t1 = 1e9;
    for (const a of AX) { const di = d[a] || 1e-9; let ta = (mn[a] - o[a]) / di, tb = (mx[a] - o[a]) / di; if (ta > tb) { const q = ta; ta = tb; tb = q; } if (ta > t0) t0 = ta; if (tb < t1) t1 = tb; if (t1 < t0) return Infinity; }
    return t0;
  }
  function rayWorld(boxes, o, d) { let t = d.y < 0 ? -o.y / d.y : Infinity; for (const b of boxes) { const q = rayBox(o, d, b.min, b.max); if (q < t) t = q; } return t; }
  // p = feet position of the target
  function rayEnt(o, d, p, crouch) {
    const hy = p.y + (crouch ? 1.12 : 1.6), hh = .17, top = p.y + (crouch ? .95 : 1.43);
    const th = rayBox(o, d, { x: p.x - hh, y: hy - hh, z: p.z - hh }, { x: p.x + hh, y: hy + hh, z: p.z + hh });
    const tb = rayBox(o, d, { x: p.x - .32, y: p.y, z: p.z - .32 }, { x: p.x + .32, y: top, z: p.z + .32 });
    if (th < tb) return { d: th, part: 'head' };
    const y = o.y + d.y * tb; return { d: tb, part: y < p.y + (crouch ? .5 : .8) ? 'legs' : 'body' };
  }
  const len = v => Math.hypot(v.x, v.y, v.z);
  const norm = v => { const l = len(v) || 1; return { x: v.x / l, y: v.y / l, z: v.z / l }; };
  const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const fwd = (y, p) => { const c = Math.cos(p); return { x: -Math.sin(y) * c, y: Math.sin(p), z: -Math.cos(y) * c }; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const angDiff = (a, b) => ((b - a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  function inBox(boxes, p) { return boxes.some(b => p.x > b.min.x - .07 && p.x < b.max.x + .07 && p.y > b.min.y - .07 && p.y < b.max.y + .07 && p.z > b.min.z - .07 && p.z < b.max.z + .07); }
  // one physics step for a grenade {pos, vel}
  function nadeStep(boxes, g, dt) {
    g.vel.y -= 20 * dt;
    for (const a of AX) {
      g.pos[a] += g.vel[a] * dt;
      if (inBox(boxes, g.pos) || (a === 'y' && g.pos.y < .07)) { g.pos[a] -= g.vel[a] * dt; g.vel[a] *= -.4; for (const b of AX) if (b !== a) g.vel[b] *= .75; }
    }
  }
  function rollRarity(o) { const tot = o.common + o.rare + o.epic + o.legendary || 1; let r = Math.random() * tot; for (const k of ['common', 'rare', 'epic', 'legendary']) { r -= o[k]; if (r <= 0) return k; } return 'common'; }

  // Superpower mode password. Only a fingerprint is stored here, never the password itself.
  // (Online, the server can use its own password instead: set SUPER_PASSWORD on Railway.)
  function hash(str) { let h = 0x811c9dc5; for (const c of unescape(encodeURIComponent('cy-super:' + str))) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16); }
  const SUPER_HASH = '1cac6658';

  const CY = { hash, SUPER_HASH, WEAPONS, WIDS, PRIMS, RAR, COLORS, DEFAULTS, ME_DEFAULT, SPOTS, MAP, STEP_H, mapBoxes, navGrid, rayBox, rayWorld, rayEnt, norm, dist3, fwd, clamp, pick, angDiff, inBox, nadeStep, rollRarity, VERSION: 1 };
  if (typeof module !== 'undefined' && module.exports) module.exports = CY; else root.CY = CY;
})(typeof self !== 'undefined' ? self : this);
