// Gambits: an optional bet attached to some missions. A Gambit is a checklist of one to three
// objectives. The Captain chooses on the deploy screen whether to try for it.
//   Taken and every objective met on a WON mission: the mission pays a large bonus and a guaranteed item.
//   Taken and anything missed: the mission pays no credits and no materiel at all (experience is kept).
//   Not taken: the mission is an ordinary one.
// gambit = { name, objs: [{ id, n? }] }   (stored on the mission offer)
import { UNIT_BY_ID } from '../data/units.js';
import { GAMBIT_PCT } from '../data/economy.js';
import { MAP_FOE_COUNT_PCT, MAP_CLASS } from '../data/mapstats.js';
import { mapClassFor } from '../data/maps.js';

const armOf = (f) => (f.solo ? 'hero' : UNIT_BY_ID[f.type].arm);
const midSpace = (m) => m.stages.some((s, i) => s.theater === 'space' && i < m.stages.length - 1);
const has = (m, theater) => m.stages.some(s => s.theater === theater);
const mostEnemies = (m) => Math.max(...m.stages.map(s => s.enemies.length));
// An officer can only take the field where heroes fight: every theater except a Space Battle.
const heroStage = (m) => m.stages.some(s => s.theater !== 'space');
const allCovert = (m) => m.stages.every(s => s.theater === 'covert');
const allEnemies = (m) => m.stages.reduce((n, s) => n + s.enemies.length, 0);

// Each objective:
//   fits(m, o)   can this mission carry it? o = { heroes: the Captain has officers, armor: the flagship can carry armor }
//   limit        true = only restricts what you send. A Gambit never consists of limits alone.
//   make(m)      its parameter, if any
//   text(obj)    one line for the checklist
//   pre(obj, force, m)   true/false when the committed force alone already decides it; undefined = decided in battle
//   met(obj, x)  x = { force, battle, after, rounds: [rounds fought per stage] }
// force entries are the mission input's: { type } | { solo }, with .hero when an officer leads the unit.
export const OBJECTIVES = {
  swift: {
    name: 'Lightning Strike', fits: (m) => !has(m, 'covert'), not: ['no_air'],   // you cannot win every stage and concede the sky
    make: (m) => 1 + Math.ceil((mostEnemies(m) * 3) / 4),
    text: (o) => `Win every stage within ${o.n} rounds`,       // (a map battle counts turns; the planner says so)
    met: (o, x) => x.battle.result === 'win' && x.rounds.every(r => r <= o.n),
  },
  lean: {
    name: 'Surgical Force', limit: true, fits: (m) => !has(m, 'covert') && mostEnemies(m) >= 2,
    make: (m) => Math.max(2, mostEnemies(m) + m.stages.length - 1),
    text: (o) => `Commit no more than ${o.n} units (an officer going alone counts as one)`,
    pre: (o, force) => force.length <= o.n,
    met: (o, x) => x.force.length <= o.n,
  },
  no_dead: {
    name: 'No One Left Behind', fits: () => true,
    make: (m) => Math.floor(allEnemies(m) / 4),
    text: (o) => (o.n ? `Lose no more than ${o.n} for good, and no officer` : 'Lose nobody for good'),
    met: (o, x) => x.after.units.reduce((n, u) => n + u.dead, 0) <= o.n && x.after.heroes.every(h => h.fate !== 'kia'),
  },
  intact: {
    name: 'Parade Order', fits: (m) => !has(m, 'covert'),
    make: () => 80,
    text: (o) => `Finish with at least ${o.n}% of the committed force still standing`,
    met: (o, x) => { let a = 0, b = 0; x.battle.units.forEach(u => { a += u.alive; b += u.start; }); return a * 100 >= b * o.n; },
  },
  sky: {
    name: 'Air Supremacy', fits: midSpace, not: ['no_air'],
    text: () => 'Win the Space Battle',
    pre: (o, force) => (force.some(f => armOf(f) === 'fighter') ? undefined : false),
    met: (o, x) => x.battle.stages.every(s => s.theater !== 'space' || s.result === 'won'),
  },
  no_air: {
    name: 'Under Their Guns', limit: true, fits: midSpace, not: ['sky', 'swift'],
    text: () => 'Send no starfighters: concede the sky and land under fire',
    pre: (o, force) => !force.some(f => armOf(f) === 'fighter'),
    met: (o, x) => !x.force.some(f => armOf(f) === 'fighter'),
  },
  no_armor: {
    name: 'Light Footprint', limit: true, fits: (m, o) => has(m, 'ground') && !!o.armor,
    text: () => 'Send no armor',
    pre: (o, force) => !force.some(f => armOf(f) === 'armor'),
    met: (o, x) => !x.force.some(f => armOf(f) === 'armor'),
  },
  officer: {
    // Not on a space-only mission (no officer can go) nor an all-covert one (only officers can: it would just repeat No One Left Behind).
    name: 'Lead From the Front', fits: (m, o) => !!o.heroes && heroStage(m) && !allCovert(m),
    text: () => 'Send an officer, leading a unit or alone, and lose no officer',
    pre: (o, force) => (force.some(f => f.solo || f.hero) ? undefined : false),
    met: (o, x) => x.after.heroes.length > 0 && x.after.heroes.every(h => h.fate !== 'kia'),
  },
};
// Two objectives that cannot both be met in one mission.
const clash = (a, b) => (OBJECTIVES[a].not || []).includes(b) || (OBJECTIVES[b].not || []).includes(a);
const COUNT_W = [[1, 45], [2, 35], [3, 20]];

// Roll the Gambit for a new mission, or null. Uses the mission's own rng stream.
export function rollGambit(rng, m, o = {}) {
  if (!rng.roll(GAMBIT_PCT[m.diff] || 0)) return null;
  let n = rng.int(100), want = 1;
  for (const [k, w] of COUNT_W) { n -= w; if (n < 0) { want = k; break; } }
  const pool = Object.keys(OBJECTIVES).filter(id => OBJECTIVES[id].fits(m, o));
  const objs = [];
  while (objs.length < want && pool.length) {
    const id = pool.splice(rng.int(pool.length), 1)[0], def = OBJECTIVES[id];
    if (objs.some(x => clash(id, x.id))) continue;
    objs.push(def.make ? { id, n: def.make(m) } : { id });
  }
  // Limits alone would be free money: there must be something to achieve in the battle.
  if (objs.length && objs.every(x => OBJECTIVES[x.id].limit)) {
    const more = Object.keys(OBJECTIVES).filter(id => !OBJECTIVES[id].limit && OBJECTIVES[id].fits(m, o) && !objs.some(x => clash(id, x.id)));
    if (!more.length) return null;
    const id = more[rng.int(more.length)], def = OBJECTIVES[id];
    objs.push(def.make ? { id, n: def.make(m) } : { id });
  }
  if (!objs.length) return null;
  return { name: OBJECTIVES[objs[0].id].name, objs };
}

export const objectiveText = (obj) => OBJECTIVES[obj.id].text(obj);
// Before launch: what the committed force already settles. -> [{ id, text, ok: true | false | undefined }]
export const preview = (gambit, force, m) => gambit.objs.map(obj => { const d = OBJECTIVES[obj.id]; return { id: obj.id, text: d.text(obj), ok: d.pre ? d.pre(obj, force, m) : undefined }; });

// Rounds fought in each stage, from the battle's events.
export function stageRounds(battle) {
  const out = []; let cur = 0;
  for (const e of battle.events) { if (e.t === 'stage') cur = 0; else if (e.t === 'round' || e.t === 'turn') cur = e.n; else if (e.t === 'stageEnd') out.push(cur); }
  return out;
}
// After the battle. -> { checks: [{ id, text, ok }], ok }   ok = every objective met AND the mission won
export function judge(gambit, force, battle, after) {
  const x = { force, battle, after, rounds: stageRounds(battle) };
  const checks = gambit.objs.map(obj => { const d = OBJECTIVES[obj.id]; return { id: obj.id, text: d.text(obj), ok: !!d.met(obj, x) }; });
  return { checks, ok: battle.result === 'win' && checks.every(c => c.ok) };
}

// The same Gambit as it reads on a map battle (docs/MAP-COMBAT.md). Missions are still generated with
// lane numbers; a map stage takes more turns than a lane stage took rounds, and a Ground Assault
// brings more enemy units, so the two numeric limits are restated. tier = the flagship (0 Raider ..).
// Map engine 9 fights on larger maps by the flagship's size class, where a stage runs a little longer still:
// Lightning Strike allows MAP_CLASS[class].swift more turns on top (data/mapstats.js).
export const MAP_SWIFT_ADD = 5;
export function gambitForMap(gambit, m, tier) {
  if (!gambit) return gambit;
  const more = m.stages.some(s => s.theater === 'ground') ? (MAP_FOE_COUNT_PCT.ground[tier] || 100) : 100;
  return { ...gambit, objs: gambit.objs.map(o => (o.id === 'swift' ? { ...o, n: o.n + MAP_SWIFT_ADD + (MAP_CLASS[mapClassFor(tier)].swift || 0) } : o.id === 'lean' ? { ...o, n: Math.ceil((o.n * more) / 100) + Math.min(1, tier) } : o)) };
}

// A stored Gambit checked against today's rules: objectives that no longer fit the mission, or that
// clash with an earlier one, are dropped. -> the Gambit (possibly shorter), or null if nothing worth betting on is left.
export function repair(gambit, m) {
  const objs = [];
  for (const x of gambit.objs || []) {
    const def = OBJECTIVES[x.id];
    if (def && def.fits(m, { heroes: true, armor: true }) && !objs.some(y => clash(x.id, y.id))) objs.push(x);
  }
  if (!objs.length || objs.every(x => OBJECTIVES[x.id].limit)) return null;
  return objs.length === gambit.objs.length ? gambit : { name: OBJECTIVES[objs[0].id].name, objs };
}
