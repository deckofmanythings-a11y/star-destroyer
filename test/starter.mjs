// Can a brand-new Captain win the early board? The Raider as dealt (six Stormtroopers, one a Corporal, and two TIE
// fighters, no upgrades), on the map engine like the live game, by mission type and difficulty.
//   node test/starter.mjs [missions per difficulty]      SD_LANE=1: the lane engine instead
import * as R from '../js/game/rules.js';
if (!process.env.SD_LANE) R.SIM.map = true;
import { genMission } from '../js/game/missiongen.js';
const N = +process.argv[2] || 400;
for (let diff = 1; diff <= 5; diff++) {
  const by = {}, all = { n: 0, w: 0, dead: 0, cr: 0 };
  for (let s = 1; s <= N; s++) {
    const now = 1_800_000_000_000, g = R.newGame(now, 'Starter');
    const m = genMission(s * 104729 + diff, { tier: 0, heroes: false, diff, scale: R.foeScale(g.ship) });
    if (m.stages.some(x => x.theater === 'covert')) continue;
    g.board.offers.push({ id: 'x', ...m });
    const r = R.runMission(g, { mission: 'x', units: R.autoPick(g, g.board.offers.find(o => o.id === 'x'), now), solo: [], retreat: 'never' }, now);
    const dead = r.report.losses.reduce((n, l) => n + l.dead, 0), w = r.battle.result === 'win';
    for (const v of [by[m.tpl] ??= { n: 0, w: 0, dead: 0, cr: 0 }, all]) { v.n++; v.w += w; v.cr += m.credits; v.dead += dead; }
  }
  const fmt = (v) => `${Math.round(v.w * 100 / v.n)}%/${(v.dead / v.n).toFixed(1)}d/${Math.round(v.cr / v.n)}cr`;
  console.log(`d${diff}: all ${fmt(all)}   ` + Object.entries(by).map(([k, v]) => `${k} ${fmt(v)}`).join('  '));
}
