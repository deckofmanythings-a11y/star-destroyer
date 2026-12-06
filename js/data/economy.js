// Credits, timers, Requisition (boosters) and drop rates. Integers only.
export const START_CREDITS = 400;
// Materiel: the only thing flagship systems are built with, and the only thing it is spent on.
// Every won mission pays it alongside its credits.
export const START_MATERIEL = 200;
export const MATERIEL_PCT = 80;               // materiel a won mission pays, as % of its credits
export const materielFor = (credits) => Math.floor((credits * MATERIEL_PCT) / 100);
export const START_UNITS = ['stormtrooper', 'stormtrooper', 'tie_ln'];

const MIN = 60000;
// How long a member put out of action (but not lost) takes to return, by arm.
export const RECOVER_MS = { infantry: 8 * MIN, fighter: 10 * MIN, armor: 20 * MIN, hero: 30 * MIN };
export const REINFORCE_COST_PCT = 60;         // replacing a member costs this % of (unit cost / size)
export const DISMISS_REFUND_PCT = 25;         // of unit cost, scaled by remaining strength

export const BOARD_MS = 60 * MIN;             // the mission board is redealt this often
export const NEW_ORDERS_COST = [40, 90, 200, 450, 1000];   // by flagship: redeal the board now

// Missions. A stage's enemy budget = TIER_BUDGET[flagship] * DIFF_PCT[difficulty] / 100.
export const TIER_BUDGET = [80, 115, 150, 170, 235];         // fitted with test/tier-sim.mjs: a ship with nothing upgraded wins about 3 in 4 at difficulty 3
// What a mission pays and teaches is reckoned as if the enemy were this big, so smaller flagships
// (0.7.0) did not make missions poorer: credits and xp scale by TIER_PAY / TIER_BUDGET.
export const TIER_PAY = [80, 150, 270, 460, 800];
// A Space Battle's share of the budget, by flagship: hangars are small next to the barracks on the early hulls.
export const TIER_SPACE_PCT = [38, 42, 70, 100, 100];
export const DIFF_PCT = [0, 55, 80, 105, 135, 170];           // difficulty 1..5
export const DIFF_NAMES = ['', 'Routine', 'Contested', 'Dangerous', 'Severe', 'Suicidal'];
export const DIFF_WEIGHTS = [0, 30, 30, 22, 12, 6];
export const REWARD_PCT = [0, 170, 195, 225, 265, 320];        // credits per 100 threat points
export const XP_PCT = 45;                                     // unit xp per 100 threat points (win); a third on a loss
export const COVERT_BUDGET_PCT = 55;                          // heroes go alone, so covert stages are smaller
export const MAX_ENEMY_UNITS = 9;

// Drops on a WON mission.
export const CARD_DROP_PCT = [0, 3, 5, 7, 10, 14];            // a Special Operation card, by difficulty
export const ARC_DROP_PCT = 3;                                // the opening chapter of a story arc you haven't started
export const CARD_REWARD_PCT = 180;                           // Special Operations pay this % of a normal mission
export const PROVING_DIFF = 4;

// Requisition: server-rolled boosters. Each needs a free berth of its arm.
//   table: weighted unit pulls (only types your flagship can carry are eligible)
//   vet:   weighted starting veterancy
export const PACKS = [
  { id: 'infantry', name: 'Infantry Requisition', arm: 'infantry', price: 240,
    desc: 'One platoon. Usually Stormtroopers, sometimes specialists or elites.',
    table: [['stormtrooper', 40], ['scout', 18], ['heavy_weapons', 16], ['navy_trooper', 6], ['shock_trooper', 12], ['death_trooper', 6], ['dark_trooper', 2]],
    vet: [[0, 60], [1, 28], [2, 10], [3, 2]] },
  { id: 'fighter', name: 'Starfighter Requisition', arm: 'fighter', price: 320,
    desc: 'One squadron. Usually TIE/ln, sometimes Interceptors, Gunboats or Defenders.',
    table: [['tie_ln', 40], ['tie_bomber', 22], ['tie_interceptor', 22], ['gunboat', 11], ['tie_defender', 5]],
    vet: [[0, 60], [1, 28], [2, 10], [3, 2]] },
  { id: 'armor', name: 'Armor Requisition', arm: 'armor', price: 520,
    desc: 'One walker or tank group.',
    table: [['occupier', 26], ['at_st', 40], ['at_dp', 22], ['at_at', 12]],
    vet: [[0, 65], [1, 26], [2, 9]] },
  { id: 'command', name: 'Imperial Command Dispatch', arm: 'hero', price: 900,
    desc: 'One named character joins your crew. You never get one you already have.' },
  { id: 'armory', name: 'Armory Crate', arm: 'gear', price: 380, items: 3, floor: 'milspec', boost: 125,
    desc: 'Three pieces of equipment for the forces you carry. At least one is Mil-Spec or better.' },
];
export const PACK_BY_ID = Object.fromEntries(PACKS.map(p => [p.id, p]));
export const PACK_CARD_PCT = 8;               // any Requisition can also contain a Special Operation card

// Gambits (game/gambits.js): an optional bet on some missions, with one to three objectives.
export const GAMBIT_PCT = [0, 18, 22, 26, 30, 35];            // chance a mission carries one, by difficulty
export const GAMBIT_BONUS_PCT = [0, 150, 300, 500];           // extra credits (% of the mission's) for 1, 2, 3 objectives; materiel follows
export const GAMBIT_ITEM_FLOOR = ['', 'milspec', 'prototype', 'relic'];   // and one guaranteed item of at least this rarity

export const LOG_MAX = 40;
export const MEMORIAL_MAX = 150;
export const RESCUE_BELOW = 160;              // with no units and fewer credits than this, Sector Command sends a platoon

// Equipment.
export const GEAR_DROP_PCT = [0, 22, 30, 40, 55, 70];         // a won mission drops one item, by difficulty
export const GEAR_BOOST_PCT = [0, 100, 115, 135, 165, 210];   // multiplies the non-Standard rarity weights of that drop
export const SALVAGE_PCT = 25;                                // on a WON mission, each item of a destroyed unit or fallen hero is recovered this often
export const GEAR_MAX = 150;                                  // Armory stock limit: crates cannot be opened past it
