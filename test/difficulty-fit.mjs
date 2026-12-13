// Fits data/mapstats.js MAP_DIFF_PCT (map engine 9): for each flagship, theater and difficulty, the largest enemy
// strength at which the default Captain of test/difficulty-sim.mjs (half-upgraded ship, autoPick, default plan) still
// wins at least WIN[d] % of the single-stage missions of that theater and loses no more than LOST[d] % of the members
// sent. Bisection on a log scale with common random numbers (the same missions and seeds every step).
//   node test/difficulty-fit.mjs [missions per cell=60] [hulls=01234] [theaters=sgo] [steps=8]
//   node test/difficulty-fit.mjs [missions per cell] [hulls] T [steps]   fit MAP_TPL_PCT instead (see below)
//   SD_OVERRIDE='{"hulls":{"FLAGSHIP":{...}}}'  fit against other tables (e.g. flagship numbers)
// Prints the fitted MAP_DIFF_PCT rows.
import { Worker } from 'node:worker_threads';
import { cpus } from 'node:os';
import * as MS from '../js/data/mapstats.js';

const N = +process.argv[2] || 60, HULLS = String(process.argv[3] || '01234').split('').map(Number);
const THS = String(process.argv[4] || 'sgo').split('').map(c => ({ s: 'space', g: 'ground', o: 'objective' }[c]));
const STEPS = +process.argv[5] || 8;
const WIN = [0, 99.5, 96.5, 88.5, 69, 49], LOST = [0, 1.5, 6.5, 20, 999, 999];   // losses bind only up to 3 stars; 4 and 5 are fitted on wins
const TPL = { space: ['intercept', 'blockade'], ground: ['uprising'], objective: ['sweep'] };
const base = JSON.parse(process.env.SD_OVERRIDE || '{}');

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
// Template mode (theaters argument 'T'): fit MAP_TPL_PCT[tpl][tier] for the missions of more than one stage, so that their
// win rates summed over difficulty 3 to 5 meet the same targets (88.5 + 66 + 46), with MAP_DIFF_PCT as it is in the file.
if (THS.includes(undefined) && process.argv[4] === 'T') {
  const { TEMPLATES } = await import('../js/data/missions.js');
  const curT = JSON.parse(JSON.stringify(MS.MAP_TPL_PCT)), tc = [];
  for (const t of HULLS) for (const tpl of Object.keys(curT)) if (TEMPLATES.find(x => x.id === tpl).minTier <= t) tc.push({ t, tpl, lo: Math.log(20), hi: Math.log(300) });
  const DS = [3, 4, 5], TARGET = DS.reduce((a, d) => a + WIN[d], 0);
  for (let step = 0; step <= STEPS; step++) {
    for (const c of tc) { c.m = step === STEPS ? Math.round(Math.exp(c.lo)) : Math.round(Math.exp((c.lo + c.hi) / 2)); curT[c.tpl][c.t] = c.m; }
    const tables = { ...base, mapstats: { ...(base.mapstats || {}), MAP_TPL_PCT: curT } }, jobs = [];
    for (const c of tc) for (const d of DS) for (let k0 = 0; k0 < N; k0 += 10) jobs.push({ t: c.t, d, tpl: c.tpl, model: 'default', k0, k1: Math.min(N, k0 + 10), tables });
    const res = await runJobs(jobs);
    for (const c of tc) {
      const by = DS.map(d => { const rs = res.filter(r => r.t === c.t && r.tpl === c.tpl && r.d === d); return (rs.reduce((a, r) => a + r.s.win, 0) * 100) / Math.max(1, rs.reduce((a, r) => a + r.s.n, 0)); });
      c.wins = by; const sum = by.reduce((a, b) => a + b, 0);
      if (step < STEPS) { if (sum >= TARGET) c.lo = Math.log(c.m); else c.hi = Math.log(c.m); }
    }
    process.stderr.write(`step ${step} done\n`);
  }
  for (const c of tc) console.log(`tier ${c.t} ${c.tpl.padEnd(10)} ${c.m}   win 3-5*: ${c.wins.map(x => x.toFixed(0)).join('/')}`);
  console.log(JSON.stringify(curT));
  for (const wk of workers) wk.terminate();
  process.exit(0);
}
// Faction mode (theaters argument 'F'): fit MAP_FACTION_PCT[theater][faction][tier] on single-stage missions of each
// theater forced to each faction (Ground Assault: uprising, Objective: sweep, Space: intercept), so that each faction's win
// rates at difficulty 4 and 5 sum to the targets (69 + 49), with the other tables as they are in the file.
if (process.argv[4] === 'F') {
  const curF = JSON.parse(JSON.stringify(MS.MAP_FACTION_PCT)), fc = [], FT = { space: 'intercept', ground: 'uprising', objective: 'sweep' };
  for (const t of HULLS) for (const th of Object.keys(FT)) for (const f of ['rebels', 'pirates', 'planetary', 'droids']) fc.push({ t, th, f, lo: Math.log(25), hi: Math.log(400) });
  const DS = [4, 5], TARGET = DS.reduce((a, d) => a + WIN[d], 0);
  for (let step = 0; step <= STEPS; step++) {
    for (const c of fc) { c.m = step === STEPS ? Math.round(Math.exp(c.lo)) : Math.round(Math.exp((c.lo + c.hi) / 2)); curF[c.th][c.f][c.t] = c.m; }
    const tables = { ...base, mapstats: { ...(base.mapstats || {}), MAP_FACTION_PCT: curF } }, jobs = [];
    fc.forEach((c, ci) => { for (const d of DS) for (let k0 = 0; k0 < N; k0 += 10) jobs.push({ t: c.t, d, tpl: FT[c.th], faction: c.f, model: 'default', k0, k1: Math.min(N, k0 + 10), tables, ci }); });
    const res = await runJobs(jobs);
    fc.forEach((c, ci) => {
      const by = DS.map(d => { const rs = res.filter(r => r.ci === ci && r.d === d); return (rs.reduce((a, r) => a + r.s.win, 0) * 100) / Math.max(1, rs.reduce((a, r) => a + r.s.n, 0)); });
      c.wins = by;
      if (step < STEPS) { if (by[0] + by[1] >= TARGET) c.lo = Math.log(c.m); else c.hi = Math.log(c.m); }
    });
    process.stderr.write(`step ${step} done\n`);
  }
  for (const c of fc) console.log(`tier ${c.t} ${c.th.padEnd(9)} ${c.f.padEnd(9)} ${c.m}   win 4/5*: ${c.wins.map(x => x.toFixed(0)).join('/')}`);
  console.log(JSON.stringify(curF));
  for (const wk of workers) wk.terminate();
  process.exit(0);
}
// The tables for one try: MAP_DIFF_PCT with every cell set from cur (only the theater/tier rows being fitted change).
const cur = JSON.parse(JSON.stringify(MS.MAP_DIFF_PCT));
const cells = [];
for (const t of HULLS) for (const th of THS) for (let d = 1; d <= 5; d++) cells.push({ t, th, d, lo: Math.log(10), hi: Math.log(900) });
for (let step = 0; step <= STEPS; step++) {
  for (const c of cells) { c.m = step === STEPS ? Math.round(Math.exp(c.lo)) : Math.round(Math.exp((c.lo + c.hi) / 2)); cur[c.th][c.t][c.d - 1] = c.m; }
  const tables = { ...base, mapstats: { ...(base.mapstats || {}), MAP_DIFF_PCT: cur } };
  const jobs = [];
  for (const c of cells) for (const tpl of TPL[c.th]) {
    const n = Math.ceil(N / TPL[c.th].length);
    for (let k0 = 0; k0 < n; k0 += 10) jobs.push({ t: c.t, d: c.d, tpl, model: 'default', k0, k1: Math.min(n, k0 + 10), tables, cell: cells.indexOf(c) });
  }
  const res = await runJobs(jobs);
  const agg = cells.map(() => ({ n: 0, win: 0, dead: 0, sent: 0 }));
  for (const r of res) {
    const c = cells.findIndex(x => x.t === r.t && x.d === r.d && TPL[x.th].includes(r.tpl)), a = agg[c];
    a.n += r.s.n; a.win += r.s.win; a.dead += r.s.dead; a.sent += r.s.sent;
  }
  cells.forEach((c, i) => {
    const a = agg[i], win = (a.win * 100) / a.n, lost = (a.dead * 100) / Math.max(1, a.sent);
    c.win = win; c.lost = lost;
    if (step < STEPS) { if (win >= WIN[c.d] && lost <= LOST[c.d]) c.lo = Math.log(c.m); else c.hi = Math.log(c.m); }
  });
  process.stderr.write(`step ${step} done\n`);
}
for (const t of HULLS) for (const th of THS) {
  const row = cells.filter(c => c.t === t && c.th === th);
  console.log(`tier ${t} ${th.padEnd(9)} [${row.map(c => c.m).join(', ')}]   win ${row.map(c => c.win.toFixed(0)).join('/')}  lost ${row.map(c => c.lost.toFixed(1)).join('/')}`);
}
console.log(JSON.stringify(cur));
for (const wk of workers) wk.terminate();
