// What each battle order does to win rate, losses and stage length, with a full plausible force.
//   node test/orders-sim.mjs [missions per hull]
import * as R from '../js/game/rules.js';
import { UNIT_BY_ID } from '../js/data/units.js';
import { HULLS, HULL_BY_ID, TRACKS, berths } from '../js/data/hulls.js';
import { THEATERS } from '../js/data/combat.js';
import { DOCTRINES, FIRE_ORDERS, ORBITAL_PLANS, SUPPORTS } from '../js/data/orders.js';
import { stageRounds } from '../js/game/gambits.js';

const N = +process.argv[2] || 300;
const armOf = (u) => UNIT_BY_ID[u.type].arm;
function fresh(t) {
  const now = 1_800_000_000_000, g = R.newGame(now, 'Sim');
  g.credits = 1e9; g.ship.hull = HULLS[t].id;
  for (const k of TRACKS) g.ship.tracks[k.id] = Math.ceil(HULL_BY_ID[g.ship.hull].trackMax / 2);
  const cap = berths(g.ship), used = R.berthsUsed(g);
  const mix = { infantry: ['stormtrooper', 'stormtrooper', 'heavy_weapons', 'scout'], fighter: ['tie_ln', 'tie_interceptor', 'tie_bomber'], armor: ['at_st', 'occupier', 'at_st'] };
  for (const arm of Object.keys(mix)) for (let n = used[arm], i = 0; n < cap[arm]; n++, i++) { const d = UNIT_BY_ID[mix[arm][i % mix[arm].length]]; R.recruit(g, d.tier <= t ? d.id : mix[arm][0]); }
  return { g, now };
}
function run(t, orders, hold) {
  let won = 0, dead = 0, rounds = 0, n = 0;
  for (let k = 0; k < N; k++) {
    const { g, now } = fresh(t);
    let offer = null;
    for (let tries = 0; tries < 30 && !offer; tries++) { R.newOrders(g, now); offer = pick(g); }
    function pick(g) { return g.board.offers.find(o => o.diff >= 3 && o.stages.every(s => s.theater !== 'covert') && (!hold || o.stages.filter(s => THEATERS[s.theater].arms.includes('infantry')).length > 1)); }
    if (!offer) continue;
    const arms = new Set(offer.stages.flatMap(s => THEATERS[s.theater].arms));
    const units = g.units.filter(u => arms.has(armOf(u)));
    const from = {};
    if (hold) { const inf = units.filter(u => armOf(u) === 'infantry'); const lastStage = offer.stages.length - 1; inf.slice(Math.ceil(inf.length / 2)).forEach(u => { from[u.uid] = lastStage; }); }
    let m; try { m = R.runMission(g, { mission: offer.id, units: units.map(u => u.uid), solo: [], retreat: 'never', orders, from }, now); } catch (e) { continue; }
    n++; won += m.battle.result === 'win'; dead += m.report.losses.reduce((a, l) => a + l.dead, 0);
    const r = stageRounds(m.battle); rounds += r.reduce((a, b) => a + b, 0) / r.length;
  }
  return `${String(Math.round(won * 100 / n)).padStart(3)}% won  ${(dead / n).toFixed(1).padStart(5)} dead  ${(rounds / n).toFixed(1)} rounds/stage`;
}
for (let t = 0; t < 4; t++) {
  console.log(`\n${HULLS[t].short}`);
  console.log(`  default              ${run(t, {})}`);
  for (const d of DOCTRINES.slice(1)) console.log(`  ${d.name.padEnd(20)} ${run(t, { doctrine: d.id })}`);
  for (const d of FIRE_ORDERS.slice(1)) console.log(`  ${d.name.padEnd(20)} ${run(t, { fire: d.id })}`);
  for (const d of ORBITAL_PLANS.slice(1)) console.log(`  ${d.name.padEnd(20)} ${run(t, { orbital: d.id })}`);
  for (const d of SUPPORTS.slice(1)) console.log(`  ${d.name.padEnd(20)} ${run(t, { support: d.id })}`);
  console.log(`  multi-stage, all in  ${run(t, {}, false)}   (reference for the next line is its own mission mix)`);
  console.log(`  hold half infantry   ${run(t, {}, true)}`);
}
