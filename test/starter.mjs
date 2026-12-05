// Can a brand-new Captain (2 Stormtrooper platoons + 1 TIE squadron, no upgrades) win the early board?
import { simulate } from '../js/engine/battle.js';
import { aftermath } from '../js/engine/aftermath.js';
import { genMission } from '../js/game/missiongen.js';
import { f, input } from './fixtures.mjs';
for (let diff = 1; diff <= 5; diff++) {
  const by = {};
  for (let s = 1; s <= 400; s++) {
    const m = genMission(s * 104729 + diff, { tier: 0, heroes: false, diff });
    const force = ['stormtrooper', 'stormtrooper', 'tie_ln'].map((t, i) => f(t, i));
    const inp = input(s, m.stages, force), r = simulate(inp), af = aftermath(inp, r);
    by[m.tpl] ??= { n: 0, w: 0, dead: 0, cr: 0 };
    by[m.tpl].n++; by[m.tpl].w += r.result === 'win'; by[m.tpl].cr += m.credits; by[m.tpl].dead += af.units.reduce((n, u) => n + u.dead, 0);
  }
  console.log(`d${diff}: ` + Object.entries(by).map(([k, v]) => `${k} ${Math.round(v.w * 100 / v.n)}%/${(v.dead / v.n).toFixed(1)}d/${Math.round(v.cr / v.n)}cr`).join('  '));
}
