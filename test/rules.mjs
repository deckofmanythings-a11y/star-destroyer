// Exercises every save-changing rule, including a full climb from Raider to the next hull.
import assert from 'node:assert/strict';
import * as E from '../js/data/economy.js';
import * as R from '../js/game/rules.js';
import * as OR from '../js/data/orders.js';
import { genMission } from '../js/game/missiongen.js';
import { OBJECTIVES, repair } from '../js/game/gambits.js';
import { simulate } from '../js/engine/battle.js';
import { UNIT_BY_ID } from '../js/data/units.js';
import { HULL_BY_ID, TRACKS, berths, allTracksMaxed, trackCost, trackMaxOf } from '../js/data/hulls.js';
import { PACKS, START_CREDITS, BOARD_MS } from '../js/data/economy.js';
import { THEATERS, ENV_PENALTY_PCT } from '../js/data/combat.js';
import { ITEM_BY_ID, RARITY_ORDER, RARITY_BY_ID, gearMods, itemMods } from '../js/data/gear.js';
import { aftermath } from '../js/engine/aftermath.js';
import { createRng } from '../js/engine/rng.js';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const throws = (fn, m) => { try { fn(); ok(false, m + ' should fail'); } catch (e) { ok(e instanceof R.GameError, m + ' -> GameError, got ' + e); } };
let now = 1_800_000_000_000;

throws(() => R.newGame(now, 'x'), 'short ship name');
const g = R.newGame(now, 'Relentless');
ok(g.credits === START_CREDITS && g.units.length === 3 && g.ship.hull === 'raider' && g.ship.name === 'Relentless', 'new game');
ok(g.board.offers.length === 3, 'board dealt');
ok(JSON.parse(JSON.stringify(g)).units.length === 3, 'save is plain JSON');

// recruit / berths
throws(() => R.recruit(g, 'tie_ln'), 'a Raider has one hangar berth');
throws(() => R.recruit(g, 'stormtrooper'), 'barracks full');
throws(() => R.upgrade(g, 'hangar'), 'a Raider has no Hangar Bays to upgrade');
throws(() => R.upgrade(g, 'bay'), 'a Raider has no Vehicle Bay');
R.upgrade(g, 'barracks'); throws(() => R.upgrade(g, 'barracks'), 'one level per system on a Raider');
{ const c = g.credits; R.recruit(g, 'stormtrooper'); ok(g.units.length === 4 && g.credits < c, 'recruit'); }
ok(berths(g.ship).infantry === 3 && berths(g.ship).fighter === 1 && berths(g.ship).armor === 0, 'Raider berths');
throws(() => R.recruit(g, 'at_at'), 'AT-AT needs a bigger hull');
throws(() => R.recruit(g, 'death_trooper'), 'requisition-only unit');
throws(() => R.recruit(g, 'at_st'), 'no vehicle bay yet');

// rename / dismiss
const u0 = g.units[0];
R.rename(g, u0.uid, "Vader's Fist"); ok(u0.name === "Vader's Fist", 'rename');
throws(() => R.rename(g, u0.uid, '<b>'), 'bad name');

// mission validation
const sweep = () => g.board.offers.find(o => o.stages.every(s => THEATERS[s.theater].arms.includes('infantry')));
throws(() => R.runMission(g, { mission: 'nope', units: [u0.uid] }, now), 'unknown mission');
throws(() => R.runMission(g, { mission: g.board.offers[0].id, units: [] }, now), 'empty force');

// Play a long campaign with free money: every rule must hold and the save must stay valid.
g.credits = 10_000_000; g.materiel = 10_000_000;
let wins = 0, promos = 0, missions = 0;
const inf = () => g.units.filter(u => UNIT_BY_ID[u.type].arm === 'infantry');
for (let step = 0; step < 900 && promos < 2; step++) {
  now += 20 * 60000;
  R.upkeep(g, now);
  if (g.needShipName) { throws(() => R.nameShip(g, g.pastShips[0].name), 'reused ship name'); R.nameShip(g, 'Ship ' + (promos + 1)); promos++; continue; }
  for (const t of TRACKS) if (g.ship.tracks[t.id] < trackMaxOf(g.ship.hull, t.id)) R.upgrade(g, t.id);
  const cap = berths(g.ship), used = R.berthsUsed(g);
  for (const [arm, type] of [['infantry', 'stormtrooper'], ['fighter', 'tie_ln'], ['armor', 'at_st']]) for (let n = used[arm]; n < cap[arm]; n++) R.recruit(g, type);
  if (R.freeBerth(g, 'hero') && step % 5 === 0) { try { R.openPack(g, 'command'); } catch (e) { ok(e instanceof R.GameError, 'pack error type'); } }
  for (const u of g.units) if (u.str < UNIT_BY_ID[u.type].size) R.reinforce(g, u.uid, now);
  for (const h of g.heroes) if (!h.unit) { const host = inf().find(u => !R.leaderOf(g, u.uid)); try { if (host && step % 2) R.assignHero(g, h.uid, host.uid); } catch (e) { ok(e instanceof R.GameError, 'assign error type'); } }
  now += 60 * 60000; R.upkeep(g, now);
  const offer = g.cards.find(c => c.kind === 'proving') || g.cards[0] || g.board.offers[0];
  if (!offer) { R.newOrders(g, now); continue; }
  const arms = new Set(offer.stages.flatMap(s => THEATERS[s.theater].arms));
  const units = g.units.filter(u => arms.has(UNIT_BY_ID[u.type].arm) && R.active(u, now) > 0).map(u => u.uid);
  const solo = arms.has('hero') ? g.heroes.filter(h => h.woundedUntil <= now && !(h.unit && units.includes(h.unit))).map(h => h.uid) : [];
  let m;
  try { m = R.runMission(g, { mission: offer.id, units, solo, retreat: step % 3 ? 'never' : 'heavy' }, now); }
  catch (e) { ok(e instanceof R.GameError, 'runMission threw ' + e.stack); if (offer.kind) g.cards = g.cards.filter(c => c !== offer); else g.board.offers = g.board.offers.filter(o => o !== offer); continue; }
  missions++; wins += m.report.result === 'win';
  ok(simulate(m.input).hash === m.report.hash, 'client re-sim matches the server hash');
  for (const u of g.units) { const d = UNIT_BY_ID[u.type]; ok(u.str >= 1 && u.str <= d.size && u.out.length <= u.str, 'unit valid after mission: ' + JSON.stringify(u)); }
  for (const h of g.heroes) ok(!h.unit || R.unitById(g, h.unit), 'leader points at a living unit');
  ok(new Set(g.heroes.map(h => h.id)).size === g.heroes.length, 'no duplicate heroes');
  const c = berths(g.ship), n = R.berthsUsed(g);
  ok(n.infantry <= c.infantry && n.fighter <= c.fighter && n.armor <= c.armor && n.hero <= c.hero, 'within berths');
}
ok(promos === 2, `climbed two hulls (got ${promos})`);
ok(g.ship.hull === 'victory' && g.pastShips.length === 2, 'now commanding a Victory');
ok(g.stats.missions === missions && g.stats.wins === wins, 'stats count');
ok(g.log.length <= 40 && g.memorial.length <= 150, 'log caps');
console.log(`campaign: ${missions} missions, ${wins} wins, ${g.stats.membersLost} members lost, ${g.stats.unitsLost} units lost, ${g.stats.heroesLost} heroes lost, cards in hand ${g.cards.length}, arcs ${JSON.stringify(g.arcs)}`);

// packs: every requisition works on a fresh big ship
for (const p of PACKS) { const before = g.units.length + g.heroes.length, stock = g.gear.length; try { const r = R.openPack(g, p.id); ok(r.pulled && (p.arm === 'gear' ? g.gear.length === stock + p.items && RARITY_ORDER.indexOf(r.pulled.items[0].rarity) >= 1 : g.units.length + g.heroes.length === before + 1), 'pack ' + p.id); } catch (e) { ok(e instanceof R.GameError, 'pack ' + p.id + ' ' + e); } }
// ---- Equipment ----
{
  ok(g.gear.length > 0, 'the campaign dropped or bought gear');
  const rng = createRng(77);
  const mk = (base, rarity = 'standard', affixes = []) => { const it = { uid: 'g' + g.nextId++, base, rarity, affixes }; g.gear.push(it); return it; };
  for (let n = 0; n < 400; n++) {
    const arm = ['infantry', 'fighter', 'armor', 'hero'][n % 4], it = R.rollItem(g, rng, { arm, floor: n % 3 ? 'standard' : 'prototype', boost: 150 });
    const b = ITEM_BY_ID[it.base], r = RARITY_BY_ID[it.rarity];
    ok(b && b.arm === arm && it.affixes.length === r.affixes && (!b.rarity || b.rarity === it.rarity) && (n % 3 || RARITY_ORDER.indexOf(it.rarity) >= 2), 'rolled item valid ' + JSON.stringify(it));
    ok(new Set(it.affixes.map(a => a.id)).size === it.affixes.length, 'no duplicate affixes');
    const m = itemMods(it); ok(Object.values(m).every(v => typeof v !== 'number' || Number.isInteger(v)), 'integer mods');
  }
  const st = g.units.find(u => u.type === 'stormtrooper'), tie = g.units.find(u => u.type === 'tie_ln');
  const e11 = mk('e11'), t21 = mk('t21', 'relic', [{ id: 'overcharged', tier: 2 }]), snow = mk('kit_arctic'), cannons = mk('linked_cannons'), kyber = mk('kyber_red', 'relic');
  throws(() => R.equip(g, cannons.uid, st.uid), 'fighter gear on infantry');
  throws(() => R.equip(g, 'nope', st.uid), 'unknown item');
  const before = g.gear.length;
  for (const slot of ['weapon', 'armor', 'device']) if (st.gear[slot]) R.unequip(g, st.uid, slot);
  const base = g.gear.length;
  R.equip(g, e11.uid, st.uid); ok(st.gear.weapon === e11 && g.gear.length === base - 1, 'equip');
  R.equip(g, t21.uid, st.uid); ok(st.gear.weapon === t21 && g.gear.includes(e11) && g.gear.length === base - 1, 'equip swaps the old item back');
  ok(gearMods(R.kitOf(st)).atkPct === 20 + 11 && gearMods(R.kitOf(st)).spd === -1, 'relic mods: positives scale, penalties do not');
  R.unequip(g, st.uid, 'weapon'); ok(!st.gear.weapon && g.gear.includes(t21), 'unequip'); throws(() => R.unequip(g, st.uid, 'weapon'), 'unequip empty slot');
  R.equip(g, snow.uid, st.uid);
  R.autoEquip(g, st.uid); ok(st.gear.armor === snow && st.gear.weapon, 'auto-equip fills slots and leaves an environment kit alone');
  const nf = g.heroes.find(h => !['vader', 'grand_inquisitor', 'fifth_brother', 'seventh_sister', 'ninth_shade'].includes(h.id));
  if (nf) throws(() => R.equip(g, kyber.uid, nf.uid), 'Force-only item on a non-Force hero');
  const cr = g.credits, sc = R.scrap(g, [e11.uid, cannons.uid, 'nope']); ok(sc.scrapped === 2 && g.credits === cr + 30 && !g.gear.includes(e11), 'scrap');
  throws(() => R.scrap(g, ['nope']), 'scrap nothing');

  // Engine: gear changes the fight, the environment penalizes infantry without the kit, and it all stays deterministic.
  const stage = { theater: 'objective', enemies: [{ type: 'pla_militia', vet: 0 }] };
  let seed = 4242;
  const run = (gear, env) => simulate({ engineVersion: 2, seed, env, stages: [stage], force: [{ uid: 'a', type: 'stormtrooper', name: 'A', alive: 10, vet: 0, gear, hero: null }], ship: { turbo: 0 }, retreat: 'never' });
  const plain = run([], 'temperate'), cold = run([], 'arctic'), kitted = run([snow], 'arctic'), armed = run([t21], 'temperate');
  const first = (gear, env) => { let n = 0; for (seed = 1; seed <= 60; seed++) n += run(gear, env).events.find(e => e.t === 'atk' && e.s === 'p').dmg; seed = 4242; return n; };
  const dealt = (b) => first(b.gear, b.env);
  plain.gear = []; plain.env = 'temperate'; cold.gear = []; cold.env = 'arctic'; armed.gear = [t21]; armed.env = 'temperate';
  ok(cold.events[0].pen.length === 1 && kitted.events[0].pen.length === 0 && plain.events[0].pen.length === 0, 'penalty flagged only without the kit');
  ok(dealt(cold) < dealt(plain) * (ENV_PENALTY_PCT + 8) / 100, 'unkitted infantry hit softer in the cold');
  ok(dealt(armed) > dealt(plain) * 1.2, 'a relic weapon hits harder');
  ok(run([t21], 'arctic').hash === run([t21], 'arctic').hash && cold.hash !== plain.hash, 'gear + environment deterministic');
  // Survival gear: fewer permanent losses over many seeds.
  let d0 = 0, d1 = 0; const bacta = mk('bacta', 'relic');
  for (let seed = 1; seed <= 300; seed++) for (const [gear, add] of [[[], (n) => { d0 += n; }], [[bacta], (n) => { d1 += n; }]]) {
    const inp = { engineVersion: 2, seed, env: 'temperate', stages: [{ theater: 'objective', enemies: [{ type: 'reb_commandos', vet: 2 }, { type: 'reb_commandos', vet: 2 }] }], force: [{ uid: 'a', type: 'stormtrooper', name: 'A', alive: 10, vet: 0, gear, hero: null }], ship: { turbo: 0 }, retreat: 'never' };
    add(aftermath(inp, simulate(inp)).units[0].dead);
  }
  ok(d1 < d0 * 0.85, `bacta saves lives (${d0} -> ${d1})`);

  // Loss and salvage: a wiped unit takes its kit with it; on a win about a quarter comes back.
  let lost = 0, saved = 0, lostOnLoss = 0, savedOnLoss = 0;
  for (let n = 0; n < 250; n++) {
    const h = R.newGame(now, 'Salvage');
    const u = h.units[0]; u.str = 1; u.gear = { weapon: { uid: 'x1', base: 'e11', rarity: 'standard', affixes: [] }, armor: { uid: 'x2', base: 'plastoid', rarity: 'standard', affixes: [] } };
    const strong = n % 2 === 0;
    if (strong) { h.units[1].xp = 1500; h.units[1].gear = { weapon: { uid: 'x3', base: 't21', rarity: 'relic', affixes: [] } }; }
    h.board.offers = [{ id: 'mm', tpl: 'sweep', name: 'T', text: '', planet: 'Lothal', faction: 'rebels', diff: 3, credits: 10, xp: 10, threat: 100,
      stages: [{ theater: 'objective', enemies: strong ? [{ type: 'reb_troopers', vet: 0 }] : [{ type: 'reb_commandos', vet: 4 }, { type: 'reb_commandos', vet: 4 }, { type: 'reb_commandos', vet: 4 }] }] }];
    const m = R.runMission(h, { mission: 'mm', units: strong ? [u.uid, h.units[1].uid] : [u.uid], retreat: 'never' }, now);
    if (R.unitById(h, u.uid)) continue;                      // the lone trooper survived this one
    const back = h.gear.filter(i => i.uid === 'x1' || i.uid === 'x2').length;
    ok(m.report.salvaged.length === back && m.report.gearLost.filter(l => l.from === u.name).length === 2 - back, 'report matches the Armory');
    if (m.report.result === 'win') { lost += 2 - back; saved += back; } else { lostOnLoss += 2 - back; savedOnLoss += back; }
  }
  ok(savedOnLoss === 0 && lostOnLoss > 0, 'nothing is salvaged from a lost mission');
  ok(saved > 0 && lost > saved, `some gear salvaged on wins (${saved} of ${saved + lost})`);
  // dismissing a unit returns its kit
  const stock = g.gear.length, kit = R.kitOf(st).length; R.dismiss(g, st.uid); ok(g.gear.length === stock + kit, 'dismiss returns the kit');
  // old saves gain the new fields
  const old = JSON.parse(JSON.stringify(R.newGame(now, 'Oldsave'))); delete old.gear; old.units.forEach(u => delete u.gear);
  R.migrate(old); ok(Array.isArray(old.gear) && old.units.every(u => u.gear), 'migrate adds gear');
}
// ---- Deep Strike (roguelite) and special rooms ----
{
  const RN = await import('../js/data/run.js');
  const { play, retired } = await import('./run-sim.mjs');
  const fresh = R.newGame(now, 'Fresh');
  throws(() => R.runStart(fresh, 0, now), 'no retired flagship yet');
  throws(() => R.runDeploy(fresh, {}, now), 'no run under way');
  let complete = 0, lostRuns = 0, artifacts = 0;
  for (let n = 0; n < 60; n++) {
    const h = retired(n % 4, now), c0 = h.credits, g0 = h.gear.length, mainUnits = JSON.stringify(h.units);
    const check = (x) => {
      ok(JSON.stringify(x.units) === mainUnits, 'a run never touches the main forces');
      const r = x.run; if (!r) return;
      ok(r.step < r.length && r.wins === r.step, 'run counters');
      ok(r.phase === 'spoils' ? r.spoils.length >= 1 && new Set(r.spoils.map(o => o.kind)).size === r.spoils.length : r.board.offers.length >= 1, 'run always has a next choice');
      for (const u of r.units) { const d = UNIT_BY_ID[u.type]; ok(u.str >= 1 && u.str <= d.size && u.out.length <= u.str, 'run unit valid'); }
      const cap = berths(r.ship), used = R.berthsUsed(r);
      ok(used.infantry <= cap.infantry && used.fighter <= cap.fighter && used.armor <= cap.armor && used.hero <= cap.hero, 'run within berths');
      ok(JSON.parse(JSON.stringify(x)).run.step === r.step, 'run is plain JSON');
    };
    const res = play(h, 0, now, check);
    ok(!h.run && h.lastRun === res, 'run ended and reported');
    ok(res.schematics === RN.schematicsFor(res.wins, res.how === 'complete') && h.schematics === res.schematics, 'schematics paid');
    ok(h.credits === c0 + res.credits && h.gear.length === g0 + res.items.length, 'credits and items paid to the main account');
    if (res.how === 'complete') { complete++; ok(res.wins === RN.RUN_LENGTH && res.items.length === 1 && res.items[0].rarity === 'artifact', 'finishing gives an Artifact'); }
    else { lostRuns++; ok(res.wins < RN.RUN_LENGTH, 'unfinished run'); }
    artifacts += res.items.filter(i => i.rarity === 'artifact').length;
    throws(() => R.runStart(h, 0, now + 1000), 'ship still refitting');
    R.runStart(h, 0, now + RN.RUN_COOLDOWN_MS); ok(h.run && h.run.units.length === RN.RUN_START[n % 4].units.length, 'second run after the refit');
    throws(() => R.runStart(h, 0, now + 2 * RN.RUN_COOLDOWN_MS), 'one run at a time');
    throws(() => R.runPick(h, 0), 'no spoils before a win');
    const ab = R.runAbandon(h, now); ok(!h.run && ab.ended.how === 'abandoned' && ab.ended.wins === 0 && ab.ended.schematics === 0, 'abandon');
  }
  ok(complete > 0 && lostRuns > complete, `Deep Strike is deadly but winnable (${complete} of 60 finished)`);
  // Rooms: only schematics buy them, three levels each, and they change the main game.
  const h = retired(0, now);
  throws(() => R.buildRoom(h, 'bacta_ward'), 'no schematics');
  h.schematics = 6; R.buildRoom(h, 'bacta_ward'); R.buildRoom(h, 'bacta_ward'); R.buildRoom(h, 'bacta_ward');
  ok(h.rooms.bacta_ward === 3 && h.schematics === 0, 'room built to level 3 for 1 + 2 + 3');
  h.schematics = 9; throws(() => R.buildRoom(h, 'bacta_ward'), 'room at max'); throws(() => R.buildRoom(h, 'nope'), 'unknown room');
  R.buildRoom(h, 'ion_battery');
  h.board.offers = [{ id: 'mm', tpl: 'uprising', name: 'T', text: '', planet: 'Lothal', faction: 'planetary', diff: 1, credits: 10, xp: 10, threat: 20, stages: [{ theater: 'ground', enemies: [{ type: 'pla_militia', vet: 0 }] }] }];
  const m = R.runMission(h, { mission: 'mm', units: [h.units[0].uid] }, now);
  ok(m.input.ship.turbo === 1 && m.input.ship.survival === 12 && m.battle.events.some(e => e.t === 'sup' && e.k === 'orb'), 'rooms reach the battle: orbital strike and survival');
  // Artifacts never come from ordinary rolls.
  const rng = createRng(5); let seen = 0;
  for (let n = 0; n < 3000; n++) seen += R.rollItem(h, rng, { arm: 'infantry', floor: 'relic', boost: 400 }).rarity === 'artifact';
  ok(seen === 0, 'no Artifact from an ordinary roll');
  const art = R.rollItem(h, rng, { arm: 'hero', rarity: 'artifact' }); ok(art.rarity === 'artifact' && art.affixes.length === 2, 'explicit Artifact roll');
}
// board refresh
const until = g.board.until; R.upkeep(g, until + 1); ok(g.board.until === until + 1 + BOARD_MS, 'board redealt on time');
// ---- 0.4.0: reinforcements are fit at once; flagship systems cost materiel only ----
{
  const now = 1_800_000_000_000, g = R.newGame(now, 'Materiel');
  assert.equal(g.materiel, E.START_MATERIEL);
  const u = g.units[0]; u.str = 3; u.out = [];
  R.reinforce(g, u.uid, now);
  assert.equal(R.active(u, now), UNIT_BY_ID[u.type].size, 'replacements are fit for duty at once');
  assert.equal(u.out.length, 0);
  const c0 = g.credits; g.credits = 10_000_000; g.materiel = 0;
  assert.throws(() => R.upgrade(g, 'barracks'), /materiel/);
  g.materiel = trackCost(g.ship.hull, 0);
  R.upgrade(g, 'barracks');
  assert.equal(g.materiel, 0); assert.equal(g.credits, 10_000_000, 'upgrades never touch credits');
  assert.equal(R.migrate({ ...JSON.parse(JSON.stringify(g)), materiel: undefined }).materiel, 0);
  assert.equal(E.materielFor(100), E.MATERIEL_PCT);
}
console.log('materiel ok');

// ---- 0.5.0: Gambits ----
{
  const now = 1_800_000_000_000;
  // every rolled Gambit is well formed and never limits alone
  let seen = 0;
  for (let sd = 1; sd <= 3000; sd++) {
    const m = genMission(sd, { tier: sd % 4, heroes: sd % 2 === 0, gambit: true });
    if (!m.gambit) continue; seen++;
    assert.ok(m.gambit.objs.length >= 1 && m.gambit.objs.length <= 3 && m.gambit.name);
    assert.ok(m.gambit.objs.some(o => !OBJECTIVES[o.id].limit), 'a Gambit needs something to achieve');
    // every objective can be met on this mission, and together
    const ids = m.gambit.objs.map(o => o.id), th = m.stages.map(x => x.theater);
    if (ids.includes('officer')) assert.ok(th.some(t => t !== 'space') && !th.every(t => t === 'covert'), 'an officer objective needs somewhere an officer can fight: ' + th);
    if (ids.includes('no_armor')) assert.ok(th.includes('ground'), 'no armor only where armor could go');
    if (ids.includes('sky') || ids.includes('no_air')) assert.ok(th.slice(0, -1).includes('space'), 'sky objectives need a Space Battle before the end');
    assert.ok(!(ids.includes('no_air') && (ids.includes('sky') || ids.includes('swift'))), 'conceding the sky clashes with winning it: ' + ids);
    assert.equal(repair(m.gambit, m), m.gambit, 'a freshly rolled Gambit needs no repair');
    assert.equal(new Set(m.gambit.objs.map(o => o.id)).size, m.gambit.objs.length);
    assert.ok(!(m.gambit.objs.some(o => o.id === 'sky') && m.gambit.objs.some(o => o.id === 'no_air')));
    const plain = genMission(sd, { tier: sd % 4, heroes: sd % 2 === 0 });
    assert.deepEqual({ ...m, gambit: undefined }, { ...plain, gambit: undefined }, 'the Gambit roll does not change the mission');
  }
  assert.ok(seen > 300, 'Gambits turn up');
  const easy = (gambit, take) => {
    for (let tries = 0; tries < 40; tries++) {
      const g = R.newGame(now, 'Bet');
      const offer = g.board.offers[0];
      Object.assign(offer, { stages: [{ theater: 'objective', enemies: [{ type: 'pla_militia', vet: 0 }] }], credits: 100, gambit });
      const before = { c: g.credits, m: g.materiel, gear: g.gear.length };
      const m = R.runMission(g, { mission: offer.id, units: g.units.filter(u => UNIT_BY_ID[u.type].arm === 'infantry').map(u => u.uid), solo: [], retreat: 'never', gambit: take }, now);
      if (m.battle.result === 'win') return { g, m, before };
    }
    throw new Error('never won the easy mission');
  };
  const sure = { name: 'Sure', objs: [{ id: 'lean', n: 99 }] }, never = { name: 'Never', objs: [{ id: 'lean', n: 0 }] };
  let x = easy(sure, true);
  assert.ok(x.m.report.gambit.ok && x.m.report.gambit.item);
  assert.equal(x.m.report.credits, 100 + E.GAMBIT_BONUS_PCT[1]);
  assert.equal(x.g.credits - x.before.c, x.m.report.credits);
  assert.equal(x.g.materiel - x.before.m, E.materielFor(x.m.report.credits));
  assert.ok(RARITY_ORDER.indexOf(x.m.report.gambit.item.rarity) >= RARITY_ORDER.indexOf(E.GAMBIT_ITEM_FLOOR[1]));
  x = easy(never, true);
  assert.ok(!x.m.report.gambit.ok);
  assert.equal(x.m.report.credits, 0); assert.equal(x.g.credits, x.before.c); assert.equal(x.g.materiel, x.before.m);
  x = easy(never, false);
  assert.equal(x.m.report.credits, 100, 'a Gambit left alone changes nothing');
  assert.ok(!x.m.report.gambit.taken && !x.m.report.gambit.ok);
  x = easy(sure, false);
  assert.equal(x.m.report.credits, 100); assert.ok(!x.m.report.gambit.item);
}
  {
    const sp = { stages: [{ theater: 'space', enemies: [{}] }] }, mix = { stages: [{ theater: 'space', enemies: [{}] }, { theater: 'objective', enemies: [{}] }] };
    assert.equal(repair({ name: 'x', objs: [{ id: 'officer' }] }, sp), null);
    assert.deepEqual(repair({ name: 'x', objs: [{ id: 'officer' }, { id: 'swift', n: 3 }] }, sp).objs, [{ id: 'swift', n: 3 }]);
    assert.deepEqual(repair({ name: 'x', objs: [{ id: 'no_air' }, { id: 'swift', n: 3 }, { id: 'no_dead', n: 0 }] }, mix).objs, [{ id: 'no_air' }, { id: 'no_dead', n: 0 }]);
    assert.equal(repair({ name: 'x', objs: [{ id: 'no_air' }, { id: 'swift', n: 3 }] }, mix), null);   // only a limit is left
  }
console.log('gambits ok');
// ---- 0.6.0: battle orders ----
{
  const now = 1_800_000_000_000;
  const setup = () => {
    const g = R.newGame(now, 'Orders'); g.credits = 5000;
    const offer = g.board.offers[0];
    Object.assign(offer, { stages: [{ theater: 'ground', enemies: [{ type: 'pla_militia', vet: 0 }] }, { theater: 'objective', enemies: [{ type: 'pla_militia', vet: 0 }] }], credits: 200, gambit: undefined });
    return { g, offer, inf: g.units.filter(u => UNIT_BY_ID[u.type].arm === 'infantry').map(u => u.uid) };
  };
  // defaults: the input carries neutral orders and no support is charged
  let { g, offer, inf } = setup();
  let m = R.runMission(g, { mission: offer.id, units: inf, solo: [], retreat: 'never', orders: { doctrine: 'nonsense', support: 'bogus' } }, now);
  assert.deepEqual(m.input.orders, { doctrine: 'standard', fire: 'line', orbital: 'spread', support: 'none' });
  assert.equal(m.report.supportCost, 0);
  // support is paid at launch, win or lose, and shows up in the input
  ({ g, offer, inf } = setup());
  const c0 = g.credits;
  m = R.runMission(g, { mission: offer.id, units: inf, solo: [], retreat: 'never', orders: { support: 'medevac', doctrine: 'shock', fire: 'focus' } }, now);
  assert.equal(m.report.supportCost, OR.supportCost(200));
  assert.equal(g.credits, c0 - OR.supportCost(200) + m.report.credits);
  assert.equal(m.input.ship.survival, OR.SUPPORT_BY_ID.medevac.survival);
  assert.equal(m.input.orders.doctrine, 'shock');
  ({ g, offer, inf } = setup()); g.credits = 0;
  assert.throws(() => R.runMission(g, { mission: offer.id, units: inf, solo: [], retreat: 'never', orders: { support: 'stims' } }, now), /Not enough credits/);
  // ordnance needs a Ground Assault
  ({ g, offer, inf } = setup()); offer.stages = [offer.stages[1]];
  m = R.runMission(g, { mission: offer.id, units: inf, solo: [], retreat: 'never', orders: { support: 'ordnance' } }, now);
  assert.equal(m.input.orders.support, 'none'); assert.equal(m.report.supportCost, 0);
  // holding back: the held unit takes no part in stage 1; holding everyone is refused
  ({ g, offer, inf } = setup());
  m = R.runMission(g, { mission: offer.id, units: inf, solo: [], retreat: 'never', from: { [inf[1]]: 1 } }, now);
  assert.equal(m.input.force[1].from, 1);
  const st0 = m.battle.events.find(e => e.t === 'stage' && e.i === 0);
  assert.deepEqual(st0.p, [0]);
  ({ g, offer, inf } = setup());
  assert.throws(() => R.runMission(g, { mission: offer.id, units: inf, solo: [], retreat: 'never', from: Object.fromEntries(inf.map(u => [u, 1])) }, now), /held back/);
  // orders change the battle but not its determinism; no orders = the old engine exactly
  const base = { engineVersion: 4, seed: 99, env: 'temperate', retreat: 'never', ship: { turbo: 2, survival: 0 },
    stages: [{ theater: 'ground', enemies: [{ type: 'reb_troopers', vet: 1 }, { type: 'reb_troopers', vet: 0 }] }],
    force: [{ uid: 'a', type: 'stormtrooper', name: 'A', alive: 10, vet: 0, gear: [], hero: null }, { uid: 'b', type: 'stormtrooper', name: 'B', alive: 10, vet: 0, gear: [], hero: null }] };
  const h0 = simulate(base).hash;
  assert.equal(simulate({ ...base, orders: { doctrine: 'standard', fire: 'line', orbital: 'spread', support: 'none' } }).hash, h0);
  for (const o of [{ doctrine: 'shock' }, { doctrine: 'methodical' }, { orbital: 'danger' }, { support: 'intel' }]) {
    const a = simulate({ ...base, orders: o }), b = simulate({ ...base, orders: o });
    assert.equal(a.hash, b.hash); assert.notEqual(a.hash, h0, JSON.stringify(o));
  }
  // fire orders, on a wider fight with no bombardment to thin the line first
  const wide = { ...base, ship: { turbo: 0, survival: 0 }, stages: [{ theater: 'ground', enemies: [{ type: 'reb_troopers', vet: 2 }, { type: 'pla_militia', vet: 0 }, { type: 'reb_troopers', vet: 0 }] }] };
  const w0 = simulate(wide).hash;
  for (const f of ['focus', 'heavy']) assert.notEqual(simulate({ ...wide, orders: { fire: f } }).hash, w0, f);
  assert.ok(simulate({ ...base, orders: { orbital: 'danger' } }).events.some(e => e.t === 'sup' && e.k === 'close'));
}
console.log('orders ok');
console.log(bad ? `rules: ${bad} failures` : 'rules ok'); process.exit(bad ? 1 : 0);
