// The flagship ladder. You start in a Raider; finishing every upgrade track unlocks a Proving
// mission, and winning it gives you the next hull (which you name).
//   cap     berths by upgrade level: cap.infantry[Barracks level], cap.fighter[Hangar Bays level],
//           cap.armor[Vehicle Bay level], cap.hero[Bridge level]. A list with one entry means that
//           system does not exist on this hull (a Raider has no Vehicle Bay and one fixed hangar).
//           Each hull starts at or above the previous hull's fully upgraded berths, so a promotion
//           never leaves units without a berth.
//   levels  levels of the Bridge, Turbolaser Batteries and Medbay on this hull
//   costMul scales upgrade prices
// The Raider is a short first command: three platoons, one squadron, no armor, one level per system.
export const HULLS = [
  { id: 'raider', name: 'Raider-class Corvette', short: 'Raider', cap: { infantry: [2, 3], fighter: [1], armor: [0], hero: [1, 2] }, levels: 1, costMul: 1, len: '150 m' },
  { id: 'arquitens', name: 'Arquitens-class Light Cruiser', short: 'Arquitens', cap: { infantry: [3, 4], fighter: [1, 2, 3], armor: [0, 1, 2], hero: [2, 2, 3] }, levels: 2, costMul: 3, len: '325 m' },
  { id: 'victory', name: 'Victory-class Star Destroyer', short: 'Victory', cap: { infantry: [4, 5], fighter: [3, 4, 5], armor: [2, 3], hero: [3, 3, 3, 4] }, levels: 3, costMul: 8, len: '900 m' },
  { id: 'imperial', name: 'Imperial-class Star Destroyer', short: 'Imperial', cap: { infantry: [5, 6, 7, 8], fighter: [5, 6, 7, 8], armor: [3, 4, 5, 6], hero: [4, 4, 5, 5, 6] }, levels: 4, costMul: 20, len: '1,600 m' },
  { id: 'executor', name: 'Executor-class Super Star Destroyer', short: 'Executor', cap: { infantry: [8, 9, 10, 11, 12, 13], fighter: [8, 9, 10, 11, 12, 13], armor: [6, 7, 8, 9, 10, 11], hero: [6, 6, 7, 7, 8, 9] }, levels: 5, costMul: 60, len: '19,000 m' },
];
export const HULL_BY_ID = Object.fromEntries(HULLS.map(h => [h.id, h]));
export const hullIndex = (id) => Math.max(0, HULLS.findIndex(h => h.id === id));

export const TRACKS = [
  { id: 'barracks', name: 'Barracks', cap: 'infantry', desc: '+1 platoon berth per level.' },
  { id: 'hangar', name: 'Hangar Bays', cap: 'fighter', desc: '+1 squadron berth per level.' },
  { id: 'bay', name: 'Vehicle Bay', cap: 'armor', desc: '+1 armor berth per level.' },
  { id: 'bridge', name: 'Bridge', desc: '+1 mission on the board per level, and more hero berths.' },
  { id: 'turbo', name: 'Turbolaser Batteries', desc: 'One orbital strike per level at the start of every Ground Assault (unless you lost the space battle).' },
  { id: 'medbay', name: 'Medbay & Repair Bays', desc: 'Wounded and repairs return 8% faster per level.' },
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
export const BOARD_BASE = 3;
export const boardSize = (ship) => Math.min(9, BOARD_BASE + ship.tracks.bridge);
export const MEDBAY_PCT = 8;
// Multiplier (%) on every recovery timer.
export const timerPct = (ship) => Math.max(36, 100 - MEDBAY_PCT * ship.tracks.medbay);
export const allTracksMaxed = (ship) => TRACKS.every(t => ship.tracks[t.id] >= trackMaxOf(ship.hull, t.id));
