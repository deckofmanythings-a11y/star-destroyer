// Sanity checks on the rule data.
import { UNITS, UNIT_BY_ID } from '../js/data/units.js';
import { ENEMIES, FACTIONS } from '../js/data/enemies.js';
import { HEROES } from '../js/data/heroes.js';
import { HULLS } from '../js/data/hulls.js';
import { TEMPLATES, TEMPLATE_BY_ID, ARCS } from '../js/data/missions.js';
import { THEATERS } from '../js/data/combat.js';
import { PACKS, START_FORCE } from '../js/data/economy.js';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const ints = (o, keys, who) => keys.forEach(k => ok(Number.isInteger(o[k]), `${who}.${k} integer`));
for (const u of [...UNITS, ...ENEMIES]) { ints(u, ['size', 'slack', 'mhp', 'atk', 'armor', 'spd'], u.id); ok(u.size - u.slack >= 1, u.id + ' slack'); }
for (const u of UNITS) { ok(['infantry', 'fighter', 'armor'].includes(u.arm), u.id + ' arm'); ok(u.tier < HULLS.length, u.id + ' tier'); ok(u.cost > 0, u.id + ' cost'); }
for (const e of ENEMIES) { ok(FACTIONS[e.faction], e.id + ' faction'); ok(e.pts > 0, e.id + ' pts'); e.theaters.forEach(t => ok(THEATERS[t], e.id + ' theater ' + t)); }
for (const f of Object.keys(FACTIONS)) for (const t of Object.keys(THEATERS)) if (t !== 'aboard') ok(ENEMIES.some(e => e.faction === f && e.theaters.includes(t)), `${f} has enemies for ${t}`);
import { MAP_STATS } from '../js/data/mapstats.js';
ok(new Set(ENEMIES.map(e => e.id)).size === ENEMIES.length, 'enemy ids unique');
for (const e of ENEMIES) { ok(MAP_STATS[e.id], e.id + ' has map stats'); ok(['infantry', 'fighter', 'armor', 'capital', 'structure'].includes(e.arm), e.id + ' arm'); ok(e.short && e.short.length <= 5, e.id + ' short'); Object.keys(e.vs || {}).forEach(a => ok(['infantry', 'fighter', 'armor', 'hero', 'capital'].includes(a), `${e.id} vs ${a} is an arm the Captain fields (capital: the flagship, map engine 9)`)); ok(!e.hyper || e.arm === 'capital' || e.arm === 'fighter', e.id + ' only ships jump to hyperspace'); }
for (const f of Object.values(FACTIONS)) { ok(/^#[0-9a-f]{6}$/.test(f.color) && f.desc, f.id + ' color and Codex line'); ok(TEMPLATES.some(t => t.factions.includes(f.id)), f.id + ' is dealt on some mission'); }
ok(new Set(Object.values(FACTIONS).map(f => f.color)).size === Object.keys(FACTIONS).length, 'faction colors distinct');
for (const t of TEMPLATES) t.factions.forEach(fid => { ok(FACTIONS[fid], t.id + ' faction ' + fid); t.stages.forEach(s => ok(ENEMIES.some(e => e.faction === fid && e.theaters.includes(s)), `${t.id}: ${fid} has enemies for ${s}`)); });
ok(FACTIONS.droids && ['sweep', 'intercept', 'hideout', 'garrison', 'assault', 'covert'].every(id => TEMPLATE_BY_ID[id].factions.includes('droids')), 'the Droid Army is dealt on its mission types');
for (const h of HEROES) { ok(h.solo && h.solo.hp > 0, h.id + ' solo'); h.leads.forEach(a => ok(['infantry', 'fighter', 'armor'].includes(a), h.id + ' leads')); }
ok(new Set(HEROES.map(h => h.id)).size === HEROES.length, 'hero ids unique');
for (const t of TEMPLATES) t.stages.forEach(s => ok(THEATERS[s], t.id + ' stage ' + s));
for (const a of ARCS) a.chapters.forEach(c => { ok(TEMPLATE_BY_ID[c.tpl], a.id + ' tpl'); ok(FACTIONS[a.faction], a.id + ' faction'); });
for (const p of PACKS) (p.table || []).forEach(([id]) => ok(UNIT_BY_ID[id] && UNIT_BY_ID[id].arm === p.arm, p.id + ' table ' + id));
for (const p of PACKS) if (p.table) ok(p.table.some(([id]) => UNIT_BY_ID[id].tier === 0), p.id + ' has a tier-0 pull');
for (const p of PACKS) ok(Number.isInteger(p.price) !== Number.isInteger(p.head) && (p.price || p.head) > 0, p.id + ' has a fixed price or a price per head');
import { baseBerths, maxBerths, DEPLOY_CAP } from '../js/data/hulls.js';
import { BERTH_SEATS, berthSize, slackFor, isNamed, RANKS, RANK_WEIGHTS } from '../js/data/units.js';
for (let i = 1; i < HULLS.length; i++) {
  const prev = HULLS[i - 1], full = maxBerths(prev.id), base = baseBerths(HULLS[i].id);
  ok(HULLS[i].cap.hero.length === HULLS[i].levels + 1, HULLS[i].id + ' hero berths per Bridge level');
  // A promotion never leaves a unit without a berth. Executor TIE berths seat twice as many: pairs merge into them.
  for (const k of Object.keys(full)) ok(base[k] * (k === 'fighter' ? BERTH_SEATS.tie[i] : 1) >= full[k] * (k === 'fighter' ? BERTH_SEATS.tie[i - 1] : 1), `${HULLS[i].id} base ${k} berths hold a maxed ${prev.id}`);
}
// Berths and sizes: the plan's table (docs/SCALE-PLAN.md section 2), fully upgraded.
const want = { infantry: [1, 2, 5, 20, 60], fighter: [1, 3, 4, 24, 36], armor: [1, 1, 4, 15, 24] };
HULLS.forEach((h, i) => { const m = maxBerths(h.id); for (const k of Object.keys(want)) ok(m[k] === want[k][i], `${h.id} max ${k} berths ${m[k]}`); for (const k of Object.keys(h.cap)) ok(h.cap[k].every((v, j) => j === 0 || v > h.cap[k][j - 1]) || k === 'hero', `${h.id} ${k} berths grow with every level`); });
ok(DEPLOY_CAP.length === HULLS.length && DEPLOY_CAP.every((c, i) => !i || c > DEPLOY_CAP[i - 1]), 'deployment caps grow with the hull');
for (const h of HULLS) for (const u of UNITS) { const n = berthSize(h.id, u.id); ok(Number.isInteger(n) && n >= 0, `${h.id} ${u.id} size`); if (n) ok(n - slackFor(u.id, n) >= 1, `${h.id} ${u.id} slack`); }
for (const u of UNITS) ok(BERTH_SEATS[u.berth] || u.berth === 'fixed', u.id + ' berth row');
for (const u of UNITS) ok(/^[A-Z]{2}$/.test(u.tag), u.id + ' designation prefix');
for (const arm of ['infantry', 'fighter', 'armor']) ok(RANKS[arm].length === RANK_WEIGHTS.length && isNamed('raider', arm) && !isNamed('executor', arm), arm + ' ranks and levels');
import { ITEMS, AFFIXES, GEAR_SLOTS, RARITIES } from '../js/data/gear.js';
import { PLANETS, ENVIRONMENTS, PLANET_ENV } from '../js/data/missions.js';
const MODS = ['atkPct', 'armor', 'hpPct', 'spd', 'support', 'survival', 'xpPct', 'vs'];
ok(new Set(ITEMS.map(i => i.id)).size === ITEMS.length, 'item ids unique');
for (const i of ITEMS) { ok(GEAR_SLOTS.includes(i.slot), i.id + ' slot'); ok(['infantry', 'fighter', 'armor', 'hero'].includes(i.arm), i.id + ' arm'); Object.keys(i.mods).forEach(k => ok(MODS.includes(k), i.id + ' mod ' + k)); if (i.env) ok(ENVIRONMENTS[i.env] && i.slot === 'armor' && i.arm === 'infantry', i.id + ' env kit'); }
for (const arm of ['infantry', 'fighter', 'armor', 'hero']) for (const slot of GEAR_SLOTS) { ok(ITEMS.some(i => i.arm === arm && i.slot === slot && !i.rarity), `${arm} has a rollable ${slot}`); ok(AFFIXES.filter(a => a.slots.includes(slot) && (!a.arms || a.arms.includes(arm))).length >= 2, `${arm} ${slot} has 2+ affixes`); }
for (const a of AFFIXES) ok(a.values.length === 3 && MODS.includes(a.key), a.id + ' affix');
for (const e of Object.keys(ENVIRONMENTS)) if (e !== 'temperate') ok(ITEMS.some(i => i.env === e), 'a kit exists for ' + e);
for (const p of Object.keys(PLANET_ENV)) ok(PLANETS.includes(p) && ENVIRONMENTS[PLANET_ENV[p]], 'planet env ' + p);
START_FORCE.forEach(s => ok(UNIT_BY_ID[s.type] && s.n <= berthSize('raider', s.type), 'start ' + s.type));
import { RUN_START } from '../js/data/run.js';
RUN_START.forEach((s, i) => { const b = baseBerths(HULLS[i].id); for (const arm of ['infantry', 'fighter', 'armor']) ok(s.units.filter(t => UNIT_BY_ID[t].arm === arm).length <= b[arm], `run start ${i} fits ${arm} berths`); s.units.forEach(t => ok(berthSize(HULLS[i].id, t) > 0 && UNIT_BY_ID[t].tier <= i, `run start ${i} can carry ${t}`)); });
// Battle maps (data/maps.js, data/maps-large.js): sizes by class, rectangular rows, known tiles, exactly one objective
// where standing on it wins (none elsewhere), deploy zones with room for the largest task force of the class, every
// passable tile reachable from every other (so nothing is walled off, the objective included), and the flagship rows.
import { MAPS, MAP_SIZE, MAPS_BY_CLASS, deployCols, CAPTURE_THEATERS } from '../js/data/maps.js';
ok(new Set(MAPS.map(m => m.id)).size === MAPS.length, 'map ids unique');
for (const cls of [1, 2]) for (const th of Object.keys(THEATERS)) ok((MAPS_BY_CLASS[cls][th] || []).length >= (th === 'covert' ? 2 : 3), `class ${cls} has enough ${th} maps`);
for (const m of MAPS) {
  const [w, h] = MAP_SIZE[m.cls][m.theater], rows = m.rows, tag = 'map ' + m.id;
  ok(rows.length === h && rows.every(r => r.length === w), `${tag} is ${w} x ${h} with rectangular rows`);
  ok(rows.every(r => /^[.ch=~#O]+$/.test(r)), tag + ' uses only known tiles');
  const nO = rows.join('').split('O').length - 1;
  ok(CAPTURE_THEATERS.includes(m.theater) ? nO === 1 : nO === 0, `${tag} has ${CAPTURE_THEATERS.includes(m.theater) ? 'one objective' : 'no objective'} (${nO})`);
  const D = deployCols(w), free = (c0, c1) => { let n = 0; for (const r of rows) for (let c = c0; c <= c1; c++) if (r[c] !== '#') n++; return n; };
  const need = m.cls === 0 ? 6 : m.cls === 1 ? 6 + 3 : DEPLOY_CAP[DEPLOY_CAP.length - 1] + 3;   // the largest task force (plus Expanded bays) of the class
  if (m.theater !== 'covert') ok(free(0, D - 1) >= Math.min(need, D * h - 2), `${tag} deploy zone holds ${need} units (${free(0, D - 1)})`);
  // One 4-connected region: a flood from the first passable tile reaches them all.
  const pass = [], seen = new Set(); rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '#') pass.push(y * w + x); }));
  const stack = [pass[0]]; seen.add(pass[0]);
  while (stack.length) { const n = stack.pop(), x = n % w, y = (n - x) / w; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h || rows[Y][X] === '#' || seen.has(Y * w + X)) continue; seen.add(Y * w + X); stack.push(Y * w + X); } }
  ok(seen.size === pass.length, `${tag} is connected (${pass.length - seen.size} tiles cut off)`);
  if (m.theater === 'space') {
    ok(Array.isArray(m.flagship) && m.flagship[0] >= 0 && m.flagship[1] < h && m.flagship[0] < m.flagship[1], tag + ' has flagship rows');
    if (m.cls) for (let r = m.flagship[0]; r <= m.flagship[1]; r++) ok(rows[r][0] === '.' && rows[r][1] === '.', `${tag} keeps the flagship's columns clear (row ${r})`);
  }
  // Interior maps of the flagship (section 13): the objective deep in the ship, inside the Captain's deploy columns; a goal.
  if (m.theater === 'aboard') {
    const oc = rows.map(r => r.indexOf('O')).find(c => c >= 0);
    ok(m.cls > 0 && oc >= 0 && oc < D, `${tag}: the objective lies in the Captain's deploy columns (column ${oc})`);
    ok(['bridge', 'prisoner', 'prototype', 'reactor', 'intel'].includes(m.goal), `${tag} has a goal`);
    ok(rows.some(r => r[0] !== '#') && rows.some(r => r[w - 1] !== '#'), `${tag} has doors on the left edge and a way in on the right`);
  }
}
for (const cls of [1, 2]) for (const goal of ['bridge', 'prisoner', 'prototype', 'reactor', 'intel']) ok((MAPS_BY_CLASS[cls].aboard || []).some(m => m.goal === goal), `class ${cls} has an interior map for ${goal}`);
console.log(bad ? `data-check: ${bad} failures` : 'data-check ok'); process.exit(bad ? 1 : 0);
