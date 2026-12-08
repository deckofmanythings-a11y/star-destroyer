// What is a good plan worth on the map? For each mission a simulated Captain searches for a plan
// (stances and placement) on some seeds, and the best one found is then scored on seeds it has not
// seen, against the default plan (automatic placement, every unit on its default stance) and against
// the average random plan. The gap between "found" and "default" is what planning is worth; the gap
// between "default" and "random" is what a careless plan costs.
//   node test/plan-sim.mjs [missions per cell] [difficulties, e.g. 34] [candidates]
import * as R from '../js/game/rules.js';
import * as H from '../js/data/hulls.js';
import { simulateMap } from '../js/engine/battle-map.js';
import { aftermath } from '../js/engine/aftermath.js';
import { UNIT_BY_ID } from '../js/data/units.js';
import { THEATERS } from '../js/data/combat.js';
import { genMission } from '../js/game/missiongen.js';
import { createRng } from '../js/engine/rng.js';
import { MAP_BY_ID, deployCols } from '../js/data/maps.js';
import { mapStat } from '../js/data/mapstats.js';

const N = +process.argv[2] || 40, DIFFS = String(process.argv[3] || '3').split('').map(Number), K = +process.argv[4] || 24;
const TRAIN = 8, TEST = 12;
const MIX = { infantry: ['stormtrooper', 'stormtrooper', 'heavy_weapons', 'scout'], fighter: ['tie_ln', 'tie_interceptor', 'tie_bomber'], armor: ['at_st', 'occupier', 'at_st'] };
const armOf = (u) => UNIT_BY_ID[u.type].arm;
function fresh(t) {
  const now = 1_800_000_000_000, g = R.newGame(now, 'Sim');
  g.credits = 1e9; g.ship.hull = H.HULLS[t].id;
  for (const k of H.TRACKS) g.ship.tracks[k.id] = process.env.UP === 'half' ? Math.ceil(H.trackMaxOf(g.ship.hull, k.id) / 2) : 0;   // bare by default: that is where difficulty 3 is contested
  const cap = H.berths(g.ship), used = R.berthsUsed(g);
  for (const arm of Object.keys(MIX)) for (let n = used[arm], i = 0; n < cap[arm]; n++, i++) { const d = UNIT_BY_ID[MIX[arm][i % MIX[arm].length]]; R.recruit(g, d.tier <= t ? d.id : MIX[arm][0]); }
  return { g, now };
}
const STANCES = ['advance', 'assault', 'hold', 'overwatch', 'flank_l', 'flank_r'];
// A random plan: most units keep their default; some get another stance, some a chosen tile.
function randomPlan(rng, input) {
  const force = input.force.map(f => (rng.roll(45) && mapStat(UNIT_BY_ID[f.type]).move > 0 ? { ...f, stance: rng.pick(STANCES) } : { ...f, stance: undefined }));
  const place = input.stages.map((st) => {
    const map = MAP_BY_ID[st.map.id], W = map.rows[0].length, Hh = map.rows.length, o = {};
    for (const f of input.force) if (rng.roll(40)) o[f.uid] = [rng.int(deployCols(W)), rng.int(Hh)];
    return o;
  });
  return { force, place };
}
const withPlan = (input, p, seed) => ({ ...input, seed, force: p.force, place: p.place });
function score(input, p, seeds) {
  let win = 0, dead = 0;
  for (const s of seeds) { const inp = withPlan(input, p, s), b = simulateMap(inp); win += b.result === 'win'; dead += aftermath(inp, b).units.reduce((n, u) => n + u.dead, 0); }
  return { win, dead };
}
function cell(t, diff) {
  let n = 0, def = 0, found = 0, rand = 0, defDead = 0, foundDead = 0, seed = 5000 * (t + 1) + diff * 131;
  const liked = {};
  for (let tries = 0; n < N && tries < N * 30; tries++) {
    const m = genMission(seed++, { tier: t, heroes: false, diff });
    if (m.stages.some(s => s.theater === 'covert')) continue;
    const { g, now } = fresh(t);
    g.board.offers.push({ id: 'x', ...m });
    const arms = new Set(m.stages.flatMap(x => THEATERS[x.theater].arms));
    let input;
    try { input = R.runMission(g, { mission: 'x', units: g.units.filter(u => arms.has(armOf(u))).map(u => u.uid), solo: [], retreat: 'never' }, now, { map: true }).report.input; } catch (e) { continue; }
    n++;
    const rng = createRng(seed * 31 + 7);
    const train = Array.from({ length: TRAIN }, (_, i) => 1000 + i), test = Array.from({ length: TEST }, (_, i) => 9000 + i);
    const base = { force: input.force.map(f => ({ ...f, stance: undefined })), place: input.stages.map(() => ({})) };
    let best = base, bs = score(input, base, train), rsum = 0;
    for (let k = 0; k < K; k++) {
      const p = randomPlan(rng, input), sc = score(input, p, train);
      rsum += sc.win;
      if (sc.win > bs.win || (sc.win === bs.win && sc.dead < bs.dead)) { best = p; bs = sc; }
    }
    // Then improve it one unit at a time: try each stance for each unit, keep what helps.
    const better = (x, y) => x.win > y.win || (x.win === y.win && x.dead < y.dead);
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < best.force.length; i++) {
      if (mapStat(UNIT_BY_ID[best.force[i].type]).move === 0) continue;
      for (const st of STANCES) {
        if (best.force[i].stance === st) continue;
        const p = { force: best.force.map((f, j) => (j === i ? { ...f, stance: st } : f)), place: best.place }, sc = score(input, p, train);
        if (better(sc, bs)) { best = p; bs = sc; }
      }
    }
    const a = score(input, base, test), b = score(input, best, test);
    def += a.win; found += b.win; defDead += a.dead; foundDead += b.dead; rand += rsum * TEST / (K * TRAIN);
    for (const f of best.force) if (f.stance) { const k = f.type + ':' + f.stance; liked[k] = (liked[k] || 0) + 1; }
  }
  const pc = (x) => Math.round(x * 100 / (n * TEST));
  const top = Object.entries(liked).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([k, v]) => `${k} ${v}`).join(', ');
  return `default ${String(pc(def)).padStart(3)}%  found ${String(pc(found)).padStart(3)}%  (${pc(found) - pc(def) >= 0 ? '+' : ''}${pc(found) - pc(def)})  random ${String(pc(rand)).padStart(3)}%   dead ${(defDead / (n * TEST)).toFixed(1)} -> ${(foundDead / (n * TEST)).toFixed(1)}   best plans use: ${top}`;
}
for (let t = 0; t < 4; t++) if (!process.env.HULL || +process.env.HULL === t) for (const d of DIFFS) console.log(`${H.HULLS[t].short.padEnd(10)} diff ${d}  ${cell(t, d)}`);
