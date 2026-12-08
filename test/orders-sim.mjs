// What each battle order does, measured PAIRED: every variant fights the same missions with the
// same seeds as the default, so the differences are the order's own and not luck.
//   node test/orders-sim.mjs [missions per hull] [min difficulty]
// Columns: win rate change (points), permanent losses change, rounds per stage change,
// and how often the order turned a loss into a win / a win into a loss.
import * as R from '../js/game/rules.js';
if (process.env.SD_MAP) R.SIM.map = true;      // SD_MAP=1: fight every mission on the map engine
import { UNIT_BY_ID } from '../js/data/units.js';
import { HULLS, HULL_BY_ID, TRACKS, berths, trackMaxOf } from '../js/data/hulls.js';
import { THEATERS } from '../js/data/combat.js';
import { DOCTRINES, FIRE_ORDERS, ORBITAL_PLANS, SUPPORTS } from '../js/data/orders.js';
import { stageRounds } from '../js/game/gambits.js';

const N = +process.argv[2] || 400, MIN_DIFF = +process.argv[3] || 2;
// A deterministic stand-in for crypto, reset before each mission: same k = same board, same seed.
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
const infStages = (o) => o.stages.filter(st => THEATERS[st.theater].arms.includes('infantry')).length;
// One mission, number k on hull t. want(offer) filters the board. -> { win, dead, rounds, credits } or null
function one(t, k, orders, hold, want) {
  reseed(k + t * 100000);
  const { g, now } = fresh(t);
  let offer = null;
  for (let tries = 0; tries < 30 && !offer; tries++) { R.newOrders(g, now); offer = g.board.offers.find(o => o.diff >= MIN_DIFF && o.stages.every(st => st.theater !== 'covert') && want(o)); }
  if (!offer) return null;
  const arms = new Set(offer.stages.flatMap(st => THEATERS[st.theater].arms));
  const units = g.units.filter(u => arms.has(armOf(u)));
  const from = {};
  if (hold) { const inf = units.filter(u => armOf(u) === 'infantry'), last = offer.stages.length - 1, cnt = Math.floor(inf.length * Math.abs(hold)); (hold > 0 ? inf.slice(inf.length - cnt) : inf.slice(0, cnt)).forEach(u => { from[u.uid] = last; }); }
  let m; try { m = R.runMission(g, { mission: offer.id, units: units.map(u => u.uid), solo: [], retreat: 'never', orders, from }, now); } catch (e) { return null; }
  const r = stageRounds(m.battle);
  const repl = m.report.losses.reduce((a, l) => { const d = UNIT_BY_ID[l.type]; return a + (d ? l.dead * Math.ceil((d.cost * 60) / 100 / d.size) : 0); }, 0);
  return { net: (m.report.credits || 0) - (m.report.supportCost || 0) - repl, win: m.battle.result === 'win', dead: m.report.losses.reduce((a, l) => a + l.dead, 0), rounds: r.reduce((a, b) => a + b, 0) / r.length, credits: offer.credits, turbo: m.input.ship.turbo };
}
const sgn = (x, d = 1) => (x >= 0 ? '+' : '') + x.toFixed(d);
function compare(t, orders, hold, want = () => true) {
  let n = 0, w0 = 0, w1 = 0, dd = 0, dr = 0, up = 0, down = 0, dn = 0, cr = 0;
  for (let k = 0; k < N; k++) {
    const a = one(t, k, {}, 0, want); if (!a) continue;
    const b = one(t, k, orders, hold, want); if (!b) continue;
    n++; w0 += a.win; w1 += b.win; dd += b.dead - a.dead; dr += b.rounds - a.rounds; dn += b.net - a.net; cr += a.credits; up += !a.win && b.win; down += a.win && !b.win;
  }
  if (!n) return 'no such missions';
  return `${sgn((w1 - w0) * 100 / n).padStart(6)} win  ${sgn(dd / n).padStart(6)} dead  ${sgn(dr / n).padStart(5)} rounds   saved ${String(up).padStart(3)}  threw ${String(down).padStart(3)}  net ${sgn(dn * 100 / cr, 0).padStart(4)}% of pay  (n=${n}, base ${Math.round(w0 * 100 / n)}%)`;
}
export { compare, one };
if (process.argv[1] && process.argv[1].endsWith('orders-sim.mjs')) {
  const ground = (o) => o.stages.some(st => st.theater === 'ground');
  for (let t = 0; t < 4; t++) {
    console.log(`\n${HULLS[t].short}`);
    for (const d of DOCTRINES.slice(1)) console.log(`  ${d.name.padEnd(22)} ${compare(t, { doctrine: d.id })}`);
    for (const d of FIRE_ORDERS.slice(1)) console.log(`  ${d.name.padEnd(22)} ${compare(t, { fire: d.id })}`);
    for (const d of ORBITAL_PLANS.slice(1)) console.log(`  ${d.name.padEnd(22)} ${compare(t, { orbital: d.id }, 0, ground)}`);
    for (const d of SUPPORTS.slice(1)) console.log(`  ${d.name.padEnd(22)} ${compare(t, { support: d.id }, 0, d.needs === 'ground' ? ground : undefined)}`);
    for (const h of [0.5, -0.34, -0.5]) console.log(`  ${('hold ' + (h > 0 ? 'last ' : 'first ') + Math.abs(h) * 100 + '% inf').padEnd(22)} ${compare(t, {}, h, (o) => infStages(o) > 1)}`);
  }
}
