// Fits data/mapstats.js RT_FOE_PCT (Real Time Combat, docs/MAP-COMBAT.md section 15): for each mission template, flagship
// and difficulty 3 to 5, the enemy strength at which the default Captain of test/difficulty-sim.mjs (half-upgraded ship,
// autoPick, default plan) does as well in real time as on the same missions and seeds fought in turns. Paired, with
// common random numbers; bisection on a log scale.
//   as well = wins as many missions; where the turn-based Captain wins at least SAT % of them (the easy cells, where the
//   win rate says nothing), loses as large a share of the members sent instead.
//   node test/realtime-fit.mjs [missions per cell=300] [hulls=01234] [steps=8]
//   node test/realtime-fit.mjs check [missions per cell=300] [hulls=01234]   no fit: the tables in the file, on other seeds
// Prints the fitted table, and turn-based -> real-time win % per cell before and after.
import { Worker } from 'node:worker_threads';
import { cpus } from 'node:os';
import * as MS from '../js/data/mapstats.js';
import { TEMPLATES } from '../js/data/missions.js';

const CHECK = process.argv[2] === 'check', A = process.argv.slice(CHECK ? 3 : 2);
const N = +A[0] || 300, HULLS = String(A[1] || '01234').split('').map(Number), STEPS = +A[2] || 8;
const DS = [3, 4, 5], SAT = 97, K0 = CHECK ? 5000 : 0, CH = 20;
const W = Math.max(1, cpus().length - 2), workers = [];
for (let i = 0; i < W; i++) workers.push(new Worker(new URL('./difficulty-sim.mjs', import.meta.url), { workerData: { override: '' } }));
function runJobs(jobs) {
  return new Promise((resolve) => {
    const out = []; let next = 0, done = 0;
    if (!jobs.length) return resolve(out);
    const feed = (wk) => { if (next < jobs.length) wk.postMessage(jobs[next++]); };
    for (const wk of workers) {
      wk.removeAllListeners('message');
      wk.on('message', (m) => { out.push(m); if (++done === jobs.length) resolve(out); else feed(wk); });
      feed(wk);
    }
  });
}
const cells = [];
for (const tp of TEMPLATES.filter(x => !x.heroOnly)) for (const t of HULLS) if (tp.minTier <= t) for (const d of DS) cells.push({ tpl: tp.id, t, d, lo: Math.log(35), hi: Math.log(300) });
const table = JSON.parse(JSON.stringify(MS.RT_FOE_PCT));
const setCell = (c, v) => { if (!table[c.tpl]) table[c.tpl] = []; for (let t = 0; t < 5; t++) if (!table[c.tpl][t]) table[c.tpl][t] = [100, 100, 100]; table[c.tpl][c.t][c.d - 3] = v; };
const jobsFor = (rt, tables) => { const jobs = []; cells.forEach((c, ci) => { for (let k0 = K0; k0 < K0 + N; k0 += CH) jobs.push({ t: c.t, d: c.d, tpl: c.tpl, model: 'default', k0, k1: Math.min(K0 + N, k0 + CH), rt, tables, ci }); }); return jobs; };
const tally = (res) => { const a = cells.map(() => ({ n: 0, win: 0, dead: 0, sent: 0 })); for (const r of res) { const x = a[r.ci]; x.n += r.s.n; x.win += r.s.win; x.dead += r.s.dead; x.sent += r.s.sent; } return a.map(x => ({ win: (x.win * 100) / x.n, lost: (x.dead * 100) / Math.max(1, x.sent) })); };

const tb = tally(await runJobs(jobsFor(false, { mapstats: { RT_FOE_PCT: table } })));
const before = tally(await runJobs(jobsFor(true, { mapstats: { RT_FOE_PCT: table } })));
let after = before;
if (!CHECK) {
  for (let step = 0; step <= STEPS; step++) {
    for (const c of cells) { c.m = Math.round(Math.exp((c.lo + c.hi) / 2)); setCell(c, c.m); }
    after = tally(await runJobs(jobsFor(true, { mapstats: { RT_FOE_PCT: table } })));
    if (step < STEPS) cells.forEach((c, i) => {
      // The enemy can be stronger still while the real-time Captain does at least as well as the turn-based one.
      const easy = tb[i].win >= SAT, ok = easy ? after[i].lost <= tb[i].lost && after[i].win >= tb[i].win - 1 : after[i].win >= tb[i].win;
      if (ok) c.lo = Math.log(c.m); else c.hi = Math.log(c.m);
    });
    process.stderr.write(`step ${step} done\n`);
  }
}
const H = ['Raider', 'Arquitens', 'Victory', 'Imperial', 'Executor'];
let sq0 = 0, sq1 = 0, big0 = 0, big1 = 0;
console.log(`${CHECK ? 'check' : 'fit'}: ${N} missions a cell from seed index ${K0}; turn-based win % -> real time at the file's table${CHECK ? '' : ' -> real time fitted'} (members lost %)`);
for (const t of HULLS) for (const tpl of [...new Set(cells.map(c => c.tpl))]) {
  const row = cells.map((c, i) => ({ c, i })).filter(x => x.c.t === t && x.c.tpl === tpl); if (!row.length) continue;
  console.log(`${H[t].padEnd(10)} ${tpl.padEnd(10)} ` + row.map(({ c, i }) => { const g0 = before[i].win - tb[i].win, g1 = after[i].win - tb[i].win; sq0 += g0 * g0; sq1 += g1 * g1; if (Math.abs(g0) >= 8) big0++; if (Math.abs(g1) >= 8) big1++; return `${c.d}* ${tb[i].win.toFixed(0).padStart(3)} -> ${before[i].win.toFixed(0).padStart(3)}${CHECK ? '' : ` -> ${after[i].win.toFixed(0).padStart(3)}`} (${tb[i].lost.toFixed(0)}/${before[i].lost.toFixed(0)}${CHECK ? '' : '/' + after[i].lost.toFixed(0)}) [${CHECK ? MS.rtFoePct(t, tpl, c.d) : c.m}]`; }).join('   '));
}
console.log(`rms gap in win %: ${Math.sqrt(sq0 / cells.length).toFixed(1)}${CHECK ? '' : ' -> ' + Math.sqrt(sq1 / cells.length).toFixed(1)}; cells 8 points or more apart: ${big0}${CHECK ? '' : ' -> ' + big1} of ${cells.length}`);
if (!CHECK) {
  console.log('export const RT_FOE_PCT = {');
  for (const tpl of Object.keys(table)) console.log(`  ${(tpl + ':').padEnd(11)}[${table[tpl].map(r => `[${r.join(', ')}]`).join(', ')}],`);
  console.log('};');
}
for (const wk of workers) wk.terminate();
process.exit(0);
