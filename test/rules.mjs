// Exercises every save-changing rule, including a full climb from Raider to the next hull.
import * as R from '../js/game/rules.js';
import { simulate } from '../js/engine/battle.js';
import { UNIT_BY_ID } from '../js/data/units.js';
import { HULL_BY_ID, TRACKS, berths, allTracksMaxed, trackCost } from '../js/data/hulls.js';
import { PACKS, START_CREDITS, BOARD_MS } from '../js/data/economy.js';
import { THEATRES, ENV_PENALTY_PCT } from '../js/data/combat.js';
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
R.recruit(g, 'tie_ln'); ok(g.units.length === 4 && g.credits === START_CREDITS - 200, 'recruit');
throws(() => R.recruit(g, 'tie_ln'), 'hangar full');
throws(() => R.recruit(g, 'at_at'), 'AT-AT needs a bigger hull');
throws(() => R.recruit(g, 'death_trooper'), 'requisition-only unit');
throws(() => R.recruit(g, 'at_st'), 'no vehicle bay yet');

// rename / dismiss
const u0 = g.units[0];
R.rename(g, u0.uid, "Vader's Fist"); ok(u0.name === "Vader's Fist", 'rename');
throws(() => R.rename(g, u0.uid, '<b>'), 'bad name');

// mission validation
const sweep = () => g.board.offers.find(o => o.stages.every(s => THEATRES[s.theatre].arms.includes('infantry')));
throws(() => R.runMission(g, { mission: 'nope', units: [u0.uid] }, now), 'unknown mission');
throws(() => R.runMission(g, { mission: g.board.offers[0].id, units: [] }, now), 'empty force');

// Play a long campaign with free money: every rule must hold and the save must stay valid.
g.credits = 10_000_000;
let wins = 0, promos = 0, missions = 0;
const inf = () => g.units.filter(u => UNIT_BY_ID[u.type].arm === 'infantry');
for (let step = 0; step < 900 && promos < 2; step++) {
  now += 20 * 60000;
  R.upkeep(g, now);
  if (g.needShipName) { throws(() => R.nameShip(g, g.pastShips[0].name), 'reused ship name'); R.nameShip(g, 'Ship ' + (promos + 1)); promos++; continue; }
  for (const t of TRACKS) if (g.ship.tracks[t.id] < HULL_BY_ID[g.ship.hull].trackMax) R.upgrade(g, t.id);
  const cap = berths(g.ship), used = R.berthsUsed(g);
  for (const [arm, type] of [['infantry', 'stormtrooper'], ['fighter', 'tie_ln'], ['armour', 'at_st']]) for (let n = used[arm]; n < cap[arm]; n++) R.recruit(g, type);
  if (R.freeBerth(g, 'hero') && step % 5 === 0) { try { R.openPack(g, 'command'); } catch (e) { ok(e instanceof R.GameError, 'pack error type'); } }
  for (const u of g.units) if (u.str < UNIT_BY_ID[u.type].size) R.reinforce(g, u.uid, now);
  for (const h of g.heroes) if (!h.unit) { const host = inf().find(u => !R.leaderOf(g, u.uid)); try { if (host && step % 2) R.assignHero(g, h.uid, host.uid); } catch (e) { ok(e instanceof R.GameError, 'assign error type'); } }
  now += 60 * 60000; R.upkeep(g, now);
  const offer = g.cards.find(c => c.kind === 'proving') || g.cards[0] || g.board.offers[0];
  if (!offer) { R.newOrders(g, now); continue; }
  const arms = new Set(offer.stages.flatMap(s => THEATRES[s.theatre].arms));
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
  ok(n.infantry <= c.infantry && n.fighter <= c.fighter && n.armour <= c.armour && n.hero <= c.hero, 'within berths');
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
    const arm = ['infantry', 'fighter', 'armour', 'hero'][n % 4], it = R.rollItem(g, rng, { arm, floor: n % 3 ? 'standard' : 'prototype', boost: 150 });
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

  // Engine: gear changes the fight, the environment penalises infantry without the kit, and it all stays deterministic.
  const stage = { theatre: 'objective', enemies: [{ type: 'pla_militia', vet: 0 }] };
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
    const inp = { engineVersion: 2, seed, env: 'temperate', stages: [{ theatre: 'objective', enemies: [{ type: 'reb_commandos', vet: 2 }, { type: 'reb_commandos', vet: 2 }] }], force: [{ uid: 'a', type: 'stormtrooper', name: 'A', alive: 10, vet: 0, gear, hero: null }], ship: { turbo: 0 }, retreat: 'never' };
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
      stages: [{ theatre: 'objective', enemies: strong ? [{ type: 'reb_troopers', vet: 0 }] : [{ type: 'reb_commandos', vet: 4 }, { type: 'reb_commandos', vet: 4 }, { type: 'reb_commandos', vet: 4 }] }] }];
    const m = R.runMission(h, { mission: 'mm', units: strong ? [u.uid, h.units[1].uid] : [u.uid], retreat: 'never' }, now);
    if (R.unitById(h, u.uid)) continue;                      // the lone trooper survived this one
    const back = h.gear.filter(i => i.uid === 'x1' || i.uid === 'x2').length;
    ok(m.report.salvaged.length === back && m.report.gearLost.filter(l => l.from === u.name).length === 2 - back, 'report matches the Armoury');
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
// board refresh
const until = g.board.until; R.upkeep(g, until + 1); ok(g.board.until === until + 1 + BOARD_MS, 'board redealt on time');
console.log(bad ? `rules: ${bad} failures` : 'rules ok'); process.exit(bad ? 1 : 0);
