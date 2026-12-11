// How hard each enemy faction is, on the same missions: win rate and permanent losses per faction, by flagship,
// on the map engine (as the live game fights), at half upgrades with every berth filled (test/tier-sim.mjs fresh()).
// Every faction is forced onto the same templates, difficulties and seeds, so the rows differ only by who is fought.
//   node test/faction-sim.mjs [missions per cell] [upgrade: 0 | 0.5 | 1]
// Each cell: win % / permanent losses per mission.
import * as R from '../js/game/rules.js';
import * as H from '../js/data/hulls.js';
import { FACTIONS } from '../js/data/enemies.js';
import { genMission } from '../js/game/missiongen.js';
import { fresh } from './tier-sim.mjs';
R.SIM.map = true;

const N = +process.argv[2] || 60, FULL = process.argv[3] === undefined ? 0.5 : +process.argv[3];
// One template per theater mix; Base Assault needs a Victory.
const TPLS = [['space', 'intercept'], ['ground', 'uprising'], ['objective', 'sweep'], ['grd+obj', 'garrison'], ['spc+obj', 'hideout'], ['assault', 'assault']];

export function factionCell(t, faction, tpl, diffs = [1, 2, 3, 4, 5], n = N, full = FULL) {
  let won = 0, dead = 0, k = 0;
  const scale = R.foeScale(fresh(t, full).g.ship);
  for (const diff of diffs) for (let i = 0; i < n; i++, k++) {
    const seed = 50000 + t * 7919 + diff * 1009 + i * 31;          // the same seed for every faction
    const m = genMission(seed, { tier: t, heroes: false, diff, tpl, faction, scale });
    const { g, now } = fresh(t, full, seed);
    g.board.offers.push({ id: 'x', ...m });
    const r = R.runMission(g, { mission: 'x', units: R.autoPick(g, g.board.offers.find(o => o.id === 'x'), now), solo: [], retreat: 'never' }, now);
    won += r.battle.result === 'win'; dead += r.report.losses.reduce((a, l) => a + l.dead, 0);
  }
  return { win: won / k, dead: dead / k };
}

if (process.argv[1] && process.argv[1].endsWith('faction-sim.mjs')) {
  const facs = Object.keys(FACTIONS);
  const fmt = (c) => `${String(Math.round(c.win * 100)).padStart(3)}%/${c.dead.toFixed(1).padStart(4)}d`;
  console.log(`Map engine, ${FULL === 1 ? 'maxed' : FULL ? 'half-upgraded' : 'bare'} ships, ${N} missions per difficulty 1..5 per cell (win % / permanent losses)`);
  const tot = Object.fromEntries(facs.map(f => [f, { w: 0, n: 0 }]));
  for (let t = 0; t < H.HULLS.length; t++) {
    console.log(`\n${H.HULLS[t].short.padEnd(9)} ${facs.map(f => FACTIONS[f].short.padStart(11)).join(' ')}`);
    for (const [label, tpl] of TPLS) {
      if (tpl === 'assault' && t < 1) continue;
      const cells = facs.map(f => factionCell(t, f, tpl));
      cells.forEach((c, i) => { tot[facs[i]].w += c.win; tot[facs[i]].n++; });
      console.log(`  ${label.padEnd(9)}${cells.map(c => fmt(c).padStart(12)).join('')}`);
    }
  }
  console.log(`\nmean win rate over all cells: ${facs.map(f => `${FACTIONS[f].short} ${Math.round((tot[f].w * 100) / tot[f].n)}%`).join('  ')}`);
}
