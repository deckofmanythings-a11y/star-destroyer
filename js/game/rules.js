// Every rule that changes a save. The fleet-api Edge Function runs these (server-authoritative);
// the browser imports the same file only for its read-only helpers. Throw GameError for anything
// the player should be told.
//
// save = {
//   v, credits, materiel (spent only on flagship systems),
//   ship: { hull, name, tracks: { barracks, hangar, bay, bridge, turbo, medbay, shields, pd, flight }, at, hullPct, repair }, pastShips: [{ hull, name, from, to }],
//                                  hullPct 0..100 = hull points left (map engine 9 space battles); repair = completed missions
//                                  a crippled flagship still spends under repair (0 = none)
//   needShipName,                  true after a promotion until the new flagship is named
//   units:  [unit]                 one per berth. Which shape depends on the arm's loop level on this hull (data/units.js, isNamed):
//     whole: { uid, type, name, xp, str, out: [ms...], gear, roster: [{ id, name }] }   str = members on the roll; out = return times of
//            those recovering; roster = their designations (flavor only: losses strike names, reinforcements add them)
//     named: { uid, type, name, gear, members: [{ id, name, rank, xp, woundedUntil }] }   id = designation (TK-4821), name = the
//            Captain's name for them or null, rank 0..2 (data/units.js RANKS). The unit's XP is its fit members' average.
//   recruit: null | { type, member }   a named pack's recruit waiting for the Captain to choose a seat (seatRecruit)
//   tags: { seed, n: { [prefix]: issued } }   designation numbers (newTag); taskForces: [{ id, name, units: [uid] }]
//   heroes: [{ uid, id, xp, woundedUntil, unit, gear }]          unit = uid of the unit they lead, or null
//   gear:   [item]                 the Armory: equipment not issued to anyone. item = { uid, base, rarity, affixes } (data/gear.js)
//                                  unit.gear / hero.gear = { weapon?, armor?, device? }, each an item. It is lost with them.
//   board: { until, offers: [mission] }, cards: [mission],   mission = genMission() + { id, kind?, arc?, step? }
//   arcs: { [arcId]: { step, done } }, log: [...], memorial: [...], stats: {...}, nextId,
//   Deep Strike (data/run.js):
//   run: null | { ...a small save of its own: ship, units, heroes, gear, board.offers (the missions to choose from), credits (won so far) ...,
//                 from (index into pastShips), step, length, wins, phase: 'mission' | 'spoils', spoils: [option] }
//   lastRun: the report of the last finished run; schematics; rooms: { [roomId]: level }; pastShips[i].sortieAt = when it last went out
//   attack: null | a pending attack on the flagship, attackLast, intelLeak (section 13, below defendAttack)
//   options: { realtime: true }    the Captain's options (setOption below). Absent, or a key absent, means off. realtime =
//                                  Real Time Combat (0.14.0, experimental, docs/MAP-COMBAT.md section 15): every map battle
//                                  this Captain fights is fought on a clock (map engine 11, input.realtime)
// }
import { createRng, randomSeed, hashString } from '../engine/rng.js';
import { simulate } from '../engine/battle.js';
import { simulateMap, MAP_ENGINE_VERSION } from '../engine/battle-map.js';
import { stageMap, mapClassFor, aboardMap } from '../data/maps.js';
import { STANCE_BY_ID, foePct, mapEnemies, MAP_RUN_PCT, foeScaleAt, lootPctFor, rtFoePct, rtAttackPct } from '../data/mapstats.js';
import { aftermath } from '../engine/aftermath.js';
import { judge, repair, gambitForMap } from './gambits.js';
import * as OR from '../data/orders.js';
import { genMission, genAttack } from './missiongen.js';
import * as AT from '../data/attack.js';
import { ENGINE_VERSION, SAVE_VERSION } from '../data/version.js';
import { UNITS, UNIT_BY_ID, NAMES, BERTH_SEATS, berthSize, canCarry, isNamed, RANK_WEIGHTS, MEMBER_NAME_MAX } from '../data/units.js';
import { HEROES, HERO_BY_ID, HERO_RARITY } from '../data/heroes.js';
import { HULLS, HULL_BY_ID, hullIndex, TRACKS, TRACK_BY_ID, trackCost, trackMaxOf, berths, boardSize, timerPct, allTracksMaxed, deployCap, DEPLOY_CAP, baseBerths, maxBerths, FLAG_LOSS, FLAG_CRIPPLED_PCT, hullRepairPct, repairMissions } from '../data/hulls.js';
import { THEATERS, RETREAT, VET_XP, VET_ATK, vetOf } from '../data/combat.js';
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
export const leaderOf = (g, uid) => g.heroes.find(h => h.unit === uid) || null;
export const tier = (g) => hullIndex(g.ship.hull);
export const armOf = (type) => UNIT_BY_ID[type].arm;
// Size, strength and XP. A unit's size is its berth on the current hull; strength = members on the roll.
export const sizeOf = (g, u) => berthSize(g.ship.hull, u.type);
export const strOf = (u) => (u.members ? u.members.length : u.str);
export const fitMembers = (u, now) => u.members.filter(m => m.woundedUntil <= now);
export const active = (u, now) => (u.members ? fitMembers(u, now).length : Math.max(0, u.str - u.out.filter(t => t > now).length));
const avgXp = (list) => (list.length ? Math.floor(list.reduce((n, m) => n + m.xp, 0) / list.length) : 0);
// A named unit's XP is the average of its fit members (of everyone, while nobody is fit).
export const unitXp = (u, now) => { if (!u.members) return u.xp; const fit = fitMembers(u, now); return avgXp(fit.length ? fit : u.members); };
const byRank = (a, b) => b.rank - a.rank || b.xp - a.xp;
// The member who leads a named unit: the highest-ranked fit member, XP then roll order breaking ties. null for whole units.
export const unitLeader = (u, now) => (u.members ? fitMembers(u, now).sort(byRank)[0] || null : null);
export const leadRank = (u, now) => { const l = unitLeader(u, now); return l ? l.rank : 0; };
export const memberOf = (u, id) => (u.members || u.roster || []).find(m => m.id === id) || null;
export function berthsUsed(g) {
  const n = { infantry: 0, fighter: 0, armor: 0, hero: g.heroes.length };
  for (const u of g.units) n[UNIT_BY_ID[u.type].arm]++;
  return n;
}
export const freeBerth = (g, arm) => berthsUsed(g)[arm] < berths(g.ship)[arm];
// Whole units only: a named unit's empty seats are filled by requisition, and its members go for nothing.
export const reinforceCost = (g, u) => {
  const d = UNIT_BY_ID[u.type];
  return u.members ? 0 : Math.max(0, sizeOf(g, u) - u.str) * Math.ceil((d.cost * E.REINFORCE_COST_PCT * (E.REINFORCE_HULL_PCT[tier(g)] || 100)) / 10000 / d.size);
};
export const dismissRefund = (u) => {
  const d = UNIT_BY_ID[u.type];
  return u.members ? 0 : Math.floor((d.cost * E.DISMISS_REFUND_PCT * u.str) / 100 / d.size);
};
// Direct recruiting buys a whole unit sized for the hull, at the type's price per head.
export const recruitCost = (g, type) => { const d = UNIT_BY_ID[type]; return Math.ceil((d.cost * berthSize(g.ship.hull, type)) / d.size); };
export const canRecruit = (g, type) => { const d = UNIT_BY_ID[type]; return !!d && !!d.buy && !isNamed(g.ship.hull, d.arm) && canCarry(g.ship.hull, type); };
// ---- Seats (named arms) and requisition by stage ----
// Types a new berth of this arm can take: whatever the hull carries, but a Raider's one squad is always Stormtroopers.
export function newBerthTypes(g, arm) {
  if (arm === 'infantry' && tier(g) === 0) return ['stormtrooper'];
  return UNITS.filter(d => d.arm === arm && canCarry(g.ship.hull, d.id)).map(d => d.id);
}
const openSeat = (g, u) => !!u.members && u.members.length < sizeOf(g, u);
// Where a member of this type could sit: named units of that type with an empty seat, and 'new' if a berth is free.
export function seatsFor(g, type) {
  const out = g.units.filter(u => u.type === type && openSeat(g, u)).map(u => u.uid);
  if (freeBerth(g, armOf(type)) && newBerthTypes(g, armOf(type)).includes(type)) out.push('new');
  return out;
}
// Types a named pack of this arm can roll right now. Empty = the pack cannot be opened.
export function seatableTypes(g, arm) {
  const set = new Set(g.units.filter(u => armOf(u.type) === arm && openSeat(g, u)).map(u => u.type));
  if (freeBerth(g, arm)) for (const t of newBerthTypes(g, arm)) set.add(t);
  return [...set];
}
// The packs issued on this hull: named packs for arms at the named level, whole-unit packs for the rest.
export const packsFor = (g) => E.PACKS.filter(p => !p.level || (p.level === 'named') === isNamed(g.ship.hull, p.arm));
export const packHeads = (hull, arm) => BERTH_SEATS[E.PACK_HEADS[arm]][hullIndex(hull)];
export const packPrice = (g, p) => (p.price !== undefined ? p.price : p.level === 'named' ? p.head : p.head * packHeads(g.ship.hull, p.arm));
export const nextHull = (g) => HULLS[tier(g) + 1] || null;
// What the ship could put on the map, per theater, as % of the way from its hull with nothing upgraded (0) to fully
// upgraded (100): the task force its berths could deploy, berths x berth size (a Ground Assault weighs soldiers and
// vehicles by price per head, the dearer first), clamped by the deployment cap. From the ship alone, so leaving units aboard or empty
// seats do not make the enemy smaller. Deep Strike's extra berths count up to 100.
const FIELD_VALUE = { soldier: 16, tank: 150 };          // tank 100 until 0.13.0 (three to a section, now two: the same 300 a berth)
export function fieldPct(ship) {
  const t = hullIndex(ship.hull), seat = (row) => BERTH_SEATS[row][t], I = seat('soldier') * FIELD_VALUE.soldier, A = seat('tank') * FIELD_VALUE.tank;
  const reach = (b, cap) => {
    const [hv, hn, lv, ln] = A >= I ? [A, b.armor, I, b.infantry] : [I, b.infantry, A, b.armor], top = Math.min(hn, cap);   // the dearer berths go first
    return { space: Math.min(b.fighter, cap) * seat('tie'), ground: top * hv + Math.min(ln, cap - top) * lv, objective: Math.min(b.infantry, cap) * I };
  };
  const lo = reach(baseBerths(ship.hull), DEPLOY_CAP[t]), hi = reach(maxBerths(ship.hull), DEPLOY_CAP[t]), now = reach(berths(ship), deployCap(ship)), out = {};
  for (const k of Object.keys(lo)) out[k] = hi[k] > lo[k] ? Math.max(0, Math.min(100, Math.round((100 * (now[k] - lo[k])) / (hi[k] - lo[k])))) : 100;
  return out;
}
// The enemy strength (% of data/mapstats.js MAP_FOE_PCT) a mission dealt to this ship gets, per theater: mission.scale.
export const foeScale = (ship) => { const p = fieldPct(ship), t = hullIndex(ship.hull); return { space: foeScaleAt(t, 'space', p.space), ground: foeScaleAt(t, 'ground', p.ground), objective: foeScaleAt(t, 'objective', p.objective) }; };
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
const newShip = (hull, name, now) => ({ hull, name, tracks: Object.fromEntries(TRACKS.map(t => [t.id, 0])), at: now, hullPct: 100, repair: 0 });

// What a unit of this size is called: a squad of soldiers; an element (2 or 3), flight, squadron (6) or wing (12)
// of fighters; one vehicle, a lance of walkers or a section of tanks.
const SUFFIXES = ['Squad', 'Platoon', 'Element', 'Flight', 'Squadron', 'Wing', 'One', 'Group', 'Lance', 'Section'];
const suffixFor = (def, size) => def.arm === 'infantry' ? 'Squad'
  : def.arm === 'fighter' ? (size <= 3 ? 'Element' : size < 6 ? 'Flight' : size < 12 ? 'Squadron' : 'Wing')
  : size === 1 ? 'One' : def.berth === 'tank' ? 'Section' : 'Lance';
function unitName(g, def, size) {
  const rng = createRng(randomSeed());
  const suffix = suffixFor(def, size);
  const words = NAMES[def.arm];
  for (let n = 0; n < 40; n++) {
    const name = `${words[rng.int(words.length)]} ${suffix}`;
    if (!g.units.some(u => u.name === name)) return name;
  }
  return `${words[rng.int(words.length)]} ${suffix} ${g.nextId}`;
}
// Designations: a prefix by type (data/units.js tag) and four digits, unique within a save. The digits
// are the prefix's issue count shuffled by four Feistel rounds over its two-digit halves, keyed by the
// save's seed: a fixed shuffle of 0000..9999, so no number comes up twice before ten thousand are issued.
function newTag(g, type) {
  const pre = UNIT_BY_ID[type].tag;
  if (!g.tags) g.tags = { seed: randomSeed(), n: {} };
  const n = g.tags.n[pre] | 0;
  g.tags.n[pre] = n + 1;
  let l = Math.floor(n / 100) % 100, r = n % 100;
  for (let k = 0; k < 4; k++) [l, r] = [r, (l + hashString(`${pre}${g.tags.seed}:${k}:${r}`)) % 100];
  return `${pre}-${String(l * 100 + r).padStart(4, '0')}`;
}
const rollRank = (rng) => weighted(rng, RANK_WEIGHTS.map((w, i) => [i, w]));
const newMember = (g, type, rank, xp) => ({ id: newTag(g, type), name: null, rank, xp, woundedUntil: 0 });
// o: n = members (default: a full berth), vet = starting veterancy, ranks = the first members' ranks
// (the rest roll with o.rng, or are rank 0 without one). Named or whole by the arm's level on this hull.
function addUnit(g, type, o = {}) {
  const def = UNIT_BY_ID[type], size = berthSize(g.ship.hull, type), n = o.n === undefined ? size : o.n, xp = VET_XP[o.vet | 0] || 0;
  const u = { uid: 'u' + g.nextId++, type, name: unitName(g, def, size), gear: {} };
  if (isNamed(g.ship.hull, def.arm)) {
    u.members = [];
    for (let i = 0; i < n; i++) u.members.push(newMember(g, type, o.ranks && i < o.ranks.length ? o.ranks[i] : o.rng ? rollRank(o.rng) : 0, xp));
  } else Object.assign(u, { xp, str: n, out: [], roster: Array.from({ length: n }, () => ({ id: newTag(g, type), name: null })) });
  g.units.push(u);
  return u;
}
// Take a unit off the ship: its kit goes back to the Armory and its leader is relieved.
function removeUnit(g, u) {
  g.gear.push(...kitOf(u));
  for (const h of g.heroes) if (h.unit === u.uid) h.unit = null;
  g.units = g.units.filter(x => x !== u);
}
function addMission(g, list, m, extra = {}) {
  const o = { id: 'm' + g.nextId++, ...m, ...extra };
  list.push(o);
  return o;
}
function dealBoard(g, now) {
  g.board = { until: now + E.BOARD_MS, offers: [] };
  const n = boardSize(g.ship);
  for (let i = 0; i < n; i++) addMission(g, g.board.offers, genMission(randomSeed(), { tier: tier(g), heroes: g.heroes.length > 0, gambit: true, scale: foeScale(g.ship) }));
}

export function newGame(now, shipName) {
  const g = {
    v: SAVE_VERSION, credits: E.START_CREDITS, materiel: E.START_MATERIEL, ship: newShip('raider', cleanName(shipName, 'Ship name', 28), now), pastShips: [], needShipName: false,
    units: [], heroes: [], gear: [], run: null, lastRun: null, schematics: 0, rooms: {}, nextId: 1, board: { until: 0, offers: [] }, cards: [], arcs: {}, log: [], memorial: [],
    stats: { missions: 0, wins: 0, losses: 0, withdrawn: 0, membersLost: 0, unitsLost: 0, heroesLost: 0, earned: 0 },
    tags: { seed: randomSeed(), n: {} }, recruit: null, taskForces: [], attack: null, attackLast: 0, intelLeak: 0,
  };
  for (const s of E.START_FORCE) addUnit(g, s.type, { n: s.n, ranks: s.ranks || [] });
  dealBoard(g, now);
  return g;
}

// 0.9.0 (save version 6): nothing from an older save is carried over. The Captain starts again in a
// Raider; only the flagship's name is kept (newGame needs one).
// 0.12.0 (save version 7): a version 6 save keeps everything; the flagship (and a Deep Strike's ship) gains full hull,
// no repair and the three new systems at level 0; no attack pending (attack null, attackLast 0, intelLeak 0, section 13).
const shipTo7 = (ship) => {
  if (!ship || typeof ship !== 'object') return;
  if (!ship.tracks || typeof ship.tracks !== 'object') ship.tracks = {};
  for (const t of TRACKS) if (!Number.isInteger(ship.tracks[t.id])) ship.tracks[t.id] = 0;
  if (!Number.isInteger(ship.hullPct)) ship.hullPct = 100;
  if (!Number.isInteger(ship.repair)) ship.repair = 0;
};
// 0.13.0 (save version 8): an Occupier Tank Section seats two tanks, not three (a Raider's berth still seats one). A unit
// with more tanks than its berth now seats keeps the best of them, as a smaller berth would:
//   named: its highest-ranked members (XP, then roll order, breaking ties); the rest are discharged. Wounded members keep
//          their timers. The unit's gear and leader stay; its XP is its members' average, as always.
//   whole: str drops to the berth. Those recovering go first (the soonest back are kept), so the fit stay; XP is kept
//          (a whole unit's XP is per head already, as in reinforce and mergeForHull); the roster keeps the names the
//          Captain gave first, then the rest in order.
// s = a save or a Deep Strike run (its own ship and units). Anything within its berth is left alone, so it can run twice.
function occupierTo8(s) {
  if (!s || !s.ship || !Array.isArray(s.units)) return;
  for (const u of s.units) {
    if (!u || u.type !== 'occupier') continue;
    const size = berthSize(s.ship.hull, u.type);
    if (Array.isArray(u.members)) {
      if (u.members.length <= size) continue;
      const keep = new Set(u.members.slice().sort(byRank).slice(0, size));
      u.members = u.members.filter(m => keep.has(m));
      continue;
    }
    if (!(u.str > size)) continue;
    const cut = u.str - size, out = (Array.isArray(u.out) ? u.out : []).slice().sort((a, b) => a - b);
    u.out = out.slice(0, Math.min(size, Math.max(0, out.length - cut)));
    u.str = size;
    if (Array.isArray(u.roster) && u.roster.length > size) {
      const keep = new Set([...u.roster.filter(m => m && m.name), ...u.roster.filter(m => !(m && m.name))].slice(0, size));
      u.roster = u.roster.filter(m => keep.has(m));
    }
  }
}
export function migrate(g, now = Date.now()) {
  if (g && g.v === 6 && g.ship) { shipTo7(g.ship); if (g.run) shipTo7(g.run.ship); g.attack = null; g.attackLast = 0; g.intelLeak = 0; g.v = 7; }
  if (g && g.v === 7 && g.ship) { occupierTo8(g); occupierTo8(g.run); g.v = 8; }
  if (g && g.v === SAVE_VERSION) {
    // A version 7 save made before attacks on the flagship (0.12.0 was never published without them): no attack pending.
    if (g.attack === undefined) { g.attack = null; g.attackLast = 0; g.intelLeak = 0; }
    return g;
  }
  try { return newGame(now, g && g.ship && g.ship.name); } catch (e) { if (e instanceof GameError) return newGame(now, 'Raider'); throw e; }
}

// ---------- The Captain's options ----------
// save.options holds only what is switched on, so a save from before an option existed needs no migration (absent = off).
//   realtime   Real Time Combat (experimental): missions, Deep Strike fights and attacks on the flagship are fought in
//              real time (map engine 11, docs/MAP-COMBAT.md section 15). The choice in force when a battle is fought is
//              written into its input (input.realtime), so a recorded battle replays the same way whatever the option is later.
export const OPTIONS = { realtime: 'boolean' };
export const realtimeOn = (g) => !!(g && g.options && typeof g.options === 'object' && g.options.realtime === true);
export const optionsOf = (g) => ({ realtime: realtimeOn(g) });
// Server action setOption { option, value }. Allowed at any time (also with an attack pending or a Deep Strike under way):
// it changes nothing but how the next battle is fought. -> { options: { realtime } }
export function setOption(g, key, value) {
  if (typeof key !== 'string' || !Object.prototype.hasOwnProperty.call(OPTIONS, key)) fail('Unknown option.');
  if (typeof value !== 'boolean') fail('That option is either on or off.');
  if (!g.options || typeof g.options !== 'object' || Array.isArray(g.options)) g.options = {};
  if (value) g.options[key] = true; else delete g.options[key];
  return { options: optionsOf(g) };
}

// Runs on every load: timers, the board, the Proving mission, and a safety net.
export function upkeep(g, now) {
  const notes = [];
  // Section 13: while the flagship is under attack nothing heals: recovery timers stay as they were when the mission ended.
  const frozen = !!g.attack;
  if (!frozen) for (const u of g.units) if (u.out) u.out = u.out.filter(t => t > now);
  for (const t of g.taskForces) t.units = t.units.filter(uid => unitById(g, uid));     // the lost and the merged drop out
  if (now >= g.board.until) { dealBoard(g, now); }
  if (!g.needShipName && allTracksMaxed(g.ship) && nextHull(g) && !g.cards.some(c => c.kind === 'proving')) {
    const next = nextHull(g), t = tier(g);
    addMission(g, g.cards, genMission(randomSeed(), {
      tier: t, heroes: true, diff: E.PROVING_DIFF, tpl: t === 0 ? 'hideout' : t === 1 ? 'assault' : 'subjugate', scale: foeScale(g.ship),
      budgetPct: E.PROVING_BUDGET_PCT[t] || 100, rewardPct: Math.floor(20000 / (E.PROVING_BUDGET_PCT[t] || 100)),
      name: `Proving Action: ${next.short}`, text: `Sector Command is watching. Win this and the ${next.name} is yours.`,
    }), { kind: 'proving' });
    notes.push(`Every system aboard is at its limit. A Proving Action for a ${next.name} is in your orders.`);
  }
  if (!frozen && !g.units.length && g.credits < E.RESCUE_BELOW && freeBerth(g, 'infantry')) {
    const u = addUnit(g, 'stormtrooper', { n: 1 });
    notes.push(`Sector Command has sent a replacement: ${u.members ? u.members[0].id : u.roster[0].id} reports aboard, the first of ${u.name}.`);
  }
  return notes;
}

// ---------- Forces ----------
function pay(g, cost) { if (g.credits < cost) fail(`Not enough credits (need ${cost}).`); g.credits -= cost; }

// Whole-unit arms only: at the named level new people come one at a time, by requisition.
export function recruit(g, type) {
  notUnderAttack(g);
  const def = UNIT_BY_ID[type];
  if (!def || !def.buy) fail('That unit cannot be recruited directly.');
  if (isNamed(g.ship.hull, def.arm)) fail(`On a ${HULL_BY_ID[g.ship.hull].short} new ${ARM_WORD[def.arm]} come one at a time, by requisition.`);
  if (!canCarry(g.ship.hull, type)) fail(`A ${def.name} needs a ${HULLS[def.tier].name} or larger.`);
  if (!freeBerth(g, def.arm)) fail('No free berth. Upgrade the flagship or dismiss a unit.');
  pay(g, recruitCost(g, type));
  return { unit: addUnit(g, type) };
}
const ARM_WORD = { infantry: 'soldiers', fighter: 'pilots', armor: 'vehicle crews' };

export function reinforce(g, uid, now) {
  notUnderAttack(g);
  const u = unitById(g, uid); if (!u) fail('No such unit.');
  if (u.members) fail('An empty seat in a named unit is filled only by requisition.');
  const size = sizeOf(g, u), missing = size - u.str;
  if (missing <= 0) fail('That unit is already at full strength.');
  pay(g, reinforceCost(g, u));
  u.xp = Math.floor((u.xp * u.str) / size);               // green replacements dilute the unit's experience
  for (let n = 0; n < missing; n++) u.roster.push({ id: newTag(g, u.type), name: null });
  u.str = size;                                           // replacements are new and fit for duty at once
  return {};
}

// The whole unit. A named unit's members go for nothing.
export function dismiss(g, uid) {
  notUnderAttack(g);
  const u = unitById(g, uid); if (!u) fail('No such unit.');
  g.credits += dismissRefund(u);
  removeUnit(g, u);                                        // a dismissed unit hands its kit back
  return {};
}

// One named member, to free the seat. No refund; the last one out takes the unit (and its berth) with them.
export function dismissMember(g, uid, memberId) {
  notUnderAttack(g);
  const u = unitById(g, uid); if (!u) fail('No such unit.');
  if (!u.members) fail('Only a named unit has members to dismiss one at a time.');
  const i = u.members.findIndex(m => m.id === memberId); if (i < 0) fail('No such member in that unit.');
  const m = u.members.splice(i, 1)[0];
  if (!u.members.length) removeUnit(g, u);
  return { dismissed: m.id, unitGone: !u.members.length };
}

export function rename(g, uid, name) {
  notUnderAttack(g);
  const u = unitById(g, uid); if (!u) fail('No such unit.');
  u.name = cleanName(name, 'Unit name', 28);
  return {};
}

// Name a member (or a name on a whole unit's roster). The designation stays; an empty name clears it.
export function renameMember(g, uid, memberId, name) {
  notUnderAttack(g);
  const u = unitById(g, uid); if (!u) fail('No such unit.');
  const m = memberOf(u, memberId); if (!m) fail('No such member in that unit.');
  m.name = String(name || '').trim() ? cleanName(name, 'Name', MEMBER_NAME_MAX) : null;
  return {};
}

// Put a hero in command of a unit (unitUid = null: relieve them, they operate alone).
export function assignHero(g, heroUid, unitUid) {
  notUnderAttack(g);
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
  notUnderAttack(g);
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
  notUnderAttack(g);
  const owner = ownerByUid(g, ownerUid); if (!owner) fail('No such unit or officer.');
  if (!GEAR_SLOTS.includes(slot) || !owner.gear[slot]) fail('Nothing is issued in that slot.');
  g.gear.push(owner.gear[slot]);
  delete owner.gear[slot];
  return {};
}

// Fill each slot with the best item in the Armory if it beats what is issued. Environment kits are left to you.
export function autoEquip(g, ownerUid) {
  notUnderAttack(g);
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
  notUnderAttack(g);
  const ids = new Set(uniqIds(itemUids));
  let credits = 0, n = 0;
  g.gear = g.gear.filter(it => { if (!ids.has(it.uid)) return true; credits += RARITY_BY_ID[it.rarity].scrap; n++; return false; });
  if (!n) fail('Nothing to scrap.');
  g.credits += credits;
  return { scrapped: n, credits };
}

// ---------- Flagship ----------
export function upgrade(g, trackId) {
  notUnderAttack(g);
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
  notUnderAttack(g);
  if (!g.needShipName) fail('Your flagship already has a name.');
  const n = cleanName(name, 'Ship name', 28);
  if (g.pastShips.some(s => s.name.toLowerCase() === n.toLowerCase())) fail('You have already commanded a ship of that name. Each one gets its own.');
  g.ship.name = n; g.needShipName = false;
  return {};
}

// ---------- Mission board ----------
export function newOrders(g, now) {
  notUnderAttack(g);
  pay(g, E.NEW_ORDERS_COST[tier(g)]);
  dealBoard(g, now);
  return {};
}

function specialCard(g) {
  const m = genMission(randomSeed(), { tier: tier(g), heroes: g.heroes.length > 0, rewardPct: E.CARD_REWARD_PCT, gambit: true, scale: foeScale(g.ship) });
  return addMission(g, g.cards, m, { kind: 'special' });
}
function arcCard(g, arcId, step) {
  const arc = ARC_BY_ID[arcId], c = arc.chapters[step];
  const m = genMission(randomSeed(), { tier: tier(g), heroes: true, tpl: c.tpl, faction: arc.faction, diff: c.diff, planet: c.planet, name: c.name, text: c.text, rewardPct: 150, gambit: g.heroes.length > 0 || c.tpl !== 'covert', scale: foeScale(g.ship) });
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

// seat (named packs only): where the recruit should go, a unit uid or 'new' (an empty berth). Used when
// it fits the type that is rolled; otherwise, with more than one place to go, the recruit waits in
// save.recruit until seatRecruit.
export function openPack(g, packId, seat = null) {
  notUnderAttack(g);
  const p = E.PACK_BY_ID[packId]; if (!p) fail('No such requisition.');
  if (!packsFor(g).includes(p)) fail(`${p.name} is not issued to a ${HULL_BY_ID[g.ship.hull].short}.`);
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
  if (p.level === 'named') {
    const out = openRecruit(g, p, rng, seat);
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
    const table = p.table.filter(([id]) => canCarry(g.ship.hull, id));
    pay(g, packPrice(g, p));
    const u = addUnit(g, weighted(rng, table), { vet: weighted(rng, p.vet) });
    out.pulled = { kind: 'unit', unit: u };
  }
  if (rng.roll(E.PACK_CARD_PCT)) out.card = (rng.roll(35) && startArc(g, rng)) || specialCard(g);
  return out;
}

// One named member: a type you can seat, a rank, XP as rolled (mostly Green: the unit's average falls), sometimes an item for the Armory.
function openRecruit(g, p, rng, seat) {
  if (g.recruit) fail('Your last recruit is still waiting for a seat.');
  const types = seatableTypes(g, p.arm), table = p.table.filter(([id]) => types.includes(id));
  if (!table.length) fail('Nowhere to seat a recruit. Dismiss someone, or upgrade the flagship for another berth.');
  pay(g, packPrice(g, p));
  const type = weighted(rng, table), rank = rollRank(rng);
  const member = newMember(g, type, rank, VET_XP[weighted(rng, p.vet)] || 0);
  let item = null;
  if (rng.roll(E.PACK_GEAR_PCT)) { item = rollItem(g, rng, { arm: p.arm }); g.gear.push(item); }
  const seats = seatsFor(g, type), want = seat === null || seat === undefined ? '' : String(seat);
  const at = seats.includes(want) ? want : seats.length === 1 ? seats[0] : null;
  const pulled = { kind: 'recruit', type, member, item, seats, unit: null };
  if (at) pulled.unit = seatMember(g, type, member, at); else g.recruit = { type, member };
  return { pulled };
}
function seatMember(g, type, member, at) {
  const u = at === 'new' ? addUnit(g, type, { n: 0 }) : unitById(g, at);
  u.members.push(member);
  return u;
}

// Seat the waiting recruit: seat = a unit uid or 'new' (one of seatsFor), or 'none' to send them home.
export function seatRecruit(g, seat) {
  notUnderAttack(g);
  const r = g.recruit; if (!r) fail('No recruit is waiting for a seat.');
  if (seat === 'none') { g.recruit = null; return { discharged: r.member.id }; }
  const seats = seatsFor(g, r.type), at = String(seat || '');
  if (!seats.includes(at)) fail(seats.length ? 'Pick one of the open seats.' : 'There is no open seat for them. Dismiss someone, or send them home.');
  g.recruit = null;
  return { unit: seatMember(g, r.type, r.member, at) };
}

// ---------- Missions ----------
const uniqIds = (a) => [...new Set((Array.isArray(a) ? a : []).slice(0, 80).map(String))];

// opts.run: the save is a Deep Strike run. The clock is the mission number, more of the fallen die, and
// the only reward is the mission's credits (kept on the run until it ends).
// For the simulators in test/ only: SIM.map = true makes every mission a map battle; SIM.realtime = true fights every map
// battle in real time whatever the save's option says. Nothing in the game sets them.
// opts.realtime (runDeploy): a Deep Strike's fights follow the Captain's option, which is on the main save, not the run's.
export const SIM = { map: false, realtime: false };
export function runMission(g, plan, now, opts = {}) {
  const isRun = !!opts.run;
  notUnderAttack(g);
  if (g.needShipName) fail('Name your new flagship first.');
  if (g.recruit) fail('Seat your new recruit first.');
  const id = String(plan.mission || '');
  let offer = g.board.offers.find(o => o.id === id), fromCards = false;
  if (!offer) { offer = g.cards.find(o => o.id === id); fromCards = !!offer; }
  if (!offer) fail('That mission is no longer available.');
  const retreat = RETREAT[plan.retreat] ? plan.retreat : 'never';
  const uids = uniqIds(plan.units), solo = uniqIds(plan.solo);
  const arms = new Set(offer.stages.flatMap(s => THEATERS[s.theater].arms));
  // The task force: only the units named here go, fight, take losses and learn. The rest stay aboard.
  const cap = deployCap(g.ship);
  if (uids.length > cap) fail(`A ${HULL_BY_ID[g.ship.hull].short} deploys at most ${cap} units at once (officers going alone are extra).`);

  // Battle orders, and units held back for a later stage (plan.from = { uid: stage index }).
  const orders = OR.cleanOrders(plan.orders);
  const useMap = !!opts.map || SIM.map;                    // map combat (docs/MAP-COMBAT.md): the dev server only, for now
  const realtime = useMap && (SIM.realtime || (opts.realtime !== undefined ? !!opts.realtime : realtimeOn(g)));   // Real Time Combat (map engine 11)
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
  const force = [], leaders = new Map();
  for (const uid of uids) {
    const u = unitById(g, uid); if (!u) fail('One of those units no longer exists.');
    const def = UNIT_BY_ID[u.type];
    if (!arms.has(def.arm)) fail(`${u.name} has no theater to fight in on this mission.`);
    const alive = active(u, now);
    if (alive < 1) fail(`${u.name} has nobody fit for duty.`);
    const h = leaderOf(g, uid);
    const e = { uid, type: u.type, name: u.name, alive, vet: vetOf(unitXp(u, now)), size: sizeOf(g, u), gear: kitOf(u), from: fromOf(uid, def.arm), hero: h && h.woundedUntil <= now ? { id: h.id, lvl: vetOf(h.xp), gear: kitOf(h) } : null };
    if (u.members) {
      // Everyone fit goes; the aftermath picks among them. The ranking member's bonus rides with the unit.
      e.members = fitMembers(u, now).map(m => m.id);
      const l = unitLeader(u, now); leaders.set(uid, l);
      if (l && l.rank) e.lead = l.rank;
    }
    force.push(e);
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
  // Who went (units, officers alone, and the officers leading units that went): if the flagship is attacked straight after
  // the mission (section 13), they come back aboard late.
  const went = [...force.map(f => f.uid), ...force.filter(f => f.hero).map(f => leaderOf(g, f.uid)).filter(Boolean).map(h => h.uid)];
  const sent = new Set(force.map(f => (f.solo ? 'hero' : UNIT_BY_ID[f.type].arm)));
  offer.stages.forEach((s, i) => {
    const th = THEATERS[s.theater];
    if (th.arms.some(a => sent.has(a)) && !force.some(f => th.arms.includes(f.solo ? 'hero' : UNIT_BY_ID[f.type].arm) && f.from <= i)) fail(`Everyone who could fight the ${th.name} (stage ${i + 1}) is being held back for later.`);
    if (th.arms.some(a => sent.has(a))) return;
    if (s.theater === 'space' && i < offer.stages.length - 1) return;      // you may concede the sky and land under fire
    fail(`You need ${th.arms.map(a => ({ infantry: 'infantry', fighter: 'starfighters', armor: 'armor', hero: 'a hero going alone' }[a])).join(' or ')} for the ${th.name}.`);
  });

  let mapPlan = {};
  const leak = useMap && !isRun && (g.intelLeak | 0) > 0 ? AT.INTEL_PCT : 0;
  if (useMap) {
    for (const f of force) {
      const s = plan.stance && plan.stance[f.uid]; if (STANCE_BY_ID[s]) f.stance = s;
      const e = plan.escort && plan.escort[f.uid]; if (typeof e === 'string' && force.some(x => x.uid === e && x !== f)) f.escort = e;
    }
    mapPlan = {
      mapClass: mapClassFor(tier(g)),                      // map engine 9: the size of map this flagship fights on
      place: offer.stages.map((_, i) => {
        const src = plan.place && plan.place[i], o = {};
        if (src && typeof src === 'object') {
          for (const f of force) { const w = src[f.uid]; if (Array.isArray(w)) o[f.uid] = [w[0] | 0, w[1] | 0]; }
          if (Array.isArray(src.flagship)) o.flagship = [src.flagship[0] | 0, src.flagship[1] | 0];   // its bow tile (map engine 9)
        }
        return o;
      }),
      // Map engine 9: the order squadrons leave the flagship's hangar in each space stage (uids of the force; the rest follow).
      launch: offer.stages.map((_, i) => { const src = plan.launch && plan.launch[i]; return Array.isArray(src) ? uniqIds(src).filter(uid => force.some(f => f.uid === uid)) : []; }),
      // Section 13: after a lost intel raid the enemy knows the Captain's codes: AT.INTEL_PCT % stronger for a few missions.
      // Real Time Combat: on top of all that, the fitted real-time strength for this kind of mission (mapstats.js RT_FOE_PCT).
      foePct: offer.stages.map(s => Math.floor((Math.floor((foePct(tier(g), s.theater, offer.diff, offer.tpl, offer.faction) * (isRun ? MAP_RUN_PCT[tier(g)] || 100 : 100) * ((offer.scale && offer.scale[s.theater]) || 100)) / 10000) * (100 + leak)) / 100))
        .map(p => (realtime ? Math.max(1, Math.floor((p * rtFoePct(tier(g), offer.tpl, offer.diff, isRun)) / 100)) : p)),
      airRow: offer.stages.map((_, i) => { const r = plan.airRow && plan.airRow[i]; return Number.isInteger(r) ? r : -1; }),
    };
  }
  const ship = { turbo: g.ship.tracks.turbo + RN.roomBonus(g, 'ion_battery') + (sup.turbo || 0), survival: (isRun ? -RN.RUN_DEATH_ADD : RN.roomBonus(g, 'bacta_ward')) + (sup.survival || 0) };
  if (useMap) {
    // Map engine 9: the flagship fights the space battles (docs/MAP-COMBAT.md section 11).
    const tr = g.ship.tracks, stance = plan.stance && plan.stance.flagship === 'advance' ? 'advance' : 'hold';
    Object.assign(ship, { hull: g.ship.hull, tracks: { turbo: tr.turbo | 0, shields: tr.shields | 0, pd: tr.pd | 0, flight: tr.flight | 0 }, hullPct: Number.isInteger(g.ship.hullPct) ? g.ship.hullPct : 100, repair: g.ship.repair | 0, stance });
  }
  const input = {
    ...mapPlan,
    engineVersion: useMap ? MAP_ENGINE_VERSION : ENGINE_VERSION, seed: randomSeed(), env: envOf(offer.planet), stages: useMap ? offer.stages.map((s, i) => ({ ...s, enemies: mapEnemies(s.enemies, tier(g), s.theater), map: stageMap(offer.id, i, s.theater, mapPlan.mapClass) })) : offer.stages, force, ship, retreat, orders,
    mission: { id: offer.id, name: offer.name, planet: offer.planet, faction: offer.faction, diff: offer.diff, tpl: offer.tpl, kind: offer.kind || null },
  };
  if (realtime) input.realtime = true;                     // recorded with the battle: a replay never reads the option
  g.credits -= supCost;                                    // support is paid for at launch, win or lose
  const battle = useMap ? simulateMap(input) : simulate(input);
  const after = aftermath(input, battle);
  const won = battle.result === 'win';
  // Map engine 9: enemies that jumped to hyperspace take their loot with them. Every loot chance below keeps lootPct %.
  const lootPct = lootPctFor(battle.fledPct | 0), lootChance = (p) => (lootPct >= 100 ? p : Math.floor((p * lootPct) / 100));
  const pct = timerPct(g.ship);
  const xp = Math.floor(((won ? offer.xp : Math.floor(offer.xp / 3)) * (100 + RN.roomBonus(g, 'sim_deck'))) / 100);
  const backAt = (arm) => (isRun ? now + RN.RUN_RECOVER_STEPS[tier(g)] : now + Math.floor((E.RECOVER_MS[arm] * pct) / 100));
  const report = { input, hash: battle.hash, result: battle.result, credits: 0, materiel: 0, supportCost: supCost, xp, losses: [], heroes: [], drops: [], promoted: null, gear: [], gearLost: [], salvaged: [] };
  if (offer.gambit && !isRun) {
    const taken = !!plan.gambit, v = judge(useMap ? gambitForMap(offer.gambit, offer, tier(g)) : offer.gambit, force, battle, after);
    report.gambit = { name: offer.gambit.name, taken, checks: v.checks, ok: taken && v.ok };
  }
  const lootRng = createRng(randomSeed());
  const dead = settleForce(g, { input, after, force, leaders, now, name: offer.name, planet: offer.planet, won, xp, backAt, lootRng, lootChance, report });
  g.stats.membersLost += dead;
  g.stats.missions++;
  // Section 13: the roll for an attack on the flagship, on the mission's seed (Orders missions only, on the map engine).
  const atk = useMap && !isRun && offer.kind !== 'proving' ? attackRoll(g, input.seed) : null;
  if (useMap) report.flagship = flagshipAfter(g, input, battle, !atk);
  if (leak) { g.intelLeak--; report.leak = { pct: leak, left: g.intelLeak }; }
  if (battle.fledPct) report.fled = { pct: battle.fledPct, lootPct, units: battle.stages.flatMap((s, i) => (s.fled || []).map(idx => ({ stage: i, type: input.stages[i].enemies[idx].type }))) };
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
    if (floor ? lootPct >= 100 || rng.roll(lootPct) : rng.roll(lootChance(E.GEAR_DROP_PCT[offer.diff]))) {
      const it = rollItem(g, rng, { arm: arms[rng.int(arms.length)], floor: floor || 'standard', boost: E.GEAR_BOOST_PCT[offer.diff] });
      g.gear.push(it); report.gear.push(it);
    }
    if (last && rng.roll(lootChance(RN.ARTIFACT_ARC_PCT))) { const it = rollItem(g, rng, { arm: arms[rng.int(arms.length)], rarity: 'artifact' }); g.gear.push(it); report.gear.push(it); }
    if (offer.kind === 'arc') {
      const arc = ARC_BY_ID[offer.arc];
      if (offer.step + 1 < arc.chapters.length) { const c = arcCard(g, arc.id, offer.step + 1); report.drops.push({ kind: 'arc', id: c.id, name: c.name, arc: arc.name }); }
      else { g.arcs[arc.id] = { step: offer.step, done: true }; report.drops.push({ kind: 'arcDone', arc: arc.name }); }
    } else if (offer.kind === 'proving') {
      const next = nextHull(g);
      const was = g.ship.hull;
      g.pastShips.push({ hull: g.ship.hull, name: g.ship.name, from: g.ship.at, to: now });
      g.ship = newShip(next.id, '', now); g.needShipName = true;
      report.promoted = next.id;
      report.merged = mergeForHull(g, was);
    } else {
      if (rng.roll(E.CARD_DROP_PCT[offer.diff] + RN.roomBonus(g, 'isb_office'))) { const c = specialCard(g); report.drops.push({ kind: 'special', id: c.id, name: c.name }); }
      if (rng.roll(E.ARC_DROP_PCT)) { const c = startArc(g, rng); if (c) report.drops.push({ kind: 'arc', id: c.id, name: c.name, arc: ARC_BY_ID[c.arc].name }); }
    }
    }
  }
  g.log.unshift({ at: now, name: offer.name, planet: offer.planet, faction: offer.faction, diff: offer.diff, result: battle.result, credits: report.credits, dead, kind: offer.kind || null, ...(realtime ? { rt: 1 } : {}) });
  if (g.log.length > E.LOG_MAX) g.log.length = E.LOG_MAX;
  if (atk) {
    // In the same call: the attack is pending from now, and the report says so, so the client shows it at once.
    g.attack = makeAttack(g, { ...atk, at: now, went, after: { name: offer.name, planet: offer.planet }, patch: !report.flagship.crippled });
    g.attackLast = g.stats.missions;
    report.attack = attackBrief(g.attack);
  }
  return { input, battle, after, report };
}

// ---------- Casualties (missions and attacks on the flagship) ----------
// Applies a fight's aftermath to the save: the dead struck off (the Memorial), the wounded to the medbay until backAt(arm),
// units with nobody left destroyed for good (their gear lost, or salvaged on a win), field promotions, XP for those who went,
// officers' fates; fills report.losses, report.heroes, report.salvaged and report.gearLost. -> members lost for good.
// s = { input, after, force, leaders: Map(uid -> leading member at the start), now, name, planet, won, xp, backAt, lootRng, lootChance, report }
function settleForce(g, s) {
  const { input, after, force, leaders, now, won, xp, backAt, lootRng, lootChance, report } = s;
  const withXp = (owner) => Math.floor((xp * (100 + gearMods(kitOf(owner)).xpPct)) / 100);
  // Gear goes down with whoever carried it. On a won mission some of it is recovered from the field.
  const loseKit = (owner) => {
    for (const it of kitOf(owner)) {
      if (won && lootRng.roll(lootChance(E.SALVAGE_PCT + RN.roomBonus(g, 'salvage_bay')))) { g.gear.push(it); report.salvaged.push({ item: it, from: ownerName(owner) }); }
      else report.gearLost.push({ item: it, from: ownerName(owner) });
    }
    owner.gear = {};
  };
  const mem = (e) => { g.memorial.unshift({ at: now, mission: s.name, planet: s.planet, ...e }); if (g.memorial.length > E.MEMORIAL_MAX) g.memorial.length = E.MEMORIAL_MAX; };

  let dead = 0;
  const rosterRng = createRng((input.seed ^ 0x2057e2) >>> 0);   // which names a whole unit's dead strike from its roster
  after.units.forEach((a, i) => {
    const f = force[i]; if (f.solo) return;
    const u = unitById(g, f.uid), def = UNIT_BY_ID[u.type], vet0 = vetOf(unitXp(u, now));
    const back = backAt(def.arm);
    let promoted = null;
    if (u.members) {
      // The aftermath named who was hit: the dead are gone for good (leader included), the rest go to the medbay.
      for (const h of a.hit) {
        const k = u.members.findIndex(m => m.id === h.id); if (k < 0) continue;
        if (!h.dead) { u.members[k].woundedUntil = back; continue; }
        const m = u.members.splice(k, 1)[0];
        mem({ kind: 'member', id: m.id, name: m.name, type: u.type, rank: m.rank, vet: vetOf(m.xp), unit: u.name });
      }
      // Field promotion: the leader killed, the highest-ranked survivor (XP breaks ties) goes up one step, never above the dead leader.
      const ldr = leaders.get(u.uid);
      if (ldr && ldr.rank > 0 && u.members.length && a.hit.some(h => h.dead && h.id === ldr.id)) {
        const best = u.members.slice().sort(byRank)[0], to = Math.min(best.rank + 1, ldr.rank);
        if (to > best.rank) { best.rank = to; promoted = { id: best.id, name: best.name, rank: to }; }
      }
    } else {
      u.str -= a.dead;
      for (let n = 0; n < a.out; n++) u.out.push(back);
      for (let n = 0; n < a.dead && u.roster.length; n++) u.roster.splice(rosterRng.int(u.roster.length), 1);
    }
    dead += a.dead;
    const destroyed = strOf(u) <= 0;
    if (destroyed) {
      g.units = g.units.filter(x => x !== u);
      for (const h of g.heroes) if (h.unit === u.uid) h.unit = null;
      g.stats.unitsLost++;
      mem({ kind: 'unit', name: u.name, type: u.type, vet: vet0 });
      loseKit(u);
    } else if (u.members) {
      // Every survivor who went learns the mission's lesson; those left aboard do not.
      const went = new Set(f.members), gain = withXp(u);
      for (const m of u.members) if (went.has(m.id)) m.xp += gain;
    } else u.xp += withXp(u);
    // wiped: nobody who went was standing at the end (each fallen member rolled aftermath's WIPED_DEATH_PCT); destroyed: and
    // nobody is left aboard either, so the unit is gone for good (its berth, rank and leader freed, its gear lost or salvaged).
    if (a.dead || a.out || promoted) report.losses.push({ uid: u.uid, name: u.name, type: u.type, dead: a.dead, out: a.out, destroyed, ...(a.wiped ? { wiped: true } : {}), ...(a.hit ? { hit: a.hit } : {}), ...(promoted ? { promoted } : {}) });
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
  return dead;
}

// ---------- The flagship after a mission (map engine 9, docs/MAP-COMBAT.md section 11) ----------
// Hull damage carries over as hullPct (the cap on hull points while under repair is not damage). A crippled flagship
// goes under repair for repairMissions completed missions and, unless it already was, loses FLAG_LOSS upgrade levels,
// picked with the mission's seeded rng among the systems above level 0 whose loss leaves every unit and officer a
// berth. Any other completed mission ticks the repair down and patches hullRepairPct points of hull.
// -> { fought, max, start, left, crippled, hullPct, repair, lost: [{ track, from, to }] } for the report.
// patch false (section 13: an attack on the flagship follows at once): the between-mission repair is not applied yet
// (out.owed = true); defendAttack applies it after the attack.
function flagshipAfter(g, input, battle, patch = true) {
  const ship = g.ship, fs = battle.flagship, out = { fought: !!fs, max: 0, start: 0, left: 0, crippled: false, hullPct: 0, repair: 0, lost: [] };
  if (!Number.isInteger(ship.hullPct)) ship.hullPct = 100;
  if (!Number.isInteger(ship.repair)) ship.repair = 0;
  if (fs) {
    Object.assign(out, { max: fs.max, start: fs.start, left: fs.left, crippled: !!fs.crippled });
    const base = Math.floor((fs.max * ship.hullPct) / 100), hp = base - Math.max(0, fs.start - fs.left);
    ship.hullPct = fs.crippled ? FLAG_CRIPPLED_PCT : Math.max(1, Math.min(100, Math.floor((hp * 100) / fs.max)));
  }
  if (out.crippled) {
    const was = ship.repair;
    ship.repair = repairMissions(ship);
    if (!was) out.lost = loseUpgrades(g, FLAG_LOSS[tier(g)] || 1, createRng((input.seed ^ 0x0f1a6c5d) >>> 0));
  } else if (patch) {
    if (ship.repair > 0) ship.repair--;
    ship.hullPct = Math.min(100, ship.hullPct + hullRepairPct(ship));
  } else out.owed = true;
  out.hullPct = ship.hullPct; out.repair = ship.repair;
  return out;
}
// Destroy n upgrade levels, each picked with rng among the systems above level 0 whose loss still leaves every unit and
// officer a berth, re-evaluated per pick (one system may lose twice). -> [{ track, from, to }]
function loseUpgrades(g, n, rng) {
  const ship = g.ship, lost = [];
  for (let k = 0; k < n; k++) {
    const used = berthsUsed(g);
    const fine = TRACKS.filter(t => (ship.tracks[t.id] | 0) > 0).filter(t => {
      const b = berths({ ...ship, tracks: { ...ship.tracks, [t.id]: ship.tracks[t.id] - 1 } });
      return b.infantry >= used.infantry && b.fighter >= used.fighter && b.armor >= used.armor && b.hero >= used.hero;
    });
    if (!fine.length) break;
    const t = fine[rng.int(fine.length)], from = ship.tracks[t.id];
    ship.tracks[t.id] = from - 1;
    lost.push({ track: t.id, from, to: from - 1 });
  }
  return lost;
}

// ---------- Attacks on the flagship (docs/MAP-COMBAT.md section 13) ----------
// Rarely, straight after an Orders mission, Rebels or Pirates hit the flagship (data/attack.js). While the attack is
// pending (save.attack) nothing else can be done, and nothing heals: the defenders are the ship as the mission left her.
//   save.attack = { id, kind: 'assault'|'boarding'|'raid', faction: 'rebels'|'pirates', goal: null|'bridge'|'prisoner'|
//     'prototype'|'reactor'|'intel', diff: 2..4, seed, at (ms: when the mission ended, who is fit is judged then),
//     after: { name, planet } (the mission), went: [uid...] (units and officers that went on it: they arrive late aboard),
//     patch (the between-mission hull repair is still owed), stages: [{ theater, enemies, map, defend, foePct, foeLaunch?,
//     boardAfter? }], threat, materiel (what repelling it pays), xp }
//   save.attackLast = the mission count (stats.missions) of the mission that brought the last attack (0: none)
//   save.intelLeak  = Orders missions left whose enemies are AT.INTEL_PCT % stronger (a lost intel raid)
export const underAttack = (g) => !!(g && g.attack);
function notUnderAttack(g) { if (g && g.attack) fail('The flagship is under attack! Deal with the attack first.'); }

// The roll after a completed Orders mission (rules.js runMission), on the mission's seed: null, or what comes.
export function attackRoll(g, seed) {
  const n = g.stats.missions | 0;
  if (n <= AT.ATTACK_GRACE || (g.attackLast | 0) === n - 1) return null;   // a new save's first missions, and never twice running
  const rng = createRng((seed ^ AT.ATTACK_SALT) >>> 0);
  if (!rng.roll(AT.ATTACK_PCT)) return null;
  const kind = weighted(rng, AT.ATTACK_KINDS), faction = AT.ATTACK_FACTIONS[rng.int(AT.ATTACK_FACTIONS.length)];
  const goal = kind === 'raid' ? AT.RAID_GOALS[rng.int(AT.RAID_GOALS.length)] : kind === 'boarding' ? 'bridge' : null;
  return { kind, faction, goal, diff: AT.ATTACK_DIFFS[rng.int(AT.ATTACK_DIFFS.length)], seed: rng.next() };
}

// Build a pending attack (exported for the dev server's force tool). o = { kind, faction, goal, diff, seed, at, went, after, patch }
export function makeAttack(g, o) {
  const t = tier(g), cls = mapClassFor(t), id = 'a' + g.nextId++, scale = foeScale(g.ship);
  const kind = AT.ATTACK_KIND_NAME[o.kind] ? o.kind : 'assault', faction = AT.ATTACK_FACTIONS.includes(o.faction) ? o.faction : 'rebels';
  const goal = kind === 'boarding' ? 'bridge' : kind === 'raid' ? (AT.RAID_GOALS.includes(o.goal) ? o.goal : 'reactor') : null;
  const diff = AT.ATTACK_DIFFS.includes(o.diff) ? o.diff : 3, seed = o.seed >>> 0;
  const gen = genAttack(seed, { tier: t, kind, faction, diff });
  const stages = gen.stages.map((s, i) => {
    const space = s.theater === 'space', th = space ? 'space' : 'objective', key = space ? kind : kind === 'boarding' ? 'board' : 'raid';
    const fp = Math.floor((Math.floor((foePct(t, th, diff, '', faction) * (scale[th] || 100)) / 100) * (AT.ATTACK_FOE_PCT[key][t] || 100)) / 100);
    let enemies = s.enemies;
    if (!space) { const want = Math.min(AT.ATTACK_MAX_ABOARD, Math.max(enemies.length, Math.round((enemies.length * (AT.ATTACK_COUNT_PCT[key][t] || 100)) / 100))); enemies = enemies.slice(); for (let k = 0; enemies.length < want; k++) enemies.push({ ...s.enemies[k % s.enemies.length] }); }
    const st = { theater: s.theater, enemies, map: space ? stageMap(id, i, 'space', cls) : aboardMap(id, goal || 'bridge', cls), defend: true, foePct: Math.max(1, fp) };
    if (space) st.foeLaunch = AT.ATTACK_LAUNCH;
    else if (kind === 'boarding') st.boardAfter = AT.BOARD_TURN;
    return st;
  });
  return { id, kind, faction, goal, diff, seed, at: o.at, after: o.after || { name: '', planet: '' }, went: uniqIds(o.went), patch: !!o.patch, stages, threat: gen.threat, materiel: gen.materiel, xp: gen.xp };
}
// What the alert screen and the mission report say about it.
export const attackBrief = (a) => ({ id: a.id, kind: a.kind, faction: a.faction, goal: a.goal, diff: a.diff, after: a.after });
// Turns a unit that went on the mission takes to come back aboard (arriving on turn 1 + this), fixed by the attack's seed.
export const lateTurns = (att, uid) => AT.LATE_MIN + createRng((att.seed ^ hashString(String(uid))) >>> 0).int(AT.LATE_MAX - AT.LATE_MIN + 1);

// The battle input of an attack (read-only: the client builds it too, for the planner's maps). Everyone fit at att.at
// fights: every starfighter unit in space; every infantry unit aboard, with its leader if fit; officers whose unit does
// not fight go alone aboard. Units and officers that went on the mission come aboard late (lateTurns).
// plan = { place: [per stage: { uid: [c, r], flagship: [c, r] }], stance: { uid: id, flagship: 'advance' }, escort: { uid: uid }, launch: [per stage: [uid...]] }
export function attackInput(g, att, plan = {}, seed = 1) {
  const at = att.at, went = new Set(att.went || []), aboard = att.stages.some(s => s.theater === 'aboard');
  const arms = new Set(att.stages.flatMap(s => THEATERS[s.theater].arms)), force = [];
  for (const u of g.units) {
    const def = UNIT_BY_ID[u.type]; if (!arms.has(def.arm)) continue;
    const alive = active(u, at); if (alive < 1) continue;
    const h = leaderOf(g, u.uid);
    const e = { uid: u.uid, type: u.type, name: u.name, alive, vet: vetOf(unitXp(u, at)), size: sizeOf(g, u), gear: kitOf(u), from: 0, hero: h && h.woundedUntil <= at ? { id: h.id, lvl: vetOf(h.xp), gear: kitOf(h) } : null };
    if (u.members) { e.members = fitMembers(u, at).map(m => m.id); const l = unitLeader(u, at); if (l && l.rank) e.lead = l.rank; }
    if (def.arm !== 'fighter' && went.has(u.uid)) e.late = lateTurns(att, u.uid);
    force.push(e);
  }
  if (aboard) for (const h of g.heroes) {
    if (h.woundedUntil > at || force.some(f => f.uid === h.unit && f.hero)) continue;   // wounded, or with the unit they lead
    const def = HERO_BY_ID[h.id], e = { uid: h.uid, solo: h.id, name: def.name, alive: 1, vet: vetOf(h.xp), gear: kitOf(h), from: 0 };
    if (went.has(h.uid)) e.late = lateTurns(att, h.uid);
    force.push(e);
  }
  for (const f of force) {
    const st = plan.stance && plan.stance[f.uid]; if (STANCE_BY_ID[st]) f.stance = st;
    const e = plan.escort && plan.escort[f.uid]; if (typeof e === 'string' && force.some(x => x.uid === e && x !== f)) f.escort = e;
  }
  const tr = g.ship.tracks;
  const ship = { turbo: tr.turbo + RN.roomBonus(g, 'ion_battery'), survival: RN.roomBonus(g, 'bacta_ward'), hull: g.ship.hull, tracks: { turbo: tr.turbo | 0, shields: tr.shields | 0, pd: tr.pd | 0, flight: tr.flight | 0 },
    hullPct: Number.isInteger(g.ship.hullPct) ? g.ship.hullPct : 100, repair: g.ship.repair | 0, stance: plan.stance && plan.stance.flagship === 'advance' ? 'advance' : 'hold' };
  const realtime = SIM.realtime || realtimeOn(g);            // Real Time Combat: the Captain's option when the attack is fought
  // ... and its fitted strength for this kind of stage (mapstats.js RT_ATTACK_PCT; the keys of AT.ATTACK_FOE_PCT).
  const rtPct = (s) => rtAttackPct(tier(g), s.theater === 'space' ? att.kind : att.kind === 'boarding' ? 'board' : 'raid');
  return {
    ...(realtime ? { realtime: true } : {}),
    engineVersion: MAP_ENGINE_VERSION, mapClass: mapClassFor(tier(g)), seed: seed >>> 0, env: 'temperate',
    stages: att.stages.map(s => { const o = { theater: s.theater, enemies: s.enemies, map: s.map, defend: true }; if (s.foeLaunch) o.foeLaunch = s.foeLaunch; if (s.boardAfter) o.boardAfter = s.boardAfter; return o; }),
    foePct: att.stages.map(s => (realtime ? Math.max(1, Math.floor((s.foePct * rtPct(s)) / 100)) : s.foePct)),
    place: att.stages.map((_, i) => {
      const src = plan.place && plan.place[i], o = {};
      if (src && typeof src === 'object') {
        for (const f of force) { const w = src[f.uid]; if (Array.isArray(w)) o[f.uid] = [w[0] | 0, w[1] | 0]; }
        if (Array.isArray(src.flagship)) o.flagship = [src.flagship[0] | 0, src.flagship[1] | 0];
      }
      return o;
    }),
    launch: att.stages.map((_, i) => { const src = plan.launch && plan.launch[i]; return Array.isArray(src) ? uniqIds(src).filter(uid => force.some(f => f.uid === uid)) : []; }),
    airRow: att.stages.map(() => -1), force, ship, retreat: 'never', orders: OR.cleanOrders({}),
    mission: { id: att.id, name: `${AT.ATTACK_KIND_NAME[att.kind]}: ${AT.FACTION_FLAVOR[att.faction]}`, planet: att.after.planet, faction: att.faction, diff: att.diff, tpl: 'attack', kind: 'attack' },
    attack: { kind: att.kind, goal: att.goal },
  };
}

// Fight the pending attack: the server picks the seed and simulates; the client replays the input and checks the hash.
// -> { input, battle, after, report }. report = the mission report's shape (credits 0) plus
//   attack: { ...attackBrief, boarded: true|false|null, nofight: true when nobody could fight aboard }
//   effects: [{ k: 'reward', materiel } | { k: 'materiel', n } | { k: 'bridge', lost: [{ track, from, to }] } |
//             { k: 'prisoner', credits } | { k: 'prototype', item, from } | { k: 'reactor', hullPct, repair } | { k: 'intel', missions, pct }]
export function defendAttack(g, plan, now) {
  const att = g.attack; if (!att) fail('Nothing is attacking the flagship.');
  const input = attackInput(g, att, plan && typeof plan === 'object' ? plan : {}, randomSeed());
  const battle = simulateMap(input), after = aftermath(input, battle), won = battle.result === 'win';
  const xp = won ? att.xp : Math.floor(att.xp / 3), pct = timerPct(g.ship);
  const aboardIdx = input.stages.findIndex(s => s.theater === 'aboard');
  const nofight = aboardIdx >= 0 && !input.force.some(f => THEATERS.aboard.arms.includes(f.solo ? 'hero' : UNIT_BY_ID[f.type].arm));
  const report = { input, hash: battle.hash, result: battle.result, credits: 0, materiel: 0, supportCost: 0, xp, losses: [], heroes: [], drops: [], promoted: null, gear: [], gearLost: [], salvaged: [],
    attack: { ...attackBrief(att), boarded: battle.boarded === undefined ? null : battle.boarded, ...(nofight ? { nofight: true } : {}) }, effects: [] };
  const leaders = new Map(input.force.filter(f => f.members).map(f => [f.uid, unitLeader(unitById(g, f.uid), att.at)]));
  const name = input.mission.name, planet = 'Aboard the ' + g.ship.name;
  const dead = settleForce(g, { input, after, force: input.force, leaders, now, name, planet, won, xp, backAt: (arm) => now + Math.floor((E.RECOVER_MS[arm] * pct) / 100), lootRng: createRng(randomSeed()), lootChance: (p) => p, report });
  g.stats.membersLost += dead;
  // The flagship: damage from the Space Battle (crippled rules if her hull went), then the repair owed since the mission.
  report.flagship = flagshipAfter(g, input, battle, att.patch);
  delete report.flagship.owed;                       // (patch false: crippled by the mission, so nothing was owed)
  const rng = createRng((input.seed ^ 0x5a1e0c0d) >>> 0), fx = report.effects, k = att.kind;
  if (won) { g.materiel += att.materiel; report.materiel = att.materiel; fx.push({ k: 'reward', materiel: att.materiel }); }
  else if (k === 'assault' || k === 'boarding') {
    const n = Math.floor(((g.materiel | 0) * AT.ATTACK_MATERIEL_LOSS_PCT[k]) / 100);
    g.materiel -= n; fx.push({ k: 'materiel', n });
    // The bridge was taken (the boarders got aboard and held it): one upgrade wrecked, unless she was crippled in space already.
    if (k === 'boarding' && battle.boarded && !report.flagship.crippled && battle.stages[aboardIdx] && battle.stages[aboardIdx].result === 'lost' && !battle.stages[aboardIdx].skipped) fx.push({ k: 'bridge', lost: loseUpgrades(g, AT.BRIDGE_LOSS, rng) });
  } else if (att.goal === 'prisoner') {
    const n = Math.floor(((g.credits | 0) * AT.PRISONER_CREDIT_PCT) / 100);
    g.credits -= n; fx.push({ k: 'prisoner', credits: n });
  } else if (att.goal === 'prototype') {
    const pool = [...g.gear.map(it => ({ it, owner: null })), ...g.units.filter(u => UNIT_BY_ID[u.type].arm === 'armor').flatMap(u => kitOf(u).map(it => ({ it, owner: u })))];
    const pick = pool.length ? pool[rng.int(pool.length)] : null;
    if (pick && pick.owner) { for (const sl of GEAR_SLOTS) if (pick.owner.gear[sl] === pick.it) delete pick.owner.gear[sl]; }
    else if (pick) g.gear = g.gear.filter(x => x !== pick.it);
    fx.push({ k: 'prototype', item: pick ? pick.it : null, from: pick && pick.owner ? pick.owner.name : null });
  } else if (att.goal === 'reactor') {
    g.ship.hullPct = Math.min(g.ship.hullPct, AT.REACTOR_HULL_PCT); g.ship.repair = Math.max(g.ship.repair | 0, AT.REACTOR_REPAIR);
    report.flagship.hullPct = g.ship.hullPct; report.flagship.repair = g.ship.repair;
    fx.push({ k: 'reactor', hullPct: g.ship.hullPct, repair: g.ship.repair });
  } else if (att.goal === 'intel') {
    g.intelLeak = Math.max(g.intelLeak | 0, AT.INTEL_MISSIONS); fx.push({ k: 'intel', missions: g.intelLeak, pct: AT.INTEL_PCT });
  }
  g.stats.attacks = (g.stats.attacks | 0) + 1;
  if (won) g.stats.attacksWon = (g.stats.attacksWon | 0) + 1;
  g.log.unshift({ at: now, name, planet: att.after.planet, faction: att.faction, diff: att.diff, result: battle.result, credits: 0, dead, kind: 'attack', ...(input.realtime ? { rt: 1 } : {}) });
  if (g.log.length > E.LOG_MAX) g.log.length = E.LOG_MAX;
  g.attack = null;
  return { input, battle, after, report };
}

// ---------- Promotion: what you have merges into the new hull's formations (docs/SCALE-PLAN.md section 6) ----------
// Named to named, bigger berth: units of one type combine, member by member, until berths are full.
// Named to whole: each unit becomes a whole unit, same head count, average XP, its names kept as the roster.
// Whole to whole, bigger berth: units of one type merge whole (pairs, for squadrons of 6 into wings of 12), XP averaged by head count.
// When two units merge, the higher-XP unit's gear stays on and the other's goes back to the Armory.
// Returns { combined: [{ into, from: [uid...] }], converted: [uid...] } for the promotion summary. Exported for the tests.
export function mergeForHull(g, was) {
  const to = g.ship.hull, out = { combined: [], converted: [] };
  const xp0 = new Map(g.units.map(u => [u, u.members ? avgXp(u.members) : u.xp]));   // XP before anything moved
  const kitXp = new Map(xp0);                                                         // XP of the unit whose gear each one carries
  const absorb = (a, b) => {
    if (xp0.get(b) > kitXp.get(a)) { g.gear.push(...kitOf(a)); a.gear = b.gear; kitXp.set(a, xp0.get(b)); } else g.gear.push(...kitOf(b));
    for (const h of g.heroes) if (h.unit === b.uid) h.unit = g.heroes.some(o => o.unit === a.uid) ? null : a.uid;
    g.units = g.units.filter(x => x !== b);
  };
  for (const arm of ['infantry', 'fighter', 'armor']) {
    const list = g.units.filter(u => armOf(u.type) === arm);
    if (isNamed(was, arm) && !isNamed(to, arm)) {
      for (const u of list) {
        Object.assign(u, { xp: avgXp(u.members), str: u.members.length, out: u.members.filter(m => m.woundedUntil > 0).map(m => m.woundedUntil), roster: u.members.map(m => ({ id: m.id, name: m.name })) });
        delete u.members;
        out.converted.push(u.uid);
      }
      continue;
    }
    for (let i = 0; i < list.length; i++) {
      const a = list[i], size = berthSize(to, a.type), gone = [];
      if (!g.units.includes(a) || size <= berthSize(was, a.type)) continue;
      for (let j = i + 1; j < list.length && strOf(a) < size; j++) {
        const b = list[j]; if (b.type !== a.type || !g.units.includes(b)) continue;
        if (a.members) {
          while (b.members.length && a.members.length < size) a.members.push(b.members.shift());
          if (b.members.length) continue;                    // b keeps the rest, and its gear
        } else {
          if (a.str + b.str > size) continue;
          a.xp = Math.floor((a.xp * a.str + b.xp * b.str) / (a.str + b.str));
          a.str += b.str; a.out.push(...b.out); a.roster.push(...b.roster);
        }
        absorb(a, b); gone.push(b.uid);
      }
      if (gone.length) out.combined.push({ into: a.uid, from: gone });
    }
  }
  // A generated name follows the new formation ("Mithel Element" grows into "Mithel Squadron"); a name the
  // Captain wrote is left alone.
  for (const u of g.units) {
    const def = UNIT_BY_ID[u.type], want = suffixFor(def, berthSize(to, u.type));
    const m = /^(.*) (\S+)$/.exec(u.name || '');
    if (!m || !SUFFIXES.includes(m[2]) || m[2] === want) continue;
    const name = `${m[1]} ${want}`;
    if (!g.units.some(o => o !== u && o.name === name)) u.name = name;
  }
  return out;
}

// ---------- Task forces ----------
// The Quartermaster's pick for a mission (read-only): first the strongest fit unit for every theater, so no stage
// goes unmanned, then the rest in turn by stage and arm (a Ground Assault asks for armor, then infantry), each turn
// taking the strongest unit left of that arm, up to the hull's deployment cap, so one arm cannot crowd out the others
// on a big hull. Strength = fit members x value per head (the type's price) x veterancy.
export function autoPick(g, offer, now) {
  const cap = deployCap(g.ship), theaters = offer.stages.map(s => THEATERS[s.theater].arms), arms = new Set(theaters.flat());
  const score = (u) => { const d = UNIT_BY_ID[u.type]; return (active(u, now) * d.cost * (100 + VET_ATK * vetOf(unitXp(u, now)))) / d.size; };
  const pool = g.units.filter(u => arms.has(armOf(u.type)) && active(u, now) > 0).sort((a, b) => score(b) - score(a));
  const pick = [];
  for (const th of theaters) {
    if (pick.length >= cap || pick.some(u => th.includes(armOf(u.type)))) continue;
    const u = pool.find(x => !pick.includes(x) && th.includes(armOf(x.type)));
    if (u) pick.push(u);
  }
  const turns = theaters.flat().filter(a => a !== 'hero');
  for (let more = true; more && pick.length < cap;) {
    more = false;
    for (const arm of turns) {
      if (pick.length >= cap) break;
      const u = pool.find(x => !pick.includes(x) && armOf(x.type) === arm);
      if (u) { pick.push(u); more = true; }
    }
  }
  return pick.map(u => u.uid);
}

// Save a task force under a name (the same name again replaces it).
export function saveTaskForce(g, name, uids) {
  notUnderAttack(g);
  const units = uniqIds(uids).filter(uid => unitById(g, uid));
  if (!units.length) fail('A task force needs at least one unit.');
  const cap = deployCap(g.ship);
  if (units.length > cap) fail(`A ${HULL_BY_ID[g.ship.hull].short} deploys at most ${cap} units at once.`);
  const n = cleanName(name, 'Task force name', 28);
  const same = g.taskForces.find(t => t.name.toLowerCase() === n.toLowerCase());
  if (same) { same.units = units; return { id: same.id }; }
  if (g.taskForces.length >= E.TASK_FORCE_MAX) fail(`At most ${E.TASK_FORCE_MAX} saved task forces. Delete one first.`);
  const t = { id: 't' + g.nextId++, name: n, units };
  g.taskForces.push(t);
  return { id: t.id };
}

export function deleteTaskForce(g, id) {
  notUnderAttack(g);
  const i = g.taskForces.findIndex(t => t.id === id); if (i < 0) fail('No such task force.');
  g.taskForces.splice(i, 1);
  return {};
}

// ---------- Deep Strike (roguelite) ----------
const runTier = (r) => hullIndex(r.ship.hull);
function runOffers(r) {
  const t = runTier(r), step = r.step, final = step === r.length - 1;
  const base = { tier: t, heroes: r.heroes.length > 0, diff: RN.RUN_DIFF[step], budgetPct: RN.RUN_BUDGET_PCT[Math.min(t, RN.RUN_BUDGET_PCT.length - 1)][step], scale: foeScale(r.ship) };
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
  const hurt = r.units.some(u => strOf(u) < sizeOf(r, u) || (u.out ? u.out.length : u.members.some(m => m.woundedUntil > r.step))) || r.heroes.some(h => h.woundedUntil > r.step);
  for (let tries = 0; tries < 80 && out.length < RN.RUN_SPOILS; tries++) {
    const kind = weighted(rng, RN.SPOILS.map(s => [s.id, s.w]));
    if (kinds.has(kind)) continue;
    let o = null;
    if (kind === 'unit') {
      const arms = ['infantry', 'fighter', 'armor'].filter(a => runFree(r, a)); if (!arms.length) continue;
      const pool = UNITS.filter(u => arms.includes(u.arm) && u.tier <= Math.max(t, 1) && berthSize(r.ship.hull, u.id) > 0);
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
  notUnderAttack(g);
  if (g.run) fail('A Deep Strike is already under way.');
  const past = g.pastShips[shipIndex | 0]; if (!past) fail('Pick one of your retired flagships.');
  if (!runReady(past, now)) fail(`${past.name} is still refitting from her last run.`);
  const t = hullIndex(past.hull), start = RN.RUN_START[Math.min(t, RN.RUN_START.length - 1)];
  const r = {
    from: shipIndex | 0, step: 0, length: RN.RUN_LENGTH, wins: 0, phase: 'mission', spoils: null,
    credits: 0, ship: newShip(past.hull, past.name, now), pastShips: [], needShipName: false, units: [], heroes: [], gear: [], rooms: {}, nextId: 1,
    board: { until: 0, offers: [] }, cards: [], arcs: {}, log: [], memorial: [],
    stats: { missions: 0, wins: 0, losses: 0, withdrawn: 0, membersLost: 0, unitsLost: 0, heroesLost: 0, earned: 0 },
    tags: { seed: randomSeed(), n: {} },             // a run numbers its own people
  };
  const rng = createRng(randomSeed());
  for (const type of start.units) addUnit(r, type, { rng });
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
  notUnderAttack(g);
  const r = g.run; if (!r) fail('No Deep Strike is under way.');
  if (r.phase !== 'mission') fail('Choose your spoils first.');
  const m = runMission(r, plan, r.step, { run: true, map: !!opts.map, realtime: realtimeOn(g) });
  const out = { report: m.report, input: m.input, battle: m.battle };
  if (m.battle.result !== 'win') { out.ended = runFinish(g, 'lost', now); return out; }
  r.wins++; r.step++;
  for (const u of r.units) if (u.out) u.out = u.out.filter(x => x > r.step);
  if (r.step >= r.length) { out.ended = runFinish(g, 'complete', now); return out; }
  r.spoils = rollSpoils(r, createRng(randomSeed())); r.phase = 'spoils'; r.board.offers = [];
  return out;
}

export function runPick(g, index) {
  notUnderAttack(g);
  const r = g.run; if (!r) fail('No Deep Strike is under way.');
  if (r.phase !== 'spoils') fail('There are no spoils to choose.');
  const o = r.spoils[index | 0]; if (!o) fail('Pick one of the spoils on offer.');
  const rng = createRng(randomSeed());
  const drill = (o) => { o.xp = VET_XP[Math.min(VET_XP.length - 1, vetOf(o.xp) + 1)]; };
  if (o.kind === 'unit') addUnit(r, o.type, { vet: o.vet, rng });
  else if (o.kind === 'gear') r.gear.push(...o.items);
  else if (o.kind === 'refit') {
    // Everyone back on duty and every seat filled: green replacements, ranks rolled.
    for (const u of r.units) {
      const size = sizeOf(r, u);
      if (u.members) { for (const m of u.members) m.woundedUntil = 0; while (u.members.length < size) u.members.push(newMember(r, u.type, rollRank(rng), 0)); }
      else { while (u.roster.length < size) u.roster.push({ id: newTag(r, u.type), name: null }); u.str = size; u.out = []; }
    }
    for (const h of r.heroes) h.woundedUntil = 0;
  }
  else if (o.kind === 'hero') r.heroes.push({ uid: 'h' + r.nextId++, id: o.hero, xp: 0, woundedUntil: 0, unit: null, gear: {} });
  else if (o.kind === 'drill') { for (const u of r.units) if (u.members) u.members.forEach(drill); else drill(u); }
  else if (o.kind === 'berth') { r.ship.extra = (r.ship.extra | 0) + 1; r.ship.tracks.turbo++; }
  r.spoils = null; r.phase = 'mission';
  runOffers(r);
  return { picked: o };
}

export function runAbandon(g, now) {
  notUnderAttack(g);
  if (!g.run) fail('No Deep Strike is under way.');
  return { ended: runFinish(g, 'abandoned', now) };
}

// Gear and leaders inside a run use the ordinary rules on the run's own little save.
export const runEquip = (g, item, owner) => { notUnderAttack(g); if (!g.run) fail('No Deep Strike is under way.'); return equip(g.run, item, owner); };
export const runUnequip = (g, owner, slot) => { notUnderAttack(g); if (!g.run) fail('No Deep Strike is under way.'); return unequip(g.run, owner, slot); };
export const runAutoEquip = (g, owner) => { notUnderAttack(g); if (!g.run) fail('No Deep Strike is under way.'); return autoEquip(g.run, owner); };
export const runAssignHero = (g, hero, unit) => { notUnderAttack(g); if (!g.run) fail('No Deep Strike is under way.'); return assignHero(g.run, hero, unit); };

// ---------- Special rooms ----------
export const roomCost = (g, id) => RN.ROOM_COST[(g.rooms && g.rooms[id]) || 0];
export function buildRoom(g, id) {
  notUnderAttack(g);
  const room = RN.ROOM_BY_ID[id]; if (!room) fail('No such room.');
  const lvl = g.rooms[id] || 0;
  if (lvl >= RN.ROOM_MAX) fail(`${room.name} is fully built.`);
  const cost = RN.ROOM_COST[lvl];
  if (g.schematics < cost) fail(`Not enough Prototype Schematics (need ${cost}). They come from Deep Strike.`);
  g.schematics -= cost; g.rooms[id] = lvl + 1;
  return {};
}
