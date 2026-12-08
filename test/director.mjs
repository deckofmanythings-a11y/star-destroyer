// The director (js/app/director.js): its shot lists obey the rules in docs/MAP-COMBAT.md, section 7.
//   node test/director.mjs
import { simulateMap } from '../js/engine/battle-map.js';
import { genMission } from '../js/game/missiongen.js';
import { direct, T, MIN_CUT_MS } from '../js/app/director.js';
import { f, input, FORCES } from './fixtures.mjs';

let fails = 0;
const bad = (tag, msg) => { fails++; if (fails < 20) console.error(`FAIL ${tag}: ${msg}`); };
const lengthOf = (e) => (e.t === 'move' ? e.path.length * T.step : T[e.t] || 0);
const stat = { battles: 0, shots: 0, cuts: 0, slow: 0, quiet: 0, turns: 0, kinds: {}, secs: 0 };
for (let s = 1; s <= 300; s++) {
  const tier = s % 3, m = genMission(s * 7919, { tier, heroes: true });
  const force = FORCES[tier].map((t, i) => f(t, i, i === 0 ? { hero: { id: 'kallus', lvl: 1 } } : {}));
  if (s % 2) force.push({ uid: 'h1', solo: 'boba', name: 'Officer', alive: 1, vet: 0 });
  const inp = input(s, m.stages, force, { ship: { turbo: tier + 1 }, orders: s % 5 === 0 ? { orbital: ['spread', 'danger', 'barrage'][s % 3] } : undefined });
  const ev = simulateMap(inp).events, d = direct(ev), tag = '#' + s;
  if (JSON.stringify(direct(ev)) !== JSON.stringify(d)) bad(tag, 'not deterministic');
  stat.battles++; stat.shots += d.shots.length;
  // Event times, and the size of the map each event is on.
  const at = [], dim = []; let t = 0, W = 0, H = 0;
  ev.forEach((e, i) => { if (e.t === 'stage') { W = e.w; H = e.h; } at[i] = t; dim[i] = [W, H]; t += lengthOf(e); });
  stat.secs += t / 1000;
  let lastCut = -1e9, lastI = -1, turn = -1, stage = -1, slowTurn = -1, slowKinds = {};
  let ti = 0, si = 0;
  for (const sh of d.shots) {
    const e = ev[sh.i];
    if (!e || e.t === 'beat') bad(tag, `shot on event ${sh.i} (${e && e.t})`);
    if (sh.i <= lastI) bad(tag, 'shots out of order or two on one event'); lastI = sh.i;
    if (d.byEvent[sh.i] !== sh) bad(tag, 'byEvent mismatch');
    for (const [c, r] of sh.frame) if (!(c >= 0 && r >= 0 && c < dim[sh.i][0] && r < dim[sh.i][1])) bad(tag, `frame tile ${c},${r} off the map (${sh.k})`);
    while (ti < sh.i) { ti++; if (ev[ti].t === 'turn') turn = ti; if (ev[ti].t === 'stage') { stage = ti; slowKinds = {}; } }
    if (sh.cut) {
      stat.cuts++;
      if (e.t !== 'stage' && at[sh.i] - lastCut < MIN_CUT_MS) bad(tag, `cut ${Math.round(at[sh.i] - lastCut)} ms after the last (${sh.k})`);
      lastCut = at[sh.i];
    }
    if (sh.slow) {
      stat.slow++;
      if (slowTurn === turn) bad(tag, 'two slow-motion shots in one turn'); slowTurn = turn;
      if (slowKinds[sh.k]) bad(tag, `slow motion twice for ${sh.k} in a stage`); slowKinds[sh.k] = 1;
      if (!(sh.slow > 0 && sh.slow < 1)) bad(tag, 'slow out of range');
    }
    stat.kinds[sh.k] = (stat.kinds[sh.k] || 0) + 1;
    void si;
  }
  // Quiet turns really have no beat.
  ev.forEach((e, i) => {
    if (e.t !== 'turn') return;
    stat.turns++;
    let has = false;
    for (let j = i + 1; j < ev.length && ev[j].t !== 'turn' && ev[j].t !== 'stage'; j++) if (ev[j].t === 'beat' && ev[j].k !== 'open') has = true;
    if (!!d.quiet[i] !== !has) bad(tag, `turn at ${i}: quiet ${!!d.quiet[i]}, beats ${has}`);
    if (d.quiet[i]) stat.quiet++;
  });
  // Every stage opens with a shot and closes with a pull back.
  ev.forEach((e, i) => { if ((e.t === 'stage' || e.t === 'stageEnd') && !d.byEvent[i]) bad(tag, `no shot on ${e.t}`); });
}
console.log(`director: ${stat.battles} battles, ${stat.shots} shots (${stat.cuts} cuts, ${stat.slow} slow motion), ${stat.quiet}/${stat.turns} quiet turns, ${(stat.secs / stat.battles).toFixed(0)} s a battle at 1x before quiet turns`);
console.log('  by beat: ' + Object.entries(stat.kinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
if (fails) { console.error(`${fails} failures`); process.exit(1); }
console.log('director ok');
