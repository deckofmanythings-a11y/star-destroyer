// What each unit can do on a battle map (engine/battle-map.js). See docs/MAP-COMBAT.md. Integers only.
//   move    tiles per turn on open ground        range   tiles (diagonals count as one)
//   stance  what the unit does when the Captain gives it no other order
//   set     cannot fire on a turn it moved       setPct  bonus % for firing without moving (default SET_PCT)
//   flankPct  bonus % for a flank shot (default FLANK_PCT)
//   adjPct  bonus % against an adjacent target (default ADJ_PCT for infantry and officers, 0 for the rest)
//   hidden  cannot be seen or shot at until it fires or an enemy comes within REVEAL_RANGE
//   jump    every passable tile costs the same to enter       ignoreRough  rough ground costs no extra
//   big     takes two tiles in a line (front and rear); turning uses its whole move
//   arc     fires over walls and other units             pass    must keep moving (starfighters)

export const STANCES = [
  { id: 'advance', name: 'Advance', desc: 'Close to firing range of the nearest enemy and fight from there.' },
  { id: 'assault', name: 'Assault', desc: 'Go for the objective, or right up to the nearest enemy.' },
  { id: 'hold', name: 'Hold', desc: 'Stay put and shoot what comes into range.' },
  { id: 'overwatch', name: 'Overwatch', desc: 'Stay put and fire early, at reduced effect, at the first enemy that moves into range.' },
  { id: 'flank_l', name: 'Flank left', desc: 'Move along the top edge until level with the enemy, then turn in.' },
  { id: 'flank_r', name: 'Flank right', desc: 'Move along the bottom edge until level with the enemy, then turn in.' },
  { id: 'escort', name: 'Escort', desc: 'Stay beside a chosen unit and shoot what it shoots.' },
];
export const STANCE_BY_ID = Object.fromEntries(STANCES.map(s => [s.id, s]));

// Every hit on a map does this % of the lane engine's damage. On a map the whole force fires each turn
// (a lane fight only ever had 2 to 5 units a side shooting), so undamped fights end before anyone has moved.
export const MAP_DMG_PCT = 30;
// How strong the enemy is on a map, by theater and flagship (Raider .. Executor): % of its attack, and
// of the damage it takes to put one of its members down. Mission enemy budgets (data/economy.js) were
// fitted to lane fights, where only a few units a side fire at once. On a map numbers count for more,
// armor and orbital fire make open ground kind to the attacker, and a building is not. Fitted with
// test/map-fit.mjs so that a ship with nothing upgraded, on the default plan, wins about 3 in 4
// single-stage missions of each kind at difficulty 3.
// Refitted for 0.9.0 (berths and sizes by hull, task forces) with test/tier-sim.mjs, so that win and loss rates per
// hull, difficulty and upgrade level stay close to 0.8's. This is the strength against a fully upgraded ship; a ship
// with less to field meets less (MAP_FOE_BARE below).
// Refitted for 0.12.0 (map engine 9: large maps by size class) by a paired fit: on the same missions, the factor at
// which engine 9 wins as often as engine 8 did on the original maps, per hull, theater and upgrade level (bare at
// difficulty 2 to 4, maxed at 4 and 5; where engine 8 won every one the bare factor is used). Space from every
// space-only mission kind (difficulty 1 to 4 bare, 3 to 5 maxed), Ground Assault and Objective from single-stage
// missions of their kind, then both scaled together per hull to match the mixed missions (test/tier-sim.mjs 'other'). The tables engines 7
// and 8 were fought with are kept below as *_V8 (a stored battle carries its own foePct, so replays never read them).
export const MAP_FOE_PCT = { space: [55, 58, 95, 308, 469], ground: [44, 87, 71, 269, 98], objective: [38, 55, 100, 73, 237] };
export const MAP_FOE_PCT_V8 = { space: [62, 70, 91, 270, 340], ground: [42, 81, 68, 245, 92], objective: [34, 51, 89, 74, 108] };
// A Ground Assault against a flagship that carries armor needs more enemy on the field, not just a
// tougher one: the stage's enemy list is repeated up to this % of its size (extra units that do not
// fit in the enemy's deploy zone come on as reserves).
// Deep Strike on the map: enemy strength by the run ship's hull, on top of the table above (fitted with test/run-sim.mjs).
export const MAP_RUN_PCT = [97, 85, 68, 73];             // 0.12.0 section 12 (difficulty tables, flagship, her hunters): refitted to the same finish rates (was 117 77 77 86, then 99 76 66 72)
export const MAP_RUN_PCT_V8 = [105, 72, 79, 89];         // 0.9.0 to 0.11 (map engines 7 and 8)
export const MAP_FOE_COUNT_PCT = { ground: [100, 100, 150, 224, 450] };
export function mapEnemies(enemies, tier, theater) {
  const pct = (MAP_FOE_COUNT_PCT[theater] || [])[tier] || 100, want = Math.round((enemies.length * pct) / 100), out = enemies.slice();
  for (let k = 0; out.length < want; k++) out.push({ ...enemies[k % enemies.length] });
  return out;
}
// Enemy strength by what the ship could field (0.9.0): rules.js fieldPct gives, per theater, how far the task force
// this ship could deploy is from the hull with nothing upgraded (0) to fully upgraded (100). The enemy has this % of
// the strength above at no upgrades, rising in a straight line to all of it. Set when the mission is dealt (its scale).
export const MAP_FOE_BARE = { space: [102, 100, 107, 29, 50], ground: [131, 98, 98, 52, 228], objective: [117, 88, 64, 131, 89] };   // 0.12.0
export const MAP_FOE_BARE_V8 = { space: [100, 100, 116, 30, 67], ground: [120, 100, 94, 61, 174], objective: [100, 84, 60, 121, 128] };
export const foeScaleAt = (tier, theater, p) => {
  const b = (MAP_FOE_BARE[theater] || [])[tier], lo = b === undefined ? 100 : b, q = Math.max(0, Math.min(100, p | 0));
  return Math.floor(lo + ((100 - lo) * q) / 100);
};
// On top of that, by difficulty 0..5 (0.9.0 to 0.11, map engines 7 and 8): the hardest missions bring more enemy units,
// which a full force on a map handles better than it did in lanes. Kept for the record; nothing reads it now.
export const MAP_DIFF_PCT_V8 = [100, 100, 100, 100, 108, 106];
// Map engine 9 (0.12.0, docs/MAP-COMBAT.md section 12): on top of MAP_FOE_PCT, by theater, flagship (Raider .. Executor)
// and difficulty 1..5, so that the stars mean the same on every hull. Fitted with test/difficulty-fit.mjs. Space at 4 and
// 5 stars refitted (Arquitens .. Executor) after the flagship's hunters (section 12): was 229 192, 142 113, 123 102, 117 98.
export const MAP_DIFF_PCT = {
  space:     [[74, 81, 98, 245, 252], [115, 153, 170, 245, 202], [77, 96, 105, 153, 123], [48, 64, 87, 137, 111], [38, 60, 81, 130, 109]],
  ground:    [[170, 209, 209, 229, 187], [153, 158, 150, 150, 145], [98, 145, 167, 188, 167], [52, 68, 89, 105, 92], [38, 58, 81, 109, 91]],
  objective: [[93, 117, 142, 128, 116], [89, 111, 119, 117, 100], [78, 78, 98, 105, 87], [156, 213, 258, 277, 245], [78, 111, 142, 170, 144]],
};
// And by mission template, for the missions of more than one stage (by flagship): their task force is split between the
// theaters (one deployment cap for the whole mission) and the infantry fights every surface stage, so the same enemy per
// stage would make them far harder than the single-stage missions of the same stars. Fitted with test/difficulty-fit.mjs.
export const MAP_TPL_PCT = {
  hideout:   [106, 101, 103, 94, 52],
  garrison:  [111, 113, 105, 101, 73],
  assault:   [100, 111, 103, 75, 55],
  subjugate: [100, 100, 101, 81, 62],
};
// And by the enemy faction, theater and flagship: the factions' rosters differ a great deal on a map (pirates hold a building
// far better than rebels do; a planetary army in the open far worse), so this evens them out at the same stars.
// Fitted with test/difficulty-fit.mjs (F) at difficulty 4 and 5.
export const MAP_FACTION_PCT = {
  space:     { rebels: [62, 105, 107, 114, 115], pirates: [103, 74, 95, 88, 94], planetary: [100, 105, 102, 99, 101], droids: [142, 102, 94, 95, 101] },
  ground:    { rebels: [124, 96, 115, 114, 121], pirates: [83, 72, 89, 92, 98], planetary: [94, 88, 95, 92, 94], droids: [95, 79, 94, 100, 107] },
  objective: { rebels: [112, 110, 107, 107, 114], pirates: [93, 93, 81, 83, 86], planetary: [109, 107, 107, 100, 105], droids: [99, 109, 98, 101, 105] },
};
const diffPct = (tier, theater, diff) => { const row = (MAP_DIFF_PCT[theater] || MAP_DIFF_PCT.objective)[tier]; return (row && row[(diff | 0) - 1]) || 100; };
// foePct(tier, theater, diff, tpl, faction): the enemy strength % on one stage of a mission (rules.js, when it is fought).
export const foePct = (tier, theater, diff = 3, tpl = '', faction = '') => {
  const t = (MAP_TPL_PCT[tpl] || [])[tier] || 100, f = (((MAP_FACTION_PCT[theater] || MAP_FACTION_PCT.objective)[faction]) || [])[tier] || 100;
  const base = Math.floor((((MAP_FOE_PCT[theater] || MAP_FOE_PCT.objective)[tier] || 100) * diffPct(tier, theater, diff)) / 100);
  return Math.floor((Math.floor((base * t) / 100) * f) / 100);
};
export const MAX_TURNS = 20;          // a stage not won by then is lost (map engines 7 and 8; engine 9: MAP_CLASS turns)
export const HOLD_TURNS = 2;          // turns in a row on the objective that win the stage
export const HOLD_CLEAR = 2;          // ... with no enemy this close to it
export const REVEAL_RANGE = 2;
export const COVER_ARMOR = 40;        // against shots from the front
export const FLANK_PCT = 35;
export const REAR_PCT = 65;
export const ADJ_PCT = 20;
export const HIGH_PCT = 20;
export const SET_PCT = 10;
export const OVERWATCH_PCT = 70;      // a reaction shot does this % of a normal one
// Doctrines on a map. Shock assault: +1 move, more attack, more again against adjacent targets, less armor.
// Methodical advance: less attack, more armor, and units strongly prefer to fight from cover.
export const SHOCK_ATK_PCT = 10, SHOCK_ADJ_PCT = 20, SHOCK_ARMOR = -25;
export const METHODICAL_ATK_PCT = -15, METHODICAL_ARMOR = 30;
// ISB intercepts on a map: every hidden enemy is revealed before deployment, +2 speed, and each of the
// Captain's units does this much more with its first shot of a stage (they know where to aim).
export const INTEL_FIRST_SHOT_PCT = 50;
export const STRAFE_ROW_PCT = 60;     // air support: % of a squadron's support strike on every enemy in the row
export const BARRAGE_PCT = 60;        // walking barrage: % of an orbital strike on everything in the column

// Map engine 9 (docs/MAP-COMBAT.md section 10): what changes with the map's size class (data/maps.js cls).
//   move, range  % applied to every unit's move and range, in the engine (scaleTiles); the tables below stay as they are
//   turns        the turn limit of a stage. Set from test runs with no limit at all (default plans, and all-hold and
//                overwatch plans): 24 and 28 take in about 99% of the stages the Captain wins at all on the default plan
//                (95th percentile 12 turns on both classes) and all but 1 to 2% of those won on the slow plans.
//   swift        more turns a Lightning Strike Gambit allows on top of game/gambits.js MAP_SWIFT_ADD
//   band         rows a strafing run covers, and columns each walking-barrage strike covers
//   mpt          meters per tile, for capital ship footprints (footprint); maxLen = the longest footprint (the deploy depth).
//                Ships longer than maxLen tiles are drawn and fought at maxLen (the Victory and up, on these maps).
// Class 0 is the original maps and changes nothing.
export const MAP_CLASS = [
  { move: 100, range: 100, turns: 20, swift: 0, band: 1, mpt: 0, maxLen: 1 },
  { move: 150, range: 150, turns: 24, swift: 1, band: 2, mpt: 200, maxLen: 4 },
  { move: 200, range: 200, turns: 28, swift: 1, band: 3, mpt: 160, maxLen: 5 },
];
export const maxTurns = (cls) => (MAP_CLASS[cls] || MAP_CLASS[0]).turns;
// A tile count scaled by pct, rounded half up; anything above 0 stays at least 1, and 0 (emplacements) stays 0.
export const scaleTiles = (n, pct) => (n > 0 ? Math.max(1, Math.floor((n * pct + 50) / 100)) : 0);
// Tiles long a ship of this many meters is on a map of class cls (1 on the original maps). Footprints are one tile wide.
export function footprint(meters, cls) {
  const k = MAP_CLASS[cls];
  if (!k || !k.mpt || !(meters > 0)) return 1;
  return Math.max(1, Math.min(k.maxLen, Math.floor((meters + (k.mpt >> 1)) / k.mpt)));
}

// Map engine 9, the flagship and fleeing enemies (docs/MAP-COMBAT.md section 11). Space stages only.
//   FLAG_MOVE, FLAG_RANGE  the flagship's move and range before the class scale (an enemy capital ship has 1 and 4);
//                          its other numbers are by hull in data/hulls.js FLAGSHIP
//   PD_RANGE   Point-Defense Batteries: tiles (scaled like range) from any of the flagship's tiles within which an
//              enemy starfighter that moves draws the once-a-turn reaction shot
//   PD_ATK, PD_PCT  that shot's attack, and its strength in % per level of the track
//   FLEE_*     from turn FLEE_FROM_TURN, at the end of a turn, with the enemy's hit points below FLEE_HP_PCT % of the
//              stage's start, every hyperspace-capable enemy on the map (enemies.js hyper) jumps out with FLEE_PCT % chance
//   LOOT_FLOOR_PCT  the loot chance never falls below this % of normal however much of the enemy fled
export const FLAG_MOVE = 1, FLAG_RANGE = 5;
// FLAG_ALONE_TURNS  turns the flagship fights on with no squadron left (on the map or in the hangar) before it breaks off
//                   and the Space Battle is lost (0.12.0 balance pass): it cannot win the sky alone, but it can be caught.
export const FLAG_ALONE_TURNS = 2;
export const PD_RANGE = 2;
export const PD_ATK = 50;
export const PD_PCT = 100;
export const FLEE_FROM_TURN = 3;
export const FLEE_HP_PCT = 40;
export const FLEE_PCT = 35;
export const LOOT_FLOOR_PCT = 25;
// The % of normal every loot chance of a won mission keeps when fledPct % of the enemy's threat points jumped out.
export const lootPctFor = (fledPct) => Math.max(LOOT_FLOOR_PCT, 100 - Math.max(0, fledPct | 0));
// Map engine 9, the fight aboard the flagship (docs/MAP-COMBAT.md section 13, stage.defend on a capture stage): the turn
// limit by map class. The attackers must hold the objective HOLD_TURNS turns running before it; at the limit the
// defenders have won.
export const DEFEND_TURNS = [12, 12, 14];
// Tiles long a ship of this many meters LOOKS on a map of class cls, unclamped (clients draw the stern overhanging).
export const visualLen = (meters, cls) => { const k = MAP_CLASS[cls]; return !k || !k.mpt || !(meters > 0) ? 1 : Math.max(1, Math.floor((meters + (k.mpt >> 1)) / k.mpt)); };

const ARM_DEFAULT = {
  infantry:  { move: 3, range: 3, stance: 'advance' },
  hero:      { move: 4, range: 3, stance: 'advance' },
  armor:     { move: 3, range: 4, stance: 'advance' },
  fighter:   { move: 5, range: 2, stance: 'advance', pass: true },
  capital:   { move: 1, range: 4, stance: 'advance' },
  structure: { move: 0, range: 5, stance: 'overwatch' },
};
export const MAP_STATS = {
  // Imperial
  navy_trooper:   { move: 3, range: 3 },
  stormtrooper:   { move: 3, range: 3 },
  scout:          { move: 5, range: 4, ignoreRough: true, flankPct: 50 },
  heavy_weapons:  { move: 2, range: 5, set: true, setPct: 25, stance: 'advance' },
  shock_trooper:  { move: 3, range: 2, adjPct: 35, stance: 'assault' },
  death_trooper:  { move: 4, range: 4, hidden: true },
  dark_trooper:   { move: 3, range: 3, jump: true },
  occupier:       { move: 3, range: 4 },
  at_st:          { move: 4, range: 4 },
  at_dp:          { move: 4, range: 5 },
  at_at:          { move: 1, range: 7, big: true, arc: true },
  tie_ln:         { move: 5, range: 2 },
  tie_interceptor: { move: 6, range: 2 },
  tie_bomber:     { move: 3, range: 2 },
  gunboat:        { move: 4, range: 4 },
  tie_defender:   { move: 6, range: 3 },
  // Rebel Alliance
  reb_awing:      { move: 6, range: 2 },
  reb_xwing:      { move: 5, range: 2 },
  reb_ywing:      { move: 3, range: 2 },
  reb_gr75:       { move: 1, range: 2, stance: 'hold' },
  reb_cr90:       { move: 1, range: 4 },
  reb_troopers:   { move: 3, range: 3 },
  reb_commandos:  { move: 4, range: 3, hidden: true, stance: 'flank' },
  reb_speeders:   { move: 5, range: 3, jump: true },
  reb_turret:     { move: 0, range: 5 },
  // Pirates
  pir_z95:        { move: 5, range: 2 },
  pir_uglies:     { move: 4, range: 2 },
  pir_gunship:    { move: 2, range: 3 },
  pir_raiders:    { move: 3, range: 2, stance: 'assault' },
  pir_enforcers:  { move: 3, range: 3 },
  pir_hunter:     { move: 4, range: 4, hidden: true },
  pir_skiff:      { move: 5, range: 3, jump: true, stance: 'flank' },
  // Planetary governments
  pla_fighter:    { move: 5, range: 2 },
  pla_cruiser:    { move: 1, range: 4 },
  pla_militia:    { move: 3, range: 3, stance: 'hold' },
  pla_security:   { move: 3, range: 3 },
  pla_guard:      { move: 3, range: 3, stance: 'hold' },
  pla_tank:       { move: 3, range: 4 },
  pla_turret:     { move: 0, range: 5 },
  // Droid Army
  dro_b1:         { move: 3, range: 3, stance: 'assault' },
  dro_b2:         { move: 2, range: 3 },
  dro_destroyer:  { move: 4, range: 2, stance: 'assault' },
  dro_vulture:    { move: 6, range: 2 },
  dro_hyena:      { move: 3, range: 2 },
  dro_aat:        { move: 3, range: 5 },
  dro_munificent: { move: 1, range: 4 },
  dro_tactical:   { move: 3, range: 4, stance: 'hold' },
  dro_emplacement: { move: 0, range: 5 },
};
// Officers going alone. Force users fight hand to hand.
const HERO_STATS = { move: 4, range: 3, stance: 'advance' };
const FORCE_STATS = { move: 4, range: 1, adjPct: 60, stance: 'assault' };

// What the battle orders do on a map, for the planner (the lane wording is in data/orders.js).
export const MAP_ORDER_DESC = {
  shock: `+1 move, +${SHOCK_ATK_PCT}% attack and a further +${SHOCK_ADJ_PCT}% against adjacent targets, ${SHOCK_ARMOR} armor. Shorter fights, more of your own hurt.`,
  methodical: `${METHODICAL_ATK_PCT}% attack, +${METHODICAL_ARMOR} armor, and units go out of their way to fight from cover. Fewer casualties; stages run longer.`,
  line: 'Each unit shoots the nearest enemy it can see.',
  focus: 'Each unit shoots the weakest enemy in its range, to finish units off.',
  heavy: 'Each unit shoots the enemy in its range whose firepower is cheapest to silence.',
  spread: 'Each strike picks an enemy unit at random, before the first turn.',
  concentrate: 'Every strike lands on the toughest enemy unit, before the first turn.',
  danger: 'One strike a turn from turn 2, 50% harder, on the enemy nearest your line. Everything beside the target is hit too, yours included.',
  intel: `Every hidden enemy is shown before you deploy, +2 speed, and each of your units does +${INTEL_FIRST_SHOT_PCT}% with its first shot of a stage.`,
};

// A private copy of a unit's map stats. def = the unit or enemy definition; hero = the officer's data when going alone.
export function mapStat(def, hero) {
  const base = ARM_DEFAULT[def.arm] || ARM_DEFAULT.infantry;
  if (def.arm === 'hero') return { ...base, ...(hero && hero.force ? FORCE_STATS : HERO_STATS) };
  return { ...base, ...(MAP_STATS[def.id] || {}) };
}

// Map engine 11, Real Time Combat (experimental; docs/MAP-COMBAT.md section 15). Only a battle whose input has
// `realtime` set reads these; nothing above changes. Times are in ticks.
//   turn         ticks in one old turn. Everything that was counted in turns keeps its number and is multiplied by
//                this: the turn limit, support timings, launches, late arrivals, the flee and withdrawal checks.
//   tps          ticks a second a viewer plays at 1x (not used by the rules)
//   Moving: entering a tile takes cost * turn / (move * 6) ticks (cost: 6 open, 4 road, 12 rough ..., as in turns),
//           so a unit covers its move in tiles in one old turn. Remainders carry over from step to step.
//   Firing: a reload takes `turn` ticks (the flagship: turn / shots, one shot at a time).
//   first, firstSpd, firstJitter   a unit's first shot waits max(0, first - spd * firstSpd) + 0..firstJitter-1 ticks from
//                the moment it is on the map (this is what initiative was). Overwatch starts loaded.
//   steady       standing still this long earns the steady-fire bonus (SET_PCT, setPct)
//   set          a `set` weapon (heavy weapons) fires only after standing still this long
//   owReloadPct  overwatch: a reaction shot (OVERWATCH_PCT of a normal one, at an enemy starting a step in its field of
//                fire) reloads in this % of `turn`
//   pd           Point-Defense Batteries: the cooldown between reaction shots (was once a turn)
//   passHold     a starfighter (`pass`) with only a frontal shot holds it this long, looking for a flank or rear pass
//   think        how often a unit that is content where it is looks again (no path search)
//   plan         the least time between two path searches by one unit
//   idle         how long a unit with nowhere better to go waits before it searches again
//   pivot        an AT-AT's pivot takes this long, or one of its steps if that is longer
//   quarter      a capital ship's quarter turn (at most one every old turn, then its tiles ahead one by one)
//   hold         the objective must be held this long without a break (HOLD_TURNS end-of-turn checks came to between
//                one and two turns of standing on it)
//   alone        the flagship fights on this long with no squadron left before it breaks off (FLAG_ALONE_TURNS
//                end-of-turn checks came to between two and three turns)
export const RT = {
  turn: 60, tps: 30,
  first: 33, firstSpd: 3, firstJitter: 6,
  steady: 30, set: 60, owReloadPct: 70, pd: 60, passHold: 20,
  think: 15, plan: 20, idle: 30,
  pivot: 45, quarter: 20,
  hold: 90, alone: 150,
};
// Enemy strength in a real-time battle, on top of everything a turn-based battle of the same mission gets (rules.js
// multiplies the stage's foePct by it when the battle is to be fought in real time, so it is recorded with the battle).
// The same fight goes a little differently on a clock (nobody gets a whole move and a shot before the other side can
// answer; starfighters shoot on the pass), and by how much depends on the kind of mission and the size of the forces, so
// this is fitted, paired, to the turn-based win rates: test/realtime-fit.mjs, the default Captain of
// test/difficulty-sim.mjs, the same missions and seeds in both modes.
//   RT_FOE_PCT[template][hull, Raider .. Executor] = [up to 3 stars, 4 stars, 5 stars]
//   RT_ATTACK_PCT[stage kind][hull]   attacks on the flagship (the keys of data/attack.js ATTACK_FOE_PCT)
// A template or hull that is not listed fights at 100.
export const RT_FOE_PCT = {
  sweep:     [[101, 99, 97], [98, 99, 98], [95, 95, 98], [99, 100, 99], [98, 99, 99]],
  intercept: [[109, 94, 91], [115, 126, 118], [106, 95, 101], [103, 102, 105], [102, 100, 96]],
  blockade:  [[150, 130, 158], [142, 138, 138], [107, 93, 108], [102, 99, 111], [100, 105, 106]],
  hideout:   [[99, 99, 96], [99, 97, 95], [98, 98, 96], [99, 99, 96], [97, 97, 98]],
  uprising:  [[94, 95, 90], [97, 91, 86], [98, 98, 97], [96, 99, 99], [98, 96, 99]],
  garrison:  [[99, 101, 98], [99, 101, 96], [102, 99, 97], [101, 97, 97], [98, 100, 99]],
  assault:   [[100, 100, 100], [101, 101, 100], [105, 101, 98], [101, 98, 95], [98, 98, 96]],
  subjugate: [[100, 100, 100], [100, 100, 100], [104, 96, 99], [104, 96, 95], [98, 100, 96]],
};
export const RT_ATTACK_PCT = {
  assault:  [94, 104, 98, 100, 100],
  boarding: [100, 122, 100, 100, 100],
  board:    [96, 103, 105, 103, 103],
};
// Deep Strike fights (a run's forces are smaller and worn down as it goes), by hull, on top of RT_FOE_PCT. test/run-sim.mjs.
export const RT_RUN_PCT = [106, 95, 99, 96, 96];
export const rtFoePct = (tier, tpl, diff, isRun) => { const row = (RT_FOE_PCT[tpl] || [])[tier], p = (row && row[Math.max(0, Math.min(2, (diff | 0) - 3))]) || 100; return isRun ? Math.floor((p * (RT_RUN_PCT[tier] || 100)) / 100) : p; };
export const rtAttackPct = (tier, key) => (RT_ATTACK_PCT[key] || [])[tier] || 100;
