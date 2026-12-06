// Deep Strike: the roguelite mode. A retired flagship goes out alone, bare-bones, for a short and
// brutal string of missions. Rewards go to the main account. Integers only.
//
// A run is a small save of its own (save.run) with its own units, heroes and gear. Its clock is the
// mission number, not the time of day: the wounded sit out the next mission and then return, and
// nobody is replaced unless a spoil says so. One lost mission ends the run.
export const RUN_LENGTH = 6;                       // missions in a run; the last one is the Final Objective
export const RUN_DIFF = [2, 2, 3, 3, 4, 5];        // difficulty shown for each mission
// Enemy strength of each mission, % of a normal one at that difficulty for a full ship of that hull.
// One row per hull (Raider .. Imperial): a bare-bones big ship carries far less than a full one.
// Tuned with test/run-sim.mjs so every mission can end the run, not only the last two.
export const RUN_BUDGET_PCT = [
  [142, 140, 109, 109, 85, 53],
  [196, 122, 100, 100, 85, 64],
  [172, 140, 107, 112, 85, 62],
  [196, 150, 109, 116, 89, 64],
];
// Out of action after mission n: back for mission n + this. By hull (Raider .. Imperial): the two
// small ships carry too few units to have anyone sit a mission out, so their wounded are back at once.
export const RUN_RECOVER_STEPS = [1, 1, 2, 2];
export const RUN_DEATH_ADD = 10;                   // extra chance (points) that someone put out of action is lost for good
export const RUN_COOLDOWN_MS = 8 * 3600000;        // a retired ship needs this long to refit between runs
export const RUN_OFFERS = 3;                       // missions to choose from each step (the Final Objective is a single mission)
export const RUN_SPOILS = 3;                       // spoils to choose from after each win

// What a run starts with, by the retired hull's place on the ladder (0 Raider .. 3 Imperial).
// Each list fits the hull's berths with nothing upgraded.
export const RUN_START = [
  { units: ['stormtrooper', 'stormtrooper', 'tie_ln'], heroes: 0 },
  { units: ['stormtrooper', 'stormtrooper', 'scout', 'tie_ln'], heroes: 1 },
  { units: ['stormtrooper', 'stormtrooper', 'heavy_weapons', 'scout', 'tie_ln', 'tie_interceptor', 'tie_bomber', 'at_st', 'occupier'], heroes: 1 },
  { units: ['stormtrooper', 'stormtrooper', 'shock_trooper', 'heavy_weapons', 'scout', 'tie_ln', 'tie_ln', 'tie_interceptor', 'tie_bomber', 'tie_bomber', 'at_st', 'at_st', 'at_at'], heroes: 2 },
];
// The Final Objective, by hull.
export const RUN_FINAL_TPL = ['hideout', 'assault', 'subjugate', 'subjugate'];

// Spoils: after each won mission you pick one. w = weight.
export const SPOILS = [
  { id: 'unit', w: 30, name: 'Fresh unit' },                 // a new unit, sometimes elite or veteran (needs a free berth)
  { id: 'gear', w: 26, name: 'Equipment cache' },            // RUN_GEAR_ITEMS items, better than usual
  { id: 'refit', w: 16, name: 'Field reinforcements' },      // every unit back to full strength, the wounded return
  { id: 'hero', w: 12, name: 'Officer transfer' },           // a named character joins the run (needs a free hero berth)
  { id: 'drill', w: 10, name: 'Veteran cadre' },             // every unit gains a rank
  { id: 'berth', w: 8, name: 'Expanded bays' },              // one more berth of each arm, and one more orbital strike
];

export const RUN_GEAR_ITEMS = 3;                   // items in an Equipment cache
export const RUN_GEAR_FLOOR = 'milspec';           // and their lowest rarity

// Rewards for the main account when the run ends (finished, lost or abandoned).
export const RUN_CREDIT_PCT = 60;                  // of the credits the won missions were worth
export const RUN_COMPLETE_CREDITS = [600, 1500, 4000, 10000];   // bonus for finishing, by hull
export const schematicsFor = (wins, complete) => Math.floor(wins / 2) + (complete ? 2 : 0);
export const ARTIFACT_PARTIAL_PCT = 15;            // chance of an Artifact from an unfinished run with 4+ wins (finishing always gives one)
export const ARTIFACT_PARTIAL_WINS = 4;
export const ARTIFACT_ARC_PCT = 10;                // the last chapter of a story arc can also give one

// Special rooms: flagship upgrades bought only with Prototype Schematics, which only Deep Strike
// gives. Unlike the six systems, rooms are kept when you move to a new hull.
export const ROOM_MAX = 3;
export const ROOM_COST = [1, 2, 3];                // schematics for level 1, 2, 3
export const ROOMS = [
  { id: 'bacta_ward', name: 'Bacta Ward', per: 4, desc: 'Fewer of the fallen are lost for good: -4 points per level on every permanent-loss roll.' },
  { id: 'ion_battery', name: 'Ion Pulse Battery', per: 1, desc: 'One more orbital strike per level at the start of every Ground Assault.' },
  { id: 'sim_deck', name: 'Simulator Deck', per: 10, desc: 'Units and officers earn 10% more experience per level.' },
  { id: 'salvage_bay', name: 'Salvage Bay', per: 10, desc: 'Equipment lost with a unit is recovered 10% more often per level (won missions only).' },
  { id: 'isb_office', name: 'ISB Field Office', per: 3, desc: 'Won missions turn up Special Orders 3% more often per level.' },
];
export const ROOM_BY_ID = Object.fromEntries(ROOMS.map(r => [r.id, r]));
export const roomBonus = (save, id) => ((save.rooms && save.rooms[id]) || 0) * ROOM_BY_ID[id].per;
