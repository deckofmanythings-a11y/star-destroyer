// Imperial units. One card = one unit.
//   arm    infantry (platoon) | fighter (squadron) | armour (walker group)
//   size   members; slack = members that can be out with no loss of efficacy
//   mhp    hit points per member; atk = damage per round at full efficacy; armor reduces damage taken
//   vs     attack % against a target arm (infantry, fighter, armour, capital, structure, hero)
//   tier   flagship needed (0 Raider .. 4 Executor); buy = can be recruited directly, else Requisition only
//   support  % of attack delivered as an air strike on ground stages after a won space battle
export const UNITS = [
  { id: 'navy_trooper', name: 'Navy Trooper Platoon', short: 'NAVY', arm: 'infantry', size: 10, slack: 2, mhp: 7, atk: 20, armor: 0, spd: 5, tier: 0, buy: true, cost: 90,
    desc: 'Fleet security troopers. Cheap, and it shows.' },
  { id: 'stormtrooper', name: 'Stormtrooper Platoon', short: 'TK', arm: 'infantry', size: 10, slack: 2, mhp: 10, atk: 30, armor: 10, spd: 5, tier: 0, buy: true, cost: 160,
    desc: 'The backbone of the Imperial Army.' },
  { id: 'scout', name: 'Scout Trooper Platoon', short: 'SCT', arm: 'infantry', size: 10, slack: 2, mhp: 8, atk: 28, armor: 5, spd: 9, vs: { infantry: 125 }, tier: 0, buy: true, cost: 190,
    desc: 'Fast and first to fire. Strong against infantry, thin against everything else.' },
  { id: 'heavy_weapons', name: 'Heavy Weapons Platoon', short: 'HVY', arm: 'infantry', size: 10, slack: 2, mhp: 10, atk: 26, armor: 10, spd: 3, vs: { armour: 220, structure: 190 }, tier: 0, buy: true, cost: 260,
    desc: 'Rocket and repeater teams. Kills vehicles and emplacements.' },
  { id: 'shock_trooper', name: 'Shock Trooper Platoon', short: 'SHK', arm: 'infantry', size: 10, slack: 2, mhp: 12, atk: 36, armor: 18, spd: 5, tier: 1, cost: 380,
    desc: 'Veteran assault troopers in reinforced armour.' },
  { id: 'death_trooper', name: 'Death Trooper Squad', short: 'DT', arm: 'infantry', size: 8, slack: 1, mhp: 16, atk: 50, armor: 28, spd: 8, tier: 2, cost: 800,
    desc: 'Imperial Intelligence elites. Requisition only.' },
  { id: 'dark_trooper', name: 'Dark Trooper Phalanx', short: 'DRK', arm: 'infantry', size: 6, slack: 0, mhp: 30, atk: 62, armor: 45, spd: 6, vs: { armour: 130 }, tier: 3, cost: 1500,
    desc: 'Battle droids in phrik plate. Requisition only.' },

  { id: 'tie_ln', name: 'TIE Fighter Squadron', short: 'TIE', arm: 'fighter', size: 6, slack: 1, mhp: 8, atk: 30, armor: 0, spd: 8, tier: 0, buy: true, cost: 200,
    desc: 'TIE/ln. Fast, unshielded, and replaceable.' },
  { id: 'tie_bomber', name: 'TIE Bomber Squadron', short: 'BMB', arm: 'fighter', size: 6, slack: 1, mhp: 12, atk: 26, armor: 10, spd: 4, vs: { capital: 250, structure: 250, fighter: 50 }, support: 150, tier: 0, buy: true, cost: 300,
    desc: 'Cracks capital ships, and bombs the ground battle if you hold the sky.' },
  { id: 'tie_interceptor', name: 'TIE Interceptor Squadron', short: 'INT', arm: 'fighter', size: 6, slack: 1, mhp: 8, atk: 40, armor: 0, spd: 11, vs: { fighter: 135 }, tier: 1, buy: true, cost: 340,
    desc: 'The dogfighter. Shreds enemy fighters.' },
  { id: 'gunboat', name: 'Star Wing Gunboat Flight', short: 'GUN', arm: 'fighter', size: 4, slack: 0, mhp: 20, atk: 38, armor: 22, spd: 6, vs: { capital: 160 }, support: 90, tier: 2, cost: 650,
    desc: 'Shielded assault gunboats. Requisition only.' },
  { id: 'tie_defender', name: 'TIE Defender Flight', short: 'DEF', arm: 'fighter', size: 4, slack: 0, mhp: 24, atk: 54, armor: 26, spd: 11, vs: { fighter: 120 }, tier: 3, cost: 1400,
    desc: 'Shields, hyperdrive, six cannons. Requisition only.' },

  { id: 'occupier', name: 'Occupier Tank Section', short: 'TNK', arm: 'armour', size: 3, slack: 0, mhp: 30, atk: 32, armor: 30, spd: 5, tier: 0, buy: true, cost: 300,
    desc: 'TX-225 combat assault tanks. Solid street-level armour.' },
  { id: 'at_st', name: 'AT-ST Lance', short: 'AT-ST', arm: 'armour', size: 3, slack: 0, mhp: 42, atk: 46, armor: 40, spd: 6, vs: { infantry: 130 }, tier: 0, buy: true, cost: 450,
    desc: 'Scout walkers. Murder on infantry.' },
  { id: 'at_dp', name: 'AT-DP Lance', short: 'AT-DP', arm: 'armour', size: 3, slack: 0, mhp: 34, atk: 50, armor: 30, spd: 7, vs: { armour: 150 }, tier: 1, cost: 520,
    desc: 'Fast pursuit walkers with a heavy cannon. Requisition only.' },
  { id: 'at_at', name: 'AT-AT', short: 'AT-AT', arm: 'armour', size: 1, slack: 0, mhp: 420, atk: 115, armor: 85, spd: 2, vs: { structure: 160, infantry: 120 }, tier: 2, buy: true, cost: 1600,
    desc: 'An All Terrain Armored Transport. One walker, one card. Needs a Victory-class or larger.' },
];
export const UNIT_BY_ID = Object.fromEntries(UNITS.map(u => [u.id, u]));

// Designations for new units.
export const NAMES = {
  infantry: ['Aurek', 'Besh', 'Cresh', 'Dorn', 'Esk', 'Forn', 'Grek', 'Herf', 'Isk', 'Jenth', 'Krill', 'Leth', 'Mern', 'Nern', 'Osk', 'Peth', 'Qek', 'Resh', 'Senth', 'Trill', 'Usk', 'Vev', 'Wesk', 'Xesh', 'Yirt', 'Zerek'],
  fighter: ['Obsidian', 'Scimitar', 'Onyx', 'Saber', 'Vigil', 'Howlrunner', 'Tempest', 'Shadow', 'Black', 'Gamma', 'Storm', 'Cutlass', 'Avenger', 'Alpha', 'Nightfall', 'Mithel'],
  armour: ['Thunder', 'Blizzard', 'Hammer', 'Tempest', 'Anvil', 'Colossus', 'Juggernaut', 'Iron', 'Bastion', 'Fury', 'Goliath', 'Titan'],
};
