// The map engine against the lane engine on the same missions, forces and seeds.
//   node test/map-sim.mjs [missions per hull] [min difficulty] [damage %]
// For each hull: win rate and permanent-loss count under each engine, how long map stages run,
// how big the log is, and what the Captain's stances are worth (everyone on the default vs a few set plans).
import * as R from '../js/game/rules.js';
import { simulateMap } from '../js/engine/battle-map.js';
import { aftermath } from '../js/engine/aftermath.js';
import { UNIT_BY_ID } from '../js/data/units.js';
import { HULLS, TRACKS, berths, trackMaxOf } from '../js/data/hulls.js';
import { THEATERS } from '../js/data/combat.js';

const N = +process.argv[2] || 300, MIN_DIFF = +process.argv[3] || 1, DMG = +process.argv[4] || undefined;   // 4th: try another damage scale
let s = 1;
const reseed = (k) => { s = (k * 2654435761 + 12345) >>> 0 || 1; };
Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues(u) { for (let i = 0; i < u.length; i++) { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; u[i] = s; } return u; } } });

const armOf = (u) => UNIT_BY_ID[u.type].arm;
function fresh(t) {
  const now = 1_800_000_000_000, g = R.newGame(now, 'Sim');
  g.credits = 1e9; g.ship.hull = HULLS[t].id;
  for (const k of TRACKS) g.ship.tracks[k.id] = Math.ceil(trackMaxOf(g.ship.hull, k.id) / 2);
  const cap = berths(g.ship), used = R.berthsUsed(g);
  const mix = { infantry: ['stormtrooper', 'stormtrooper', 'heavy_weapons', 'scout'], fighter: ['tie_ln', 'tie_interceptor', 'tie_bomber'], armor: ['at_st', 'occupier', 'at_st'] };
  for (const arm of Object.keys(mix)) for (let n = used[arm], i = 0; n < cap[arm]; n++, i++) { const d = UNIT_BY_ID[mix[arm][i % mix[arm].length]]; R.recruit(g, d.tier <= t ? d.id : mix[arm][0]); }
  return { g, now };
}
// The lane battle and its input for mission k on hull t, or null.
function lane(t, k, map = false) {
  reseed(k + t * 100000);
  const { g, now } = fresh(t);
  let offer = null;
  for (let tries = 0; tries < 30 && !offer; tries++) { R.newOrders(g, now); offer = g.board.offers.find(o => o.diff >= MIN_DIFF && o.stages.every(st => st.theater !== 'covert')); }
  if (!offer) return null;
  const arms = new Set(offer.stages.flatMap(st => THEATERS[st.theater].arms));
  const units = g.units.filter(u => arms.has(armOf(u)));
  let m; try { m = R.runMission(g, { mission: offer.id, units: units.map(u => u.uid), solo: [], retreat: 'never' }, now, { map }); } catch (e) { return null; }
  return { input: m.report.input, result: m.report.result, diff: offer.diff };
}
const dead = (input, battle) => aftermath(input, battle).units.reduce((n, u) => n + u.dead, 0);
// Stance plans the simulated Captain can give. Each maps a force entry to a stance (or nothing = default).
const PLANS = {
  default: () => undefined,
  'all assault': () => 'assault',
  'all hold': () => 'hold',
  'scouts flank': (f) => (f.type === 'scout' ? 'flank_l' : undefined),
  'infantry flank': (f) => (UNIT_BY_ID[f.type] && UNIT_BY_ID[f.type].arm === 'infantry' ? (f.uid.charCodeAt(f.uid.length - 1) % 2 ? 'flank_l' : 'flank_r') : undefined),
  'half flank': (f) => (UNIT_BY_ID[f.type] && UNIT_BY_ID[f.type].arm !== 'armor' && f.uid.charCodeAt(f.uid.length - 1) % 2 ? 'flank_r' : undefined),
  'heavies overwatch': (f) => (f.type === 'heavy_weapons' ? 'overwatch' : undefined),
};
for (let t = 0; t < 4; t++) {
  const rows = {}; let n = 0, laneWin = 0, laneDead = 0, ms = 0;
  for (const name of Object.keys(PLANS)) rows[name] = { win: 0, dead: 0, turns: 0, stages: 0, events: 0, stall: 0, byTheater: {} };
  for (let k = 0; k < N; k++) {
    const a = lane(t, k); if (!a) continue;
    const am = lane(t, k, true); if (!am) continue;          // the same mission as the game would set it up for the map (maps, enemy strength)
    n++; laneWin += a.result === 'win';
    // The lane result again, from the input, for its losses.
    for (const [name, plan] of Object.entries(PLANS)) {
      const input = { ...am.input, dmgPct: DMG, force: am.input.force.map(f => ({ ...f, stance: plan(f) })) };
      const t0 = performance.now(), b = simulateMap(input); ms += performance.now() - t0;
      const row = rows[name];
      row.win += b.result === 'win'; row.dead += dead(input, b); row.events += b.events.length;
      let th = null;
      for (const e of b.events) {
        if (e.t === 'stage') { th = e.theater; row.stages++; (row.byTheater[th] = row.byTheater[th] || { n: 0, turns: 0, won: 0 }).n++; }
        else if (e.t === 'turn') { row.turns++; row.byTheater[th].turns++; }
        else if (e.t === 'stall') { row.stall++; if (process.env.SHOW_STALL && name === 'default' && !globalThis.shown) { globalThis.shown = 1; console.log(JSON.stringify(input.stages.map(x => [x.theater, x.enemies.map(q => q.type).join(',')])), input.force.map(f => f.type).join(',')); for (const x of b.events) if (x.t !== 'beat') console.log(JSON.stringify(x).slice(0, 260)); } }
        else if (e.t === 'stageEnd' && e.r === 'won') row.byTheater[th].won++;
      }
    }
  }
  console.log(`\n${HULLS[t].short}  (${n} missions, difficulty ${MIN_DIFF}+)   lane engine: ${Math.round(laneWin * 100 / n)}% won`);
  for (const [name, r] of Object.entries(rows)) {
    const th = Object.entries(r.byTheater).map(([k, v]) => `${k} ${(v.turns / v.n).toFixed(1)}t ${Math.round(v.won * 100 / v.n)}%`).join('  ');
    console.log(`  ${name.padEnd(18)} ${String(Math.round(r.win * 100 / n)).padStart(3)}% won  ${(r.dead / n).toFixed(1).padStart(5)} dead  ${(r.turns / r.stages).toFixed(1).padStart(4)} turns/stage  ${String(Math.round(r.events / n)).padStart(4)} events  ${r.stall} stalls   [${th}]`);
  }
  console.log(`  ${(ms / (n * Object.keys(PLANS).length)).toFixed(2)} ms per battle`);
}
