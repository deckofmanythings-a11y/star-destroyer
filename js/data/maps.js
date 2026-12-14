// Battle maps for the map engine (engine/battle-map.js). See docs/MAP-COMBAT.md.
// One character per tile:
//   .  open        c  cover       h  high ground     =  road
//   ~  rough       #  blocked (wall, cliff, asteroid)  O  objective
// The Captain deploys in the left-hand columns, the enemy in the right-hand ones.
// A map can be flipped top to bottom (stage.map.flip) for variety.
// Size classes (cls): 0 the original maps (map engines 7 and 8, and engine 9 if a battle is given one), 1 twice that size
// each way (engine 9, Raider and Arquitens), 2 three times (engine 9, Victory and up). The large maps are in maps-large.js.
import { hashString } from '../engine/rng.js';
import { MAPS_LARGE } from './maps-large.js';
import { MAPS_ABOARD } from './maps-aboard.js';

const MAPS_CLASSIC = [
  // Ground Assault, 10 x 6
  { id: 'crossroads', theater: 'ground', name: 'Crossroads', rows: [
    '...c..~.c.',
    '..c..#..h.',
    '====.#.c.O',
    '...=====..',
    '..c..~.c..',
    '...c....h.' ] },
  { id: 'ridge', theater: 'ground', name: 'Ridge Line', rows: [
    '....h.c...',
    '..c.h...c.',
    '....~~..O.',
    '..c.~~.c..',
    '....h...c.',
    '...ch.....' ] },
  { id: 'outskirts', theater: 'ground', name: 'Outskirts', rows: [
    '..c.#...c.',
    '....#.c...',
    '..=======O',
    '..c...c.#.',
    '....~...#.',
    '...c.~..c.' ] },
  // Objective, 7 x 5
  { id: 'bunker', theater: 'objective', name: 'Bunker', rows: [
    '..#...c',
    '....c..',
    '..#..O.',
    '....c..',
    '..#...c' ] },
  { id: 'hangar', theater: 'objective', name: 'Hangar', rows: [
    '...c...',
    '.c...c.',
    '..##.O.',
    '.c...c.',
    '...c...' ] },
  { id: 'corridors', theater: 'objective', name: 'Corridors', rows: [
    '....c..',
    '..#...c',
    '..#..O.',
    '..#...c',
    '....c..' ] },
  // Covert Action, 6 x 4
  { id: 'safehouse', theater: 'covert', name: 'Safehouse', rows: [
    '..#.c.',
    '......',
    '...c..',
    '..#...' ] },
  { id: 'archive', theater: 'covert', name: 'Archive', rows: [
    '...c..',
    '.c#...',
    '..#.c.',
    '......' ] },
  // Space Battle, 10 x 6. The flagship is drawn off the left edge beside these rows; it is not in play.
  { id: 'open_space', theater: 'space', name: 'Open Space', flagship: [1, 4], rows: [
    '..........',
    '....#.....',
    '..........',
    '......#...',
    '..........',
    '..........' ] },
  { id: 'debris', theater: 'space', name: 'Debris Field', flagship: [1, 4], rows: [
    '....#.....',
    '......#...',
    '...#......',
    '......#...',
    '....#.....',
    '..........' ] },
];
for (const m of MAPS_CLASSIC) m.cls = 0;
// The interior maps of the flagship (maps-aboard.js) come last, so no other theater's list or pick changes.
export const MAPS = MAPS_CLASSIC.concat(MAPS_LARGE, MAPS_ABOARD);
export const MAP_BY_ID = Object.fromEntries(MAPS.map(m => [m.id, m]));
// MAPS_BY_CLASS[cls][theater] = the maps of that size for that theater, in the order above.
export const MAPS_BY_CLASS = [{}, {}, {}];
for (const m of MAPS) (MAPS_BY_CLASS[m.cls][m.theater] = MAPS_BY_CLASS[m.cls][m.theater] || []).push(m);
// The original maps by theater: what engines 7 and 8 pick from when a stage names no map.
export const MAPS_BY_THEATER = MAPS_BY_CLASS[0];
// Map engine 9: the size class a flagship's battles are fought on (tier 0 Raider .. 4 Executor).
export const mapClassFor = (tier) => ((tier | 0) <= 1 ? 1 : 2);
// Grid sizes [width, height] by class and theater.
export const MAP_SIZE = [
  { ground: [10, 6], objective: [7, 5], covert: [6, 4], space: [10, 6] },
  { ground: [20, 12], objective: [14, 10], covert: [12, 8], space: [20, 12], aboard: [14, 10] },
  { ground: [30, 18], objective: [21, 15], covert: [18, 12], space: [30, 18], aboard: [21, 15] },
];
// The interior map an attack on the flagship fights aboard (section 13): one of the class's maps for that goal, fixed by
// the attack's id like a mission's stage map. goal: 'bridge' | 'prisoner' | 'prototype' | 'reactor' | 'intel'.
export function aboardMap(attackId, goal, cls) {
  const all = (MAPS_BY_CLASS[cls] && MAPS_BY_CLASS[cls].aboard) || MAPS_BY_CLASS[1].aboard, list = all.filter(m => m.goal === goal);
  const pool = list.length ? list : all, h = hashString(String(attackId) + ':aboard');
  return { id: pool[h % pool.length].id, flip: (h >>> 8) & 1 };
}

// The map a mission's stage is fought on: fixed by the mission's id, so the Captain sees it before committing.
// cls = the size class (mapClassFor); absent = the original maps, as before engine 9.
export function stageMap(missionId, i, theater, cls = 0) {
  const list = MAPS_BY_CLASS[cls] && MAPS_BY_CLASS[cls][theater] ? MAPS_BY_CLASS[cls][theater] : MAPS_BY_CLASS[0][theater], h = hashString(String(missionId) + ':' + i);
  return { id: list[h % list.length].id, flip: (h >>> 8) & 1 };
}
// Columns each side may deploy in: 3 on the old 10-wide maps and 2 on the narrower ones (unchanged), and about 18% of
// the width on the large maps: 4 on 20-wide, 5 on 30-wide, 3 on 14, 4 on 21, 2 on 12, 3 on 18.
export const deployCols = (width) => (width <= 10 ? (width >= 10 ? 3 : 2) : Math.max(2, Math.round((width * 18) / 100)));
// Theaters where standing on the objective wins the stage. Aboard the flagship (section 13) it is the enemy who must
// stand on it: holding it wins the stage for them.
export const CAPTURE_THEATERS = ['ground', 'objective', 'aboard'];
