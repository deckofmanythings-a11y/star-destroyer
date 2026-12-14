// The flagship ladder. You start in a Raider; finishing every upgrade track unlocks a Proving
// mission, and winning it gives you the next hull (which you name).
//   cap     berths by upgrade level: cap.infantry[Barracks level], cap.fighter[Hangar Bays level],
//           cap.armor[Vehicle Bay level], cap.hero[Bridge level]. A list with one entry means that
//           system cannot be upgraded on this hull (a Raider has one fixed soldier and one fixed TIE berth).
//           Each hull starts at or above the previous hull's fully upgraded berths, so a promotion
//           never leaves units without a berth. The one exception is the Executor's TIE berths: they
//           seat twice as many, so its 12 take an Imperial's 24 squadrons once pairs merge (rules.js).
//   levels  levels of the Bridge, Turbolaser Batteries and Medbay on this hull
//   meters  real length (len is the display text): the flagship's footprint when map battles put it on the map
//   costMul scales upgrade prices. Victory 6 and Imperial 16 (0.9.0, were 8 and 20): they have more levels to buy
//           now, so the materiel to max every system stays what it was (33,480 and 172,800).
// Berths (0.9.0, docs/SCALE-PLAN.md section 2): a new hull starts with the previous hull's maximum
// and upgrades to its own; the big ranges add several berths per level. How many members a berth
// seats is set by the hull and the type (data/units.js, berthSize).
// The Raider is a short first command: one squad, one TIE element, one tank once the Vehicle Bay is built.
export const HULLS = [
  { id: 'raider', name: 'Raider-class Corvette', short: 'Raider', cap: { infantry: [1], fighter: [1], armor: [0, 1], hero: [1, 2] }, levels: 1, costMul: 1, len: '150 m', meters: 150 },
  { id: 'arquitens', name: 'Arquitens-class Light Cruiser', short: 'Arquitens', cap: { infantry: [1, 2], fighter: [1, 2, 3], armor: [1], hero: [2, 2, 3] }, levels: 2, costMul: 3, len: '325 m', meters: 325 },
  { id: 'victory', name: 'Victory-class Star Destroyer', short: 'Victory', cap: { infantry: [2, 3, 4, 5], fighter: [3, 4], armor: [1, 2, 3, 4], hero: [3, 3, 3, 4] }, levels: 3, costMul: 6, len: '900 m', meters: 900 },
  { id: 'imperial', name: 'Imperial-class Star Destroyer', short: 'Imperial', cap: { infantry: [5, 9, 13, 17, 20], fighter: [4, 9, 14, 19, 24], armor: [4, 7, 10, 13, 15], hero: [4, 4, 5, 5, 6] }, levels: 4, costMul: 16, len: '1,600 m', meters: 1600 },
  { id: 'executor', name: 'Executor-class Super Star Destroyer', short: 'Executor', cap: { infantry: [20, 28, 36, 44, 52, 60], fighter: [12, 17, 22, 27, 32, 36], armor: [15, 17, 19, 21, 23, 24], hero: [6, 6, 7, 7, 8, 9] }, levels: 5, costMul: 60, len: '19,000 m', meters: 19000 },
];
// Units on the map at once (task force), by hull; officers going alone are extra. Deep Strike's
// Expanded bays add one per arm, like the berths.
export const DEPLOY_CAP = [3, 6, 13, 24, 36];
export const HULL_BY_ID = Object.fromEntries(HULLS.map(h => [h.id, h]));
export const hullIndex = (id) => Math.max(0, HULLS.findIndex(h => h.id === id));

export const TRACKS = [
  { id: 'barracks', name: 'Barracks', cap: 'infantry', desc: 'More soldier berths per level.' },
  { id: 'hangar', name: 'Hangar Bays', cap: 'fighter', desc: 'More starfighter berths per level.' },
  { id: 'bay', name: 'Vehicle Bay', cap: 'armor', desc: 'More ground vehicle berths per level.' },
  { id: 'bridge', name: 'Bridge', desc: '+1 mission on the board per level, and more hero berths.' },
  { id: 'turbo', name: 'Turbolaser Batteries', desc: 'One orbital strike per level at the start of every Ground Assault (unless you lost the space battle), and +10% flagship attack per level in space battles.' },
  { id: 'medbay', name: 'Medbay & Repair Bays', desc: 'Wounded and repairs return 8% faster per level, and the hull is patched up faster between missions.' },
  // Map engine 9 (0.12.0): the flagship fights in space battles.
  { id: 'shields', name: 'Deflector Shields', desc: '+10 flagship armor per level in space battles.' },
  { id: 'pd', name: 'Point-Defense Batteries', desc: 'Once a turn the flagship fires at an enemy starfighter that comes close; stronger every level.' },
  { id: 'flight', name: 'Flight Control', desc: 'One more squadron launched from the hangar each turn of a space battle, per level.' },
];
export const TRACK_BY_ID = Object.fromEntries(TRACKS.map(t => [t.id, t]));

export const TRACK_BASE_COST = 180;
// Price in materiel of the next level of a track (level = the level you have now).
export const trackCost = (hullId, level) => TRACK_BASE_COST * HULL_BY_ID[hullId].costMul * (level + 1);

// Levels a system has on a hull. 0 = the hull does not have that system.
export const trackMaxOf = (hullId, trackId) => {
  const h = HULL_BY_ID[hullId], t = TRACK_BY_ID[trackId];
  return t.cap ? h.cap[t.cap].length - 1 : h.levels;
};
// The systems a hull actually has.
export const tracksOf = (hullId) => TRACKS.filter(t => trackMaxOf(hullId, t.id) > 0);
const at = (list, lvl) => list[Math.max(0, Math.min(list.length - 1, lvl | 0))];
export function berths(ship) {
  const c = HULL_BY_ID[ship.hull].cap, t = ship.tracks;
  // ship.extra: Deep Strike's Expanded bays. One more berth of every arm this hull can carry at all.
  const more = (list) => (list[list.length - 1] > 0 ? ship.extra | 0 : 0);
  return { infantry: at(c.infantry, t.barracks) + more(c.infantry), fighter: at(c.fighter, t.hangar) + more(c.fighter), armor: at(c.armor, t.bay) + more(c.armor), hero: at(c.hero, t.bridge) };
}
// Berths with nothing upgraded, and with everything upgraded.
export const baseBerths = (hullId) => { const c = HULL_BY_ID[hullId].cap; return { infantry: c.infantry[0], fighter: c.fighter[0], armor: c.armor[0], hero: c.hero[0] }; };
export const maxBerths = (hullId) => { const c = HULL_BY_ID[hullId].cap, last = (l) => l[l.length - 1]; return { infantry: last(c.infantry), fighter: last(c.fighter), armor: last(c.armor), hero: last(c.hero) }; };
export const deployCap = (ship) => DEPLOY_CAP[hullIndex(ship.hull)] + 3 * (ship.extra | 0);
export const BOARD_BASE = 3;
export const boardSize = (ship) => Math.min(9, BOARD_BASE + ship.tracks.bridge);
export const MEDBAY_PCT = 8;
// Multiplier (%) on every recovery timer.
export const timerPct = (ship) => Math.max(36, 100 - MEDBAY_PCT * ship.tracks.medbay);
export const allTracksMaxed = (ship) => TRACKS.every(t => (ship.tracks[t.id] | 0) >= trackMaxOf(ship.hull, t.id));

// The flagship in a space battle (map engine 9, docs/MAP-COMBAT.md section 11). Integers only.
//   hp, atk, armor  hull points, attack and armor (a CR90 is 260 / 60 / 60)
//   shots   shots per activation, each at a target picked afresh
//   spd     initiative (slow)          launch  squadrons launched from the hangar per turn, before Flight Control
// Move and range are data/mapstats.js FLAG_MOVE and FLAG_RANGE, scaled by the map's class like everyone's.
export const FLAGSHIP = {
  raider:    { hp: 36, atk: 45, armor: 10, shots: 1, spd: 4, launch: 1 },
  arquitens: { hp: 38, atk: 55, armor: 10, shots: 1, spd: 3, launch: 2 },
  victory:   { hp: 60, atk: 70, armor: 15, shots: 1, spd: 2, launch: 2 },
  imperial:  { hp: 220, atk: 85, armor: 15, shots: 2, spd: 2, launch: 4 },
  executor:  { hp: 660, atk: 100, armor: 20, shots: 3, spd: 1, launch: 6 },
};
// Section 12 difficulty pass, first cut (hp / armor; never crippled once enemies could not reach her): raider 200/45,
// arquitens 360/50, victory 700/60, imperial 1200/70, executor 2400/80.
// 0.12.0 as first built (too strong: it all but won hard space battles alone and was never crippled):
// raider 300/55/50/1/4/1, arquitens 600/70/60/1/3/1, victory 1400/95/75/2/2/2, imperial 2600/120/90/3/2/3, executor 6000/160/110/4/1/4.
export const TURBO_ATK_PCT = 10;         // flagship attack per Turbolaser Batteries level
export const SHIELD_ARMOR = 10;          // flagship armor per Deflector Shields level
// Hull damage (save.ship.hullPct, 0..100) and repair (save.ship.repair, completed missions left).
//   FLAG_REPAIR_PCT   hull points (of 100) patched after every completed mission that did not cripple the flagship, scaled
//                     up by the Medbay (100 / timerPct): 34 bare, 94 with the Medbay at its best
//   FLAG_REPAIR_MISSIONS  completed missions a crippled flagship spends under repair (shortened by the Medbay, never
//                     below FLAG_REPAIR_MIN); meanwhile it fights at half attack and half its hull points at most
//   FLAG_LOSS         upgrade levels destroyed when the flagship is crippled, by hull (none when it was already under repair)
export const FLAG_REPAIR_PCT = 34;
export const FLAG_REPAIR_MISSIONS = 4;
export const FLAG_REPAIR_MIN = 2;
export const FLAG_LOSS = [1, 1, 2, 2, 2];
export const FLAG_CRIPPLED_PCT = 25;     // hull a crippled flagship limps home with, so it still fights the next space battle
export const hullRepairPct = (ship) => Math.floor((FLAG_REPAIR_PCT * 100) / timerPct(ship));
export const repairMissions = (ship) => Math.max(FLAG_REPAIR_MIN, Math.floor((FLAG_REPAIR_MISSIONS * timerPct(ship) + 50) / 100));
