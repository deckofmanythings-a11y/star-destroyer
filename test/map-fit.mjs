// Fits data/mapstats.js MAP_FOE_PCT: for each theater and flagship, the enemy strength at which a ship
// with nothing upgraded, on the default plan, wins TARGET% of single-stage difficulty-3 missions on the map.
//   node test/map-fit.mjs [missions per try] [target %] [theaters, e.g. ground,objective]
import * as R from '../js/game/rules.js';
import * as H from '../js/data/hulls.js';
import { MAP_FOE_PCT } from '../js/data/mapstats.js';
import { UNIT_BY_ID } from '../js/data/units.js';
import { THEATERS } from '../js/data/combat.js';
import { genMission } from '../js/game/missiongen.js';

const N = +process.argv[2] || 150, TARGET = +process.argv[3] || 77, WHICH = (process.argv[4] || 'space,ground,objective').split(',');
const TPL = { space: 'intercept', ground: 'uprising', objective: 'sweep' };
const MIX = { infantry: ['stormtrooper', 'stormtrooper', 'heavy_weapons', 'scout'], fighter: ['tie_ln', 'tie_interceptor', 'tie_bomber'], armor: ['at_st', 'occupier', 'at_st'] };
function fresh(t) {
  const now = 1_800_000_000_000, g = R.newGame(now, 'Sim');
  g.credits = 1e9; g.ship.hull = H.HULLS[t].id;
  for (const k of H.TRACKS) g.ship.tracks[k.id] = 0;
  const cap = H.berths(g.ship), used = R.berthsUsed(g);
  for (const arm of Object.keys(MIX)) for (let n = used[arm], i = 0; n < cap[arm]; n++, i++) { const d = UNIT_BY_ID[MIX[arm][i % MIX[arm].length]]; R.recruit(g, d.tier <= t ? d.id : MIX[arm][0]); }
  return { g, now };
}
export function winRate(t, theater, diff = 3, n = N) {
  let won = 0;
  for (let k = 0; k < n; k++) {
    const m = genMission(7000 * (t + 1) + k * 13 + diff, { tier: t, heroes: false, diff, tpl: TPL[theater] });
    const { g, now } = fresh(t);
    g.board.offers.push({ id: 'x', ...m });
    const arms = new Set(m.stages.flatMap(s => THEATERS[s.theater].arms));
    won += R.runMission(g, { mission: 'x', units: g.units.filter(u => arms.has(UNIT_BY_ID[u.type].arm)).map(u => u.uid), solo: [], retreat: 'never' }, now, { map: true }).battle.result === 'win';
  }
  return Math.round(won * 100 / n);
}
if (process.argv[1] && process.argv[1].endsWith('map-fit.mjs')) {
  for (const th of WHICH) {
    for (let t = 0; t < H.HULLS.length; t++) {
      let lo = 50, hi = 300;
      for (let step = 0; step < 8; step++) { const mid = Math.round((lo + hi) / 2); MAP_FOE_PCT[th][t] = mid; if (winRate(t, th) > TARGET) lo = mid; else hi = mid; }
      MAP_FOE_PCT[th][t] = Math.round((lo + hi) / 2);
      console.log(`${H.HULLS[t].short.padEnd(10)} ${th.padEnd(10)} ${MAP_FOE_PCT[th][t]}%   -> ${winRate(t, th)}% won at difficulty 3;  by difficulty: ${[1, 2, 3, 4, 5].map(d => winRate(t, th, d, 60) + '%').join(' ')}`);
    }
    console.log(`  ${th}: [${MAP_FOE_PCT[th].join(', ')}],`);
  }
}
