// Every rule that changes a save. The fleet-api Edge Function runs these (server-authoritative);
// the browser imports the same file only for its read-only helpers. Throw GameError for anything
// the player should be told.
//
// save = {
//   v, credits,
//   ship: { hull, name, tracks: { barracks, hangar, bay, bridge, turbo, medbay }, at }, pastShips: [{ hull, name, from, to }],
//   needShipName,                  true after a promotion until the new flagship is named
//   units:  [{ uid, type, name, xp, str, out: [ms...] }]     str = members on the roll; out = return times of those recovering / in transit
//   heroes: [{ uid, id, xp, woundedUntil, unit }]            unit = uid of the unit they lead, or null
//   board: { until, offers: [mission] }, cards: [mission],   mission = genMission() + { id, kind?, arc?, step? }
//   arcs: { [arcId]: { step, done } }, log: [...], memorial: [...], stats: {...}, nextId,
// }
import { createRng, randomSeed } from '../engine/rng.js';
import { simulate } from '../engine/battle.js';
import { aftermath } from '../engine/aftermath.js';
import { genMission } from './missiongen.js';
import { ENGINE_VERSION, SAVE_VERSION } from '../data/version.js';
import { UNITS, UNIT_BY_ID, NAMES } from '../data/units.js';
import { HEROES, HERO_BY_ID, HERO_RARITY } from '../data/heroes.js';
import { HULLS, HULL_BY_ID, hullIndex, TRACKS, TRACK_BY_ID, trackCost, berths, boardSize, timerPct, allTracksMaxed } from '../data/hulls.js';
import { THEATRES, RETREAT, VET_XP, vetOf } from '../data/combat.js';
import { ARCS, ARC_BY_ID } from '../data/missions.js';
import * as E from '../data/economy.js';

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
  const n = { infantry: 0, fighter: 0, armour: 0, hero: g.heroes.length };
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
  const u = { uid: 'u' + g.nextId++, type, name: unitName(g, def), xp: VET_XP[vet] || 0, str: def.size, out: [] };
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
  for (let i = 0; i < n; i++) addMission(g, g.board.offers, genMission(randomSeed(), { tier: tier(g), heroes: g.heroes.length > 0 }));
}

export function newGame(now, shipName) {
  const g = {
    v: SAVE_VERSION, credits: E.START_CREDITS, ship: newShip('raider', cleanName(shipName, 'Ship name', 28), now), pastShips: [], needShipName: false,
    units: [], heroes: [], nextId: 1, board: { until: 0, offers: [] }, cards: [], arcs: {}, log: [], memorial: [],
    stats: { missions: 0, wins: 0, losses: 0, withdrawn: 0, membersLost: 0, unitsLost: 0, heroesLost: 0, earned: 0 },
  };
  for (const t of E.START_UNITS) addUnit(g, t);
  dealBoard(g, now);
  return g;
}

export function migrate(g) { return g; }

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
  const at = now + Math.floor((E.REINFORCE_MS * timerPct(g.ship)) / 100);
  for (let i = 0; i < missing; i++) u.out.push(at);
  u.str = def.size;
  return {};
}

export function dismiss(g, uid) {
  const u = unitById(g, uid); if (!u) fail('No such unit.');
  g.credits += dismissRefund(u);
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

// ---------- Flagship ----------
export function upgrade(g, trackId) {
  if (g.needShipName) fail('Name your new flagship first.');
  const t = TRACK_BY_ID[trackId]; if (!t) fail('No such system.');
  const lvl = g.ship.tracks[t.id];
  if (lvl >= HULL_BY_ID[g.ship.hull].trackMax) fail(`${t.name} is at this hull's limit.`);
  pay(g, trackCost(g.ship.hull, lvl));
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
  const m = genMission(randomSeed(), { tier: tier(g), heroes: g.heroes.length > 0, rewardPct: E.CARD_REWARD_PCT });
  return addMission(g, g.cards, m, { kind: 'special' });
}
function arcCard(g, arcId, step) {
  const arc = ARC_BY_ID[arcId], c = arc.chapters[step];
  const m = genMission(randomSeed(), { tier: tier(g), heroes: true, tpl: c.tpl, faction: arc.faction, diff: c.diff, planet: c.planet, name: c.name, text: c.text, rewardPct: 150 });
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
    const h = { uid: 'h' + g.nextId++, id: def.id, xp: 0, woundedUntil: 0, unit: null };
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

export function runMission(g, plan, now) {
  if (g.needShipName) fail('Name your new flagship first.');
  const id = String(plan.mission || '');
  let offer = g.board.offers.find(o => o.id === id), fromCards = false;
  if (!offer) { offer = g.cards.find(o => o.id === id); fromCards = !!offer; }
  if (!offer) fail('That mission is no longer available.');
  const retreat = RETREAT[plan.retreat] ? plan.retreat : 'never';
  const uids = uniqIds(plan.units), solo = uniqIds(plan.solo);
  const arms = new Set(offer.stages.flatMap(s => THEATRES[s.theatre].arms));

  const force = [];
  for (const uid of uids) {
    const u = unitById(g, uid); if (!u) fail('One of those units no longer exists.');
    const def = UNIT_BY_ID[u.type];
    if (!arms.has(def.arm)) fail(`${u.name} has no theatre to fight in on this mission.`);
    const alive = active(u, now);
    if (alive < 1) fail(`${u.name} has nobody fit for duty.`);
    const h = leaderOf(g, uid);
    force.push({ uid, type: u.type, name: u.name, alive, vet: vetOf(u.xp), hero: h && h.woundedUntil <= now ? { id: h.id, lvl: vetOf(h.xp) } : null });
  }
  for (const huid of solo) {
    const h = heroByUid(g, huid); if (!h) fail('One of those officers is no longer aboard.');
    const def = HERO_BY_ID[h.id];
    if (!arms.has('hero')) fail(`${def.name} has no theatre to fight in on this mission.`);
    if (h.woundedUntil > now) fail(`${def.name} is still in the medbay.`);
    if (h.unit && uids.includes(h.unit)) fail(`${def.name} is leading a unit on this mission. Relieve them to send them alone.`);
    force.push({ uid: h.uid, solo: h.id, name: def.name, alive: 1, vet: vetOf(h.xp) });
  }
  if (!force.length) fail('Commit at least one unit.');
  const sent = new Set(force.map(f => (f.solo ? 'hero' : UNIT_BY_ID[f.type].arm)));
  offer.stages.forEach((s, i) => {
    const th = THEATRES[s.theatre];
    if (th.arms.some(a => sent.has(a))) return;
    if (s.theatre === 'space' && i < offer.stages.length - 1) return;      // you may concede the sky and land under fire
    fail(`You need ${th.arms.map(a => ({ infantry: 'infantry', fighter: 'starfighters', armour: 'armour', hero: 'a hero going alone' }[a])).join(' or ')} for the ${th.name}.`);
  });

  const input = {
    engineVersion: ENGINE_VERSION, seed: randomSeed(), stages: offer.stages, force, ship: { turbo: g.ship.tracks.turbo }, retreat,
    mission: { id: offer.id, name: offer.name, planet: offer.planet, faction: offer.faction, diff: offer.diff, tpl: offer.tpl, kind: offer.kind || null },
  };
  const battle = simulate(input);
  const after = aftermath(input, battle);
  const won = battle.result === 'win';
  const pct = timerPct(g.ship);
  const xp = won ? offer.xp : Math.floor(offer.xp / 3);
  const report = { input, hash: battle.hash, result: battle.result, credits: 0, xp, losses: [], heroes: [], drops: [], promoted: null };
  const mem = (e) => { g.memorial.unshift({ at: now, mission: offer.name, planet: offer.planet, ...e }); if (g.memorial.length > E.MEMORIAL_MAX) g.memorial.length = E.MEMORIAL_MAX; };

  let dead = 0;
  after.units.forEach((a, i) => {
    const f = force[i]; if (f.solo) return;
    const u = unitById(g, f.uid), def = UNIT_BY_ID[u.type];
    u.str -= a.dead; dead += a.dead;
    const back = now + Math.floor((E.RECOVER_MS[def.arm] * pct) / 100);
    for (let n = 0; n < a.out; n++) u.out.push(back);
    const destroyed = u.str <= 0;
    if (destroyed) {
      g.units = g.units.filter(x => x !== u);
      for (const h of g.heroes) if (h.unit === u.uid) h.unit = null;
      g.stats.unitsLost++;
      mem({ kind: 'unit', name: u.name, type: u.type, vet: vetOf(u.xp) });
    } else u.xp += xp;
    if (a.dead || a.out) report.losses.push({ uid: u.uid, name: u.name, type: u.type, dead: a.dead, out: a.out, destroyed });
  });
  for (const hf of after.heroes) {
    const h = g.heroes.find(x => x.id === hf.id); if (!h) continue;
    if (hf.fate === 'kia') {
      g.heroes = g.heroes.filter(x => x !== h);
      g.stats.heroesLost++;
      mem({ kind: 'hero', name: HERO_BY_ID[h.id].name, hero: h.id, vet: vetOf(h.xp) });
    } else {
      h.xp += xp;
      if (hf.fate === 'wounded') h.woundedUntil = now + Math.floor((E.RECOVER_MS.hero * pct) / 100);
    }
    report.heroes.push({ id: hf.id, fate: hf.fate });
  }
  g.stats.membersLost += dead;
  g.stats.missions++;
  g.stats[won ? 'wins' : battle.result === 'withdrawn' ? 'withdrawn' : 'losses']++;

  if (!fromCards) g.board.offers = g.board.offers.filter(o => o !== offer);      // a board mission is gone once attempted
  if (won) {
    g.credits += offer.credits; g.stats.earned += offer.credits; report.credits = offer.credits;
    if (fromCards) g.cards = g.cards.filter(o => o !== offer);                   // a card stays in hand until it is won
    const rng = createRng(randomSeed());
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
      if (rng.roll(E.CARD_DROP_PCT[offer.diff])) { const c = specialCard(g); report.drops.push({ kind: 'special', id: c.id, name: c.name }); }
      if (rng.roll(E.ARC_DROP_PCT)) { const c = startArc(g, rng); if (c) report.drops.push({ kind: 'arc', id: c.id, name: c.name, arc: ARC_BY_ID[c.arc].name }); }
    }
  }
  g.log.unshift({ at: now, name: offer.name, planet: offer.planet, faction: offer.faction, diff: offer.diff, result: battle.result, credits: report.credits, dead, kind: offer.kind || null });
  if (g.log.length > E.LOG_MAX) g.log.length = E.LOG_MAX;
  return { input, battle, after, report };
}
