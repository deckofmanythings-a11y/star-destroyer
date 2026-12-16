// Real Time Combat (map engine 11, docs/MAP-COMBAT.md section 15): the same battle on a clock.
//   - engine 11 without the flag is engine 10, bit for bit; engines 7 to 10 never read the flag
//   - deterministic, pinned
//   - the timeline a viewer plays: every event stamped, in time order, moves and turns with a duration; replayed here
//     tile by tile over many seeds, every theater, size class and defend case: no two units in a tile, nobody faster
//     than their move, nobody firing faster than their reload, every stage ends, the result has the turn-based shape
//   - the rules: the option, its server action, what a battle records, and that a recorded battle replays the same way
//     whatever the option says later
import { simulateMap, MAP_ENGINE_VERSION, MAP_COMPAT_VERSIONS, mapCompatible } from '../js/engine/battle-map.js';
import { aftermath } from '../js/engine/aftermath.js';
import { genMission } from '../js/game/missiongen.js';
import { stageRounds } from '../js/game/gambits.js';
import * as R from '../js/game/rules.js';
import { UNIT_BY_ID, berthSize } from '../js/data/units.js';
import { ENEMY_BY_ID } from '../js/data/enemies.js';
import { HULLS, TRACKS, trackMaxOf, FLAGSHIP } from '../js/data/hulls.js';
import { THEATERS } from '../js/data/combat.js';
import { MAPS, MAP_BY_ID, mapClassFor } from '../js/data/maps.js';
import { TEMPLATES } from '../js/data/missions.js';
import { mapStat, mapEnemies, MAP_CLASS, scaleTiles, RT, FLAG_MOVE, DEFEND_TURNS, HOLD_TURNS, OVERWATCH_PCT, rtFoePct } from '../js/data/mapstats.js';
import { SAVE_VERSION } from '../js/data/version.js';
import { fnv1a, createRng } from '../js/engine/rng.js';
import { f, input, FORCES, FORCES_V6, stock } from './fixtures.mjs';

// Every new seed the rules pick (js/engine/rng.js randomSeed) comes from this fixed stream, as in test/rules.mjs, so this
// file is the same run every time.
{ let s = 0x51a7c0de; Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues(u) { for (let i = 0; i < u.length; i++) { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; u[i] = s; } return u; } } }); }
let bad = 0; const ok = (c, m) => { if (!c) { bad++; if (bad < 40) console.log('FAIL', m); } };
const clone = (x) => JSON.parse(JSON.stringify(x));
const DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const RT_PIN = 'd6ae3a72';                      // the pinned real-time hash (150 cases); see the end of the determinism block

ok(MAP_ENGINE_VERSION === 11 && [7, 8, 9, 10, 11].every(mapCompatible) && MAP_COMPAT_VERSIONS.length === 5, 'map engine 11, and 7 to 10 still replay');
ok(RT.turn >= 12 && RT.turn % 12 === 0 && RT.hold > 0 && RT.alone > 0 && RT.plan > 0 && RT.think > 0 && RT.idle > 0 && RT.firstJitter >= 1, 'the real-time constants are whole and positive');

// ---------- engine 11 without the flag is engine 10; older engines never read the flag ----------
const v10Force = (tier) => FORCES_V6[tier].map(x => (x.type === 'occupier' ? { ...x, size: berthSize(HULLS[tier].id, 'occupier'), alive: Math.min(x.alive, berthSize(HULLS[tier].id, 'occupier')) } : x));
const v10Input = (s, o = {}) => {
  const tier = s % 5, m = genMission(s * 6007, { tier, heroes: false });
  return { ...input(s, m.stages, v10Force(tier)), engineVersion: 10, mapClass: mapClassFor(tier), stages: m.stages.map(st => ({ ...st, enemies: mapEnemies(st.enemies, tier, st.theater) })), ...o };
};
{
  let h10 = '', h11 = '', hrt = '', differ = 0;
  for (let s = 1; s <= 150; s++) {
    const a = simulateMap(v10Input(s)), b = simulateMap(v10Input(s, { engineVersion: 11 }));
    ok(a.hash === b.hash && JSON.stringify(a) === JSON.stringify(b), 'engine 11 without the flag fights as engine 10 ' + s);
    ok(simulateMap(v10Input(s, { realtime: true })).hash === a.hash, 'engine 10 never reads the flag ' + s);
    ok(simulateMap(v10Input(s, { engineVersion: 11, realtime: false })).hash === a.hash && simulateMap(v10Input(s, { engineVersion: 11, realtime: 0 })).hash === a.hash, 'a false flag is turn-based ' + s);
    ok(b.events.every(e => e.tick === undefined && e.dur === undefined) && b.events.find(e => e.t === 'stage').rt === undefined, 'a turn-based battle carries no time stamps ' + s);
    const inp = v10Input(s, { engineVersion: 11, realtime: true }), r = simulateMap(inp), r2 = simulateMap(clone(inp));
    ok(r.hash === r2.hash && JSON.stringify(r) === JSON.stringify(r2), 'real time: same input, same battle ' + s);
    ok(JSON.stringify(aftermath(inp, r)) === JSON.stringify(aftermath(inp, r2)), 'real time: aftermath stable ' + s);
    if (r.hash !== a.hash) differ++;
    h10 += a.hash; h11 += b.hash; hrt += r.hash;
  }
  ok(fnv1a(h10) === '533121e0', 'the 0.13.0 map engine 10 hash is unchanged (and no longer waived by the version)');
  ok(fnv1a(h11) === '533121e0', 'map engine 11, turn-based: the pinned hash equals engine 10\'s (the version is not hashed)');
  ok(differ === 150, 'a real-time battle is a different battle');
  console.log('map engine 11 turn-based determinism hash (150 cases):', fnv1a(h11));
  console.log('map engine 11 real-time determinism hash (150 cases):', fnv1a(hrt));
  ok(!RT_PIN || fnv1a(hrt) === RT_PIN, 'the pinned real-time hash is unchanged: ' + fnv1a(hrt));
  ok(!!RT_PIN, 'the real-time hash is pinned');
}

// ---------- the timeline, replayed ----------
// What a viewer does with the log, checking as it goes. inp = the input, out = the battle.
const tot = { battles: 0, stages: 0, moves: 0, turnTos: 0, shots: 0, ow: 0, pd: 0, holds: 0, arrive: 0, flee: 0, sup: 0, strides: 0, res: {}, ends: {}, cls: {}, th: {}, defend: 0, maxAt: 0, lateIn: 0 };
function replay(inp, out, tag) {
  tot.battles++; tot.res[out.result] = (tot.res[out.result] || 0) + 1;
  let S = null, last = -1, turn = 0, ended = 0;
  const pOf = (u) => S.p[u], eOf = (u) => S.e[u], unitOf = (s, u) => (s === 'p' ? pOf(u) : eOf(u));
  const tilesOf = (x) => { const o = []; for (let k = 0; k < (x.len || 1); k++) o.push([x.c - DIR[x.f][0] * k, x.r - DIR[x.f][1] * k]); return o; };
  const everyone = () => [...Object.values(S.p), ...S.e];
  const mayShare = (a, b) => (a.walker && b.soft) || (b.walker && a.soft);
  const free = (x, tag2) => {
    for (const [c, r] of tilesOf(x)) {
      ok(c >= 0 && r >= 0 && c < S.w && r < S.h && S.rows[r][c] !== '#', `${tag} ${tag2}: on the map, not in a wall`);
      for (const y of everyone()) if (y !== x && y.on && y.alive > 0 && !mayShare(x, y) && tilesOf(y).some(t => t[0] === c && t[1] === r)) ok(false, `${tag} ${tag2}: two units in tile ${c},${r} at ${last}`);
    }
  };
  const mk = (side, idx, def, ms, o) => ({ side, idx, on: false, c: -1, r: -1, f: side === 'p' ? 0 : 2, alive: 1, len: 1, busy: 0, shotAt: -1e9, owAt: -1e9, arm: def.arm, soft: def.arm === 'infantry' || def.arm === 'hero', walker: !!ms.big, jump: !!ms.jump, move: ms.move, ...o });
  // The least a step into (c, r) can cost x, in move points (rough ground counted as open: a kit or a faction may make it so).
  const cost = (x, c, r) => { const ch = S.rows[r][c]; if (x.jump) return 6; if (ch === '=') return x.arm === 'infantry' || x.arm === 'armor' ? 4 : 6; if (ch === 'c') return x.arm === 'armor' ? 12 : 6; if (ch === 'h') return 12; return 6; };
  for (let i = 0; i < out.events.length; i++) {
    const e = out.events[i];
    ok(Number.isInteger(e.tick) && e.tick >= 0, `${tag} every event carries a whole time stamp (${e.t})`);
    if (e.t === 'stage') {
      const map = MAP_BY_ID[e.map], K = e.cls, KC = MAP_CLASS[K], st = inp.stages[e.i];
      ok(e.tick === 0, tag + ' a stage starts its own clock at 0');
      ok(e.rt && e.rt.turn === RT.turn && e.rt.tps === RT.tps && e.rt.limit === e.turns * RT.turn, tag + ' the stage event carries the clock');
      ok(e.turns === (st.defend && e.theater === 'aboard' ? DEFEND_TURNS[K] : KC.turns), tag + ' the limit is the turn limit, in ticks');
      const shock = inp.orders && inp.orders.doctrine === 'shock' ? 1 : 0;
      const sc = (n) => (K ? scaleTiles(n, KC.move) : n);
      S = { i: e.i, w: e.w, h: e.h, rows: e.flip ? map.rows.slice().reverse() : map.rows, p: {}, e: [], limit: e.rt.limit, theater: e.theater, hold: -1, pdAt: -1e9, K };
      inp.force.forEach((fi, u) => { const def = fi.solo ? { arm: 'hero', id: 'hero' } : UNIT_BY_ID[fi.type], ms = mapStat(def, null); S.p[u] = mk('p', u, def, ms, { move: sc(ms.move > 0 ? ms.move + shock : 0), alive: out.units[u].start }); });
      for (const x of e.p) Object.assign(S.p[x.u], { on: true, c: x.c, r: x.r, f: x.f, len: x.len || 1 });
      e.e.forEach((x, n) => { const def = ENEMY_BY_ID[x.type], ms = mapStat(def, null); S.e.push(mk('e', n, def, ms, { move: sc(ms.move), alive: x.alive, len: x.len || 1, c: x.c, r: x.r, f: x.f, on: x.c >= 0 && !e.res.e.includes(n) && !(e.foeLaunch && e.foeLaunch.q.includes(n)) })); });
      if (e.flag) S.p[e.flag.u] = mk('p', e.flag.u, { arm: 'capital' }, { move: sc(FLAG_MOVE) }, { on: true, c: e.flag.c, r: e.flag.r, f: e.flag.f, len: e.flag.len, flag: true });
      for (const x of everyone()) if (x.on) free(x, 'start');
      last = 0; turn = 0;
      tot.stages++; tot.cls[K] = (tot.cls[K] || 0) + 1; tot.th[e.theater] = (tot.th[e.theater] || 0) + 1; if (e.defend) tot.defend++;
      continue;
    }
    if (e.t === 'beat') { ok(e.tick >= last || e.k === 'end', tag + ' beats are in time order'); continue; }
    if (e.t === 'end') { ended++; continue; }
    if (e.t === 'noBoard') continue;
    if (e.t === 'stageEnd') { if (S && S.i === e.i) { ok(e.tick >= last && e.tick <= S.limit, tag + ' a stage ends inside its limit'); tot.ends[e.r] = (tot.ends[e.r] || 0) + 1; tot.maxAt = Math.max(tot.maxAt, e.tick / RT.turn); } S = null; continue; }
    ok(!!S, `${tag} ${e.t} inside a stage`); if (!S) continue;
    ok(e.tick >= last, `${tag} events are in time order (${e.t} at ${e.tick} after ${last})`);
    ok(e.tick <= S.limit, `${tag} nothing happens after the limit`);
    last = e.tick;
    if (e.t === 'turn') { ok(e.n === turn + 1 && e.tick === (e.n - 1) * RT.turn, `${tag} turn marker ${e.n} at its boundary`); turn = e.n; }
    else if (e.t === 'arrive') { const x = unitOf(e.s, e.u); ok(!x.on, tag + ' arrives once'); Object.assign(x, { on: true, c: e.c, r: e.r, f: e.f, len: e.len || x.len, busy: e.tick }); free(x, 'arrive'); tot.arrive++; if (e.from === 'doors') tot.lateIn++; ok(e.tick % RT.turn === 0, tag + ' arrivals come at the old-turn boundaries'); }
    else if (e.t === 'move') {
      const x = unitOf(e.s, e.u);
      ok(x.on && x.alive > 0, tag + ' only a unit in the fight moves');
      ok(Number.isInteger(e.dur) && e.dur >= 1, tag + ' a move has a duration');
      ok(e.tick >= x.busy, `${tag} a unit starts a step only when its last one is over (${e.tick} < ${x.busy})`);
      ok(x.move > 0, tag + ' emplacements never move');
      let c = x.c, r = x.r, sum = 0;
      for (const [nc, nr] of e.path) { ok(Math.abs(nc - c) + Math.abs(nr - r) === 1, tag + ' a step goes to a neighboring tile'); c = nc; r = nr; sum += x.len > 1 ? 6 : cost(x, c, r); }
      // Never faster than its move: the time a stride takes is at least its move-point cost at move * 6 points a turn.
      ok(e.dur >= Math.floor((sum * RT.turn) / (x.move * 6)), `${tag} ${e.s}${e.u} moves no faster than its speed (${e.path.length} tiles, cost ${sum}, move ${x.move}, ${e.dur} ticks)`);
      if (x.len > 1) ok(e.path.length === 1 && c === x.c + DIR[x.f][0] && r === x.r + DIR[x.f][1] && e.f === x.f, tag + ' a long unit goes one tile straight ahead');
      x.c = c; x.r = r; x.f = e.f; x.busy = e.tick + e.dur;
      free(x, 'move');
      tot.moves++; if (e.path.length > 1) tot.strides++;
    } else if (e.t === 'turnTo') {
      const x = unitOf(e.s, e.u);
      ok(Number.isInteger(e.dur) && e.dur >= 1, tag + ' a turn takes time'); ok(e.tick >= x.busy, tag + ' a turn starts only when the last step is over');
      ok(e.f === (x.f + 1) % 4 || e.f === (x.f + 3) % 4, tag + ' a quarter turn');
      x.f = e.f; x.c = e.c; x.r = e.r; x.busy = e.tick + e.dur;
      free(x, 'turnTo'); tot.turnTos++;
    } else if (e.t === 'shot') {
      const a = unitOf(e.s, e.u), t = unitOf(e.s === 'p' ? 'e' : 'p', e.to);
      ok(a.on && a.alive > 0 && t.on && t.alive > 0, tag + ' both ends of a shot are in the fight');
      tot.shots++;
      if (e.k & 64) { ok(a.flag && e.tick - S.pdAt >= RT.pd, tag + ' point defense keeps its cooldown'); S.pdAt = e.tick; tot.pd++; }
      else {
        // A reload is one old turn; after an overwatch reaction shot, RT.owReloadPct % of it; the flagship fires its shots one by one.
        const need = a.flag ? Math.floor(RT.turn / FLAGSHIP[inp.ship.hull].shots) : a.owAt === a.shotAt ? Math.floor((RT.turn * RT.owReloadPct) / 100) : RT.turn;
        ok(e.tick - a.shotAt >= need, `${tag} ${e.s}${e.u} fires no faster than its reload (${e.tick - a.shotAt} < ${need})`);
        a.shotAt = e.tick; if (e.k & 32) { a.owAt = e.tick; tot.ow++; }
      }
      t.alive = e.alive; if (e.alive <= 0 && !t.flag) t.on = false;
    } else if (e.t === 'sup') { tot.sup++; for (const h of e.hits) { const t = unitOf(h.s, h.u); t.alive = h.alive; if (h.alive <= 0) t.on = false; } }
    else if (e.t === 'flee') { const x = eOf(e.u); ok(x.on, tag + ' only a unit on the map jumps out'); x.on = false; tot.flee++; ok(e.tick % RT.turn === 0, tag + ' enemies jump out at the old-turn boundaries'); }
    else if (e.t === 'crippled') { S.p[e.u].on = false; }
    else if (e.t === 'hold') {
      tot.holds++;
      if (e.n === 1) { ok(S.hold < 0 && e.left === RT.hold, tag + ' holding starts once, with the time it will take'); S.hold = e.tick; }
      else if (e.n === 0) { ok(S.hold >= 0, tag + ' only a hold under way is broken'); S.hold = -1; }
      else { ok(e.n === HOLD_TURNS && S.hold >= 0 && e.tick - S.hold >= RT.hold, tag + ' the objective is decided only after RT.hold ticks without a break'); ok(out.events[i + 1].t === 'stageEnd', tag + ' and the stage ends there'); }
    }
  }
  ok(ended === 1 && out.events[out.events.length - 2].t === 'end' && out.events[out.events.length - 1].t === 'beat', tag + ' the battle ends once');
  const fought = out.events.filter(e => e.t === 'stageEnd').length;
  ok(fought === out.stages.length && fought >= 1 && fought <= inp.stages.length, tag + ' every stage begun was ended');
  ok(['win', 'loss', 'withdrawn'].includes(out.result) && out.units.length === inp.force.length && out.units.every(u => u.alive >= 0 && u.alive <= u.start && u.lost === u.start - u.alive) && typeof out.hash === 'string', tag + ' result shape');
  // The same keys a turn-based battle of this input returns.
  const tb = simulateMap({ ...inp, realtime: false });
  const keys = (o) => Object.keys(o).filter(k => !['flagship', 'fledPct', 'boarded'].includes(k)).sort().join();
  ok(keys(tb) === keys(out) && Object.keys(out.units[0] || {}).join() === Object.keys(tb.units[0] || {}).join(), tag + ' the result has the turn-based shape');
  // Lightning Strike still reads the turn markers.
  ok(stageRounds(out).length === out.stages.filter(s => !s.skipped).length + out.stages.filter(s => s.skipped).length, tag + ' turns per stage can be read from the markers');
  aftermath(inp, out);
}

// Missions of every kind on every hull (size classes 1 and 2), every doctrine, fire order, bombardment and retreat order.
{
  const ORB = ['spread', 'concentrate', 'danger', 'barrage'], DOC = ['none', 'shock', 'methodical'], FIRE = ['line', 'focus', 'heavy'];
  const STANCE = ['advance', 'assault', 'hold', 'overwatch', 'flank_l', 'flank_r', 'escort'];
  let n = 0;
  for (const tp of TEMPLATES.filter(x => !x.heroOnly)) for (let tier = Math.max(0, tp.minTier | 0); tier < 5; tier++) for (let k = 0; k < 6; k++) {
    const s = ++n, m = genMission(s * 7907 + 13, { tier, heroes: false, tpl: tp.id, diff: 1 + (s % 5) });
    const force = v10Force(tier).map((x, i) => ({ ...x, ...(s % 3 === 0 ? { stance: STANCE[(s + i) % STANCE.length], ...(STANCE[(s + i) % STANCE.length] === 'escort' ? { escort: v10Force(tier)[(i + 1) % v10Force(tier).length].uid } : {}) } : {}) }));
    if (s % 4 === 0) force.push({ uid: 'h1', solo: s % 8 ? 'boba' : 'vader', name: 'Officer', alive: 1, vet: 0 });
    const lv = s % 3, ship = { turbo: 1 + lv, hull: HULLS[tier].id, tracks: { turbo: lv, shields: lv, pd: 1 + (s % 2), flight: s % 2 }, hullPct: 40 + (s % 7) * 10, repair: s % 9 ? 0 : 1, stance: s % 2 ? 'hold' : 'advance' };
    const inp = { ...input(s, m.stages, force, { ship }), engineVersion: 11, realtime: true, mapClass: mapClassFor(tier), retreat: ['never', 'heavy', 'cautious'][s % 3],
      orders: s % 2 ? { orbital: ORB[s % 4], doctrine: DOC[s % 3], fire: FIRE[(s >> 1) % 3], support: s % 10 === 1 ? 'intel' : 'none' } : undefined,
      foePct: m.stages.map((_, i) => 40 + ((s + i) % 8) * 30),
      stages: m.stages.map(st => ({ ...st, enemies: mapEnemies(st.enemies, tier, st.theater) })) };
    replay(inp, simulateMap(inp), `${tp.id}/${tier}#${s}`);
  }
}
// The original maps (size class 0), given by id: an engine 11 battle may still be fought on one.
{
  const small = MAPS.filter(m => !m.cls && m.theater !== 'aboard');
  for (let s = 1; s <= 60; s++) {
    const tier = s % 3, m = genMission(s * 4241, { tier, heroes: true });
    const force = FORCES[tier].map((t, i) => f(t, i));
    force.push({ uid: 'h1', solo: s % 2 ? 'boba' : 'vader', name: 'Officer', alive: 1, vet: 0 });
    const stages = m.stages.map((st, i) => { const list = small.filter(x => x.theater === st.theater); return { ...st, map: { id: list[(s + i) % list.length].id, flip: s % 2 } }; });
    const inp = input(s, stages, force, { engineVersion: 11, realtime: true, ship: { turbo: tier + 1 } });
    const out = simulateMap(inp);
    ok(out.events.filter(e => e.t === 'stage').every(e => e.cls === 0 && e.rt.limit === 20 * RT.turn), 'class 0 maps keep their 20 turns ' + s);
    replay(inp, out, 'cls0#' + s);
  }
}
// Attacks on the flagship: defend stages in space (enemy hangars, the boarding check) and aboard (late arrivals, the
// enemy going for the objective, the time limit that wins).
{
  const now = 1_800_000_000_000;
  let n = 0, boarded = 0, timeup = 0, heldLost = 0;
  for (const hull of HULLS.map(h => h.id)) for (const kind of ['assault', 'boarding', 'raid']) for (let k = 0; k < 8; k++) {
    const rng = createRng(0x51a7 + (++n) * 7919);
    const g = R.newGame(now, 'Sim'); g.ship.hull = hull;
    for (const t of TRACKS) g.ship.tracks[t.id] = Math.floor(trackMaxOf(hull, t.id) / 2);
    stock(g, { seats: 1, seed: n });
    const went = g.units.filter((_, i) => (i + k) % 3 === 0).map(u => u.uid);
    const att = R.makeAttack(g, { kind, faction: k % 2 ? 'rebels' : 'pirates', goal: ['prisoner', 'prototype', 'reactor', 'intel'][k % 4], diff: 2 + (k % 3), seed: rng.next(), at: now, went, after: { name: 'Sim', planet: 'Sim' }, patch: true });
    if (k % 4 === 3) for (const st of att.stages) st.foePct = Math.max(1, st.foePct * 4);   // some the Captain loses
    g.options = { realtime: true };
    const inp = R.attackInput(g, att, {}, rng.next());
    ok(inp.realtime === true && inp.engineVersion === 11, 'an attack is fought in real time when the option is on');
    const out = simulateMap(inp);
    replay(inp, out, `attack ${hull} ${kind}#${k}`);
    if (out.boarded) boarded++;
    if (out.events.some(e => e.t === 'timeup')) timeup++;
    if (out.events.some(e => e.t === 'hold' && e.s === 'e' && e.n === HOLD_TURNS)) heldLost++;
    // A late unit comes in at the boundary its turn started at.
    const stg = out.events.filter(e => e.t === 'stage');
    for (const sv of stg) for (const l of sv.late || []) { const i0 = out.events.indexOf(sv), a = out.events.slice(i0).find(e => e.t === 'arrive' && e.s === 'p' && e.u === l.u); if (a) ok(a.tick >= (l.at - 1) * RT.turn && a.from === 'doors', 'a late unit arrives no sooner than its turn'); }
  }
  ok(boarded > 5 && timeup > 3, `attacks: ${boarded} boarded, ${timeup} held out to the limit, ${heldLost} lost to a held objective`);
}
console.log(`real time, replayed: ${tot.battles} battles ${JSON.stringify(tot.res)}, ${tot.stages} stages ${JSON.stringify(tot.th)} by class ${JSON.stringify(tot.cls)} (${tot.defend} defend), ends ${JSON.stringify(tot.ends)}`);
console.log(`  ${tot.moves} steps (${tot.strides} past a friend), ${tot.turnTos} turns, ${tot.shots} shots (${tot.ow} overwatch, ${tot.pd} point defense), ${tot.arrive} arrivals (${tot.lateIn} by the doors), ${tot.flee} jumps, ${tot.sup} support strikes, ${tot.holds} hold events, longest stage ${tot.maxAt.toFixed(1)} turns`);
ok(['space', 'ground', 'objective', 'aboard'].every(t => tot.th[t] > 20) && tot.cls[0] > 20 && tot.cls[1] > 20 && tot.cls[2] > 20 && tot.defend > 50, 'every theater, size class and defend case was fought');
ok(tot.ow > 20 && tot.pd > 5 && tot.turnTos > 20 && tot.flee > 5 && tot.sup > 20 && tot.holds > 20 && tot.lateIn > 5 && tot.strides > 5, 'every real-time rule was exercised');
ok(['won', 'lost', 'withdrawn'].every(r => tot.ends[r] > 5), 'stages end every way');

// ---------- the rules: the option, the action, the record ----------
{
  const now = 1_800_000_000_000;
  const fresh = (hull = 'victory', seed = 1) => { const g = R.newGame(now, 'Clockwork'); g.ship.hull = hull; for (const t of TRACKS) g.ship.tracks[t.id] = Math.floor(trackMaxOf(hull, t.id) / 2); stock(g, { seats: 1, seed }); return g; };
  const fails = (fn, re, m) => { try { fn(); ok(false, m + ' should be refused'); } catch (e) { ok(e instanceof R.GameError && re.test(e.message), m + ' -> ' + e.message); } };
  const g = fresh();
  ok(g.v === SAVE_VERSION && SAVE_VERSION === 8 && g.options === undefined && R.realtimeOn(g) === false, 'a new save has no options: Real Time Combat is off, and the save version did not move');
  ok(JSON.stringify(R.optionsOf(g)) === '{"realtime":false}', 'optionsOf reads a missing field as off');
  fails(() => R.setOption(g, 'turbo', true), /Unknown option/, 'an unknown option');
  fails(() => R.setOption(g, '__proto__', true), /Unknown option/, 'a prototype key');
  fails(() => R.setOption(g, 'realtime', 'yes'), /on or off/, 'a value that is not true or false');
  fails(() => R.setOption(g, 'realtime', 1), /on or off/, 'a number');
  ok(g.options === undefined, 'a refused action changes nothing');
  ok(JSON.stringify(R.setOption(g, 'realtime', true)) === '{"options":{"realtime":true}}' && g.options.realtime === true && R.realtimeOn(g), 'setOption switches it on and answers with the options');
  ok(JSON.stringify(R.migrate(clone(g), now).options) === '{"realtime":true}' && R.migrate(clone(g), now).v === SAVE_VERSION, 'migrate keeps the option');
  ok(R.setOption(g, 'realtime', false).options.realtime === false && !('realtime' in g.options) && !R.realtimeOn(g), 'and off again (the key is removed)');
  for (const junk of [null, 7, 'x', [], { realtime: 'true' }, { realtime: 1 }]) { const h = fresh(); h.options = junk; ok(!R.realtimeOn(h), 'a malformed options field reads as off'); R.setOption(h, 'realtime', true); ok(R.realtimeOn(h), 'and setOption repairs it'); }

  // A mission: off -> a turn-based input with no flag; on -> recorded in the input, the log and the replay.
  const deal = (h, seed, tpl) => { const m = genMission(seed, { tier: R.tier(h), heroes: false, diff: 3, tpl, scale: R.foeScale(h.ship) }), offer = { id: 'm' + seed, ...m }; h.board.offers.push(offer); return offer; };
  const fight = (h, offer) => R.runMission(h, { mission: offer.id, units: R.autoPick(h, offer, now), solo: [], retreat: 'never' }, now, { map: true });
  const tpls = ['sweep', 'blockade', 'garrison', 'assault'];
  let rtWins = 0;
  for (let k = 0; k < 12; k++) {
    const a = fresh(HULLS[1 + (k % 4)].id, k + 1), off = fight(a, deal(a, 5000 + k, tpls[k % 4]));
    ok(off.input.realtime === undefined && off.input.engineVersion === 11 && off.battle.events.every(e => e.tick === undefined) && a.log[0].rt === undefined, 'option off: a turn-based battle, nothing recorded ' + k);
    const b = fresh(HULLS[1 + (k % 4)].id, k + 1); R.setOption(b, 'realtime', true);
    const on = fight(b, deal(b, 5000 + k, tpls[k % 4]));
    ok(on.input.realtime === true && on.input.engineVersion === 11 && on.report.input === on.input && on.battle.events.every(e => Number.isInteger(e.tick)) && b.log[0].rt === 1, 'option on: fought in real time, and the input and the log say so ' + k);
    ok(on.report.hash === on.battle.hash, 'the report carries the real-time hash ' + k);
    // The fitted real-time enemy strength (RT_FOE_PCT) is in the recorded input, on top of the turn-based figure.
    ok(on.input.foePct.every((p, i) => p === Math.max(1, Math.floor((off.input.foePct[i] * rtFoePct(R.tier(b), tpls[k % 4], 3)) / 100))), 'the recorded enemy strength is the turn-based one x RT_FOE_PCT ' + k);
    // The client's check, and a replay long after the option was switched off: only the recorded input is read.
    R.setOption(b, 'realtime', false);
    const stored = clone(on.report.input), again = simulateMap(stored);
    ok(again.hash === on.report.hash && JSON.stringify(again.events) === JSON.stringify(on.battle.events), 'a recorded real-time mission replays to the same hash after the option is switched off ' + k);
    ok(simulateMap(clone(off.report.input)).hash === off.report.hash, 'and a recorded turn-based mission replays turn-based ' + k);
    R.setOption(a, 'realtime', true);
    ok(simulateMap(clone(off.report.input)).hash === off.report.hash, 'whatever the option is now ' + k);
    ok(simulateMap({ ...stored, realtime: false }).hash !== on.report.hash, 'the flag is what decides ' + k);
    if (on.battle.result === 'win') rtWins++;
    if (on.report.gambit) ok(Array.isArray(on.report.gambit.checks), 'a Gambit is judged on a real-time battle ' + k);
  }
  ok(rtWins >= 6, 'real-time missions are won: ' + rtWins + ' of 12');

  // An attack on the flagship follows the option at the time it is fought.
  {
    const a = fresh('imperial', 3);
    a.attack = R.makeAttack(a, { kind: 'boarding', faction: 'rebels', goal: 'bridge', diff: 3, seed: 4242, at: now, went: [], after: { name: 'Test', planet: 'Nowhere' }, patch: true });
    ok(R.attackInput(a, a.attack, {}, 1).realtime === undefined, 'option off: the attack input has no flag');
    ok(R.setOption(a, 'realtime', true).options.realtime, 'the option may be switched with an attack pending');
    ok(R.attackInput(a, a.attack, {}, 1).realtime === true, 'option on: the planner\'s input says real time too');
    const r = R.defendAttack(a, {}, now + 1000);
    ok(r.input.realtime === true && r.battle.events.every(e => Number.isInteger(e.tick)) && a.log[0].rt === 1 && a.attack === null, 'the attack was fought in real time and recorded so');
    R.setOption(a, 'realtime', false);
    ok(simulateMap(clone(r.report.input)).hash === r.report.hash, 'and replays the same with the option off');
  }
  // A Deep Strike: the option is on the Captain's save, not the run's; every fight of the run follows it.
  {
    const a = fresh('victory', 5);
    a.pastShips.push({ hull: 'arquitens', name: 'Old Faithful', from: now, to: now });
    R.setOption(a, 'realtime', true);
    R.runStart(a, 0, now);
    ok(a.run.options === undefined, 'the run carries no options of its own');
    const r = a.run, o = r.board.offers[0];
    const arms = new Set(o.stages.flatMap(s => THEATERS[s.theater].arms));
    const units = r.units.filter(u => arms.has(UNIT_BY_ID[u.type].arm)).map(u => u.uid), solo = arms.has('hero') ? r.heroes.map(h => h.uid) : [];
    const res = R.runDeploy(a, { mission: o.id, units, solo, retreat: 'never' }, now, { map: true });
    ok(res.input.realtime === true && res.battle.events.every(e => Number.isInteger(e.tick)), 'a Deep Strike fight is fought in real time');
    ok(simulateMap(clone(res.report.input)).hash === res.report.hash, 'and replays from its record');
    const b = fresh('victory', 5); b.pastShips.push({ hull: 'arquitens', name: 'Old Faithful', from: now, to: now }); R.runStart(b, 0, now);
    const o2 = b.run.board.offers[0], arms2 = new Set(o2.stages.flatMap(s => THEATERS[s.theater].arms));
    const res2 = R.runDeploy(b, { mission: o2.id, units: b.run.units.filter(u => arms2.has(UNIT_BY_ID[u.type].arm)).map(u => u.uid), solo: arms2.has('hero') ? b.run.heroes.map(h => h.uid) : [], retreat: 'never' }, now, { map: true });
    ok(res2.input.realtime === undefined, 'option off: a turn-based Deep Strike fight');
  }
  // Without map combat (the lane engine) the option does nothing.
  { const a = fresh('raider', 9); R.setOption(a, 'realtime', true); const r = R.runMission(a, (() => { const o = deal(a, 77, 'sweep'); return { mission: o.id, units: R.autoPick(a, o, now), solo: [], retreat: 'never' }; })(), now, {}); ok(r.input.realtime === undefined, 'a lane battle is never real time'); }
}

console.log(bad ? `realtime: ${bad} failures` : 'realtime ok'); process.exit(bad ? 1 : 0);
