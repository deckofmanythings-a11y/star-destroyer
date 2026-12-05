// The flagship ladder. You start in a Raider; finishing every upgrade track unlocks a Proving
// mission, and winning it gives you the next hull (which you name).
//   base      berths before upgrades: platoons / squadrons / armour / heroes. Each hull starts above the
//             previous hull's fully upgraded berths, so a promotion never leaves units without a berth.
//   trackMax  levels in each upgrade track on this hull
//   costMul   scales upgrade prices
export const HULLS = [
  { id: 'raider', name: 'Raider-class Corvette', short: 'Raider', base: { infantry: 2, fighter: 2, armour: 0, hero: 1 }, trackMax: 3, costMul: 1, len: '150 m' },
  { id: 'arquitens', name: 'Arquitens-class Light Cruiser', short: 'Arquitens', base: { infantry: 6, fighter: 6, armour: 4, hero: 2 }, trackMax: 4, costMul: 3, len: '325 m' },
  { id: 'victory', name: 'Victory-class Star Destroyer', short: 'Victory', base: { infantry: 11, fighter: 11, armour: 9, hero: 4 }, trackMax: 5, costMul: 8, len: '900 m' },
  { id: 'imperial', name: 'Imperial-class Star Destroyer', short: 'Imperial', base: { infantry: 17, fighter: 17, armour: 15, hero: 6 }, trackMax: 6, costMul: 20, len: '1,600 m' },
  { id: 'executor', name: 'Executor-class Super Star Destroyer', short: 'Executor', base: { infantry: 24, fighter: 24, armour: 22, hero: 9 }, trackMax: 8, costMul: 60, len: '19,000 m' },
];
export const HULL_BY_ID = Object.fromEntries(HULLS.map(h => [h.id, h]));
export const hullIndex = (id) => Math.max(0, HULLS.findIndex(h => h.id === id));

export const TRACKS = [
  { id: 'barracks', name: 'Barracks', cap: 'infantry', desc: '+1 platoon berth per level.' },
  { id: 'hangar', name: 'Hangar Bays', cap: 'fighter', desc: '+1 squadron berth per level.' },
  { id: 'bay', name: 'Vehicle Bay', cap: 'armour', desc: '+1 armour berth per level.' },
  { id: 'bridge', name: 'Bridge', desc: '+1 mission on the board per level, and +1 hero berth every 2 levels.' },
  { id: 'turbo', name: 'Turbolaser Batteries', desc: 'One orbital strike per level at the start of every Ground Assault (unless you lost the space battle).' },
  { id: 'medbay', name: 'Medbay & Repair Bays', desc: 'Wounded, repairs and reinforcements return 8% faster per level.' },
];
export const TRACK_BY_ID = Object.fromEntries(TRACKS.map(t => [t.id, t]));

export const TRACK_BASE_COST = 180;
// Price of the next level of a track (level = the level you have now).
export const trackCost = (hullId, level) => TRACK_BASE_COST * HULL_BY_ID[hullId].costMul * (level + 1);

export function berths(ship) {
  const h = HULL_BY_ID[ship.hull], t = ship.tracks;
  return {
    infantry: h.base.infantry + t.barracks,
    fighter: h.base.fighter + t.hangar,
    armour: h.base.armour + t.bay,
    hero: h.base.hero + Math.floor(t.bridge / 2),
  };
}
export const BOARD_BASE = 3;
export const boardSize = (ship) => Math.min(9, BOARD_BASE + ship.tracks.bridge);
export const MEDBAY_PCT = 8;
// Multiplier (%) on every recovery timer.
export const timerPct = (ship) => Math.max(36, 100 - MEDBAY_PCT * ship.tracks.medbay);
export const allTracksMaxed = (ship) => TRACKS.every(t => ship.tracks[t.id] >= HULL_BY_ID[ship.hull].trackMax);
