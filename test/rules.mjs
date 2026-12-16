// Exercises every save-changing rule, including a full climb from Raider to the next hull.
import assert from 'node:assert/strict';
import * as E from '../js/data/economy.js';
import * as R from '../js/game/rules.js';
import * as OR from '../js/data/orders.js';
import { genMission } from '../js/game/missiongen.js';
import { OBJECTIVES, repair } from '../js/game/gambits.js';
import { simulate, playerUnit } from '../js/engine/battle.js';
import { UNITS, UNIT_BY_ID, berthSize, canCarry, isNamed, RANK_WEIGHTS } from '../js/data/units.js';
import { HULLS, HULL_BY_ID, TRACKS, berths, allTracksMaxed, trackCost, trackMaxOf, deployCap, baseBerths } from '../js/data/hulls.js';
import { PACKS, START_CREDITS, BOARD_MS } from '../js/data/economy.js';
import { THEATERS, ENV_PENALTY_PCT, VET_XP } from '../js/data/combat.js';
import { ITEM_BY_ID, RARITY_ORDER, RARITY_BY_ID, gearMods, itemMods } from '../js/data/gear.js';
import { aftermath } from '../js/engine/aftermath.js';
import { createRng } from '../js/engine/rng.js';
// Every new seed the rules pick (js/engine/rng.js randomSeed: mission seeds, battle seeds, packs) comes from this fixed
// stream, as in test/map-sim.mjs, so the whole file is the same run every time. With the system's random source, the
// statistical checks below failed now and then by chance alone: 60 Deep Strike runs finish 3 on average and none at all
// about one time in 25.
{ let s = 0x51a7c0de; Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues(u) { for (let i = 0; i < u.length; i++) { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; u[i] = s; } return u; } } }); }
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const throws = (fn, m) => { try { fn(); ok(false, m + ' should fail'); } catch (e) { ok(e instanceof R.GameError, m + ' -> GameError, got ' + e); } };
let now = 1_800_000_000_000;
// A named unit built by hand for a test (the rules never seat more than a pack brings). o: xp, ranks, gear, wounded (members out until).
let made = 0;
const squad = (g, type, n, o = {}) => {
  const u = { uid: 'q' + ++made, type, name: 'Test ' + made, gear: o.gear || {}, members: Array.from({ length: n }, (_, i) => ({ id: `${UNIT_BY_ID[type].tag}-T${String(made).padStart(2, '0')}${i}`, name: null, rank: (o.ranks && o.ranks[i]) || 0, xp: o.xps ? o.xps[i] : o.xp || 0, woundedUntil: (o.wounded && o.wounded[i]) || 0 })) };
  g.units.push(u);
  return u;
};
// A whole unit built by hand. o: xp, gear, out.
const platoon = (g, type, str, o = {}) => {
  const u = { uid: 'q' + ++made, type, name: 'Test ' + made, gear: o.gear || {}, xp: o.xp || 0, str, out: o.out || [], roster: Array.from({ length: str }, (_, i) => ({ id: `${UNIT_BY_ID[type].tag}-W${String(made).padStart(2, '0')}${i}`, name: null })) };
  g.units.push(u);
  return u;
};

throws(() => R.newGame(now, 'x'), 'short ship name');
const g = R.newGame(now, 'Relentless');
ok(g.credits === START_CREDITS && g.units.length === 2 && g.ship.hull === 'raider' && g.ship.name === 'Relentless', 'new game');
ok(g.board.offers.length === 3, 'board dealt');
ok(JSON.parse(JSON.stringify(g)).units.length === 2, 'save is plain JSON');

// recruit / berths: on a Raider every arm is at the named level, so people come by pack, one at a time
throws(() => R.recruit(g, 'tie_ln'), 'no direct recruiting at the named level');
throws(() => R.recruit(g, 'stormtrooper'), 'no direct recruiting at the named level (soldiers)');
throws(() => R.upgrade(g, 'hangar'), 'a Raider has no Hangar Bays to upgrade');
throws(() => R.upgrade(g, 'barracks'), 'a Raider has no Barracks to upgrade');
ok(berths(g.ship).infantry === 1 && berths(g.ship).fighter === 1 && berths(g.ship).armor === 0, 'Raider berths, nothing upgraded');
R.upgrade(g, 'bay'); throws(() => R.upgrade(g, 'bay'), 'one level per system on a Raider');
ok(berths(g.ship).armor === 1, 'the Vehicle Bay adds the ground berth');
throws(() => R.openPack(g, 'infantry'), 'no whole-unit packs at the named level');

// rename / dismiss
const u0 = g.units[0];
R.rename(g, u0.uid, "Vader's Fist"); ok(u0.name === "Vader's Fist", 'rename');
throws(() => R.rename(g, u0.uid, '<b>'), 'bad name');

// mission validation
throws(() => R.runMission(g, { mission: 'nope', units: [u0.uid] }, now), 'unknown mission');
throws(() => R.runMission(g, { mission: g.board.offers[0].id, units: [] }, now), 'empty force');

// Every unit and member is well formed; designations are unique within the save.
const validSave = (x, tag) => {
  const seen = new Set();
  for (const u of x.units) {
    const size = R.sizeOf(x, u);
    if (u.members) {
      ok(u.members.length >= 1 && u.members.length <= size && isNamed(x.ship.hull, UNIT_BY_ID[u.type].arm), `${tag}: named unit valid ${JSON.stringify(u)}`);
      for (const m of u.members) { ok(Number.isInteger(m.xp) && m.xp >= 0 && [0, 1, 2].includes(m.rank) && m.id.startsWith(UNIT_BY_ID[u.type].tag + '-'), `${tag}: member valid ${JSON.stringify(m)}`); ok(!seen.has(m.id), `${tag}: designation unique ${m.id}`); seen.add(m.id); }
    } else {
      ok(u.str >= 1 && u.str <= size && u.out.length <= u.str && u.roster.length === u.str && !isNamed(x.ship.hull, UNIT_BY_ID[u.type].arm), `${tag}: whole unit valid ${JSON.stringify({ ...u, roster: u.roster.length })}`);
      for (const m of u.roster) { ok(!seen.has(m.id), `${tag}: roster designation unique ${m.id}`); seen.add(m.id); }
    }
  }
};
validSave(g, 'new game');

// Fill every berth the way a player would: named packs (choosing a seat when asked) or whole units.
const fill = (x) => {
  for (const p of R.packsFor(x)) {
    if (p.level === 'named') {
      for (let n = 0; n < 40 && R.seatableTypes(x, p.arm).length; n++) { const r = R.openPack(x, p.id); if (x.recruit) R.seatRecruit(x, r.pulled.seats[n % r.pulled.seats.length]); }
    } else if (p.level === 'whole') {
      const cheap = ['stormtrooper', 'tie_ln', 'at_st', 'occupier'].map(id => UNIT_BY_ID[id]).filter(d => d.arm === p.arm && R.canRecruit(x, d.id))[0];
      while (cheap && R.freeBerth(x, p.arm)) R.recruit(x, cheap.id);
    }
  }
};

// Play a long campaign with free money: every rule must hold and the save must stay valid.
g.credits = 10_000_000; g.materiel = 10_000_000;
let wins = 0, promos = 0, missions = 0;
const inf = () => g.units.filter(u => UNIT_BY_ID[u.type].arm === 'infantry');
for (let step = 0; step < 900 && promos < 3; step++) {
  now += 20 * 60000;
  R.upkeep(g, now);
  if (g.needShipName) { throws(() => R.nameShip(g, g.pastShips[0].name), 'reused ship name'); R.nameShip(g, 'Ship ' + (promos + 1)); promos++; validSave(g, 'after promotion'); continue; }
  for (const t of TRACKS) if (g.ship.tracks[t.id] < trackMaxOf(g.ship.hull, t.id)) R.upgrade(g, t.id);
  fill(g);
  if (R.freeBerth(g, 'hero') && step % 5 === 0) { try { R.openPack(g, 'command'); } catch (e) { ok(e instanceof R.GameError, 'pack error type'); } }
  for (const u of g.units) if (!u.members && u.str < R.sizeOf(g, u)) R.reinforce(g, u.uid, now);
  for (const h of g.heroes) if (!h.unit) { const host = inf().find(u => !R.leaderOf(g, u.uid)); try { if (host && step % 2) R.assignHero(g, h.uid, host.uid); } catch (e) { ok(e instanceof R.GameError, 'assign error type'); } }
  now += 60 * 60000; R.upkeep(g, now);
  const offer = g.cards.find(c => c.kind === 'proving') || g.cards[0] || g.board.offers[0];
  if (!offer) { R.newOrders(g, now); continue; }
  const arms = new Set(offer.stages.flatMap(s => THEATERS[s.theater].arms));
  const units = R.autoPick(g, offer, now);
  ok(units.length <= deployCap(g.ship), 'the Quartermaster respects the deployment cap');
  const solo = arms.has('hero') ? g.heroes.filter(h => h.woundedUntil <= now && !(h.unit && units.includes(h.unit))).map(h => h.uid) : [];
  let m;
  try { m = R.runMission(g, { mission: offer.id, units, solo, retreat: step % 3 ? 'never' : 'heavy' }, now); }
  catch (e) { ok(e instanceof R.GameError, 'runMission threw ' + e.stack); if (offer.kind) g.cards = g.cards.filter(c => c !== offer); else g.board.offers = g.board.offers.filter(o => o !== offer); continue; }
  missions++; wins += m.report.result === 'win';
  ok(simulate(m.input).hash === m.report.hash, 'client re-sim matches the server hash');
  validSave(g, 'after mission');
  for (const h of g.heroes) ok(!h.unit || R.unitById(g, h.unit), 'leader points at a living unit');
  ok(new Set(g.heroes.map(h => h.id)).size === g.heroes.length, 'no duplicate heroes');
  const c = berths(g.ship), n = R.berthsUsed(g);
  ok(n.infantry <= c.infantry && n.fighter <= c.fighter && n.armor <= c.armor && n.hero <= c.hero, 'within berths');
}
ok(promos === 3, `climbed three hulls (got ${promos})`);
ok(g.ship.hull === 'imperial' && g.pastShips.length === 3, 'now commanding an Imperial');
ok(g.stats.missions === missions && g.stats.wins === wins, 'stats count');
ok(g.log.length <= 40 && g.memorial.length <= 150, 'log caps');
console.log(`campaign: ${missions} missions, ${wins} wins, ${g.stats.membersLost} members lost, ${g.stats.unitsLost} units lost, ${g.stats.heroesLost} heroes lost, cards in hand ${g.cards.length}, arcs ${JSON.stringify(g.arcs)}`);

// packs: every requisition issued on this hull works (or refuses with a GameError)
for (const p of R.packsFor(g)) { const before = g.units.length + g.heroes.length, stock = g.gear.length; try { const r = R.openPack(g, p.id); if (g.recruit) R.seatRecruit(g, 'none'); ok(r.pulled && (p.arm === 'gear' ? g.gear.length === stock + p.items && RARITY_ORDER.indexOf(r.pulled.items[0].rarity) >= 1 : p.level === 'named' ? r.pulled.member : g.units.length + g.heroes.length === before + 1), 'pack ' + p.id); } catch (e) { ok(e instanceof R.GameError, 'pack ' + p.id + ' ' + e); } }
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
    const u = h.units[0]; u.members.length = 1; u.gear = { weapon: { uid: 'x1', base: 'e11', rarity: 'standard', affixes: [] }, armor: { uid: 'x2', base: 'plastoid', rarity: 'standard', affixes: [] } };
    const strong = n % 2 === 0;
    const help = strong ? squad(h, 'stormtrooper', 10, { xp: 1500, gear: { weapon: { uid: 'x3', base: 't21', rarity: 'relic', affixes: [] } } }) : null;
    h.board.offers = [{ id: 'mm', tpl: 'sweep', name: 'T', text: '', planet: 'Lothal', faction: 'rebels', diff: 3, credits: 10, xp: 10, threat: 100,
      stages: [{ theater: 'objective', enemies: strong ? [{ type: 'reb_troopers', vet: 0 }] : [{ type: 'reb_commandos', vet: 4 }, { type: 'reb_commandos', vet: 4 }, { type: 'reb_commandos', vet: 4 }] }] }];
    const m = R.runMission(h, { mission: 'mm', units: strong ? [u.uid, help.uid] : [u.uid], retreat: 'never' }, now);
    if (R.unitById(h, u.uid)) continue;                      // the lone trooper survived this one
    const back = h.gear.filter(i => i.uid === 'x1' || i.uid === 'x2').length;
    ok(m.report.salvaged.length === back && m.report.gearLost.filter(l => l.from === u.name).length === 2 - back, 'report matches the Armory');
    if (m.report.result === 'win') { lost += 2 - back; saved += back; } else { lostOnLoss += 2 - back; savedOnLoss += back; }
  }
  ok(savedOnLoss === 0 && lostOnLoss > 0, 'nothing is salvaged from a lost mission');
  ok(saved > 0 && lost > saved, `some gear salvaged on wins (${saved} of ${saved + lost})`);
  // dismissing a unit returns its kit
  const stock = g.gear.length, kit = R.kitOf(st).length; R.dismiss(g, st.uid); ok(g.gear.length === stock + kit, 'dismiss returns the kit');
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
      validSave(r, 'run');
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
  g.ship.hull = 'imperial';                                // whole units: Reinforce exists at this level
  const u = platoon(g, 'stormtrooper', 3), c1 = g.credits;
  R.reinforce(g, u.uid, now);
  assert.equal(R.active(u, now), 10, 'replacements are fit for duty at once');
  assert.equal(u.out.length, 0); assert.equal(u.roster.length, 10, 'replacements join the roster');
  assert.equal(c1 - g.credits, 7 * Math.ceil((UNIT_BY_ID.stormtrooper.cost * E.REINFORCE_COST_PCT * E.REINFORCE_HULL_PCT[3]) / 10000 / 10));
  g.credits = 10_000_000; g.materiel = 0;
  assert.throws(() => R.upgrade(g, 'barracks'), /materiel/);
  g.materiel = trackCost(g.ship.hull, 0);
  R.upgrade(g, 'barracks');
  assert.equal(g.materiel, 0); assert.equal(g.credits, 10_000_000, 'upgrades never touch credits');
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
    squad(g, 'stormtrooper', 10);                          // a second soldier unit, to hold one back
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
// ---- 0.9.0: the scale redesign (docs/SCALE-PLAN.md) ----
{
  const now = 1_800_000_000_000;
  const at = (hull, o = {}) => { const g = R.newGame(now, 'Scale'); g.ship.hull = hull; Object.assign(g.ship.tracks, o); g.credits = 1e7; return g; };
  // Berth table and size by hull
  assert.deepEqual(HULLS.map(h => baseBerths(h.id).infantry), [1, 1, 2, 5, 20]);
  assert.deepEqual(HULLS.map(h => baseBerths(h.id).fighter), [1, 1, 3, 4, 12]);
  assert.deepEqual(HULLS.map(h => baseBerths(h.id).armor), [0, 1, 1, 4, 15]);
  const sizes = (type) => HULLS.map(h => berthSize(h.id, type));
  assert.deepEqual(sizes('stormtrooper'), [10, 10, 10, 10, 10]);
  assert.deepEqual(sizes('tie_ln'), [2, 3, 6, 6, 12]);
  assert.deepEqual(sizes('gunboat'), [2, 2, 4, 4, 8]);
  assert.deepEqual(sizes('tie_defender'), [2, 2, 4, 4, 8]);
  assert.deepEqual(sizes('death_trooper'), [8, 8, 8, 8, 8]);
  assert.deepEqual(sizes('dark_trooper'), [6, 6, 6, 6, 6]);
  assert.deepEqual(sizes('occupier'), [1, 2, 2, 2, 2]);                        // 0.13.0: two tanks a section (was [1, 3, 3, 3, 3])
  assert.deepEqual(sizes('at_st'), [0, 1, 2, 2, 2]);
  assert.deepEqual(sizes('at_dp'), [0, 1, 2, 2, 2]);
  assert.deepEqual(sizes('at_at'), [0, 0, 1, 1, 1]);
  assert.ok(canCarry('raider', 'occupier') && !canCarry('raider', 'at_st') && canCarry('arquitens', 'at_dp') && !canCarry('arquitens', 'at_at') && canCarry('victory', 'at_at'), 'ground unlocks');
  assert.deepEqual(HULLS.map(h => ['infantry', 'fighter', 'armor'].map(a => isNamed(h.id, a) ? 'n' : 'w').join('')), ['nnn', 'nnn', 'wnn', 'www', 'www'], 'loop level per arm per hull');
  assert.deepEqual(HULLS.map(h => deployCap({ hull: h.id })), [3, 6, 13, 24, 36]);
  assert.equal(deployCap({ hull: 'raider', extra: 1 }), 6, 'Expanded bays raise the cap with the berths');
  { const s = { hull: 'imperial', tracks: { barracks: 4, hangar: 4, bay: 4, bridge: 0 } }; assert.deepEqual(berths(s), { infantry: 20, fighter: 24, armor: 15, hero: 4 }); assert.equal(berths({ ...s, extra: 1 }).fighter, 25, 'Expanded bays still +1'); }

  // Fresh start: six Stormtroopers (one a Corporal), two TIEs, named; the rescue is one free recruit
  { const g = R.newGame(now, 'Fresh');
    assert.equal(g.v, E.SAVE_VERSION ?? g.v);
    const [sq, el] = g.units;
    assert.equal(sq.type, 'stormtrooper'); assert.equal(sq.members.length, 6); assert.deepEqual(sq.members.map(m => m.rank).sort(), [0, 0, 0, 0, 0, 1]);
    assert.equal(el.type, 'tie_ln'); assert.equal(el.members.length, 2); assert.ok(g.units.every(u => u.members.every(m => m.xp === 0 && m.woundedUntil === 0 && m.name === null)));
    assert.ok(/^TK-\d{4}$/.test(sq.members[0].id) && /^DS-\d{4}$/.test(el.members[0].id), 'designations');
    assert.equal(g.recruit, null); assert.deepEqual(g.taskForces, []);
    g.units = []; g.credits = 10; const notes = R.upkeep(g, now);
    assert.equal(g.units.length, 1); assert.equal(g.units[0].members.length, 1); assert.equal(g.units[0].type, 'stormtrooper'); assert.ok(notes.some(n => /replacement/.test(n)));
    const big = at('imperial'); big.units = []; big.credits = 10; R.upkeep(big, now);
    assert.equal(big.units[0].str, 1, 'at the whole level the rescue is a one-man unit'); assert.equal(big.units[0].roster.length, 1);
    // designations stay unique over thousands
    g.credits = 1e7; const ids = new Set(g.units[0].members.map(m => m.id));
    for (let n = 0; n < 3000; n++) { const r = R.openPack(g, 'recruit'); ids.add(r.pulled.member.id); R.dismissMember(g, r.pulled.unit.uid, r.pulled.member.id); }
    assert.equal(ids.size, 3001, 'no designation issued twice');
  }

  // migrate: anything older is replaced by a fresh save (the ship's name kept); a current save passes through
  { const old = { v: 5, credits: 99999, materiel: 5, ship: { hull: 'victory', name: 'Old Faithful', tracks: { barracks: 1 } }, units: [{ uid: 'u1', type: 'stormtrooper', name: 'A', xp: 900, str: 10, out: [], gear: {} }], heroes: [{ uid: 'h1', id: 'vader' }], gear: [{ uid: 'g1' }], schematics: 9, rooms: { bacta_ward: 3 } };
    const m = R.migrate(old, now);
    assert.equal(m.v, 8); assert.equal(m.ship.hull, 'raider'); assert.equal(m.ship.name, 'Old Faithful'); assert.equal(m.credits, START_CREDITS);
    assert.deepEqual([m.heroes.length, m.gear.length, m.schematics, Object.keys(m.rooms).length], [0, 0, 0, 0], 'nothing carried over');
    assert.ok(m.units.every(u => u.members), 'the fresh force');
    assert.equal(R.migrate({ v: 4, ship: { name: '' } }, now).ship.name, 'Raider', 'an unnamed old save still gets a ship');
    assert.equal(R.migrate(m), m, 'a current save is left alone');
    assert.deepEqual([m.ship.hullPct, m.ship.repair, m.ship.tracks.shields, m.ship.tracks.pd, m.ship.tracks.flight], [100, 0, 0, 0, 0], 'a fresh save has the 0.12.0 flagship fields');
  }
  // migrate 6 -> 7 (0.12.0): a version 6 save keeps everything; only the flagship's new fields are filled in (the run's ship too)
  { const g = at('victory', { barracks: 2, hangar: 1, turbo: 3, medbay: 1 }); g.v = 6; g.memorial.push({ kind: 'unit', name: 'Old Guard' }); g.schematics = 4; g.rooms = { bacta_ward: 2 };
    for (const k of ['shields', 'pd', 'flight']) delete g.ship.tracks[k];
    delete g.ship.hullPct; delete g.ship.repair;
    g.run = { step: 2, ship: { hull: 'raider', name: 'Old Faithful', tracks: { barracks: 0, hangar: 0, bay: 1, bridge: 1, turbo: 2, medbay: 0 }, at: 5, extra: 1 }, units: [], heroes: [] };
    const before = JSON.parse(JSON.stringify(g)), m = R.migrate(g, now);
    assert.equal(m.v, 8, 'on through 7 to 8');
    assert.deepEqual([m.ship.hullPct, m.ship.repair, m.ship.tracks.shields, m.ship.tracks.pd, m.ship.tracks.flight], [100, 0, 0, 0, 0]);
    assert.deepEqual([m.run.ship.hullPct, m.run.ship.repair, m.run.ship.tracks.flight, m.run.ship.extra], [100, 0, 0, 1]);
    const strip = (x) => { const c = JSON.parse(JSON.stringify(x)); c.v = 6; for (const sh of [c.ship, c.run && c.run.ship]) if (sh) { delete sh.hullPct; delete sh.repair; for (const k of ['shields', 'pd', 'flight']) delete sh.tracks[k]; } return c; };
    assert.deepEqual(strip(m), before, 'nothing else changed: units, heroes, gear, credits, board, memorial, run');
    assert.equal(R.migrate(m), m, 'the migrated save passes through');
    const notes = R.upkeep(m, now); assert.ok(Array.isArray(notes), 'a migrated save runs upkeep');
  }
  // migrate 7 -> 8 (0.13.0): an Occupier section seats two tanks, not three. Who stays: named, the highest-ranked (XP, then
  // roll order); whole, the fit first (the soonest back next), XP kept, the Captain's names kept on the roster.
  { const at7 = (hull) => { const x = at(hull); x.v = 7; x.units = []; return x; };
    const plain = (x) => JSON.parse(JSON.stringify(x));
    // Whole units (Imperial): full, with one or two recovering, already two, a lone survivor; other types untouched
    const g = at7('imperial'), gear = { weapon: { uid: 'tw', base: 'heavy_lasers', rarity: 'standard', affixes: [] } };
    const full = platoon(g, 'occupier', 3, { xp: 450, gear }); full.roster[2].name = 'Old Smoky';
    const hurt1 = platoon(g, 'occupier', 3, { xp: 120, out: [now + 9000] });
    const hurt2 = platoon(g, 'occupier', 3, { out: [now + 9000, now + 4000] });
    const allOut = platoon(g, 'occupier', 3, { out: [now + 3000, now + 1000, now + 2000] });
    const two = platoon(g, 'occupier', 2, { out: [now + 1000] }), one = platoon(g, 'occupier', 1);
    const walkers = platoon(g, 'at_st', 2, { out: [now + 1000] }), troops = platoon(g, 'stormtrooper', 10, { out: [now + 1, now + 2, now + 3] });
    g.heroes.push({ uid: 'hT', id: 'kallus', xp: 0, woundedUntil: 0, unit: full.uid, gear: {} });
    g.taskForces.push({ id: 'tf1', name: 'Armor', units: [full.uid, hurt1.uid, walkers.uid] });
    const keep = plain([two, one, walkers, troops]), tfs = plain(g.taskForces), roster0 = full.roster.map(r => r.id);
    const m = R.migrate(g, now);
    assert.equal(m, g); assert.equal(m.v, 8);
    assert.deepEqual([full.str, full.xp, full.out, full.gear.weapon.uid], [2, 450, [], 'tw'], 'a full section: two tanks, same XP, gear on');
    assert.deepEqual(full.roster.map(r => r.id), [roster0[0], roster0[2]], 'the named tank stays on the roster');
    assert.equal(m.heroes[0].unit, full.uid, 'its officer still leads it');
    assert.deepEqual([hurt1.str, hurt1.out, hurt1.xp, hurt1.roster.length], [2, [], 120, 2], 'one of three recovering: the two fit stay');
    assert.deepEqual([hurt2.str, hurt2.out], [2, [now + 4000]], 'two of three recovering: one fit and the soonest back stay');
    assert.deepEqual([allOut.str, allOut.out], [2, [now + 1000, now + 2000]], 'all three recovering: the two soonest back stay');
    assert.deepEqual(plain([two, one, walkers, troops]), keep, 'sections within their berth and other types are untouched');
    assert.deepEqual(plain(m.taskForces), tfs, 'task forces unchanged (no unit is removed)');
    for (const u of [full, hurt1, hurt2, allOut]) { assert.equal(R.strOf(u), R.sizeOf(m, u)); assert.ok(u.out.length <= u.str && R.active(u, now) >= 0); }
    assert.deepEqual([R.reinforceCost(m, full), R.reinforceCost(m, one), R.dismissRefund(full), R.recruitCost(m, 'occupier')], [0, 45, 75, 300], 'a section costs and refunds as three tanks did; a tank to replace is 45 (was 30 a tank, 90 a section either way)');
    // Named units (Victory): the best two by rank, then XP; wounds kept; the third discharged; the gear stays
    const v = at7('victory');
    const n3 = squad(v, 'occupier', 3, { ranks: [0, 2, 0], xps: [500, 0, 100], wounded: [0, now + 5000, 0], gear });
    const ids = n3.members.map(x => x.id);
    const tie = squad(v, 'occupier', 3, { xps: [10, 10, 10] }), tieIds = tie.members.map(x => x.id);
    const n2 = squad(v, 'occupier', 2, { ranks: [1, 0] }), n2Before = plain(n2);
    const att = squad(v, 'at_st', 2);
    R.migrate(v, now);
    assert.deepEqual(n3.members.map(x => x.id), [ids[0], ids[1]], 'the Lieutenant and the most experienced crewman stay, in roll order');
    assert.equal(n3.members[1].woundedUntil, now + 5000, 'a wounded member keeps the timer');
    assert.equal(n3.gear.weapon.uid, 'tw'); assert.equal(R.unitXp(n3, now), 500, 'XP: the average of the fit');
    assert.deepEqual(tie.members.map(x => x.id), tieIds.slice(0, 2), 'equal rank and XP: roll order decides');
    assert.deepEqual(plain(n2), n2Before, 'two tanks: untouched'); assert.equal(att.members.length, 2);
    assert.ok(R.seatsFor(v, 'occupier').length === 0 || R.seatsFor(v, 'occupier').every(x => x === 'new'), 'no section has an empty seat to fill');
    // A Raider: one tank a berth, nothing to do
    const r = at7('raider'); squad(r, 'occupier', 1, { ranks: [1] }); squad(r, 'stormtrooper', 6);
    const rb = plain(r), rm = R.migrate(r, now); rb.v = 8;
    assert.deepEqual(plain(rm), rb, 'a Raider save changes only its version');
    // No Occupiers at all
    const none = at7('executor'); platoon(none, 'at_at', 1); platoon(none, 'tie_ln', 12, { out: [now + 5] });
    const nb = plain(none); nb.v = 8;
    assert.deepEqual(plain(R.migrate(none, now)), nb, 'a save without tanks changes only its version');
    // A Deep Strike run in progress (its own hull and clock in steps), the main ship a Raider
    const runOn = (hull) => { const x = at7('raider'); squad(x, 'occupier', 1); x.run = { step: 3, phase: 'mission', ship: { hull, name: 'Sortie', tracks: { barracks: 1, hangar: 1, bay: 1, bridge: 1, turbo: 1, medbay: 0, shields: 0, pd: 0, flight: 0 }, at: 5, hullPct: 100, repair: 0 }, units: [], heroes: [], gear: [], nextId: 50, board: { until: 0, offers: [] } }; return x; };
    const d = runOn('imperial'), ru = platoon(d.run, 'occupier', 3, { xp: 300, out: [5] }), main0 = plain(d.units);
    R.migrate(d, now);
    assert.deepEqual([ru.str, ru.out, ru.xp], [2, [], 300], 'a run\'s whole section: two fit tanks');
    assert.deepEqual(plain(d.units), main0, 'the main ship\'s lone tank is untouched');
    const e = runOn('victory'), rn = squad(e.run, 'occupier', 3, { ranks: [0, 0, 1], wounded: [4, 0, 0] }), rnIds = rn.members.map(x => x.id);
    R.migrate(e, now);
    assert.deepEqual([rn.members.map(x => x.id), rn.members[0].woundedUntil], [[rnIds[0], rnIds[2]], 4], 'a run\'s named section keeps its Commander; the wound (in steps) stays');
    // Version 6 straight through to 8; and migrating twice changes nothing
    const old = at('imperial'); old.v = 6; old.units = []; delete old.ship.hullPct; platoon(old, 'occupier', 3);
    const o8 = R.migrate(old, now);
    assert.deepEqual([o8.v, o8.ship.hullPct, o8.units[0].str], [8, 100, 2], 'version 6 migrates through 7 to 8');
    const again = plain(o8); assert.equal(R.migrate(o8, now), o8); assert.deepEqual(plain(o8), again, 'migrate twice: nothing more changes');
    const notes = R.upkeep(m, now); assert.ok(Array.isArray(notes), 'a migrated save runs upkeep');
  }

  // Recruit Call-up: type, rank and XP rolls (no floor: replacements dilute), gear for the Armory, seating
  { const g = R.newGame(now, 'Packs'); g.credits = 1e7;
    const sq = g.units[0]; sq.members[0].rank = 2; sq.members[0].xp = 700;              // the worst (only) Sergeant is a Veteran+
    sq.members[1].rank = 1; sq.members[1].xp = 100;
    const ranks = [0, 0, 0], vets = [0, 0, 0, 0, 0]; let items = 0, n = 0;
    for (; n < 3000; n++) {
      const c = g.credits, armory = g.gear.length;
      const r = R.openPack(g, 'recruit'), m = r.pulled.member;
      assert.equal(c - g.credits, E.PACK_BY_ID.recruit.head, 'Recruit Call-up costs one head');
      assert.equal(r.pulled.type, 'stormtrooper', "the Raider's squad is always Stormtroopers");
      assert.ok(r.pulled.unit === sq && sq.members.includes(m), 'seated in the only squad with room');
      ranks[m.rank]++;
      assert.ok(VET_XP.includes(m.xp), 'XP is a rolled threshold'); vets[VET_XP.indexOf(m.xp)]++;
      if (r.pulled.item) { items++; assert.equal(g.gear.length, armory + 1); assert.equal(ITEM_BY_ID[r.pulled.item.base].arm, 'infantry', 'the item is for the recruit\'s arm'); }
      R.dismissMember(g, sq.uid, m.id);
    }
    assert.ok(vets[0] > n / 2 && vets[0] > vets[1] && vets[1] > vets[2] && vets[2] > vets[3] && vets[4] === 0, 'most recruits are Green, each level above rarer, whoever is in the squad: ' + vets);
    const pct = ranks.map(x => Math.round((x * 100) / n));
    assert.ok(Math.abs(pct[0] - RANK_WEIGHTS[0]) <= 4 && Math.abs(pct[1] - RANK_WEIGHTS[1]) <= 4 && Math.abs(pct[2] - RANK_WEIGHTS[2]) <= 3, 'rank weights 70/22/8: ' + pct);
    assert.ok(items > n * 0.2 && items < n * 0.3, 'about a quarter bring an item: ' + items);
    // seating limits: a full squad and no free berth refuses, and charges nothing
    while (sq.members.length < 10) { const r = R.openPack(g, 'recruit'); assert.ok(r.pulled.unit); }
    const c = g.credits; assert.throws(() => R.openPack(g, 'recruit'), /Nowhere to seat/); assert.equal(g.credits, c);
    assert.throws(() => R.openPack(g, 'pilot'), /Nowhere to seat/, 'the TIE element is full');
    assert.throws(() => R.openPack(g, 'vehicle'), /Nowhere to seat/, 'no ground berth before the Vehicle Bay');
    g.ship.tracks.bay = 1;
    const v = R.openPack(g, 'vehicle'); assert.equal(v.pulled.type, 'occupier', 'a Raider carries only tanks'); assert.equal(g.credits, c - 175); assert.equal(v.pulled.unit.members.length, 1);
    assert.throws(() => R.openPack(g, 'vehicle'), /Nowhere to seat/, 'a Raider tank berth holds one');
    assert.throws(() => R.reinforce(g, sq.uid, now), /requisition/, 'no Reinforce at the named level');
    // dismissing: one member, no refund; the last one out takes the unit and returns its kit
    const cr = g.credits, tank = v.pulled.unit; tank.gear = { weapon: { uid: 'kx', base: 'heavy_lasers', rarity: 'standard', affixes: [] } };
    R.dismissMember(g, sq.uid, sq.members[3].id); assert.equal(sq.members.length, 9); assert.equal(g.credits, cr, 'no refund');
    const stock = g.gear.length; R.dismissMember(g, tank.uid, tank.members[0].id);
    assert.ok(!R.unitById(g, tank.uid) && g.gear.length === stock + 1, 'the last member out takes the berth; the kit goes to the Armory');
    assert.throws(() => R.dismissMember(g, sq.uid, 'TK-nope'), /No such member/);
    R.renameMember(g, sq.uid, sq.members[0].id, 'Tup'); assert.equal(sq.members[0].name, 'Tup'); R.renameMember(g, sq.uid, sq.members[0].id, ''); assert.equal(sq.members[0].name, null);
    assert.throws(() => R.renameMember(g, sq.uid, sq.members[0].id, '<x>'), /Name/);
  }

  // Choosing a seat: with two places a rolled type could go, the recruit waits for the Captain
  { const g = at('arquitens', { barracks: 1 }); g.units[0].members.length = 3;
    let waited = 0, direct = 0;
    for (let n = 0; n < 200 && (waited < 3 || !direct); n++) {
      if (g.units.filter(u => UNIT_BY_ID[u.type].arm === 'infantry').length > 1) { const extra = g.units.find((u, i) => i > 0 && UNIT_BY_ID[u.type].arm === 'infantry'); R.dismiss(g, extra.uid); }
      const r = R.openPack(g, 'recruit');
      assert.ok(R.newBerthTypes(g, 'infantry').includes(r.pulled.type), 'only types that can be seated');
      if (!g.recruit) { direct++; R.dismissMember(g, r.pulled.unit.uid, r.pulled.member.id); if (!g.units.some(u => u.type === 'stormtrooper')) squad(g, 'stormtrooper', 3); continue; }
      waited++;
      assert.deepEqual(r.pulled.seats.sort(), [g.units[0].uid, 'new'].sort());
      assert.throws(() => R.openPack(g, 'recruit'), /waiting/); assert.throws(() => R.runMission(g, { mission: g.board.offers[0].id, units: [g.units[0].uid] }, now), /recruit/);
      assert.throws(() => R.seatRecruit(g, 'bogus'), /seat/);
      const before = g.units.length; R.seatRecruit(g, waited === 1 ? 'new' : g.units[0].uid);
      assert.equal(g.units.length, before + (waited === 1 ? 1 : 0)); assert.equal(g.recruit, null);
      R.dismissMember(g, g.units[0].uid, g.units[0].members[g.units[0].members.length - 1].id);
    }
    assert.ok(waited >= 3 && direct > 0, `recruits wait for a seat only when there is a choice (${waited} waited, ${direct} seated at once)`);
    // the seat given at opening is used when it fits
    const r = R.openPack(g, 'recruit', 'new'); assert.ok(!g.recruit && r.pulled.unit.members.length === 1 && r.pulled.unit !== g.units[0], 'seat chosen up front');
    R.seatRecruit !== undefined && assert.throws(() => R.seatRecruit(g, 'new'), /No recruit/);
  }

  // Packs by stage: whole-unit packs sized and priced for the hull
  { const g = at('victory', { barracks: 2 });
    assert.deepEqual(R.packsFor(g).map(p => p.id), ['pilot', 'vehicle', 'infantry', 'command', 'armory']);
    assert.throws(() => R.openPack(g, 'recruit'), /not issued/);
    const c = g.credits, r = R.openPack(g, 'infantry'), u = r.pulled.unit;
    assert.equal(c - g.credits, 250, 'priced per head: 25 x 10'); assert.ok(!u.members && u.str === R.sizeOf(g, u) && u.roster.length === u.str);
    const ex = at('executor'); assert.equal(R.packPrice(ex, E.PACK_BY_ID.fighter), 55 * 12); assert.equal(R.packPrice(ex, E.PACK_BY_ID.armor), 175 * 3);
    const f = R.openPack(ex, 'fighter').pulled.unit; assert.equal(f.str, berthSize('executor', f.type), 'a full wing (or flight)');
    assert.throws(() => R.recruit(g, 'tie_ln'), /one at a time/);
    const cr = g.credits; R.recruit(g, 'stormtrooper'); assert.equal(cr - g.credits, UNIT_BY_ID.stormtrooper.cost, 'direct recruiting at the whole level');
  }

  // Leader bonus: the highest-ranked fit member; the engine adds +4% / +8% and +2 armor
  { const pu = (lead) => playerUnit({ uid: 'a', type: 'stormtrooper', alive: 10, vet: 0, gear: [], lead }, 0);
    assert.deepEqual([0, 1, 2].map(l => [pu(l).atkPct, pu(l).armorAdd]), [[100, 0], [104, 0], [108, 2]]);
    assert.equal(playerUnit({ uid: 'a', type: 'tie_ln', alive: 2, size: 2, vet: 0, gear: [] }, 0).def.size, 2, 'the berth size reaches the engine');
    assert.equal(playerUnit({ uid: 'a', type: 'tie_ln', alive: 2, size: 2, vet: 0, gear: [] }, 0).def.slack, 0, 'and the slack scales with it');
    const g = R.newGame(now, 'Lead'), sq = g.units[0];
    sq.members.forEach((m, i) => { m.rank = [2, 1, 0, 0, 0, 0][i]; m.xp = [700, 300, 0, 0, 100, 100][i]; });
    assert.equal(R.unitLeader(sq, now), sq.members[0]); assert.equal(R.unitXp(sq, now), Math.floor(1200 / 6));
    sq.members[0].woundedUntil = now + 1000;
    assert.equal(R.unitLeader(sq, now), sq.members[1], 'the Sergeant wounded, the Corporal leads'); assert.equal(R.unitXp(sq, now), Math.floor(500 / 5), 'XP of the fit members');
    const offer = g.board.offers[0]; Object.assign(offer, { stages: [{ theater: 'objective', enemies: [{ type: 'pla_militia', vet: 0 }] }], gambit: undefined });
    const xp0 = { [sq.members[1].id]: 300, [sq.members[4].id]: 100 };
    const m = R.runMission(g, { mission: offer.id, units: [sq.uid] }, now), f = m.input.force[0];
    assert.equal(f.lead, 1); assert.equal(f.alive, 5); assert.equal(f.size, 10); assert.equal(f.members.length, 5); assert.ok(!f.members.includes(sq.members[0].id), 'the wounded stay aboard');
    assert.equal(sq.members[0].xp, 700, 'and learn nothing');
    for (const x of (R.unitById(g, sq.uid) || { members: [] }).members) if (x.id in xp0) assert.equal(x.xp, xp0[x.id] + m.report.xp, 'survivors who went gained XP');
  }

  // Per-member losses: seeded, deterministic, and the save follows the aftermath exactly
  { let promotions = 0, leaderDeaths = 0, checked = 0;
    for (let n = 0; n < 300 && (promotions < 3 || checked < 40); n++) {
      const g = R.newGame(now, 'Losses'), sq = g.units[0];
      sq.members.forEach((m, i) => { m.rank = [2, 1, 1, 0, 0, 0][i]; m.xp = [900, 300, 100, 0, 0, 0][i]; });
      const offer = g.board.offers[0]; Object.assign(offer, { stages: [{ theater: 'objective', enemies: [{ type: 'reb_commandos', vet: 2 }, { type: 'reb_troopers', vet: 1 }] }], gambit: undefined });
      const before = sq.members.map(m => ({ ...m }));
      const m = R.runMission(g, { mission: offer.id, units: [sq.uid] }, now), a = m.after.units[0];
      assert.deepEqual(aftermath(m.input, simulate(m.input)), m.after, 'the client recomputes the same aftermath');
      assert.equal(a.dead + a.out, a.hit.length); assert.equal(new Set(a.hit.map(h => h.id)).size, a.hit.length, 'nobody hit twice');
      assert.ok(a.hit.every(h => m.input.force[0].members.includes(h.id)), 'only those who went are hit');
      checked++;
      const left = R.unitById(g, sq.uid);
      for (const b of before) {
        const h = a.hit.find(x => x.id === b.id), now2 = left && left.members.find(x => x.id === b.id);
        if (h && h.dead) assert.ok(!now2 && g.memorial.some(e => e.kind === 'member' && e.id === b.id), 'the dead are gone and remembered');
        else if (h) assert.equal(now2.woundedUntil, now + Math.floor((E.RECOVER_MS.infantry * 100) / 100), 'the wounded go to the medbay');
        else assert.equal(now2.woundedUntil, 0);
        if (now2) assert.equal(now2.xp, b.xp + m.report.xp, 'every survivor who went gains the mission XP');
      }
      // Field promotion: the Sergeant killed, the highest-ranked survivor (XP breaks ties) steps up, never above Sergeant.
      const ldDead = a.hit.some(h => h.dead && h.id === before[0].id);
      if (ldDead && left) {
        leaderDeaths++;
        const best = before.filter(b => left.members.some(x => x.id === b.id)).sort((x, y) => y.rank - x.rank || y.xp - x.xp)[0];
        const got = left.members.find(x => x.id === best.id);
        assert.equal(got.rank, Math.min(best.rank + 1, 2), 'field promotion');
        assert.ok(left.members.every(x => x.id === best.id || x.rank === before.find(b => b.id === x.id).rank), 'one promotion only');
        const loss = m.report.losses.find(l => l.uid === sq.uid); assert.equal(loss.promoted.id, best.id);
        promotions++;
      } else if (left) assert.ok(!m.report.losses.some(l => l.promoted), 'no promotion while the leader lives');
    }
    assert.ok(promotions >= 3 && leaderDeaths === promotions, `field promotions seen (${promotions})`);
    // a rank-and-file leader dying promotes nobody
    for (let n = 0; n < 200; n++) {
      const g = R.newGame(now, 'Ranks'), sq = g.units[0]; sq.members.forEach(m => { m.rank = 0; });
      const offer = g.board.offers[0]; Object.assign(offer, { stages: [{ theater: 'objective', enemies: [{ type: 'reb_commandos', vet: 3 }, { type: 'reb_commandos', vet: 3 }] }], gambit: undefined });
      R.runMission(g, { mission: offer.id, units: [sq.uid] }, now);
      const left = R.unitById(g, sq.uid); if (left) assert.ok(left.members.every(x => x.rank === 0), 'no rank above the dead leader');
    }
    // a whole unit's dead strike names from its roster; reinforcements add new ones
    const g = at('imperial'), pl = platoon(g, 'stormtrooper', 10); g.units = [pl];
    const offer = g.board.offers[0]; Object.assign(offer, { stages: [{ theater: 'objective', enemies: [{ type: 'reb_commandos', vet: 3 }, { type: 'reb_troopers', vet: 1 }] }], gambit: undefined });
    const ids = pl.roster.map(r => r.id), m = R.runMission(g, { mission: offer.id, units: [pl.uid] }, now);
    if (R.unitById(g, pl.uid)) { assert.equal(pl.roster.length, pl.str); assert.equal(ids.length - pl.roster.length, m.after.units[0].dead); assert.ok(!m.after.units[0].hit && !m.input.force[0].members, 'no named members at the whole level'); }
  }

  // Promotion merges (section 6)
  { // still named, bigger berth: TIEs Arquitens (3) to Victory (6); gear of the higher-XP unit stays on
    const g = R.newGame(now, 'Merge'); g.units = []; g.ship.hull = 'victory';
    const a = squad(g, 'tie_ln', 3, { xp: 100, gear: { weapon: { uid: 'ga', base: 'linked_cannons', rarity: 'standard', affixes: [] } } });
    const b = squad(g, 'tie_ln', 3, { xp: 300, ranks: [1, 0, 0], gear: { weapon: { uid: 'gb', base: 'linked_cannons', rarity: 'relic', affixes: [] } } });
    const c = squad(g, 'tie_ln', 2, { xp: 50 }), d = squad(g, 'tie_bomber', 2);
    const ids = [...a.members, ...b.members].map(m => m.id), bm = b.members.map(m => ({ ...m }));
    const lead = { uid: 'h1', id: 'fel', xp: 0, woundedUntil: 0, unit: b.uid, gear: {} }; g.heroes.push(lead);
    const out = R.mergeForHull(g, 'arquitens');
    assert.deepEqual(a.members.map(m => m.id), ids, 'members combine in order'); assert.ok(!R.unitById(g, b.uid));
    assert.deepEqual(a.members.slice(3).map(m => ({ ...m })), bm, 'designation, rank and XP kept');
    assert.equal(a.gear.weapon.uid, 'gb', 'the higher-XP unit\'s gear stays on'); assert.ok(g.gear.some(i => i.uid === 'ga'), 'the other goes to the Armory');
    assert.equal(lead.unit, a.uid, 'its officer moves with them');
    assert.equal(c.members.length, 2, 'leftover seats stay empty'); assert.ok(R.unitById(g, d.uid), 'other types untouched');
    assert.deepEqual(out.combined, [{ into: a.uid, from: [b.uid] }]);
  }
  { // AT-STs Arquitens (1) to Victory (2); a unit that is only partly emptied keeps its gear
    const g = R.newGame(now, 'Walkers'); g.units = []; g.ship.hull = 'victory';
    const a = squad(g, 'at_st', 1), b = squad(g, 'at_st', 1), c = squad(g, 'at_st', 1, { gear: { weapon: { uid: 'gc', base: 'heavy_lasers', rarity: 'standard', affixes: [] } } });
    R.mergeForHull(g, 'arquitens');
    assert.deepEqual([a.members.length, R.unitById(g, b.uid), c.members.length, c.gear.weapon.uid], [2, undefined, 1, 'gc']);
    const t = R.newGame(now, 'Tanks'); t.units = []; t.ship.hull = 'arquitens';
    const x = squad(t, 'occupier', 1), y = squad(t, 'occupier', 1); R.mergeForHull(t, 'raider');
    assert.equal(x.members.length, 2); assert.ok(!R.unitById(t, y.uid), 'tanks Raider (1) to Arquitens (2)');
  }
  { // named to whole: soldiers at the Victory; head count, average XP, wounded timers and the names carry over
    const g = R.newGame(now, 'Whole'); g.units = []; g.ship.hull = 'victory';
    const s = squad(g, 'stormtrooper', 7, { xps: [0, 100, 300, 0, 0, 0, 0], wounded: [0, now + 5000] }); s.members[2].name = 'Tup';
    const t = squad(g, 'tie_ln', 3), roster = s.members.map(m => ({ id: m.id, name: m.name }));
    const out = R.mergeForHull(g, 'arquitens');
    assert.deepEqual([s.str, s.xp, s.out, s.members], [7, Math.floor(400 / 7), [now + 5000], undefined]);
    assert.deepEqual(s.roster, roster, 'the names become the flavor roster');
    assert.ok(t.members, 'TIEs stay named at the Victory'); assert.deepEqual(out.converted, [s.uid]);
    g.ship.hull = 'imperial'; R.mergeForHull(g, 'victory');
    assert.ok(!t.members && t.str === 3 && t.roster.length === 3, 'TIEs and vehicles go whole at the Imperial');
  }
  { // whole to whole: squadrons of 6 into wings of 12 at the Executor, XP averaged by head count
    const g = R.newGame(now, 'Wings'); g.units = []; g.ship.hull = 'executor';
    const a = platoon(g, 'tie_ln', 6, { xp: 100 }), b = platoon(g, 'tie_ln', 4, { xp: 400, out: [now + 9], gear: { device: { uid: 'gd', base: 'targeting', rarity: 'standard', affixes: [] } } });
    const c = platoon(g, 'tie_ln', 6, { xp: 0 }), d = platoon(g, 'tie_bomber', 6), s1 = platoon(g, 'stormtrooper', 5), s2 = platoon(g, 'stormtrooper', 5);
    R.mergeForHull(g, 'imperial');
    assert.deepEqual([a.str, a.xp, a.out, a.roster.length, a.gear.device && a.gear.device.uid], [10, Math.floor((600 + 1600) / 10), [now + 9], 10, 'gd']);
    assert.ok(!R.unitById(g, b.uid) && R.unitById(g, c.uid) && c.str === 6, 'a pair merges; the third would overflow and stays');
    assert.ok(R.unitById(g, d.uid) && R.unitById(g, s1.uid) && R.unitById(g, s2.uid), 'other types, and arms whose berths did not grow, are untouched');
  }

  // Task forces: the cap, only the deployed fight, the Quartermaster's pick, saved task forces
  { const g = R.newGame(now, 'Task'); g.credits = 1e6;
    const extra = [squad(g, 'stormtrooper', 10), squad(g, 'stormtrooper', 10)];
    const offer = g.board.offers[0]; Object.assign(offer, { stages: [{ theater: 'space', enemies: [{ type: 'pir_uglies', vet: 0 }] }, { theater: 'objective', enemies: [{ type: 'pla_militia', vet: 0 }] }], gambit: undefined });
    const all = g.units.map(u => u.uid);
    assert.throws(() => R.runMission(g, { mission: offer.id, units: all }, now), /at most 3/);
    const pick = R.autoPick(g, offer, now);
    assert.equal(pick.length, 3); assert.ok(pick.includes(g.units[1].uid), 'a fighter for the Space Battle'); assert.ok(!pick.includes(g.units[0].uid), 'the half-empty squad sits it out');
    const aboard = JSON.stringify(g.units[0]);
    const m = R.runMission(g, { mission: offer.id, units: [extra[0].uid, g.units[1].uid] }, now);
    assert.equal(m.input.force.length, 2); assert.equal(JSON.stringify(R.unitById(g, g.units[0].uid)), aboard, 'units left aboard take no losses and learn nothing');
    const t = R.saveTaskForce(g, 'Strike', pick); assert.deepEqual(g.taskForces, [{ id: t.id, name: 'Strike', units: pick }]);
    R.saveTaskForce(g, 'strike', pick.slice(0, 1)); assert.equal(g.taskForces.length, 1, 'same name replaces'); assert.equal(g.taskForces[0].units.length, 1);
    assert.throws(() => R.saveTaskForce(g, 'Too big', all), /at most 3/); assert.throws(() => R.saveTaskForce(g, 'None', ['nope']), /at least one/);
    for (let n = 0; n < E.TASK_FORCE_MAX - 1; n++) R.saveTaskForce(g, 'TF ' + n, pick);
    assert.throws(() => R.saveTaskForce(g, 'One more', pick), /At most/);
    R.deleteTaskForce(g, t.id); assert.equal(g.taskForces.length, E.TASK_FORCE_MAX - 1); assert.throws(() => R.deleteTaskForce(g, t.id), /No such/);
    R.dismiss(g, pick[0]); R.upkeep(g, now); assert.ok(g.taskForces.every(x => !x.units.includes(pick[0])), 'the gone drop out of saved task forces');
    const big = at('imperial'); for (let n = 0; n < 30; n++) platoon(big, 'stormtrooper', 10);
    const o2 = big.board.offers[0]; Object.assign(o2, { stages: [{ theater: 'objective', enemies: [{ type: 'pla_militia', vet: 0 }] }], gambit: undefined });
    assert.equal(R.autoPick(big, o2, now).length, 24, 'the cap bites from the Imperial');
  }
}
console.log('scale ok');

// ---- 0.12.0: the flagship in space battles (map engine 9): hull damage, crippling, lost upgrades, repair; fleeing enemies cut the loot ----
{
  const { simulateMap } = await import('../js/engine/battle-map.js');
  const { stock } = await import('./fixtures.mjs');
  const { repairMissions, hullRepairPct, FLAG_LOSS } = await import('../js/data/hulls.js');
  const { lootPctFor } = await import('../js/data/mapstats.js');
  const full = (hull) => { const x = R.newGame(now, 'Flag'); x.ship.hull = hull; for (const t of TRACKS) x.ship.tracks[t.id] = trackMaxOf(hull, t.id); stock(x, { seed: 3 }); x.credits = 1e9; return x; };
  const spaceOffer = (x, seed, diff = 5) => { for (let k = 0; k < 400; k++) { const m = genMission(seed + k, { tier: R.tier(x), heroes: false, diff, scale: R.foeScale(x.ship) }); if (m.stages.every(st => st.theater === 'space')) { x.board.offers.push({ id: 'f' + seed + k, ...m }); return 'f' + seed + k; } } return null; };
  let when = now;
  const refill = (x) => { when += 40 * 86400000; if (!x.units.some(u => UNIT_BY_ID[u.type].arm === 'fighter' && R.active(u, when) > 0)) stock(x, { seed: 5 }); };
  const fly = (x, id, o = {}) => { refill(x); return R.runMission(x, { mission: id, units: R.autoPick(x, x.board.offers.find(q => q.id === id), when), solo: [], retreat: 'never', ...o }, when, { map: true }); };
  // the input carries the flagship; the client replays it
  { const x = full('victory'); x.ship.hullPct = 80; const id = spaceOffer(x, 11, 2), want = x.board.offers.find(q => q.id === id), units = R.autoPick(x, want, when + 40 * 86400000);
    const m = fly(x, id, { stance: { flagship: 'advance' }, place: { 0: { flagship: [3, 4] } }, launch: { 0: units.slice().reverse().concat(['nobody']) } });
    const sh = m.report.input.ship;
    assert.deepEqual([sh.hull, sh.hullPct, sh.repair, sh.stance, sh.tracks.shields, sh.tracks.pd, sh.tracks.flight, sh.tracks.turbo], ['victory', 80, 0, 'advance', 3, 3, 3, 3]);
    assert.deepEqual(m.report.input.place[0].flagship, [3, 4]); assert.deepEqual(m.report.input.launch[0], units.slice().reverse(), 'launch order: the force\'s uids only');
    assert.equal(simulateMap(m.report.input).hash, m.report.hash, 'the client replays a mission with the flagship');
    assert.ok(m.report.flagship.fought && m.report.flagship.max === m.battle.flagship.max);
    if (!m.report.flagship.crippled) assert.equal(x.ship.hullPct, Math.min(100, Math.max(1, Math.floor(((Math.floor(m.battle.flagship.max * 80 / 100) - (m.battle.flagship.start - m.battle.flagship.left)) * 100) / m.battle.flagship.max)) + hullRepairPct(x.ship)), 'hull damage carries over, then the repair patches some');
  }
  // crippled: the mission is lost, a long repair, FLAG_LOSS levels gone (berth-safe); while under repair it is never stripped again
  { let crip = null, x = null, tries = 0;
    for (let seed = 100; !crip && seed < 160; seed++) {
      x = full('imperial'); x.ship.hullPct = 2; const id = spaceOffer(x, seed * 7);
      const before = { ...x.ship.tracks }, m = fly(x, id, { stance: { flagship: 'advance' } }); tries++;   // held back, she is rarely within reach
      if (m.report.flagship.crippled) crip = { m, before };
    }
    assert.ok(crip, 'a flagship at 2% hull gets crippled in a hard space battle (' + tries + ' tries)');
    const { m, before } = crip, rep = m.report.flagship;
    assert.equal(m.report.result, 'loss', 'a crippled flagship loses the mission');
    assert.equal(x.ship.hullPct, 25); assert.equal(x.ship.repair, repairMissions(x.ship)); assert.ok(x.ship.repair >= 2 && x.ship.repair <= 4);
    assert.equal(rep.lost.length, FLAG_LOSS[3], 'two upgrade levels destroyed on an Imperial');
    for (const l of rep.lost) assert.ok(l.to === l.from - 1 && before[l.track] >= l.from, 'each loss is one level of a system that had it');
    const tot = (t) => Object.values(t).reduce((a, b) => a + b, 0);
    assert.equal(tot(x.ship.tracks), tot(before) - rep.lost.length);
    const c = berths(x.ship), n = R.berthsUsed(x);
    assert.ok(n.infantry <= c.infantry && n.fighter <= c.fighter && n.armor <= c.armor && n.hero <= c.hero, 'nobody is left without a berth');
    assert.equal(simulateMap(m.report.input).hash, m.report.hash, 'the client replays the crippling');
    // next mission: she limps in at a quarter hull and still fights; the repair ticks and patches the hull
    const id2 = spaceOffer(x, 9000, 1), r2 = fly(x, id2);
    assert.ok(r2.report.flagship.fought && r2.battle.flagship.start === Math.floor(r2.battle.flagship.max * 25 / 100), 'a crippled flagship fights the next space battle at a quarter hull');
    if (!r2.report.flagship.crippled) { assert.equal(x.ship.repair, repairMissions(x.ship) - 1); assert.ok(x.ship.hullPct > 0 && x.ship.hullPct <= Math.min(100, 25 + hullRepairPct(x.ship))); }
    // under repair it fights at half attack and half hull at most; crippled again, it loses nothing more and the repair restarts
    let again = null;
    for (let seed = 300; !again && seed < 400; seed++) {
      const y = JSON.parse(JSON.stringify(x)); y.ship.hullPct = 2; const id = spaceOffer(y, seed * 13), t0 = { ...y.ship.tracks }, m3 = fly(y, id, { stance: { flagship: 'advance' } });
      if (m3.battle.flagship) assert.ok(m3.battle.flagship.start <= m3.battle.flagship.max >> 1, 'under repair: half hull at most');
      if (m3.report.flagship.crippled) again = { y, t0, m3 };
    }
    assert.ok(again, 'crippled again while under repair');
    assert.deepEqual(again.y.ship.tracks, again.t0, 'no more upgrades destroyed'); assert.deepEqual(again.m3.report.flagship.lost, []);
    assert.equal(again.y.ship.repair, repairMissions(again.y.ship), 'the repair restarts');
    // a mission without a space battle still ticks the repair
    const z = JSON.parse(JSON.stringify(x)); z.ship.repair = 1; z.ship.hullPct = 10;
    let gid = null; for (let k = 0; k < 400 && !gid; k++) { const mm = genMission(7000 + k, { tier: 3, heroes: false, diff: 1, scale: R.foeScale(z.ship) }); if (mm.stages.every(st => st.theater !== 'space' && st.theater !== 'covert')) { z.board.offers.push({ id: 'g' + k, ...mm }); gid = 'g' + k; } }
    const r4 = fly(z, gid);
    assert.ok(!r4.report.flagship.fought); assert.equal(z.ship.repair, 0); assert.equal(z.ship.hullPct, 10 + hullRepairPct(z.ship));
  }
  // only systems whose loss leaves every unit a berth: a Raider with full berths and only Barracks/Hangar/Bridge... cannot lose those
  { const x = full('raider'); for (const t of TRACKS) x.ship.tracks[t.id] = 0; x.ship.tracks.bay = 1; x.ship.tracks.bridge = 1;
    const used = R.berthsUsed(x), b0 = berths({ ...x.ship, tracks: { ...x.ship.tracks, bay: 0 } }), b1 = berths({ ...x.ship, tracks: { ...x.ship.tracks, bridge: 0 } });
    let crip = null;
    for (let seed = 500; !crip && seed < 600; seed++) { const y = JSON.parse(JSON.stringify(x)); y.ship.hullPct = 1; const id = spaceOffer(y, seed * 3), m = fly(y, id); if (m.report.flagship.crippled) crip = m; }
    assert.ok(crip, 'a Raider gets crippled');
    for (const l of crip.report.flagship.lost) assert.ok(!(l.track === 'bay' && b0.armor < used.armor) && !(l.track === 'bridge' && b1.hero < used.hero), 'never a berth someone sits in');
    assert.ok(crip.report.flagship.lost.length <= FLAG_LOSS[0]);
  }
  // fleeing enemies: report.fled and the loot chance
  { let seen = 0;
    for (let seed = 1; seed < 60 && seen < 3; seed++) {
      const x = full('victory'), id = spaceOffer(x, seed * 31, 4), m = fly(x, id);
      if (!m.battle.fledPct) { assert.ok(!m.report.fled); continue; }
      seen++;
      assert.equal(m.report.fled.pct, m.battle.fledPct); assert.equal(m.report.fled.lootPct, lootPctFor(m.battle.fledPct));
      assert.ok(m.report.fled.units.length && m.report.fled.units.every(u => m.report.input.stages[u.stage].enemies.some(e => e.type === u.type)));
    }
    assert.ok(seen > 0, 'some enemies flee');
    assert.deepEqual([lootPctFor(0), lootPctFor(30), lootPctFor(90), lootPctFor(100)], [100, 70, 25, 25], 'loot chance: (100 - fled share), floored at 25%');
  }
  console.log('flagship ok');
}

// 0.12.0: a unit wiped out in the battle (nobody who went is standing at the end) loses far more of its fallen for good,
// and when nobody is left at all it is destroyed: off the roster, berth free, leader relieved, kit lost or salvaged.
{
  const { WIPED_DEATH_PCT, DEATH_PCT } = await import('../js/data/combat.js');
  const rate = (result, alive, o = {}) => {
    let dead = 0, fell = 0, wipedSeen = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const inp = { seed, force: [{ uid: 'a', type: o.type || 'stormtrooper', alive: 10, gear: o.gear || [] }], ship: o.ship || {} };
      const a = aftermath(inp, { result, units: [{ uid: 'a', start: 10 + alive, alive, lost: 10, hurt: 0 }] }).units[0];
      dead += a.dead; fell += a.dead + a.out; wipedSeen += a.wiped ? 1 : 0;
    }
    return { pct: (dead * 100) / fell, wiped: wipedSeen };
  };
  const near = (x, want, m) => ok(Math.abs(x - want) < 3, `${m}: ${x.toFixed(1)}% (want ${want}%)`);
  const w = rate('win', 0), l = rate('loss', 0), wd = rate('withdrawn', 0), sv = rate('win', 1), sl = rate('loss', 1);
  near(w.pct, WIPED_DEATH_PCT[0], 'wiped unit, mission won'); near(l.pct, WIPED_DEATH_PCT[1], 'wiped unit, mission lost'); near(wd.pct, WIPED_DEATH_PCT[1], 'wiped unit, withdrawn');
  near(sv.pct, DEATH_PCT.infantry[0], 'a unit with a survivor keeps the usual odds (won)'); near(sl.pct, DEATH_PCT.infantry[1], '(lost)');
  ok(w.wiped === 400 && sv.wiped === 0, 'aftermath flags wiped units, and only those');
  near(rate('win', 0, { type: 'tie_ln' }).pct, WIPED_DEATH_PCT[0], 'the same for every arm');
  near(rate('win', 0, { ship: { survival: 20 } }).pct, WIPED_DEATH_PCT[0] - 20, 'survival (Medevac) still takes points off');
  near(rate('loss', 0, { ship: { survival: -15 } }).pct, 95, 'never above 95%');

  // Through the rules: a lone squad thrown at a hopeless objective.
  let destroyed = 0, kept = 0, aboard = 0;
  for (let n = 0; n < 200 && (destroyed < 5 || kept < 3 || aboard < 3); n++) {
    const h = R.newGame(now, 'Wiped'), u = h.units[0];
    const extra = n % 3 === 0;                                // a wounded member stays aboard: the unit cannot be destroyed
    if (extra) u.members[0].woundedUntil = now + 1e9;
    const hero = h.heroes[0];
    h.board.offers = [{ id: 'ww', tpl: 'sweep', name: 'T', text: '', planet: 'Lothal', faction: 'rebels', diff: 5, credits: 10, xp: 10, threat: 100,
      stages: [{ theater: 'objective', enemies: [{ type: 'reb_commandos', vet: 4 }, { type: 'reb_commandos', vet: 4 }, { type: 'reb_commandos', vet: 4 }, { type: 'reb_troopers', vet: 4 }] }] }];
    const m = R.runMission(h, { mission: 'ww', units: [u.uid], retreat: 'never' }, now), a = m.after.units[0], loss = m.report.losses.find(x => x.uid === u.uid);
    if (m.battle.units[0].alive > 0) { ok(!a.wiped && !(loss && loss.wiped), 'survivors: not wiped'); continue; }
    ok(a.wiped && loss && loss.wiped, 'the report marks a wiped unit');
    const left = R.unitById(h, u.uid);
    if (extra) { aboard++; ok(left && left.members.length >= 1 && !loss.destroyed, 'a wiped unit with someone left aboard survives'); continue; }
    if (a.out === 0) {
      destroyed++;
      ok(!left && loss.destroyed, 'everyone who went died and nobody is aboard: destroyed for good');
      ok(h.memorial.some(e => e.kind === 'unit' && e.name === u.name) && h.stats.unitsLost === 1, 'it goes on the Memorial and the count');
      ok(R.freeBerth(h, 'infantry'), 'its berth is free');
      ok(!hero || !hero.unit || hero.unit !== u.uid, 'an officer who led it is relieved (or fell)');
    } else { kept++; ok(left && left.members.length === a.out && !loss.destroyed, 'the few pulled out alive keep the unit'); }
  }
  ok(destroyed >= 5 && kept + aboard >= 3, `wiped units are destroyed often (${destroyed}) and survive sometimes (${kept} + ${aboard})`);
  console.log('wiped units ok');
}
console.log(bad ? `rules: ${bad} failures` : 'rules ok'); process.exit(bad ? 1 : 0);
