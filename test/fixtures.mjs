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
