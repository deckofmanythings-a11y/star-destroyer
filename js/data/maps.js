// Battle maps for the map engine (engine/battle-map.js). See docs/MAP-COMBAT.md.
// One character per tile:
//   .  open        c  cover       h  high ground     =  road
//   ~  rough       #  blocked (wall, cliff, asteroid)  O  objective
// The Captain deploys in the left-hand columns, the enemy in the right-hand ones.
// A map can be flipped top to bottom (stage.map.flip) for variety.
import { hashString } from '../engine/rng.js';

export const MAPS = [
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
export const MAP_BY_ID = Object.fromEntries(MAPS.map(m => [m.id, m]));
export const MAPS_BY_THEATER = {};
for (const m of MAPS) (MAPS_BY_THEATER[m.theater] = MAPS_BY_THEATER[m.theater] || []).push(m);

// The map a mission's stage is fought on: fixed by the mission's id, so the Captain sees it before committing.
export function stageMap(missionId, i, theater) {
  const list = MAPS_BY_THEATER[theater], h = hashString(String(missionId) + ':' + i);
  return { id: list[h % list.length].id, flip: (h >>> 8) & 1 };
}
// Columns each side may deploy in.
export const deployCols = (width) => (width >= 10 ? 3 : 2);
// Theaters where standing on the objective wins the stage.
export const CAPTURE_THEATERS = ['ground', 'objective'];
