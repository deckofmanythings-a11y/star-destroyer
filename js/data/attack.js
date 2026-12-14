// Attacks on the flagship (0.12.0, map engine 9, docs/MAP-COMBAT.md section 13). Integers only.
// Rarely, straight after an Orders mission (never a Deep Strike mission, never a Proving Action), Rebels or Pirates hit
// the Captain's own flagship before anyone can heal, reinforce or repair. game/rules.js rolls it, builds it
// (game/missiongen.js genAttack) and resolves it (defendAttack).

// The roll, with the mission's seeded rng (its seed ^ ATTACK_SALT): ATTACK_PCT % of completed missions. None on a new
// save's first ATTACK_GRACE completed missions, and never on the mission straight after the one that brought the last.
export const ATTACK_PCT = 4;
export const ATTACK_GRACE = 5;
export const ATTACK_SALT = 0x0a77ac4e;

// What comes, by seeded weights.
//   assault   a Space Battle against capital ships and fighters, the flagship in the line
//   boarding  the same Space Battle, then (if any enemy capital ship is still in the fight at the end of turn
//             BOARD_TURN) a boarding party fights its way to the bridge
//   raid      a small elite band already aboard goes for one goal: no Space Battle
export const ATTACK_KINDS = [['assault', 45], ['boarding', 30], ['raid', 25]];
export const ATTACK_FACTIONS = ['rebels', 'pirates'];
export const RAID_GOALS = ['prisoner', 'prototype', 'reactor', 'intel'];
export const ATTACK_DIFFS = [2, 3, 4];                  // the strength, as mission stars (picked evenly)
export const BOARD_TURN = 3;

// Who comes. Space: capital ships first (at least one) until they have spent ATTACK_CAPITAL_PCT % of the stage's
// budget, then fighters with the rest; of those fighters the first ceil(n / 2) start on the map and the rest wait in
// their capital ships' hangars, launching ATTACK_LAUNCH a turn per capital ship from turn 2 (engine stage.foeLaunch).
// Aboard: the boarding party or the raiders, from these types only (the raid's first pick is ATTACK_RAID_LEAD when set).
export const ATTACK_CAPITAL_PCT = 45;
export const ATTACK_LAUNCH = 1;
export const ATTACK_POOLS = {
  rebels:  { boarding: ['reb_troopers', 'reb_commandos'], raid: ['reb_commandos'] },
  pirates: { boarding: ['pir_raiders', 'pir_enforcers', 'pir_hunter'], raid: ['pir_enforcers'] },
};
export const ATTACK_RAID_LEAD = { rebels: null, pirates: 'pir_hunter' };
// Enemy budget as % of a mission stage's (economy.js TIER_BUDGET x DIFF_PCT; space also x TIER_SPACE_PCT): bigger than a
// mission's so there are fighters to launch and a party to fight room by room; the strength on the map is then set by
// ATTACK_FOE_PCT below.
export const ATTACK_BUDGET_PCT = { space: 200, boarding: 120, raid: 80 };

// Enemy strength on the map: data/mapstats.js foePct for the theater (an aboard stage reads the Objective rows) x the
// ship's mission scale (rules.js foeScale) x this % by kind and stage, by flagship (Raider .. Executor). Fitted with
// test/attack-sim.mjs to: a half-upgraded hull that left a third of its troops aboard wins a raid about 70-80% of the
// time, a boarding 60-70%, an assault 65-75%.
export const ATTACK_FOE_PCT = {
  assault:  [60, 60, 55, 85, 80],          // the assault's Space Battle
  boarding: [60, 35, 50, 85, 80],          // the boarding's Space Battle
  board:    [140, 80, 95, 110, 110],        // the boarding party, aboard
  raid:     [145, 115, 100, 100, 100],      // the raiders, aboard
};
// A big ship has a big garrison: aboard, the enemy brings this % of the units genAttack picked (copies of them in order,
// as data/mapstats.js mapEnemies does), at most ATTACK_MAX_ABOARD units. By flagship, Raider .. Executor.
export const ATTACK_COUNT_PCT = {
  board: [100, 100, 100, 100, 100],
  raid:  [100, 100, 200, 220, 260],
};
export const ATTACK_MAX_ABOARD = 14;

// The fight aboard (engine stage.defend): troops who went on the mission come in through the doors on turn 2 or 3
// (1 + LATE_MIN .. 1 + LATE_MAX, seeded per unit from the attack's seed).
export const LATE_MIN = 1, LATE_MAX = 2;

// What it is worth, and what it costs.
//   ATTACK_REWARD_PCT   repelled: materiel from the wrecks, as % of what a mission of the attack's threat and stars
//                       would pay in credits (then economy.js materielFor); XP like a mission's (a third when lost)
//   ATTACK_MATERIEL_LOSS_PCT   lost assault or boarding: this % of the materiel on hand is gone (stores hit, salvage lost)
//   prisoner  lost raid: the prisoner and the bounty on them: PRISONER_CREDIT_PCT % of the credits on hand
//   prototype lost raid: one item stolen, picked from the Armory and the gear issued to vehicle units (never a unit)
//   reactor   lost raid: hull down to REACTOR_HULL_PCT % at most, and at least REACTOR_REPAIR missions under repair
//   intel     lost raid: the next INTEL_MISSIONS Orders missions meet enemies INTEL_PCT % stronger (save.intelLeak)
//   bridge    lost boarding: as well as the materiel, one upgrade level destroyed (the crippled-flagship rule's
//             berth-safe pick), unless she was crippled in the Space Battle already
export const ATTACK_REWARD_PCT = 60;
export const ATTACK_MATERIEL_LOSS_PCT = { assault: 15, boarding: 20 };
export const PRISONER_CREDIT_PCT = 25;
export const REACTOR_HULL_PCT = 20;
export const REACTOR_REPAIR = 1;
export const INTEL_MISSIONS = 3;
export const INTEL_PCT = 15;
export const BRIDGE_LOSS = 1;

// Words for the clients.
export const ATTACK_KIND_NAME = { assault: 'Fleet assault', boarding: 'Boarding action', raid: 'Infiltration' };
export const GOAL_NAME = { bridge: 'Take the bridge', prisoner: 'Free a prisoner', prototype: 'Steal a prototype', reactor: 'Cripple the reactor', intel: 'Steal intelligence' };
export const GOAL_TEXT = {
  bridge: 'A boarding party is cutting its way through the hull. If they hold the bridge, the ship is theirs to wreck.',
  prisoner: 'A team has slipped aboard to break a prisoner out of the detention block.',
  prototype: 'Thieves are aboard, after a prototype in the vehicle bay.',
  reactor: 'Saboteurs are aboard, heading for the reactor room.',
  intel: 'Slicers are aboard, making for the computer core to download everything in it.',
};
export const ATTACK_TEXT = {
  assault: 'Enemy ships drop out of hyperspace on top of you. Every squadron aboard launches; the flagship fights in the line.',
  boarding: 'Enemy ships close to board. Beat them in space before their boarding craft get through, or fight them in the corridors.',
};
export const FACTION_FLAVOR = { rebels: 'Rebel partisans', pirates: 'Pirates' };
