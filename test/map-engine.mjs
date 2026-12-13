// The map engine (engine/battle-map.js): deterministic, and its event log alone is enough to replay
// the battle. The replayer below is what a client does; every rule it checks is a rule the engine must keep.
import { simulateMap, MAP_ENGINE_VERSION } from '../js/engine/battle-map.js';
import { aftermath } from '../js/engine/aftermath.js';
import { genMission } from '../js/game/missiongen.js';
import { UNIT_BY_ID } from '../js/data/units.js';
import { ENEMY_BY_ID } from '../js/data/enemies.js';
import { MAP_BY_ID, deployCols } from '../js/data/maps.js';
import { mapStat, MAX_TURNS } from '../js/data/mapstats.js';
import { fnv1a } from '../js/engine/rng.js';
import { f, input, FORCES } from './fixtures.mjs';

let bad = 0; const ok = (c, m) => { if (!c) { bad++; if (bad < 40) console.log('FAIL', m); } };
const DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const cheb = (a, b, c, d) => Math.max(Math.abs(a - c), Math.abs(b - d));

// Replays a log, checking it. Returns totals.
function replay(inp, out, tag) {
  const tot = { shots: 0, moves: 0, turns: 0, flank: 0, cover: 0, beats: 0, stages: 0 };
  const alive = inp.force.map(x => x.alive);
  let S = null;
  const statOf = (s, u) => (s === 'p' ? S.pstat[u] : S.e[u].ms);
  const bigOf = (s, u) => !!statOf(s, u).big;
  const tiles = (x, big) => (big ? [[x.c, x.r], [x.c - DIR[x.f][0], x.r - DIR[x.f][1]]] : [[x.c, x.r]]);
  const posOf = (s, u) => (s === 'p' ? S.p[u] : S.e[u]);
  const occupied = (c, r, but) => {
    for (const [s, list] of [['p', Object.entries(S.p)], ['e', S.e.map((x, i) => [i, x])]]) for (const [u, x] of list) {
      if (x === but || !x.on || x.alive <= 0) continue;
      if (tiles(x, bigOf(s, +u)).some(t => t[0] === c && t[1] === r)) return true;
    }
    return false;
  };
  const tch = (c, r) => (c < 0 || r < 0 || c >= S.w || r >= S.h ? '#' : S.rows[r][c]);
  for (const e of out.events) {
    if (e.t === 'stage') {
      tot.stages++;
      const map = MAP_BY_ID[e.map]; ok(!!map && map.theater === e.theater, tag + ' map fits theater');
      const rows = e.flip ? map.rows.slice().reverse() : map.rows;
      S = { w: e.w, h: e.h, rows, p: {}, e: [], pstat: {}, turn: 0 };
      ok(rows.length === e.h && rows[0].length === e.w, tag + ' map size');
      const D = deployCols(e.w);
      for (const x of e.p) {
        const fi = inp.force[x.u], def = fi.solo ? { arm: 'hero', id: 'hero' } : UNIT_BY_ID[fi.type];
        S.pstat[x.u] = mapStat(def, null);
        S.p[x.u] = { c: x.c, r: x.r, f: x.f, on: true, alive: alive[x.u] };
        ok(x.c >= 0 && x.c < D, tag + ' player starts in the deploy zone');
      }
      for (const u of e.res.p) { const fi = inp.force[u]; S.pstat[u] = mapStat(fi.solo ? { arm: 'hero' } : UNIT_BY_ID[fi.type], null); S.p[u] = { c: -1, r: -1, f: 0, on: false, alive: alive[u] }; }
      e.e.forEach((x, n) => { S.e.push({ c: x.c, r: x.r, f: x.f, on: !e.res.e.includes(n), alive: x.alive, ms: mapStat(ENEMY_BY_ID[x.type], null) }); if (!e.res.e.includes(n)) ok(x.c >= e.w - D, tag + ' enemy starts in its zone'); });
      for (const [s, list] of [['p', Object.entries(S.p)], ['e', S.e.map((x, n) => [n, x])]]) for (const [u, x] of list) {
        if (!x.on) continue;
        for (const t of tiles(x, bigOf(s, +u))) { ok(tch(t[0], t[1]) !== '#', tag + ' starts on a passable tile'); ok(!occupied(t[0], t[1], x), tag + ' no two units share a start tile'); }
      }
    } else if (e.t === 'turn') { S.turn = e.n; tot.turns++; ok(e.n <= MAX_TURNS, tag + ' turn limit'); }
    else if (e.t === 'arrive') { const x = posOf(e.s, e.u); ok(!x.on, tag + ' arrives once'); x.c = e.c; x.r = e.r; x.f = e.f; x.on = true; ok(!occupied(e.c, e.r, x) && tch(e.c, e.r) !== '#', tag + ' arrives on a free tile'); }
    else if (e.t === 'move') {
      tot.moves++;
      const x = posOf(e.s, e.u), big = bigOf(e.s, e.u);
      ok(x.on && x.alive > 0, tag + ' only living units on the map move');
      for (const [c, r] of e.path) {
        ok(Math.abs(c - x.c) + Math.abs(r - x.r) === 1, tag + ' a move goes one tile at a time');
        ok(tch(c, r) !== '#', tag + ' a move stays on passable tiles');
        x.c = c; x.r = r;
      }
      x.f = e.f;
      // The unit may have been shot down on the way; if it survives it must end on a free tile (checked at its next event).
      x.check = true;
      if (big) ok(tch(x.c - DIR[x.f][0], x.r - DIR[x.f][1]) !== '#', tag + ' walker rear tile passable');
    } else if (e.t === 'turnTo') { const x = posOf(e.s, e.u); ok(bigOf(e.s, e.u), tag + ' only walkers pivot'); x.f = e.f; }
    else if (e.t === 'shot') {
      tot.shots++; if (e.k & 3) tot.flank++; if (e.k & 4) tot.cover++;
      const a = posOf(e.s, e.u), ts = e.s === 'p' ? 'e' : 'p', t = posOf(ts, e.to);
      ok(a.on && a.alive > 0, tag + ' shooter is alive and on the map');
      ok(t.on && t.alive > 0, tag + ' target is alive and on the map');
      const d = Math.min(...tiles(t, bigOf(ts, e.to)).map(q => cheb(a.c, a.r, q[0], q[1])));
      ok(d <= statOf(e.s, e.u).range + 1, tag + ` shot within range (${d} > ${statOf(e.s, e.u).range})`);
      ok(e.dmg >= 1 && e.alive === t.alive - e.down, tag + ' shot bookkeeping');
      ok(!((e.k & 1) && (e.k & 2)) && !((e.k & 4) && (e.k & 3)), tag + ' flank, rear and cover exclude each other');
      t.alive = e.alive; if (ts === 'p') alive[e.to] = e.alive;
    } else if (e.t === 'sup') {
      for (const h of e.hits) { const t = posOf(h.s, h.u); ok(t.on && h.alive === t.alive - h.down, tag + ' support bookkeeping'); t.alive = h.alive; if (h.s === 'p') alive[h.u] = h.alive; }
    } else if (e.t === 'beat') { tot.beats++; ok(e.w >= 1 && e.w <= 10 && Array.isArray(e.at), tag + ' beat shape'); }
    if (S && (e.t === 'turn' || e.t === 'stageEnd')) {
      // At every turn boundary: nobody overlaps.
      const seen = new Set();
      for (const [s, list] of [['p', Object.entries(S.p)], ['e', S.e.map((x, n) => [n, x])]]) for (const [u, x] of list) {
        if (!x.on || x.alive <= 0) continue;
        for (const t of tiles(x, bigOf(s, +u))) { const k = t[0] + ',' + t[1]; ok(!seen.has(k), tag + ' two units on one tile at ' + k); seen.add(k); ok(tch(t[0], t[1]) !== '#', tag + ' unit inside a wall'); }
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
console.log(`map engine: 300 battles  ${JSON.stringify(results)}  turns/stage ${(sum.turns / sum.stages).toFixed(1)}  events: ${sum.moves} moves, ${sum.shots} shots (${sum.flank} flank/rear, ${sum.cover} into cover), ${sum.beats} beats`);
console.log('map regression hash (300 cases):', fnv1a(all));
// Engines 7 and 8 must replay every stored battle byte for byte: this hash was taken before engine 9 existed.
ok(fnv1a(all) === '4d09511b', 'the engine 7 regression hash is unchanged');
console.log(bad ? `map engine: ${bad} failures` : 'map engine ok'); process.exit(bad ? 1 : 0);
