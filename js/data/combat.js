// Combat constants shared by the engine, the rules and the UI. Integers only.

// A mission is an ordered list of stages; each stage is fought in one theater.
//   arms  = which of your arms can fight there
//   width = lanes: at most this many units per side are engaged, the rest wait in reserve
export const THEATERS = {
  space:     { id: 'space',     name: 'Space Battle',   arms: ['fighter'],                   width: 4 },
  ground:    { id: 'ground',    name: 'Ground Assault', arms: ['armor', 'infantry', 'hero'], width: 5 },
  objective: { id: 'objective', name: 'Objective',      arms: ['infantry', 'hero'],          width: 3 },
  covert:    { id: 'covert',    name: 'Covert Action',  arms: ['hero'],                      width: 2 },
  // Map engine 9 (0.12.0, docs/MAP-COMBAT.md section 13): the fight inside the Captain's own flagship when she is
  // boarded or infiltrated. Never dealt as a mission; only an attack on the flagship (rules.js) fights here.
  aboard:    { id: 'aboard',    name: 'Aboard the Flagship', arms: ['infantry', 'hero'],     width: 3 },
};
export const ARMS = { infantry: 'Infantry', fighter: 'Starfighters', armor: 'Armor', hero: 'Heroes' };

export const MAX_ROUNDS = 14;            // a stage that isn't won by then is lost (the enemy holds)

// Veterancy: xp thresholds for ranks 0..4.
export const VET_XP = [0, 100, 300, 700, 1500];
export const VET_NAMES = ['Green', 'Regular', 'Veteran', 'Elite', 'Legendary'];
export const VET_ATK = 8;                // +8% attack per rank
export const VET_ARMOR = 4;              // +4 armor per rank
// Leader bonus of a named unit (0.9.0), by the rank of its highest-ranked fit member: none / second / third rank.
export const LEAD_ATK = [0, 4, 8];       // +% attack
export const LEAD_ARMOR = [0, 0, 2];     // +armor
export const vetOf = (xp) => { let v = 0; for (let i = 1; i < VET_XP.length; i++) if (xp >= VET_XP[i]) v = i; return v; };

// Withdrawal orders: pull out when the committed force's remaining strength falls below this % .
export const RETREAT = {
  never:    { id: 'never',    name: 'Fight to the last', pct: 0,  desc: 'No withdrawal. Victory or death.' },
  heavy:    { id: 'heavy',    name: 'Withdraw at heavy losses', pct: 40, desc: 'Pull out when the force in a theater is below 40% strength.' },
  cautious: { id: 'cautious', name: 'Withdraw early', pct: 65, desc: 'Pull out when the force in a theater is below 65% strength.' },
};

// Carry-over between theaters.
export const AIR_SUPPORT_PCT = 40;       // a surviving squadron's opening strike on a ground stage (bombers override with def.support)
export const ORBITAL_ATK = 70;           // one strike per Turbolaser level at the start of a ground stage
export const STRAFE_ATK = 32;            // enemy fighters hit every unit landing after a lost space battle

// 10-man rule: a unit fights at 100% while no more than `slack` of its members are out.
export const efficacy = (alive, size, slack) =>
  alive <= 0 ? 0 : alive >= size - slack ? 100 : Math.floor((alive * 100) / (size - slack));

// Aftermath: chance (%) that a member put out of action is lost for good, by arm, [mission won, mission lost].
export const DEATH_PCT = { infantry: [50, 70], fighter: [65, 80], armor: [50, 70], hero: [45, 65] };
// A unit wiped out in the battle (nobody of those who went is still standing at the end): every member's roll uses this
// chance instead, whatever the arm [mission won, mission lost or withdrawn] (0.12.0). Survival still takes points off,
// never above 95% or below MIN_DEATH_PCT. A unit with nobody left aboard is destroyed for good (rules.js runMission).
export const WIPED_DEATH_PCT = [85, 95];
// A hero leading a unit: hit chance = the unit's loss %, capped; then this chance to die [won, lost, unit wiped out].
export const LEADER_HIT_CAP = 90;
export const LEADER_DEATH_PCT = [30, 50, 60];

// Gear and environments.
export const ENV_PENALTY_PCT = 75;       // attack % of infantry fighting in a hostile environment without the kit for it
export const ENV_ARMS = ['infantry'];    // who needs a kit; heroes, walkers and craft do not
export const ENV_THEATERS = ['ground', 'objective'];
export const MIN_DEATH_PCT = 5;          // survival gear never takes the chance of a permanent loss below this
