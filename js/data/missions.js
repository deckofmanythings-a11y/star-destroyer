// Mission templates, planets and story arcs.
//   stages   theaters fought in order. Losing a Space Battle that isn't the last stage does not end
//            the mission: you land under fire and without air or orbital support instead.
//   w        weight on the board; minTier = smallest flagship that is offered it
export const TEMPLATES = [
  { id: 'sweep', name: 'Security Sweep', stages: ['objective'], w: 26, minTier: 0, factions: ['rebels', 'pirates', 'planetary', 'droids'],
    text: 'Squads go door to door and clear the target.' },
  { id: 'intercept', name: 'Convoy Interdiction', stages: ['space'], w: 24, minTier: 0, factions: ['rebels', 'pirates', 'droids'],
    text: 'Launch fighters and stop the convoy before it jumps.' },
  { id: 'blockade', name: 'Break the Blockade', stages: ['space'], w: 8, minTier: 0, factions: ['planetary'],
    text: 'The system defense force refuses inspection. Remove it.' },
  { id: 'hideout', name: 'Raid on a Hideout', stages: ['space', 'objective'], w: 18, minTier: 0, factions: ['rebels', 'pirates', 'droids'],
    text: 'Clear the pickets, then board and sweep the base.' },
  { id: 'uprising', name: 'Suppress an Uprising', stages: ['ground'], w: 16, minTier: 0, factions: ['rebels', 'planetary'],
    text: 'Open battle in the streets. Armor helps.' },
  { id: 'garrison', name: 'Seize the Garrison', stages: ['ground', 'objective'], w: 12, minTier: 0, factions: ['pirates', 'planetary', 'rebels', 'droids'],
    text: 'Break the outer defenses, then take the command center.' },
  { id: 'assault', name: 'Base Assault', stages: ['space', 'ground', 'objective'], w: 10, minTier: 1, factions: ['rebels', 'pirates', 'droids'],
    text: 'A full multi-theater assault: sky, surface, then the base itself.' },
  { id: 'subjugate', name: 'Planetary Subjugation', stages: ['space', 'ground', 'ground', 'objective'], w: 6, minTier: 2, factions: ['planetary', 'rebels'],
    text: 'Bring a world under Imperial control. Everything you have.' },
  { id: 'covert', name: 'Covert Operation', stages: ['covert'], w: 8, minTier: 0, factions: ['rebels', 'pirates', 'planetary', 'droids'], heroOnly: true,
    text: 'No troops. One or two named operatives go in alone.' },
];
export const TEMPLATE_BY_ID = Object.fromEntries(TEMPLATES.map(t => [t.id, t]));

export const PLANETS = ['Lothal', 'Garel', 'Ryloth', 'Onderon', 'Mandalore', 'Jedha', 'Scarif', 'Kashyyyk', 'Mimban', 'Corellia', 'Christophsis', 'Dantooine', 'Yavin', 'Ord Mantell',
  'Kessel', 'Tatooine', 'Bespin', 'Sullust', 'Mon Cala', 'Naboo', 'Ghorman', 'Ferrix', 'Aldhani', 'Atollon', 'Malastare', 'Rodia', 'Felucia', 'Saleucami', 'Umbara', 'Batuu',
  'Nar Shaddaa', 'Florrum', 'Vandor', 'Savareen', 'Takodana', 'Lah\'mu', 'Eadu', 'Wobani', 'Abafar', 'Raada',
  'Hoth', 'Mygeeto', 'Rhen Var', 'Mustafar', 'Nal Hutta', 'Polis Massa', 'The Anoat Belt', 'Geonosis'];

// Hostile environments. Infantry without the matching armor kit fight at a penalty on the surface
// (Ground and Objective stages). Planets not listed are temperate: no kit needed.
export const ENVIRONMENTS = {
  temperate: { id: 'temperate', name: 'Temperate', kit: null, color: '#7fae7a' },
  arctic:    { id: 'arctic',    name: 'Arctic',    kit: 'Snowtrooper', color: '#bfe3f2' },
  desert:    { id: 'desert',    name: 'Desert',    kit: 'Sandtrooper', color: '#e0b35a' },
  tropical:  { id: 'tropical',  name: 'Tropical',  kit: 'Shoretrooper', color: '#3fc7a0' },
  volcanic:  { id: 'volcanic',  name: 'Volcanic',  kit: 'Magma Trooper', color: '#e2603a' },
  swamp:     { id: 'swamp',     name: 'Swamp',     kit: 'Swamp Trooper', color: '#8a9a4a' },
  vacuum:    { id: 'vacuum',    name: 'Vacuum',    kit: 'Spacetrooper', color: '#9aa4c8' },
};
const ENV_PLANETS = {
  arctic: ['Vandor', 'Hoth', 'Mygeeto', 'Rhen Var'],
  desert: ['Tatooine', 'Jedha', 'Ryloth', 'Savareen', 'Abafar', 'Florrum', 'Saleucami', 'Geonosis'],
  tropical: ['Scarif', 'Kashyyyk', 'Yavin', 'Felucia', 'Onderon', 'Atollon', 'Mon Cala'],
  volcanic: ['Sullust', 'Mustafar'],
  swamp: ['Mimban', 'Rodia', 'Nal Hutta', 'Umbara'],
  vacuum: ['Polis Massa', 'The Anoat Belt', 'Kessel'],
};
export const PLANET_ENV = Object.fromEntries(Object.entries(ENV_PLANETS).flatMap(([env, list]) => list.map(p => [p, env])));
export const envOf = (planet) => PLANET_ENV[planet] || 'temperate';

// Story arcs: you find chapter 1 as a rare drop; winning a chapter gives you the next one.
// Each chapter is built from a template at your current flagship's scale. A chapter you lose stays
// in your hand until you win it.
export const ARCS = [
  { id: 'phoenix', name: 'The Phoenix Cell', faction: 'rebels', chapters: [
    { tpl: 'sweep', diff: 2, planet: 'Lothal', name: 'Whispers on Lothal', text: 'ISB has a name and an address in Capital City. Bring the cell leader in.' },
    { tpl: 'intercept', diff: 3, planet: 'Garel', name: 'The Garel Run', text: 'The prisoner talked. A stolen freighter convoy leaves Garel tonight.' },
    { tpl: 'hideout', diff: 3, planet: 'Atollon', name: 'Signal in the Coral', text: 'The convoy logs point to a listening post on a world not on any chart.' },
    { tpl: 'assault', diff: 4, planet: 'Atollon', name: 'Chopper Base', text: 'The whole cell is dug in under a shield. End it.' },
  ] },
  { id: 'crimson', name: 'The Crimson Corsair', faction: 'pirates', chapters: [
    { tpl: 'intercept', diff: 2, planet: 'Vandor', name: 'Stolen Coaxium', text: 'Someone is hitting Imperial fuel trains. Catch the raiders in orbit.' },
    { tpl: 'covert', diff: 2, planet: 'Nar Shaddaa', name: 'A Buyer on Nar Shaddaa', text: 'Follow the coaxium. Send someone who can pass for a criminal, or frighten one.' },
    { tpl: 'garrison', diff: 3, planet: 'Florrum', name: 'The Florrum Stronghold', text: 'The syndicate keeps its books and its guns on Florrum.' },
    { tpl: 'assault', diff: 5, planet: 'Kessel', name: 'The Corsair\'s Fleet', text: 'The Corsair has gathered every ship that owes a debt. So have you.' },
  ] },
  { id: 'ghorman', name: 'The Ghorman Question', faction: 'planetary', chapters: [
    { tpl: 'blockade', diff: 2, planet: 'Ghorman', name: 'Inspection Refused', text: 'The Ghorman assembly has closed its ports to Imperial customs.' },
    { tpl: 'uprising', diff: 3, planet: 'Ghorman', name: 'Palmo Square', text: 'The crowds are armed now. Restore order.' },
    { tpl: 'garrison', diff: 4, planet: 'Ghorman', name: 'The Assembly Hall', text: 'The government has barricaded itself in. Remove it.' },
  ] },
];
export const ARC_BY_ID = Object.fromEntries(ARCS.map(a => [a.id, a]));
