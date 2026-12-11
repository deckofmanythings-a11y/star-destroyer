import { UNIT_BY_ID } from '../js/data/units.js';
import { ENGINE_VERSION } from '../js/data/version.js';
export const f = (type, i, o = {}) => ({ uid: 'u' + i, type, name: type + i, alive: UNIT_BY_ID[type].size, vet: 0, hero: null, ...o });
export const input = (seed, stages, force, o = {}) => ({ engineVersion: ENGINE_VERSION, seed, stages, force, ship: { turbo: 0 }, retreat: 'never', ...o });
// A plausible full-berth force for each flagship, mid-upgrade.
export const FORCES = [
  ['stormtrooper', 'stormtrooper', 'stormtrooper', 'tie_ln', 'tie_ln', 'at_st'],
  ['stormtrooper', 'stormtrooper', 'scout', 'heavy_weapons', 'shock_trooper', 'stormtrooper', 'tie_ln', 'tie_interceptor', 'tie_bomber', 'tie_ln', 'at_st', 'at_st', 'occupier'],
  ['stormtrooper', 'stormtrooper', 'stormtrooper', 'scout', 'heavy_weapons', 'shock_trooper', 'shock_trooper', 'death_trooper', 'tie_ln', 'tie_ln', 'tie_interceptor', 'tie_interceptor', 'tie_bomber', 'gunboat', 'at_st', 'at_st', 'at_dp', 'at_at', 'at_at'],
];
// 0.9.0 parity fixtures: forces as the rules now send them, with the berth size, the leader's rank and the
// designations of named members. One per hull, Raider .. Executor (whole units carry no members).
const named = (type, i, size, n, lead = 0) => f(type, i, { alive: n, size, members: Array.from({ length: n }, (_, k) => `${type.slice(0, 2).toUpperCase()}-${i}${k}`), ...(lead ? { lead } : {}) });
const whole = (type, i, size, alive = size) => f(type, i, { alive, size });
export const FORCES_V6 = [
  [named('stormtrooper', 0, 10, 7, 1), named('tie_ln', 1, 2, 2), named('occupier', 2, 1, 1)],
  [named('stormtrooper', 0, 10, 10, 2), named('scout', 1, 10, 6), named('tie_ln', 2, 3, 3, 1), named('tie_interceptor', 3, 3, 2), named('at_st', 4, 1, 1)],
  [whole('stormtrooper', 0, 10), whole('heavy_weapons', 1, 10, 8), whole('death_trooper', 2, 8), named('tie_ln', 3, 6, 6, 2), named('gunboat', 4, 4, 3), named('at_at', 5, 1, 1, 1), named('at_st', 6, 2, 2)],
  [whole('stormtrooper', 0, 10), whole('shock_trooper', 1, 10), whole('scout', 2, 10, 9), whole('tie_ln', 3, 6), whole('tie_bomber', 4, 6, 5), whole('tie_defender', 5, 4), whole('at_at', 6, 1), whole('at_dp', 7, 2)],
  [whole('stormtrooper', 0, 10), whole('dark_trooper', 1, 6), whole('tie_ln', 2, 12, 11), whole('tie_interceptor', 3, 12), whole('gunboat', 4, 8), whole('at_at', 5, 1), whole('occupier', 6, 3)],
];
