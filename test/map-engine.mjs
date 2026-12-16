// The map engine (engine/battle-map.js): deterministic, and its event log alone is enough to replay
// the battle. The replayer below is what a client does; every rule it checks is a rule the engine must keep.
import { simulateMap, MAP_ENGINE_VERSION } from '../js/engine/battle-map.js';
import { aftermath } from '../js/engine/aftermath.js';
import { genMission } from '../js/game/missiongen.js';
import { UNIT_BY_ID } from '../js/data/units.js';
import { ENEMY_BY_ID } from '../js/data/enemies.js';
import { MAP_BY_ID, deployCols } from '../js/data/maps.js';
import { mapStat, MAX_TURNS, MAP_CLASS, scaleTiles } from '../js/data/mapstats.js';
import { fnv1a } from '../js/engine/rng.js';
import { f, input, FORCES, FORCES_V6 } from './fixtures.mjs';
import { mapClassFor, MAP_SIZE } from '../js/data/maps.js';
import { mapEnemies, footprint, FLAG_RANGE, PD_RANGE, FLEE_FROM_TURN, FLEE_HP_PCT } from '../js/data/mapstats.js';

const FLAG_PIN = 'e78e4249';            // 0.12.0 section 12 second part: hunters go for the flagship, lighter hull (was b2780448, e36e2ae1)
// Every new seed the rules pick (js/engine/rng.js randomSeed) comes from this fixed stream, as in test/rules.mjs, so this
// file is the same run every time.
{ let s = 0x51a7c0de; Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues(u) { for (let i = 0; i < u.length; i++) { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; u[i] = s; } return u; } } }); }
let bad = 0; const ok = (c, m) => { if (!c) { bad++; if (bad < 40) console.log('FAIL', m); } };
const DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const cheb = (a, b, c, d) => Math.max(Math.abs(a - c), Math.abs(b - d));

// Replays a log, checking it. Returns totals.
function replay(inp, out, tag) {
  const tot = { shots: 0, moves: 0, turns: 0, flank: 0, cover: 0, beats: 0, stages: 0, capTurns: 0, capShots: 0, flagShots: 0, pdShots: 0, launches: 0, fled: 0, crippled: 0, shared: 0 };
  const alive = inp.force.map(x => x.alive);
  let S = null;
  const v9 = inp.engineVersion >= 9;
  const statOf = (s, u) => (s === 'p' ? S.pstat[u] : S.e[u].ms);
  // Engine 9: a unit's length comes from the log (len on the stage entry or the arrival); before 9 only walkers had two tiles.
  const lenOf = (s, u) => { const x = s === 'p' ? S.p[u] : S.e[u]; return x.len || (statOf(s, u).big ? 2 : 1); };
  const bigOf = (s, u) => lenOf(s, u) > 1;
  const tiles = (x, big) => { const n = big ? x.len || 2 : 1, out = []; for (let k = 0; k < n; k++) out.push([x.c - DIR[x.f][0] * k, x.r - DIR[x.f][1] * k]); return out; };
  const scaled = (n) => (S.cls ? scaleTiles(n, MAP_CLASS[S.cls].range) : n);
  const gun = (x) => { const h = x.cap ? ((x.len || 1) - 1) >> 1 : 0; return [x.c - DIR[x.f][0] * h, x.r - DIR[x.f][1] * h]; };
  const sideOf = (f, dx, dy) => { const d = DIR[f], dot = dx * d[0] + dy * d[1], cross = Math.abs(dx * d[1] - dy * d[0]); return dot >= cross ? 0 : -dot > cross ? 2 : 1; };
  const posOf = (s, u) => (s === 'p' ? S.p[u] : S.e[u]);
  // Engine 9: a walker and a soft unit (infantry, officer) may share a tile; nothing else ever does.
  const softOf = (s, u) => { if (s === 'e') return ['infantry', 'hero'].includes(ENEMY_BY_ID[S.e[u].type].arm); const fi = inp.force[u]; return !!fi && (!!fi.solo || UNIT_BY_ID[fi.type].arm === 'infantry'); };
  const walkerOf = (s, u) => !!statOf(s, u).big;
  const mayShare = (a, b) => v9 && ((walkerOf(...a) && softOf(...b)) || (walkerOf(...b) && softOf(...a)));
  const occupied = (c, r, but, who) => {
    for (const [s, list] of [['p', Object.entries(S.p)], ['e', S.e.map((x, i) => [i, x])]]) for (const [u, x] of list) {
      if (x === but || !x.on || x.alive <= 0) continue;
      if (tiles(x, bigOf(s, +u)).some(t => t[0] === c && t[1] === r) && !(who && mayShare(who, [s, +u]))) return true;
    }
    return false;
  };
  const tch = (c, r) => (c < 0 || r < 0 || c >= S.w || r >= S.h ? '#' : S.rows[r][c]);
  for (const e of out.events) {
    if (e.t === 'stage') {
      tot.stages++;
      const map = MAP_BY_ID[e.map]; ok(!!map && map.theater === e.theater, tag + ' map fits theater');
      const rows = e.flip ? map.rows.slice().reverse() : map.rows;
      S = { w: e.w, h: e.h, rows, p: {}, e: [], pstat: {}, turn: 0, cls: e.cls || 0, turns: e.turns || MAX_TURNS, flag: null };
      ok(rows.length === e.h && rows[0].length === e.w, tag + ' map size');
      ok(v9 ? e.cls === map.cls && e.turns === MAP_CLASS[map.cls].turns : !map.cls && e.cls === undefined, tag + ' map class matches the engine version');
      const D = deployCols(e.w);
      for (const x of e.p) {
        const fi = inp.force[x.u], def = fi.solo ? { arm: 'hero', id: 'hero' } : UNIT_BY_ID[fi.type];
        S.pstat[x.u] = mapStat(def, null);
        S.p[x.u] = { c: x.c, r: x.r, f: x.f, on: true, alive: alive[x.u], len: x.len };
        ok(x.c >= 0 && x.c < D, tag + ' player starts in the deploy zone');
      }
      for (const u of e.res.p) { const fi = inp.force[u]; S.pstat[u] = mapStat(fi.solo ? { arm: 'hero' } : UNIT_BY_ID[fi.type], null); S.p[u] = { c: -1, r: -1, f: 0, on: false, alive: alive[u] }; }
      if (e.flag) {
        // Engine 9: the flagship, a capital ship of the Captain's, index input.force.length, bow in the deploy zone facing east.
        const x = e.flag; ok(v9 && e.theater === 'space' && x.u === inp.force.length && inp.ship && inp.ship.hull, tag + ' only an engine 9 Space Battle with a hull has a flagship');
        ok(x.f === 0 && x.c < D && x.c - (x.len - 1) >= 0 && x.hp > 0 && x.hp <= x.max && x.vlen >= x.len, tag + ' the flagship starts in the deploy zone, facing east');
        S.pstat[x.u] = { range: FLAG_RANGE, move: 1 };
        S.p[x.u] = S.flag = { c: x.c, r: x.r, f: x.f, on: true, alive: 1, len: x.len, cap: true, flag: true };
        ok(e.launch && e.launch.per >= 1 && e.p.length <= e.launch.per && e.launch.q.every(u => !e.p.some(y => y.u === u)), tag + ' only the first squadrons start on the map');
        S.hangar = e.launch.q.slice(); S.per = e.launch.per;
        for (const u of S.hangar) { const fi = inp.force[u]; S.pstat[u] = mapStat(UNIT_BY_ID[fi.type], null); S.p[u] = { c: -1, r: -1, f: 0, on: false, alive: alive[u] }; }
      } else ok(!e.launch, tag + ' no flagship, no hangar');
      e.e.forEach((x, n) => { const d = ENEMY_BY_ID[x.type]; S.e.push({ type: x.type, hpl: x.alive * d.mhp, c: x.c, r: x.r, f: x.f, on: !e.res.e.includes(n), alive: x.alive, ms: mapStat(d, null), len: x.len, cap: v9 && d.arm === 'capital' }); if (!e.res.e.includes(n)) ok(x.c >= e.w - D, tag + ' enemy starts in its zone'); if (x.len) ok(v9 && (d.arm === 'capital' || mapStat(d, null).big), tag + ' only capital ships and walkers are long'); });
      S.hp0 = S.e.reduce((n, x) => n + x.hpl, 0);
      for (const [s, list] of [['p', Object.entries(S.p)], ['e', S.e.map((x, n) => [n, x])]]) for (const [u, x] of list) {
        if (!x.on) continue;
        for (const t of tiles(x, bigOf(s, +u))) { ok(tch(t[0], t[1]) !== '#', tag + ' starts on a passable tile'); ok(!occupied(t[0], t[1], x, [s, +u]), tag + ' no two units share a start tile'); }
      }
    } else if (e.t === 'turn') {
      S.turn = e.n; tot.turns++; ok(e.n <= S.turns, tag + ' turn limit');
      for (const x of S.e) x.f0 = x.f;                                     // a capital ship turns at most a quarter turn a turn
      if (S.flag) { S.flag.f0 = S.flag.f; S.pd = 0; S.launched = 0; }
    }
    else if (e.t === 'arrive') {
      const x = posOf(e.s, e.u); ok(!x.on, tag + ' arrives once'); x.c = e.c; x.r = e.r; x.f = e.f; x.on = true; if (e.len) x.len = e.len; ok(!occupied(e.c, e.r, x, [e.s, e.u]) && tch(e.c, e.r) !== '#', tag + ' arrives on a free tile');
      if (e.from === 'hangar') {
        tot.launches++; S.launched++;
        ok(S.flag && S.flag.on && S.turn >= 2 && S.hangar[0] === e.u, tag + ' squadrons leave the hangar in launch order, from turn 2');
        ok(S.launched <= S.per, tag + ' the launch rate is respected');
        S.hangar.shift();
      }
    }
    else if (e.t === 'move') {
      tot.moves++;
      const x = posOf(e.s, e.u), big = bigOf(e.s, e.u);
      ok(x.on && x.alive > 0, tag + ' only living units on the map move');
      for (const [c, r] of e.path) {
        ok(Math.abs(c - x.c) + Math.abs(r - x.r) === 1, tag + ' a move goes one tile at a time');
        if (x.cap) ok(c - x.c === DIR[e.f][0] && r - x.r === DIR[e.f][1] && e.f === x.f, tag + ' a capital ship moves only straight ahead');
        ok(tch(c, r) !== '#', tag + ' a move stays on passable tiles');
        x.c = c; x.r = r;
      }
      x.f = e.f;
      // The unit may have been shot down on the way; if it survives it must end on a free tile (checked at its next event).
      x.check = true;
      if (big) for (const t of tiles(x, true)) ok(tch(t[0], t[1]) !== '#', tag + ' every tile of a long unit is passable');
    } else if (e.t === 'turnTo') {
      const x = posOf(e.s, e.u);
      ok(bigOf(e.s, e.u) || x.cap, tag + ' only walkers and capital ships pivot');
      if (x.cap) { tot.capTurns++; ok((e.f - x.f0 + 4) % 4 !== 2 && (x.f0 === x.f || x.f0 === undefined), tag + ' a capital ship turns once a turn, a quarter turn at most'); }
      x.f = e.f; if (v9) { ok(Number.isInteger(e.c) && Number.isInteger(e.r), tag + ' engine 9 turns carry the front tile'); x.c = e.c; x.r = e.r; }
      for (const t of tiles(x, bigOf(e.s, e.u))) ok(tch(t[0], t[1]) !== '#', tag + ' a turn ends on passable tiles');
    }
    else if (e.t === 'shot') {
      tot.shots++; if (e.k & 3) tot.flank++; if (e.k & 4) tot.cover++;
      const a = posOf(e.s, e.u), ts = e.s === 'p' ? 'e' : 'p', t = posOf(ts, e.to);
      ok(a.on && a.alive > 0, tag + ' shooter is alive and on the map');
      ok(t.on && t.alive > 0, tag + ' target is alive and on the map');
      const [gc, gr] = gun(a), near = tiles(t, bigOf(ts, e.to)).reduce((b, q) => (cheb(gc, gr, q[0], q[1]) < cheb(gc, gr, b[0], b[1]) ? q : b));
      const d = cheb(gc, gr, near[0], near[1]), rng = scaled(statOf(e.s, e.u).range) + scaled(1);
      if (e.k & 64) {
        // Point defense: the flagship, once a turn, at a starfighter close to any of its tiles.
        tot.pdShots++; S.pd++;
        const fn = tiles(a, true).reduce((b, q) => (cheb(t.c, t.r, q[0], q[1]) < cheb(t.c, t.r, b[0], b[1]) ? q : b));
        ok(a.flag && S.pd === 1 && ENEMY_BY_ID[S.e[e.to].type].arm === 'fighter' && cheb(t.c, t.r, fn[0], fn[1]) <= scaled(PD_RANGE) && inp.ship.tracks.pd > 0, tag + ' point defense: once a turn, close, at a starfighter, only with the batteries');
      } else {
        ok(d <= rng, tag + ` shot within range (${d} > ${rng})`);
        if (a.cap) { tot.capShots++; ok(sideOf(a.f, near[0] - gc, near[1] - gr) !== 2, tag + ' a capital ship never fires into its rear arc'); }
      }
      if (a.flag) tot.flagShots++;
      ok(e.dmg >= 1 && e.alive === t.alive - e.down, tag + ' shot bookkeeping');
      ok(!((e.k & 1) && (e.k & 2)) && !((e.k & 4) && (e.k & 3)), tag + ' flank, rear and cover exclude each other');
      t.alive = e.alive; if (ts === 'p') alive[e.to] = e.alive; else t.hpl = e.alive > 0 ? t.hpl - e.dmg : 0;
    } else if (e.t === 'sup') {
      for (const h of e.hits) { const t = posOf(h.s, h.u); ok(t.on && h.alive === t.alive - h.down, tag + ' support bookkeeping'); t.alive = h.alive; if (h.s === 'p') alive[h.u] = h.alive; else t.hpl = h.alive > 0 ? t.hpl - h.dmg : 0; }
    } else if (e.t === 'crippled') {
      tot.crippled++; ok(S.flag && S.flag.alive === 0 && e.u === inp.force.length, tag + ' the flagship is crippled at 0 hull points'); S.flag.on = false; S.crippledAt = true;
    } else if (e.t === 'flee') {
      tot.fled++; const x = S.e[e.u];
      ok(v9 && e.s === 'e' && x.on && x.alive > 0 && ENEMY_BY_ID[x.type].hyper && S.turn >= FLEE_FROM_TURN, tag + ' only a hyperspace-capable enemy on the map flees, from turn 3');
      const left = S.e.reduce((n, y) => n + (y.gone ? 0 : y.hpl), 0);
      ok(left * 100 < S.hp0 * FLEE_HP_PCT, tag + ` enemies flee only below the threshold (${left} of ${S.hp0})`);
      x.on = false; x.gone = true;
    } else if (e.t === 'stageEnd') {
      if (S.crippledAt) ok(e.r === 'lost', tag + ' a crippled flagship loses the stage');
    } else if (e.t === 'beat') { tot.beats++; ok(e.w >= 1 && e.w <= 10 && Array.isArray(e.at), tag + ' beat shape'); }
    if (S && (e.t === 'turn' || e.t === 'stageEnd')) {
      // At every turn boundary: nobody overlaps (engine 9: but a walker over infantry or an officer; never two walkers, never two others).
      const seen = new Map();
      for (const [s, list] of [['p', Object.entries(S.p)], ['e', S.e.map((x, n) => [n, x])]]) for (const [u, x] of list) {
        if (!x.on || x.alive <= 0) continue;
        for (const t of tiles(x, bigOf(s, +u))) {
          const k = t[0] + ',' + t[1], here = seen.get(k) || [];
          for (const o of here) { ok(mayShare(o, [s, +u]), tag + ' two units on one tile at ' + k); tot.shared++; }
          here.push([s, +u]); seen.set(k, here); ok(tch(t[0], t[1]) !== '#', tag + ' unit inside a wall');
        }
      }
    }
  }
  out.units.forEach((u, n) => ok(u.alive === alive[n], tag + ' final strength matches the log'));
  return tot;
}

// ---- many missions: determinism and a clean log
const hashes = new Set(); let all = '';
const sum = { shots: 0, moves: 0, turns: 0, flank: 0, cover: 0, beats: 0, stages: 0 }, results = { win: 0, loss: 0, withdrawn: 0 };
const STANCES = ['advance', 'assault', 'hold', 'overwatch', 'flank_l', 'flank_r', 'escort'];
const ORB = ['spread', 'concentrate', 'danger', 'barrage'], DOC = ['standard', 'shock', 'methodical'], FIRE = ['line', 'focus', 'heavy'];
for (let s = 1; s <= 300; s++) {
  const tier = s % 3, m = genMission(s * 7919, { tier, heroes: true });
  const force = FORCES[tier].map((t, i) => f(t, i, { ...(i === 0 ? { hero: { id: 'kallus', lvl: 1 } } : {}), ...(s % 4 === 0 ? { stance: STANCES[(s + i) % STANCES.length], escort: 'u0' } : {}) }));
  force.push({ uid: 'h1', solo: s % 2 ? 'boba' : 'vader', name: 'Officer', alive: 1, vet: 0 });
  const inp = input(s, m.stages, force, { ship: { turbo: tier + 1 }, retreat: ['never', 'heavy', 'cautious'][s % 3], orders: s % 5 === 0 ? { orbital: ORB[s % 4], doctrine: DOC[s % 3], fire: FIRE[(s >> 1) % 3], support: s % 10 === 0 ? 'intel' : 'none' } : undefined });
  const a = simulateMap(inp), b = simulateMap(JSON.parse(JSON.stringify(inp)));
  ok(a.hash === b.hash, 'hash stable ' + s);
  ok(['win', 'loss', 'withdrawn'].includes(a.result), 'result ' + s);
  results[a.result]++;
  for (const u of a.units) ok(u.alive >= 0 && u.lost >= 0 && u.alive <= u.start, 'unit bounds ' + s);
  ok(JSON.stringify(aftermath(inp, a)) === JSON.stringify(aftermath(inp, b)), 'aftermath runs on a map battle ' + s);
  const t = replay(inp, a, '#' + s);
  for (const k of Object.keys(sum)) sum[k] += t[k];
  hashes.add(a.hash); all += a.hash;
}
ok(hashes.size > 290, 'seeds give different battles');
ok(results.win > 20, 'the Captain wins some: ' + JSON.stringify(results));
{ // an outmatched force loses
  let lost = 0;
  for (let s = 1; s <= 60; s++) { const m = genMission(s * 104729, { tier: 2, heroes: true }); const inp = input(s, m.stages, [f('navy_trooper', 0), f('tie_ln', 1)]); const out = simulateMap(inp); replay(inp, out, 'weak#' + s); if (out.result === 'loss') lost++; }
  ok(lost > 30, 'two weak units lose most Victory-class missions: ' + lost + '/60');
}
ok(sum.flank > 50 && sum.cover > 50, 'flanks and cover both occur');
{ // the Droid Army (0.10.0): every template it is dealt on, both engines, a clean log, and through the rules as the server runs it
  const { TEMPLATES } = await import('../js/data/missions.js');
  const { simulate } = await import('../js/engine/battle.js');
  const R = await import('../js/game/rules.js');
  const { stock } = await import('./fixtures.mjs');
  const { HULLS } = await import('../js/data/hulls.js');
  const tpls = TEMPLATES.filter(t => t.factions.includes('droids')).map(t => t.id);
  ok(tpls.length >= 5, 'the Droid Army is dealt on several mission types: ' + tpls.join(','));
  const seen = new Set(), res = { win: 0, loss: 0, withdrawn: 0 };
  for (let s = 1; s <= 90; s++) {
    const tier = s % 3, tpl = tpls[s % tpls.length], m = genMission(s * 4241, { tier: tier + (tpl === 'assault' ? 1 : 0), heroes: true, tpl, faction: 'droids' });
    ok(m.faction === 'droids' && m.stages.every(st => st.enemies.length && st.enemies.every(e => ENEMY_BY_ID[e.type] && ENEMY_BY_ID[e.type].faction === 'droids')), 'droid mission holds only droids ' + s);
    m.stages.forEach(st => st.enemies.forEach(e => seen.add(e.type)));
    const force = FORCES[tier].map((t, i) => f(t, i));
    force.push({ uid: 'h1', solo: s % 2 ? 'boba' : 'vader', name: 'Officer', alive: 1, vet: 0 });
    const inp = input(s, m.stages, force, { ship: { turbo: tier + 1 } });
    const a = simulateMap(inp), b = simulateMap(JSON.parse(JSON.stringify(inp))), l = simulate({ ...inp, engineVersion: input(0, [], []).engineVersion });
    ok(a.hash === b.hash && ['win', 'loss', 'withdrawn'].includes(a.result) && ['win', 'loss', 'withdrawn'].includes(l.result), 'droid battle stable ' + s);
    aftermath(inp, a); replay(inp, a, 'droids#' + s); res[a.result]++;
  }
  ok(['dro_b1', 'dro_b2', 'dro_vulture', 'dro_munificent', 'dro_tactical'].every(id => seen.has(id)), 'droid missions field their swarms and elites: ' + [...seen].join(','));
  ok(res.win > 20, 'the Captain beats some droid missions: ' + JSON.stringify(res));
  let ran = 0;
  for (let t = 0; t < HULLS.length; t++) for (const tpl of tpls) {
    if (tpl === 'covert') continue;
    const now = 1_800_000_000_000, g = R.newGame(now, 'Droids'); g.ship.hull = HULLS[t].id; stock(g, { seed: t + 1 });
    const m = genMission(900 + t * 31 + tpl.length, { tier: t, heroes: false, tpl, faction: 'droids', diff: 3, scale: R.foeScale(g.ship) });
    g.board.offers.push({ id: 'dx', ...m });
    const r = R.runMission(g, { mission: 'dx', units: R.autoPick(g, g.board.offers.find(o => o.id === 'dx'), now), solo: [], retreat: 'never' }, now, { map: true });
    ok(r.report.input.mission.faction === 'droids' && simulateMap(r.report.input).hash === r.report.hash, `the client replays a droid mission (${HULLS[t].id} ${tpl})`);
    ran++;
  }
  console.log(`droid army: 90 battles ${JSON.stringify(res)}, ${ran} missions through the rules`);
}

// ---- specific rules
const one = (stages, force, o = {}) => { const inp = input(o.seed || 7, stages, force, o); const out = simulateMap(inp); replay(inp, out, o.tag || 'case'); return out; };
const ground = (enemies, map) => [{ theater: 'ground', enemies: enemies.map(type => ({ type, vet: 0 })), map: map || { id: 'crossroads', flip: 0 } }];
const stageEv = (out) => out.events.find(e => e.t === 'stage');
{ // the Captain's placement is used; a bad one is replaced
  const out = one(ground(['pla_militia']), [f('stormtrooper', 0), f('stormtrooper', 1)], { place: [{ u0: [1, 4], u1: [9, 9] }] });
  const p = stageEv(out).p;
  ok(p[0].c === 1 && p[0].r === 4, 'placement honored');
  ok(p[1].c < 3 && p[1].r < 6, 'a placement outside the zone is replaced');
}
{ // a held unit never moves; the map asked for is the map used
  const out = one(ground(['pla_militia', 'pla_militia']), [f('stormtrooper', 0, { stance: 'hold' }), f('stormtrooper', 1)], { tag: 'hold' });
  ok(stageEv(out).map === 'crossroads' && stageEv(out).flip === 0, 'the map given is the map used');
  ok(!out.events.some(e => e.t === 'move' && e.s === 'p' && e.u === 0), 'a unit on Hold with nothing shooting it stays put');
  ok(out.events.some(e => e.t === 'move' && e.s === 'p' && e.u === 1), 'a unit on Advance moves');
}
{ // the AT-AT takes two tiles and still gets into the fight
  const out = one(ground(['pla_tank', 'pla_security', 'pla_turret']), [f('at_at', 0), f('stormtrooper', 1)], { tag: 'atat' });
  const p = stageEv(out).p.find(x => x.u === 0);
  ok(p.c >= 1, 'AT-AT has room for its rear tile');
  ok(out.events.some(e => e.t === 'shot' && e.s === 'p' && e.u === 0), 'AT-AT fires');
  ok(out.events.some(e => e.t === 'beat' && e.k === 'walker'), 'AT-AT fire is a beat');
}
{ // Heavy Weapons never fire on a turn they moved
  const out = one(ground(['pla_militia', 'pla_security']), [f('heavy_weapons', 0), f('stormtrooper', 1)], { tag: 'set' });
  let moved = false, broke = false;
  for (const e of out.events) { if (e.t === 'turn') moved = false; else if (e.t === 'move' && e.s === 'p' && e.u === 0) moved = true; else if (e.t === 'shot' && e.s === 'p' && e.u === 0 && moved) broke = true; }
  ok(!broke, 'Heavy Weapons do not fire after moving');
}
{ // an objective can be taken
  let took = 0;
  for (let s = 1; s <= 40; s++) { const out = one(ground(['pir_raiders', 'pir_raiders', 'pir_skiff'], { id: 'outskirts', flip: 0 }), [f('scout', 0, { stance: 'assault' }), f('at_st', 1, { stance: 'hold' }), f('stormtrooper', 2, { stance: 'hold' })], { seed: s, tag: 'obj' }); if (out.events.some(e => e.t === 'hold' && e.n >= 1)) took++; }
  ok(took > 0, 'the objective gets held in some battles');
}
{ // space then ground: a won sky strafes, and the barrage walks
  const stages = [{ theater: 'space', enemies: [{ type: 'pir_uglies', vet: 0 }] }, ...ground(['pla_security', 'pla_security', 'pla_tank'])];
  const out = one(stages, [f('tie_ln', 0), f('tie_interceptor', 1), f('stormtrooper', 2), f('stormtrooper', 3), f('at_st', 4)], { ship: { turbo: 3 }, orders: { orbital: 'barrage' }, tag: 'combined' });
  ok(out.stages.length === 2 && out.space === 'won', 'the fighters win the sky here');
  ok(out.events.some(e => e.t === 'sup' && e.k === 'air'), 'a won sky strafes the ground stage');
  ok(out.events.filter(e => e.t === 'sup' && e.k === 'barrage').length >= 1, 'the walking barrage lands');
}
{ // hidden units: not shot until revealed
  const out = one([{ theater: 'objective', enemies: [{ type: 'reb_commandos', vet: 0 }, { type: 'reb_troopers', vet: 0 }], map: { id: 'hangar', flip: 0 } }], [f('stormtrooper', 0), f('stormtrooper', 1), f('scout', 2)], { tag: 'hidden' });
  ok(stageEv(out).e[0].hid === 1, 'commandos start hidden');
  let shown = false, early = false;
  for (const e of out.events) { if (e.t === 'reveal' && e.s === 'e' && e.u === 0) shown = true; else if (e.t === 'shot' && e.s === 'p' && e.to === 0 && !shown) early = true; }
  ok(!early, 'a hidden unit is not shot before it is revealed');
}
{ // through the rules: only when asked for, and the plan's placement and stances reach the engine
  const R = await import('../js/game/rules.js');
  const now = 1_800_000_000_000, g = R.newGame(now, 'Test'); g.credits = 1e6;
  const offer = g.board.offers.find(o => o.stages.every(st => st.theater !== 'covert' && st.theater !== 'space')) || g.board.offers[0];
  const th = new Set(offer.stages.flatMap(st => ({ space: ['fighter'], ground: ['armor', 'infantry'], objective: ['infantry'], covert: [] }[st.theater])));
  const units = g.units.filter(u => th.has(UNIT_BY_ID[u.type].arm));
  if (units.length) {
    const g2 = JSON.parse(JSON.stringify(g));
    const lane = R.runMission(g2, { mission: offer.id, units: units.map(u => u.uid), solo: [] }, now);
    ok(lane.report.input.engineVersion !== MAP_ENGINE_VERSION && !lane.report.input.place, 'without the flag a mission is a lane battle');
    const m = R.runMission(g, { mission: offer.id, units: units.map(u => u.uid), solo: [], stance: { [units[0].uid]: 'hold', bogus: 'hold' }, place: { 0: { [units[0].uid]: [0, 0] } } }, now, { map: true });
    const inp = m.report.input;
    ok(inp.engineVersion === MAP_ENGINE_VERSION && inp.stages.every(st => st.map && MAP_BY_ID[st.map.id].theater === st.theater), 'with the flag the mission is fought on maps');
    ok(inp.force[0].stance === 'hold' && inp.place[0][units[0].uid][0] === 0, 'stance and placement are carried into the battle input');
    ok(simulateMap(inp).hash === m.report.hash, 'the client can replay a map mission from its input');
  } else ok(false, 'no usable offer for the rules test');
}
// Engine 8: an AT-AT with a target still walks a tile ahead each turn (7 stood still), and 7 replays unchanged.
{
  let m7 = 0, m8 = 0, turns8 = 0, same = 0, wins7 = 0, wins8 = 0;
  for (let s = 1; s <= 80; s++) {
    const m = genMission(s * 6151, { tier: 2, heroes: false, tpl: 'assault' });
    const force = [f('at_at', 0), f('stormtrooper', 1), f('at_st', 2), f('tie_ln', 3), f('tie_bomber', 4)];
    const i7 = { ...input(s, m.stages, force, { ship: { turbo: 2 } }), engineVersion: 7 }, i8 = { ...i7, engineVersion: 8 };
    const a = simulateMap(i7), b = simulateMap(i8), c = simulateMap({ ...i7, engineVersion: 6 });
    const walk = (o) => o.events.filter(e => e.t === 'move' && e.s === 'p' && e.u === 0).length;
    m7 += walk(a); m8 += walk(b); same += a.hash === c.hash; wins7 += a.result === 'win'; wins8 += b.result === 'win';
    let on = false; for (const e of b.events) { if (e.t === 'stage') on = e.p.some(x => x.u === 0); else if (e.t === 'turn' && on) turns8++; }
    ok(simulateMap(JSON.parse(JSON.stringify(i8))).hash === b.hash, 'engine 8 is deterministic ' + s);
    aftermath(i8, b); replay(i8, b, 'at-at#' + s);
  }
  ok(same === 80, 'engine 7 battles replay as before');
  ok(m8 > m7 * 2 && m8 > turns8 * 0.5, `the AT-AT walks most turns on engine 8: ${m8} steps in ${turns8} turns (engine 7: ${m7})`);
  console.log(`at-at advance: engine 7 ${m7} steps, engine 8 ${m8} steps in ${turns8} of its turns; wins ${wins7} -> ${wins8} of 80`);
}
// ---- engine 9: the large maps by size class, scaled move and range, capital ships with footprints that turn slowly.
// Deterministic, a clean log under the stricter replay above, and a regression hash of its own.
{
  const hashes9 = new Set(), sum9 = { shots: 0, moves: 0, turns: 0, flank: 0, cover: 0, beats: 0, stages: 0, capTurns: 0, capShots: 0 }, res9 = { win: 0, loss: 0, withdrawn: 0 };
  let all9 = '', ms = 0;
  for (let s = 1; s <= 300; s++) {
    const tier = s % 5, m = genMission(s * 7919, { tier, heroes: true });
    const force = tier < 3 ? FORCES[tier].map((t, i) => f(t, i, { ...(i === 0 ? { hero: { id: 'kallus', lvl: 1 } } : {}), ...(s % 4 === 0 ? { stance: STANCES[(s + i) % STANCES.length], escort: 'u0' } : {}) })) : FORCES_V6[tier].slice();
    force.push({ uid: 'h1', solo: s % 2 ? 'boba' : 'vader', name: 'Officer', alive: 1, vet: 0 });
    const stages = m.stages.map(st => ({ ...st, enemies: mapEnemies(st.enemies, tier, st.theater) }));
    const inp = input(s, stages, force, { engineVersion: 9, mapClass: mapClassFor(tier), ship: { turbo: tier + 1 }, retreat: ['never', 'heavy', 'cautious'][s % 3], orders: s % 5 === 0 ? { orbital: ORB[s % 4], doctrine: DOC[s % 3], fire: FIRE[(s >> 1) % 3], support: s % 10 === 0 ? 'intel' : 'none' } : undefined });
    const t0 = performance.now(), a = simulateMap(inp); ms += performance.now() - t0;
    const b = simulateMap(JSON.parse(JSON.stringify(inp)));
    ok(a.hash === b.hash, 'engine 9 hash stable ' + s);
    res9[a.result]++;
    ok(JSON.stringify(aftermath(inp, a)) === JSON.stringify(aftermath(inp, b)), 'aftermath runs on an engine 9 battle ' + s);
    for (const e of a.events) if (e.t === 'stage') { const want = MAP_SIZE[mapClassFor(tier)][e.theater]; ok(e.w === want[0] && e.h === want[1], `engine 9 fights tier ${tier} on class ${mapClassFor(tier)} maps`); }
    const t = replay(inp, a, 'v9#' + s);
    for (const k of Object.keys(sum9)) sum9[k] += t[k];
    hashes9.add(a.hash); all9 += a.hash;
  }
  ok(hashes9.size > 290, 'engine 9: seeds give different battles');
  ok(res9.win > 150, 'engine 9: the Captain wins most of these: ' + JSON.stringify(res9));
  ok(sum9.flank > 50 && sum9.cover > 50, 'engine 9: flanks and cover both occur');
  console.log(`map engine 9: 300 battles  ${JSON.stringify(res9)}  turns/stage ${(sum9.turns / sum9.stages).toFixed(1)}  ${(ms / 300).toFixed(2)} ms a battle  events: ${sum9.moves} moves, ${sum9.shots} shots (${sum9.flank} flank/rear, ${sum9.cover} into cover), capital ships: ${sum9.capTurns} turns, ${sum9.capShots} shots`);
  console.log('map engine 9 regression hash (300 cases):', fnv1a(all9));
  ok(fnv1a(all9) === 'c23c380c', 'the 0.12.0 map engine 9 regression hash is unchanged');   // (0aab500f before walkers shared tiles and enemies fled)
}
{ // engine 9 capital ships: footprints by length and class, a quarter turn at most a turn, never firing into the rear arc,
  // and flank and rear hits on them happen. Old versions keep them on one tile.
  const caps = ['dro_munificent', 'reb_cr90', 'pla_cruiser', 'pir_gunship', 'reb_gr75'];
  let turns = 0, flankOnCap = 0, capShots = 0, longSeen = {};
  for (let s = 1; s <= 60; s++) for (const cls of [1, 2]) {
    const stages = [{ theater: 'space', enemies: [{ type: caps[s % caps.length], vet: 0 }, { type: caps[(s + 1) % caps.length], vet: 0 }, { type: 'reb_xwing', vet: 0 }] }];
    const force = [f('tie_ln', 0), f('tie_interceptor', 1), f('tie_bomber', 2), f('tie_ln', 3, { stance: s % 2 ? 'flank_l' : 'flank_r' })];
    const inp = input(s, stages, force, { engineVersion: 9, mapClass: cls });
    const out = simulateMap(inp), t = replay(inp, out, `cap${cls}#${s}`);
    turns += t.capTurns; capShots += t.capShots;
    const st = out.events.find(e => e.t === 'stage');
    st.e.forEach((x, n) => { const d = ENEMY_BY_ID[x.type]; if (d.arm !== 'capital') return; const want = footprint(d.meters, cls); ok((x.len || 1) === want, `${x.type} is ${want} tiles long on class ${cls}`); if (want > 1) longSeen[x.type + cls] = want; });
    for (const e of out.events) if (e.t === 'shot' && e.s === 'p' && (e.k & 3) && ENEMY_BY_ID[st.e[e.to].type].arm === 'capital') flankOnCap++;
    const old = simulateMap({ ...inp, engineVersion: 8 });
    ok(old.events.find(e => e.t === 'stage').e.every(x => !x.len) && !old.events.some(e => e.t === 'turnTo'), 'engine 8 keeps capital ships on one tile, turning freely');
  }
  ok(longSeen.dro_munificent1 === 4 && longSeen.dro_munificent2 === 5, 'the Munificent is 4 tiles long on class 1 maps and 5 on class 2: ' + JSON.stringify(longSeen));
  ok(turns > 20 && capShots > 50, `capital ships turn and fire: ${turns} turns, ${capShots} shots`);
  ok(flankOnCap > 20, 'flank and rear hits land on capital ships: ' + flankOnCap);
  console.log(`capital ships (engine 9): ${turns} quarter turns, ${capShots} shots fired, ${flankOnCap} flank or rear hits taken`);
}
// ---- engine 9, 0.12.0 second part: AT-ATs share tiles with infantry and officers, the flagship fights in space,
// hyperspace-capable enemies flee. All of it under the replay checks above, and deterministic.
{ // walkers and soft units share tiles; never two walkers, never two others (the replay checks every turn boundary)
  let shared = 0, placedUnder = 0, walkerAsked = 0, all = '';
  for (let s = 1; s <= 80; s++) {
    const m = genMission(s * 5039, { tier: 2 + (s % 3), heroes: false, tpl: 'assault' });
    const force = [f('at_at', 0), f('stormtrooper', 1), f('at_at', 2), f('shock_trooper', 3), f('scout', 4), f('at_st', 5), f('stormtrooper', 6, { stance: s % 2 ? 'escort' : 'advance', escort: 'u0' })];
    force.push({ uid: 'h1', solo: s % 2 ? 'boba' : 'vader', name: 'Officer', alive: 1, vet: 0 });
    const stages = m.stages.map(st => ({ ...st, enemies: mapEnemies(st.enemies, 3, st.theater) }));
    const gi = stages.findIndex(st => st.theater === 'ground');
    // put a squad under the first walker's rear tile (front 4, rear 3 on row 5 of the 30-wide class 2 map)
    const place = stages.map((_, i) => (i === gi ? { u0: [4, 5], u1: [3, 5], h1: [4, 5] } : {}));
    const inp = input(s, stages, force, { engineVersion: 9, mapClass: 2, place });
    const a = simulateMap(inp), b = simulateMap(JSON.parse(JSON.stringify(inp)));
    ok(a.hash === b.hash, 'sharing: deterministic ' + s);
    const t = replay(inp, a, 'share#' + s); shared += t.shared; all += a.hash;
    const st = a.events.filter(e => e.t === 'stage')[gi];
    if (st) { const w = st.p.find(x => x.u === 0), q = st.p.find(x => x.u === 1), h = st.p.find(x => x.u === 7); if (w && w.c === 4 && w.r === 5) { walkerAsked++; if (q && q.c === 3 && q.r === 5 && h && h.c === 4 && h.r === 5) placedUnder++; } }
  }
  ok(shared > 50, 'infantry and officers stand under walkers: ' + shared + ' shared tiles at turn boundaries');
  ok(walkerAsked > 15 && placedUnder === walkerAsked, `the Captain may deploy infantry and an officer on a walker's tiles: ${placedUnder} of ${walkerAsked}`);
  // engine 8 still refuses it
  const m = genMission(5039, { tier: 2, heroes: false, tpl: 'assault' }), stages = m.stages.map(st => ({ ...st, enemies: mapEnemies(st.enemies, 2, st.theater) })), gi = stages.findIndex(st => st.theater === 'ground');
  const o8 = simulateMap(input(1, stages, [f('at_at', 0), f('stormtrooper', 1)], { engineVersion: 8, place: stages.map((_, i) => (i === gi ? { u0: [2, 3], u1: [1, 3] } : {})) }));
  const p8 = o8.events.filter(e => e.t === 'stage')[gi].p;
  ok(!(p8[1].c === 1 && p8[1].r === 3), 'engine 8 keeps infantry off a walker\'s tiles');
  console.log(`walkers over infantry (engine 9): ${shared} shared tiles at turn boundaries, ${placedUnder} of ${walkerAsked} placed under`);
}
{ // the flagship: invariants, launches, point defense, stances, crippling, flee; determinism; no flagship without a hull
  const HULLS = ['raider', 'arquitens', 'victory', 'imperial', 'executor'], ENEMY = ['reb_cr90', 'reb_ywing', 'reb_xwing', 'reb_awing', 'dro_munificent', 'dro_hyena', 'dro_vulture', 'pir_gunship', 'pir_z95', 'pla_cruiser', 'pla_fighter', 'reb_gr75'];
  const sum = { flagShots: 0, pdShots: 0, launches: 0, fled: 0, crippled: 0, capTurns: 0 }, res = { win: 0, loss: 0, withdrawn: 0 };
  let all = '', fledStages = 0, lossOnCripple = 0, advMoves = 0, holdMoves = 0, droidFled = 0, breakoffs = 0;
  const HUNT = (type) => { const d = ENEMY_BY_ID[type]; return d.arm === 'capital' || (d.vs && d.vs.capital > 0); }, aim = { hunt: 0, huntFl: 0, other: 0, otherFl: 0 };
  for (let s = 1; s <= 200; s++) {
    const t = s % 5, hull = HULLS[t], n = 3 + (s % 6);
    const enemies = Array.from({ length: n + t * 2 }, (_, k) => ({ type: ENEMY[(s * 7 + k * 3) % ENEMY.length], vet: k % 3 }));
    const stages = [{ theater: 'space', enemies }, ...(s % 3 ? [] : [{ theater: 'ground', enemies: [{ type: 'pla_security', vet: 0 }, { type: 'pla_tank', vet: 0 }] }])];
    const force = Array.from({ length: 2 + t * 2 }, (_, k) => f(['tie_ln', 'tie_interceptor', 'tie_bomber', 'gunboat'][k % 4], k));
    if (stages.length > 1) force.push(f('stormtrooper', force.length), f('at_st', force.length + 1));
    const lv = s % 4, ship = { turbo: lv, hull, tracks: { turbo: lv, shields: s % 3, pd: s % 4 ? lv : 0, flight: s % 2 }, hullPct: s % 7 ? 100 : 6, repair: s % 11 ? 0 : 2, stance: s % 2 ? 'advance' : 'hold' };
    const launch = [force.slice().reverse().map(x => x.uid).concat(['bogus'])];
    const inp = input(s, stages, force, { engineVersion: 9, mapClass: t <= 1 ? 1 : 2, ship, launch, foePct: [60 + (s % 9) * 30] });
    const a = simulateMap(inp), b = simulateMap(JSON.parse(JSON.stringify(inp)));
    ok(a.hash === b.hash && JSON.stringify(a.flagship) === JSON.stringify(b.flagship), 'flagship: deterministic ' + s);
    res[a.result]++; all += a.hash;
    const tt = replay(inp, a, 'flag#' + s);
    for (const k of Object.keys(sum)) sum[k] += tt[k];
    const st = a.events.find(e => e.t === 'stage');
    ok(!!st.flag && !!a.flagship, 'the flagship fights an engine 9 Space Battle ' + s);
    // section 12, second part: who the enemy shoots at in the Space Battle (shots by its starfighters and capital ships)
    for (const e of a.events.slice(0, a.events.findIndex(x => x.t === 'stageEnd'))) if (e.t === 'shot' && e.s === 'e' && !(e.k & 64)) {
      const h = HUNT(enemies[e.u].type), atFl = e.to === force.length;
      if (h) { aim.hunt++; aim.huntFl += atFl; } else if (ENEMY_BY_ID[enemies[e.u].type].arm === 'fighter') { aim.other++; aim.otherFl += atFl; }
    }
    if (st.flag) {
      ok(st.flag.hp === a.flagship.start && a.flagship.max === st.flag.max && a.flagship.left <= a.flagship.start, 'flagship hull bookkeeping ' + s);
      if (ship.repair) ok(st.flag.hp <= st.flag.max >> 1, 'under repair: half its hull points at most ' + s);
      const fu = force.length, q = st.launch.q;
      // the launch order given is used (bogus uids ignored), first per on the map
      const order = force.map((x, k) => k).reverse().filter(k => UNIT_BY_ID[force[k].type].arm === 'fighter');
      ok(st.p.every(x => order.slice(0, st.launch.per).includes(x.u)) && JSON.stringify(q) === JSON.stringify(order.slice(st.launch.per)), 'launch order honored ' + s);
      const moves = a.events.filter(e => (e.t === 'move' || e.t === 'turnTo') && e.s === 'p' && e.u === fu && e.t === 'move').length;
      if (ship.stance === 'hold') { holdMoves += moves; } else advMoves += moves;
      if (a.flagship.crippled) {
        ok(a.result === 'loss' && a.stages.length === 1 && a.stages[0].result === 'lost', 'a crippled flagship loses the whole mission at once ' + s);
        ok(a.events.some(e => e.t === 'beat' && e.k === 'crippled'), 'crippling is a beat ' + s);
        lossOnCripple++;
      }
    }
    // 0.12.0 balance pass: with no squadron left the flagship fights on FLAG_ALONE_TURNS turns at most, then breaks off
    const bo = a.events.findIndex(e => e.t === 'breakoff');
    if (bo >= 0) {
      breakoffs++;
      ok(a.events[bo + 1].t === 'stageEnd' && a.events[bo + 1].r === 'lost' && !a.flagship.crippled && a.stages[0].result === 'lost', 'a flagship alone breaks off: the stage is lost, she is not crippled ' + s);
      ok(a.units.every((u, k) => UNIT_BY_ID[force[k].type].arm !== 'fighter' || u.alive <= 0), 'she breaks off only with every squadron gone ' + s);
    }
    if (a.stages[0].result === 'won' && st.flag) ok(a.units.some((u, k) => UNIT_BY_ID[force[k].type].arm === 'fighter' && u.alive > 0) || !a.events.some(e => e.t === 'breakoff'), 'no breakoff in a won stage ' + s);
    if (a.fledPct) {
      fledStages++;
      ok(a.stages[0].fled.length && a.stages[0].fled.every(idx => ENEMY_BY_ID[enemies[idx].type].hyper) && a.stages[0].fledPct === a.fledPct, 'fled bookkeeping ' + s);
      ok(a.events.some(e => e.t === 'beat' && e.k === 'flee'), 'the first jump is a beat ' + s);
    }
    if (a.stages[0].fled) droidFled += a.stages[0].fled.filter(idx => ['dro_vulture', 'dro_hyena', 'pla_fighter'].includes(enemies[idx].type)).length;
    // no hull = engine 9 exactly as before: no flagship, everyone deploys at once, no hangar
    const bare = simulateMap({ ...inp, ship: { turbo: lv } }), bs = bare.events.find(e => e.t === 'stage');
    ok(!bs.flag && !bs.launch && !bare.flagship && !bare.events.some(e => e.t === 'crippled' || (e.t === 'arrive' && e.from)), 'no hull, no flagship ' + s);
    ok(simulateMap({ ...inp, engineVersion: 8, mapClass: undefined }).events.every(e => e.t !== 'flee' && !e.flag), 'engine 8: no flagship, nobody flees ' + s);
  }
  ok(sum.flagShots > 300 && sum.launches > 100 && sum.pdShots > 30, 'the flagship fires, launches and defends itself: ' + JSON.stringify(sum));
  ok(holdMoves === 0 && advMoves > 0, `a holding flagship never moves ahead, an advancing one does (${holdMoves} / ${advMoves})`);
  ok(sum.crippled > 3 && sum.crippled === lossOnCripple, 'flagships get crippled sometimes: ' + sum.crippled);
  ok(breakoffs > 5, 'flagships left alone break off: ' + breakoffs);
  // The flagship's hunters (enemy capital ships, bombers with a bonus against capital ships) go for her; other fighters do not.
  { // a bomber with the flagship in reach attacks her: Y-wings against an advancing Arquitens and two TIE flights take her
    // as their target far more often than X-wings (no bonus against capital ships) do in the same battles
    const share = (type) => { let n = 0, at = 0; for (let s = 1; s <= 40; s++) {
      const force = [f('tie_ln', 0), f('tie_ln', 1)], enemies = Array.from({ length: 4 }, () => ({ type, vet: 0 }));
      const b = simulateMap(input(900 + s, [{ theater: 'space', enemies }], force, { engineVersion: 9, mapClass: 1, ship: { hull: 'arquitens', tracks: {}, hullPct: 100, repair: 0, stance: 'advance' }, foePct: [100] }));
      for (const e of b.events) if (e.t === 'shot' && e.s === 'e') { n++; at += e.to === force.length; } } return [at, n]; };
    const [ya, yn] = share('reb_ywing'), [xa, xn] = share('reb_xwing');
    ok(yn > 100 && ya * 5 > yn * 2 && ya * xn * 4 > 5 * xa * yn, `a bomber with the flagship in reach attacks her: Y-wings ${ya}/${yn} shots at her, X-wings ${xa}/${xn}`);
  }
  ok(aim.huntFl * 100 > aim.hunt * 15 && aim.huntFl * aim.other * 2 > 3 * aim.otherFl * aim.hunt, 'hunters aim at the flagship far more than other fighters: ' + JSON.stringify(aim));
  ok(fledStages > 20 && sum.fled > 20 && droidFled === 0, `enemies flee (${fledStages} stages, ${sum.fled} units), droid and planetary fighters never: ${droidFled}`);
  console.log(`flagship (engine 9): 200 battles ${JSON.stringify(res)} ${JSON.stringify(sum)}, ${fledStages} stages with fled enemies, ${breakoffs} break-offs`);
  console.log('flagship regression hash (200 cases):', fnv1a(all));
  ok(fnv1a(all) === FLAG_PIN, 'the 0.12.0 flagship regression hash is unchanged');
}
console.log(`map engine: 300 battles  ${JSON.stringify(results)}  turns/stage ${(sum.turns / sum.stages).toFixed(1)}  events: ${sum.moves} moves, ${sum.shots} shots (${sum.flank} flank/rear, ${sum.cover} into cover), ${sum.beats} beats`);
console.log('map regression hash (300 cases):', fnv1a(all));
// Engines 7 and 8 must replay every stored battle byte for byte: this hash was taken before engine 9 existed.
ok(fnv1a(all) === '4d09511b', 'the engine 7 regression hash is unchanged');
console.log(bad ? `map engine: ${bad} failures` : 'map engine ok'); process.exit(bad ? 1 : 0);
