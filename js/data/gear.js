// Equipment. One item kits out a whole unit (or one hero). Integers only.
// An item INSTANCE (rolled server-side, stored in the save) looks like:
//   { uid, base: 'e11', rarity: 'prototype', affixes: [{ id: 'overcharged', tier: 1 }] }
// Its stats = the base item's mods scaled by the rarity's mult, plus each affix's value for its tier.
//
// mods:
//   atkPct    +% attack                      armor    +armor
//   hpPct     +% hit points per member       spd      +speed (acts earlier in a round)
//   vs        { arm: +% attack against it }  support  +% air-strike strength (fighters, after a won space battle)
//   survival  -points off the chance a member put out of action is lost for good
//   xpPct     +% experience from missions
//   env       an environment this kit is made for (armor slot, infantry only): no penalty there
export const GEAR_SLOTS = ['weapon', 'armor', 'device'];
// What each slot is called on each arm.
export const SLOT_NAMES = {
  infantry: { weapon: 'Weapons', armor: 'Armor', device: 'Device' },
  fighter: { weapon: 'Ordnance', armor: 'Hull', device: 'Systems' },
  armor: { weapon: 'Main guns', armor: 'Plating', device: 'Systems' },
  hero: { weapon: 'Weapon', armor: 'Armor', device: 'Device' },
};

// weight = drop weight per 1000 unboosted rolls. affixes = how many it rolls; tier = index into affix values.
// scrap = credits for scrapping it.
export const RARITIES = [
  { id: 'standard',  name: 'Standard',  color: '#9aa4ad', weight: 600, mult: 100, affixes: 0, tier: 0, scrap: 15 },
  { id: 'milspec',   name: 'Mil-Spec',  color: '#4fa3ff', weight: 270, mult: 125, affixes: 1, tier: 0, scrap: 40 },
  { id: 'prototype', name: 'Prototype', color: '#b26bff', weight: 100, mult: 160, affixes: 1, tier: 1, scrap: 110 },
  { id: 'relic',     name: 'Relic',     color: '#ffb02e', weight: 30,  mult: 200, affixes: 2, tier: 2, scrap: 300 },
  // Never rolled normally: Deep Strike rewards (and, rarely, the end of a story arc) only.
  { id: 'artifact',  name: 'Artifact',  color: '#3dffb5', weight: 0,   mult: 260, affixes: 2, tier: 2, scrap: 900, special: true },
];
export const RARITY_BY_ID = Object.fromEntries(RARITIES.map(r => [r.id, r]));
export const RARITY_ORDER = RARITIES.map(r => r.id);

// arm: who can be issued it. force: only a Force user can carry it. rarity: fixed (never rolled lower).
export const ITEMS = [
  // ---- Infantry weapons ----
  { id: 'e11', slot: 'weapon', arm: 'infantry', name: 'E-11 Blaster Rifles', mods: { atkPct: 6 }, desc: 'Fresh-from-the-crate BlasTech rifles for the whole unit.' },
  { id: 'dlt19', slot: 'weapon', arm: 'infantry', name: 'DLT-19 Heavy Blasters', mods: { atkPct: 3, vs: { infantry: 14 } }, desc: 'Sustained fire that pins infantry down.' },
  { id: 't21', slot: 'weapon', arm: 'infantry', name: 'T-21 Light Repeaters', mods: { atkPct: 10, spd: -1 }, desc: 'Hits hard, slow to bring to bear.' },
  { id: 'e11s', slot: 'weapon', arm: 'infantry', name: 'E-11s Sniper Rifles', mods: { atkPct: 2, spd: 2 }, desc: 'Marksmen fire first.' },
  { id: 'plx1', slot: 'weapon', arm: 'infantry', name: 'PLX-1 Missile Launchers', mods: { vs: { armor: 35, structure: 30 } }, desc: 'A launcher in every squad. Bad news for vehicles and turrets.' },
  { id: 'd72w', slot: 'weapon', arm: 'infantry', name: 'D-72w Incinerators', mods: { vs: { infantry: 20, structure: 16 } }, desc: 'Flame troopers clear rooms and bunkers.' },

  // ---- Infantry armor (standard, then environment kits) ----
  { id: 'plastoid', slot: 'armor', arm: 'infantry', name: 'Reinforced Plastoid', mods: { armor: 8 }, desc: 'Thicker plates over the standard shell.' },
  { id: 'assault_plate', slot: 'armor', arm: 'infantry', name: 'Heavy Assault Plate', mods: { armor: 14, spd: -1 }, desc: 'Heavier, slower, harder to kill.' },
  { id: 'recon_shell', slot: 'armor', arm: 'infantry', name: 'Recon Shell', mods: { armor: 3, spd: 1 }, desc: 'Cut-down armor for moving fast.' },
  { id: 'kit_arctic', slot: 'armor', arm: 'infantry', env: 'arctic', name: 'Snowtrooper Cold-Assault Kit', mods: { armor: 5 }, desc: 'Heated suits, insulated kama, polarized snow goggles.' },
  { id: 'kit_desert', slot: 'armor', arm: 'infantry', env: 'desert', name: 'Sandtrooper Desert Kit', mods: { armor: 5 }, desc: 'Cooling units, sand filters and survival packs.' },
  { id: 'kit_tropical', slot: 'armor', arm: 'infantry', env: 'tropical', name: 'Shoretrooper Coastal Kit', mods: { armor: 5 }, desc: 'Sealed against salt, heat and humidity.' },
  { id: 'kit_volcanic', slot: 'armor', arm: 'infantry', env: 'volcanic', name: 'Magma Trooper Kit', mods: { armor: 6 }, desc: 'Heat-resistant plating and rebreathers for worlds on fire.' },
  { id: 'kit_swamp', slot: 'armor', arm: 'infantry', env: 'swamp', name: 'Swamp Trooper Kit', mods: { armor: 4 }, desc: 'Respirators, capes and waders for the mud.' },
  { id: 'kit_vacuum', slot: 'armor', arm: 'infantry', env: 'vacuum', name: 'Spacetrooper Zero-G Kit', mods: { armor: 7 }, desc: 'Sealed suits, mag boots and thruster packs.' },

  // ---- Infantry devices ----
  { id: 'detonators', slot: 'device', arm: 'infantry', name: 'Thermal Detonators', mods: { atkPct: 4, vs: { structure: 20 } }, desc: 'One per trooper.' },
  { id: 'bacta', slot: 'device', arm: 'infantry', name: 'Bacta Field Kits', mods: { survival: 12 }, desc: 'More of the fallen make it back.' },
  { id: 'grapples', slot: 'device', arm: 'infantry', name: 'Ascension Gear', mods: { spd: 2 }, desc: 'Grapples and lines. Gets the unit into position first.' },
  { id: 'shields', slot: 'device', arm: 'infantry', name: 'Squad Shield Projectors', mods: { hpPct: 10 }, desc: 'Portable deflectors for the front rank.' },
  { id: 'uplink', slot: 'device', arm: 'infantry', name: 'Tactical Uplink', mods: { xpPct: 15, atkPct: 2 }, desc: 'Live targeting from the flagship. Units learn faster.' },

  // ---- Starfighters ----
  { id: 'linked_cannons', slot: 'weapon', arm: 'fighter', name: 'Linked Laser Cannons', mods: { atkPct: 8 }, desc: 'Fire-linked SFS L-s1 cannons.' },
  { id: 'concussion', slot: 'weapon', arm: 'fighter', name: 'Concussion Missiles', mods: { vs: { capital: 40 } }, desc: 'Racks of ship-killers.' },
  { id: 'ion_cannons', slot: 'weapon', arm: 'fighter', name: 'Ion Cannons', mods: { atkPct: 3, vs: { capital: 18, fighter: 8 } }, desc: 'Disables what it does not destroy.' },
  { id: 'proton_bombs', slot: 'weapon', arm: 'fighter', name: 'Proton Bombs', mods: { support: 40, vs: { structure: 40 } }, desc: 'Heavier air strikes when you hold the sky.' },
  { id: 'solar_panels', slot: 'armor', arm: 'fighter', name: 'Reinforced Solar Panels', mods: { hpPct: 15 }, desc: 'Takes a hit that would fold a standard wing.' },
  { id: 'deflectors', slot: 'armor', arm: 'fighter', name: 'Deflector Shield Generators', mods: { armor: 12 }, desc: 'Shields. On a TIE. The pilots can hardly believe it.' },
  { id: 'titanium_hull', slot: 'armor', arm: 'fighter', name: 'Titanium-Alloy Hull', mods: { armor: 6, hpPct: 8 }, desc: 'A sturdier ball cockpit.' },
  { id: 'targeting', slot: 'device', arm: 'fighter', name: 'Targeting Computers', mods: { atkPct: 6 }, desc: 'Upgraded fire control.' },
  { id: 'ion_boosters', slot: 'device', arm: 'fighter', name: 'Twin Ion Engine Boosters', mods: { spd: 2 }, desc: 'Shoots first.' },
  { id: 'jammers', slot: 'device', arm: 'fighter', name: 'Sensor Jammers', mods: { armor: 6, spd: 1 }, desc: 'Harder to lock on to.' },
  { id: 'ejection', slot: 'device', arm: 'fighter', name: 'Ejection Systems', mods: { survival: 20 }, desc: 'Pilots come home even when the craft does not.' },

  // ---- Armor ----
  { id: 'heavy_lasers', slot: 'weapon', arm: 'armor', name: 'Heavy Laser Cannons', mods: { atkPct: 8 }, desc: 'Uprated chin guns.' },
  { id: 'grenade_launchers', slot: 'weapon', arm: 'armor', name: 'Concussion Grenade Launchers', mods: { vs: { infantry: 30 } }, desc: 'Scatters infantry in the open.' },
  { id: 'siege_cannons', slot: 'weapon', arm: 'armor', name: 'Siege Cannons', mods: { vs: { structure: 40, armor: 20 } }, desc: 'For walls, bunkers and other walkers.' },
  { id: 'durasteel', slot: 'armor', arm: 'armor', name: 'Reinforced Durasteel Plating', mods: { armor: 12 }, desc: 'Shrugs off small-arms fire entirely.' },
  { id: 'ablative', slot: 'armor', arm: 'armor', name: 'Ablative Plating', mods: { hpPct: 15 }, desc: 'Burns away so the hull does not.' },
  { id: 'adv_sensors', slot: 'device', arm: 'armor', name: 'Advanced Targeting Sensors', mods: { atkPct: 6 }, desc: 'Sees through smoke, dust and snow.' },
  { id: 'actuators', slot: 'device', arm: 'armor', name: 'Tuned Drive Actuators', mods: { spd: 2 }, desc: 'Faster off the landing barge.' },
  { id: 'repair_droids', slot: 'device', arm: 'armor', name: 'Field Repair Droids', mods: { survival: 20 }, desc: 'Wrecks get dragged back and rebuilt.' },

  // ---- Heroes ----
  { id: 'custom_blaster', slot: 'weapon', arm: 'hero', name: 'Custom Blaster', mods: { atkPct: 10 }, desc: 'Hand-tuned, and illegal for anyone of lower rank.' },
  { id: 'electrostaff', slot: 'weapon', arm: 'hero', name: 'Electrostaff', mods: { atkPct: 6, spd: 1 }, desc: 'Fast, quiet, final.' },
  { id: 'kyber_red', slot: 'weapon', arm: 'hero', force: true, rarity: 'relic', name: 'Bled Kyber Crystal', mods: { atkPct: 14, vs: { infantry: 10 } }, desc: 'A crystal made to scream. Force users only.' },
  { id: 'armorweave', slot: 'armor', arm: 'hero', name: 'Armorweave Cloak', mods: { armor: 8, survival: 10 }, desc: 'Turns a blaster bolt into a bruise.' },
  { id: 'beskar_alloy', slot: 'armor', arm: 'hero', name: 'Beskar-Alloy Plate', mods: { armor: 16 }, desc: 'Reclaimed, officially, from the Purge.' },
  { id: 'personal_shield', slot: 'armor', arm: 'hero', name: 'Personal Shield', mods: { hpPct: 15 }, desc: 'A belt projector for those who lead from the front.' },
  { id: 'bacta_injector', slot: 'device', arm: 'hero', name: 'Bacta Injector', mods: { survival: 20 }, desc: 'Keeps a dying officer alive until the shuttle arrives.' },
  { id: 'jetpack', slot: 'device', arm: 'hero', name: 'Jetpack', mods: { spd: 3 }, desc: 'Arrives before the argument starts.' },
  { id: 'holo_tactical', slot: 'device', arm: 'hero', name: 'Holo-Tactical Display', mods: { atkPct: 6, xpPct: 10 }, desc: 'Sees the whole fight at once.' },
];
// Artifacts: one-of-a-kind pieces, always Artifact rarity.
ITEMS.push(
  { id: 'art_kyber_rifles', slot: 'weapon', arm: 'infantry', rarity: 'artifact', name: 'Kyber-Focused Rifles', mods: { atkPct: 9, vs: { armor: 12, structure: 12 } }, desc: 'Tarkin Initiative prototypes. Each one holds a sliver of the same crystals that power the Death Star.' },
  { id: 'art_phrik_plate', slot: 'armor', arm: 'armor', rarity: 'artifact', name: 'Phrik Lattice Plating', mods: { armor: 9, hpPct: 8 }, desc: 'Lightsaber-resistant alloy, laid over a whole walker.' },
  { id: 'art_cloak', slot: 'device', arm: 'fighter', rarity: 'artifact', name: 'Stygium Cloaking Device', mods: { armor: 6, spd: 1, survival: 10 }, desc: 'A squadron nobody sees until it fires.' },
  { id: 'art_holocron', slot: 'device', arm: 'hero', rarity: 'artifact', name: 'Sith Holocron', mods: { atkPct: 7, xpPct: 12, survival: 8 }, desc: 'It whispers. Its bearer listens, and learns quickly.' },
);
export const ITEM_BY_ID = Object.fromEntries(ITEMS.map(i => [i.id, i]));

// Affixes. values[tier], where tier comes from the item's rarity (Mil-Spec 0, Prototype 1, Relic 2).
// arms: leave out for any.
export const AFFIXES = [
  { id: 'overcharged', name: 'Overcharged', slots: ['weapon'], key: 'atkPct', values: [4, 7, 11] },
  { id: 'quickdraw', name: 'Quick-Draw', slots: ['weapon'], key: 'spd', values: [1, 1, 2] },
  { id: 'anti_personnel', name: 'Anti-Personnel', slots: ['weapon'], arms: ['infantry', 'armor', 'hero'], key: 'vs', vs: 'infantry', values: [8, 12, 18] },
  { id: 'armor_piercing', name: 'Armor-Piercing', slots: ['weapon'], arms: ['infantry', 'armor'], key: 'vs', vs: 'armor', values: [12, 18, 28] },
  { id: 'breaching', name: 'Breaching', slots: ['weapon'], arms: ['infantry', 'armor'], key: 'vs', vs: 'structure', values: [12, 18, 28] },
  { id: 'dogfighter', name: 'Dogfighter', slots: ['weapon'], arms: ['fighter'], key: 'vs', vs: 'fighter', values: [8, 12, 18] },
  { id: 'ship_killer', name: 'Ship-Killer', slots: ['weapon'], arms: ['fighter'], key: 'vs', vs: 'capital', values: [12, 18, 28] },
  { id: 'reinforced', name: 'Reinforced', slots: ['armor'], key: 'armor', values: [3, 5, 8] },
  { id: 'ablative', name: 'Ablative', slots: ['armor'], key: 'hpPct', values: [5, 8, 12] },
  { id: 'lightweight', name: 'Lightweight', slots: ['armor'], key: 'spd', values: [1, 1, 2] },
  { id: 'tuned', name: 'Tuned', slots: ['device'], key: 'atkPct', values: [2, 4, 6] },
  { id: 'veteran', name: "Veteran's", slots: ['device'], key: 'xpPct', values: [8, 12, 20] },
  { id: 'lucky', name: 'Lucky', slots: ['armor', 'device'], key: 'survival', values: [5, 8, 12] },
];
export const AFFIX_BY_ID = Object.fromEntries(AFFIXES.map(a => [a.id, a]));

const blank = () => ({ atkPct: 0, armor: 0, hpPct: 0, spd: 0, support: 0, survival: 0, xpPct: 0, vs: {}, envs: [] });

// The mods one item instance gives. Positive base numbers scale with rarity; penalties do not.
export function itemMods(it) {
  const m = blank();
  const base = ITEM_BY_ID[it && it.base], rar = RARITY_BY_ID[it && it.rarity];
  if (!base || !rar) return m;
  const scale = (v) => (v > 0 ? Math.floor((v * rar.mult) / 100) : v);
  for (const [k, v] of Object.entries(base.mods)) {
    if (k === 'vs') for (const [arm, n] of Object.entries(v)) m.vs[arm] = (m.vs[arm] || 0) + scale(n);
    else m[k] += scale(v);
  }
  if (base.env) m.envs.push(base.env);
  for (const a of it.affixes || []) {
    const def = AFFIX_BY_ID[a.id]; if (!def) continue;
    const v = def.values[Math.max(0, Math.min(def.values.length - 1, a.tier | 0))];
    if (def.key === 'vs') m.vs[def.vs] = (m.vs[def.vs] || 0) + v;
    else m[def.key] += v;
  }
  return m;
}

// Everything a unit's (or hero's) kit adds up to. `items` = an array of instances (nulls are skipped).
export function gearMods(items) {
  const m = blank();
  for (const it of items || []) {
    if (!it) continue;
    const x = itemMods(it);
    for (const k of ['atkPct', 'armor', 'hpPct', 'spd', 'support', 'survival', 'xpPct']) m[k] += x[k];
    for (const [arm, n] of Object.entries(x.vs)) m.vs[arm] = (m.vs[arm] || 0) + n;
    for (const e of x.envs) if (!m.envs.includes(e)) m.envs.push(e);
  }
  return m;
}

export function itemName(it) {
  const base = ITEM_BY_ID[it.base];
  const pre = (it.affixes || []).map(a => AFFIX_BY_ID[a.id] && AFFIX_BY_ID[a.id].name).filter(Boolean).join(' ');
  return (pre ? pre + ' ' : '') + (base ? base.name : it.base);
}

// A rough worth, for auto-equip and sorting. Environment kits are never auto-issued.
export function itemScore(it) {
  const m = itemMods(it);
  let n = m.atkPct * 3 + m.armor * 2 + m.hpPct * 2 + m.spd * 6 + m.survival + Math.floor(m.xpPct / 2) + Math.floor(m.support / 3);
  for (const v of Object.values(m.vs)) n += Math.floor(v / 2);
  return n;
}
