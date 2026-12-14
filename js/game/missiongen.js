// Builds a mission (an offer on the board, or a card in your hand) from a seed.
// genMission(seed, { tier, heroes, tpl?, faction?, diff?, planet?, name?, text?, rewardPct?, budgetPct?, gambit?, scale? })   budgetPct scales the enemy (Deep Strike)
//   scale: { space, ground, objective } enemy strength % on the map for the ship it is dealt to (rules.js foeScale); kept on the mission
import { createRng } from '../engine/rng.js';
import { ENEMIES } from '../data/enemies.js';
import { TEMPLATES, TEMPLATE_BY_ID, PLANETS, envOf } from '../data/missions.js';
import { rollGambit } from './gambits.js';
import { TIER_BUDGET, TIER_PAY, TIER_SPACE_PCT, DIFF_PCT, DIFF_WEIGHTS, REWARD_PCT, XP_PCT, COVERT_BUDGET_PCT, MAX_ENEMY_UNITS, materielFor } from '../data/economy.js';
import { ATTACK_CAPITAL_PCT, ATTACK_POOLS, ATTACK_RAID_LEAD, ATTACK_BUDGET_PCT, ATTACK_REWARD_PCT } from '../data/attack.js';

// Infantry fights every ground-type stage of a mission, so each one is smaller when there are several.
const SHARED_PCT = [100, 100, 66, 52, 44];
const VET_COST_PCT = 30;       // leftover budget buys enemy veterancy at this % of the unit's points per rank

function weighted(rng, rows, weightOf) {
  let total = 0; for (const r of rows) total += weightOf(r);
  let n = rng.int(total);
  for (const r of rows) { n -= weightOf(r); if (n < 0) return r; }
  return rows[rows.length - 1];
}

// pool: the enemy types to draw from (default: the faction's for the theater); first: one type picked first if affordable.
function fillStage(rng, faction, theater, budget, diff, only = null, first = null) {
  const pool = only ? ENEMIES.filter(e => only.includes(e.id)) : ENEMIES.filter(e => e.faction === faction && e.theaters.includes(theater));
  const cheapest = Math.min(...pool.map(e => e.pts));
  const picks = [];
  let left = budget;
  if (first) { const e = ENEMIES.find(x => x.id === first); if (e && e.pts <= left) { picks.push({ type: e.id, vet: 0, pts: e.pts }); left -= e.pts; } }
  while (picks.length < MAX_ENEMY_UNITS) {
    let can = pool.filter(e => e.pts <= left);
    if (!can.length) { if (!picks.length) { const e = pool.find(x => x.pts === cheapest); picks.push({ type: e.id, vet: 0, pts: e.pts }); left -= e.pts; } break; }
    // With a big budget and few slots left, skip the small fry.
    const want = Math.floor(left / (MAX_ENEMY_UNITS - picks.length) / 2);
    const big = can.filter(e => e.pts >= want);
    if (big.length) can = big;
    const e = can[rng.int(can.length)];
    picks.push({ type: e.id, vet: 0, pts: e.pts }); left -= e.pts;
  }
  // Spend what is left on veterancy, strongest units first.
  const maxVet = diff >= 4 ? 4 : diff >= 2 ? 2 : 1;
  for (let pass = 0; pass < maxVet; pass++) {
    for (const p of picks.slice().sort((a, b) => b.pts - a.pts)) {
      const cost = Math.max(1, Math.floor((p.pts * VET_COST_PCT) / 100));
      if (p.vet < maxVet && left >= cost) { p.vet++; left -= cost; }
    }
  }
  return { enemies: picks.map(p => ({ type: p.type, vet: p.vet })), spent: budget - Math.max(0, left) };
}

export function genMission(seed, o) {
  const rng = createRng(seed);
  const tier = Math.max(0, Math.min(TIER_BUDGET.length - 1, o.tier | 0));
  const tpl = o.tpl ? TEMPLATE_BY_ID[o.tpl] : weighted(rng, TEMPLATES.filter(t => t.minTier <= tier && (!t.heroOnly || o.heroes)), t => t.w);
  const faction = o.faction || tpl.factions[rng.int(tpl.factions.length)];
  const diff = o.diff || weighted(rng, [1, 2, 3, 4, 5], d => DIFF_WEIGHTS[d]);
  const planet = o.planet || PLANETS[rng.int(PLANETS.length)];
  const shared = tpl.stages.filter(t => t === 'ground' || t === 'objective').length;
  let spent = 0;
  const stages = tpl.stages.map((theater) => {
    let budget = Math.floor((TIER_BUDGET[tier] * DIFF_PCT[diff] * (o.budgetPct || 100)) / 10000);
    if (theater === 'space') budget = Math.floor((budget * TIER_SPACE_PCT[tier]) / 100);
    else if (theater === 'covert') budget = Math.floor((budget * COVERT_BUDGET_PCT) / 100);
    else budget = Math.floor((budget * SHARED_PCT[shared]) / 100);
    const s = fillStage(rng, faction, theater, budget, diff);
    spent += s.spent;
    return { theater, enemies: s.enemies };
  });
  const rewardPct = o.rewardPct || 100, pay = Math.floor((spent * TIER_PAY[tier]) / TIER_BUDGET[tier]);
  const m = {
    tpl: tpl.id, name: o.name || tpl.name, text: o.text || tpl.text, planet, env: envOf(planet), faction, diff, stages, threat: spent,
    credits: Math.max(20, Math.floor((pay * REWARD_PCT[diff] * rewardPct) / 10000)),
    xp: Math.max(5, Math.floor((pay * XP_PCT) / 100)),
  };
  if (o.scale) m.scale = { ...o.scale };
  if (o.gambit) { const gb = rollGambit(rng, m, { heroes: o.heroes, armor: tier >= 1 }); if (gb) m.gambit = gb; }   // rolled last: the mission itself is the same with or without
  return m;
}

// An attack on the flagship (docs/MAP-COMBAT.md section 13): its enemies, threat, reward and XP, from a seed.
// genAttack(seed, { tier, kind: 'assault'|'boarding'|'raid', faction: 'rebels'|'pirates', diff })
//   -> { stages: [{ theater: 'space', enemies: [{ type, vet, hangar? }] }?, { theater: 'aboard', enemies }?], threat, materiel, xp }
// Space: capital ships first (at least one) up to ATTACK_CAPITAL_PCT % of the budget, then fighters with the rest; the
// second half of the fighters (the larger half when odd stays on the map) is marked hangar: they launch from the
// capital ships during the battle. Aboard: the boarding party or the raiders, from data/attack.js ATTACK_POOLS.
export function genAttack(seed, o) {
  const rng = createRng(seed);
  const tier = Math.max(0, Math.min(TIER_BUDGET.length - 1, o.tier | 0)), diff = o.diff || 3, base = Math.floor((TIER_BUDGET[tier] * DIFF_PCT[diff]) / 100);
  const stages = [];
  let spent = 0;
  if (o.kind === 'assault' || o.kind === 'boarding') {
    const budget = Math.floor((Math.floor((base * TIER_SPACE_PCT[tier]) / 100) * ATTACK_BUDGET_PCT.space) / 100);
    const space = ENEMIES.filter(e => e.faction === o.faction && e.theaters.includes('space'));
    const caps = space.filter(e => e.arm === 'capital'), ftrs = space.filter(e => e.arm === 'fighter');
    const capBudget = Math.max(Math.min(...caps.map(e => e.pts)), Math.floor((budget * ATTACK_CAPITAL_PCT) / 100));
    const a = fillStage(rng, o.faction, 'space', capBudget, diff, caps.map(e => e.id));
    const b = fillStage(rng, o.faction, 'space', Math.max(Math.min(...ftrs.map(e => e.pts)), budget - a.spent), diff, ftrs.map(e => e.id));
    const keep = Math.ceil(b.enemies.length / 2);
    stages.push({ theater: 'space', enemies: [...a.enemies, ...b.enemies.map((e, k) => (k < keep ? e : { ...e, hangar: true }))] });
    spent += a.spent + b.spent;
  }
  if (o.kind === 'boarding' || o.kind === 'raid') {
    const pool = ATTACK_POOLS[o.faction][o.kind], budget = Math.floor((base * ATTACK_BUDGET_PCT[o.kind]) / 100);
    const s = fillStage(rng, o.faction, 'aboard', budget, diff, pool, o.kind === 'raid' ? ATTACK_RAID_LEAD[o.faction] : null);
    stages.push({ theater: 'aboard', enemies: s.enemies });
    spent += s.spent;
  }
  const pay = Math.floor((spent * TIER_PAY[tier]) / TIER_BUDGET[tier]);
  return { stages, threat: spent, materiel: Math.max(10, materielFor(Math.floor((Math.floor((pay * REWARD_PCT[diff]) / 100) * ATTACK_REWARD_PCT) / 100))), xp: Math.max(5, Math.floor((pay * XP_PCT) / 100)) };
}
