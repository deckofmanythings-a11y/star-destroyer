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
export const MAX_TURNS = 20;          // a stage not won by then is lost
export const HOLD_TURNS = 2;          // turns in a row on the objective that win the stage
export const HOLD_CLEAR = 2;          // ... with no enemy this close to it
export const REVEAL_RANGE = 2;
export const COVER_ARMOR = 30;        // against shots from the front
export const FLANK_PCT = 25;
export const REAR_PCT = 50;
export const ADJ_PCT = 20;
export const HIGH_PCT = 15;
export const SET_PCT = 10;
export const OVERWATCH_PCT = 70;      // a reaction shot does this % of a normal one
export const SHOCK_ADJ_PCT = 20;      // Shock assault doctrine: extra against adjacent targets
export const STRAFE_ROW_PCT = 60;     // air support: % of a squadron's support strike on every enemy in the row
export const BARRAGE_PCT = 60;        // walking barrage: % of an orbital strike on everything in the column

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
};
// Officers going alone. Force users fight hand to hand.
const HERO_STATS = { move: 4, range: 3, stance: 'advance' };
const FORCE_STATS = { move: 4, range: 1, adjPct: 60, stance: 'assault' };

// A private copy of a unit's map stats. def = the unit or enemy definition; hero = the officer's data when going alone.
export function mapStat(def, hero) {
  const base = ARM_DEFAULT[def.arm] || ARM_DEFAULT.infantry;
  if (def.arm === 'hero') return { ...base, ...(hero && hero.force ? FORCE_STATS : HERO_STATS) };
  return { ...base, ...(MAP_STATS[def.id] || {}) };
}
