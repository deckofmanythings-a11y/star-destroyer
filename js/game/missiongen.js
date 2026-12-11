// Builds a mission (an offer on the board, or a card in your hand) from a seed.
// genMission(seed, { tier, heroes, tpl?, faction?, diff?, planet?, name?, text?, rewardPct?, budgetPct?, gambit?, scale? })   budgetPct scales the enemy (Deep Strike)
//   scale: { space, ground, objective } enemy strength % on the map for the ship it is dealt to (rules.js foeScale); kept on the mission
import { createRng } from '../engine/rng.js';
import { ENEMIES } from '../data/enemies.js';
import { TEMPLATES, TEMPLATE_BY_ID, PLANETS, envOf } from '../data/missions.js';
import { rollGambit } from './gambits.js';
import { TIER_BUDGET, TIER_PAY, TIER_SPACE_PCT, DIFF_PCT, DIFF_WEIGHTS, REWARD_PCT, XP_PCT, COVERT_BUDGET_PCT, MAX_ENEMY_UNITS } from '../data/economy.js';

// Infantry fights every ground-type stage of a mission, so each one is smaller when there are several.
const SHARED_PCT = [100, 100, 66, 52, 44];
const VET_COST_PCT = 30;       // leftover budget buys enemy veterancy at this % of the unit's points per rank

function weighted(rng, rows, weightOf) {
  let total = 0; for (const r of rows) total += weightOf(r);
  let n = rng.int(total);
  for (const r of rows) { n -= weightOf(r); if (n < 0) return r; }
  return rows[rows.length - 1];
}

function fillStage(rng, faction, theater, budget, diff) {
  const pool = ENEMIES.filter(e => e.faction === faction && e.theaters.includes(theater));
  const cheapest = Math.min(...pool.map(e => e.pts));
  const picks = [];
  let left = budget;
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
