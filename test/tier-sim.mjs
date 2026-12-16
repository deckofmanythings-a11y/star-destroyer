// How hard the mission board is for each flagship: win rate and permanent losses by difficulty,
// with every berth filled, at no upgrades, half upgrades and full upgrades. Space-only missions are shown apart
// because hangar berths differ most between hulls. The task force is the Quartermaster's pick (rules.js autoPick),
// so from the Imperial on only the hull's deployment cap goes.
//   node test/tier-sim.mjs [missions per cell]
// Each cell: win % / permanent losses per mission / losses as % of the members sent.
import * as R from '../js/game/rules.js';
if (process.env.SD_MAP) R.SIM.map = true;      // SD_MAP=1: fight every mission on the map engine
if (process.env.SD_RT) R.SIM.realtime = true;  // SD_RT=1 (with SD_MAP=1): in real time (docs/MAP-COMBAT.md section 15)
import * as H from '../js/data/hulls.js';
import { genMission } from '../js/game/missiongen.js';
import { stock } from './fixtures.mjs';
import { VET_XP } from '../js/data/combat.js';
import { PROVING_DIFF, PROVING_BUDGET_PCT } from '../js/data/economy.js';

const N = +process.argv[2] || 150;   // (map-fit.mjs imports cell() and passes its own count the same way)
const maxOf = (hull, id) => (H.trackMaxOf ? H.trackMaxOf(hull.id, id) : hull.trackMax);
// fresh(t, full): hull t with no / half / all upgrades and every berth filled. full = 'start': a new Captain's Raider as dealt.
function fresh(t, full, seed = 1) {
  const now = 1_800_000_000_000, g = R.newGame(now, 'Sim');
  g.credits = 1e9; g.ship.hull = H.HULLS[t].id;
  if (full === 'start') return { g, now };
  for (const k of H.TRACKS) g.ship.tracks[k.id] = full === 1 ? maxOf(H.HULLS[t], k.id) : full ? Math.ceil(maxOf(H.HULLS[t], k.id) / 2) : 0;
  stock(g, { seed });
  return { g, now };
}
function cell(t, full, diff, kind) {
  let n = 0, won = 0, dead = 0, sent = 0, pay = 0, seed = 1000 * (t + 1) + diff * 77;
  const scale = R.foeScale(fresh(t, full).g.ship);     // the enemy strength a board dealt to this ship gets
  for (let tries = 0; n < N && tries < N * 40; tries++) {
    const m = genMission(seed++, { tier: t, heroes: false, diff, scale });
    const th = m.stages.map(s => s.theater);
    if (th.includes('covert')) continue;
    const spaceOnly = th.every(x => x === 'space');
    if (((kind.k || kind) === 'space') !== spaceOnly) continue;
    const { g, now } = fresh(t, full, seed);
    g.board.offers.push({ id: 'x', ...m });
    const r = R.runMission(g, { mission: 'x', units: R.autoPick(g, g.board.offers.find(o => o.id === 'x'), now), solo: [], retreat: 'never' }, now);
    n++; won += r.battle.result === 'win'; dead += r.report.losses.reduce((a, l) => a + l.dead, 0); pay += m.credits;
    sent += r.input.force.reduce((a, f) => a + f.alive, 0);
  }
  if (kind.raw) return n ? Math.round(won * 100 / n) : -1;
  if (kind.all) return { n, win: won / n, dead: dead / n, loss: dead / Math.max(1, sent), pay: pay / n };
  return n ? `${String(Math.round(won * 100 / n)).padStart(3)}%/${(dead / n).toFixed(0).padStart(2)}d/${String(Math.round(dead * 100 / Math.max(1, sent))).padStart(2)}%` : '     -     ';
}
// The Proving Action for the next hull (as rules.js upkeep deals it), on a maxed ship with every member at veterancy vet.
function proving(t, vet) {
  let won = 0, dead = 0, sent = 0;
  for (let k = 0; k < N; k++) {
    const { g, now } = fresh(t, 1, k + 1);
    for (const u of g.units) { if (u.members) for (const m of u.members) m.xp = VET_XP[vet]; else u.xp = VET_XP[vet]; }
    const m = genMission(90000 + t * 1000 + k, { tier: t, heroes: true, diff: PROVING_DIFF, tpl: t === 0 ? 'hideout' : t === 1 ? 'assault' : 'subjugate', budgetPct: PROVING_BUDGET_PCT[t] || 100, scale: R.foeScale(g.ship) });
    g.board.offers.push({ id: 'x', ...m, kind: 'proving' });
    const r = R.runMission(g, { mission: 'x', units: R.autoPick(g, g.board.offers.find(o => o.id === 'x'), now), solo: [], retreat: 'never' }, now);
    won += r.battle.result === 'win'; dead += r.report.losses.reduce((a, l) => a + l.dead, 0); sent += r.input.force.reduce((a, f) => a + f.alive, 0);
  }
  return `${String(Math.round(won * 100 / N)).padStart(3)}%/${(dead / N).toFixed(0).padStart(2)}d/${String(Math.round(dead * 100 / Math.max(1, sent))).padStart(2)}%`;
}
export { cell, fresh, proving };
if (process.argv[1] && process.argv[1].endsWith('tier-sim.mjs')) for (let t = 0; t < H.HULLS.length; t++) {
  const cap0 = H.berths({ hull: H.HULLS[t].id, tracks: Object.fromEntries(H.TRACKS.map(k => [k.id, 0])) }), cap1 = H.berths({ hull: H.HULLS[t].id, tracks: Object.fromEntries(H.TRACKS.map(k => [k.id, maxOf(H.HULLS[t], k.id)])) });
  console.log(`\n${H.HULLS[t].short}  berths ${Object.values(cap0).join('/')} -> ${Object.values(cap1).join('/')}      (win% / permanent losses / loss % of members sent, difficulty 1..5)`);
  for (const full of t === 0 ? ['start', 0, 0.5, 1] : [0, 0.5, 1]) for (const kind of ['space', 'other']) console.log(`  ${full === 'start' ? 'start' : full === 1 ? 'maxed' : full ? 'half ' : 'bare '} ${kind.padEnd(6)} ${[1, 2, 3, 4, 5].map(d => cell(t, full, d, kind)).join('  ')}`);
  if (t < H.HULLS.length - 1) console.log(`  proving (maxed, Green..Elite) ${[0, 1, 2, 3].map(v => proving(t, v)).join('  ')}`);
}
