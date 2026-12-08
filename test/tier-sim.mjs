// How hard the mission board is for each flagship: win rate and permanent losses by difficulty,
// with every berth filled, at no upgrades, half upgrades and full upgrades. Space-only missions are shown apart
// because hangar berths differ most between hulls.
//   node test/tier-sim.mjs [missions per cell]
import * as R from '../js/game/rules.js';
if (process.env.SD_MAP) R.SIM.map = true;      // SD_MAP=1: fight every mission on the map engine
import * as H from '../js/data/hulls.js';
import { UNIT_BY_ID } from '../js/data/units.js';
import { THEATERS } from '../js/data/combat.js';
import { genMission } from '../js/game/missiongen.js';

const N = +process.argv[2] || 150;   // (map-fit.mjs imports cell() and passes its own count the same way)
const pct = (x) => +x.slice(0, 3);
const maxOf = (hull, id) => (H.trackMaxOf ? H.trackMaxOf(hull.id, id) : hull.trackMax);
const armOf = (u) => UNIT_BY_ID[u.type].arm;
const MIX = { infantry: ['stormtrooper', 'stormtrooper', 'heavy_weapons', 'scout'], fighter: ['tie_ln', 'tie_interceptor', 'tie_bomber'], armor: ['at_st', 'occupier', 'at_st'] };
function fresh(t, full) {
  const now = 1_800_000_000_000, g = R.newGame(now, 'Sim');
  g.credits = 1e9; g.ship.hull = H.HULLS[t].id;
  for (const k of H.TRACKS) g.ship.tracks[k.id] = full === 1 ? maxOf(H.HULLS[t], k.id) : full ? Math.ceil(maxOf(H.HULLS[t], k.id) / 2) : 0;
  const cap = H.berths(g.ship), used = R.berthsUsed(g);
  for (const arm of Object.keys(MIX)) for (let n = used[arm], i = 0; n < cap[arm]; n++, i++) { const d = UNIT_BY_ID[MIX[arm][i % MIX[arm].length]]; R.recruit(g, d.tier <= t ? d.id : MIX[arm][0]); }
  return { g, now };
}
function cell(t, full, diff, kind) {
  let n = 0, won = 0, dead = 0, pay = 0, seed = 1000 * (t + 1) + diff * 77;
  for (let tries = 0; n < N && tries < N * 40; tries++) {
    const m = genMission(seed++, { tier: t, heroes: false, diff });
    const th = m.stages.map(s => s.theater);
    if (th.includes('covert')) continue;
    const spaceOnly = th.every(x => x === 'space');
    if (((kind.k || kind) === 'space') !== spaceOnly) continue;
    const { g, now } = fresh(t, full);
    g.board.offers.push({ id: 'x', ...m });
    const arms = new Set(th.flatMap(x => THEATERS[x].arms));
    const r = R.runMission(g, { mission: 'x', units: g.units.filter(u => arms.has(armOf(u))).map(u => u.uid), solo: [], retreat: 'never' }, now);
    n++; won += r.battle.result === 'win'; dead += r.report.losses.reduce((a, l) => a + l.dead, 0); pay += m.credits;
  }
  if (kind.raw) return n ? Math.round(won * 100 / n) : -1;
  return n ? `${String(Math.round(won * 100 / n)).padStart(3)}%/${(dead / n).toFixed(0).padStart(3)}d` : '   -   ';
}
export { cell };
if (process.argv[1] && process.argv[1].endsWith('tier-sim.mjs')) for (let t = 0; t < H.HULLS.length; t++) {
  const cap0 = H.berths({ hull: H.HULLS[t].id, tracks: Object.fromEntries(H.TRACKS.map(k => [k.id, 0])) }), cap1 = H.berths({ hull: H.HULLS[t].id, tracks: Object.fromEntries(H.TRACKS.map(k => [k.id, maxOf(H.HULLS[t], k.id)])) });
  console.log(`\n${H.HULLS[t].short}  berths ${Object.values(cap0).join('/')} -> ${Object.values(cap1).join('/')}      (win% / permanent losses, difficulty 1..5)`);
  for (const full of [0, 0.5, 1]) for (const kind of ['space', 'other']) console.log(`  ${full === 1 ? 'maxed' : full ? 'half ' : 'bare '} ${kind.padEnd(6)} ${[1, 2, 3, 4, 5].map(d => cell(t, full, d, kind)).join('  ')}`);
}
