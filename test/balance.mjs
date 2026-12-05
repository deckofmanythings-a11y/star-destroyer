// Win rate and losses by flagship and difficulty, with a plausible force.  node test/balance.mjs [runs]
import { simulate } from '../js/engine/battle.js';
import { aftermath } from '../js/engine/aftermath.js';
import { genMission } from '../js/game/missiongen.js';
import { UNIT_BY_ID } from '../js/data/units.js';
import { f, input, FORCES } from './fixtures.mjs';
const runs = +process.argv[2] || 400;
for (let tier = 0; tier < FORCES.length; tier++) {
  console.log(`\nFlagship ${tier}: ${FORCES[tier].length} units`);
  for (let diff = 1; diff <= 5; diff++) {
    const by = {};
    for (let s = 1; s <= runs; s++) {
      const m = genMission(s * 104729 + diff * 13 + tier, { tier, heroes: false, diff });
      const force = FORCES[tier].map((t, i) => f(t, i));
      const r = simulate(input(s * 31 + 7, m.stages, force, { ship: { turbo: tier + 1 } }));
      const af = aftermath(input(s * 31 + 7, m.stages, force), r);
      const k = m.tpl; by[k] ??= { n: 0, w: 0, dead: 0, cr: 0, members: 0 };
      by[k].n++; by[k].w += r.result === 'win'; by[k].cr += m.credits;
      by[k].dead += af.units.reduce((n, u) => n + u.dead, 0);
    }
    const row = Object.entries(by).map(([k, v]) => `${k} ${Math.round(v.w * 100 / v.n)}%/${(v.dead / v.n).toFixed(1)}d/${Math.round(v.cr / v.n)}cr`).join('  ');
    console.log(` d${diff}: ${row}`);
  }
}
