// Same input -> same hash, always; different seeds differ; the 10-man rule holds.
import { simulate } from '../js/engine/battle.js';
import { aftermath } from '../js/engine/aftermath.js';
import { genMission } from '../js/game/missiongen.js';
import { efficacy } from '../js/data/combat.js';
import { f, input, FORCES } from './fixtures.mjs';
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
import { fnv1a } from '../js/engine/rng.js';
console.log('regression hash (300 cases):', fnv1a(all));
console.log(bad ? `determinism: ${bad} failures` : 'determinism ok'); process.exit(bad ? 1 : 0);
