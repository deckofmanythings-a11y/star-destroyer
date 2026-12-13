// Enemy units. Same shape as ours, plus:
//   pts       threat points: what it costs out of a stage's enemy budget
//   theaters  where it can appear
//   arm       also includes capital (ships) and structure (emplacements), which only enemies field
//   desc      one line for the Codex
//   hyper     can jump to hyperspace: may flee a losing space battle (map engine 9, data/mapstats.js FLEE_*)
//   meters    capital ships: real length, for their footprint on the map (data/mapstats.js footprint) and for drawing to scale
export const FACTIONS = {
  rebels:    { id: 'rebels',    name: 'Rebel Alliance',        short: 'Rebels',  color: '#e0523a',
    desc: 'Traitors and terrorists. Few in number, well led, and they fight for every meter.' },
  pirates:   { id: 'pirates',   name: 'Pirates',               short: 'Pirates', color: '#d9a13a',
    desc: 'Syndicate crews and freebooters who prey on Imperial shipping. Many guns, little discipline.' },
  planetary: { id: 'planetary', name: 'Planetary Government',  short: 'Locals',  color: '#4aa3d8',
    desc: 'Worlds that forget whom they answer to. Militia by the thousand, a few good tanks and turrets.' },
  droids:    { id: 'droids',    name: 'Droid Army',            short: 'Droids',  color: '#2bbfa4',
    desc: 'Separatist holdouts: foundries the Clone Wars never shut down, still turning out battle droids. Flimsy in the line, endless in number, with a few hard machines behind them.' },
};

export const ENEMIES = [
  // Rebel Alliance
  { id: 'reb_awing', faction: 'rebels', name: 'A-wing Flight', short: 'A-W', arm: 'fighter', size: 4, slack: 1, mhp: 8, atk: 30, armor: 0, spd: 11, vs: { fighter: 120 }, pts: 40, hyper: true, theaters: ['space'] },
  { id: 'reb_xwing', faction: 'rebels', name: 'X-wing Flight', short: 'X-W', arm: 'fighter', size: 4, slack: 1, mhp: 14, atk: 34, armor: 15, spd: 8, pts: 55, hyper: true, theaters: ['space'] },
  { id: 'reb_ywing', faction: 'rebels', name: 'Y-wing Flight', short: 'Y-W', arm: 'fighter', size: 4, slack: 1, mhp: 16, atk: 24, armor: 20, spd: 4, vs: { capital: 150 }, pts: 40, hyper: true, theaters: ['space'] },
  { id: 'reb_gr75', faction: 'rebels', name: 'GR-75 Transport', short: 'GR-75', arm: 'capital', meters: 90, size: 1, slack: 0, mhp: 90, atk: 10, armor: 20, spd: 2, pts: 30, hyper: true, theaters: ['space'] },
  { id: 'reb_cr90', faction: 'rebels', name: 'CR90 Corvette', short: 'CR90', arm: 'capital', meters: 150, size: 1, slack: 0, mhp: 260, atk: 60, armor: 60, spd: 3, pts: 110, hyper: true, theaters: ['space'] },
  { id: 'reb_troopers', faction: 'rebels', name: 'Rebel Troopers', short: 'RBL', arm: 'infantry', size: 10, slack: 2, mhp: 9, atk: 26, armor: 5, spd: 5, pts: 40, theaters: ['ground', 'objective', 'covert'] },
  { id: 'reb_commandos', faction: 'rebels', name: 'SpecForce Commandos', short: 'SPF', arm: 'infantry', size: 8, slack: 1, mhp: 12, atk: 38, armor: 15, spd: 7, pts: 70, theaters: ['ground', 'objective', 'covert'] },
  { id: 'reb_speeders', faction: 'rebels', name: 'T-47 Airspeeders', short: 'T-47', arm: 'armor', size: 3, slack: 0, mhp: 25, atk: 40, armor: 25, spd: 9, vs: { armor: 160 }, pts: 70, theaters: ['ground'] },
  { id: 'reb_turret', faction: 'rebels', name: 'DF.9 Turret Battery', short: 'DF.9', arm: 'structure', size: 2, slack: 0, mhp: 40, atk: 36, armor: 40, spd: 3, pts: 55, theaters: ['ground', 'objective'] },

  // Pirates
  { id: 'pir_z95', faction: 'pirates', name: 'Z-95 Headhunters', short: 'Z-95', arm: 'fighter', size: 4, slack: 1, mhp: 9, atk: 24, armor: 5, spd: 7, pts: 30, hyper: true, theaters: ['space'] },
  { id: 'pir_uglies', faction: 'pirates', name: 'Ugly Fighters', short: 'UGLY', arm: 'fighter', size: 5, slack: 1, mhp: 7, atk: 22, armor: 0, spd: 6, pts: 25, hyper: true, theaters: ['space'] },
  { id: 'pir_gunship', faction: 'pirates', name: 'Pirate Gunship', short: 'GUN', arm: 'capital', meters: 120, size: 1, slack: 0, mhp: 140, atk: 45, armor: 35, spd: 4, pts: 65, hyper: true, theaters: ['space'] },
  { id: 'pir_raiders', faction: 'pirates', name: 'Pirate Raiders', short: 'RDR', arm: 'infantry', size: 10, slack: 2, mhp: 7, atk: 24, armor: 0, spd: 6, pts: 30, theaters: ['ground', 'objective', 'covert'] },
  { id: 'pir_enforcers', faction: 'pirates', name: 'Syndicate Enforcers', short: 'ENF', arm: 'infantry', size: 6, slack: 1, mhp: 14, atk: 34, armor: 15, spd: 5, pts: 50, theaters: ['ground', 'objective', 'covert'] },
  { id: 'pir_hunter', faction: 'pirates', name: 'Bounty Hunter', short: 'BH', arm: 'infantry', size: 1, slack: 0, mhp: 90, atk: 48, armor: 30, spd: 9, pts: 60, theaters: ['objective', 'covert'] },
  { id: 'pir_skiff', faction: 'pirates', name: 'Armed Skiffs', short: 'SKF', arm: 'armor', size: 2, slack: 0, mhp: 30, atk: 30, armor: 20, spd: 8, pts: 40, theaters: ['ground'] },

  // Planetary governments
  { id: 'pla_fighter', faction: 'planetary', name: 'Defense Fighters', short: 'DEF', arm: 'fighter', size: 4, slack: 1, mhp: 10, atk: 26, armor: 5, spd: 7, pts: 35, theaters: ['space'] },
  { id: 'pla_cruiser', faction: 'planetary', name: 'System Patrol Craft', short: 'SPC', arm: 'capital', meters: 200, size: 1, slack: 0, mhp: 200, atk: 50, armor: 45, spd: 3, pts: 85, hyper: true, theaters: ['space'] },
  { id: 'pla_militia', faction: 'planetary', name: 'Militia', short: 'MIL', arm: 'infantry', size: 10, slack: 2, mhp: 6, atk: 18, armor: 0, spd: 4, pts: 20, theaters: ['ground', 'objective', 'covert'] },
  { id: 'pla_security', faction: 'planetary', name: 'Security Forces', short: 'SEC', arm: 'infantry', size: 10, slack: 2, mhp: 9, atk: 26, armor: 10, spd: 5, pts: 40, theaters: ['ground', 'objective', 'covert'] },
  { id: 'pla_guard', faction: 'planetary', name: 'Palace Guard', short: 'GRD', arm: 'infantry', size: 8, slack: 1, mhp: 12, atk: 34, armor: 20, spd: 6, pts: 60, theaters: ['objective', 'covert'] },
  { id: 'pla_tank', faction: 'planetary', name: 'Repulsor Tanks', short: 'TNK', arm: 'armor', size: 3, slack: 0, mhp: 35, atk: 36, armor: 35, spd: 5, pts: 65, theaters: ['ground'] },
  { id: 'pla_turret', faction: 'planetary', name: 'Defense Turrets', short: 'TUR', arm: 'structure', size: 2, slack: 0, mhp: 45, atk: 34, armor: 45, spd: 3, pts: 55, theaters: ['ground', 'objective'] },

  // Droid Army (Separatist holdouts): cheap, fragile swarms and a few hard elites.
  { id: 'dro_b1', faction: 'droids', name: 'B1 Battle Droids', short: 'B1', arm: 'infantry', size: 12, slack: 3, mhp: 5, atk: 18, armor: 0, spd: 5, pts: 20, theaters: ['ground', 'objective', 'covert'] },
  { id: 'dro_b2', faction: 'droids', name: 'B2 Super Battle Droids', short: 'B2', arm: 'infantry', size: 6, slack: 1, mhp: 14, atk: 34, armor: 25, spd: 4, pts: 50, theaters: ['ground', 'objective', 'covert'] },
  { id: 'dro_destroyer', faction: 'droids', name: 'Destroyer Droids', short: 'DKA', arm: 'infantry', size: 3, slack: 0, mhp: 30, atk: 40, armor: 35, spd: 6, pts: 70, theaters: ['ground', 'objective'] },
  { id: 'dro_vulture', faction: 'droids', name: 'Vulture Droid Fighters', short: 'VUL', arm: 'fighter', size: 6, slack: 1, mhp: 7, atk: 22, armor: 0, spd: 9, pts: 30, theaters: ['space'] },
  { id: 'dro_hyena', faction: 'droids', name: 'Hyena Bombers', short: 'HYN', arm: 'fighter', size: 4, slack: 1, mhp: 12, atk: 40, armor: 5, spd: 6, vs: { capital: 150 }, pts: 45, theaters: ['space'] },
  { id: 'dro_aat', faction: 'droids', name: 'AAT Battle Tanks', short: 'AAT', arm: 'armor', size: 2, slack: 0, mhp: 48, atk: 44, armor: 45, spd: 4, vs: { armor: 140 }, pts: 95, theaters: ['ground'] },
  { id: 'dro_munificent', faction: 'droids', name: 'Munificent Frigate', short: 'MUN', arm: 'capital', meters: 825, size: 1, slack: 0, mhp: 240, atk: 55, armor: 55, spd: 3, pts: 90, hyper: true, theaters: ['space'] },
  { id: 'dro_tactical', faction: 'droids', name: 'Tactical Droid', short: 'TAC', arm: 'infantry', size: 1, slack: 0, mhp: 100, atk: 40, armor: 30, spd: 5, pts: 70, theaters: ['objective', 'covert'] },
  { id: 'dro_emplacement', faction: 'droids', name: 'Droid Gun Emplacements', short: 'EMP', arm: 'structure', size: 2, slack: 0, mhp: 42, atk: 34, armor: 40, spd: 3, pts: 55, theaters: ['ground', 'objective'] },
];
export const ENEMY_BY_ID = Object.fromEntries(ENEMIES.map(e => [e.id, e]));
