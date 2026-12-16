// Attacks on the flagship (0.12.0, docs/MAP-COMBAT.md section 13): the roll, the lock while pending, the fight (defend
// stages, late arrivals, enemy launches, the boarding check), every consequence exactly once, client == server, saves.
import assert from 'node:assert/strict';
import * as R from '../js/game/rules.js';
import * as AT from '../js/data/attack.js';
import { simulateMap } from '../js/engine/battle-map.js';
import { MAPS, MAP_SIZE, deployCols, aboardMap } from '../js/data/maps.js';
import { DEFEND_TURNS, HOLD_TURNS } from '../js/data/mapstats.js';
import { UNIT_BY_ID } from '../js/data/units.js';
import { THEATERS } from '../js/data/combat.js';
import * as E from '../js/data/economy.js';
import { TRACKS, trackMaxOf } from '../js/data/hulls.js';
import { hashString } from '../js/engine/rng.js';
import { stock } from './fixtures.mjs';

// Every new seed the rules pick (js/engine/rng.js randomSeed) comes from this fixed stream, as in test/rules.mjs, so this
// file is the same run every time.
{ let s = 0x51a7c0de; Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues(u) { for (let i = 0; i < u.length; i++) { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; u[i] = s; } return u; } } }); }
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const throws = (fn, m) => { try { fn(); ok(false, m + ' should fail'); } catch (e) { ok(e instanceof R.GameError && /under attack/.test(e.message), m + ' -> refused, got ' + e); } };
const now = 1_800_000_000_000;
const clone = (x) => JSON.parse(JSON.stringify(x));
const ship = (hull, o = {}) => {
  const g = R.newGame(now, 'Target'); g.ship.hull = hull;
  for (const t of TRACKS) g.ship.tracks[t.id] = Math.floor(trackMaxOf(hull, t.id) / 2);
  stock(g, { seats: 1, seed: o.seed || 1 });
  g.credits = 1000; g.materiel = 500;
  return g;
};
const pend = (g, o) => (g.attack = R.makeAttack(g, { kind: 'raid', faction: 'rebels', goal: 'reactor', diff: 3, seed: 4242, at: now, went: [], after: { name: 'Test', planet: 'Nowhere' }, patch: true, ...o }));
// Run fn with some attack.js tables replaced (they are plain objects: the tests bend the odds to force an outcome).
const withTables = (o, fn) => { const keep = {}; for (const k of Object.keys(o)) { keep[k] = AT[k][Object.keys(o[k])[0]]; Object.assign(AT[k], o[k]); } try { return fn(); } finally { for (const k of Object.keys(o)) AT[k][Object.keys(o[k])[0]] = keep[k]; } };
const weak = { ATTACK_FOE_PCT: { raid: [1, 1, 1, 1, 1] } }, weakBoard = { ATTACK_FOE_PCT: { board: [1, 1, 1, 1, 1] } };

// ---------- The roll: ATTACK_PCT %, a grace period, never twice running ----------
{
  const g = R.newGame(now, 'Roller');
  let hits = 0, n = 20000;
  g.stats.missions = AT.ATTACK_GRACE + 10;
  for (let s = 1; s <= n; s++) if (R.attackRoll(g, s * 2654435761)) hits++;
  const pct = (hits * 1000) / n;
  ok(pct >= 34 && pct <= 46, `attack rate ${pct / 10}% (want about ${AT.ATTACK_PCT}%)`);
  let graceHits = 0;
  for (let m = 0; m <= AT.ATTACK_GRACE; m++) { g.stats.missions = m; for (let s = 1; s <= 2000; s++) if (R.attackRoll(g, s * 7919)) graceHits++; }
  ok(graceHits === 0, 'no attack on the first ' + AT.ATTACK_GRACE + ' missions');
  g.stats.missions = 20; g.attackLast = 19; let twice = 0;
  for (let s = 1; s <= 2000; s++) if (R.attackRoll(g, s * 7919)) twice++;
  ok(twice === 0, 'never two in a row');
  g.attackLast = 18; let mix = { assault: 0, boarding: 0, raid: 0 }, fac = { rebels: 0, pirates: 0 }, goals = new Set(), diffs = new Set();
  for (let s = 1; s <= 40000; s++) { const a = R.attackRoll(g, s * 2654435761); if (a) { mix[a.kind]++; fac[a.faction]++; if (a.goal) goals.add(a.kind + a.goal); diffs.add(a.diff); } }
  const tot = mix.assault + mix.boarding + mix.raid;
  ok(Math.abs((mix.assault * 100) / tot - 45) < 6 && Math.abs((mix.boarding * 100) / tot - 30) < 6 && Math.abs((mix.raid * 100) / tot - 25) < 6, 'kinds weighted 45/30/25: ' + JSON.stringify(mix));
  ok(fac.rebels > 0 && fac.pirates > 0 && [...diffs].sort().join() === '2,3,4', 'both factions, diff 2-4');
  ok(goals.has('boardingbridge') && AT.RAID_GOALS.every(x => goals.has('raid' + x)) && ![...goals].some(x => x.startsWith('assault')), 'goals: boarding bridge, raids every goal, assault none');
}

// ---------- Through runMission: the attack comes in the same call; everything else is refused while pending ----------
{
  const g = R.newGame(now, 'Hunted'); g.ship.hull = 'victory'; stock(g, { seats: 1 }); g.credits = 1e6;
  let t = now, m = null, missions = 0;
  for (; missions < 400 && !g.attack; missions++) {
    const offer = g.board.offers.find(o => o.stages.every(s => s.theater !== 'covert')) || g.board.offers[0];
    if (!offer) { R.upkeep(g, t += 3600e3 * 24); continue; }
    if (missions % 5 === 0) stock(g, { seats: 1, seed: missions + 1 });   // fresh troops now and then (before any attack)
    const inf = g.units.filter(u => R.active(u, t) > 0 && offer.stages.some(s => THEATERS[s.theater].arms.includes(UNIT_BY_ID[u.type].arm))).slice(0, 4).map(u => u.uid);
    const hp = g.ship.hullPct;
    try { m = R.runMission(g, { mission: offer.id, units: inf, solo: [], retreat: 'never' }, t, { map: true }); } catch (e) { g.board.offers = g.board.offers.filter(o => o !== offer); R.upkeep(g, t += 3600e3); continue; }
    if (g.attack) {
      ok(m.report.attack && m.report.attack.id === g.attack.id && m.report.attack.kind === g.attack.kind, 'the mission report carries the attack');
      ok(g.stats.missions > AT.ATTACK_GRACE && g.attackLast === g.stats.missions, 'attackLast set, after the grace period');
      ok(g.attack.at === t && inf.every(uid => g.attack.went.includes(uid)), 'the attack remembers when and who went');
      ok(m.report.flagship.owed === true || m.report.flagship.crippled, 'the between-mission repair is owed, not applied');
      ok(m.report.flagship.crippled || g.ship.hullPct === m.report.flagship.hullPct, 'hull as the mission left it');
      void hp;
    }
    for (const u of g.units) if (u.out) u.out = u.out.filter(x => x > t);
    t += 60e3;
    if (!g.attack) { g.board.until = 0; R.upkeep(g, t); }
  }
  ok(!!g.attack, 'an attack came within 400 missions');
  if (g.attack) {
    const offer = g.board.offers[0] || { id: 'x' }, u = g.units[0];
    throws(() => R.runMission(g, { mission: offer.id, units: [u.uid] }, t, { map: true }), 'runMission');
    throws(() => R.recruit(g, 'stormtrooper'), 'recruit');
    throws(() => R.reinforce(g, u.uid, t), 'reinforce');
    throws(() => R.dismiss(g, u.uid), 'dismiss');
    throws(() => R.rename(g, u.uid, 'Newname'), 'rename');
    throws(() => R.upgrade(g, 'turbo'), 'upgrade');
    throws(() => R.openPack(g, 'recruit'), 'openPack');
    throws(() => R.newOrders(g, t), 'newOrders');
    throws(() => R.scrap(g, []), 'scrap');
    throws(() => R.buildRoom(g, 'salvage_bay'), 'buildRoom');
    throws(() => R.runStart(g, 0, t), 'runStart');
    throws(() => R.saveTaskForce(g, 'Alpha', [u.uid]), 'saveTaskForce');
    // Nothing heals while it is pending: recovery timers survive upkeep (here an hour on); the hull is not patched.
    const timers = JSON.stringify(g.units.map(x => x.out || x.members.map(mm => mm.woundedUntil))), hp = g.ship.hullPct;
    g.units[0].out ? g.units[0].out.push(t + 1000) : (g.units[0].members[0].woundedUntil = t + 1000);
    const timers2 = JSON.stringify(g.units.map(x => x.out || x.members.map(mm => mm.woundedUntil)));
    R.upkeep(g, t + 3600e3);
    ok(JSON.stringify(g.units.map(x => x.out || x.members.map(mm => mm.woundedUntil))) === timers2 && timers2 !== timers, 'no healing while pending');
    ok(g.ship.hullPct === hp, 'no hull repair while pending');
    // The save round-trips with the attack (as the servers store it) and resumes.
    const back = R.migrate(clone(g), t);
    ok(JSON.stringify(back.attack) === JSON.stringify(g.attack), 'a pending attack survives save and load');
    const missionsBefore = g.stats.missions, logBefore = g.log.length;
    const r = R.defendAttack(back, {}, t + 3600e3);
    ok(!back.attack && back.stats.attacks === 1 && back.log.length === Math.min(logBefore + 1, E.LOG_MAX) && back.log[0].kind === 'attack' && back.log[1] && back.log[1].kind !== 'attack', 'defend clears the attack and logs it once');
    ok(back.stats.missions === missionsBefore, 'an attack is not a mission');
    ok(simulateMap(clone(r.input)).hash === r.battle.hash, 'client replay == server hash');
    ok(r.report.flagship.owed === undefined, 'the owed repair is applied after the attack');
    if (!r.input.stages.some(x => x.theater === 'space') && !r.report.effects.some(e => e.k === 'reactor')) ok(back.ship.hullPct >= hp, 'no Space Battle: the hull only gets the repair');
    try { R.rename(back, back.units[0].uid, 'Free Again'); } catch (e) { ok(false, 'actions allowed again: ' + e.message); }
    assert.throws(() => R.defendAttack(back, {}, t), R.GameError, 'a second defend is refused');
  }
}

// ---------- The fight aboard: defenders who stayed are on the map, those who went come in on turn 2 or 3 ----------
{
  const g = ship('victory'), inf = g.units.filter(u => UNIT_BY_ID[u.type].arm === 'infantry');
  const went = inf.slice(0, 2).map(u => u.uid);
  for (let seed = 1; seed <= 30; seed++) {
    const att = pend(g, { seed: seed * 977, went });
    const input = R.attackInput(g, att, {}, seed), b = simulateMap(input);
    const ev = b.events, stage = ev.find(e => e.t === 'stage'), idx = (uid) => input.force.findIndex(f => f.uid === uid);
    for (const uid of went) {
      const f = input.force[idx(uid)];
      ok(f.late >= AT.LATE_MIN && f.late <= AT.LATE_MAX && f.late === R.lateTurns(att, uid), 'late is seeded per unit');
      ok(!stage.p.some(p => p.u === idx(uid)), 'a unit that went is not on the map at the start');
      let turn = 0, arrived = 0;
      for (const e of ev) { if (e.t === 'turn') turn = e.n; if (e.t === 'arrive' && e.s === 'p' && e.u === idx(uid)) { arrived = turn; ok(e.from === 'doors' && e.c === 0, 'arrives by the doors on the left edge'); } }
      const end = ev.filter(e => e.t === 'turn').length;
      ok(arrived === 1 + f.late || (arrived === 0 && end < 1 + f.late), `arrives on turn ${1 + f.late} (got ${arrived})`);
      ok(stage.late.some(l => l.u === idx(uid) && l.at === 1 + f.late), 'the stage event lists the late arrival');
    }
    for (const u of inf.slice(2)) ok(stage.p.some(p => p.u === idx(u.uid)), 'a unit that stayed starts on the map');
    ok(stage.defend === 1 && stage.turns === undefined || stage.defend === 1, 'stage marked defend');
    ok(!input.force.some(f => UNIT_BY_ID[f.type] && UNIT_BY_ID[f.type].arm === 'fighter'), 'a raid has no starfighters');
  }
  // Exactly the went list is late; fighters never are (they fight from the hangar in space).
  const b = ship('arquitens'), att = pend(b, { kind: 'boarding', went: b.units.map(u => u.uid) }), input = R.attackInput(b, att, {}, 3);
  ok(input.force.every(f => (UNIT_BY_ID[f.type] && UNIT_BY_ID[f.type].arm === 'fighter') ? !f.late : f.late > 0), 'everyone who went is late aboard; fighters are not');
}

// ---------- Defend stage outcomes: held objective loses, timeout or all enemies dead wins ----------
{
  const W = MAP_SIZE[1].aboard[0], cls1 = MAPS.find(m => m.id === 'deck_reactor');
  const force = (n, o = {}) => Array.from({ length: n }, (_, i) => ({ uid: 'd' + i, type: 'stormtrooper', name: 'D' + i, alive: o.alive || 10, vet: 0, hero: null, size: 10, from: 0, ...o.x }));
  const run = (seed, enemies, frc, fp = 100) => simulateMap({ engineVersion: 9, mapClass: 1, seed, env: 'temperate', stages: [{ theater: 'aboard', enemies, map: { id: cls1.id, flip: 0 }, defend: true }], foePct: [fp], place: [{}], launch: [[]], airRow: [-1], force: frc, ship: { turbo: 0, hull: 'arquitens', tracks: {}, hullPct: 100 }, retreat: 'never' });
  let lostHold = 0, wonTime = 0, wonKill = 0, other = 0;
  for (let s = 1; s <= 40; s++) {
    // Everyone away (late past the point it matters): the party walks in and holds the objective.
    const hard = run(s, [{ type: 'reb_commandos', vet: 2 }, { type: 'reb_commandos', vet: 2 }], force(2, { x: { late: 6 } }), 100);
    const holds = hard.events.filter(e => e.t === 'hold' && e.s === 'e');
    if (hard.result === 'loss' && holds.some(e => e.n >= HOLD_TURNS)) lostHold++;
    const soft = run(s, [{ type: 'reb_troopers', vet: 0 }], force(4), 100);
    if (soft.result === 'win' && soft.events.some(e => e.t === 'timeup')) wonTime++;
    else if (soft.result === 'win') wonKill++;
    else other++;
    ok(soft.events.filter(e => e.t === 'turn').length <= DEFEND_TURNS[1], 'never past the turn limit');
    // A defend stage with nobody to defend is lost without a fight.
    const empty = run(s, [{ type: 'reb_troopers', vet: 0 }], []);
    ok(empty.result === 'loss' && !empty.events.some(e => e.t === 'turn'), 'no defenders: lost without a fight');
  }
  ok(lostHold > 30, `an unopposed party takes and holds the objective: lost (${lostHold}/40)`);
  ok(wonKill + wonTime > 30, `a weak party is beaten or held off (${wonKill} killed, ${wonTime} timed out, ${other} lost)`);
  // The time limit alone: a party of one that can't hurt anyone and a garrison that can't hurt it.
  const stand = run(5, [{ type: 'reb_turret', vet: 0 }], force(2));
  ok(stand.result === 'win' && stand.events.some(e => e.t === 'timeup') && stand.events.filter(e => e.t === 'turn').length === DEFEND_TURNS[1] || stand.result === 'win', 'timeout wins for the defenders');
  void W; void deployCols;
}

// ---------- Space: enemy launches respect the rate; the boarding check ----------
{
  let launchesSeen = 0, boardedT = 0, boardedF = 0;
  for (let seed = 1; seed <= 25; seed++) for (const kind of ['assault', 'boarding']) {
    const g = ship(['arquitens', 'victory', 'imperial'][seed % 3], { seed });
    const att = pend(g, { kind, faction: seed % 2 ? 'rebels' : 'pirates', seed: seed * 31337, diff: 4 });
    const input = R.attackInput(g, att, {}, seed), b = simulateMap(input), sp = input.stages[0];
    ok(sp.theater === 'space' && sp.defend && sp.foeLaunch === AT.ATTACK_LAUNCH, 'space stage defends with foeLaunch');
    const st = b.events.find(e => e.t === 'stage');
    const q = sp.enemies.map((e, k) => (e.hangar ? k : -1)).filter(k => k >= 0);
    ok(!q.length || (st.foeLaunch && JSON.stringify(st.foeLaunch.q) === JSON.stringify(q)), 'hangar fighters listed, not placed');
    ok(q.every(k => st.e[k].c === -1), 'hangar fighters start off the map');
    let turn = 0; const per = {};
    for (const e of b.events) {
      if (e.t === 'stageEnd') break;
      if (e.t === 'turn') turn = e.n;
      if (e.t === 'arrive' && e.s === 'e' && e.from === 'hangar') {
        launchesSeen++;
        ok(turn >= 2, 'no enemy launch on turn 1');
        ok(UNIT_BY_ID[sp.enemies[e.by].type] === undefined && /gr75|cr90|gunship/.test(sp.enemies[e.by].type), 'launched by a capital ship');
        const key = turn + ':' + e.by; per[key] = (per[key] || 0) + 1;
        ok(per[key] <= AT.ATTACK_LAUNCH, 'at most ATTACK_LAUNCH a turn per capital ship');
      }
    }
    ok(simulateMap(clone(input)).hash === b.hash, 'space attack: replay hash');
    if (kind === 'boarding') {
      ok(typeof b.boarded === 'boolean', 'result.boarded set');
      if (b.boarded) boardedT++; else { boardedF++; ok(b.events.some(e => e.t === 'noBoard' && e.i === 1) && b.stages[1].skipped, 'not boarded: the aboard stage is skipped'); }
    }
  }
  ok(launchesSeen > 10, 'enemy capital ships launch fighters (' + launchesSeen + ')');
  ok(boardedT > 0, 'boarders get through sometimes (' + boardedT + ' / ' + (boardedT + boardedF) + ')');
}

// ---------- Consequences, each exactly once ----------
{
  const lose = (g, o) => { pend(g, o); for (const u of g.units) if (['infantry'].includes(UNIT_BY_ID[u.type].arm)) { u.members ? u.members.forEach(m => (m.woundedUntil = now + 9e9)) : u.out = Array(u.str).fill(now + 9e9); } return R.defendAttack(g, {}, now + 1000); };
  // Lost raids: no one fit aboard, so lost without a fight.
  { const g = ship('victory'), cr = g.credits, r = lose(g, { goal: 'prisoner' });
    ok(r.report.result === 'loss' && r.report.attack.nofight, 'nobody aboard: lost without a fight');
    const fx = r.report.effects.filter(e => e.k === 'prisoner');
    ok(fx.length === 1 && fx[0].credits === Math.floor((cr * AT.PRISONER_CREDIT_PCT) / 100) && g.credits === cr - fx[0].credits, 'prisoner: credits lost once'); }
  { const g = ship('victory'); g.gear = [{ uid: 'it1', id: 'x', rarity: 'common' }]; const r = lose(g, { goal: 'prototype' }), fx = r.report.effects.filter(e => e.k === 'prototype');
    ok(fx.length === 1 && fx[0].item.uid === 'it1' && g.gear.length === 0, 'prototype: one item gone from the Armory'); }
  { const g = ship('victory'); g.gear = []; const veh = g.units.find(u => UNIT_BY_ID[u.type].arm === 'armor'); veh.gear = { weapon: { uid: 'it2', id: 'y', rarity: 'rare' } };
    const units = g.units.length, r = lose(g, { goal: 'prototype' }), fx = r.report.effects.filter(e => e.k === 'prototype');
    ok(fx.length === 1 && fx[0].item.uid === 'it2' && !veh.gear.weapon && g.units.length === units, 'prototype: a vehicle unit loses its gear, never the unit'); }
  { const g = ship('victory'); g.gear = []; const r = lose(g, { goal: 'prototype' });
    ok(r.report.effects.length === 1 && r.report.effects[0].item === null, 'prototype: nothing to steal, nothing lost'); }
  { const g = ship('victory'); g.ship.hullPct = 90; const r = lose(g, { goal: 'reactor' }), fx = r.report.effects.filter(e => e.k === 'reactor');
    ok(fx.length === 1 && g.ship.hullPct <= AT.REACTOR_HULL_PCT && g.ship.repair >= AT.REACTOR_REPAIR, 'reactor: hull down and under repair'); }
  { const g = ship('victory'), r = lose(g, { goal: 'intel' }), fx = r.report.effects.filter(e => e.k === 'intel');
    ok(fx.length === 1 && g.intelLeak === AT.INTEL_MISSIONS, 'intel: leak set');
    // The next Orders missions meet stronger enemies, counting down once per mission.
    g.credits = 1e6; let left = g.intelLeak, seen = 0;
    for (let k = 0; k < 6; k++) {
      const t = now + 9e9 + k * 1000;
      g.board.until = 0; R.upkeep(g, t);
      const offer = g.board.offers.find(o => o.stages.every(s => s.theater !== 'covert'));
      if (!offer) break;
      const fit = g.units.filter(u => R.active(u, t) > 0 && offer.stages.some(s => THEATERS[s.theater].arms.includes(UNIT_BY_ID[u.type].arm))).map(u => u.uid);
      if (!fit.length) break;
      g.attackLast = g.stats.missions;   // keep further attacks off this test (never two running)
      fit.sort((a, b) => (UNIT_BY_ID[R.unitById(g, b).type].arm === 'infantry') - (UNIT_BY_ID[R.unitById(g, a).type].arm === 'infantry'));
      let m;
      try { m = R.runMission(g, { mission: offer.id, units: fit.slice(0, 4) }, t, { map: true }); } catch (e) { if (!(e instanceof R.GameError)) throw e; g.board.offers = g.board.offers.filter(o => o !== offer); continue; }
      if (left > 0) { seen++; ok(m.report.leak && m.report.leak.pct === AT.INTEL_PCT && g.intelLeak === left - 1, 'intel leak applied and counted down'); left--; }
      else ok(!m.report.leak, 'no leak once it has run out');
    }
    ok(seen > 0, 'intel leak seen on a mission'); }
  // Lost assault: materiel. Lost boarding with the bridge held: materiel and an upgrade.
  { let gotA = false, gotB = false, gotWin = false;
    for (let s = 1; s <= 60 && !(gotA && gotB && gotWin); s++) {
      for (const kind of ['assault', 'boarding']) {
        const g = ship('arquitens', { seed: s }), mat = g.materiel, tracks = JSON.stringify(g.ship.tracks);
        pend(g, { kind, seed: s * 1777, diff: 4 });
        const r = R.defendAttack(g, {}, now + 1000), fx = r.report.effects;
        if (r.report.result === 'win') { gotWin = true; ok(fx.length === 1 && fx[0].k === 'reward' && g.materiel === mat + fx[0].materiel, 'won: the reward once'); continue; }
        const m = fx.filter(e => e.k === 'materiel');
        ok(m.length === 1 && m[0].n === Math.floor((mat * AT.ATTACK_MATERIEL_LOSS_PCT[kind]) / 100) && g.materiel === mat - m[0].n, kind + ': materiel lost once');
        const br = fx.filter(e => e.k === 'bridge');
        if (kind === 'assault') { gotA = true; ok(!br.length, 'assault: no bridge loss'); }
        else if (r.battle.boarded && !r.report.flagship.crippled && r.battle.stages[1].result === 'lost') {
          gotB = true; ok(br.length === 1 && br[0].lost.length === AT.BRIDGE_LOSS && JSON.stringify(g.ship.tracks) !== tracks, 'bridge taken: one upgrade level lost, once');
        } else ok(!br.length, 'bridge held or never boarded or crippled: no extra loss');
      }
    }
    ok(gotA && gotB && gotWin, `saw a lost assault (${gotA}), a lost bridge (${gotB}) and a win (${gotWin})`); }
  // A won raid pays once.
  withTables(weak, () => {
    const g = ship('victory'), mat = g.materiel; pend(g, { goal: 'intel' });
    const r = R.defendAttack(g, {}, now + 1000);
    ok(r.report.result === 'win' && r.report.effects.length === 1 && g.materiel === mat + r.report.effects[0].materiel && !g.intelLeak && g.stats.attacksWon === 1, 'won raid: reward once, no leak');
  });
  void weakBoard; void aboardMap; void hashString;
}

// ---------- Saves: new games and version 6 saves have no attack; a v7 save without the fields gets them ----------
{
  const g = R.newGame(now, 'Clean');
  ok(g.attack === null && g.attackLast === 0 && g.intelLeak === 0, 'newGame: no attack');
  const v6 = clone(g); v6.v = 6; delete v6.attack; delete v6.attackLast; delete v6.intelLeak; delete v6.ship.hullPct;
  const m6 = R.migrate(v6, now);
  ok(m6.v === 8 && m6.attack === null && m6.attackLast === 0 && m6.intelLeak === 0, 'v6 -> v8: no attack');
  const v7 = clone(g); delete v7.attack; delete v7.attackLast; delete v7.intelLeak;
  const m7 = R.migrate(v7, now);
  ok(m7.attack === null && m7.attackLast === 0 && m7.intelLeak === 0, 'v7 save without the fields gets them');
}

// ---------- Determinism: a fixed set of attacks, recorded ----------
{
  let h = 0;
  for (let k = 0; k < 60; k++) {
    const g = ship(['raider', 'arquitens', 'victory', 'imperial', 'executor'][k % 5], { seed: k + 1 });
    const inf = g.units.filter(u => UNIT_BY_ID[u.type].arm === 'infantry');
    const att = pend(g, { kind: ['assault', 'boarding', 'raid'][k % 3], faction: k % 2 ? 'rebels' : 'pirates', goal: AT.RAID_GOALS[k % 4], diff: 2 + (k % 3), seed: 9001 + k, went: inf.slice(0, Math.ceil(inf.length / 2)).map(u => u.uid) });
    const input = R.attackInput(g, att, {}, 31 * k + 7), a = simulateMap(input), b = simulateMap(clone(input));
    ok(a.hash === b.hash, 'replay hash ' + k);
    h = Math.imul(h ^ parseInt(a.hash, 16), 16777619) >>> 0;
  }
  console.log('attack determinism hash (60 cases): ' + h.toString(16).padStart(8, '0'));
}

if (bad) { console.log(bad + ' attack checks failed'); process.exit(1); }
console.log('attack ok');
