// Battle orders: the choices the Captain makes on the deploy screen, beyond which units to send.
// Each list's first entry is the default and changes nothing. Integers only.
//
// The plan carries them as  orders: { doctrine, fire, orbital, support }  and  from: { [uid]: stage index }.

// Doctrine: how the whole force fights.
export const DOCTRINES = [
  { id: 'standard', name: 'By the book', desc: 'No change.' },
  { id: 'shock', name: 'Shock assault', atkPct: 20, armor: -25, desc: '+20% attack, -25 armor. Wins hard fights more often and costs more lives; on an easy fight it only costs lives.' },
  { id: 'methodical', name: 'Methodical advance', atkPct: -15, armor: 35, desc: '-15% attack, +35 armor. Fewer casualties, but stages take longer and a hard fight can run out the clock.' },
];
// Fire orders: which enemy each of your units shoots at.
export const FIRE_ORDERS = [
  { id: 'line', name: 'Hold your lanes', desc: 'Each unit engages the enemy opposite it.' },
  { id: 'focus', name: 'Focus fire', desc: 'Everyone shoots the weakest enemy on the line until it is gone.' },
  { id: 'heavy', name: 'Kill the big guns', atkPct: -5, desc: 'Everyone shoots the hardest-hitting enemy on the line first, at -5% attack. Fewer casualties; slower.' },
];
// Bombardment plan: where the Turbolaser Batteries put their opening strikes in a Ground Assault.
export const ORBITAL_PLANS = [
  { id: 'spread', name: 'Spread fire', desc: 'Each strike picks an enemy unit at random.' },
  { id: 'concentrate', name: 'Concentrate', desc: 'Every strike lands on the toughest enemy unit.' },
  { id: 'danger', name: 'Danger close', dmgPct: 150, desc: 'Strikes hit 50% harder, and each one also catches one of your own units.' },
];
export const DANGER_CLOSE_ATK = 32;      // what a danger-close strike does to one of yours

// Support: one paid extra per mission. Costs SUPPORT_COST_PCT of the mission's credits, paid at
// launch whether or not you win. (In a Deep Strike it comes out of the run's winnings.)
export const SUPPORT_COST_PCT = 15;
export const SUPPORT_MIN_COST = 10;
export const SUPPORTS = [
  { id: 'none', name: 'None', desc: 'No extra support.' },
  { id: 'medevac', name: 'Medevac on standby', survival: 20, desc: '-20 points on every permanent-loss roll: more of the fallen come back.' },
  { id: 'ordnance', name: 'Ordnance resupply', turbo: 3, needs: 'ground', desc: 'Three more orbital strikes at the start of every Ground Assault.' },
  { id: 'intel', name: 'ISB intercepts', spd: 2, desc: '+2 speed for every unit: you fire first far more often.' },
  { id: 'stims', name: 'Extra munitions', atkPct: 10, desc: '+10% attack for every unit.' },
];
export const supportCost = (missionCredits) => Math.max(SUPPORT_MIN_COST, Math.floor((missionCredits * SUPPORT_COST_PCT) / 100));

const byId = (list) => Object.fromEntries(list.map(x => [x.id, x]));
export const DOCTRINE_BY_ID = byId(DOCTRINES);
export const FIRE_BY_ID = byId(FIRE_ORDERS);
export const ORBITAL_BY_ID = byId(ORBITAL_PLANS);
export const SUPPORT_BY_ID = byId(SUPPORTS);
// A clean orders object from whatever the client sent (unknown ids fall back to the default).
export const cleanOrders = (o) => ({
  doctrine: DOCTRINE_BY_ID[o && o.doctrine] ? o.doctrine : 'standard',
  fire: FIRE_BY_ID[o && o.fire] ? o.fire : 'line',
  orbital: ORBITAL_BY_ID[o && o.orbital] ? o.orbital : 'spread',
  support: SUPPORT_BY_ID[o && o.support] ? o.support : 'none',
});
