// Sanity checks on the rule data.
import { UNITS, UNIT_BY_ID } from '../js/data/units.js';
import { ENEMIES, FACTIONS } from '../js/data/enemies.js';
import { HEROES } from '../js/data/heroes.js';
import { HULLS } from '../js/data/hulls.js';
import { TEMPLATES, TEMPLATE_BY_ID, ARCS } from '../js/data/missions.js';
import { THEATRES } from '../js/data/combat.js';
import { PACKS, START_UNITS } from '../js/data/economy.js';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const ints = (o, keys, who) => keys.forEach(k => ok(Number.isInteger(o[k]), `${who}.${k} integer`));
for (const u of [...UNITS, ...ENEMIES]) { ints(u, ['size', 'slack', 'mhp', 'atk', 'armor', 'spd'], u.id); ok(u.size - u.slack >= 1, u.id + ' slack'); }
for (const u of UNITS) { ok(['infantry', 'fighter', 'armour'].includes(u.arm), u.id + ' arm'); ok(u.tier < HULLS.length, u.id + ' tier'); ok(u.cost > 0, u.id + ' cost'); }
for (const e of ENEMIES) { ok(FACTIONS[e.faction], e.id + ' faction'); ok(e.pts > 0, e.id + ' pts'); e.theatres.forEach(t => ok(THEATRES[t], e.id + ' theatre ' + t)); }
for (const f of Object.keys(FACTIONS)) for (const t of Object.keys(THEATRES)) ok(ENEMIES.some(e => e.faction === f && e.theatres.includes(t)), `${f} has enemies for ${t}`);
for (const h of HEROES) { ok(h.solo && h.solo.hp > 0, h.id + ' solo'); h.leads.forEach(a => ok(['infantry', 'fighter', 'armour'].includes(a), h.id + ' leads')); }
ok(new Set(HEROES.map(h => h.id)).size === HEROES.length, 'hero ids unique');
for (const t of TEMPLATES) t.stages.forEach(s => ok(THEATRES[s], t.id + ' stage ' + s));
for (const a of ARCS) a.chapters.forEach(c => { ok(TEMPLATE_BY_ID[c.tpl], a.id + ' tpl'); ok(FACTIONS[a.faction], a.id + ' faction'); });
for (const p of PACKS) (p.table || []).forEach(([id]) => ok(UNIT_BY_ID[id] && UNIT_BY_ID[id].arm === p.arm, p.id + ' table ' + id));
for (const p of PACKS) if (p.table) ok(p.table.some(([id]) => UNIT_BY_ID[id].tier === 0), p.id + ' has a tier-0 pull');
import { berths } from '../js/data/hulls.js';
for (let i = 1; i < HULLS.length; i++) {
  const prev = HULLS[i - 1], full = berths({ hull: prev.id, tracks: { barracks: prev.trackMax, hangar: prev.trackMax, bay: prev.trackMax, bridge: prev.trackMax, turbo: 0, medbay: 0 } });
  for (const k of Object.keys(full)) ok(HULLS[i].base[k] >= full[k], `${HULLS[i].id} base ${k} berths >= a maxed ${prev.id}`);
}
import { ITEMS, AFFIXES, GEAR_SLOTS, RARITIES } from '../js/data/gear.js';
import { PLANETS, ENVIRONMENTS, PLANET_ENV } from '../js/data/missions.js';
const MODS = ['atkPct', 'armor', 'hpPct', 'spd', 'support', 'survival', 'xpPct', 'vs'];
ok(new Set(ITEMS.map(i => i.id)).size === ITEMS.length, 'item ids unique');
for (const i of ITEMS) { ok(GEAR_SLOTS.includes(i.slot), i.id + ' slot'); ok(['infantry', 'fighter', 'armour', 'hero'].includes(i.arm), i.id + ' arm'); Object.keys(i.mods).forEach(k => ok(MODS.includes(k), i.id + ' mod ' + k)); if (i.env) ok(ENVIRONMENTS[i.env] && i.slot === 'armor' && i.arm === 'infantry', i.id + ' env kit'); }
for (const arm of ['infantry', 'fighter', 'armour', 'hero']) for (const slot of GEAR_SLOTS) { ok(ITEMS.some(i => i.arm === arm && i.slot === slot && !i.rarity), `${arm} has a rollable ${slot}`); ok(AFFIXES.filter(a => a.slots.includes(slot) && (!a.arms || a.arms.includes(arm))).length >= 2, `${arm} ${slot} has 2+ affixes`); }
for (const a of AFFIXES) ok(a.values.length === RARITIES.length - 1 && MODS.includes(a.key), a.id + ' affix');
for (const e of Object.keys(ENVIRONMENTS)) if (e !== 'temperate') ok(ITEMS.some(i => i.env === e), 'a kit exists for ' + e);
for (const p of Object.keys(PLANET_ENV)) ok(PLANETS.includes(p) && ENVIRONMENTS[PLANET_ENV[p]], 'planet env ' + p);
START_UNITS.forEach(id => ok(UNIT_BY_ID[id], 'start ' + id));
console.log(bad ? `data-check: ${bad} failures` : 'data-check ok'); process.exit(bad ? 1 : 0);
