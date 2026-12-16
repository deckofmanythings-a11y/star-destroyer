// The map engine (engine version 6): the same battle as battle.js, fought on a grid.
// Design: docs/MAP-COMBAT.md. NOT YET USED BY THE LIVE GAME; rules.js still calls battle.js.
// simulateMap(input) -> { result, space, stages, units, events, hash }   (same shape as simulate())
// Deterministic like battle.js: integers and the seeded rng only, every tie broken by a fixed order.
//
// input = battle.js's input, plus (all optional):
//   stages[i].map = { id, flip }     the map for that stage; absent = picked from the seed
//   force[i].stance                  a stance id (data/mapstats.js); absent = the unit type's default
//   force[i].escort                  uid of the unit an 'escort' stance follows
//   place = [ per stage: { [uid]: [col, row] } ]   where each unit starts (an AT-AT's front tile);
//                                    absent or invalid = placed automatically
//   foePct = [ per stage: % ]        enemy strength on that stage (data/mapstats.js MAP_FOE_PCT); absent = 100
//   airRow = [ per stage: row ]      the row a won sky strafes on that Ground Assault; absent = the fullest row
//   orders.orbital may also be 'barrage' (walking barrage)
//
// Coordinates are [col, row], col 0 on the Captain's side. Facing f: 0 east, 1 south, 2 west, 3 north.
// A two-tile unit (AT-AT) is given by its front tile and facing; its rear tile is the one behind it.
//
// events:
//   { t:'stage', i, theater, map, flip, w, h, p:[{ u, c, r, f, hid }], e:[{ type, vet, alive, c, r, f, hid }], pen:[u...], res:{ p:[u...], e:[index...] } }
//        u = force index; an enemy is known by its index in e. res = reserves still off the map.
//   { t:'turn', n }
//   { t:'arrive', s, u, c, r, f }                    a reserve comes on at its side's edge
//   { t:'move', s, u, path:[[c,r]...], f }           tiles entered in order (front tile for an AT-AT); f = facing afterwards
//   { t:'turnTo', s, u, f }                          an AT-AT pivots about its front tile
//   { t:'shot', s, u, to, dmg, down, alive, k }      k bits: 1 flank, 2 rear, 4 target in cover, 8 from high ground, 16 adjacent, 32 overwatch
//   { t:'sup', k:'air'|'orb'|'strafe'|'close'|'barrage', u, tiles:[[c,r]...], hits:[{ s, u, dmg, down, alive }] }
//   { t:'reveal', s, u }                             a hidden unit can now be seen
//   { t:'hold', n }                                  the Captain has held the objective n turns running (0 = lost it)
//   { t:'withdraw' } | { t:'stall' }
//   { t:'stageEnd', i, r:'won'|'lost'|'withdrawn' }
//   { t:'end', result }
//   { t:'beat', k, w, at:[c,r], who:[[s,u]...] }     a key moment for the director; changes nothing in the battle
//
// Engine 9 additions (docs/MAP-COMBAT.md sections 10 and 11; none of them appear on engines 7 and 8):
//   input.mapClass                   1 or 2: the size class the stage maps are drawn from
//   input.ship = { turbo, survival, hull, tracks: { turbo, shields, pd, flight }, hullPct, repair, stance }
//                                    hull names the flagship: with it, the flagship fights every Space Battle the
//                                    Captain sends starfighters to (hullPct 0..100 = hull points it starts with,
//                                    default 100; repair > 0 = under repair: half attack, half its hull points at most;
//                                    stance 'hold' (default) | 'advance'). No hull, or no hull points: no flagship.
//   input.place[i].flagship = [c, r] its bow tile in the deploy zone, facing east (absent or invalid: stern on column 0,
//                                    middle row)
//   input.launch = [ per stage: [uid...] ]   the order squadrons leave the hangar (absent or invalid: force order)
//   stage   + cls, mpt, turns; p[].len, e[].len (when > 1)
//           + flag: { u, c, r, f, len, vlen, hp, max, stance }   the flagship: u = its index (input.force.length), front
//             tile c, r, facing f, len tiles in play, vlen tiles it looks (drawn to scale, the stern overhanging), hp left
//           + launch: { per, q:[u...] }   squadrons launched each turn from turn 2, and the hangar queue in launch order
//   arrive  + len (when > 1); from:'hangar' for a squadron launched from the flagship (it appears on the free tile
//             nearest the flagship's middle tile)
//   turnTo  + c, r (the front tile after the turn)
//   shot    k bit 64: a Point-Defense Batteries reaction shot by the flagship (all round, no line of sight needed)
//   { t:'crippled', u, c, r }        the flagship's hull points reach 0: it leaves the map and the mission is lost
//   { t:'flee', s:'e', u, c, r }     a hyperspace-capable enemy jumps out (gone, not destroyed)
//   { t:'breakoff', u }              the flagship, alone for FLAG_ALONE_TURNS turns with no squadron left, breaks off: the
//                                    stage is lost (it ends with stageEnd 'lost')
//   beats   + 'crippled' (10), 'flee' (7, the first jump of a stage)
// Attacks on the flagship (engine 9, docs/MAP-COMBAT.md section 13; only rules.js defendAttack sets these):
//   stages[i].defend = true          a stage of an attack on the Captain's flagship. In space: the flagship fights even
//                                    with no squadron sent. On a capture stage (theater 'aboard'): the roles are reversed,
//                                    the ENEMY goes for the objective (every enemy that moves is on 'assault'), holding it
//                                    HOLD_TURNS turns running loses the stage, and reaching the turn limit (DEFEND_TURNS by
//                                    class) wins it; the Captain's units with no stance given hold.
//   stages[i].foeLaunch = per        (space, with defend) enemy fighters marked enemies[k].hangar start in the hangars of
//                                    the enemy capital ships: each capital ship on the map launches `per` a turn from turn 2
//   stages[i].boardAfter = n         (the aboard stage after a defend Space Battle) fought only if an enemy capital ship was
//                                    still in the fight (alive, not jumped) at the end of turn n of that Space Battle, or
//                                    when it ended if it ended sooner; otherwise skipped (event noBoard, result as the sky's)
//   force[i].late = k                (a defend capture stage) the unit is not placed: it comes on at the Captain's edge
//                                    at the start of turn 1 + k, by the side doors: the first free row nearest row
//                                    floor(H/4) or H-1-floor(H/4) (ties: the lower row)
//   stage   + defend: 1; late: [{ u, at }] (at = arrival turn); foeLaunch: { per, q: [enemy index...] }
//   arrive  + from: 'doors' (a late unit), from: 'hangar' with by: the enemy capital ship that launched it (s 'e')
//   hold    + s: 'e' on a defend stage (the enemy holds the objective)
//   { t:'hangarLost', s:'e', u:[index...] }   no enemy capital ship left to launch from: the fighters still aboard are gone
//   { t:'timeup' }                   a defend stage reaches its turn limit without the objective held: won
//   { t:'noBoard', i }               the boarders never got aboard: stage i is not fought
//   result + boarded: true | false   when an aboard stage had a boardAfter check; stages[i].skipped = true when not fought
// Targeting (engine 9, docs/MAP-COMBAT.md section 12, second part): enemy capital ships and enemy units with a vs.capital
// bonus hunt the flagship in a Space Battle: she is their first target when they can shoot her, and they move to hit her.
// Result additions (engine 9): flagship: { max, start, left, crippled } when it fought (hull points: full, at the start, left); fledPct = % of the
//   threat points of every Space Battle fought that fled; stages[i].fled = [enemy index...] and stages[i].fledPct
//   on a stage where any fled.
//
// Engine 11, Real Time Combat (experimental; docs/MAP-COMBAT.md section 15). Engine 11 is engine 10 unless the input says:
//   input.realtime = true            (engineVersion >= 11 only; ignored below that) every stage is fought on a clock
//                                    instead of in turns: the same units, maps, weapons, targeting, support and ways to
//                                    win or lose, each unit moving and firing on its own time (data/mapstats.js RT).
// The result object is the same shape. The events are the same events, in the order they happened, with:
//   every event + tick               whole ticks since its stage began (the clock starts again at 0 with each `stage`
//                                    event). Never decreases within a stage. stageEnd carries the tick the stage ended
//                                    at; noBoard and end carry the last stage's end tick.
//   stage   + rt: { tps, turn, limit }   tps = ticks a second at 1x playback, turn = ticks in one old turn, limit = the
//                                    tick the stage is called at (stage.turns * turn)
//   turn    a time marker only: { t:'turn', n } is logged at tick (n - 1) * rt.turn, when old turn n would have begun.
//           Nothing waits for it, but late arrivals, reserves, hangar launches, support and the flee, withdrawal and
//           time-limit checks happen on these ticks, in the turn loop's order.
//   move    + dur                    ticks the move takes, from its tick. The unit holds its last path tile from the
//                                    move's tick (no two units are ever given the same tile); a viewer slides it along
//                                    path over dur. A unit's next move never starts before tick + dur.
//   turnTo  + dur                    the same, for an AT-AT's pivot and a capital ship's quarter turn
//   hold    n: 1 + left              the objective has just been taken: `left` ticks until the stage is decided if the
//                                    hold is not broken; n: 0 = broken; n: HOLD_TURNS = held long enough (decided)
//   Everything else (shot, sup, reveal, arrive, flee, crippled, breakoff, hangarLost, timeup, stall, withdraw, beat ...)
//   is unchanged but for the tick. A shot is instant: it lands on its tick. Overwatch (k bit 32) and point defense
//   (k bit 64) shots carry the tick of the move that set them off and follow that move's event.
// Within one tick the order is fixed: turn-boundary work, then every unit's movement and decisions (faster units first,
// then the Captain's side, then index), then every unit's fire in the same order, then the end checks.
import { createRng, fnv1a } from './rng.js';
import { playerUnit, enemyUnit, hpLeft } from './battle.js';
import { HERO_BY_ID } from '../data/heroes.js';
import { THEATERS, RETREAT, ORBITAL_ATK, STRAFE_ATK, efficacy, ENV_PENALTY_PCT, ENV_ARMS, ENV_THEATERS, VET_ATK } from '../data/combat.js';
import { DOCTRINE_BY_ID, FIRE_BY_ID, ORBITAL_BY_ID, SUPPORT_BY_ID, DANGER_CLOSE_ATK } from '../data/orders.js';
import { MAPS_BY_CLASS, MAP_BY_ID, deployCols, CAPTURE_THEATERS } from '../data/maps.js';
import * as MS from '../data/mapstats.js';
import { FLAGSHIP, TURBO_ATK_PCT, SHIELD_ARMOR, HULL_BY_ID } from '../data/hulls.js';

// 7 (0.9.0): berth size and leader bonus reach the fight. Lane battles are ENGINE_VERSION 6 now, so the map engine moved up too.
// 8 (0.11.0): an AT-AT that has a target still walks one tile straight ahead before it fires, when the way is clear
//     (it used to stand still for as long as anything was in range), and keeps its steady-fire bonus for that step.
//     Battles recorded on 7 replay on the old rule.
// 9 (0.12.0): the large maps (data/maps-large.js), picked by size class (input.mapClass, from the flagship's tier);
//     move, range and the tile-distance rules scale with the class (data/mapstats.js MAP_CLASS); capital ships take a
//     footprint of several tiles by their real length, turn at most a quarter turn a turn, move only forward and cannot
//     fire into their rear arc. See docs/MAP-COMBAT.md section 10. Battles recorded on 7 and 8 replay on the old rules
//     and the old maps.
// 10 (0.13.0): no rule change. The Occupier Tank Section is two tanks of 45 hp (was three of 30: data/units.js); battles
//     recorded on 7 to 9 replay with the old section (data/units.js UNIT_V9, engine/battle.js playerUnit).
// 11 (0.14.0): Real Time Combat, experimental (docs/MAP-COMBAT.md section 15). With input.realtime set, every stage is
//     fought on a clock instead of in turns (runRealtime below, beside the turn loop; the constants are data/mapstats.js
//     RT_*). Without the flag engine 11 fights exactly as engine 10 does. Battles recorded on 7 to 10 never read the flag.
export const MAP_ENGINE_VERSION = 11;
export const MAP_COMPAT_VERSIONS = [7, 8, 9, 10, 11];
// Counters for the simulators in test/ (path searches made); nothing in a battle reads them.
export const PROF = { reach: 0, field: 0, big: 0, ticks: 0 };
export const mapCompatible = (v) => MAP_COMPAT_VERSIONS.includes(v);
const DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const cheb = (a, b, c, d) => Math.max(Math.abs(a - c), Math.abs(b - d));
const mul = (pct, by) => Math.floor((pct * by) / 100);
const FAR = 9999;
const STEP = 6, ROAD = 4;      // move points to enter an open tile, and a road tile (so a road is worth half as much again)

export function simulateMap(input) {
  const rng = createRng(input.seed);
  const v8 = input.engineVersion >= 8, v9 = input.engineVersion >= 9;
  // Engine 11: real time. clock = ticks since the stage began; every event logged in a real-time battle carries it as `tick`.
  const rt = input.engineVersion >= 11 && !!input.realtime;
  let clock = 0;
  const ev = [];
  const emit = rt ? (e) => { e.tick = clock; ev.push(e); } : (e) => { ev.push(e); };
  const force = input.force.map((f, i) => playerUnit(f, i, input.engineVersion));
  const ord = input.orders || {};
  const doc = DOCTRINE_BY_ID[ord.doctrine] || {}, fire = FIRE_BY_ID[ord.fire] || { id: 'line' }, sup = SUPPORT_BY_ID[ord.support] || {};
  const planId = ord.orbital === 'barrage' ? 'barrage' : (ORBITAL_BY_ID[ord.orbital] || { id: 'spread' }).id;
  // Doctrine on a map (data/mapstats.js): Shock = faster, hits harder, thinner; Methodical = slower fire, better protected, keeps to cover.
  const docAtk = doc.id === 'shock' ? MS.SHOCK_ATK_PCT : doc.id === 'methodical' ? MS.METHODICAL_ATK_PCT : 0;
  const ordAtk = 100 * (100 + (sup.atkPct || 0));         // (fire orders carry no attack penalty on a map)
  force.forEach((u, i) => {
    const f = input.force[i];
    u.uid = f.uid; u.from = Math.max(0, f.from | 0); u.solo = !!f.solo; u.led = !!f.hero;
    u.atkPct = Math.floor((u.atkPct * ordAtk * (100 + docAtk)) / 1000000);
    u.armorAdd += doc.id === 'shock' ? MS.SHOCK_ARMOR : doc.id === 'methodical' ? MS.METHODICAL_ARMOR : 0;
    if (sup.spd) u.def = { ...u.def, spd: u.def.spd + sup.spd };
    u.ms = MS.mapStat(u.def, f.solo ? HERO_BY_ID[f.solo] : null);
    if (u.ms.move > 0 && doc.id === 'shock') u.ms.move += 1;
    u.msBase = u.ms;                                       // engine 9 scales a copy of this for each stage's map
    u.stance0 = MS.STANCE_BY_ID[f.stance] ? f.stance : u.ms.stance;
    u.escortUid = f.escort || null;
  });
  const turbo = Math.max(0, (input.ship && input.ship.turbo) | 0);
  // Engine 9: the Captain's flagship, a capital ship on side 'p' for the Space Battles (force index input.force.length).
  // It is not in force (nor in the returned units); its hull points carry from one space stage to the next.
  let flag = null;
  {
    const sh = input.ship || {}, FS = v9 && typeof sh.hull === 'string' && FLAGSHIP[sh.hull] ? FLAGSHIP[sh.hull] : null;
    if (FS) {
      const lv = sh.tracks || {}, lvl = (k) => Math.max(0, lv[k] | 0), under = (sh.repair | 0) > 0;
      const pct = Number.isInteger(sh.hullPct) ? Math.max(0, Math.min(100, sh.hullPct)) : 100;
      let hp = pct > 0 ? Math.max(1, Math.floor((FS.hp * pct) / 100)) : 0;   // any hull left fights, if only with 1 point
      if (under) hp = Math.min(hp, FS.hp >> 1);
      if (hp > 0) flag = {
        side: 'p', idx: input.force.length, uid: 'flagship', flag: true, alive: 1, start: 1, dmg: FS.hp - hp,
        def: { id: 'flagship', arm: 'capital', size: 1, slack: 0, mhp: FS.hp, atk: under ? FS.atk >> 1 : FS.atk, armor: FS.armor + SHIELD_ARMOR * lvl('shields'), spd: FS.spd, meters: HULL_BY_ID[sh.hull].meters, vs: {} },
        atkPct: 100 + TURBO_ATK_PCT * lvl('turbo'), armorAdd: 0, envs: [], pen: 100, from: 0, solo: false, led: false,
        msBase: { move: MS.FLAG_MOVE, range: MS.FLAG_RANGE, stance: 'hold' }, stance0: sh.stance === 'advance' ? 'advance' : 'hold', escortUid: null,
        shots: FS.shots, pd: lvl('pd'), per: FS.launch + lvl('flight'), crippled: false, fought: false, dmg0: FS.hp - hp,
      };
      if (flag) flag.ms = flag.msBase;
    }
  }
  let sFled = null;                                    // the stage being fought: { idx: [enemy index...], pts, of } (engine 9)
  let sBoard = null, sFoes = null;                     // section 13: an enemy capital ship in the fight at the boarding turn, and the stage's enemies
  const retreatPct = (RETREAT[input.retreat] || RETREAT.never).pct;
  const env = input.env || 'temperate';
  const DMG = Number.isInteger(input.dmgPct) ? input.dmgPct : MS.MAP_DMG_PCT;   // input.dmgPct is for the simulators only

  const hit = (atk, atkPct, effPct, vsPct, pct, t, extra = 0) => {
    const rnd = 85 + rng.int(31);
    const raw = Math.floor((atk * atkPct * effPct * vsPct * rnd * pct) / 1e10);
    return Math.max(1, Math.floor((raw * DMG * 100) / ((100 + t.def.armor + t.armorAdd + extra) * (t.tough || 100))));
  };
  const wound = (t, d) => {
    let down = 0;
    t.dmg += d;
    while (t.alive > 0 && t.dmg >= t.def.mhp) { t.alive--; t.dmg -= t.def.mhp; down++; }
    if (t.alive <= 0) t.dmg = 0;
    return down;
  };

  function runStage(st, i, space) {
    const th = THEATERS[st.theater];
    sFled = { idx: [], pts: 0, of: 0 }; sBoard = null;
    if (rt) clock = 0;
    const defend = v9 && !!st.defend;                                                  // an attack on the flagship (section 13)
    const watch = defend && st.theater === 'space' ? (input.stages[i + 1] || {}).boardAfter | 0 : 0;   // the boarding turn to check
    // ---- the map
    let map, flip;
    const given = st.map && MAP_BY_ID[st.map.id];
    if (given && given.theater === st.theater && (v9 || !given.cls)) { map = given; flip = st.map.flip ? 1 : 0; }
    else {
      const want = v9 ? (input.mapClass === 1 || input.mapClass === 2 ? input.mapClass : 1) : 0;
      const list = MAPS_BY_CLASS[want][st.theater]; map = list[rng.int(list.length)]; flip = rng.int(2);
    }
    const rows = flip ? map.rows.slice().reverse() : map.rows;
    const W = rows[0].length, H = rows.length, D = deployCols(W), N = W * H;
    // Engine 9: the map's size class sets the scale of everything measured in tiles (class 0 = the old numbers).
    const K = v9 ? map.cls || 0 : 0, KC = MS.MAP_CLASS[K];
    const tiles = (n) => (K ? MS.scaleTiles(n, KC.range) : n);                        // a distance that scales like range
    const steps = (n) => (K ? MS.scaleTiles(n, KC.move) : n);                         // ... like move
    const HIGH_RANGE = tiles(1), ADJ = tiles(1), REVEAL = tiles(MS.REVEAL_RANGE), HOLD_R = steps(MS.HOLD_CLEAR), PASS_MIN = steps(2), OBJ_NEAR = steps(3);
    const BAND = KC.band;
    let LAST_TURN = v9 ? KC.turns : MS.MAX_TURNS;
    const T = (c, r) => (c < 0 || r < 0 || c >= W || r >= H ? '#' : rows[r][c]);
    let obj = null;
    for (let r = 0; r < H && !obj; r++) for (let c = 0; c < W; c++) if (rows[r][c] === 'O') { obj = [c, r]; break; }
    const captures = !!obj && CAPTURE_THEATERS.includes(st.theater);
    // Section 13: aboard the flagship the enemy goes for the objective and the Captain defends it.
    const inside = defend && captures, holder = inside ? 'e' : 'p';
    if (inside) LAST_TURN = MS.DEFEND_TURNS[K] || MS.DEFEND_TURNS[1];
    const occ = new Array(N).fill(null);
    // Engine 9: walkers stand on a layer of their own (occW), over infantry and officers (soft units), who may share
    // their tiles. Before 9 walkers are in occ like everyone else and occW is never written.
    const occW = v9 ? new Array(N).fill(null) : null;
    const soft = (u) => u.def.arm === 'infantry' || u.def.arm === 'hero';
    const ver = { p: 0, e: 0, r: 0 };                                                        // bumped whenever a side's tiles change

    // ---- the two sides
    const mine = force.filter(u => th.arms.includes(u.def.arm) && u.alive > 0 && u.from <= i);
    const squad = mine.slice();                                                        // the force's own units (no flagship)
    // Engine 9: the flagship fights a Space Battle the Captain sends starfighters to.
    let fl = flag && st.theater === 'space' && !flag.crippled && (mine.length || defend) ? flag : null;   // under attack she fights alone if she must
    if (fl) mine.push(fl);
    const fp = input.foePct && Number.isInteger(input.foePct[i]) && input.foePct[i] > 0 ? input.foePct[i] : 100;
    const foes = sFoes = st.enemies.map((e, idx) => { const u = enemyUnit(e, idx); u.ms = u.msBase = MS.mapStat(u.def, null); u.stance0 = u.ms.stance; u.atkPct = Math.floor((u.atkPct * fp) / 100); u.tough = fp; return u; });
    const hostile = env !== 'temperate' && ENV_THEATERS.includes(st.theater);
    for (const u of force) u.pen = hostile && ENV_ARMS.includes(u.def.arm) && !u.envs.includes(env) ? ENV_PENALTY_PCT : 100;
    for (const u of mine.concat(foes)) {
      u.on = false; u.c = -1; u.r = -1; u.f = u.side === 'p' ? 0 : 2;
      // Engine 9: move and range scaled to the map; capital ships take a footprint by length and turn slowly (u.cap).
      if (v9) u.ms = { ...u.msBase, move: steps(u.msBase.move), range: tiles(u.msBase.range) };
      u.walker = !!u.ms.big; u.cap = v9 && u.def.arm === 'capital';
      u.len = u.walker ? 2 : u.cap ? MS.footprint(u.def.meters, K) : 1;
      u.big = u.len > 1; u.hid = !!u.ms.hidden; u.reacted = false; u.fired = false; u.roused = false; u.turned = false; u.last = null;
      u.kit = u.side === 'e' || (u.def.arm === 'infantry' && u.envs.includes(env));     // at home on this planet's rough ground
      u.stance = u.stance0 === 'flank' ? (u.idx % 2 ? 'flank_r' : 'flank_l') : u.stance0;
      if (u.ms.move === 0 && u.stance !== 'overwatch') u.stance = 'hold';
      // Section 13: aboard, every attacker that moves heads for the objective; defenders given no stance hold.
      if (inside && u.ms.move > 0) { if (u.side === 'e') u.stance = 'assault'; else if (!u.flag && !MS.STANCE_BY_ID[input.force[u.idx].stance]) u.stance = 'hold'; }
    }
    if (sup.id === 'intel') for (const u of foes) u.hid = false;
    const others = (u) => (u.side === 'p' ? foes : mine);
    const friends = (u) => (u.side === 'p' ? mine : foes);
    const live = (list) => list.filter(u => u.alive > 0 && u.on);
    const anyAlive = (list) => list.some(u => u.alive > 0 && !u.gone);                 // gone: jumped to hyperspace (engine 9)

    // ---- geometry
    const rearOf = (c, r, f) => [c - DIR[f][0], r - DIR[f][1]];
    // A unit's tiles: its front tile (u.c, u.r) and, for a multi-tile unit (an AT-AT, an engine 9 capital ship), the
    // u.len - 1 tiles behind it along its facing.
    const tilesOf = (u) => {
      if (!u.big) return [[u.c, u.r]];
      const out = [], d = DIR[u.f];
      for (let k = 0; k < u.len; k++) out.push([u.c - d[0] * k, u.r - d[1] * k]);
      return out;
    };
    const layer = (u) => (occW && u.walker ? occW : occ);
    const put = (u) => { ver[u.side]++; const L = layer(u); for (const [c, r] of tilesOf(u)) L[r * W + c] = u; };
    const lift = (u) => { ver[u.side]++; const L = layer(u); for (const [c, r] of tilesOf(u)) if (L[r * W + c] === u) L[r * W + c] = null; };
    // Engine 9: is tile n taken, for u (u itself never counts)? A walker is kept off by other walkers and by every
    // unit that is not soft; a soft unit only by other units on the ground layer; anything else by both layers.
    const takenFor = (u, n) => {
      const o = occ[n];
      if (u.walker) { const w = occW[n]; return (!!w && w !== u) || (!!o && o !== u && !soft(o)); }
      if (o && o !== u) return true;
      if (soft(u)) return false;
      const w = occW[n]; return !!w && w !== u;
    };
    const bigOk = (ch) => ch === '.' || ch === '=' || ch === 'O';                       // where a walker's feet fit
    // Cost of entering a tile, in move points (STEP per point of move). 0 = cannot.
    const stepCost = (u, c, r) => {
      const ch = T(c, r);
      if (ch === '#') return 0;
      if (u.ms.jump) return STEP;
      if (ch === '=') return u.def.arm === 'infantry' || u.def.arm === 'armor' ? ROAD : STEP;
      if (ch === 'c') return u.def.arm === 'armor' ? 2 * STEP : STEP;
      if (ch === 'h') return 2 * STEP;
      if (ch === '~') return u.ms.ignoreRough || u.kit ? STEP : 2 * STEP;
      return STEP;
    };
    // The tile of t nearest to (c, r).
    const nearTile = (t, c, r) => {
      if (!t.big) return [t.c, t.r];
      const d = DIR[t.f];
      let bc = t.c, br = t.r, bd = cheb(c, r, bc, br);
      for (let k = 1; k < t.len; k++) { const x = t.c - d[0] * k, y = t.r - d[1] * k, dd = cheb(c, r, x, y); if (dd < bd) { bc = x; br = y; bd = dd; } }
      return [bc, br];
    };
    // Line of sight between two tiles; a and t are the units at its ends (they do not block it).
    // Walls never move, so whether a wall cuts the line is worked out once per pair of tiles (wallLos: 0 not yet known,
    // 1 clear, 2 blocked). Only multi-tile units block as well, so the line is walked again only when the stage has one.
    const wallLos = new Uint8Array(N * N);
    const hasBig = mine.some(u => u.big) || foes.some(u => u.big);
    const los = (c0, r0, c1, r1, a, t) => {
      if (r0 > r1 || (r0 === r1 && c0 > c1)) { let x = c0; c0 = c1; c1 = x; x = r0; r0 = r1; r1 = x; }
      const key = (r0 * W + c0) * N + r1 * W + c1;
      let wl = wallLos[key];
      if (wl === 2) return false;
      if (wl === 1 && !hasBig) return true;
      const dx = Math.abs(c1 - c0), dy = r1 - r0, sx = c0 < c1 ? 1 : -1;
      let err = dx - dy, c = c0, r = r0, clear = true;
      for (;;) {
        if (c === c1 && r === r1) break;
        const e2 = 2 * err;
        if (e2 > -dy) { err -= dy; c += sx; }
        if (e2 < dx) { err += dx; r += 1; }
        if (c === c1 && r === r1) break;
        if (rows[r][c] === '#') { wallLos[key] = 2; return false; }
        if (clear) {
          const o = occ[r * W + c]; if (o && o.big && o !== a && o !== t) clear = false;
          if (occW) { const w = occW[r * W + c]; if (w && w !== a && w !== t) clear = false; }   // engine 9: walkers block from their own layer
        }
      }
      wallLos[key] = 1;
      return clear;
    };
    // Can a, standing at (c, r), shoot t?
    const canShoot = (a, c, r, t) => {
      if (t.alive <= 0 || !t.on || t.hid) return false;
      let tc = t.c, tr = t.r;
      if (t.big) { const q = nearTile(t, c, r); tc = q[0]; tr = q[1]; }
      const range = a.ms.range + (rows[r][c] === 'h' && rows[tr][tc] !== 'h' ? HIGH_RANGE : 0);
      if (cheb(c, r, tc, tr) > range) return false;
      return a.ms.arc || los(c, r, tc, tr, a, t);
    };
    // Where a shot from (c, r) lands on t: 0 front, 1 flank, 2 rear.
    const arcOf = (c, r, t, tc, tr) => {
      if (t.ms.move === 0) return 0;                                                   // emplacements cover every side
      const d = DIR[t.f], dx = c - tc, dy = r - tr;
      const dot = dx * d[0] + dy * d[1], cross = Math.abs(dx * d[1] - dy * d[0]);
      if (dot >= cross) return 0;
      return -dot > cross ? 2 : 1;
    };
    const faceTo = (dx, dy) => (Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 2) : dy > 0 ? 1 : 3);
    // Which side of something facing f the offset (dx, dy) lies on: 0 front, 1 flank, 2 rear (the same cones as arcOf).
    const sideOf = (f, dx, dy) => { const d = DIR[f], dot = dx * d[0] + dy * d[1], cross = Math.abs(dx * d[1] - dy * d[0]); return dot >= cross ? 0 : -dot > cross ? 2 : 1; };
    // Engine 9 capital ships fire from their middle tile and never into their own rear arc.
    const midOf = (c, r, f, len) => { const h = (len - 1) >> 1; return [c - DIR[f][0] * h, r - DIR[f][1] * h]; };
    const gunOf = (u) => (u.cap ? midOf(u.c, u.r, u.f, u.len) : [u.c, u.r]);
    const inArc = (a, c, r, f, t) => { if (!a.cap) return true; const [tc, tr] = nearTile(t, c, r); return sideOf(f, tc - c, tr - r) !== 2; };
    // Can a shoot t from where it stands, as it faces now?
    const canHit = (a, t) => { const [c, r] = gunOf(a); return canShoot(a, c, r, t) && inArc(a, c, r, a.f, t); };
    // Infantry directly behind a walker of their own side are covered by it (engine 9: and those standing under it).
    const behindWalker = (t) => friends(t).some(w => w.walker && w.alive > 0 && w.on && w !== t && ((w.c - DIR[w.f][0] * w.len === t.c && w.r - DIR[w.f][1] * w.len === t.r)
      || (occW && ((w.c === t.c && w.r === t.r) || (w.c - DIR[w.f][0] === t.c && w.r - DIR[w.f][1] === t.r)))));

    const beat = (k, w, at, who) => emit({ t: 'beat', k, w, at, who });
    const seen = {};                                                                   // once-per-stage beats
    const once = (k) => (seen[k] ? false : (seen[k] = true));
    const reveal = (u) => { if (!u.hid) return; u.hid = false; ver.r++; emit({ t: 'reveal', s: u.side, u: u.idx }); beat('reveal', 6, [u.c, u.r], [[u.side, u.idx]]); };
    const revealNear = () => {
      for (const u of mine.concat(foes)) {
        if (!u.hid || u.alive <= 0 || !u.on) continue;
        if (others(u).some(o => o.alive > 0 && o.on && cheb(u.c, u.r, ...nearTile(o, u.c, u.r)) <= REVEAL)) reveal(u);
      }
    };
    const fallen = (t, by) => {
      if (t.alive > 0) return;
      lift(t);
      if (t.flag) {                                                                    // the flagship is crippled, never destroyed
        t.crippled = true;
        emit({ t: 'crippled', u: t.idx, c: t.c, r: t.r });
        beat('crippled', 10, [t.c, t.r], by ? [['p', t.idx], [by.side, by.idx]] : [['p', t.idx]]);
        return;
      }
      if (t.side === 'p' && (t.solo || t.led)) beat('officer', 10, [t.c, t.r], [['p', t.idx]]);
      else beat('wipe', t.side === 'p' ? 8 : 6, [t.c, t.r], by ? [[t.side, t.idx], [by.side, by.idx]] : [[t.side, t.idx]]);
      const left = fl ? live(squad) : live(mine);
      if (left.length === 1 && live(foes).length >= 3 && once('laststand')) beat('laststand', 9, [left[0].c, left[0].r], [['p', left[0].idx]]);
    };

    // One shot from a at t. pct scales it (overwatch, set fire).
    const shoot = (a, t, pct, ow) => {
      const [gc, gr] = gunOf(a);
      const [tc, tr] = nearTile(t, gc, gr);
      const ar = arcOf(gc, gr, t, tc, tr);
      let k = 0, extra = 0;
      if (ar === 1) { k |= 1; pct = mul(pct, 100 + (a.ms.flankPct || MS.FLANK_PCT)); }
      else if (ar === 2) { k |= 2; pct = mul(pct, 100 + MS.REAR_PCT); }
      else if (!t.big && (T(tc, tr) === 'c' || behindWalker(t))) { k |= 4; extra = MS.COVER_ARMOR; }
      if (T(gc, gr) === 'h' && T(tc, tr) !== 'h') { k |= 8; pct = mul(pct, 100 + MS.HIGH_PCT); }
      if (cheb(gc, gr, tc, tr) <= ADJ) {
        const adj = (a.ms.adjPct !== undefined ? a.ms.adjPct : a.def.arm === 'infantry' || a.def.arm === 'hero' ? MS.ADJ_PCT : 0) + (a.side === 'p' && doc.id === 'shock' ? MS.SHOCK_ADJ_PCT : 0);
        if (adj) { k |= 16; pct = mul(pct, 100 + adj); }
      }
      if (ow) k |= 32;
      if (a.side === 'p' && sup.id === 'intel' && !a.fired) pct = mul(pct, 100 + MS.INTEL_FIRST_SHOT_PCT);   // ISB intercepts: each unit's first shot of the stage
      a.fired = true;
      const d = hit(a.def.atk, a.atkPct, efficacy(a.alive, a.def.size, a.def.slack), (a.def.vs && a.def.vs[t.def.arm]) || 100, mul(pct, a.pen || 100), t, extra);
      const down = wound(t, d);
      reveal(a);
      emit({ t: 'shot', s: a.side, u: a.idx, to: t.idx, dmg: d, down, alive: t.alive, k });
      if (!a.big && !a.cap && a.ms.move > 0) a.f = faceTo(tc - a.c, tr - a.r);   // a capital ship turns only on its own activation
      a.last = t;
      if (once('contact')) beat('contact', 5, [tc, tr], [[a.side, a.idx], [t.side, t.idx]]);
      if (ow) beat('overwatch', 5, [tc, tr], [[a.side, a.idx], [t.side, t.idx]]);
      if (a.walker) beat('walker', 6, [a.c, a.r], [[a.side, a.idx]]);
      if (a.side === 'p' && (k & 3) && once('flank')) beat('flank', 7, [a.c, a.r], [[a.side, a.idx], [t.side, t.idx]]);
      // A unit told to hold that is being shot by something it cannot answer goes after it.
      // (Not the flagship: its stance is the Captain's order and stays so.)
      if (t.alive > 0 && (t.stance === 'hold' || t.stance === 'overwatch') && t.ms.move > 0 && !t.flag && !canHit(t, a)) t.roused = true;
      fallen(t, a);
    };

    // ---- placement
    const zone = (side) => (side === 'p' ? [0, D - 1] : [W - D, W - 1]);
    // Does u fit with its front tile at (c, r), facing f? (u itself must be lifted off the map first.)
    const fits = (u, c, r, f = u.f) => {
      if (T(c, r) === '#' || (occW ? takenFor(u, r * W + c) : occ[r * W + c])) return false;
      if (!u.big) return true;
      const d = DIR[f];
      for (let k = 0; k < u.len; k++) { const x = c - d[0] * k, y = r - d[1] * k; if (!bigOk(T(x, y)) || (k && (occW ? takenFor(u, y * W + x) : occ[y * W + x]))) return false; }
      return true;
    };
    const reserves = { p: [], e: [] };
    const placeSide = (list, side, wanted) => {
      const [z0, z1] = zone(side), front = side === 'p' ? z1 : z0;
      const set = (u, c, r) => { u.c = c; u.r = r; u.on = true; put(u); };
      const auto = [];
      for (const u of list) {
        const w = wanted && wanted[u.uid];
        if (Array.isArray(w) && Number.isInteger(w[0]) && Number.isInteger(w[1]) && w[0] >= z0 && w[0] <= z1 && w[1] >= 0 && w[1] < H && fits(u, w[0], w[1])) set(u, w[0], w[1]);
        else auto.push(u);
      }
      for (const u of auto) {
        let best = null, bs = 0;
        for (let r = 0; r < H; r++) for (let c = z0; c <= z1; c++) {
          if (!fits(u, c, r)) continue;
          const ch = T(c, r), depth = Math.abs(c - front), arm = u.def.arm;
          let s = 0;
          if (u.big) s += depth === 0 ? 4 : 0;
          else if (arm === 'armor') s += (depth === 0 ? 4 : 0) + (ch === 'c' ? -2 : 2);
          else if (arm === 'structure') s += (ch === 'c' ? 3 : 0) + (ch === 'h' ? 2 : 0);
          else if (arm === 'infantry' || arm === 'hero') {
            if (u.ms.set || u.msBase.range >= 5) s += (ch === 'h' ? 4 : 0) + (ch === 'c' ? 2 : 0) + depth;
            else s += (ch === 'c' ? 3 : 0) + (ch === 'h' ? 1 : 0) + (depth === 1 ? 1 : 0) + (u.solo ? depth : 0);
          } else s += depth === 0 ? 1 : 0;                                              // fighters and capital ships: forward
          if (side === 'e' && obj && !inside) { const near = Math.max(0, OBJ_NEAR - cheb(c, r, obj[0], obj[1])); s += near * (arm === 'structure' ? 4 : 2); }
          if (side === 'p' && inside) s += 2 * Math.max(0, OBJ_NEAR - cheb(c, r, obj[0], obj[1]));   // section 13: defenders gather round the objective
          s = s * 4 - Math.abs(2 * r - (H - 1));                                        // then toward the middle rows
          if (!best || s > bs) { best = [c, r]; bs = s; }
        }
        if (best) set(u, best[0], best[1]); else reserves[side].push(u);
      }
    };
    // Section 13: enemy fighters marked hangar wait aboard their capital ships (stage.foeLaunch), off the map.
    const foeQ = defend && st.theater === 'space' && st.foeLaunch > 0 ? foes.filter(u => st.enemies[u.idx].hangar && u.def.arm === 'fighter') : [];
    placeSide(foeQ.length ? foes.filter(u => !foeQ.includes(u)) : foes, 'e', null);
    // Engine 9: the flagship goes first, facing east with its bow in the deploy zone: where the Captain put it, else
    // with its stern on column 0 in the middle row (the nearest row that takes it, alternating below and above), else
    // the first place in the zone that takes it (column by column from the back, rows top down). Nowhere: it stays out.
    let hangar = [], first = mine;
    if (fl) {
      const [z0, z1] = zone('p'), back = z0 + fl.len - 1, want = input.place && input.place[i] && input.place[i].flagship;
      const okAt = (c, r) => Number.isInteger(c) && Number.isInteger(r) && c >= back && c <= z1 && r >= 0 && r < H && fits(fl, c, r, 0);
      let at = Array.isArray(want) && okAt(want[0], want[1]) ? [want[0], want[1]] : null;
      for (let k = 0; k < H && !at; k++) { const r = ((H - 1) >> 1) + (k % 2 ? (k + 1) >> 1 : -(k >> 1)); if (okAt(back, r)) at = [back, r]; }
      for (let c = back; c <= z1 && !at; c++) for (let r = 0; r < H && !at; r++) if (okAt(c, r)) at = [c, r];
      if (at) { fl.f = 0; fl.c = at[0]; fl.r = at[1]; fl.on = true; fl.fought = true; put(fl); }
      else { mine.pop(); fl = null; }
    }
    if (fl) {
      // Squadrons launch over turns: the first fl.per (in launch order) start on the map, the rest wait in the hangar.
      const order = [], want = input.launch && Array.isArray(input.launch[i]) ? input.launch[i] : [];
      for (const uid of want) { const u = squad.find(x => x.uid === uid); if (u && !order.includes(u)) order.push(u); }
      for (const u of squad) if (!order.includes(u)) order.push(u);
      first = order.slice(0, fl.per); hangar = order.slice(fl.per);
    }
    // Section 13: aboard, units that went on the mission (force[i].late) come in through the doors later.
    const lateQ = inside ? squad.filter(u => (input.force[u.idx].late | 0) > 0) : [], lateIn = new Set();
    const lateAt = (u) => 1 + (input.force[u.idx].late | 0);
    // The rows the late units try, in order: nearest row H/4 or H-1-H/4 first (ties: the lower row number).
    const dq = H >> 2, DOORS = lateQ.length ? Array.from({ length: H }, (_, r) => r).sort((a, b) => Math.min(Math.abs(a - dq), Math.abs(a - (H - 1 - dq))) - Math.min(Math.abs(b - dq), Math.abs(b - (H - 1 - dq))) || a - b) : null;
    placeSide(first.filter(u => !u.flag && !lateQ.includes(u)), 'p', input.place && input.place[i]);
    const sev = {
      t: 'stage', i, theater: st.theater, map: map.id, flip, w: W, h: H,
      p: squad.filter(u => u.on).map(u => ({ u: u.idx, c: u.c, r: u.r, f: u.f, hid: u.hid ? 1 : 0 })),
      e: foes.map(u => ({ type: u.def.id, vet: st.enemies[u.idx].vet || 0, alive: u.alive, c: u.c, r: u.r, f: u.f, hid: u.hid ? 1 : 0 })),
      pen: mine.filter(u => u.pen < 100).map(u => u.idx), res: { p: reserves.p.map(u => u.idx), e: reserves.e.map(u => u.idx) },
    };
    if (v9) {
      // Engine 9: the size class, meters per tile, the turn limit, and the footprint (len, in tiles) of every multi-tile unit.
      sev.cls = K; sev.mpt = KC.mpt; sev.turns = LAST_TURN;
      sev.p.forEach((x) => { const u = force[x.u]; if (u.len > 1) x.len = u.len; });
      sev.e.forEach((x, n) => { if (foes[n].len > 1) x.len = foes[n].len; });
      if (fl) {
        sev.flag = { u: fl.idx, c: fl.c, r: fl.r, f: fl.f, len: fl.len, vlen: MS.visualLen(fl.def.meters, K), hp: hpLeft(fl), max: fl.def.mhp, stance: fl.stance };
        sev.launch = { per: fl.per, q: hangar.map(u => u.idx) };
      }
      if (defend) sev.defend = 1;
      // Engine 11, real time: suggested ticks per second at 1x, ticks per old turn, and the stage's time limit in ticks.
      if (rt) sev.rt = { tps: MS.RT.tps, turn: MS.RT.turn, limit: LAST_TURN * MS.RT.turn };
      if (lateQ.length) sev.late = lateQ.map(u => ({ u: u.idx, at: lateAt(u) }));
      if (foeQ.length) sev.foeLaunch = { per: st.foeLaunch, q: foeQ.map(u => u.idx) };
    }
    emit(sev);
    beat('open', 6, [D, (H - 1) >> 1], []);
    if (!mine.length) return 'lost';
    // The flagship's hull points stay out of the withdrawal sums (squad = everyone but the flagship).
    const startHp = squad.reduce((n, u) => n + u.start * u.def.mhp, 0);
    const foeHp0 = foes.reduce((n, u) => n + u.start * u.def.mhp, 0);
    if (v9 && st.theater === 'space') for (const u of foes) sFled.of += u.def.pts | 0;
    revealNear();

    // ---- support fire
    const pickAlive = (list) => { const a = live(list); return a.length ? a[rng.int(a.length)] : null; };
    const supHit = (t, atk, pct) => { const d = hit(atk, 100, 100, 100, pct, t), down = wound(t, d); return { s: t.side, u: t.idx, dmg: d, down, alive: t.alive }; };
    const supEv = (k, u, tiles, targets, atkOf) => {
      const hits = targets.map(t => atkOf(t));
      emit({ t: 'sup', k, u, tiles, hits });
      beat(k === 'air' || k === 'strafe' ? 'strafe' : 'orbital', k === 'air' || k === 'strafe' ? 7 : 8, tiles[0], targets.map(t => [t.side, t.idx]));
      for (const t of targets) fallen(t, null);
    };
    // A strafing band: BAND rows from r down (one row on the old maps).
    const rowTiles = (r) => { const out = []; for (let y = r; y < r + BAND; y++) for (let c = 0; c < W; c++) out.push([c, y]); return out; };
    const inRow = (list, r) => live(list).filter(u => tilesOf(u).some(x => x[1] >= r && x[1] < r + BAND));
    const orbital = (pct) => {                                                         // one strike, by the bombardment plan
      let t = null;
      if (planId === 'concentrate') { for (const f of live(foes)) if (!t || hpLeft(f) > hpLeft(t)) t = f; }
      else t = pickAlive(foes);
      if (!t) return;
      supEv('orb', -1, [[t.c, t.r]], [t], (x) => supHit(x, ORBITAL_ATK, pct));
    };
    const dangerClose = () => {                                                        // on the enemy nearest our line; everything beside it is hit too
      let t = null, td = FAR;
      for (const f of live(foes)) { let d = FAR; for (const m of live(mine)) d = Math.min(d, cheb(m.c, m.r, ...nearTile(f, m.c, m.r))); if (d < td) { t = f; td = d; } }
      if (!t) return;
      const tiles = [[t.c, t.r]], near = (u) => tilesOf(u).some(x => cheb(x[0], x[1], t.c, t.r) <= 1);
      supEv('close', -1, tiles, live(foes).filter(near).concat(live(mine).filter(near)), (x) => (x.side === 'e' ? supHit(x, ORBITAL_ATK, 150) : supHit(x, DANGER_CLOSE_ATK, 100)));
    };
    let barrageCol = -1;
    const ground = st.theater === 'ground';
    if (ground && space === 'won') {
      for (const f of force) {
        if (f.def.arm !== 'fighter' || f.alive <= 0) continue;
        let row = input.airRow && Number.isInteger(input.airRow[i]) && input.airRow[i] >= 0 && input.airRow[i] < H ? input.airRow[i] : -1;
        if (row > H - BAND) row = H - BAND;
        if (row < 0) { let n = 0; for (let r = 0; r <= H - BAND; r++) { const k = inRow(foes, r).length; if (k > n) { n = k; row = r; } } }
        if (row < 0) break;
        const pct = mul(f.def.support, MS.STRAFE_ROW_PCT), eff = efficacy(f.alive, f.def.size, f.def.slack);
        supEv('air', f.idx, rowTiles(row), inRow(foes, row), (t) => { const d = hit(f.def.atk, f.atkPct, eff, (f.def.vs && f.def.vs[t.def.arm]) || 100, pct, t), down = wound(t, d); return { s: 'e', u: t.idx, dmg: d, down, alive: t.alive }; });
      }
    }
    if (ground && space !== 'lost') {
      if (planId === 'spread' || planId === 'concentrate') for (let n = 0; n < turbo; n++) orbital(100);
      if (planId === 'barrage' && turbo > 0) { barrageCol = W; for (const f of live(foes)) for (const x of tilesOf(f)) barrageCol = Math.min(barrageCol, x[0]); }
    }
    // Support that lands at the start of a turn.
    const turnSupport = (turn) => {
      if (!ground) return;
      if (space === 'lost' && (turn === 1 || turn === 3)) {
        const rowsHeld = []; for (let r = 0; r < H; r++) if (inRow(mine, r).length) rowsHeld.push(r);
        if (rowsHeld.length) { const r = Math.min(rowsHeld[rng.int(rowsHeld.length)], H - BAND); supEv('strafe', -1, rowTiles(r), inRow(mine, r), (t) => supHit(t, STRAFE_ATK, 100)); }
      }
      if (space === 'lost') return;
      if (planId === 'danger' && turn >= 2 && turn - 2 < turbo) dangerClose();
      if (planId === 'barrage' && turn <= turbo) {
        const c = barrageCol + (turn - 1) * BAND, c1 = Math.min(W, c + BAND);         // BAND columns a strike (one on the old maps)
        if (c >= 0 && c < W) { const tiles = []; for (let x = c; x < c1; x++) for (let r = 0; r < H; r++) tiles.push([x, r]); supEv('barrage', -1, tiles, live(foes).concat(live(mine)).filter(u => tilesOf(u).some(x => x[0] >= c && x[0] < c1)), (t) => supHit(t, ORBITAL_ATK, MS.BARRAGE_PCT)); }
      }
    };

    // ---- movement
    // Path searches are Dijkstra on a binary heap keyed cost * N + tile, so tiles leave the queue in exactly the
    // order the original linear scan took them (cheapest first, then lowest index): the same costs and the same
    // paths, ties included. Buffers are allocated once per stage (the engine also runs in a slow interpreter).
    const heap = new Int32Array(5 * N + 8);
    let heapN = 0;
    const hpush = (k) => {
      let i = heapN++;
      while (i > 0) { const p = (i - 1) >> 1; if (heap[p] <= k) break; heap[i] = heap[p]; i = p; }
      heap[i] = k;
    };
    const hpop = () => {
      const top = heap[0], k = heap[--heapN];
      let i = 0;
      for (;;) {
        let ch = 2 * i + 1;
        if (ch >= heapN) break;
        if (ch + 1 < heapN && heap[ch + 1] < heap[ch]) ch++;
        if (heap[ch] >= k) break;
        heap[i] = heap[ch]; i = ch;
      }
      if (heapN > 0) heap[i] = k;
      return top;
    };
    const rCost = new Int32Array(N), rPrev = new Int32Array(N), rGen = new Int32Array(N), done = new Uint8Array(N);
    let gen = 0;
    // Cheapest way from u to every tile it can reach within `budget` move points. Friends can be walked past; enemies
    // cannot. -> { cost, prev, list }: list = the tiles reached, in index order; cost and prev are valid for those only.
    // (rGen marks the entries written by this search, so nothing is cleared between searches.)
    const reach = (u, budget) => {
      PROF.reach++;
      gen++; heapN = 0;
      const s = u.r * W + u.c, list = [], cg = costGrid(u);
      rCost[s] = 0; rPrev[s] = -1; rGen[s] = gen; hpush(s);
      while (heapN) {
        const key = hpop(), at = key % N;
        if (rGen[at] === -gen) continue;                                               // settled already
        const ca = (key - at) / N;
        if (ca > budget) break;
        rGen[at] = -gen; list.push(at);
        const c = at % W;
        for (let d = 0; d < 4; d++) {
          if ((d === 0 && c === W - 1) || (d === 2 && c === 0)) continue;
          const n = at + (d === 0 ? 1 : d === 2 ? -1 : d === 1 ? W : -W);
          if (n < 0 || n >= N) continue;
          const sc = cg[n];
          if (!sc) continue;
          const o = occ[n];
          if (o && o !== u && (o.side !== u.side || o.big)) continue;
          if (occW && occW[n] && occW[n] !== u && !soft(u)) continue;                // engine 9: only the soft walk under a walker
          const g = rGen[n];
          if (g === -gen) continue;
          if (g !== gen || ca + sc < rCost[n]) { rCost[n] = ca + sc; rPrev[n] = at; rGen[n] = gen; hpush(rCost[n] * N + n); }
        }
      }
      list.sort((a, b) => a - b);
      return { cost: rCost, prev: rPrev, list };
    };
    // How u moves, as far as a path search cares (stepCost reads nothing else).
    const profileOf = (u) => (u.ms.jump ? 0 : 1 + (u.def.arm === 'infantry' ? 0 : u.def.arm === 'armor' ? 2 : 4) + (u.ms.ignoreRough || u.kit ? 1 : 0));
    // stepCost of every tile for u's profile, worked out once per stage.
    const grids = [];
    const costGrid = (u) => {
      const k = profileOf(u);
      if (!grids[k]) { const g = new Int8Array(N); for (let n = 0; n < N; n++) g[n] = stepCost(u, n % W, (n - (n % W)) / W); grids[k] = g; }
      return grids[k];
    };
    // Distance of every tile from the nearest of `sources`, for u, ignoring other units. into = the array to fill.
    const field = (u, sources, into) => {
      const cost = into || new Int32Array(N);
      PROF.field++;
      cost.fill(FAR); done.fill(0); heapN = 0;
      for (const [c, r] of sources) if (c >= 0 && r >= 0 && c < W && r < H) { const n = r * W + c; if (cost[n]) { cost[n] = 0; hpush(n); } }
      while (heapN) {
        const key = hpop(), at = key % N;
        if (done[at]) continue;
        done[at] = 1;
        const c = at % W, r = (at - c) / W, here = stepCost(u, c, r) || STEP, ca = cost[at];
        for (let d = 0; d < 4; d++) {
          const nc = c + DIR[d][0], nr = r + DIR[d][1];
          if (!stepCost(u, nc, nr)) continue;
          const n = nr * W + nc;
          if (ca + here < cost[n]) { cost[n] = ca + here; hpush(cost[n] * N + n); }
        }
      }
      return cost;
    };
    // Fields toward the enemy and toward the objective are shared by every unit that moves alike, until something on
    // the side they lead to moves, arrives or falls (ver counts those changes per side). Same numbers, computed less often.
    const fieldMemo = {}, scratch = new Int32Array(N);
    const sharedField = (u, kind) => {
      const tgtSide = u.side === 'p' ? 'e' : 'p', key = profileOf(u) + kind + u.side, v = kind === 'obj' ? 0 : ver[tgtSide];
      let m = fieldMemo[key];
      if (m && m.v === v) return m.cost;
      if (!m) m = fieldMemo[key] = { v: -1, cost: new Int32Array(N) };
      field(u, kind === 'obj' ? [obj] : kind === 'flag' ? tilesOf(fl) : foeTiles(u), m.cost);
      m.v = v;
      return m.cost;
    };
    // Engine 9: the flagship's hunters. In a Space Battle with the flagship afloat, enemy capital ships and enemy units
    // with an attack bonus against capital ships (Y-wings, Hyena bombers) go for her: of the targets they can shoot she
    // comes first, and they head for a tile from which they can hit her (the shared field toward her tiles when she is
    // out of this turn's reach). Every other unit chooses as before.
    const hunts = (u) => !!fl && fl.alive > 0 && fl.on && u.side === 'e' && (u.cap || ((u.def.vs && u.def.vs.capital) | 0) > 0);
    // The enemy a shows up to shoot from (c, r), or null. face >= 0: a capital ship facing that way (nothing in its rear arc).
    // opp = the enemies to consider (default: all of them; a narrower list in the same order gives the same answer when
    // the rest are out of reach anyway).
    const pickTarget = (a, c, r, wantArc, face = -1, opp = others(a)) => {
      const lead = a.stance === 'escort' && a.lead && a.lead.last ? a.lead.last : null, hunter = hunts(a);
      let best = null, bk = 0, bh = 0;
      for (let i = 0; i < opp.length; i++) {
        const t = opp[i];
        if (!canShoot(a, c, r, t)) continue;
        if (face >= 0 && !inArc(a, c, r, face, t)) continue;
        if (t === lead || (hunter && t === fl)) return t;
        let k;
        if (a.side === 'p' && fire.id === 'focus') k = hpLeft(t);
        else if (a.side === 'p' && fire.id === 'heavy') k = -Math.floor((t.def.atk * t.atkPct * efficacy(t.alive, t.def.size, t.def.slack)) / Math.max(1, hpLeft(t) * (t.tough || 100)));   // the most firepower silenced per point of damage
        else { const [tc, tr] = nearTile(t, c, r); k = cheb(c, r, tc, tr) * 4 - (wantArc ? arcOf(c, r, t, tc, tr) : 0); }
        if (!best || k < bk || (k === bk && hpLeft(t) < bh)) { best = t; bk = k; bh = hpLeft(t); }
      }
      return best;
    };
    const foeTiles = (u) => {
      const list = live(others(u));
      return list.flatMap(tilesOf);
    };
    // Where u should go this turn: a tile index (its own = stay).
    const destination = (u, R, budget) => {
      const own = u.r * W + u.c;
      let cand = [];
      for (const n of R.list) if (!(occ[n] && n !== own)) cand.push(n);
      if (u.ms.pass) {                                                                // starfighters never sit still
        const far = cand.filter(n => cheb(u.c, u.r, n % W, (n - (n % W)) / W) >= PASS_MIN);
        if (far.length) cand = far;
      }
      let st2 = u.stance, wantArc = !!u.ms.pass;
      if ((st2 === 'hold' || st2 === 'overwatch') && u.roused) st2 = 'advance';
      if (st2 === 'escort' && !(u.lead && u.lead.alive > 0 && u.lead.on)) st2 = 'advance';
      if ((st2 === 'flank_l' || st2 === 'flank_r') && u.turned) { st2 = 'advance'; wantArc = true; }
      const minField = (F) => {
        let best = own, bf = cand.includes(own) ? F[own] : FAR + 1;
        for (const n of cand) if (F[n] < bf || (F[n] === bf && best !== own && R.cost[n] < R.cost[best])) { best = n; bf = F[n]; }
        return best;
      };
      if (st2 === 'advance') {
        const hunter = hunts(u);
        if (!u.ms.pass && (hunter ? pickTarget(u, u.c, u.r, false) === fl : pickTarget(u, u.c, u.r, false))) return own;
        // Only enemies within move + range (+ high ground) of u can be shot from any tile it reaches: each step costs ROAD at least.
        const reachT = Math.floor(budget / ROAD) + u.ms.range + HIGH_RANGE, near = [];
        for (const t of others(u)) { if (t.alive <= 0 || !t.on) continue; const q = nearTile(t, u.c, u.r); if (cheb(u.c, u.r, q[0], q[1]) <= reachT) near.push(t); }
        if (hunter) {                                                                  // the flagship's hunters: a tile to hit her from, else close on her
          if (!near.includes(fl)) return minField(sharedField(u, 'flag'));
          near.length = 0; near.push(fl);
        }
        let best = -1, bs = 0;
        for (const n of near.length ? cand : []) {
          const c = n % W, r = (n - c) / W, t = pickTarget(u, c, r, wantArc, -1, near);
          if (!t) continue;
          const ch = T(c, r), [tc, tr] = nearTile(t, c, r);
          const s = (wantArc ? arcOf(c, r, t, tc, tr) * 20 : 0) * STEP + (ch === 'c' ? (u.side === 'p' && doc.id === 'methodical' ? 60 : 15) : ch === 'h' ? 10 : 0) * STEP - R.cost[n];
          if (best < 0 || s > bs) { best = n; bs = s; }
        }
        if (best >= 0) return best;
        return minField(sharedField(u, hunter ? 'flag' : 'foe'));
      }
      if (st2 === 'assault') return minField(sharedField(u, u.side === holder && captures ? 'obj' : 'foe'));
      if (st2 === 'escort') return minField(field(u, tilesOf(u.lead), scratch));
      if (st2 === 'flank_l' || st2 === 'flank_r') {
        const list = live(others(u));
        let col = u.side === 'p' ? 0 : W - 1;
        for (const t of list) col = u.side === 'p' ? Math.max(col, t.c) : Math.min(col, t.c);
        const row = st2 === 'flank_l' ? 0 : H - 1;
        let wp = null;                                                                 // the passable tile nearest that corner
        for (let n = 0; n < N; n++) { const c = n % W, r = (n - c) / W; if (T(c, r) !== '#' && (!wp || cheb(c, r, col, row) < cheb(wp[0], wp[1], col, row))) wp = [c, r]; }
        const F = field(u, [wp], scratch), n = minField(F);
        if (F[n] <= 2 * STEP || n === own) u.turned = true;
        return n;
      }
      return own;
    };
    // Enemy reaction fire as u passes (c, r).
    const reactions = (u) => {
      if (fl) pointDefense(u);
      for (const w of others(u)) {
        if (u.alive <= 0) return;
        if (w.alive <= 0 || !w.on || w.reacted || w.stance !== 'overwatch' || w.roused) continue;
        if (!canHit(w, u)) continue;
        w.reacted = true;
        shoot(w, u, MS.OVERWATCH_PCT, true);
      }
    };
    const afterMove = (u) => {
      if (u.side === 'p' && u.c >= W - D && once('breakthrough')) beat('breakthrough', 6, [u.c, u.r], [['p', u.idx]]);
      revealNear();
    };
    const fireFrom = (u, moved) => {
      if (u.alive <= 0) return;
      if (u.stance === 'overwatch' && !u.roused && u.reacted) { u.reacted = false; return; }   // already fired this turn
      if (moved && u.ms.set) return;
      const [gc, gr] = gunOf(u);
      const t = pickTarget(u, gc, gr, u.ms.pass || u.turned, u.cap ? u.f : -1);
      if (t) shoot(u, t, moved || u.ms.pass ? 100 : 100 + (u.ms.setPct || MS.SET_PCT), false);
      // The flagship fires u.shots times an activation, each shot at a target picked afresh.
      if (t && u.flag) for (let k = 1; k < u.shots; k++) { const t2 = pickTarget(u, gc, gr, false, u.f); if (!t2) break; shoot(u, t2, moved ? 100 : 100 + MS.SET_PCT, false); }
    };
    // Engine 9: Point-Defense Batteries. Once a turn, an enemy starfighter that moves within PD_R of any of the
    // flagship's tiles draws a free shot (all round: no arc, no line of sight).
    const PD_R = tiles(MS.PD_RANGE);
    const pointDefense = (u) => {
      if (!fl || !fl.pd || fl.pdUsed || fl.alive <= 0 || u.side !== 'e' || u.def.arm !== 'fighter' || u.alive <= 0) return;
      const [nc, nr] = nearTile(fl, u.c, u.r);
      if (cheb(nc, nr, u.c, u.r) > PD_R) return;
      fl.pdUsed = true;
      const d = hit(MS.PD_ATK, 100, 100, 100, MS.PD_PCT * fl.pd, u), down = wound(u, d);
      emit({ t: 'shot', s: 'p', u: fl.idx, to: u.idx, dmg: d, down, alive: u.alive, k: 64 });
      fallen(u, fl);
    };
    const activate = (u) => {
      const holds = (u.stance === 'hold' || u.stance === 'overwatch') && !u.roused;
      const budget = holds ? 0 : u.ms.move * STEP;
      if (budget <= 0) { fireFrom(u, false); return; }
      // An advancing unit that can already shoot from where it stands stays there (destination would say so): no search needed.
      let st2 = u.stance;
      if ((st2 === 'hold' || st2 === 'overwatch') && u.roused) st2 = 'advance';
      if (st2 === 'escort' && !(u.lead && u.lead.alive > 0 && u.lead.on)) st2 = 'advance';
      if ((st2 === 'flank_l' || st2 === 'flank_r') && u.turned) st2 = 'advance';
      if (st2 === 'advance' && !u.ms.pass && (hunts(u) ? pickTarget(u, u.c, u.r, false) === fl : pickTarget(u, u.c, u.r, false))) { fireFrom(u, false); return; }
      const R = reach(u, budget), own = u.r * W + u.c, dest = destination(u, R, budget);
      if (dest === own) { fireFrom(u, false); return; }
      const path = [];
      for (let n = dest; n !== own; n = R.prev[n]) path.unshift(n);
      lift(u);
      const walked = [];
      for (const n of path) {
        const c = n % W, r = (n - c) / W;
        u.f = faceTo(c - u.c, r - u.r); u.c = c; u.r = r; walked.push([c, r]);
        const mark = ev.length;
        reactions(u);
        if (u.alive <= 0) { ev.splice(mark, 0, { t: 'move', s: u.side, u: u.idx, path: walked, f: u.f }); return; }   // cut down on the way
        if (ev.length > mark) { ev.splice(mark, 0, { t: 'move', s: u.side, u: u.idx, path: walked.slice(), f: u.f }); walked.length = 0; }
      }
      if (walked.length) emit({ t: 'move', s: u.side, u: u.idx, path: walked, f: u.f });
      put(u);
      afterMove(u);
      fireFrom(u, true);
    };
    // The AT-AT: one action per point of move: step forward, or pivot (which ends its move).
    const bigNext = (u) => {                                                           // -> 'fwd' | 'left' | 'right' | null
      PROF.big++;
      const seenS = new Set(), key = (c, r, f) => (r * W + c) * 4 + f;
      const free = (c, r) => bigOk(T(c, r)) && (occW ? !takenFor(u, r * W + c) : !occ[r * W + c] || occ[r * W + c] === u);
      let frontier = [[u.c, u.r, u.f, null]];
      seenS.add(key(u.c, u.r, u.f));
      const goal = live(others(u));
      for (let depth = 0; depth < 40 && frontier.length; depth++) {
        const next = [];
        for (const [c, r, f, first] of frontier) {
          if (first && goal.some(t => { const [tc, tr] = nearTile(t, c, r); return cheb(c, r, tc, tr) <= u.ms.range; })) return first;
          const opts = [['fwd', c + DIR[f][0], r + DIR[f][1], f], ['left', c, r, (f + 3) % 4], ['right', c, r, (f + 1) % 4]];
          for (const [act, nc, nr, nf] of opts) {
            const b = rearOf(nc, nr, nf);
            if (!free(nc, nr) || !free(b[0], b[1]) || seenS.has(key(nc, nr, nf))) continue;
            seenS.add(key(nc, nr, nf));
            next.push([nc, nr, nf, first || act]);
          }
        }
        frontier = next;
      }
      return null;
    };
    const activateBig = (u) => {
      const holds = (u.stance === 'hold' || u.stance === 'overwatch') && !u.roused;
      let moved = false;
      // Engine 8: the walker presses on one tile straight ahead whenever the ground there takes its feet. Friendly troops
      // standing in that tile pass beneath it and come out behind its rear legs (where it shields them).
      const press = () => {
        const c = u.c + DIR[u.f][0], r = u.r + DIR[u.f][1];
        if (c < 0 || r < 0 || c >= W || r >= H || !bigOk(T(c, r))) return false;
        if (occW) {                                                                    // engine 9: it walks over soft units, which stay put
          if (takenFor(u, r * W + c)) return false;
          lift(u); u.c = c; u.r = r; put(u);
          emit({ t: 'move', s: u.side, u: u.idx, path: [[u.c, u.r]], f: u.f });
          reactions(u); afterMove(u);
          return true;
        }
        const o = occ[r * W + c];
        if (o && (o.side !== u.side || o.big)) return false;
        const front = [u.c, u.r], rear = rearOf(u.c, u.r, u.f);
        lift(u);
        if (o) { lift(o); o.c = rear[0]; o.r = rear[1]; put(o); emit({ t: 'move', s: o.side, u: o.idx, path: [front, rear], f: o.f }); }
        u.c = c; u.r = r; put(u);
        emit({ t: 'move', s: u.side, u: u.idx, path: [[u.c, u.r]], f: u.f });
        reactions(u); afterMove(u);
        return true;
      };
      for (let step = 0; step < u.ms.move && !holds && u.alive > 0; step++) {
        if (pickTarget(u, u.c, u.r, false)) {
          if (v8 && step === 0) press();                   // it fires as steadily as if it had stood
          break;
        }
        const act = bigNext(u);
        if (!act) { if (v8 && step === 0) press(); break; }
        lift(u); moved = true;
        if (act === 'fwd') {
          u.c += DIR[u.f][0]; u.r += DIR[u.f][1]; put(u);
          emit({ t: 'move', s: u.side, u: u.idx, path: [[u.c, u.r]], f: u.f });
          reactions(u); afterMove(u);
        } else {
          u.f = act === 'left' ? (u.f + 3) % 4 : (u.f + 1) % 4; put(u);
          emit(v9 ? { t: 'turnTo', s: u.side, u: u.idx, f: u.f, c: u.c, r: u.r } : { t: 'turnTo', s: u.side, u: u.idx, f: u.f });
          break;
        }
      }
      if (u.alive > 0) fireFrom(u, moved);
    };
    // Engine 9: a capital ship. One activation is at most one quarter turn (about its middle tile), then up to its move
    // straight ahead, then fire at the best target it can bring to bear (front or flank arc, never the rear arc). Of
    // every such plan it takes the one that puts a target in its arc soonest (fewest tiles moved, then no turn, then
    // straight on before left before right); with nothing to shoot from any plan, the one that brings its guns nearest
    // the enemy with its bow toward the nearest of them. Its facing changes nowhere else.
    // capitalPlan(u, holds) -> { turn: 0 | 3 (left) | 1 (right), f, c, r, k }: the quarter turn to make, the facing and front
    // tile after it, and the tiles to go straight ahead then. (Also the real-time scheduler's, which spends time on each part.)
    const capitalPlan = (u, holds) => {
      const most = holds ? 0 : u.ms.move, f0 = u.f, h = (u.len - 1) >> 1, plans = [];
      lift(u);
      for (const turn of [0, 3, 1]) {
        const f = (f0 + turn) % 4;
        let c = u.c, r = u.r;
        if (turn) { const p = midOf(u.c, u.r, f0, u.len); c = p[0] + DIR[f][0] * h; r = p[1] + DIR[f][1] * h; if (!fits(u, c, r, f)) continue; }
        for (let k = 0; k <= most; k++) {
          if (k) { const nc = c + DIR[f][0], nr = r + DIR[f][1]; if (!fits(u, nc, nr, f)) break; c = nc; r = nr; }
          plans.push({ turn, f, c, r, k });
        }
      }
      put(u);
      let pick = null, pk = 0;
      // A hunter of the flagship (above): plans that bring her into its arc first, then, of those that shoot at anything,
      // the one that ends nearest her (the shared field toward her tiles).
      const FF = hunts(u) ? sharedField(u, 'flag') : null;
      for (const p of plans) {
        const [gc, gr] = midOf(p.c, p.r, p.f, u.len), tg = pickTarget(u, gc, gr, false, p.f);
        if (!tg) continue;
        const key = p.k * 2 + (p.turn ? 1 : 0) + (FF && tg !== fl ? (1 + FF[gr * W + gc]) * 4 : 0);
        if (!pick || key < pk) { pick = p; pk = key; }
      }
      if (!pick) {
        const F = holds ? null : FF || sharedField(u, 'foe'), opp = FF ? [fl] : live(others(u));
        for (const p of plans) {
          const [gc, gr] = midOf(p.c, p.r, p.f, u.len);
          let near = null, nd = FAR;
          for (const t of opp) { const [tc, tr] = nearTile(t, gc, gr), d = cheb(gc, gr, tc, tr); if (d < nd) { nd = d; near = [tc, tr]; } }
          const key = (F ? F[gr * W + gc] : 0) + (near ? 3 * sideOf(p.f, near[0] - gc, near[1] - gr) : 0) + (p.turn ? 1 : 0);
          if (!pick || key < pk) { pick = p; pk = key; }
        }
      }
      return pick;
    };
    const activateCapital = (u) => {
      const holds = (u.stance === 'hold' || u.stance === 'overwatch') && !u.roused;
      const f0 = u.f, h = (u.len - 1) >> 1, pick = capitalPlan(u, holds);
      if (pick.turn) {
        const p = midOf(u.c, u.r, f0, u.len);
        lift(u); u.f = pick.f; u.c = p[0] + DIR[u.f][0] * h; u.r = p[1] + DIR[u.f][1] * h; put(u);
        emit({ t: 'turnTo', s: u.side, u: u.idx, f: u.f, c: u.c, r: u.r });
        reactions(u); afterMove(u);
      }
      for (let k = 0; k < pick.k && u.alive > 0; k++) {
        const nc = u.c + DIR[u.f][0], nr = u.r + DIR[u.f][1];
        lift(u);
        if (!fits(u, nc, nr)) { put(u); break; }
        u.c = nc; u.r = nr; put(u);
        emit({ t: 'move', s: u.side, u: u.idx, path: [[u.c, u.r]], f: u.f });
        reactions(u); afterMove(u);
      }
      if (u.alive > 0) fireFrom(u, pick.k > 0);
    };

    // ---- the turns
    const arrivals = () => {
      for (const side of ['p', 'e']) {
        const edge = side === 'p' ? 0 : W - 1, q = reserves[side];
        while (q.length) {
          const u = q[0], col = u.big ? edge + (side === 'p' ? 1 : -1) * (u.len - 1) : edge;   // a multi-tile unit needs room for the tiles behind its front
          if (u.alive <= 0) { q.shift(); continue; }
          let spot = -1;
          // Section 13: a unit back from the mission comes in by the side doors, a quarter of the height from each end (DOORS).
          const rows = lateIn.has(u) ? DOORS : null;
          for (let k = 0; k < H && spot < 0; k++) { const r = rows ? rows[k] : ((H - 1) >> 1) + (k % 2 ? (k + 1) >> 1 : -(k >> 1)); if (r >= 0 && r < H && fits(u, col, r)) spot = r; }
          if (spot < 0) break;
          q.shift(); u.c = col; u.r = spot; u.on = true; put(u);
          const a = v9 && u.len > 1 ? { t: 'arrive', s: side, u: u.idx, c: col, r: spot, f: u.f, len: u.len } : { t: 'arrive', s: side, u: u.idx, c: col, r: spot, f: u.f };
          if (lateIn.has(u)) a.from = 'doors';                                         // section 13: back from the mission
          emit(a);
        }
      }
    };
    // Engine 9: fl.per squadrons leave the hangar at the start of every turn after the first, each on the free tile
    // nearest the flagship's middle tile (nearest by tiles, then the lowest tile index). Waiting there, they cannot be hurt.
    const launches = () => {
      if (fl.alive <= 0) return;
      const [mc, mr] = gunOf(fl);
      for (let k = 0; k < fl.per && hangar.length; k++) {
        const u = hangar[0];
        let best = -1, bd = FAR;
        for (let n = 0; n < N; n++) { const c = n % W, r = (n - c) / W, d = cheb(c, r, mc, mr); if (d < bd && fits(u, c, r)) { best = n; bd = d; } }
        if (best < 0) break;
        hangar.shift();
        u.c = best % W; u.r = (best - u.c) / W; u.f = 0; u.on = true; put(u);
        emit({ t: 'arrive', s: 'p', u: u.idx, c: u.c, r: u.r, f: u.f, from: 'hangar' });
      }
    };
    // Section 13: each enemy capital ship on the map launches stage.foeLaunch of the fighters waiting in the hangars a turn,
    // from turn 2, in enemy index order (carriers by index), each on the free tile nearest its middle tile. With no capital
    // ship left in the fight, those still aboard are gone with them (hangarLost, end of turn).
    const carrying = () => foes.some(u => u.cap && u.alive > 0 && !u.gone);
    const foeLaunches = () => {
      for (const cv of foes) {
        if (!cv.cap || cv.alive <= 0 || !cv.on || cv.gone) continue;
        const [mc, mr] = gunOf(cv);
        for (let k = 0; k < st.foeLaunch && foeQ.length; k++) {
          const u = foeQ[0];
          let best = -1, bd = FAR;
          for (let n = 0; n < N; n++) { const c = n % W, r = (n - c) / W, d = cheb(c, r, mc, mr); if (d < bd && fits(u, c, r)) { best = n; bd = d; } }
          if (best < 0) break;
          foeQ.shift();
          u.c = best % W; u.r = (best - u.c) / W; u.on = true; put(u);
          emit({ t: 'arrive', s: 'e', u: u.idx, c: u.c, r: u.r, f: u.f, from: 'hangar', by: cv.idx });
        }
      }
    };
    // Engine 9: hyperspace-capable enemies jump out of a losing Space Battle (data/mapstats.js FLEE_*). Fixed order: by index.
    const flee = () => {
      let left = 0;
      for (const u of foes) if (!u.gone) left += hpLeft(u);
      if (left * 100 >= foeHp0 * MS.FLEE_HP_PCT) return;
      for (const u of foes) {
        if (u.alive <= 0 || !u.on || u.gone || !u.def.hyper || !rng.roll(MS.FLEE_PCT)) continue;
        lift(u); u.gone = true; u.on = false;
        sFled.idx.push(u.idx); sFled.pts += u.def.pts | 0;
        emit({ t: 'flee', s: 'e', u: u.idx, c: u.c, r: u.r });
        if (once('flee')) beat('flee', 7, [u.c, u.r], [['e', u.idx]]);
      }
    };
    for (const u of mine) u.lead = u.escortUid ? mine.find(x => x.uid === u.escortUid && x !== u) || null : null;

    // ---- real time (engine 11, input.realtime): the same stage fought on a clock. docs/MAP-COMBAT.md section 15.
    // One old turn is RT.turn ticks. Each unit moves tile by tile on its own time and fires on its own reload timer;
    // everything the turn loop did once a turn happens at the old-turn boundaries (every RT_TURN ticks). Nothing here is
    // reached on a turn-based battle, and the helpers above are shared, so the two modes fight by the same rules.
    const runRealtime = () => {
      const RT = MS.RT, TT = RT.turn;
      const all = mine.concat(foes);
      // The fixed order everything due at a tick is processed in: faster units first, then the Captain's side, then index.
      const order = all.slice().sort((a, b) => b.def.spd - a.def.spd || (a.side === b.side ? a.idx - b.idx : a.side === 'p' ? -1 : 1));
      const still = (u) => (u.stance === 'hold' || u.stance === 'overwatch') && !u.roused;
      const stamp = () => ver.p + ver.e + ver.r;                                       // changes whenever anything moves, falls or is revealed
      let now = 0, held = -1, aloneSince = -1;
      for (const u of all) { u.rtOn = false; u.path = []; u.carry = 0; u.chk = -1; u.planAt = -TT; u.pressAt = 0; u.todo = 0; u.mvAt = 0; u.thinkAt = 0; u.fireAt = 0; u.stillAt = -TT; u.waitAt = -1; }
      if (fl) fl.pdAt = 0;
      // A unit comes into play (at the start, from reserve, a hangar or the doors): its first shot waits on its speed
      // (the faster, the sooner), except on overwatch, which is ready at once.
      const enter = () => {
        for (const u of all) {
          if (!u.on || u.rtOn) continue;
          u.rtOn = true; u.mvAt = now; u.thinkAt = now; u.stillAt = now ? now : -TT;
          u.fireAt = u.stance === 'overwatch' ? now : now + Math.max(0, RT.first - u.def.spd * RT.firstSpd) + rng.int(RT.firstJitter);
        }
      };
      // Reaction fire as u starts a step (it stands in its new tile from the start of the step): the flagship's point
      // defense on its cooldown, then every enemy on overwatch that is loaded and can hit it.
      const rtReactions = (u) => {
        if (fl && fl.pd) { fl.pdUsed = now < fl.pdAt; const was = fl.pdUsed; pointDefense(u); if (fl.pdUsed && !was) fl.pdAt = now + RT.pd; }
        for (const w of others(u)) {
          if (u.alive <= 0) return;
          if (w.alive <= 0 || !w.on || w.stance !== 'overwatch' || w.roused || now < w.fireAt) continue;
          if (!canHit(w, u)) continue;
          w.fireAt = now + Math.floor((TT * RT.owReloadPct) / 100);
          shoot(w, u, MS.OVERWATCH_PCT, true);
        }
      };
      // Fire, if u is loaded and has a target: at once, moving or not (a `set` weapon only after RT.set ticks standing
      // still). The steady bonus is for RT.steady ticks standing still.
      const rtFire = (u) => {
        if (u.alive <= 0 || !u.on || now < u.fireAt) return;
        if (u.ms.set && now < u.stillAt + RT.set) return;
        const s0 = stamp();
        const ripe = u.waitAt >= 0 && now >= u.waitAt + RT.passHold;
        if (u.chk === s0 && !ripe) return;                                             // nothing has changed since it last looked
        const [gc, gr] = gunOf(u);
        const t = pickTarget(u, gc, gr, u.ms.pass || u.turned, u.cap ? u.f : -1);
        if (!t) { u.chk = s0; u.waitAt = -1; return; }
        if (u.ms.pass && !ripe) {
          // A starfighter with only a frontal shot holds it for up to RT.passHold ticks, looking for a better pass.
          const [tc, tr] = nearTile(t, gc, gr);
          if (!arcOf(gc, gr, t, tc, tr)) { u.chk = s0; if (u.waitAt < 0) u.waitAt = now; return; }
        }
        u.waitAt = -1;
        const steady = !u.ms.pass && now >= u.stillAt + RT.steady;
        u.fireAt = now + (u.flag ? Math.max(1, Math.floor(TT / Math.max(1, u.shots))) : TT);   // the flagship's shots are spread over the turn
        shoot(u, t, steady ? 100 + (u.ms.setPct || MS.SET_PCT) : 100, false);
      };
      // The next stride of u's path: on to the first tile it can stand on (tiles a friend stands on are passed without
      // stopping). The destination is taken at once, so no two units ever head for the same tile; the stride then takes
      // its move-point cost in time. false = the way is shut.
      const rtStride = (u) => {
        const cg = costGrid(u);
        let k = 0, cost = 0;
        for (;; k++) {
          if (k >= u.path.length) return false;
          const n = u.path[k], o = occ[n];
          if (!cg[n] || (o && o !== u && (o.side !== u.side || o.big))) return false;
          if (occW[n] && occW[n] !== u && !soft(u)) return false;
          cost += cg[n];
          if (!takenFor(u, n)) break;
        }
        const went = u.path.splice(0, k + 1), walked = [];
        lift(u);
        for (const n of went) { const c = n % W, r = (n - c) / W; u.f = faceTo(c - u.c, r - u.r); u.c = c; u.r = r; walked.push([c, r]); }
        put(u);
        const rate = u.ms.move * STEP, need = cost * TT - u.carry, dur = Math.max(1, Math.ceil(need / rate));
        u.carry = dur * rate - need;                                                   // time over, counted toward the next step
        emit({ t: 'move', s: u.side, u: u.idx, path: walked, f: u.f, dur });
        u.mvAt = now + dur; u.stillAt = u.mvAt;
        rtReactions(u);
        if (u.alive > 0) afterMove(u);
        return true;
      };
      // An ordinary unit: carry on along its path, or decide where to go (the turn loop's `destination`, one old turn's
      // move ahead). A path search is made at most every RT.plan ticks per unit.
      const rtUnit = (u) => {
        if (now < u.mvAt) return;
        // A starfighter that is loaded with nothing in reach does not fly its run out: it turns after its quarry.
        if (u.ms.pass && u.path.length && now >= u.fireAt && now >= u.planAt + RT.plan && !pickTarget(u, u.c, u.r, true)) u.path.length = 0;
        if (u.path.length) { if (rtStride(u)) return; u.path.length = 0; u.thinkAt = now; }
        if (u.ms.move <= 0 || still(u) || now < u.thinkAt) return;
        let st2 = u.stance;
        if ((st2 === 'hold' || st2 === 'overwatch') && u.roused) st2 = 'advance';
        if (st2 === 'escort' && !(u.lead && u.lead.alive > 0 && u.lead.on)) st2 = 'advance';
        if ((st2 === 'flank_l' || st2 === 'flank_r') && u.turned) st2 = 'advance';
        if (u.ms.pass) {
          // Starfighters never sit still for long: a new run every old turn at least, sooner with nothing to shoot at.
          if (now < u.planAt + TT && (now < u.fireAt || pickTarget(u, u.c, u.r, true))) { u.thinkAt = Math.min(u.planAt + TT, now < u.fireAt ? u.fireAt : now + RT.think); return; }
        } else if (st2 === 'advance' && (hunts(u) ? pickTarget(u, u.c, u.r, false) === fl : pickTarget(u, u.c, u.r, false))) { u.thinkAt = now + RT.think; return; }
        if (now < u.planAt + RT.plan) { u.thinkAt = u.planAt + RT.plan; return; }
        u.planAt = now;
        if (now > u.mvAt) u.carry = 0;
        const budget = u.ms.move * STEP, R = reach(u, budget), own = u.r * W + u.c, dest = destination(u, R, budget);
        if (dest === own) { u.thinkAt = now + RT.idle; return; }
        for (let n = dest; n !== own; n = R.prev[n]) u.path.unshift(n);
        u.thinkAt = now;
        if (!rtStride(u)) { u.path.length = 0; u.thinkAt = now + RT.plan; }
      };
      // The AT-AT: one action (a step forward, or a pivot) at a time, each taking its share of an old turn. With a
      // target in range, or no way on, it presses one tile straight ahead every old turn, without unsteadying its guns.
      const rtWalker = (u) => {
        if (now < u.mvAt || still(u) || now < u.thinkAt) return;
        const stepT = Math.max(1, Math.ceil(TT / Math.max(1, u.ms.move)));
        const fwd = (press) => {
          const c = u.c + DIR[u.f][0], r = u.r + DIR[u.f][1];
          if (c < 0 || r < 0 || c >= W || r >= H || !bigOk(T(c, r)) || takenFor(u, r * W + c)) return false;
          lift(u); u.c = c; u.r = r; put(u);
          emit({ t: 'move', s: u.side, u: u.idx, path: [[c, r]], f: u.f, dur: stepT });
          u.mvAt = now + stepT; if (!press) u.stillAt = u.mvAt;
          rtReactions(u);
          if (u.alive > 0) afterMove(u);
          return true;
        };
        const target = pickTarget(u, u.c, u.r, false), act = target ? null : bigNext(u);
        if (!act) {
          if (now >= u.pressAt) { u.pressAt = now + TT; fwd(true); }
          u.thinkAt = Math.max(u.mvAt, now + (target ? stepT : TT));
          return;
        }
        if (act === 'fwd') { if (!fwd(false)) { u.thinkAt = now + stepT; return; } }
        else {
          const dur = Math.max(stepT, RT.pivot);
          lift(u); u.f = act === 'left' ? (u.f + 3) % 4 : (u.f + 1) % 4; put(u);
          emit({ t: 'turnTo', s: u.side, u: u.idx, f: u.f, c: u.c, r: u.r, dur });
          u.mvAt = now + dur; u.stillAt = u.mvAt;
        }
        u.thinkAt = u.mvAt;
      };
      // A capital ship: the turn loop's plan (capitalPlan) once an old turn, carried out on the clock: the quarter
      // turn takes RT.quarter ticks, then each tile ahead its share of an old turn. Turning does not unsteady its guns.
      const rtCapital = (u) => {
        if (now < u.mvAt) return;
        if (!u.todo && now >= u.thinkAt) {
          const f0 = u.f, h = (u.len - 1) >> 1, pick = capitalPlan(u, still(u));
          u.thinkAt = now + TT; u.todo = pick.k;
          if (pick.turn) {
            const p = midOf(u.c, u.r, f0, u.len);
            lift(u); u.f = pick.f; u.c = p[0] + DIR[u.f][0] * h; u.r = p[1] + DIR[u.f][1] * h; put(u);
            emit({ t: 'turnTo', s: u.side, u: u.idx, f: u.f, c: u.c, r: u.r, dur: RT.quarter });
            u.mvAt = now + RT.quarter;
            rtReactions(u);
            if (u.alive > 0) afterMove(u);
            return;
          }
        }
        if (u.todo > 0) {
          const nc = u.c + DIR[u.f][0], nr = u.r + DIR[u.f][1], stepT = Math.max(1, Math.ceil(TT / Math.max(1, u.ms.move)));
          lift(u);
          if (!fits(u, nc, nr)) { put(u); u.todo = 0; return; }
          u.c = nc; u.r = nr; put(u); u.todo--;
          emit({ t: 'move', s: u.side, u: u.idx, path: [[nc, nr]], f: u.f, dur: stepT });
          u.mvAt = now + stepT; u.stillAt = u.mvAt;
          rtReactions(u);
          if (u.alive > 0) afterMove(u);
        }
      };
      // What ends a stage, looked at after every tick that anything happened in.
      const check = () => {
        if (fl && fl.crippled) return 'lost';
        if (captures) {
          // The objective is held from the moment a unit of the holding side stands on it (arrived, not on its way) with
          // no enemy within HOLD_CLEAR, and the stage is decided when that has lasted RT.hold ticks without a break.
          const o = occ[obj[1] * W + obj[0]] || occW[obj[1] * W + obj[0]];
          const clear = o && o.side === holder && o.alive > 0 && now >= o.mvAt && !live(inside ? mine : foes).some(f => cheb(obj[0], obj[1], ...nearTile(f, obj[0], obj[1])) <= HOLD_R);
          const hev = (n) => (inside ? { t: 'hold', n, s: 'e' } : { t: 'hold', n });
          if (clear) {
            if (held < 0) { held = now; const e = hev(1); e.left = RT.hold; emit(e); beat('objective', 8, obj, [[holder, o.idx]]); }
            else if (now - held >= RT.hold) { emit(hev(MS.HOLD_TURNS)); return inside ? 'lost' : 'won'; }
          } else if (held >= 0) { held = -1; emit(hev(0)); }
        }
        if (!anyAlive(foes)) return 'won';
        if (!anyAlive(mine)) return 'lost';
        if (fl && !anyAlive(squad)) {
          if (aloneSince < 0) aloneSince = now;
          else if (now - aloneSince >= RT.alone) { emit({ t: 'breakoff', u: fl.idx }); return 'lost'; }
        }
        return null;
      };
      for (;;) {
        clock = now; PROF.ticks++;
        if (now % TT === 0) {
          const n = now / TT;                                                          // old turns gone by
          if (n > 0) {
            // The end of old turn n: what the turn loop did after the last activation.
            if (st.theater === 'space' && n >= MS.FLEE_FROM_TURN) flee();
            if (foeQ.length && !carrying()) { for (const u of foeQ) u.gone = true; emit({ t: 'hangarLost', s: 'e', u: foeQ.map(u => u.idx) }); foeQ.length = 0; }
            if (watch && n === watch) sBoard = carrying();
            const r = check(); if (r) return r;
            if (retreatPct > 0 && squad.reduce((k, u) => k + hpLeft(u), 0) * 100 < startHp * retreatPct) { emit({ t: 'withdraw' }); return 'withdrawn'; }
            if (n >= LAST_TURN) { if (inside) { emit({ t: 'timeup' }); return 'won'; } emit({ t: 'stall' }); return 'lost'; }
          }
          // The start of old turn n + 1: the time marker, then what the turn loop did before the first activation.
          emit({ t: 'turn', n: n + 1 });
          for (const u of lateQ) if (!lateIn.has(u) && lateAt(u) <= n + 1) { lateIn.add(u); reserves.p.push(u); }
          arrivals();
          if (fl && n > 0) launches();
          if (foeQ.length && n > 0) foeLaunches();
          turnSupport(n + 1);
          revealNear();
          enter();
        }
        // Movement and decisions, unit by unit in the fixed order; then fire, in the same order.
        for (const u of order) {
          if (u.alive <= 0 || !u.on) continue;
          if (u.cap) rtCapital(u); else if (u.walker) rtWalker(u); else rtUnit(u);
          if (fl && fl.crippled) return 'lost';
        }
        for (const u of order) { rtFire(u); if (fl && fl.crippled) return 'lost'; }
        const r = check(); if (r) return r;
        // The next tick at which anything is due.
        let next = (Math.floor(now / TT) + 1) * TT;
        const s1 = stamp();
        if (held >= 0 && held + RT.hold < next) next = Math.max(now + 1, held + RT.hold);
        if (aloneSince >= 0 && aloneSince + RT.alone < next) next = Math.max(now + 1, aloneSince + RT.alone);
        for (const u of order) {
          if (next === now + 1) break;
          if (u.alive <= 0 || !u.on) continue;
          let w = next;
          if (u.mvAt > now) w = u.mvAt;
          else if (u.path.length || u.todo) w = now + 1;
          else if (u.cap || (u.ms.move > 0 && !still(u))) w = Math.max(u.thinkAt, now + 1);
          if (w < next) next = w;
          if (u.waitAt >= 0 && u.waitAt + RT.passHold > now && u.waitAt + RT.passHold < next) next = u.waitAt + RT.passHold;
          if (u.fireAt > now) w = u.fireAt;
          else if (u.ms.set && u.stillAt + RT.set > now) w = u.stillAt + RT.set;
          else w = u.chk === s1 ? next : now + 1;                                      // loaded: look again once something has changed
          if (w < next) next = w;
        }
        now = next;
      }
    };
    if (rt) return runRealtime();
    let held = 0, alone = 0;
    for (let turn = 1; turn <= LAST_TURN; turn++) {
      emit({ t: 'turn', n: turn });
      for (const u of lateQ) if (!lateIn.has(u) && lateAt(u) <= turn) { lateIn.add(u); reserves.p.push(u); }   // section 13
      arrivals();
      if (fl) { fl.pdUsed = false; if (turn > 1) launches(); }
      if (foeQ.length && turn > 1) foeLaunches();
      turnSupport(turn);
      revealNear();
      const order = [];
      for (const u of mine.concat(foes)) if (u.alive > 0 && u.on) order.push({ u, init: u.def.spd * 10 + rng.int(10) });
      order.sort((a, b) => b.init - a.init || (a.u.side === b.u.side ? a.u.idx - b.u.idx : a.u.side === 'p' ? -1 : 1));
      for (const o of order) {
        if (o.u.alive <= 0) continue;
        if (o.u.cap) activateCapital(o.u); else if (o.u.walker) activateBig(o.u); else activate(o.u);
        if (fl && fl.crippled) return 'lost';                                          // a crippled flagship loses the stage at once
      }
      if (v9 && st.theater === 'space' && turn >= MS.FLEE_FROM_TURN) flee();
      if (foeQ.length && !carrying()) { for (const u of foeQ) u.gone = true; emit({ t: 'hangarLost', s: 'e', u: foeQ.map(u => u.idx) }); foeQ.length = 0; }
      if (watch && turn === watch) sBoard = carrying();
      if (captures) {
        // Engine 9: the ground layer decides; a walker holds the objective only with nobody under it.
        // Section 13: aboard the flagship it is the enemy who must hold it (holder 'e'), clear of the Captain's units.
        const o = occ[obj[1] * W + obj[0]] || (occW && occW[obj[1] * W + obj[0]]);
        const clear = o && o.side === holder && o.alive > 0 && !live(inside ? mine : foes).some(f => cheb(obj[0], obj[1], ...nearTile(f, obj[0], obj[1])) <= HOLD_R);
        const hev = (n) => (inside ? { t: 'hold', n, s: 'e' } : { t: 'hold', n });
        if (clear) { held++; emit(hev(held)); if (held === 1) beat('objective', 8, obj, [[holder, o.idx]]); }
        else if (held) { held = 0; emit(hev(0)); }
        if (held >= MS.HOLD_TURNS) return inside ? 'lost' : 'won';
      }
      if (!anyAlive(foes)) return 'won';
      if (!anyAlive(mine)) return 'lost';
      // Engine 9: the flagship cannot hold the sky alone. Once no squadron is left (on the map or in the hangar) it fights on
      // for at most FLAG_ALONE_TURNS more turns, under fire, then breaks off and the stage is lost (0.12.0 balance pass,
      // docs/MAP-COMBAT.md section 12).
      if (fl && !anyAlive(squad) && ++alone > MS.FLAG_ALONE_TURNS) { emit({ t: 'breakoff', u: fl.idx }); return 'lost'; }
      if (retreatPct > 0 && squad.reduce((n, u) => n + hpLeft(u), 0) * 100 < startHp * retreatPct) { emit({ t: 'withdraw' }); return 'withdrawn'; }
    }
    if (inside) { emit({ t: 'timeup' }); return 'won'; }                            // section 13: the defenders held out
    emit({ t: 'stall' });
    return 'lost';
  }

  let space = 'none', result = 'win', fledPts = 0, spacePts = 0, boarded = null;
  const stages = [];
  const last = input.stages.length - 1;
  for (let i = 0; i <= last; i++) {
    const st = input.stages[i];
    // Section 13: a boarding party that never got aboard is not fought; the stage goes as the sky went.
    if (v9 && st.defend && (st.boardAfter | 0) > 0 && boarded === false) {
      const r = space === 'won' ? 'won' : space === 'withdrawn' ? 'withdrawn' : 'lost';
      emit({ t: 'noBoard', i });
      emit({ t: 'stageEnd', i, r });
      stages.push({ theater: st.theater, result: r, skipped: true });
      if (r === 'withdrawn') { result = 'withdrawn'; break; }
      if (r === 'lost' && i === last) { result = 'loss'; break; }
      continue;
    }
    const r = runStage(st, i, space);
    if (v9 && st.defend && st.theater === 'space' && input.stages[i + 1] && (input.stages[i + 1].boardAfter | 0) > 0) boarded = sBoard !== null ? sBoard : sFoes.some(u => u.cap && u.alive > 0 && !u.gone);
    emit({ t: 'stageEnd', i, r });
    stages.push({ theater: st.theater, result: r });
    if (sFled.idx.length) { stages[i].fled = sFled.idx; stages[i].fledPct = sFled.of ? Math.floor((sFled.pts * 100) / sFled.of) : 0; }
    fledPts += sFled.pts; spacePts += sFled.of;
    if (flag && flag.crippled) { result = 'loss'; break; }                            // engine 9: the mission is lost with the flagship
    if (r === 'withdrawn') { result = 'withdrawn'; break; }
    if (st.theater === 'space' && i < last) { space = r; continue; }
    if (r === 'lost') { result = 'loss'; break; }
  }
  emit({ t: 'end', result });
  emit({ t: 'beat', k: 'end', w: 10, at: [0, 0], who: [] });

  const units = force.map((u, i) => ({
    uid: input.force[i].uid, start: u.start, alive: u.alive, lost: u.start - u.alive,
    hurt: u.alive > 0 && u.dmg * 2 >= u.def.mhp ? 1 : 0,
  }));
  const hash = fnv1a(JSON.stringify(ev) + '|' + JSON.stringify(units));
  const out = { result, space, stages, units, events: ev, hash };
  if (flag && flag.fought) out.flagship = { max: flag.def.mhp, start: flag.def.mhp - flag.dmg0, left: hpLeft(flag), crippled: flag.crippled };
  if (v9 && spacePts) out.fledPct = Math.floor((fledPts * 100) / spacePts);
  if (boarded !== null) out.boarded = boarded;
  return out;
}
