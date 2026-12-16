// Plays whole Deep Strike runs with a simple captain, to tune data/run.js. Exports play() for the rules test.
//   node test/run-sim.mjs [runs]
import * as R from '../js/game/rules.js';
if (process.env.SD_MAP) R.SIM.map = true;      // SD_MAP=1: fight every mission on the map engine
if (process.env.SD_RT) R.SIM.realtime = true;  // SD_RT=1 (with SD_MAP=1): in real time (docs/MAP-COMBAT.md section 15)
import { UNIT_BY_ID } from '../js/data/units.js';
import { HULLS } from '../js/data/hulls.js';
import { THEATERS } from '../js/data/combat.js';
import { HERO_BY_ID } from '../js/data/heroes.js';

const fieldable = (r, o) => {
  const arms = new Set(o.stages.flatMap(s => THEATERS[s.theater].arms));
  const units = r.units.filter(u => arms.has(UNIT_BY_ID[u.type].arm) && R.active(u, r.step) > 0);
  const solo = arms.has('hero') ? r.heroes.filter(h => h.woundedUntil <= r.step && !(h.unit && units.some(u => u.uid === h.unit))) : [];
  const sent = new Set([...units.map(u => UNIT_BY_ID[u.type].arm), ...(solo.length ? ['hero'] : [])]);
  const ok = o.stages.every((s, i) => THEATERS[s.theater].arms.some(a => sent.has(a)) || (s.theater === 'space' && i < o.stages.length - 1));
  return ok ? { units: units.map(u => u.uid), solo: solo.map(h => h.uid) } : null;
};
// One whole run on save g (which must have a retired ship). check(g) is called after every action.
export function play(g, shipIndex, now, check = () => {}) {
  R.runStart(g, shipIndex, now); check(g);
  for (let guard = 0; guard < 40 && g.run; guard++) {
    const r = g.run;
    if (r.phase === 'spoils') {
      const strength = r.units.reduce((n, u) => n + R.active(u, r.step), 0) * 100 / Math.max(1, r.units.reduce((n, u) => n + R.sizeOf(r, u), 0));
      const want = strength < 70 ? ['refit', 'unit', 'gear', 'hero', 'drill', 'berth'] : ['unit', 'hero', 'gear', 'drill', 'refit', 'berth'];
      const pick = want.map(k => r.spoils.findIndex(s => s.kind === k)).find(i => i >= 0);
      R.runPick(g, pick); check(g);
      for (const u of g.run.units) R.runAutoEquip(g, u.uid);
      for (const h of g.run.heroes) {
        R.runAutoEquip(g, h.uid);
        if (!h.unit) { const host = g.run.units.find(u => HERO_BY_ID[h.id].leads.includes(UNIT_BY_ID[u.type].arm) && !R.leaderOf(g.run, u.uid)); if (host) R.runAssignHero(g, h.uid, host.uid); }
      }
      check(g); continue;
    }
    // The captain looks at who is fit: for each offer, the weakest stage's fit strength against the enemy's size.
    const fit = (o) => Math.min(...o.stages.map((st, i) => { const v = r.units.filter(u => THEATERS[st.theater].arms.includes(UNIT_BY_ID[u.type].arm)).reduce((n, u) => n + R.active(u, r.step) / R.sizeOf(r, u), 0); return st.theater === 'space' && i < o.stages.length - 1 ? Math.max(v, 0.5) : v; })) * o.stages.length / Math.max(1, o.threat);
    const choices = r.board.offers.map(o => ({ o, plan: fieldable(r, o) })).filter(c => c.plan).sort((a, b) => fit(b.o) - fit(a.o));
    if (!choices.length) { R.runAbandon(g, now); check(g); break; }
    const c = choices[0];
    R.runDeploy(g, { mission: c.o.id, units: c.plan.units, solo: c.plan.solo, retreat: 'never' }, now); check(g);
  }
  return g.lastRun;
}
export function retired(hullIndex, now = 1_800_000_000_000) {
  const g = R.newGame(now, 'Sim');
  g.pastShips.push({ hull: HULLS[hullIndex].id, name: 'Old ' + HULLS[hullIndex].short, from: now, to: now });
  return g;
}

if (process.argv[1] && process.argv[1].endsWith('run-sim.mjs')) {
  const N = +process.argv[2] || 400;
  for (let t = 0; t < 4; t++) {
    const wins = new Array(8).fill(0); let done = 0, cr = 0, sch = 0;
    for (let n = 0; n < N; n++) { const res = play(retired(t), 0, 1_800_000_000_000); wins[res.wins]++; done += res.how === 'complete'; cr += res.credits; sch += res.schematics; }
    console.log(`${HULLS[t].short.padEnd(10)} finished ${(done * 100 / N).toFixed(0)}%  wins ${wins.slice(0, 7).map((w, i) => `${i}:${(w * 100 / N).toFixed(0)}%`).join(' ')}  avg ${Math.round(cr / N)} cr, ${(sch / N).toFixed(1)} schematics`);
  }
}
