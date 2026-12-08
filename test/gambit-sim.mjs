// How often each Gambit objective is made, by flagship, with a full plausible force that plays to the checklist.
//   node test/gambit-sim.mjs [missions per hull]
import * as R from '../js/game/rules.js';
if (process.env.SD_MAP) R.SIM.map = true;      // SD_MAP=1: fight every mission on the map engine
import { UNIT_BY_ID } from '../js/data/units.js';
import { HULLS, HULL_BY_ID, TRACKS, berths, trackMaxOf } from '../js/data/hulls.js';
import { THEATERS } from '../js/data/combat.js';
import { genMission } from '../js/game/missiongen.js';
import { OBJECTIVES, gambitForMap } from '../js/game/gambits.js';

const N = +process.argv[2] || 400;
const armOf = (u) => UNIT_BY_ID[u.type].arm;
function fresh(t) {
  const now = 1_800_000_000_000, g = R.newGame(now, 'Sim');
  g.credits = 1e9; g.ship.hull = HULLS[t].id;
  for (const k of TRACKS) g.ship.tracks[k.id] = Math.ceil(trackMaxOf(g.ship.hull, k.id) / 2);
  const cap = berths(g.ship), used = R.berthsUsed(g);
  const mix = { infantry: ['stormtrooper', 'stormtrooper', 'heavy_weapons', 'scout'], fighter: ['tie_ln', 'tie_interceptor', 'tie_bomber'], armor: ['at_st', 'occupier', 'at_st'] };
  for (const arm of Object.keys(mix)) for (let n = used[arm], i = 0; n < cap[arm]; n++, i++) { const d = UNIT_BY_ID[mix[arm][i % mix[arm].length]]; R.recruit(g, d.tier <= t ? d.id : mix[arm][0]); }
  for (let n = 0; n < cap.hero; n++) { try { R.openPack(g, 'command'); } catch { /* none left */ } }
  for (const h of g.heroes) { const host = g.units.find(u => armOf(u) === 'infantry' && !R.leaderOf(g, u.uid)); if (host) { try { R.assignHero(g, h.uid, host.uid); } catch { /* cannot lead */ } } }
  return { g, now };
}
for (let t = 0; t < 4; t++) {
  const by = {}, cnt = [0, 0, 0, 0], made = [0, 0, 0, 0]; let base = 0, baseWon = 0;
  for (let n = 0; n < N; n++) {
    const { g, now } = fresh(t);
    // one mission with a Gambit; one objective at a time is also tallied through multi-objective ones
    let offer = null;
    for (let tries = 0; tries < 200 && !offer; tries++) { R.newOrders(g, now); offer = g.board.offers.find(o => o.gambit); }
    if (!offer) continue;
    const ids = offer.gambit.objs.map(o => o.id), arms = new Set(offer.stages.flatMap(s => THEATERS[s.theater].arms));
    let units = g.units.filter(u => arms.has(armOf(u)));
    if (ids.includes('no_air')) units = units.filter(u => armOf(u) !== 'fighter');
    if (ids.includes('no_armor')) units = units.filter(u => armOf(u) !== 'armor');
    const lean = (R.SIM.map ? gambitForMap(offer.gambit, offer, t) : offer.gambit).objs.find(o => o.id === 'lean');   // the limit as the map states it
    if (lean) { // keep at least one unit per needed theater, then fill
      const keep = []; for (const s of offer.stages) { const u = units.find(x => THEATERS[s.theater].arms.includes(armOf(x)) && !keep.includes(x)); if (u && keep.length < lean.n) keep.push(u); }
      for (const u of units) if (keep.length < lean.n && !keep.includes(u)) keep.push(u);
      units = keep;
    }
    const uids = units.map(u => u.uid);
    const solo = arms.has('hero') && !lean ? g.heroes.filter(h => !(h.unit && uids.includes(h.unit))).map(h => h.uid) : [];
    if (!uids.length && !solo.length) continue;
    let m; try { m = R.runMission(g, { mission: offer.id, units: uids, solo, retreat: 'never', gambit: true }, now); } catch { continue; }
    const gb = m.report.gambit, k = gb.checks.length;
    base++; baseWon += m.battle.result === 'win'; cnt[k]++; made[k] += gb.ok;
    for (const c of gb.checks) { by[c.id] ??= { n: 0, ok: 0 }; by[c.id].n++; by[c.id].ok += c.ok && m.battle.result === 'win'; }
  }
  console.log(`${HULLS[t].short.padEnd(10)} missions won ${Math.round(baseWon * 100 / base)}%  Gambit made: 1 obj ${Math.round(made[1] * 100 / Math.max(1, cnt[1]))}%  2 obj ${Math.round(made[2] * 100 / Math.max(1, cnt[2]))}%  3 obj ${Math.round(made[3] * 100 / Math.max(1, cnt[3]))}%`);
  console.log('   ' + Object.keys(OBJECTIVES).map(id => `${id} ${by[id] ? Math.round(by[id].ok * 100 / by[id].n) + '%' : '-'}`).join('  '));
}
