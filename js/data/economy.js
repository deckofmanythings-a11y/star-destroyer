// Credits, timers, Requisition (boosters) and drop rates. Integers only.
export const START_CREDITS = 400;
// Materiel: the only thing flagship systems are built with, and the only thing it is spent on.
// Every won mission pays it alongside its credits.
export const START_MATERIEL = 200;
export const MATERIEL_PCT = 80;               // materiel a won mission pays, as % of its credits
export const materielFor = (credits) => Math.floor((credits * MATERIEL_PCT) / 100);
// A new Captain's forces (0.9.0): six Stormtroopers (one a Corporal) and an element of two TIE fighters.
//   n = members, ranks = rank of each (the rest are rank 0); all start Green.
export const START_FORCE = [{ type: 'stormtrooper', n: 6, ranks: [1] }, { type: 'tie_ln', n: 2 }];

const MIN = 60000;
// How long a member put out of action (but not lost) takes to return, by arm.
export const RECOVER_MS = { infantry: 8 * MIN, fighter: 10 * MIN, armor: 20 * MIN, hero: 30 * MIN };
export const REINFORCE_COST_PCT = 60;         // replacing a member costs this % of (unit cost / size)
// ... and this % of that by flagship (0.9.0): an Imperial or Executor task force is 24 to 36 units, so a won mission's losses
// would cost two to three times the share of its pay they did before.
export const REINFORCE_HULL_PCT = [100, 100, 100, 50, 50];
export const DISMISS_REFUND_PCT = 25;         // of unit cost, scaled by remaining strength (whole units; a named member goes for nothing)

export const BOARD_MS = 60 * MIN;             // the mission board is redealt this often
export const NEW_ORDERS_COST = [40, 90, 200, 450, 1000];   // by flagship: redeal the board now

// Missions. A stage's enemy budget = TIER_BUDGET[flagship] * DIFF_PCT[difficulty] / 100.
export const TIER_BUDGET = [80, 115, 150, 170, 235];         // fitted with test/tier-sim.mjs: a ship with nothing upgraded wins about 3 in 4 at difficulty 3
// What a mission pays and teaches is reckoned as if the enemy were this big, so smaller flagships
// (0.7.0) did not make missions poorer: credits and xp scale by TIER_PAY / TIER_BUDGET.
// Executor 1400 (0.9.0, was 800): it fields three times the units, so a won mission's losses cost three times as much to
// reinforce; the Executor has no next hull, so the extra materiel only speeds its own upgrades.
export const TIER_PAY = [80, 150, 270, 460, 1400];
// A Space Battle's share of the budget, by flagship: hangars are small next to the barracks on the early hulls.
export const TIER_SPACE_PCT = [38, 42, 70, 100, 100];
export const DIFF_PCT = [0, 55, 80, 105, 135, 170];           // difficulty 1..5
export const DIFF_NAMES = ['', 'Routine', 'Contested', 'Dangerous', 'Severe', 'Suicidal'];
// What the stars mean, on every flagship (0.12.0, measured with test/difficulty-sim.mjs; docs/MAP-COMBAT.md section 12).
export const DIFF_DESC = ['',
  'No real risk: you win, and few are even hurt.',
  'Light risk: a few lost for good, a failure almost never.',
  'Losses you will notice, and now and then a failed mission.',
  'Needs a plan. Careless orders fail about a third of these, at heavy cost.',
  'Needs a careful plan. Careless orders fail half of these and lose whole units.'];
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
// A Proving Action's enemy, as % of a normal mission's at that difficulty, by flagship (0.9.0, fitted with
// test/tier-sim.mjs proving rows to the win rates before the scale redesign). Its pay is kept as if it were 100.
export const PROVING_BUDGET_PCT = [90, 100, 125, 62];

// Requisition: server-rolled boosters. Which are offered depends on each arm's loop level on the
// current hull (data/units.js, isNamed): level 'named' packs bring one member, 'whole' packs one full unit.
//   head:  price per member. A named pack costs one head; a whole pack costs head x packHeads(hull, arm).
//          Named heads (0.9.0 balance pass): Recruit 35 and Pilot 45 make replacing a won mission's dead cost about the
//          share of its pay that Reinforce did before; whole-unit heads stay at the old per-head price.
//   price: a fixed price (officers, equipment)
//   table: weighted unit pulls (only types the flagship can carry, and can seat, are eligible)
//   vet:   weighted starting veterancy
const INF_TABLE = [['stormtrooper', 40], ['scout', 18], ['heavy_weapons', 16], ['navy_trooper', 6], ['shock_trooper', 12], ['death_trooper', 6], ['dark_trooper', 2]];
const FTR_TABLE = [['tie_ln', 40], ['tie_bomber', 22], ['tie_interceptor', 22], ['gunboat', 11], ['tie_defender', 5]];
const ARM_TABLE = [['occupier', 26], ['at_st', 40], ['at_dp', 22], ['at_at', 12]];
const VET = [[0, 60], [1, 28], [2, 10], [3, 2]], VET_ARMOR = [[0, 65], [1, 26], [2, 9]];
// One named recruit (0.10.2): half the whole-unit chance of anything above Green. Weights out of 200.
const VET_NAMED = [[0, 160], [1, 28], [2, 10], [3, 2]], VET_NAMED_ARMOR = [[0, 165], [1, 26], [2, 9]];
export const PACKS = [
  { id: 'recruit', name: 'Recruit Call-up', arm: 'infantry', level: 'named', head: 35, table: INF_TABLE, vet: VET_NAMED,
    desc: 'One soldier: random type, random rank, sometimes with a piece of equipment.' },
  { id: 'pilot', name: 'Pilot Posting', arm: 'fighter', level: 'named', head: 45, table: FTR_TABLE, vet: VET_NAMED,
    desc: 'One fighter and its pilot: random type, random rank, sometimes with a piece of equipment.' },
  { id: 'vehicle', name: 'Vehicle Allocation', arm: 'armor', level: 'named', head: 175, table: ARM_TABLE, vet: VET_NAMED_ARMOR,
    desc: 'One vehicle and its commander: random type, random rank, sometimes with a piece of equipment.' },
  { id: 'infantry', name: 'Infantry Requisition', arm: 'infantry', level: 'whole', head: 25, table: INF_TABLE, vet: VET,
    desc: 'One full squad. Usually Stormtroopers, sometimes specialists or elites.' },
  { id: 'fighter', name: 'Starfighter Requisition', arm: 'fighter', level: 'whole', head: 55, table: FTR_TABLE, vet: VET,
    desc: 'One full squadron or wing. Usually TIE/ln, sometimes Interceptors, Gunboats or Defenders.' },
  // A fixed price since 0.13.0, when a tank berth went from 3 seats to 2: 175 a head x 3, as before (issued only on the
  // Imperial and Executor, which both seated three).
  { id: 'armor', name: 'Armor Requisition', arm: 'armor', level: 'whole', price: 525, table: ARM_TABLE, vet: VET_ARMOR,
    desc: 'One full ground berth: an AT-AT, a lance of walkers or a section of tanks.' },
  { id: 'command', name: 'Imperial Command Dispatch', arm: 'hero', price: 900,
    desc: 'One named character joins your crew. You never get one you already have.' },
  { id: 'armory', name: 'Armory Crate', arm: 'gear', price: 380, items: 3, floor: 'milspec', boost: 125,
    desc: 'Three pieces of equipment for the forces you carry. At least one is Mil-Spec or better.' },
];
// Heads a whole-unit pack is priced for: a full soldier berth, a full TIE berth (Armor Requisition has a fixed price).
export const PACK_HEADS = { infantry: 'soldier', fighter: 'tie', armor: 'tank' };
export const PACK_GEAR_PCT = 25;              // a named pack's recruit brings one item for the Armory this often
export const PACK_BY_ID = Object.fromEntries(PACKS.map(p => [p.id, p]));
export const PACK_CARD_PCT = 8;               // any Requisition can also contain a Special Operation card

// Gambits (game/gambits.js): an optional bet on some missions, with one to three objectives.
export const GAMBIT_PCT = [0, 18, 22, 26, 30, 35];            // chance a mission carries one, by difficulty
export const GAMBIT_BONUS_PCT = [0, 150, 300, 500];           // extra credits (% of the mission's) for 1, 2, 3 objectives; materiel follows
export const GAMBIT_ITEM_FLOOR = ['', 'milspec', 'prototype', 'relic'];   // and one guaranteed item of at least this rarity

export const LOG_MAX = 40;
export const MEMORIAL_MAX = 150;
export const RESCUE_BELOW = 160;              // with no units and fewer credits than this, Sector Command sends one free recruit
export const TASK_FORCE_MAX = 10;             // saved task forces

// Equipment.
export const GEAR_DROP_PCT = [0, 22, 30, 40, 55, 70];         // a won mission drops one item, by difficulty
export const GEAR_BOOST_PCT = [0, 100, 115, 135, 165, 210];   // multiplies the non-Standard rarity weights of that drop
export const SALVAGE_PCT = 25;                                // on a WON mission, each item of a destroyed unit or fallen hero is recovered this often
export const GEAR_MAX = 150;                                  // Armory stock limit: crates cannot be opened past it
