// Imperial units. One card = one unit.
//   arm    infantry (squad) | fighter (element to wing) | armor (vehicle, lance or section)
//   size   members of a standard unit; slack = members that can be out with no loss of efficacy.
//          On a ship the berth decides (0.9.0): berthSize(hull, type) below, with the slack scaled to it.
//   berth  which row of BERTH_SEATS sets its size on each hull; tag = designation prefix of its members
//   mhp    hit points per member; atk = damage per round at full efficacy; armor reduces damage taken
//   vs     attack % against a target arm (infantry, fighter, armor, capital, structure, hero)
//   tier   flagship needed (0 Raider .. 4 Executor); buy = can be recruited directly, else Requisition only
//   support  % of attack delivered as an air strike on ground stages after a won space battle
import { hullIndex } from './hulls.js';

export const UNITS = [
  { id: 'navy_trooper', name: 'Navy Trooper Squad', short: 'NAVY', arm: 'infantry', berth: 'soldier', tag: 'NT', size: 10, slack: 2, mhp: 7, atk: 20, armor: 0, spd: 5, tier: 0, buy: true, cost: 90,
    desc: 'Fleet security troopers. Cheap, and it shows.' },
  { id: 'stormtrooper', name: 'Stormtrooper Squad', short: 'TK', arm: 'infantry', berth: 'soldier', tag: 'TK', size: 10, slack: 2, mhp: 10, atk: 30, armor: 10, spd: 5, tier: 0, buy: true, cost: 160,
    desc: 'The backbone of the Imperial Army.' },
  { id: 'scout', name: 'Scout Trooper Squad', short: 'SCT', arm: 'infantry', berth: 'soldier', tag: 'TB', size: 10, slack: 2, mhp: 8, atk: 28, armor: 5, spd: 9, vs: { infantry: 125 }, tier: 0, buy: true, cost: 190,
    desc: 'Fast and first to fire. Strong against infantry, thin against everything else.' },
  { id: 'heavy_weapons', name: 'Heavy Weapons Squad', short: 'HVY', arm: 'infantry', berth: 'soldier', tag: 'TH', size: 10, slack: 2, mhp: 10, atk: 26, armor: 10, spd: 3, vs: { armor: 220, structure: 190 }, tier: 0, buy: true, cost: 260,
    desc: 'Rocket and repeater teams. Kills vehicles and emplacements.' },
  { id: 'shock_trooper', name: 'Shock Trooper Squad', short: 'SHK', arm: 'infantry', berth: 'soldier', tag: 'TS', size: 10, slack: 2, mhp: 12, atk: 36, armor: 18, spd: 5, tier: 1, cost: 380,
    desc: 'Veteran assault troopers in reinforced armor.' },
  { id: 'death_trooper', name: 'Death Trooper Squad', short: 'DT', arm: 'infantry', berth: 'fixed', tag: 'DT', size: 8, slack: 1, mhp: 16, atk: 50, armor: 28, spd: 8, tier: 2, cost: 800,
    desc: 'Imperial Intelligence elites. Requisition only.' },
  { id: 'dark_trooper', name: 'Dark Trooper Phalanx', short: 'DRK', arm: 'infantry', berth: 'fixed', tag: 'DK', size: 6, slack: 0, mhp: 30, atk: 62, armor: 45, spd: 6, vs: { armor: 130 }, tier: 3, cost: 1500,
    desc: 'Battle droids in phrik plate. Requisition only.' },

  { id: 'tie_ln', name: 'TIE Fighter Squadron', short: 'TIE', arm: 'fighter', berth: 'tie', tag: 'DS', size: 6, slack: 1, mhp: 8, atk: 30, armor: 0, spd: 8, tier: 0, buy: true, cost: 200,
    desc: 'TIE/ln. Fast, unshielded, and replaceable.' },
  { id: 'tie_bomber', name: 'TIE Bomber Squadron', short: 'BMB', arm: 'fighter', berth: 'tie', tag: 'DS', size: 6, slack: 1, mhp: 12, atk: 26, armor: 10, spd: 4, vs: { capital: 250, structure: 250, fighter: 50 }, support: 150, tier: 0, buy: true, cost: 300,
    desc: 'Cracks capital ships, and bombs the ground battle if you hold the sky.' },
  { id: 'tie_interceptor', name: 'TIE Interceptor Squadron', short: 'INT', arm: 'fighter', berth: 'tie', tag: 'DS', size: 6, slack: 1, mhp: 8, atk: 40, armor: 0, spd: 11, vs: { fighter: 135 }, tier: 1, buy: true, cost: 340,
    desc: 'The dogfighter. Shreds enemy fighters.' },
  { id: 'gunboat', name: 'Star Wing Gunboat Flight', short: 'GUN', arm: 'fighter', berth: 'heavy', tag: 'DS', size: 4, slack: 0, mhp: 20, atk: 38, armor: 22, spd: 6, vs: { capital: 160 }, support: 90, tier: 2, cost: 650,
    desc: 'Shielded assault gunboats. Requisition only.' },
  { id: 'tie_defender', name: 'TIE Defender Flight', short: 'DEF', arm: 'fighter', berth: 'heavy', tag: 'DS', size: 4, slack: 0, mhp: 24, atk: 54, armor: 26, spd: 11, vs: { fighter: 120 }, tier: 3, cost: 1400,
    desc: 'Shields, hyperdrive, six cannons. Requisition only.' },

  // Two tanks a section since 0.13.0 (map engine 10; was three of 30 hp): a full section keeps its 90 hp, attack, armor
  // and price. A Raider's berth still seats one tank, now the heavier one. Older battles replay on UNIT_V9 below.
  { id: 'occupier', name: 'Occupier Tank Section', short: 'TNK', arm: 'armor', berth: 'tank', tag: 'AC', size: 2, slack: 0, mhp: 45, atk: 32, armor: 30, spd: 5, tier: 0, buy: true, cost: 300,
    desc: 'TX-225 combat assault tanks, two to a section. Solid street-level armor.' },
  { id: 'at_st', name: 'AT-ST Lance', short: 'AT-ST', arm: 'armor', berth: 'walker', tag: 'AC', size: 3, slack: 0, mhp: 42, atk: 46, armor: 40, spd: 6, vs: { infantry: 130 }, tier: 1, buy: true, cost: 450,
    desc: 'Scout walkers. Murder on infantry.' },
  // id stays at_dp (saves); the AT-DP became the AT-AP in 0.11.1, same stats.
  { id: 'at_dp', name: 'AT-AP Lance', short: 'AT-AP', arm: 'armor', berth: 'walker', tag: 'AC', size: 3, slack: 0, mhp: 34, atk: 50, armor: 30, spd: 7, vs: { armor: 150 }, tier: 1, cost: 520,
    desc: 'Three-legged artillery walkers with a heavy cannon. Requisition only.' },
  { id: 'at_at', name: 'AT-AT', short: 'AT-AT', arm: 'armor', berth: 'at_at', tag: 'AC', size: 1, slack: 0, mhp: 420, atk: 115, armor: 85, spd: 2, vs: { structure: 160, infantry: 120 }, tier: 2, buy: true, cost: 1600,
    desc: 'An All Terrain Armored Transport. One walker, one card. Needs a Victory-class or larger.' },
];
export const UNIT_BY_ID = Object.fromEntries(UNITS.map(u => [u.id, u]));

// Members one berth seats, by hull (Raider .. Executor). 0 = that hull cannot carry it.
// 'fixed' units (Death Troopers 8, Dark Troopers 6) are their own size on every hull; Gunboats and
// Defenders fill two thirds of a TIE berth, rounded up.
export const BERTH_SEATS = {
  soldier: [10, 10, 10, 10, 10],
  tie: [2, 3, 6, 6, 12],
  heavy: [2, 2, 4, 4, 8],
  tank: [1, 2, 2, 2, 2],                      // 0.13.0: was [1, 3, 3, 3, 3]
  walker: [0, 1, 2, 2, 2],                    // AT-ST and AT-AP
  at_at: [0, 0, 1, 1, 1],
};
// The numbers a unit fought with before map engine 10 (0.13.0), for replaying battles recorded earlier (the lane engine
// and map engines 7 to 9). A battle input names each unit by type and size; the engine reads the rest from this file,
// so a stored battle replays bit for bit only on the numbers it was fought with. Read by engine/battle.js playerUnit.
export const UNIT_V9 = { occupier: { size: 3, mhp: 30 } };
export const unitDefAt = (type, engineVersion) => {
  const d = UNIT_BY_ID[type];
  return d && UNIT_V9[type] && !(engineVersion >= 10) ? { ...d, ...UNIT_V9[type] } : d;
};
export function berthSize(hull, type) {
  const d = UNIT_BY_ID[type]; if (!d) return 0;
  return d.berth === 'fixed' ? d.size : BERTH_SEATS[d.berth][hullIndex(hull)];
}
export const slackFor = (type, size) => { const d = UNIT_BY_ID[type]; return Math.floor((d.slack * size) / d.size); };
// A hull can carry a type when its berth seats any and the hull is big enough for the type.
export const canCarry = (hull, type) => berthSize(hull, type) > 0 && UNIT_BY_ID[type].tier <= hullIndex(hull);

// The loop level of an arm on a hull: named (one person at a time) up to this hull, whole units after.
export const NAMED_UPTO = { infantry: 1, fighter: 2, armor: 2 };
export const isNamed = (hull, arm) => arm in NAMED_UPTO && hullIndex(hull) <= NAMED_UPTO[arm];
// Ranks of named members, rolled when recruited (weights), changed only by field promotion.
export const RANKS = { infantry: ['Trooper', 'Corporal', 'Sergeant'], fighter: ['Pilot', 'Flight Leader', 'Lieutenant'], armor: ['Crewman', 'Commander', 'Lieutenant'] };
export const RANK_WEIGHTS = [70, 22, 8];
// Names a Captain gives a member: 2 to this many characters.
export const MEMBER_NAME_MAX = 24;

// Designations for new units.
export const NAMES = {
  infantry: ['Aurek', 'Besh', 'Cresh', 'Dorn', 'Esk', 'Forn', 'Grek', 'Herf', 'Isk', 'Jenth', 'Krill', 'Leth', 'Mern', 'Nern', 'Osk', 'Peth', 'Qek', 'Resh', 'Senth', 'Trill', 'Usk', 'Vev', 'Wesk', 'Xesh', 'Yirt', 'Zerek'],
  fighter: ['Obsidian', 'Scimitar', 'Onyx', 'Saber', 'Vigil', 'Howlrunner', 'Tempest', 'Shadow', 'Black', 'Gamma', 'Storm', 'Cutlass', 'Avenger', 'Alpha', 'Nightfall', 'Mithel'],
  armor: ['Thunder', 'Blizzard', 'Hammer', 'Tempest', 'Anvil', 'Colossus', 'Juggernaut', 'Iron', 'Bastion', 'Fury', 'Goliath', 'Titan'],
};
