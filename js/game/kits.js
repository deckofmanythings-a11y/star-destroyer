// Environment kits as a choice of their own. A kit is still an armor item (data/gear.js, `env`) that
// can be issued anywhere gear is; this module answers the questions the planner's kit dropdown and
// the card portraits ask. No DOM, no save changes: callers issue items with the usual equip actions.
import { ITEM_BY_ID, RARITIES } from '../data/gear.js';
import { UNIT_BY_ID } from '../data/units.js';
import { ENVIRONMENTS } from '../data/missions.js';
import { ENV_ARMS } from '../data/combat.js';

const rank = (it) => RARITIES.findIndex(r => r.id === it.rarity);
// Who can be given a kit: units of an arm the environment penalty applies to.
export const takesKits = (u) => !!(u && u.type && UNIT_BY_ID[u.type] && ENV_ARMS.includes(UNIT_BY_ID[u.type].arm));
// The environment kit a unit wears (the item), or null.
export const kitWorn = (u) => { const it = u && u.gear && u.gear.armor, b = it && ITEM_BY_ID[it.base]; return b && b.env ? it : null; };
export const kitEnvOf = (u) => { const it = kitWorn(u); return it ? ITEM_BY_ID[it.base].env : ''; };
// What the dropdown offers for one unit: "No kit" first, then every environment whose kit the unit
// wears or the store (save.gear) holds, in ENVIRONMENTS order. Each: { env, name, cur (worn now),
// here (matches envId, the mission's environment), n (in store), item (uid of the best one in store) }.
// Fewer than two entries means there is nothing to choose.
export function kitChoices(save, u, envId = '') {
  if (!takesKits(u)) return [];
  const arm = UNIT_BY_ID[u.type].arm, worn = kitEnvOf(u), stock = {};
  for (const it of save.gear || []) {
    const b = ITEM_BY_ID[it.base];
    if (b && b.env && b.arm === arm) (stock[b.env] = stock[b.env] || []).push(it);
  }
  const out = [{ env: '', name: 'No kit', cur: !worn, here: false, n: 0, item: null }];
  for (const e of Object.values(ENVIRONMENTS)) {
    if (!e.kit || !(stock[e.id] || worn === e.id)) continue;
    const best = (stock[e.id] || []).slice().sort((a, b) => rank(b) - rank(a))[0];
    out.push({ env: e.id, name: e.kit, cur: worn === e.id, here: e.id === envId, n: (stock[e.id] || []).length, item: best ? best.uid : null });
  }
  return out;
}
