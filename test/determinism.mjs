// Same input -> same hash, always; different seeds differ; the 10-man rule holds.
import { simulate } from '../js/engine/battle.js';
import { aftermath } from '../js/engine/aftermath.js';
import { genMission } from '../js/game/missiongen.js';
import { efficacy } from '../js/data/combat.js';
import { f, input, FORCES, FORCES_V6 } from './fixtures.mjs';
import { fnv1a } from '../js/engine/rng.js';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
ok(efficacy(10, 10, 2) === 100 && efficacy(9, 10, 2) === 100 && efficacy(8, 10, 2) === 100, '10-man rule: 8+ of 10 is 100%');
ok(efficacy(7, 10, 2) === 87 && efficacy(4, 10, 2) === 50 && efficacy(0, 10, 2) === 0, '10-man rule: degrades below 8');
const hashes = new Set(); let all = '';
for (let s = 1; s <= 300; s++) {
  const tier = s % 3, m = genMission(s * 7919, { tier, heroes: true });
  const m2 = genMission(s * 7919, { tier, heroes: true });
  ok(JSON.stringify(m) === JSON.stringify(m2), 'genMission deterministic ' + s);
  const force = FORCES[tier].map((t, i) => f(t, i, i === 0 ? { hero: { id: 'kallus', lvl: 1 } } : {}));
  force.push({ uid: 'h1', solo: 'boba', name: 'Boba Fett', alive: 1, vet: 0 });
  const inp = input(s, m.stages, force, { ship: { turbo: tier }, retreat: ['never', 'heavy', 'cautious'][s % 3] });
  const a = simulate(inp), b = simulate(JSON.parse(JSON.stringify(inp)));
  ok(a.hash === b.hash, 'hash stable ' + s);
  ok(JSON.stringify(aftermath(inp, a)) === JSON.stringify(aftermath(inp, b)), 'aftermath stable ' + s);
  ok(['win', 'loss', 'withdrawn'].includes(a.result), 'result ' + s);
  for (const u of a.units) ok(u.alive >= 0 && u.lost >= 0 && u.alive <= u.start, 'unit bounds ' + s);
  const af = aftermath(inp, a);
  af.units.forEach((x, i) => ok(x.dead + x.out <= a.units[i].start, 'aftermath bounds ' + s));
  hashes.add(a.hash); all += a.hash;
}
ok(hashes.size > 290, 'seeds give different battles');
// 0.9.0: berth sizes, leader bonus and named members. Deterministic on both engines; the aftermath names who was hit.
import { simulateMap, MAP_ENGINE_VERSION } from '../js/engine/battle-map.js';
import { mapEnemies } from '../js/data/mapstats.js';
let v6 = '', hits = 0;
for (let s = 1; s <= 150; s++) {
  const tier = s % 5, m = genMission(s * 6007, { tier, heroes: false }), force = FORCES_V6[tier];
  const lane = input(s, m.stages, force), map = { ...lane, engineVersion: 8, stages: m.stages.map(st => ({ ...st, enemies: mapEnemies(st.enemies, tier, st.theater) })) };
  for (const inp of [lane, map]) {
    const run = inp === lane ? simulate : simulateMap, a = run(inp), b = run(JSON.parse(JSON.stringify(inp)));
    ok(a.hash === b.hash, 'v6 hash stable ' + s);
    const af = aftermath(inp, a);
    ok(JSON.stringify(af) === JSON.stringify(aftermath(inp, b)), 'v6 aftermath stable ' + s);
    af.units.forEach((x, i) => {
      const fi = force[i];
      ok(a.units[i].start === fi.alive && a.units[i].alive <= fi.size, 'v6 size respected ' + s);
      if (!fi.members) return ok(!x.hit, 'whole units name nobody ' + s);
      hits += x.hit.length;
      ok(x.hit.length === x.dead + x.out && new Set(x.hit.map(h => h.id)).size === x.hit.length && x.hit.every(h => fi.members.includes(h.id)), 'v6 hits name distinct members who went ' + s);
    });
    v6 += a.hash;
  }
}
ok(hits > 100, 'named members get hit: ' + hits);
console.log('v6 regression hash (300 cases):', fnv1a(v6));
ok(fnv1a(v6) === 'fb95f6a7', 'the 0.9.0 regression hash (lane 6, map 8) is unchanged');
// 0.12.0: map engine 9 on the large maps (class by flagship tier), deterministic and with named members, pinned.
import { mapClassFor } from '../js/data/maps.js';
let v9 = '';
const V9_PIN = '3cfb4a06';               // 0.12.0 as published on this branch: walkers share tiles with infantry, enemies flee
for (let s = 1; s <= 150; s++) {
  const tier = s % 5, m = genMission(s * 6007, { tier, heroes: false }), force = FORCES_V6[tier];
  const inp = { ...input(s, m.stages, force), engineVersion: 9, mapClass: mapClassFor(tier), stages: m.stages.map(st => ({ ...st, enemies: mapEnemies(st.enemies, tier, st.theater) })) };
  const a = simulateMap(inp), b = simulateMap(JSON.parse(JSON.stringify(inp)));
  ok(a.hash === b.hash && JSON.stringify(a.events) === JSON.stringify(b.events), 'engine 9 hash stable ' + s);
  ok(JSON.stringify(aftermath(inp, a)) === JSON.stringify(aftermath(inp, b)), 'engine 9 aftermath stable ' + s);
  ok(a.events.find(e => e.t === 'stage').cls === mapClassFor(tier), 'engine 9 fights on the class its tier asks for ' + s);
  v9 += a.hash;
}
console.log('map engine 9 determinism hash (150 cases):', fnv1a(v9));
ok(MAP_ENGINE_VERSION < 9 || fnv1a(v9) === V9_PIN, 'the 0.12.0 map engine 9 hash is unchanged');
// 0.12.0: the same with the flagship in the fight (hull, upgrades, damage, repair, stance, launch order), and fleeing enemies.
import { HULLS } from '../js/data/hulls.js';
let v9f = '';
const V9F_PIN = 'c57a7645';               // 0.12.0 section 12 second part: hunters go for the flagship, lighter hull (was abab8fb5, 7e41d9c3)
for (let s = 1; s <= 150; s++) {
  const tier = s % 5, m = genMission(s * 6007, { tier, heroes: false }), force = FORCES_V6[tier];
  const lv = s % 3, ship = { turbo: lv, hull: HULLS[tier].id, tracks: { turbo: lv, shields: lv, pd: (s >> 1) % 3, flight: s % 2 }, hullPct: 40 + (s % 7) * 10, repair: s % 9 ? 0 : 1, stance: s % 2 ? 'hold' : 'advance' };
  const inp = { ...input(s, m.stages, force, { ship }), engineVersion: 9, mapClass: mapClassFor(tier), launch: m.stages.map(() => force.map(x => x.uid).reverse()), stages: m.stages.map(st => ({ ...st, enemies: mapEnemies(st.enemies, tier, st.theater) })) };
  const a = simulateMap(inp), b = simulateMap(JSON.parse(JSON.stringify(inp)));
  ok(a.hash === b.hash && JSON.stringify(a) === JSON.stringify(b), 'engine 9 with the flagship: same input, same battle ' + s);
  ok(JSON.stringify(aftermath(inp, a)) === JSON.stringify(aftermath(inp, b)), 'engine 9 with the flagship: aftermath stable ' + s);
  ok(!a.flagship || m.stages.some(st => st.theater === 'space'), 'the flagship fights only in space ' + s);
  v9f += a.hash;
}
console.log('map engine 9 flagship determinism hash (150 cases):', fnv1a(v9f));
ok(fnv1a(v9f) === V9F_PIN, 'the 0.12.0 map engine 9 flagship hash is unchanged');
console.log('regression hash (300 cases):', fnv1a(all));
console.log(bad ? `determinism: ${bad} failures` : 'determinism ok'); process.exit(bad ? 1 : 0);
