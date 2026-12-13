// The map engine (engine version 6): the same battle as battle.js, fought on a grid.
// Design: docs/MAP-COMBAT.md. NOT YET USED BY THE LIVE GAME; rules.js still calls battle.js.
// simulateMap(input) -> { result, space, stages, units, events, hash }   (same shape as simulate())
// Deterministic like battle.js: integers and the seeded rng only, every tie broken by a fixed order.
//
// input = battle.js's input, plus (all optional):
//   stages[i].map = { id, flip }     the map for that stage; absent = picked from the seed
//   force[i].stance                  a stance id (data/mapstats.js); absent = the unit type's default
//   force[i].escort                  uid of the unit an 'escort' stance follows
//   place = [ per stage: { [uid]: [col, row] } ]   where each unit starts (an AT-AT's front tile);
//                                    absent or invalid = placed automatically
//   foePct = [ per stage: % ]        enemy strength on that stage (data/mapstats.js MAP_FOE_PCT); absent = 100
//   airRow = [ per stage: row ]      the row a won sky strafes on that Ground Assault; absent = the fullest row
//   orders.orbital may also be 'barrage' (walking barrage)
//
// Coordinates are [col, row], col 0 on the Captain's side. Facing f: 0 east, 1 south, 2 west, 3 north.
// A two-tile unit (AT-AT) is given by its front tile and facing; its rear tile is the one behind it.
//
// events:
//   { t:'stage', i, theater, map, flip, w, h, p:[{ u, c, r, f, hid }], e:[{ type, vet, alive, c, r, f, hid }], pen:[u...], res:{ p:[u...], e:[index...] } }
//        u = force index; an enemy is known by its index in e. res = reserves still off the map.
//   { t:'turn', n }
//   { t:'arrive', s, u, c, r, f }                    a reserve comes on at its side's edge
//   { t:'move', s, u, path:[[c,r]...], f }           tiles entered in order (front tile for an AT-AT); f = facing afterwards
//   { t:'turnTo', s, u, f }                          an AT-AT pivots about its front tile
//   { t:'shot', s, u, to, dmg, down, alive, k }      k bits: 1 flank, 2 rear, 4 target in cover, 8 from high ground, 16 adjacent, 32 overwatch
//   { t:'sup', k:'air'|'orb'|'strafe'|'close'|'barrage', u, tiles:[[c,r]...], hits:[{ s, u, dmg, down, alive }] }
//   { t:'reveal', s, u }                             a hidden unit can now be seen
//   { t:'hold', n }                                  the Captain has held the objective n turns running (0 = lost it)
//   { t:'withdraw' } | { t:'stall' }
//   { t:'stageEnd', i, r:'won'|'lost'|'withdrawn' }
//   { t:'end', result }
//   { t:'beat', k, w, at:[c,r], who:[[s,u]...] }     a key moment for the director; changes nothing in the battle
import { createRng, fnv1a } from './rng.js';
import { playerUnit, enemyUnit, hpLeft } from './battle.js';
import { HERO_BY_ID } from '../data/heroes.js';
import { THEATERS, RETREAT, ORBITAL_ATK, STRAFE_ATK, efficacy, ENV_PENALTY_PCT, ENV_ARMS, ENV_THEATERS, VET_ATK } from '../data/combat.js';
import { DOCTRINE_BY_ID, FIRE_BY_ID, ORBITAL_BY_ID, SUPPORT_BY_ID, DANGER_CLOSE_ATK } from '../data/orders.js';
import { MAPS_BY_THEATER, MAP_BY_ID, deployCols, CAPTURE_THEATERS } from '../data/maps.js';
import * as MS from '../data/mapstats.js';

// 7 (0.9.0): berth size and leader bonus reach the fight. Lane battles are ENGINE_VERSION 6 now, so the map engine moved up too.
// 8 (0.11.0): an AT-AT that has a target still walks one tile straight ahead before it fires, when the way is clear
//     (it used to stand still for as long as anything was in range), and keeps its steady-fire bonus for that step.
//     Battles recorded on 7 replay on the old rule.
export const MAP_ENGINE_VERSION = 8;
export const MAP_COMPAT_VERSIONS = [7, 8];
export const mapCompatible = (v) => MAP_COMPAT_VERSIONS.includes(v);
const DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const cheb = (a, b, c, d) => Math.max(Math.abs(a - c), Math.abs(b - d));
const mul = (pct, by) => Math.floor((pct * by) / 100);
const FAR = 9999;
const STEP = 6, ROAD = 4;      // move points to enter an open tile, and a road tile (so a road is worth half as much again)

export function simulateMap(input) {
  const rng = createRng(input.seed);
  const v8 = input.engineVersion >= 8;
  const ev = [];
  const force = input.force.map(playerUnit);
  const ord = input.orders || {};
  const doc = DOCTRINE_BY_ID[ord.doctrine] || {}, fire = FIRE_BY_ID[ord.fire] || { id: 'line' }, sup = SUPPORT_BY_ID[ord.support] || {};
  const planId = ord.orbital === 'barrage' ? 'barrage' : (ORBITAL_BY_ID[ord.orbital] || { id: 'spread' }).id;
  // Doctrine on a map (data/mapstats.js): Shock = faster, hits harder, thinner; Methodical = slower fire, better protected, keeps to cover.
  const docAtk = doc.id === 'shock' ? MS.SHOCK_ATK_PCT : doc.id === 'methodical' ? MS.METHODICAL_ATK_PCT : 0;
  const ordAtk = 100 * (100 + (sup.atkPct || 0));         // (fire orders carry no attack penalty on a map)
  force.forEach((u, i) => {
    const f = input.force[i];
    u.uid = f.uid; u.from = Math.max(0, f.from | 0); u.solo = !!f.solo; u.led = !!f.hero;
    u.atkPct = Math.floor((u.atkPct * ordAtk * (100 + docAtk)) / 1000000);
    u.armorAdd += doc.id === 'shock' ? MS.SHOCK_ARMOR : doc.id === 'methodical' ? MS.METHODICAL_ARMOR : 0;
    if (sup.spd) u.def = { ...u.def, spd: u.def.spd + sup.spd };
    u.ms = MS.mapStat(u.def, f.solo ? HERO_BY_ID[f.solo] : null);
    if (u.ms.move > 0 && doc.id === 'shock') u.ms.move += 1;
    u.stance0 = MS.STANCE_BY_ID[f.stance] ? f.stance : u.ms.stance;
    u.escortUid = f.escort || null;
  });
  const turbo = Math.max(0, (input.ship && input.ship.turbo) | 0);
  const retreatPct = (RETREAT[input.retreat] || RETREAT.never).pct;
  const env = input.env || 'temperate';
  const DMG = Number.isInteger(input.dmgPct) ? input.dmgPct : MS.MAP_DMG_PCT;   // input.dmgPct is for the simulators only

  const hit = (atk, atkPct, effPct, vsPct, pct, t, extra = 0) => {
    const rnd = 85 + rng.int(31);
    const raw = Math.floor((atk * atkPct * effPct * vsPct * rnd * pct) / 1e10);
    return Math.max(1, Math.floor((raw * DMG * 100) / ((100 + t.def.armor + t.armorAdd + extra) * (t.tough || 100))));
  };
  const wound = (t, d) => {
    let down = 0;
    t.dmg += d;
    while (t.alive > 0 && t.dmg >= t.def.mhp) { t.alive--; t.dmg -= t.def.mhp; down++; }
    if (t.alive <= 0) t.dmg = 0;
    return down;
  };

  function runStage(st, i, space) {
    const th = THEATERS[st.theater];
    // ---- the map
    let map, flip;
    const given = st.map && MAP_BY_ID[st.map.id];
    if (given && given.theater === st.theater) { map = given; flip = st.map.flip ? 1 : 0; }
    else { const list = MAPS_BY_THEATER[st.theater]; map = list[rng.int(list.length)]; flip = rng.int(2); }
    const rows = flip ? map.rows.slice().reverse() : map.rows;
    const W = rows[0].length, H = rows.length, D = deployCols(W), N = W * H;
    const T = (c, r) => (c < 0 || r < 0 || c >= W || r >= H ? '#' : rows[r][c]);
    let obj = null;
    for (let r = 0; r < H && !obj; r++) for (let c = 0; c < W; c++) if (rows[r][c] === 'O') { obj = [c, r]; break; }
    const captures = !!obj && CAPTURE_THEATERS.includes(st.theater);
    const occ = new Array(N).fill(null);
    const ver = { p: 0, e: 0 };                                                        // bumped whenever a side's tiles change

    // ---- the two sides
    const mine = force.filter(u => th.arms.includes(u.def.arm) && u.alive > 0 && u.from <= i);
    const fp = input.foePct && Number.isInteger(input.foePct[i]) && input.foePct[i] > 0 ? input.foePct[i] : 100;
    const foes = st.enemies.map((e, idx) => { const u = enemyUnit(e, idx); u.ms = MS.mapStat(u.def, null); u.stance0 = u.ms.stance; u.atkPct = Math.floor((u.atkPct * fp) / 100); u.tough = fp; return u; });
    const hostile = env !== 'temperate' && ENV_THEATERS.includes(st.theater);
    for (const u of force) u.pen = hostile && ENV_ARMS.includes(u.def.arm) && !u.envs.includes(env) ? ENV_PENALTY_PCT : 100;
    for (const u of mine.concat(foes)) {
      u.on = false; u.c = -1; u.r = -1; u.f = u.side === 'p' ? 0 : 2;
      u.big = !!u.ms.big; u.hid = !!u.ms.hidden; u.reacted = false; u.fired = false; u.roused = false; u.turned = false; u.last = null;
      u.kit = u.side === 'e' || (u.def.arm === 'infantry' && u.envs.includes(env));     // at home on this planet's rough ground
      u.stance = u.stance0 === 'flank' ? (u.idx % 2 ? 'flank_r' : 'flank_l') : u.stance0;
      if (u.ms.move === 0 && u.stance !== 'overwatch') u.stance = 'hold';
    }
    if (sup.id === 'intel') for (const u of foes) u.hid = false;
    const others = (u) => (u.side === 'p' ? foes : mine);
    const friends = (u) => (u.side === 'p' ? mine : foes);
    const live = (list) => list.filter(u => u.alive > 0 && u.on);
    const anyAlive = (list) => list.some(u => u.alive > 0);

    // ---- geometry
    const rearOf = (c, r, f) => [c - DIR[f][0], r - DIR[f][1]];
    const tilesOf = (u) => (u.big ? [[u.c, u.r], rearOf(u.c, u.r, u.f)] : [[u.c, u.r]]);
    const put = (u) => { ver[u.side]++; for (const [c, r] of tilesOf(u)) occ[r * W + c] = u; };
    const lift = (u) => { ver[u.side]++; for (const [c, r] of tilesOf(u)) if (occ[r * W + c] === u) occ[r * W + c] = null; };
    const bigOk = (ch) => ch === '.' || ch === '=' || ch === 'O';                       // where a walker's feet fit
    // Cost of entering a tile, in move points (STEP per point of move). 0 = cannot.
    const stepCost = (u, c, r) => {
      const ch = T(c, r);
      if (ch === '#') return 0;
      if (u.ms.jump) return STEP;
      if (ch === '=') return u.def.arm === 'infantry' || u.def.arm === 'armor' ? ROAD : STEP;
      if (ch === 'c') return u.def.arm === 'armor' ? 2 * STEP : STEP;
      if (ch === 'h') return 2 * STEP;
      if (ch === '~') return u.ms.ignoreRough || u.kit ? STEP : 2 * STEP;
      return STEP;
    };
    // The tile of t nearest to (c, r).
    const nearTile = (t, c, r) => {
      if (!t.big) return [t.c, t.r];
      const b = rearOf(t.c, t.r, t.f);
      return cheb(c, r, b[0], b[1]) < cheb(c, r, t.c, t.r) ? b : [t.c, t.r];
    };
    // Line of sight between two tiles; a and t are the units at its ends (they do not block it).
    // Walls never move, so whether a wall cuts the line is worked out once per pair of tiles (wallLos: 0 not yet known,
    // 1 clear, 2 blocked). Only multi-tile units block as well, so the line is walked again only when the stage has one.
    const wallLos = new Uint8Array(N * N);
    const hasBig = mine.some(u => u.big) || foes.some(u => u.big);
    const los = (c0, r0, c1, r1, a, t) => {
      if (r0 > r1 || (r0 === r1 && c0 > c1)) { let x = c0; c0 = c1; c1 = x; x = r0; r0 = r1; r1 = x; }
      const key = (r0 * W + c0) * N + r1 * W + c1;
      let wl = wallLos[key];
      if (wl === 2) return false;
      if (wl === 1 && !hasBig) return true;
      const dx = Math.abs(c1 - c0), dy = r1 - r0, sx = c0 < c1 ? 1 : -1;
      let err = dx - dy, c = c0, r = r0, clear = true;
      for (;;) {
        if (c === c1 && r === r1) break;
        const e2 = 2 * err;
        if (e2 > -dy) { err -= dy; c += sx; }
        if (e2 < dx) { err += dx; r += 1; }
        if (c === c1 && r === r1) break;
        if (rows[r][c] === '#') { wallLos[key] = 2; return false; }
        if (clear) { const o = occ[r * W + c]; if (o && o.big && o !== a && o !== t) clear = false; }
      }
      wallLos[key] = 1;
      return clear;
    };
    // Can a, standing at (c, r), shoot t?
    const canShoot = (a, c, r, t) => {
      if (t.alive <= 0 || !t.on || t.hid) return false;
      const [tc, tr] = nearTile(t, c, r);
      const range = a.ms.range + (T(c, r) === 'h' && T(tc, tr) !== 'h' ? 1 : 0);
      if (cheb(c, r, tc, tr) > range) return false;
      return a.ms.arc || los(c, r, tc, tr, a, t);
    };
    // Where a shot from (c, r) lands on t: 0 front, 1 flank, 2 rear.
    const arcOf = (c, r, t, tc, tr) => {
      if (t.ms.move === 0) return 0;                                                   // emplacements cover every side
      const d = DIR[t.f], dx = c - tc, dy = r - tr;
      const dot = dx * d[0] + dy * d[1], cross = Math.abs(dx * d[1] - dy * d[0]);
      if (dot >= cross) return 0;
      return -dot > cross ? 2 : 1;
    };
    const faceTo = (dx, dy) => (Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 2) : dy > 0 ? 1 : 3);
    // Infantry directly behind a walker of their own side are covered by it.
    const behindWalker = (t) => friends(t).some(w => w.big && w.alive > 0 && w.on && w !== t && (() => { const b = rearOf(w.c, w.r, w.f); return b[0] - DIR[w.f][0] === t.c && b[1] - DIR[w.f][1] === t.r; })());

    const beat = (k, w, at, who) => ev.push({ t: 'beat', k, w, at, who });
    const seen = {};                                                                   // once-per-stage beats
    const once = (k) => (seen[k] ? false : (seen[k] = true));
    const reveal = (u) => { if (!u.hid) return; u.hid = false; ev.push({ t: 'reveal', s: u.side, u: u.idx }); beat('reveal', 6, [u.c, u.r], [[u.side, u.idx]]); };
    const revealNear = () => {
      for (const u of mine.concat(foes)) {
        if (!u.hid || u.alive <= 0 || !u.on) continue;
        if (others(u).some(o => o.alive > 0 && o.on && cheb(u.c, u.r, ...nearTile(o, u.c, u.r)) <= MS.REVEAL_RANGE)) reveal(u);
      }
    };
    const fallen = (t, by) => {
      if (t.alive > 0) return;
      lift(t);
      if (t.side === 'p' && (t.solo || t.led)) beat('officer', 10, [t.c, t.r], [['p', t.idx]]);
      else beat('wipe', t.side === 'p' ? 8 : 6, [t.c, t.r], by ? [[t.side, t.idx], [by.side, by.idx]] : [[t.side, t.idx]]);
      const left = live(mine);
      if (left.length === 1 && live(foes).length >= 3 && once('laststand')) beat('laststand', 9, [left[0].c, left[0].r], [['p', left[0].idx]]);
    };

    // One shot from a at t. pct scales it (overwatch, set fire).
    const shoot = (a, t, pct, ow) => {
      const [tc, tr] = nearTile(t, a.c, a.r);
      const ar = arcOf(a.c, a.r, t, tc, tr);
      let k = 0, extra = 0;
      if (ar === 1) { k |= 1; pct = mul(pct, 100 + (a.ms.flankPct || MS.FLANK_PCT)); }
      else if (ar === 2) { k |= 2; pct = mul(pct, 100 + MS.REAR_PCT); }
      else if (!t.big && (T(tc, tr) === 'c' || behindWalker(t))) { k |= 4; extra = MS.COVER_ARMOR; }
      if (T(a.c, a.r) === 'h' && T(tc, tr) !== 'h') { k |= 8; pct = mul(pct, 100 + MS.HIGH_PCT); }
      if (cheb(a.c, a.r, tc, tr) <= 1) {
        const adj = (a.ms.adjPct !== undefined ? a.ms.adjPct : a.def.arm === 'infantry' || a.def.arm === 'hero' ? MS.ADJ_PCT : 0) + (a.side === 'p' && doc.id === 'shock' ? MS.SHOCK_ADJ_PCT : 0);
        if (adj) { k |= 16; pct = mul(pct, 100 + adj); }
      }
      if (ow) k |= 32;
      if (a.side === 'p' && sup.id === 'intel' && !a.fired) pct = mul(pct, 100 + MS.INTEL_FIRST_SHOT_PCT);   // ISB intercepts: each unit's first shot of the stage
      a.fired = true;
      const d = hit(a.def.atk, a.atkPct, efficacy(a.alive, a.def.size, a.def.slack), (a.def.vs && a.def.vs[t.def.arm]) || 100, mul(pct, a.pen || 100), t, extra);
      const down = wound(t, d);
      reveal(a);
      ev.push({ t: 'shot', s: a.side, u: a.idx, to: t.idx, dmg: d, down, alive: t.alive, k });
      if (!a.big && a.ms.move > 0) a.f = faceTo(tc - a.c, tr - a.r);
      a.last = t;
      if (once('contact')) beat('contact', 5, [tc, tr], [[a.side, a.idx], [t.side, t.idx]]);
      if (ow) beat('overwatch', 5, [tc, tr], [[a.side, a.idx], [t.side, t.idx]]);
      if (a.big) beat('walker', 6, [a.c, a.r], [[a.side, a.idx]]);
      if (a.side === 'p' && (k & 3) && once('flank')) beat('flank', 7, [a.c, a.r], [[a.side, a.idx], [t.side, t.idx]]);
      // A unit told to hold that is being shot by something it cannot answer goes after it.
      if (t.alive > 0 && (t.stance === 'hold' || t.stance === 'overwatch') && t.ms.move > 0 && !canShoot(t, t.c, t.r, a)) t.roused = true;
      fallen(t, a);
    };

    // ---- placement
    const zone = (side) => (side === 'p' ? [0, D - 1] : [W - D, W - 1]);
    const fits = (u, c, r) => {
      if (T(c, r) === '#' || occ[r * W + c]) return false;
      if (!u.big) return true;
      const b = rearOf(c, r, u.f);
      return bigOk(T(c, r)) && bigOk(T(b[0], b[1])) && !occ[b[1] * W + b[0]];
    };
    const reserves = { p: [], e: [] };
    const placeSide = (list, side, wanted) => {
      const [z0, z1] = zone(side), front = side === 'p' ? z1 : z0;
      const set = (u, c, r) => { u.c = c; u.r = r; u.on = true; put(u); };
      const auto = [];
      for (const u of list) {
        const w = wanted && wanted[u.uid];
        if (Array.isArray(w) && Number.isInteger(w[0]) && Number.isInteger(w[1]) && w[0] >= z0 && w[0] <= z1 && w[1] >= 0 && w[1] < H && fits(u, w[0], w[1])) set(u, w[0], w[1]);
        else auto.push(u);
      }
      for (const u of auto) {
        let best = null, bs = 0;
        for (let r = 0; r < H; r++) for (let c = z0; c <= z1; c++) {
          if (!fits(u, c, r)) continue;
          const ch = T(c, r), depth = Math.abs(c - front), arm = u.def.arm;
          let s = 0;
          if (u.big) s += depth === 0 ? 4 : 0;
          else if (arm === 'armor') s += (depth === 0 ? 4 : 0) + (ch === 'c' ? -2 : 2);
          else if (arm === 'structure') s += (ch === 'c' ? 3 : 0) + (ch === 'h' ? 2 : 0);
          else if (arm === 'infantry' || arm === 'hero') {
            if (u.ms.set || u.ms.range >= 5) s += (ch === 'h' ? 4 : 0) + (ch === 'c' ? 2 : 0) + depth;
            else s += (ch === 'c' ? 3 : 0) + (ch === 'h' ? 1 : 0) + (depth === 1 ? 1 : 0) + (u.solo ? depth : 0);
          } else s += depth === 0 ? 1 : 0;                                              // fighters and capital ships: forward
          if (side === 'e' && obj) { const near = Math.max(0, 3 - cheb(c, r, obj[0], obj[1])); s += near * (arm === 'structure' ? 4 : 2); }
          s = s * 4 - Math.abs(2 * r - (H - 1));                                        // then toward the middle rows
          if (!best || s > bs) { best = [c, r]; bs = s; }
        }
        if (best) set(u, best[0], best[1]); else reserves[side].push(u);
      }
    };
    placeSide(foes, 'e', null);
    placeSide(mine, 'p', input.place && input.place[i]);
    ev.push({
      t: 'stage', i, theater: st.theater, map: map.id, flip, w: W, h: H,
      p: mine.filter(u => u.on).map(u => ({ u: u.idx, c: u.c, r: u.r, f: u.f, hid: u.hid ? 1 : 0 })),
      e: foes.map(u => ({ type: u.def.id, vet: st.enemies[u.idx].vet || 0, alive: u.alive, c: u.c, r: u.r, f: u.f, hid: u.hid ? 1 : 0 })),
      pen: mine.filter(u => u.pen < 100).map(u => u.idx), res: { p: reserves.p.map(u => u.idx), e: reserves.e.map(u => u.idx) },
    });
    beat('open', 6, [D, (H - 1) >> 1], []);
    if (!mine.length) return 'lost';
    const startHp = mine.reduce((n, u) => n + u.start * u.def.mhp, 0);
    revealNear();

    // ---- support fire
    const pickAlive = (list) => { const a = live(list); return a.length ? a[rng.int(a.length)] : null; };
    const supHit = (t, atk, pct) => { const d = hit(atk, 100, 100, 100, pct, t), down = wound(t, d); return { s: t.side, u: t.idx, dmg: d, down, alive: t.alive }; };
    const supEv = (k, u, tiles, targets, atkOf) => {
      const hits = targets.map(t => atkOf(t));
      ev.push({ t: 'sup', k, u, tiles, hits });
      beat(k === 'air' || k === 'strafe' ? 'strafe' : 'orbital', k === 'air' || k === 'strafe' ? 7 : 8, tiles[0], targets.map(t => [t.side, t.idx]));
      for (const t of targets) fallen(t, null);
    };
    const rowTiles = (r) => { const out = []; for (let c = 0; c < W; c++) out.push([c, r]); return out; };
    const inRow = (list, r) => live(list).filter(u => tilesOf(u).some(x => x[1] === r));
    const orbital = (pct) => {                                                         // one strike, by the bombardment plan
      let t = null;
      if (planId === 'concentrate') { for (const f of live(foes)) if (!t || hpLeft(f) > hpLeft(t)) t = f; }
      else t = pickAlive(foes);
      if (!t) return;
      supEv('orb', -1, [[t.c, t.r]], [t], (x) => supHit(x, ORBITAL_ATK, pct));
    };
    const dangerClose = () => {                                                        // on the enemy nearest our line; everything beside it is hit too
      let t = null, td = FAR;
      for (const f of live(foes)) { let d = FAR; for (const m of live(mine)) d = Math.min(d, cheb(m.c, m.r, ...nearTile(f, m.c, m.r))); if (d < td) { t = f; td = d; } }
      if (!t) return;
      const tiles = [[t.c, t.r]], near = (u) => tilesOf(u).some(x => cheb(x[0], x[1], t.c, t.r) <= 1);
      supEv('close', -1, tiles, live(foes).filter(near).concat(live(mine).filter(near)), (x) => (x.side === 'e' ? supHit(x, ORBITAL_ATK, 150) : supHit(x, DANGER_CLOSE_ATK, 100)));
    };
    let barrageCol = -1;
    const ground = st.theater === 'ground';
    if (ground && space === 'won') {
      for (const f of force) {
        if (f.def.arm !== 'fighter' || f.alive <= 0) continue;
        let row = input.airRow && Number.isInteger(input.airRow[i]) && input.airRow[i] >= 0 && input.airRow[i] < H ? input.airRow[i] : -1;
        if (row < 0) { let n = 0; for (let r = 0; r < H; r++) { const k = inRow(foes, r).length; if (k > n) { n = k; row = r; } } }
        if (row < 0) break;
        const pct = mul(f.def.support, MS.STRAFE_ROW_PCT), eff = efficacy(f.alive, f.def.size, f.def.slack);
        supEv('air', f.idx, rowTiles(row), inRow(foes, row), (t) => { const d = hit(f.def.atk, f.atkPct, eff, (f.def.vs && f.def.vs[t.def.arm]) || 100, pct, t), down = wound(t, d); return { s: 'e', u: t.idx, dmg: d, down, alive: t.alive }; });
      }
    }
    if (ground && space !== 'lost') {
      if (planId === 'spread' || planId === 'concentrate') for (let n = 0; n < turbo; n++) orbital(100);
      if (planId === 'barrage' && turbo > 0) { barrageCol = W; for (const f of live(foes)) for (const x of tilesOf(f)) barrageCol = Math.min(barrageCol, x[0]); }
    }
    // Support that lands at the start of a turn.
    const turnSupport = (turn) => {
      if (!ground) return;
      if (space === 'lost' && (turn === 1 || turn === 3)) {
        const rowsHeld = []; for (let r = 0; r < H; r++) if (inRow(mine, r).length) rowsHeld.push(r);
        if (rowsHeld.length) { const r = rowsHeld[rng.int(rowsHeld.length)]; supEv('strafe', -1, rowTiles(r), inRow(mine, r), (t) => supHit(t, STRAFE_ATK, 100)); }
      }
      if (space === 'lost') return;
      if (planId === 'danger' && turn >= 2 && turn - 2 < turbo) dangerClose();
      if (planId === 'barrage' && turn <= turbo) {
        const c = barrageCol + turn - 1;
        if (c >= 0 && c < W) { const tiles = []; for (let r = 0; r < H; r++) tiles.push([c, r]); supEv('barrage', -1, tiles, live(foes).concat(live(mine)).filter(u => tilesOf(u).some(x => x[0] === c)), (t) => supHit(t, ORBITAL_ATK, MS.BARRAGE_PCT)); }
      }
    };

    // ---- movement
    // Path searches are Dijkstra on a binary heap keyed cost * N + tile, so tiles leave the queue in exactly the
    // order the original linear scan took them (cheapest first, then lowest index): the same costs and the same
    // paths, ties included. Buffers are allocated once per stage (the engine also runs in a slow interpreter).
    const heap = new Int32Array(5 * N + 8);
    let heapN = 0;
    const hpush = (k) => {
      let i = heapN++;
      while (i > 0) { const p = (i - 1) >> 1; if (heap[p] <= k) break; heap[i] = heap[p]; i = p; }
      heap[i] = k;
    };
    const hpop = () => {
      const top = heap[0], k = heap[--heapN];
      let i = 0;
      for (;;) {
        let ch = 2 * i + 1;
        if (ch >= heapN) break;
        if (ch + 1 < heapN && heap[ch + 1] < heap[ch]) ch++;
        if (heap[ch] >= k) break;
        heap[i] = heap[ch]; i = ch;
      }
      if (heapN > 0) heap[i] = k;
      return top;
    };
    const rCost = new Int32Array(N), rPrev = new Int32Array(N), done = new Uint8Array(N);
    // Cheapest way from u to every tile it can reach within `budget` move points (all tiles when budget is absent).
    // Friends can be walked past; enemies cannot. Tiles beyond the budget keep a cost above it (or FAR).
    const reach = (u, budget = FAR) => {
      rCost.fill(FAR); rPrev.fill(-1); done.fill(0); heapN = 0;
      const s = u.r * W + u.c;
      rCost[s] = 0; hpush(s);
      while (heapN) {
        const key = hpop(), at = key % N;
        if (done[at]) continue;
        const ca = (key - at) / N;
        if (ca > budget) break;
        done[at] = 1;
        const c = at % W, r = (at - c) / W;
        for (let d = 0; d < 4; d++) {
          const nc = c + DIR[d][0], nr = r + DIR[d][1], sc = stepCost(u, nc, nr);
          if (!sc) continue;
          const n = nr * W + nc, o = occ[n];
          if (o && o !== u && (o.side !== u.side || o.big)) continue;
          if (ca + sc < rCost[n]) { rCost[n] = ca + sc; rPrev[n] = at; hpush(rCost[n] * N + n); }
        }
      }
      return { cost: rCost, prev: rPrev };
    };
    // How u moves, as far as a path search cares (stepCost reads nothing else).
    const profileOf = (u) => (u.ms.jump ? 0 : 1 + (u.def.arm === 'infantry' ? 0 : u.def.arm === 'armor' ? 2 : 4) + (u.ms.ignoreRough || u.kit ? 1 : 0));
    // Distance of every tile from the nearest of `sources`, for u, ignoring other units. into = the array to fill.
    const field = (u, sources, into) => {
      const cost = into || new Int32Array(N);
      cost.fill(FAR); done.fill(0); heapN = 0;
      for (const [c, r] of sources) if (c >= 0 && r >= 0 && c < W && r < H) { const n = r * W + c; if (cost[n]) { cost[n] = 0; hpush(n); } }
      while (heapN) {
        const key = hpop(), at = key % N;
        if (done[at]) continue;
        done[at] = 1;
        const c = at % W, r = (at - c) / W, here = stepCost(u, c, r) || STEP, ca = cost[at];
        for (let d = 0; d < 4; d++) {
          const nc = c + DIR[d][0], nr = r + DIR[d][1];
          if (!stepCost(u, nc, nr)) continue;
          const n = nr * W + nc;
          if (ca + here < cost[n]) { cost[n] = ca + here; hpush(cost[n] * N + n); }
        }
      }
      return cost;
    };
    // Fields toward the enemy and toward the objective are shared by every unit that moves alike, until something on
    // the side they lead to moves, arrives or falls (ver counts those changes per side). Same numbers, computed less often.
    const fieldMemo = {}, scratch = new Int32Array(N);
    const sharedField = (u, kind) => {
      const tgtSide = u.side === 'p' ? 'e' : 'p', key = profileOf(u) + kind + u.side, v = kind === 'obj' ? 0 : ver[tgtSide];
      let m = fieldMemo[key];
      if (m && m.v === v) return m.cost;
      if (!m) m = fieldMemo[key] = { v: -1, cost: new Int32Array(N) };
      field(u, kind === 'obj' ? [obj] : foeTiles(u), m.cost);
      m.v = v;
      return m.cost;
    };
    // The enemy a shows up to shoot from (c, r), or null.
    const pickTarget = (a, c, r, wantArc) => {
      const lead = a.stance === 'escort' && a.lead && a.lead.last ? a.lead.last : null;
      const opp = others(a);
      let best = null, bk = 0, bh = 0;
      for (let i = 0; i < opp.length; i++) {
        const t = opp[i];
        if (!canShoot(a, c, r, t)) continue;
        if (t === lead) return t;
        let k;
        if (a.side === 'p' && fire.id === 'focus') k = hpLeft(t);
        else if (a.side === 'p' && fire.id === 'heavy') k = -Math.floor((t.def.atk * t.atkPct * efficacy(t.alive, t.def.size, t.def.slack)) / Math.max(1, hpLeft(t) * (t.tough || 100)));   // the most firepower silenced per point of damage
        else { const [tc, tr] = nearTile(t, c, r); k = cheb(c, r, tc, tr) * 4 - (wantArc ? arcOf(c, r, t, tc, tr) : 0); }
        if (!best || k < bk || (k === bk && hpLeft(t) < bh)) { best = t; bk = k; bh = hpLeft(t); }
      }
      return best;
    };
    const foeTiles = (u) => {
      const list = live(others(u));
      return list.flatMap(tilesOf);
    };
    // Where u should go this turn: a tile index (its own = stay).
    const destination = (u, R, budget) => {
      const own = u.r * W + u.c;
      let cand = [];
      for (let n = 0; n < N; n++) {
        if (R.cost[n] > budget || (occ[n] && n !== own)) continue;
        cand.push(n);
      }
      if (u.ms.pass) {                                                                // starfighters never sit still
        const far = cand.filter(n => cheb(u.c, u.r, n % W, (n - (n % W)) / W) >= 2);
        if (far.length) cand = far;
      }
      let st2 = u.stance, wantArc = !!u.ms.pass;
      if ((st2 === 'hold' || st2 === 'overwatch') && u.roused) st2 = 'advance';
      if (st2 === 'escort' && !(u.lead && u.lead.alive > 0 && u.lead.on)) st2 = 'advance';
      if ((st2 === 'flank_l' || st2 === 'flank_r') && u.turned) { st2 = 'advance'; wantArc = true; }
      const minField = (F) => {
        let best = own, bf = cand.includes(own) ? F[own] : FAR + 1;
        for (const n of cand) if (F[n] < bf || (F[n] === bf && best !== own && R.cost[n] < R.cost[best])) { best = n; bf = F[n]; }
        return best;
      };
      if (st2 === 'advance') {
        if (!u.ms.pass && pickTarget(u, u.c, u.r, false)) return own;
        let best = -1, bs = 0;
        for (const n of cand) {
          const c = n % W, r = (n - c) / W, t = pickTarget(u, c, r, wantArc);
          if (!t) continue;
          const ch = T(c, r), [tc, tr] = nearTile(t, c, r);
          const s = (wantArc ? arcOf(c, r, t, tc, tr) * 20 : 0) * STEP + (ch === 'c' ? (u.side === 'p' && doc.id === 'methodical' ? 60 : 15) : ch === 'h' ? 10 : 0) * STEP - R.cost[n];
          if (best < 0 || s > bs) { best = n; bs = s; }
        }
        if (best >= 0) return best;
        return minField(sharedField(u, 'foe'));
      }
      if (st2 === 'assault') return minField(sharedField(u, u.side === 'p' && captures ? 'obj' : 'foe'));
      if (st2 === 'escort') return minField(field(u, tilesOf(u.lead), scratch));
      if (st2 === 'flank_l' || st2 === 'flank_r') {
        const list = live(others(u));
        let col = u.side === 'p' ? 0 : W - 1;
        for (const t of list) col = u.side === 'p' ? Math.max(col, t.c) : Math.min(col, t.c);
        const row = st2 === 'flank_l' ? 0 : H - 1;
        let wp = null;                                                                 // the passable tile nearest that corner
        for (let n = 0; n < N; n++) { const c = n % W, r = (n - c) / W; if (T(c, r) !== '#' && (!wp || cheb(c, r, col, row) < cheb(wp[0], wp[1], col, row))) wp = [c, r]; }
        const F = field(u, [wp], scratch), n = minField(F);
        if (F[n] <= 2 * STEP || n === own) u.turned = true;
        return n;
      }
      return own;
    };
    // Enemy reaction fire as u passes (c, r).
    const reactions = (u) => {
      for (const w of others(u)) {
        if (u.alive <= 0) return;
        if (w.alive <= 0 || !w.on || w.reacted || w.stance !== 'overwatch' || w.roused) continue;
        if (!canShoot(w, w.c, w.r, u)) continue;
        w.reacted = true;
        shoot(w, u, MS.OVERWATCH_PCT, true);
      }
    };
    const afterMove = (u) => {
      if (u.side === 'p' && u.c >= W - D && once('breakthrough')) beat('breakthrough', 6, [u.c, u.r], [['p', u.idx]]);
      revealNear();
    };
    const fireFrom = (u, moved) => {
      if (u.alive <= 0) return;
      if (u.stance === 'overwatch' && !u.roused && u.reacted) { u.reacted = false; return; }   // already fired this turn
      if (moved && u.ms.set) return;
      const t = pickTarget(u, u.c, u.r, u.ms.pass || u.turned);
      if (t) shoot(u, t, moved || u.ms.pass ? 100 : 100 + (u.ms.setPct || MS.SET_PCT), false);
    };
    const activate = (u) => {
      const holds = (u.stance === 'hold' || u.stance === 'overwatch') && !u.roused;
      const budget = holds ? 0 : u.ms.move * STEP;
      if (budget <= 0) { fireFrom(u, false); return; }
      const R = reach(u, budget), own = u.r * W + u.c, dest = destination(u, R, budget);
      if (dest === own) { fireFrom(u, false); return; }
      const path = [];
      for (let n = dest; n !== own; n = R.prev[n]) path.unshift(n);
      lift(u);
      const walked = [];
      for (const n of path) {
        const c = n % W, r = (n - c) / W;
        u.f = faceTo(c - u.c, r - u.r); u.c = c; u.r = r; walked.push([c, r]);
        const mark = ev.length;
        reactions(u);
        if (u.alive <= 0) { ev.splice(mark, 0, { t: 'move', s: u.side, u: u.idx, path: walked, f: u.f }); return; }   // cut down on the way
        if (ev.length > mark) { ev.splice(mark, 0, { t: 'move', s: u.side, u: u.idx, path: walked.slice(), f: u.f }); walked.length = 0; }
      }
      if (walked.length) ev.push({ t: 'move', s: u.side, u: u.idx, path: walked, f: u.f });
      put(u);
      afterMove(u);
      fireFrom(u, true);
    };
    // The AT-AT: one action per point of move: step forward, or pivot (which ends its move).
    const bigNext = (u) => {                                                           // -> 'fwd' | 'left' | 'right' | null
      const seenS = new Set(), key = (c, r, f) => (r * W + c) * 4 + f;
      const free = (c, r) => bigOk(T(c, r)) && (!occ[r * W + c] || occ[r * W + c] === u);
      let frontier = [[u.c, u.r, u.f, null]];
      seenS.add(key(u.c, u.r, u.f));
      const goal = live(others(u));
      for (let depth = 0; depth < 40 && frontier.length; depth++) {
        const next = [];
        for (const [c, r, f, first] of frontier) {
          if (first && goal.some(t => { const [tc, tr] = nearTile(t, c, r); return cheb(c, r, tc, tr) <= u.ms.range; })) return first;
          const opts = [['fwd', c + DIR[f][0], r + DIR[f][1], f], ['left', c, r, (f + 3) % 4], ['right', c, r, (f + 1) % 4]];
          for (const [act, nc, nr, nf] of opts) {
            const b = rearOf(nc, nr, nf);
            if (!free(nc, nr) || !free(b[0], b[1]) || seenS.has(key(nc, nr, nf))) continue;
            seenS.add(key(nc, nr, nf));
            next.push([nc, nr, nf, first || act]);
          }
        }
        frontier = next;
      }
      return null;
    };
    const activateBig = (u) => {
      const holds = (u.stance === 'hold' || u.stance === 'overwatch') && !u.roused;
      let moved = false;
      // Engine 8: the walker presses on one tile straight ahead whenever the ground there takes its feet. Friendly troops
      // standing in that tile pass beneath it and come out behind its rear legs (where it shields them).
      const press = () => {
        const c = u.c + DIR[u.f][0], r = u.r + DIR[u.f][1];
        if (c < 0 || r < 0 || c >= W || r >= H || !bigOk(T(c, r))) return false;
        const o = occ[r * W + c];
        if (o && (o.side !== u.side || o.big)) return false;
        const front = [u.c, u.r], rear = rearOf(u.c, u.r, u.f);
        lift(u);
        if (o) { lift(o); o.c = rear[0]; o.r = rear[1]; put(o); ev.push({ t: 'move', s: o.side, u: o.idx, path: [front, rear], f: o.f }); }
        u.c = c; u.r = r; put(u);
        ev.push({ t: 'move', s: u.side, u: u.idx, path: [[u.c, u.r]], f: u.f });
        reactions(u); afterMove(u);
        return true;
      };
      for (let step = 0; step < u.ms.move && !holds && u.alive > 0; step++) {
        if (pickTarget(u, u.c, u.r, false)) {
          if (v8 && step === 0) press();                   // it fires as steadily as if it had stood
          break;
        }
        const act = bigNext(u);
        if (!act) { if (v8 && step === 0) press(); break; }
        lift(u); moved = true;
        if (act === 'fwd') {
          u.c += DIR[u.f][0]; u.r += DIR[u.f][1]; put(u);
          ev.push({ t: 'move', s: u.side, u: u.idx, path: [[u.c, u.r]], f: u.f });
          reactions(u); afterMove(u);
        } else {
          u.f = act === 'left' ? (u.f + 3) % 4 : (u.f + 1) % 4; put(u);
          ev.push({ t: 'turnTo', s: u.side, u: u.idx, f: u.f });
          break;
        }
      }
      if (u.alive > 0) fireFrom(u, moved);
    };

    // ---- the turns
    const arrivals = () => {
      for (const side of ['p', 'e']) {
        const edge = side === 'p' ? 0 : W - 1, q = reserves[side];
        while (q.length) {
          const u = q[0], col = u.big ? edge + (side === 'p' ? 1 : -1) : edge;   // a walker needs room for its rear tile
          if (u.alive <= 0) { q.shift(); continue; }
          let spot = -1;
          for (let k = 0; k < H && spot < 0; k++) { const r = ((H - 1) >> 1) + (k % 2 ? (k + 1) >> 1 : -(k >> 1)); if (r >= 0 && r < H && fits(u, col, r)) spot = r; }
          if (spot < 0) break;
          q.shift(); u.c = col; u.r = spot; u.on = true; put(u);
          ev.push({ t: 'arrive', s: side, u: u.idx, c: col, r: spot, f: u.f });
        }
      }
    };
    for (const u of mine) u.lead = u.escortUid ? mine.find(x => x.uid === u.escortUid && x !== u) || null : null;
    let held = 0;
    for (let turn = 1; turn <= MS.MAX_TURNS; turn++) {
      ev.push({ t: 'turn', n: turn });
      arrivals();
      turnSupport(turn);
      revealNear();
      const order = [];
      for (const u of mine.concat(foes)) if (u.alive > 0 && u.on) order.push({ u, init: u.def.spd * 10 + rng.int(10) });
      order.sort((a, b) => b.init - a.init || (a.u.side === b.u.side ? a.u.idx - b.u.idx : a.u.side === 'p' ? -1 : 1));
      for (const o of order) {
        if (o.u.alive <= 0) continue;
        if (o.u.big) activateBig(o.u); else activate(o.u);
      }
      if (captures) {
        const o = occ[obj[1] * W + obj[0]];
        const clear = o && o.side === 'p' && o.alive > 0 && !live(foes).some(f => cheb(obj[0], obj[1], ...nearTile(f, obj[0], obj[1])) <= MS.HOLD_CLEAR);
        if (clear) { held++; ev.push({ t: 'hold', n: held }); if (held === 1) beat('objective', 8, obj, [['p', o.idx]]); }
        else if (held) { held = 0; ev.push({ t: 'hold', n: 0 }); }
        if (held >= MS.HOLD_TURNS) return 'won';
      }
      if (!anyAlive(foes)) return 'won';
      if (!anyAlive(mine)) return 'lost';
      if (retreatPct > 0 && mine.reduce((n, u) => n + hpLeft(u), 0) * 100 < startHp * retreatPct) { ev.push({ t: 'withdraw' }); return 'withdrawn'; }
    }
    ev.push({ t: 'stall' });
    return 'lost';
  }

  let space = 'none', result = 'win';
  const stages = [];
  const last = input.stages.length - 1;
  for (let i = 0; i <= last; i++) {
    const st = input.stages[i];
    const r = runStage(st, i, space);
    ev.push({ t: 'stageEnd', i, r });
    stages.push({ theater: st.theater, result: r });
    if (r === 'withdrawn') { result = 'withdrawn'; break; }
    if (st.theater === 'space' && i < last) { space = r; continue; }
    if (r === 'lost') { result = 'loss'; break; }
  }
  ev.push({ t: 'end', result });
  ev.push({ t: 'beat', k: 'end', w: 10, at: [0, 0], who: [] });

  const units = force.map((u, i) => ({
    uid: input.force[i].uid, start: u.start, alive: u.alive, lost: u.start - u.alive,
    hurt: u.alive > 0 && u.dmg * 2 >= u.def.mhp ? 1 : 0,
  }));
  const hash = fnv1a(JSON.stringify(ev) + '|' + JSON.stringify(units));
  return { result, space, stages, units, events: ev, hash };
}
