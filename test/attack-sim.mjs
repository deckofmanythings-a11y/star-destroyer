// Attack balance (docs/MAP-COMBAT.md section 13): how often a half-upgraded flagship repels each kind of attack, by hull,
// when the Captain left about a third of the troops aboard ("third") or took everyone on the mission ("all").
// Fitted targets (data/attack.js ATTACK_FOE_PCT): raid 70-80%, boarding 60-70%, assault 65-75% for "third", "all" at
// least 15 points worse aboard. Not part of npm test (slow): node test/attack-sim.mjs [trials per cell, default 40]
import * as R from '../js/game/rules.js';
import { simulateMap } from '../js/engine/battle-map.js';
import { aftermath } from '../js/engine/aftermath.js';
import { trackMaxOf, TRACKS } from '../js/data/hulls.js';
import { UNIT_BY_ID } from '../js/data/units.js';
import { createRng } from '../js/engine/rng.js';
import { stock } from './fixtures.mjs';
import { ATTACK_FOE_PCT, ATTACK_COUNT_PCT } from '../js/data/attack.js';
// Tuning: FOE="raid=100,100,250,300,300;board=..." overrides data/attack.js ATTACK_FOE_PCT rows for this run.
// COUNT="raid=..." does the same for ATTACK_COUNT_PCT.
for (const part of (process.env.FOE || '').split(';').filter(Boolean)) { const [k, v] = part.split('='); ATTACK_FOE_PCT[k] = v.split(',').map(Number); }
for (const part of (process.env.COUNT || '').split(';').filter(Boolean)) { const [k, v] = part.split('='); ATTACK_COUNT_PCT[k] = v.split(',').map(Number); }

if (process.env.SD_RT) R.SIM.realtime = true;      // SD_RT=1: the same attacks fought in real time (docs/MAP-COMBAT.md section 15)
const N = +process.argv[2] || 40, now = 1_800_000_000_000;
const HULLS = (process.env.HULLS || 'raider,arquitens,victory,imperial,executor').split(',');
const KINDS = (process.env.KINDS || 'assault,boarding,raid').split(',');
const pct = (a, b) => (b ? Math.round((a * 100) / b) : 0);

// One trial: a save with every berth filled and every system half-way, a mission that took `went` (a share of each arm)
// and left a quarter of those who went unfit, then the attack.
function trial(hull, kind, mode, k) {
  const rng = createRng(0x51a7 + k * 7919);
  const g = R.newGame(now, 'Sim'); g.ship.hull = hull;
  for (const t of TRACKS) g.ship.tracks[t.id] = Math.floor(trackMaxOf(hull, t.id) / 2);
  stock(g, { seats: 1, seed: k + 1 });
  const went = [];
  const byArm = {};
  for (const u of g.units) (byArm[UNIT_BY_ID[u.type].arm] ||= []).push(u);
  for (const list of Object.values(byArm)) {
    const n = mode === 'all' ? list.length : list.length - Math.max(1, Math.round(list.length / 3));   // at least one unit of each arm stays
    for (const u of list.slice(0, n)) {
      went.push(u.uid);
      if (u.members) for (const m of u.members) { if (rng.int(4) === 0) m.woundedUntil = now + 3600e3; }
      else { u.out = []; for (let i = 0; i < u.str; i++) if (rng.int(4) === 0) u.out.push(now + 3600e3); }
    }
  }
  const faction = k % 2 ? 'rebels' : 'pirates', diff = 2 + (k % 3), goal = ['prisoner', 'prototype', 'reactor', 'intel'][k % 4];
  const att = R.makeAttack(g, { kind, faction, goal, diff, seed: rng.next(), at: now, went, after: { name: 'Sim', planet: 'Sim' }, patch: true });
  const input = R.attackInput(g, att, {}, rng.next());
  const battle = simulateMap(input), after = aftermath(input, battle);
  let men = 0, dead = 0;
  for (let i = 0; i < input.force.length; i++) { men += input.force[i].alive; dead += after.units[i].dead + after.units[i].out; }
  return { won: battle.result === 'win', boarded: battle.boarded, men, dead };
}

const rows = [];
console.log(`attack balance, ${N} trials per cell (diff 2-4, both factions, raid goals rotated)`);
console.log('hull       kind      third  all   boarded  casualties(third)');
for (const hull of HULLS) for (const kind of KINDS) {
  const s = { third: { w: 0, men: 0, dead: 0, b: 0 }, all: { w: 0, men: 0, dead: 0, b: 0 } };
  for (const mode of ['third', 'all']) for (let k = 0; k < N; k++) {
    const r = trial(hull, kind, mode, k), c = s[mode];
    c.w += r.won; c.men += r.men; c.dead += r.dead; c.b += r.boarded ? 1 : 0;
  }
  rows.push({ hull, kind, third: pct(s.third.w, N), all: pct(s.all.w, N) });
  console.log(`${hull.padEnd(10)} ${kind.padEnd(9)} ${String(pct(s.third.w, N)).padStart(4)}% ${String(pct(s.all.w, N)).padStart(4)}%  ${kind === 'boarding' ? String(pct(s.third.b, N)).padStart(5) + '%' : '     -'}   ${pct(s.third.dead, s.third.men)}% hit`);
}
for (const kind of KINDS) {
  const r = rows.filter(x => x.kind === kind), avg = (key) => Math.round(r.reduce((n, x) => n + x[key], 0) / r.length);
  console.log(`${kind.padEnd(9)} average: third ${avg('third')}%  all ${avg('all')}%`);
}
