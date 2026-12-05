// Named characters. A hero either LEADS a unit of an arm in `leads` (the unit gets the aura) or
// goes SOLO as a one-member unit using `solo`. Heroes can die.
//   aura  { atk: +% attack, armor: +armor } for the unit they lead
//   solo  { atk, armor, hp, spd } when fighting alone (Ground, Objective and Covert stages)
//   force true: a Force user (can carry Force-only gear)
export const HERO_RARITY = { common: { name: 'Officer', w: 62 }, rare: { name: 'Elite', w: 30 }, legendary: { name: 'Legend', w: 8 } };

export const HEROES = [
  { id: 'vader', force: true, name: 'Darth Vader', title: 'Dark Lord of the Sith', canon: true, rar: 'legendary', leads: ['infantry', 'fighter'], aura: { atk: 40, armor: 20 }, solo: { atk: 140, armor: 70, hp: 420, spd: 8 } },
  { id: 'thrawn', name: 'Grand Admiral Thrawn', title: 'Seventh Fleet', canon: true, rar: 'legendary', leads: ['infantry', 'fighter', 'armour'], aura: { atk: 32, armor: 26 }, solo: { atk: 45, armor: 20, hp: 130, spd: 5 } },
  { id: 'boba', name: 'Boba Fett', title: 'Bounty Hunter on retainer', canon: true, rar: 'legendary', leads: [], aura: { atk: 0, armor: 0 }, solo: { atk: 125, armor: 55, hp: 320, spd: 10 } },
  { id: 'grand_inquisitor', force: true, name: 'The Grand Inquisitor', title: 'Inquisitorius', canon: true, rar: 'rare', leads: ['infantry'], aura: { atk: 25, armor: 10 }, solo: { atk: 98, armor: 45, hp: 270, spd: 9 } },
  { id: 'fifth_brother', force: true, name: 'Fifth Brother', title: 'Inquisitorius', canon: true, rar: 'rare', leads: ['infantry'], aura: { atk: 20, armor: 14 }, solo: { atk: 92, armor: 50, hp: 290, spd: 6 } },
  { id: 'seventh_sister', force: true, name: 'Seventh Sister', title: 'Inquisitorius', canon: true, rar: 'rare', leads: ['infantry'], aura: { atk: 24, armor: 8 }, solo: { atk: 94, armor: 38, hp: 240, spd: 11 } },
  { id: 'veers', name: 'General Maximilian Veers', title: 'Blizzard Force', canon: true, rar: 'rare', leads: ['armour', 'infantry'], aura: { atk: 35, armor: 15 }, solo: { atk: 50, armor: 25, hp: 150, spd: 5 } },
  { id: 'fel', name: 'Baron Soontir Fel', title: '181st Fighter Wing', canon: true, rar: 'rare', leads: ['fighter'], aura: { atk: 36, armor: 10 }, solo: { atk: 45, armor: 15, hp: 120, spd: 7 } },
  { id: 'iden', name: 'Commander Iden Versio', title: 'Inferno Squad', canon: true, rar: 'rare', leads: ['infantry', 'fighter'], aura: { atk: 24, armor: 10 }, solo: { atk: 82, armor: 35, hp: 210, spd: 9 } },
  { id: 'kallus', name: 'Agent Kallus', title: 'ISB-021', canon: true, rar: 'common', leads: ['infantry'], aura: { atk: 16, armor: 10 }, solo: { atk: 66, armor: 30, hp: 180, spd: 7 } },
  { id: 'krennic', name: 'Director Orson Krennic', title: 'Advanced Weapons Research', canon: true, rar: 'common', leads: ['infantry'], aura: { atk: 18, armor: 6 }, solo: { atk: 40, armor: 15, hp: 110, spd: 5 } },

  { id: 'ninth_shade', force: true, name: 'The Ninth Shade', title: 'Inquisitorius', canon: false, rar: 'rare', leads: ['infantry'], aura: { atk: 22, armor: 10 }, solo: { atk: 90, armor: 40, hp: 250, spd: 10 } },
  { id: 'kessar', name: 'Major Dren Kessar', title: 'Stormtrooper Corps', canon: false, rar: 'common', leads: ['infantry'], aura: { atk: 18, armor: 10 }, solo: { atk: 58, armor: 30, hp: 170, spd: 6 } },
  { id: 'voss', name: 'Captain Ilyra Voss', title: 'TIE ace', canon: false, rar: 'common', leads: ['fighter'], aura: { atk: 20, armor: 8 }, solo: { atk: 40, armor: 15, hp: 110, spd: 7 } },
  { id: 'venn', name: 'Agent Tarsa Venn', title: 'Imperial Security Bureau', canon: false, rar: 'common', leads: ['infantry'], aura: { atk: 12, armor: 6 }, solo: { atk: 72, armor: 30, hp: 185, spd: 9 } },
  { id: 'hax', name: 'Colonel Orvan Hax', title: 'Armoured Cavalry', canon: false, rar: 'common', leads: ['armour'], aura: { atk: 20, armor: 12 }, solo: { atk: 45, armor: 20, hp: 130, spd: 5 } },
  { id: 'drell', name: 'Commander Sela Drell', title: 'Death Trooper detachment', canon: false, rar: 'common', leads: ['infantry'], aura: { atk: 20, armor: 15 }, solo: { atk: 76, armor: 40, hp: 200, spd: 8 } },
];
export const HERO_BY_ID = Object.fromEntries(HEROES.map(h => [h.id, h]));

// Hero levels use the same xp ladder as unit veterancy. Each level: +2 aura attack, +8% solo attack.
export const HERO_AURA_PER_LVL = 2;
export const HERO_SOLO_PER_LVL = 8;

// The one-member unit a solo hero fights as.
export function heroUnitDef(h) {
  return { id: 'hero:' + h.id, name: h.name, short: 'HERO', arm: 'hero', size: 1, slack: 0, mhp: h.solo.hp, atk: h.solo.atk, armor: h.solo.armor, spd: h.solo.spd };
}
