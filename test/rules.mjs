// Exercises every save-changing rule, including a full climb from Raider to the next hull.
import * as R from '../js/game/rules.js';
import { simulate } from '../js/engine/battle.js';
import { UNIT_BY_ID } from '../js/data/units.js';
import { HULL_BY_ID, TRACKS, berths, allTracksMaxed, trackCost } from '../js/data/hulls.js';
import { PACKS, START_CREDITS, BOARD_MS } from '../js/data/economy.js';
import { THEATRES } from '../js/data/combat.js';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const throws = (fn, m) => { try { fn(); ok(false, m + ' should fail'); } catch (e) { ok(e instanceof R.GameError, m + ' -> GameError, got ' + e); } };
let now = 1_800_000_000_000;

throws(() => R.newGame(now, 'x'), 'short ship name');
const g = R.newGame(now, 'Relentless');
ok(g.credits === START_CREDITS && g.units.length === 3 && g.ship.hull === 'raider' && g.ship.name === 'Relentless', 'new game');
ok(g.board.offers.length === 3, 'board dealt');
ok(JSON.parse(JSON.stringify(g)).units.length === 3, 'save is plain JSON');

// recruit / berths
R.recruit(g, 'tie_ln'); ok(g.units.length === 4 && g.credits === START_CREDITS - 200, 'recruit');
throws(() => R.recruit(g, 'tie_ln'), 'hangar full');
throws(() => R.recruit(g, 'at_at'), 'AT-AT needs a bigger hull');
throws(() => R.recruit(g, 'death_trooper'), 'requisition-only unit');
throws(() => R.recruit(g, 'at_st'), 'no vehicle bay yet');

// rename / dismiss
const u0 = g.units[0];
R.rename(g, u0.uid, "Vader's Fist"); ok(u0.name === "Vader's Fist", 'rename');
throws(() => R.rename(g, u0.uid, '<b>'), 'bad name');

// mission validation
const sweep = () => g.board.offers.find(o => o.stages.every(s => THEATRES[s.theatre].arms.includes('infantry')));
throws(() => R.runMission(g, { mission: 'nope', units: [u0.uid] }, now), 'unknown mission');
throws(() => R.runMission(g, { mission: g.board.offers[0].id, units: [] }, now), 'empty force');

// Play a long campaign with free money: every rule must hold and the save must stay valid.
g.credits = 10_000_000;
let wins = 0, promos = 0, missions = 0;
const inf = () => g.units.filter(u => UNIT_BY_ID[u.type].arm === 'infantry');
for (let step = 0; step < 900 && promos < 2; step++) {
  now += 20 * 60000;
  R.upkeep(g, now);
  if (g.needShipName) { throws(() => R.nameShip(g, g.pastShips[0].name), 'reused ship name'); R.nameShip(g, 'Ship ' + (promos + 1)); promos++; continue; }
  for (const t of TRACKS) if (g.ship.tracks[t.id] < HULL_BY_ID[g.ship.hull].trackMax) R.upgrade(g, t.id);
  const cap = berths(g.ship), used = R.berthsUsed(g);
  for (const [arm, type] of [['infantry', 'stormtrooper'], ['fighter', 'tie_ln'], ['armour', 'at_st']]) for (let n = used[arm]; n < cap[arm]; n++) R.recruit(g, type);
  if (R.freeBerth(g, 'hero') && step % 5 === 0) { try { R.openPack(g, 'command'); } catch (e) { ok(e instanceof R.GameError, 'pack error type'); } }
  for (const u of g.units) if (u.str < UNIT_BY_ID[u.type].size) R.reinforce(g, u.uid, now);
  for (const h of g.heroes) if (!h.unit) { const host = inf().find(u => !R.leaderOf(g, u.uid)); try { if (host && step % 2) R.assignHero(g, h.uid, host.uid); } catch (e) { ok(e instanceof R.GameError, 'assign error type'); } }
  now += 60 * 60000; R.upkeep(g, now);
  const offer = g.cards.find(c => c.kind === 'proving') || g.cards[0] || g.board.offers[0];
  if (!offer) { R.newOrders(g, now); continue; }
  const arms = new Set(offer.stages.flatMap(s => THEATRES[s.theatre].arms));
  const units = g.units.filter(u => arms.has(UNIT_BY_ID[u.type].arm) && R.active(u, now) > 0).map(u => u.uid);
  const solo = arms.has('hero') ? g.heroes.filter(h => h.woundedUntil <= now && !(h.unit && units.includes(h.unit))).map(h => h.uid) : [];
  let m;
  try { m = R.runMission(g, { mission: offer.id, units, solo, retreat: step % 3 ? 'never' : 'heavy' }, now); }
  catch (e) { ok(e instanceof R.GameError, 'runMission threw ' + e.stack); if (offer.kind) g.cards = g.cards.filter(c => c !== offer); else g.board.offers = g.board.offers.filter(o => o !== offer); continue; }
  missions++; wins += m.report.result === 'win';
  ok(simulate(m.input).hash === m.report.hash, 'client re-sim matches the server hash');
  for (const u of g.units) { const d = UNIT_BY_ID[u.type]; ok(u.str >= 1 && u.str <= d.size && u.out.length <= u.str, 'unit valid after mission: ' + JSON.stringify(u)); }
  for (const h of g.heroes) ok(!h.unit || R.unitById(g, h.unit), 'leader points at a living unit');
  ok(new Set(g.heroes.map(h => h.id)).size === g.heroes.length, 'no duplicate heroes');
  const c = berths(g.ship), n = R.berthsUsed(g);
  ok(n.infantry <= c.infantry && n.fighter <= c.fighter && n.armour <= c.armour && n.hero <= c.hero, 'within berths');
}
ok(promos === 2, `climbed two hulls (got ${promos})`);
ok(g.ship.hull === 'victory' && g.pastShips.length === 2, 'now commanding a Victory');
ok(g.stats.missions === missions && g.stats.wins === wins, 'stats count');
ok(g.log.length <= 40 && g.memorial.length <= 150, 'log caps');
console.log(`campaign: ${missions} missions, ${wins} wins, ${g.stats.membersLost} members lost, ${g.stats.unitsLost} units lost, ${g.stats.heroesLost} heroes lost, cards in hand ${g.cards.length}, arcs ${JSON.stringify(g.arcs)}`);

// packs: every requisition works on a fresh big ship
for (const p of PACKS) { const before = g.units.length + g.heroes.length; try { const r = R.openPack(g, p.id); ok(r.pulled && g.units.length + g.heroes.length === before + 1, 'pack ' + p.id); } catch (e) { ok(e instanceof R.GameError, 'pack ' + p.id + ' ' + e); } }
// board refresh
const until = g.board.until; R.upkeep(g, until + 1); ok(g.board.until === until + 1 + BOARD_MS, 'board redealt on time');
console.log(bad ? `rules: ${bad} failures` : 'rules ok'); process.exit(bad ? 1 : 0);
