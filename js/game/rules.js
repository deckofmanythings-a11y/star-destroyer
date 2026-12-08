// Every rule that changes a save. The fleet-api Edge Function runs these (server-authoritative);
// the browser imports the same file only for its read-only helpers. Throw GameError for anything
// the player should be told.
//
// save = {
//   v, credits, materiel (spent only on flagship systems),
//   ship: { hull, name, tracks: { barracks, hangar, bay, bridge, turbo, medbay }, at }, pastShips: [{ hull, name, from, to }],
//   needShipName,                  true after a promotion until the new flagship is named
//   units:  [{ uid, type, name, xp, str, out: [ms...], gear }]   str = members on the roll; out = return times of those recovering / in transit
//   heroes: [{ uid, id, xp, woundedUntil, unit, gear }]          unit = uid of the unit they lead, or null
//   gear:   [item]                 the Armory: equipment not issued to anyone. item = { uid, base, rarity, affixes } (data/gear.js)
//                                  unit.gear / hero.gear = { weapon?, armor?, device? }, each an item. It is lost with them.
//   board: { until, offers: [mission] }, cards: [mission],   mission = genMission() + { id, kind?, arc?, step? }
//   arcs: { [arcId]: { step, done } }, log: [...], memorial: [...], stats: {...}, nextId,
//   Deep Strike (data/run.js):
//   run: null | { ...a small save of its own: ship, units, heroes, gear, board.offers (the missions to choose from), credits (won so far) ...,
//                 from (index into pastShips), step, length, wins, phase: 'mission' | 'spoils', spoils: [option] }
//   lastRun: the report of the last finished run; schematics; rooms: { [roomId]: level }; pastShips[i].sortieAt = when it last went out
// }
import { createRng, randomSeed } from '../engine/rng.js';
import { simulate } from '../engine/battle.js';
import { simulateMap, MAP_ENGINE_VERSION } from '../engine/battle-map.js';
import { stageMap } from '../data/maps.js';
import { STANCE_BY_ID, foePct, mapEnemies, MAP_RUN_PCT } from '../data/mapstats.js';
import { aftermath } from '../engine/aftermath.js';
import { judge, repair, gambitForMap } from './gambits.js';
import * as OR from '../data/orders.js';
import { genMission } from './missiongen.js';
import { ENGINE_VERSION, SAVE_VERSION } from '../data/version.js';
import { UNITS, UNIT_BY_ID, NAMES } from '../data/units.js';
import { HEROES, HERO_BY_ID, HERO_RARITY } from '../data/heroes.js';
import { HULLS, HULL_BY_ID, hullIndex, TRACKS, TRACK_BY_ID, trackCost, trackMaxOf, berths, boardSize, timerPct, allTracksMaxed } from '../data/hulls.js';
import { THEATERS, RETREAT, VET_XP, vetOf } from '../data/combat.js';
import { ARCS, ARC_BY_ID, envOf } from '../data/missions.js';
import { GEAR_SLOTS, RARITIES, RARITY_BY_ID, RARITY_ORDER, ITEMS, ITEM_BY_ID, AFFIXES, gearMods, itemName, itemScore } from '../data/gear.js';
import * as E from '../data/economy.js';
import * as RN from '../data/run.js';

export class GameError extends Error {}
const fail = (m) => { throw new GameError(m); };
const NAME_RE = /^[\p{L}\p{N} _.'-]+$/u;

// ---------- Read-only helpers (also used by the browser) ----------
export const unitById = (g, uid) => g.units.find(u => u.uid === uid);
export const heroByUid = (g, uid) => g.heroes.find(h => h.uid === uid);
export const active = (u, now) => Math.max(0, u.str - u.out.filter(t => t > now).length);
export const leaderOf = (g, uid) => g.heroes.find(h => h.unit === uid) || null;
export const tier = (g) => hullIndex(g.ship.hull);
export function berthsUsed(g) {
  const n = { infantry: 0, fighter: 0, armor: 0, hero: g.heroes.length };
  for (const u of g.units) n[UNIT_BY_ID[u.type].arm]++;
  return n;
}
export const freeBerth = (g, arm) => berthsUsed(g)[arm] < berths(g.ship)[arm];
export const reinforceCost = (u) => {
  const d = UNIT_BY_ID[u.type];
  return (d.size - u.str) * Math.ceil((d.cost * E.REINFORCE_COST_PCT) / 100 / d.size);
};
export const dismissRefund = (u) => {
  const d = UNIT_BY_ID[u.type];
  return Math.floor((d.cost * E.DISMISS_REFUND_PCT * u.str) / 100 / d.size);
};
export const canRecruit = (g, type) => { const d = UNIT_BY_ID[type]; return !!d && !!d.buy && d.tier <= tier(g); };
export const nextHull = (g) => HULLS[tier(g) + 1] || null;
// Gear. An owner is a unit or a hero; its arm decides what it can be issued.
export const kitOf = (owner) => GEAR_SLOTS.map(s => owner.gear && owner.gear[s]).filter(Boolean);
export const ownerByUid = (g, uid) => unitById(g, uid) || heroByUid(g, uid) || null;
export const ownerArm = (owner) => (owner.type ? UNIT_BY_ID[owner.type].arm : 'hero');
export const ownerName = (owner) => (owner.type ? owner.name : HERO_BY_ID[owner.id].name);
export function canEquip(item, owner) {
  const base = ITEM_BY_ID[item.base];
  if (!base || base.arm !== ownerArm(owner)) return false;
  if (base.force && !(owner.id && HERO_BY_ID[owner.id].force)) return false;
  return true;
}
// The arms this Captain can use gear for right now.
export function gearArms(g) {
  const cap = berths(g.ship), arms = ['infantry', 'fighter'];
  if (cap.armor > 0) arms.push('armor');
  if (g.heroes.length) arms.push('hero');
  return arms;
}

// ---------- Setup ----------
function cleanName(raw, what, max) {
  const name = String(raw || '').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > max || !NAME_RE.test(name)) fail(`${what}: 2–${max} letters, numbers, spaces or _ . ' -`);
  return name;
}
const newShip = (hull, name, now) => ({ hull, name, tracks: Object.fromEntries(TRACKS.map(t => [t.id, 0])), at: now });

function unitName(g, def) {
  const rng = createRng(randomSeed());
  const suffix = def.arm === 'infantry' ? (def.size < 10 ? 'Squad' : 'Platoon') : def.arm === 'fighter' ? (def.size < 6 ? 'Flight' : 'Squadron') : def.size === 1 ? 'One' : 'Group';
  const words = NAMES[def.arm];
  for (let n = 0; n < 40; n++) {
    const name = `${words[rng.int(words.length)]} ${suffix}`;
    if (!g.units.some(u => u.name === name)) return name;
  }
  return `${words[rng.int(words.length)]} ${suffix} ${g.nextId}`;
}
function addUnit(g, type, vet = 0) {
  const def = UNIT_BY_ID[type];
  const u = { uid: 'u' + g.nextId++, type, name: unitName(g, def), xp: VET_XP[vet] || 0, str: def.size, out: [], gear: {} };
  g.units.push(u);
  return u;
}
function addMission(g, list, m, extra = {}) {
  const o = { id: 'm' + g.nextId++, ...m, ...extra };
  list.push(o);
  return o;
}
function dealBoard(g, now) {
  g.board = { until: now + E.BOARD_MS, offers: [] };
  const n = boardSize(g.ship);
  for (let i = 0; i < n; i++) addMission(g, g.board.offers, genMission(randomSeed(), { tier: tier(g), heroes: g.heroes.length > 0, gambit: true }));
}

export function newGame(now, shipName) {
  const g = {
    v: SAVE_VERSION, credits: E.START_CREDITS, materiel: E.START_MATERIEL, ship: newShip('raider', cleanName(shipName, 'Ship name', 28), now), pastShips: [], needShipName: false,
    units: [], heroes: [], gear: [], run: null, lastRun: null, schematics: 0, rooms: {}, nextId: 1, board: { until: 0, offers: [] }, cards: [], arcs: {}, log: [], memorial: [],
    stats: { missions: 0, wins: 0, losses: 0, withdrawn: 0, membersLost: 0, unitsLost: 0, heroesLost: 0, earned: 0 },
  };
  for (const t of E.START_UNITS) addUnit(g, t);
  dealBoard(g, now);
  return g;
}

export function migrate(g) {
  if (!g.gear) g.gear = [];
  for (const o of [...g.units, ...g.heroes]) if (!o.gear) o.gear = {};
  if (g.run === undefined) g.run = null;
  if (g.lastRun === undefined) g.lastRun = null;
  if (!g.schematics) g.schematics = 0;
  if (!g.rooms) g.rooms = {};
  if (g.materiel === undefined) g.materiel = 0;
  // 0.7.0: hulls have fewer upgrade levels. Levels above the new limit are simply lost.
  for (const t of TRACKS) g.ship.tracks[t.id] = Math.min(g.ship.tracks[t.id] | 0, trackMaxOf(g.ship.hull, t.id));
  // Gambits dealt under older rules could ask for things the mission cannot give (0.6.3).
  for (const o of [...((g.board && g.board.offers) || []), ...(g.cards || [])]) if (o.gambit) { const gb = repair(o.gambit, o); if (gb) o.gambit = gb; else delete o.gambit; }
  g.v = SAVE_VERSION;
  return g;
}

// Runs on every load: timers, the board, the Proving mission, and a safety net.
export function upkeep(g, now) {
  const notes = [];
  for (const u of g.units) u.out = u.out.filter(t => t > now);
  if (now >= g.board.until) { dealBoard(g, now); }
  if (!g.needShipName && allTracksMaxed(g.ship) && nextHull(g) && !g.cards.some(c => c.kind === 'proving')) {
    const next = nextHull(g), t = tier(g);
    addMission(g, g.cards, genMission(randomSeed(), {
      tier: t, heroes: true, diff: E.PROVING_DIFF, tpl: t === 0 ? 'hideout' : t === 1 ? 'assault' : 'subjugate', rewardPct: 200,
      name: `Proving Action: ${next.short}`, text: `Sector Command is watching. Win this and the ${next.name} is yours.`,
    }), { kind: 'proving' });
    notes.push(`Every system aboard is at its limit. A Proving Action for a ${next.name} is in your orders.`);
  }
  if (!g.units.length && g.credits < E.RESCUE_BELOW && freeBerth(g, 'infantry')) {
    const u = addUnit(g, 'stormtrooper');
    notes.push(`Sector Command has sent replacements: ${u.name} reports aboard.`);
  }
  return notes;
}

// ---------- Forces ----------
function pay(g, cost) { if (g.credits < cost) fail(`Not enough credits (need ${cost}).`); g.credits -= cost; }

export function recruit(g, type) {
  const def = UNIT_BY_ID[type];
  if (!def || !def.buy) fail('That unit cannot be recruited directly.');
  if (def.tier > tier(g)) fail(`A ${def.name} needs a ${HULLS[def.tier].name} or larger.`);
  if (!freeBerth(g, def.arm)) fail('No free berth. Upgrade the flagship or dismiss a unit.');
  pay(g, def.cost);
  return { unit: addUnit(g, type) };
}

export function reinforce(g, uid, now) {
  const u = unitById(g, uid); if (!u) fail('No such unit.');
  const def = UNIT_BY_ID[u.type], missing = def.size - u.str;
  if (missing <= 0) fail('That unit is already at full strength.');
  pay(g, reinforceCost(u));
  u.xp = Math.floor((u.xp * u.str) / def.size);          // green replacements dilute the unit's experience
  u.str = def.size;                                      // replacements are new and fit for duty at once
  return {};
}

export function dismiss(g, uid) {
  const u = unitById(g, uid); if (!u) fail('No such unit.');
  g.credits += dismissRefund(u);
  g.gear.push(...kitOf(u));                                // a dismissed unit hands its kit back
  for (const h of g.heroes) if (h.unit === uid) h.unit = null;
  g.units = g.units.filter(x => x !== u);
  return {};
}

export function rename(g, uid, name) {
  const u = unitById(g, uid); if (!u) fail('No such unit.');
  u.name = cleanName(name, 'Unit name', 28);
  return {};
}

// Put a hero in command of a unit (unitUid = null: relieve them, they operate alone).
export function assignHero(g, heroUid, unitUid) {
  const h = heroByUid(g, heroUid); if (!h) fail('No such officer.');
  if (!unitUid) { h.unit = null; return {}; }
  const u = unitById(g, unitUid); if (!u) fail('No such unit.');
  const def = HERO_BY_ID[h.id];
  if (!def.leads.includes(UNIT_BY_ID[u.type].arm)) fail(`${def.name} does not lead that kind of unit.`);
  for (const o of g.heroes) if (o.unit === unitUid) o.unit = null;      // one leader per unit
  h.unit = unitUid;
  return {};
}

// ---------- Equipment ----------
// Roll one item. o = { arm, floor?: rarity id, boost?: % on the non-Standard weights }
export function rollItem(g, rng, o) {
  const floor = Math.max(0, RARITY_ORDER.indexOf(o.floor || 'standard'));
  const rows = RARITIES.filter((r, i) => i >= floor && !r.special).map(r => [r.id, r.id === 'standard' ? r.weight : Math.floor((r.weight * (o.boost || 100)) / 100)]);
  const rar = RARITY_BY_ID[o.rarity || weighted(rng, rows)];
  // Items with a fixed rarity only turn up at that rarity. An Artifact roll is usually one of the named pieces.
  let pool = ITEMS.filter(i => i.arm === o.arm && (!i.rarity || i.rarity === rar.id));
  const named = pool.filter(i => i.rarity === rar.id);
  if (rar.special && named.length && rng.roll(65)) pool = named;
  const base = pool[rng.int(pool.length)];
  const affixes = [];
  const can = AFFIXES.filter(a => a.slots.includes(base.slot) && (!a.arms || a.arms.includes(base.arm)));
  while (affixes.length < rar.affixes && can.length) affixes.push({ id: can.splice(rng.int(can.length), 1)[0].id, tier: rar.tier });
  return { uid: 'g' + g.nextId++, base: base.id, rarity: rar.id, affixes };
}

// Issue an item from the Armory to a unit or hero. Whatever was in that slot goes back to the Armory.
export function equip(g, itemUid, ownerUid) {
  const i = g.gear.findIndex(x => x.uid === itemUid); if (i < 0) fail('That item is not in the Armory.');
  const owner = ownerByUid(g, ownerUid); if (!owner) fail('No such unit or officer.');
  const item = g.gear[i], base = ITEM_BY_ID[item.base];
  if (!canEquip(item, owner)) fail(base.force && base.arm === ownerArm(owner) ? `Only a Force user can carry ${base.name}.` : `${ownerName(owner)} cannot use ${base.name}.`);
  g.gear.splice(i, 1);
  if (owner.gear[base.slot]) g.gear.push(owner.gear[base.slot]);
  owner.gear[base.slot] = item;
  return {};
}

export function unequip(g, ownerUid, slot) {
  const owner = ownerByUid(g, ownerUid); if (!owner) fail('No such unit or officer.');
  if (!GEAR_SLOTS.includes(slot) || !owner.gear[slot]) fail('Nothing is issued in that slot.');
  g.gear.push(owner.gear[slot]);
  delete owner.gear[slot];
  return {};
}

// Fill each slot with the best item in the Armory if it beats what is issued. Environment kits are left to you.
export function autoEquip(g, ownerUid) {
  const owner = ownerByUid(g, ownerUid); if (!owner) fail('No such unit or officer.');
  let changed = 0;
  for (const slot of GEAR_SLOTS) {
    const have = owner.gear[slot];
    if (have && ITEM_BY_ID[have.base].env) continue;
    let best = null;
    for (const it of g.gear) {
      const b = ITEM_BY_ID[it.base];
      if (b.slot !== slot || b.env || !canEquip(it, owner)) continue;
      if (!best || itemScore(it) > itemScore(best)) best = it;
    }
    if (best && (!have || itemScore(best) > itemScore(have))) { equip(g, best.uid, ownerUid); changed++; }
  }
  return { changed };
}

export function scrap(g, itemUids) {
  const ids = new Set(uniqIds(itemUids));
  let credits = 0, n = 0;
  g.gear = g.gear.filter(it => { if (!ids.has(it.uid)) return true; credits += RARITY_BY_ID[it.rarity].scrap; n++; return false; });
  if (!n) fail('Nothing to scrap.');
  g.credits += credits;
  return { scrapped: n, credits };
}

// ---------- Flagship ----------
export function upgrade(g, trackId) {
  if (g.needShipName) fail('Name your new flagship first.');
  const t = TRACK_BY_ID[trackId]; if (!t) fail('No such system.');
  const lvl = g.ship.tracks[t.id];
  const max = trackMaxOf(g.ship.hull, t.id);
  if (!max) fail(`A ${HULL_BY_ID[g.ship.hull].short} has no ${t.name}.`);
  if (lvl >= max) fail(`${t.name} is at this hull's limit.`);
  const cost = trackCost(g.ship.hull, lvl);
  if (g.materiel < cost) fail(`Not enough materiel (need ${cost}).`);
  g.materiel -= cost;
  g.ship.tracks[t.id] = lvl + 1;
  return {};
}

export function nameShip(g, name) {
  if (!g.needShipName) fail('Your flagship already has a name.');
  const n = cleanName(name, 'Ship name', 28);
  if (g.pastShips.some(s => s.name.toLowerCase() === n.toLowerCase())) fail('You have already commanded a ship of that name. Each one gets its own.');
  g.ship.name = n; g.needShipName = false;
  return {};
}

// ---------- Mission board ----------
export function newOrders(g, now) {
  pay(g, E.NEW_ORDERS_COST[tier(g)]);
  dealBoard(g, now);
  return {};
}

function specialCard(g) {
  const m = genMission(randomSeed(), { tier: tier(g), heroes: g.heroes.length > 0, rewardPct: E.CARD_REWARD_PCT, gambit: true });
  return addMission(g, g.cards, m, { kind: 'special' });
}
function arcCard(g, arcId, step) {
  const arc = ARC_BY_ID[arcId], c = arc.chapters[step];
  const m = genMission(randomSeed(), { tier: tier(g), heroes: true, tpl: c.tpl, faction: arc.faction, diff: c.diff, planet: c.planet, name: c.name, text: c.text, rewardPct: 150, gambit: g.heroes.length > 0 || c.tpl !== 'covert' });
  g.arcs[arcId] = { step, done: false };
  return addMission(g, g.cards, m, { kind: 'arc', arc: arcId, step });
}
function startArc(g, rng) {
  const open = ARCS.filter(a => !g.arcs[a.id]);
  return open.length ? arcCard(g, open[rng.int(open.length)].id, 0) : null;
}

// ---------- Requisition ----------
function weighted(rng, rows) {
  let total = 0; for (const r of rows) total += r[1];
  let n = rng.int(total);
  for (const r of rows) { n -= r[1]; if (n < 0) return r[0]; }
  return rows[rows.length - 1][0];
}

export function openPack(g, packId) {
  const p = E.PACK_BY_ID[packId]; if (!p) fail('No such requisition.');
  const rng = createRng(randomSeed());
  if (p.arm === 'gear') {
    if (g.gear.length + p.items > E.GEAR_MAX) fail('The Armory is full. Scrap or issue some equipment first.');
    pay(g, p.price);
    const arms = gearArms(g), items = [];
    for (let n = 0; n < p.items; n++) items.push(rollItem(g, rng, { arm: arms[rng.int(arms.length)], floor: n === 0 ? p.floor : 'standard', boost: p.boost }));
    g.gear.push(...items);
    const out = { pulled: { kind: 'gear', items } };
    if (rng.roll(E.PACK_CARD_PCT)) out.card = (rng.roll(35) && startArc(g, rng)) || specialCard(g);
    return out;
  }
  if (!freeBerth(g, p.arm)) fail(p.arm === 'hero' ? 'No free hero berth. Upgrade the Bridge.' : 'No free berth for that. Upgrade the flagship or dismiss a unit.');
  const out = {};
  if (p.arm === 'hero') {
    const have = new Set(g.heroes.map(h => h.id));
    const free = HEROES.filter(h => !have.has(h.id));
    if (!free.length) fail('Every officer in the sector already serves aboard.');
    pay(g, p.price);
    const rar = weighted(rng, Object.entries(HERO_RARITY).map(([id, r]) => [id, r.w]));
    const pool = free.filter(h => h.rar === rar);
    const def = (pool.length ? pool : free)[rng.int((pool.length ? pool : free).length)];
    const h = { uid: 'h' + g.nextId++, id: def.id, xp: 0, woundedUntil: 0, unit: null, gear: {} };
    g.heroes.push(h);
    out.pulled = { kind: 'hero', hero: h };
  } else {
    const table = p.table.filter(([id]) => UNIT_BY_ID[id].tier <= tier(g));
    pay(g, p.price);
    const u = addUnit(g, weighted(rng, table), weighted(rng, p.vet));
    out.pulled = { kind: 'unit', unit: u };
  }
  if (rng.roll(E.PACK_CARD_PCT)) out.card = (rng.roll(35) && startArc(g, rng)) || specialCard(g);
  return out;
}

// ---------- Missions ----------
const uniqIds = (a) => [...new Set((Array.isArray(a) ? a : []).slice(0, 80).map(String))];

// opts.run: the save is a Deep Strike run. The clock is the mission number, more of the fallen die, and
// the only reward is the mission's credits (kept on the run until it ends).
// For the simulators in test/ only: SIM.map = true makes every mission a map battle. Nothing in the game sets it.
export const SIM = { map: false };
export function runMission(g, plan, now, opts = {}) {
  const isRun = !!opts.run;
  if (g.needShipName) fail('Name your new flagship first.');
  const id = String(plan.mission || '');
  let offer = g.board.offers.find(o => o.id === id), fromCards = false;
  if (!offer) { offer = g.cards.find(o => o.id === id); fromCards = !!offer; }
  if (!offer) fail('That mission is no longer available.');
  const retreat = RETREAT[plan.retreat] ? plan.retreat : 'never';
  const uids = uniqIds(plan.units), solo = uniqIds(plan.solo);
  const arms = new Set(offer.stages.flatMap(s => THEATERS[s.theater].arms));

  // Battle orders, and units held back for a later stage (plan.from = { uid: stage index }).
  const orders = OR.cleanOrders(plan.orders);
  const useMap = !!opts.map || SIM.map;                    // map combat (docs/MAP-COMBAT.md): the dev server only, for now
  if (useMap && plan.orders && plan.orders.orbital === 'barrage') orders.orbital = 'barrage';
  if (orders.support === 'ordnance' && !offer.stages.some(s => s.theater === 'ground')) orders.support = 'none';
  const sup = OR.SUPPORT_BY_ID[orders.support];
  const supCost = orders.support === 'none' ? 0 : OR.supportCost(offer.credits);
  if (g.credits < supCost) fail(`Not enough credits for ${sup.name} (need ${supCost}).`);
  const fromOf = (uid, arm) => {
    const want = Math.max(0, (plan.from && plan.from[uid]) | 0); if (!want) return 0;
    // Held back only as far as the last stage that arm fights in.
    let lastFit = 0; offer.stages.forEach((s, i) => { if (THEATERS[s.theater].arms.includes(arm)) lastFit = i; });
    return Math.min(want, lastFit);
  };
  const force = [];
  for (const uid of uids) {
    const u = unitById(g, uid); if (!u) fail('One of those units no longer exists.');
    const def = UNIT_BY_ID[u.type];
    if (!arms.has(def.arm)) fail(`${u.name} has no theater to fight in on this mission.`);
    const alive = active(u, now);
    if (alive < 1) fail(`${u.name} has nobody fit for duty.`);
    const h = leaderOf(g, uid);
    force.push({ uid, type: u.type, name: u.name, alive, vet: vetOf(u.xp), gear: kitOf(u), from: fromOf(uid, def.arm), hero: h && h.woundedUntil <= now ? { id: h.id, lvl: vetOf(h.xp), gear: kitOf(h) } : null });
  }
  for (const huid of solo) {
    const h = heroByUid(g, huid); if (!h) fail('One of those officers is no longer aboard.');
    const def = HERO_BY_ID[h.id];
    if (!arms.has('hero')) fail(`${def.name} has no theater to fight in on this mission.`);
    if (h.woundedUntil > now) fail(`${def.name} is still in the medbay.`);
    if (h.unit && uids.includes(h.unit)) fail(`${def.name} is leading a unit on this mission. Relieve them to send them alone.`);
    force.push({ uid: h.uid, solo: h.id, name: def.name, alive: 1, vet: vetOf(h.xp), gear: kitOf(h), from: fromOf(h.uid, 'hero') });
  }
  if (!force.length) fail('Commit at least one unit.');
  const sent = new Set(force.map(f => (f.solo ? 'hero' : UNIT_BY_ID[f.type].arm)));
  offer.stages.forEach((s, i) => {
    const th = THEATERS[s.theater];
    if (th.arms.some(a => sent.has(a)) && !force.some(f => th.arms.includes(f.solo ? 'hero' : UNIT_BY_ID[f.type].arm) && f.from <= i)) fail(`Everyone who could fight the ${th.name} (stage ${i + 1}) is being held back for later.`);
    if (th.arms.some(a => sent.has(a))) return;
    if (s.theater === 'space' && i < offer.stages.length - 1) return;      // you may concede the sky and land under fire
    fail(`You need ${th.arms.map(a => ({ infantry: 'infantry', fighter: 'starfighters', armor: 'armor', hero: 'a hero going alone' }[a])).join(' or ')} for the ${th.name}.`);
  });

  let mapPlan = {};
  if (useMap) {
    for (const f of force) {
      const s = plan.stance && plan.stance[f.uid]; if (STANCE_BY_ID[s]) f.stance = s;
      const e = plan.escort && plan.escort[f.uid]; if (typeof e === 'string' && force.some(x => x.uid === e && x !== f)) f.escort = e;
    }
    mapPlan = {
      place: offer.stages.map((_, i) => { const src = plan.place && plan.place[i], o = {}; if (src && typeof src === 'object') for (const f of force) { const w = src[f.uid]; if (Array.isArray(w)) o[f.uid] = [w[0] | 0, w[1] | 0]; } return o; }),
      foePct: offer.stages.map(s => Math.floor((foePct(tier(g), s.theater, offer.diff) * (isRun ? MAP_RUN_PCT[tier(g)] || 100 : 100)) / 100)),
      airRow: offer.stages.map((_, i) => { const r = plan.airRow && plan.airRow[i]; return Number.isInteger(r) ? r : -1; }),
    };
  }
  const input = {
    ...mapPlan,
    engineVersion: useMap ? MAP_ENGINE_VERSION : ENGINE_VERSION, seed: randomSeed(), env: envOf(offer.planet), stages: useMap ? offer.stages.map((s, i) => ({ ...s, enemies: mapEnemies(s.enemies, tier(g), s.theater), map: stageMap(offer.id, i, s.theater) })) : offer.stages, force, ship: { turbo: g.ship.tracks.turbo + RN.roomBonus(g, 'ion_battery') + (sup.turbo || 0), survival: (isRun ? -RN.RUN_DEATH_ADD : RN.roomBonus(g, 'bacta_ward')) + (sup.survival || 0) }, retreat, orders,
    mission: { id: offer.id, name: offer.name, planet: offer.planet, faction: offer.faction, diff: offer.diff, tpl: offer.tpl, kind: offer.kind || null },
  };
  g.credits -= supCost;                                    // support is paid for at launch, win or lose
  const battle = useMap ? simulateMap(input) : simulate(input);
  const after = aftermath(input, battle);
  const won = battle.result === 'win';
  const pct = timerPct(g.ship);
  const xp = Math.floor(((won ? offer.xp : Math.floor(offer.xp / 3)) * (100 + RN.roomBonus(g, 'sim_deck'))) / 100);
  const backAt = (arm) => (isRun ? now + RN.RUN_RECOVER_STEPS[tier(g)] : now + Math.floor((E.RECOVER_MS[arm] * pct) / 100));
  const report = { input, hash: battle.hash, result: battle.result, credits: 0, materiel: 0, supportCost: supCost, xp, losses: [], heroes: [], drops: [], promoted: null, gear: [], gearLost: [], salvaged: [] };
  if (offer.gambit && !isRun) {
    const taken = !!plan.gambit, v = judge(useMap ? gambitForMap(offer.gambit, offer, tier(g)) : offer.gambit, force, battle, after);
    report.gambit = { name: offer.gambit.name, taken, checks: v.checks, ok: taken && v.ok };
  }
  const lootRng = createRng(randomSeed());
  const withXp = (owner) => Math.floor((xp * (100 + gearMods(kitOf(owner)).xpPct)) / 100);
  // Gear goes down with whoever carried it. On a won mission some of it is recovered from the field.
  const loseKit = (owner) => {
    for (const it of kitOf(owner)) {
      if (won && lootRng.roll(E.SALVAGE_PCT + RN.roomBonus(g, 'salvage_bay'))) { g.gear.push(it); report.salvaged.push({ item: it, from: ownerName(owner) }); }
      else report.gearLost.push({ item: it, from: ownerName(owner) });
    }
    owner.gear = {};
  };
  const mem = (e) => { g.memorial.unshift({ at: now, mission: offer.name, planet: offer.planet, ...e }); if (g.memorial.length > E.MEMORIAL_MAX) g.memorial.length = E.MEMORIAL_MAX; };

  let dead = 0;
  after.units.forEach((a, i) => {
    const f = force[i]; if (f.solo) return;
    const u = unitById(g, f.uid), def = UNIT_BY_ID[u.type];
    u.str -= a.dead; dead += a.dead;
    const back = backAt(def.arm);
    for (let n = 0; n < a.out; n++) u.out.push(back);
    const destroyed = u.str <= 0;
    if (destroyed) {
      g.units = g.units.filter(x => x !== u);
      for (const h of g.heroes) if (h.unit === u.uid) h.unit = null;
      g.stats.unitsLost++;
      mem({ kind: 'unit', name: u.name, type: u.type, vet: vetOf(u.xp) });
      loseKit(u);
    } else u.xp += withXp(u);
    if (a.dead || a.out) report.losses.push({ uid: u.uid, name: u.name, type: u.type, dead: a.dead, out: a.out, destroyed });
  });
  for (const hf of after.heroes) {
    const h = g.heroes.find(x => x.id === hf.id); if (!h) continue;
    if (hf.fate === 'kia') {
      g.heroes = g.heroes.filter(x => x !== h);
      g.stats.heroesLost++;
      mem({ kind: 'hero', name: HERO_BY_ID[h.id].name, hero: h.id, vet: vetOf(h.xp) });
      loseKit(h);
    } else {
      h.xp += withXp(h);
      if (hf.fate === 'wounded') h.woundedUntil = backAt('hero');
    }
    report.heroes.push({ id: hf.id, fate: hf.fate });
  }
  g.stats.membersLost += dead;
  g.stats.missions++;
  g.stats[won ? 'wins' : battle.result === 'withdrawn' ? 'withdrawn' : 'losses']++;

  if (!fromCards) g.board.offers = g.board.offers.filter(o => o !== offer);      // a board mission is gone once attempted
  if (won) {
    // A Gambit taken and made pays a bonus; taken and missed, the mission pays nothing.
    const gb = report.gambit, n = gb ? gb.checks.length : 0;
    const paid = !gb || !gb.taken ? offer.credits : gb.ok ? Math.floor((offer.credits * (100 + E.GAMBIT_BONUS_PCT[n])) / 100) : 0;
    g.credits += paid; g.stats.earned += paid; report.credits = paid;
    if (!isRun) { report.materiel = E.materielFor(paid); g.materiel += report.materiel; }   // a run pays materiel when it ends
    if (gb && gb.taken && gb.ok) {
      const ga = gearArms(g), it = rollItem(g, lootRng, { arm: ga[lootRng.int(ga.length)], floor: E.GAMBIT_ITEM_FLOOR[n], boost: 200 });
      g.gear.push(it); report.gear.push(it); gb.item = it;
      g.stats.gambits = (g.stats.gambits || 0) + 1;
    }
    if (fromCards) g.cards = g.cards.filter(o => o !== offer);                   // a card stays in hand until it is won
    const rng = createRng(randomSeed());
    if (isRun) { /* spoils are dealt by runDeploy */ } else {
    // Equipment: a chance on any win, guaranteed (and better) from story chapters and Proving Actions.
    const arms = [...new Set(force.map(f => (f.solo ? 'hero' : UNIT_BY_ID[f.type].arm)))];
    const last = offer.kind === 'arc' && offer.step + 1 >= ARC_BY_ID[offer.arc].chapters.length;
    const floor = last ? 'relic' : offer.kind === 'arc' || offer.kind === 'proving' ? 'prototype' : offer.kind === 'special' ? 'milspec' : null;
    if (floor || rng.roll(E.GEAR_DROP_PCT[offer.diff])) {
      const it = rollItem(g, rng, { arm: arms[rng.int(arms.length)], floor: floor || 'standard', boost: E.GEAR_BOOST_PCT[offer.diff] });
      g.gear.push(it); report.gear.push(it);
    }
    if (last && rng.roll(RN.ARTIFACT_ARC_PCT)) { const it = rollItem(g, rng, { arm: arms[rng.int(arms.length)], rarity: 'artifact' }); g.gear.push(it); report.gear.push(it); }
    if (offer.kind === 'arc') {
      const arc = ARC_BY_ID[offer.arc];
      if (offer.step + 1 < arc.chapters.length) { const c = arcCard(g, arc.id, offer.step + 1); report.drops.push({ kind: 'arc', id: c.id, name: c.name, arc: arc.name }); }
      else { g.arcs[arc.id] = { step: offer.step, done: true }; report.drops.push({ kind: 'arcDone', arc: arc.name }); }
    } else if (offer.kind === 'proving') {
      const next = nextHull(g);
      g.pastShips.push({ hull: g.ship.hull, name: g.ship.name, from: g.ship.at, to: now });
      g.ship = newShip(next.id, '', now); g.needShipName = true;
      report.promoted = next.id;
    } else {
      if (rng.roll(E.CARD_DROP_PCT[offer.diff] + RN.roomBonus(g, 'isb_office'))) { const c = specialCard(g); report.drops.push({ kind: 'special', id: c.id, name: c.name }); }
      if (rng.roll(E.ARC_DROP_PCT)) { const c = startArc(g, rng); if (c) report.drops.push({ kind: 'arc', id: c.id, name: c.name, arc: ARC_BY_ID[c.arc].name }); }
    }
    }
  }
  g.log.unshift({ at: now, name: offer.name, planet: offer.planet, faction: offer.faction, diff: offer.diff, result: battle.result, credits: report.credits, dead, kind: offer.kind || null });
  if (g.log.length > E.LOG_MAX) g.log.length = E.LOG_MAX;
  return { input, battle, after, report };
}

// ---------- Deep Strike (roguelite) ----------
const runTier = (r) => hullIndex(r.ship.hull);
function runOffers(r) {
  const t = runTier(r), step = r.step, final = step === r.length - 1;
  const base = { tier: t, heroes: r.heroes.length > 0, diff: RN.RUN_DIFF[step], budgetPct: RN.RUN_BUDGET_PCT[Math.min(t, RN.RUN_BUDGET_PCT.length - 1)][step] };
  r.board = { until: Number.MAX_SAFE_INTEGER, offers: [] };
  if (final) {
    addMission(r, r.board.offers, genMission(randomSeed(), { ...base, tpl: RN.RUN_FINAL_TPL[t], name: 'Final Objective', text: 'Everything the run was for. There is no falling back from here.' }), { kind: 'final' });
    return;
  }
  // Different kinds of mission to choose from, never one that needs heroes alone.
  const seen = new Set();
  for (let tries = 0; tries < 60 && r.board.offers.length < RN.RUN_OFFERS; tries++) {
    const m = genMission(randomSeed(), { ...base, heroes: false });
    if (seen.has(m.tpl)) continue;
    seen.add(m.tpl); addMission(r, r.board.offers, m);
  }
}
const runFree = (r, arm) => berthsUsed(r)[arm] < berths(r.ship)[arm];

function rollSpoils(r, rng) {
  const t = runTier(r), out = [], kinds = new Set();
  const hurt = r.units.some(u => u.str < UNIT_BY_ID[u.type].size || u.out.length) || r.heroes.some(h => h.woundedUntil > r.step);
  for (let tries = 0; tries < 80 && out.length < RN.RUN_SPOILS; tries++) {
    const kind = weighted(rng, RN.SPOILS.map(s => [s.id, s.w]));
    if (kinds.has(kind)) continue;
    let o = null;
    if (kind === 'unit') {
      const arms = ['infantry', 'fighter', 'armor'].filter(a => runFree(r, a)); if (!arms.length) continue;
      const pool = UNITS.filter(u => arms.includes(u.arm) && u.tier <= Math.max(t, 1));
      const d = pool[rng.int(pool.length)];
      o = { kind, type: d.id, vet: weighted(rng, [[0, 40], [1, 35], [2, 20], [3, 5]]) };
    } else if (kind === 'gear') {
      const arms = [...new Set([...r.units.map(u => UNIT_BY_ID[u.type].arm), ...(r.heroes.length ? ['hero'] : [])])]; if (!arms.length) continue;
      o = { kind, items: Array.from({ length: RN.RUN_GEAR_ITEMS }, () => rollItem(r, rng, { arm: arms[rng.int(arms.length)], floor: RN.RUN_GEAR_FLOOR, boost: 220 })) };
    } else if (kind === 'refit') { if (!hurt) continue; o = { kind };
    } else if (kind === 'hero') {
      if (!runFree(r, 'hero')) continue;
      const have = new Set(r.heroes.map(h => h.id)), free = HEROES.filter(h => !have.has(h.id));
      o = { kind, hero: free[rng.int(free.length)].id };
    } else if (kind === 'drill') { if (!r.units.length) continue; o = { kind };
    } else if (kind === 'berth') o = { kind };
    if (o) { kinds.add(kind); out.push(o); }
  }
  if (!out.length) out.push({ kind: 'berth' });
  return out;
}

export const runReady = (ship, now) => !ship.sortieAt || now >= ship.sortieAt + RN.RUN_COOLDOWN_MS;

// Take a retired flagship out. shipIndex = its place in pastShips.
export function runStart(g, shipIndex, now) {
  if (g.run) fail('A Deep Strike is already under way.');
  const past = g.pastShips[shipIndex | 0]; if (!past) fail('Pick one of your retired flagships.');
  if (!runReady(past, now)) fail(`${past.name} is still refitting from her last run.`);
  const t = hullIndex(past.hull), start = RN.RUN_START[Math.min(t, RN.RUN_START.length - 1)];
  const r = {
    from: shipIndex | 0, step: 0, length: RN.RUN_LENGTH, wins: 0, phase: 'mission', spoils: null,
    credits: 0, ship: newShip(past.hull, past.name, now), pastShips: [], needShipName: false, units: [], heroes: [], gear: [], rooms: {}, nextId: 1,
    board: { until: 0, offers: [] }, cards: [], arcs: {}, log: [], memorial: [],
    stats: { missions: 0, wins: 0, losses: 0, withdrawn: 0, membersLost: 0, unitsLost: 0, heroesLost: 0, earned: 0 },
  };
  for (const type of start.units) addUnit(r, type);
  const rng = createRng(randomSeed());
  const pool = HEROES.filter(h => h.rar === 'common');
  for (let n = 0; n < start.heroes; n++) { const d = pool.splice(rng.int(pool.length), 1)[0]; r.heroes.push({ uid: 'h' + r.nextId++, id: d.id, xp: 0, woundedUntil: 0, unit: null, gear: {} }); }
  runOffers(r);
  past.sortieAt = now;
  g.run = r; g.stats.runs = (g.stats.runs || 0) + 1;
  return {};
}

// End the run and pay the main account. how = 'complete' | 'lost' | 'abandoned'
function runFinish(g, how, now) {
  const r = g.run, t = runTier(r), complete = how === 'complete';
  const rng = createRng(randomSeed());
  const credits = Math.floor((r.credits * RN.RUN_CREDIT_PCT) / 100) + (complete ? RN.RUN_COMPLETE_CREDITS[Math.min(t, RN.RUN_COMPLETE_CREDITS.length - 1)] : 0);
  const schematics = RN.schematicsFor(r.wins, complete);
  const items = [];
  if (complete || (r.wins >= RN.ARTIFACT_PARTIAL_WINS && rng.roll(RN.ARTIFACT_PARTIAL_PCT))) {
    const arms = gearArms(g);
    items.push(rollItem(g, rng, { arm: arms[rng.int(arms.length)], rarity: 'artifact' }));
  } else if (r.wins >= 2) {
    const arms = gearArms(g);
    items.push(rollItem(g, rng, { arm: arms[rng.int(arms.length)], floor: r.wins >= 4 ? 'prototype' : 'milspec', boost: 200 }));
  }
  const materiel = E.materielFor(credits);
  g.credits += credits; g.stats.earned += credits; g.materiel += materiel; g.schematics += schematics; g.gear.push(...items);
  if (complete) g.stats.runsWon = (g.stats.runsWon || 0) + 1;
  g.lastRun = { at: now, how, ship: r.ship.name, hull: r.ship.hull, wins: r.wins, length: r.length, credits, materiel, schematics, items, lost: r.stats.membersLost, unitsLost: r.stats.unitsLost, heroesLost: r.stats.heroesLost };
  g.log.unshift({ at: now, name: `Deep Strike: ${r.ship.name}`, planet: `${r.wins} of ${r.length} missions`, faction: 'rebels', diff: 5, result: complete ? 'win' : how === 'lost' ? 'loss' : 'withdrawn', credits, dead: r.stats.membersLost, kind: 'run' });
  if (g.log.length > E.LOG_MAX) g.log.length = E.LOG_MAX;
  g.run = null;
  return g.lastRun;
}

export function runDeploy(g, plan, now, opts = {}) {
  const r = g.run; if (!r) fail('No Deep Strike is under way.');
  if (r.phase !== 'mission') fail('Choose your spoils first.');
  const m = runMission(r, plan, r.step, { run: true, map: !!opts.map });
  const out = { report: m.report, input: m.input, battle: m.battle };
  if (m.battle.result !== 'win') { out.ended = runFinish(g, 'lost', now); return out; }
  r.wins++; r.step++;
  for (const u of r.units) u.out = u.out.filter(x => x > r.step);
  if (r.step >= r.length) { out.ended = runFinish(g, 'complete', now); return out; }
  r.spoils = rollSpoils(r, createRng(randomSeed())); r.phase = 'spoils'; r.board.offers = [];
  return out;
}

export function runPick(g, index) {
  const r = g.run; if (!r) fail('No Deep Strike is under way.');
  if (r.phase !== 'spoils') fail('There are no spoils to choose.');
  const o = r.spoils[index | 0]; if (!o) fail('Pick one of the spoils on offer.');
  if (o.kind === 'unit') addUnit(r, o.type, o.vet);
  else if (o.kind === 'gear') r.gear.push(...o.items);
  else if (o.kind === 'refit') { for (const u of r.units) { u.str = UNIT_BY_ID[u.type].size; u.out = []; } for (const h of r.heroes) h.woundedUntil = 0; }
  else if (o.kind === 'hero') r.heroes.push({ uid: 'h' + r.nextId++, id: o.hero, xp: 0, woundedUntil: 0, unit: null, gear: {} });
  else if (o.kind === 'drill') { for (const u of r.units) u.xp = VET_XP[Math.min(VET_XP.length - 1, vetOf(u.xp) + 1)]; }
  else if (o.kind === 'berth') { r.ship.extra = (r.ship.extra | 0) + 1; r.ship.tracks.turbo++; }
  r.spoils = null; r.phase = 'mission';
  runOffers(r);
  return { picked: o };
}

export function runAbandon(g, now) {
  if (!g.run) fail('No Deep Strike is under way.');
  return { ended: runFinish(g, 'abandoned', now) };
}

// Gear and leaders inside a run use the ordinary rules on the run's own little save.
export const runEquip = (g, item, owner) => { if (!g.run) fail('No Deep Strike is under way.'); return equip(g.run, item, owner); };
export const runUnequip = (g, owner, slot) => { if (!g.run) fail('No Deep Strike is under way.'); return unequip(g.run, owner, slot); };
export const runAutoEquip = (g, owner) => { if (!g.run) fail('No Deep Strike is under way.'); return autoEquip(g.run, owner); };
export const runAssignHero = (g, hero, unit) => { if (!g.run) fail('No Deep Strike is under way.'); return assignHero(g.run, hero, unit); };

// ---------- Special rooms ----------
export const roomCost = (g, id) => RN.ROOM_COST[(g.rooms && g.rooms[id]) || 0];
export function buildRoom(g, id) {
  const room = RN.ROOM_BY_ID[id]; if (!room) fail('No such room.');
  const lvl = g.rooms[id] || 0;
  if (lvl >= RN.ROOM_MAX) fail(`${room.name} is fully built.`);
  const cost = RN.ROOM_COST[lvl];
  if (g.schematics < cost) fail(`Not enough Prototype Schematics (need ${cost}). They come from Deep Strike.`);
  g.schematics -= cost; g.rooms[id] = lvl + 1;
  return {};
}
