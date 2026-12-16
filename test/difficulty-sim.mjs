// What each difficulty means on the map (engine 9), per hull and mission kind, for two simulated Captains:
//   default  the Quartermaster's pick (rules.js autoPick), default stances and orders, automatic placement, fight to the last
//   skilled  a careful Captain: for each mission, a greedy search over a small grid of real choices, each scored on
//            TRAIN private seeds (win first, then the share of the force lost for good), and the best plan found is then
//            fought on the mission's own seed (the same seed the default Captain gets). The grid, in this order, keeping
//            whatever helps:
//              base     launch order strongest squadrons first (autoPick's score), everything else default
//              support  none / Extra munitions / Medevac / ISB intercepts (+ Ordnance resupply with a Ground Assault)
//              doctrine by the book / shock / methodical
//              fire     hold lanes / focus / kill the big guns
//              orbital  spread / concentrate / walking barrage (with a Ground Assault)
//              stances  default / long-range units (range 5+) on overwatch / infantry escort the walkers / both
//              flagship hold / advance (with a Space Battle)
//              retreat  fight to the last / withdraw at heavy losses
// Ships are half-upgraded with every berth filled (test/fixtures.mjs stock), as in test/tier-sim.mjs. No officers,
// no Covert Operations. Every number goes through rules.js runMission, so losses, wiped units and the flagship's fate
// are the game's own.
//   node test/difficulty-sim.mjs [missions per cell=40] [hulls=01234] [models=ds] [diffs=12345] [json out]
//   SD_TPL=intercept,blockade  only these mission kinds;  SD_FACTIONS=1  also print win % by faction
//   SD_OVERRIDE='{"mapstats":{"MAP_FOE_PCT":{"space":[...]}},"hulls":{"FLAGSHIP":{...}}}'   try other tables (objects only)
//   SD_CAMPAIGN=20  campaigns instead of single missions: [missions per cell] becomes campaigns per cell, each that many
//                   missions in a row at one difficulty, the mission kind drawn as the board offers them (any kind the hull
//                   gets). The flagship's hull (hullPct) and repair carry from mission to mission as in the game (rules.js
//                   flagshipAfter: crippled -> 25% and under repair; every other mission patches hullRepairPct). The force is
//                   restocked before every mission and the systems stay half-upgraded (as if lost levels were bought back).
//                   The skilled Captain also counts a crippled flagship against a plan (-400) and, with her hull under 50% or
//                   under repair, takes a mission without a Space Battle from the board instead of one with.
//   SD_RT=1  Real Time Combat (docs/MAP-COMBAT.md section 15): the same missions, plans and seeds fought in real time
//   SD_TRACKS='{"shields":0,"pd":0}'  set these systems (a number, or "max") instead of half
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { cpus } from 'node:os';
import { writeFileSync } from 'node:fs';

const TRAIN = 3;

if (isMainThread) {
  const N = +process.argv[2] || 40, HULLS_ARG = String(process.argv[3] || '01234').split('').map(Number);
  const MODELS = String(process.argv[4] || 'ds').split('').map(c => (c === 's' ? 'skilled' : 'default'));
  const DIFFS = String(process.argv[5] || '12345').split('').map(Number), OUT = process.argv[6] || '';
  const { TEMPLATES } = await import('../js/data/missions.js');
  const { HULLS } = await import('../js/data/hulls.js');
  const jobs = [];
  // Skilled jobs first (slowest), big hulls first.
  for (const model of MODELS.slice().sort((a, b) => (a === 'skilled' ? -1 : 1))) for (const t of HULLS_ARG.slice().sort((a, b) => b - a)) for (const d of DIFFS)
    for (const tp of TEMPLATES.filter(x => x.minTier <= t && !x.heroOnly && (!process.env.SD_TPL || process.env.SD_TPL.split(',').includes(x.id)))) {
      // Split each cell into chunks so the pool stays busy.
      if (process.env.SD_CAMPAIGN) continue;
      const CH = model === 'skilled' ? 5 : 20;
      for (let k0 = 0; k0 < N; k0 += CH) jobs.push({ t, d, tpl: tp.id, model, k0, k1: Math.min(N, k0 + CH) });
    }
  if (process.env.SD_CAMPAIGN) for (const model of MODELS.slice().sort((a, b) => (a === 'skilled' ? -1 : 1))) for (const t of HULLS_ARG.slice().sort((a, b) => b - a)) for (const d of DIFFS)
    for (let k = 0; k < N; k++) jobs.push({ t, d, tpl: 'campaign', model, k0: k, k1: k + 1, campaign: +process.env.SD_CAMPAIGN });
  const W = Math.min(jobs.length, Math.max(1, cpus().length - 2)), res = [];
  let next = 0, done = 0;
  const t0 = Date.now();
  await new Promise((resolve, reject) => {
    for (let w = 0; w < W; w++) {
      const wk = new Worker(new URL(import.meta.url), { workerData: { override: process.env.SD_OVERRIDE || '' } });
      const feed = () => { if (next < jobs.length) wk.postMessage(jobs[next++]); else wk.postMessage(null); };
      wk.on('message', (m) => { res.push(m); done++; if (done === jobs.length) resolve(); feed(); });
      wk.on('error', reject);
      feed();
    }
  });
  // Merge chunks into cells.
  const cells = {};
  for (const r of res) {
    const key = `${r.model}|${r.t}|${r.d}|${r.tpl}`, c = cells[key] || (cells[key] = { model: r.model, t: r.t, d: r.d, tpl: r.tpl });
    for (const [k, v] of Object.entries(r.s)) c[k] = (c[k] || 0) + v;
  }
  const list = Object.values(cells);
  if (OUT) writeFileSync(OUT, JSON.stringify(list));
  const sum = (rows) => rows.reduce((a, c) => { for (const [k, v] of Object.entries(c)) if (typeof v === 'number' && !['t', 'd'].includes(k)) a[k] = (a[k] || 0) + v; return a; }, {});
  const pc = (a, b) => (b ? Math.round((a * 100) / b) : NaN);
  if (process.env.SD_CAMPAIGN) {
    console.log(`\n=== campaigns of ${process.env.SD_CAMPAIGN} missions${process.env.SD_TRACKS ? ', systems ' + process.env.SD_TRACKS : ''}: flagship crippled % of space missions fought (n) / hull entering them (mean, % entering under 50) / under repair % / space missions skipped / hull lost per battle (mean % of full, % of battles losing 20+)`);
    for (const model of MODELS) { console.log(model); for (const t of HULLS_ARG) console.log(`  ${HULLS[t].short.padEnd(10)}` + DIFFS.map(d => { const x = sum(list.filter(c => c.model === model && c.t === t && c.d === d)); return ` ${d}* ${(x.crippled * 100 / Math.max(1, x.flagFought)).toFixed(1).padStart(4)} (${x.flagFought}) ${Math.round(x.hullIn / Math.max(1, x.flagFought))}/${Math.round(x.lowIn * 100 / Math.max(1, x.flagFought))}% r${Math.round(x.underIn * 100 / Math.max(1, x.flagFought))}${x.skipped ? ' s' + x.skipped : ''} d${((x.flagDmg || 0) / Math.max(1, x.flagFought)).toFixed(1)}/${Math.round((x.flagDmg20 || 0) * 100 / Math.max(1, x.flagFought))}`; }).join(' |')); }
  }
  const fmt = (s) => `${String(pc(s.win, s.n)).padStart(3)}% ${(s.dead * 100 / Math.max(1, s.sent)).toFixed(1).padStart(5)}% ${(s.destroyed / s.n).toFixed(2).padStart(5)} ${s.flagFought ? (s.crippled * 100 / s.flagFought).toFixed(1).padStart(5) : '    -'}`;
  for (const model of MODELS) {
    console.log(`\n=== ${model}: win % / members lost for good % / units destroyed per mission / flagship crippled % of its space battles`);
    for (const t of HULLS_ARG) {
      console.log(`${HULLS[t].short}`);
      for (const d of DIFFS) {
        const rows = list.filter(c => c.model === model && c.t === t && c.d === d), all = sum(rows);
        const kinds = rows.map(c => `${c.tpl.slice(0, 5)} ${String(pc(c.win, c.n)).padStart(3)}`).join(' ');
        console.log(`  ${d}* ${fmt(all)}   | ${kinds}`);
      }
    }
  }
  for (const model of MODELS) {
    console.log(`\n=== ${model}: by arm, members lost % (units destroyed per mission); stages won % by theater`);
    for (const t of HULLS_ARG) for (const d of DIFFS) {
      const x = sum(list.filter(c => c.model === model && c.t === t && c.d === d));
      const arms = ['infantry', 'fighter', 'armor'].filter(a => x['sent_' + a]).map(a => `${a.slice(0, 3)} ${(100 * (x['dead_' + a] || 0) / x['sent_' + a]).toFixed(0).padStart(2)}% (${((x['destr_' + a] || 0) / x.n).toFixed(2)})`).join('  ');
      const ths = ['space', 'ground', 'objective'].filter(k => x['st_' + k]).map(k => `${k.slice(0, 3)} ${pc(x['sw_' + k], x['st_' + k])}%`).join(' ');
      console.log(`  ${HULLS[t].short.padEnd(10)} ${d}*  ${arms.padEnd(52)} ${ths}`);
    }
  }
  if (process.env.SD_FACTIONS) for (const model of MODELS) {
    console.log(`\n=== ${model}: win % by faction and mission kind`);
    for (const t of HULLS_ARG) for (const d of DIFFS) {
      const rows = list.filter(c => c.model === model && c.t === t && c.d === d);
      console.log(`  ${HULLS[t].short.padEnd(10)} ${d}*  ` + rows.map(c => c.tpl.slice(0, 5) + ' ' + ['rebels', 'pirates', 'planetary', 'droids'].filter(f => c['fn_' + f]).map(f => `${f.slice(0, 3)} ${pc(c['fw_' + f], c['fn_' + f])}`).join(' ')).join(' | '));
    }
  }
  // Turns, fleeing, speed (default model).
  console.log('\n=== default model: turns per stage, enemies fleeing (space missions), ms per mission');
  for (const t of HULLS_ARG) {
    const rows = list.filter(c => c.model === 'default' && c.t === t), s = sum(rows);
    if (!s.n) continue;
    const byD = DIFFS.map(d => { const x = sum(rows.filter(c => c.d === d)); return `${d}*: ${pc(x.fledMissions, x.spaceMissions)}% fled ${x.spacePtsAll ? (x.fledPts * 100 / x.spacePtsAll).toFixed(0) : 0}%`; }).join('  ');
    console.log(`${HULLS[t].short.padEnd(10)} ${(s.turns / s.stages).toFixed(1)} turns/stage  ${(s.ms / s.battles).toFixed(2)} ms/battle   ${byD}`);
  }
  console.log(`\n${jobs.length} jobs on ${W} workers, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  process.exit(0);
} else {
  // ---------------- worker ----------------
  let s = 1;
  const reseed = (k) => { s = (k * 2654435761 + 12345) >>> 0 || 1; };
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues(u) { for (let i = 0; i < u.length; i++) { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; u[i] = s; } return u; } } });
  const R = await import('../js/game/rules.js');
  if (process.env.SD_RT) R.SIM.realtime = true;      // SD_RT=1: fight every battle in real time (map engine 11), same missions and seeds
  const H = await import('../js/data/hulls.js');
  const MS = await import('../js/data/mapstats.js');
  const EC = await import('../js/data/economy.js');
  const { genMission } = await import('../js/game/missiongen.js');
  const TPLS = await import('../js/data/missions.js');
  const { stock } = await import('./fixtures.mjs');
  const { UNIT_BY_ID } = await import('../js/data/units.js');
  const { VET_ATK, vetOf } = await import('../js/data/combat.js');
  const mods = { mapstats: MS, hulls: H, economy: EC };
  const into = (dst, src) => { for (const [k, v] of Object.entries(src)) { if (v && typeof v === 'object' && !Array.isArray(v) && dst[k] && typeof dst[k] === 'object') into(dst[k], v); else if (Array.isArray(v) && Array.isArray(dst[k])) { dst[k].length = 0; dst[k].push(...JSON.parse(JSON.stringify(v))); } else dst[k] = v; } };
  const apply = (o) => { for (const [m, tables] of Object.entries(o)) for (const [name, val] of Object.entries(tables)) into(mods[m][name], val); };
  if (workerData.override) apply(JSON.parse(workerData.override));
  const NOW = 1_800_000_000_000;
  const TR = process.env.SD_TRACKS ? JSON.parse(process.env.SD_TRACKS) : {};
  function fresh(t, seed) {
    const g = R.newGame(NOW, 'Sim');
    g.credits = 1e9; g.ship.hull = H.HULLS[t].id;
    for (const k of H.TRACKS) g.ship.tracks[k.id] = k.id in TR ? (TR[k.id] === 'max' ? H.trackMaxOf(g.ship.hull, k.id) : TR[k.id]) : Math.ceil(H.trackMaxOf(g.ship.hull, k.id) / 2);
    stock(g, { seed });
    return g;
  }
  const strength = (g, u) => { const d = UNIT_BY_ID[u.type]; return (R.active(u, NOW) * d.cost * (100 + VET_ATK * vetOf(R.unitXp(u, NOW)))) / d.size; };
  const lostShare = (r) => { const sent = r.input.force.reduce((a, f) => a + f.alive, 0); return (r.report.losses.reduce((a, l) => a + l.dead, 0) * 100) / Math.max(1, sent); };
  let CRIP_PEN = 0;                                        // campaigns: a crippled flagship counts against a plan
  const scoreOf = (r) => (r.report.result === 'win' ? 1000 : 0) - lostShare(r) - (r.battle.flagship && r.battle.flagship.crippled ? CRIP_PEN : 0);
  function skilledPlan(g, offer, k) {
    const units = R.autoPick(g, offer, NOW), th = offer.stages.map(st => st.theater);
    const picked = units.map(uid => R.unitById(g, uid));
    const ftr = picked.filter(u => UNIT_BY_ID[u.type].arm === 'fighter').sort((a, b) => strength(g, b) - strength(g, a)).map(u => u.uid);
    const hasGround = th.includes('ground'), hasSpace = th.includes('space');
    const longRange = picked.filter(u => { const d = UNIT_BY_ID[u.type]; return d.arm !== 'fighter' && MS.mapStat(d).range >= 5 && MS.mapStat(d).move > 0; });
    const walkers = picked.filter(u => ['at_st', 'at_dp', 'at_at'].includes(u.type)), inf = picked.filter(u => UNIT_BY_ID[u.type].arm === 'infantry');
    const stanceSet = (which) => {
      const st = {}, es = {};
      if (which === 'overwatch' || which === 'both') for (const u of longRange) st[u.uid] = 'overwatch';
      if ((which === 'escort' || which === 'both') && walkers.length) inf.forEach((u, i) => { if (st[u.uid]) return; st[u.uid] = 'escort'; es[u.uid] = walkers[i % walkers.length].uid; });
      return { st, es };
    };
    const build = (c) => {
      const { st, es } = stanceSet(c.stances);
      if (c.flagship === 'advance') st.flagship = 'advance';
      return { mission: offer.id, units, solo: [], retreat: c.retreat, orders: { doctrine: c.doctrine, fire: c.fire, orbital: c.orbital, support: c.support }, stance: st, escort: es, launch: th.map(x => (x === 'space' ? ftr : [])) };
    };
    const evalPlan = (c) => {
      let sc = 0;
      for (let j = 0; j < TRAIN; j++) { reseed(k * 7919 + 104729 * (j + 1)); const r = R.runMission(structuredClone(g), build(c), NOW, { map: true }); sc += scoreOf(r); }
      return sc;
    };
    let best = { support: 'none', doctrine: 'standard', fire: 'line', orbital: 'spread', stances: 'default', flagship: 'hold', retreat: 'never' }, bs = evalPlan(best);
    const dims = [
      ['support', ['stims', 'medevac', 'intel', ...(hasGround ? ['ordnance'] : [])]],
      ['doctrine', ['shock', 'methodical']],
      ['fire', ['focus', 'heavy']],
      ...(hasGround ? [['orbital', ['concentrate', 'barrage']]] : []),
      ['stances', [...(longRange.length ? ['overwatch'] : []), ...(walkers.length && inf.length ? ['escort'] : []), ...(longRange.length && walkers.length && inf.length ? ['both'] : [])]],
      ...(hasSpace ? [['flagship', ['advance']]] : []),
      ['retreat', ['heavy']],
    ];
    for (const [dim, alts] of dims) for (const v of alts) { const c = { ...best, [dim]: v }, sc = evalPlan(c); if (sc > bs) { best = c; bs = sc; } }
    return build(best);
  }
  parentPort.on('message', (job) => {
    if (!job) { process.exit(0); }
    if (job.tables) apply(job.tables);                     // test/difficulty-fit.mjs: the tables to try for this job
    if (job.rt !== undefined) R.SIM.realtime = !!job.rt;   // test/realtime-fit.mjs: this job in real time, or turn-based
    if (job.campaign) return campaign(job);
    const S = { n: 0, win: 0, dead: 0, sent: 0, destroyed: 0, wiped: 0, withdrawn: 0, spaceMissions: 0, flagFought: 0, crippled: 0, fledMissions: 0, fledPts: 0, spacePtsAll: 0, stages: 0, turns: 0, ms: 0, battles: 0 };
    for (let k = job.k0; k < job.k1; k++) {
      const seed = 100000 * (job.t + 1) + 1000 * job.d + 37 * k + job.tpl.length * 7 + job.tpl.charCodeAt(0);
      const g = fresh(job.t, seed);
      const m = genMission(seed, { tier: job.t, heroes: false, diff: job.d, tpl: job.tpl, scale: R.foeScale(g.ship), ...(job.faction ? { faction: job.faction } : {}) });
      const offer = { id: 'm' + seed, ...m };
      g.board.offers.push(offer);
      const plan = job.model === 'skilled' ? skilledPlan(g, offer, seed) : { mission: offer.id, units: R.autoPick(g, offer, NOW), solo: [], retreat: 'never' };
      reseed(seed * 31 + 17);
      const t0 = performance.now();
      const r = R.runMission(g, plan, NOW, { map: true });
      S.ms += performance.now() - t0; S.battles++;
      tally(S, m, r);
    }
    parentPort.postMessage({ model: job.model, t: job.t, d: job.d, tpl: job.tpl, ci: job.ci, s: S });
  });
  const newS = () => ({ n: 0, win: 0, dead: 0, sent: 0, destroyed: 0, wiped: 0, withdrawn: 0, spaceMissions: 0, flagFought: 0, crippled: 0, fledMissions: 0, fledPts: 0, spacePtsAll: 0, stages: 0, turns: 0, ms: 0, battles: 0, hullIn: 0, lowIn: 0, underIn: 0, skipped: 0 });
  function campaign(job) {
    const S = newS(), { TEMPLATES } = TPLS;
    const kinds = TEMPLATES.filter(x => x.minTier <= job.t && !x.heroOnly);
    const W = kinds.reduce((a, x) => a + x.w, 0), draw = (avoidSpace) => {   // as the board deals them (missiongen weights)
      const pool = avoidSpace ? kinds.filter(x => !x.stages.includes('space')) : kinds, tot = avoidSpace ? pool.reduce((a, x) => a + x.w, 0) : W;
      let v = Math.random() * tot; for (const x of pool) { v -= x.w; if (v < 0) return x.id; } return pool[0].id;
    };
    let hullPct = 100, repair = 0;
    CRIP_PEN = 400;
    for (let k = 0; k < job.campaign; k++) {
      const seed = 7000000 + 100000 * job.t + 10000 * job.d + 211 * job.k0 + k;
      reseed(seed);
      let tp = draw(false);
      const g = fresh(job.t, seed);
      g.ship.hullPct = hullPct; g.ship.repair = repair;
      let m = genMission(seed, { tier: job.t, heroes: false, diff: job.d, tpl: tp, scale: R.foeScale(g.ship) });
      if (job.model === 'skilled' && (hullPct < 50 || repair > 0) && m.stages.some(st => st.theater === 'space')) {
        tp = draw(true); m = genMission(seed + 1000003, { tier: job.t, heroes: false, diff: job.d, tpl: tp, scale: R.foeScale(g.ship) }); S.skipped++;
      }
      const offer = { id: 'm' + seed, ...m };
      g.board.offers.push(offer);
      const plan = job.model === 'skilled' ? skilledPlan(g, offer, seed) : { mission: offer.id, units: R.autoPick(g, offer, NOW), solo: [], retreat: 'never' };
      reseed(seed * 31 + 17);
      const t0 = performance.now();
      const r = R.runMission(g, plan, NOW, { map: true });
      S.ms += performance.now() - t0; S.battles++;
      if (r.battle.flagship) { S.hullIn += hullPct; S.lowIn += hullPct < 50 ? 1 : 0; S.underIn += repair > 0 ? 1 : 0; }
      tally(S, m, r);
      hullPct = g.ship.hullPct; repair = g.ship.repair;
    }
    parentPort.postMessage({ model: job.model, t: job.t, d: job.d, tpl: 'campaign', s: S });
  }
  function tally(S, m, r) {
      S['fn_' + m.faction] = (S['fn_' + m.faction] || 0) + 1; S['fw_' + m.faction] = (S['fw_' + m.faction] || 0) + (r.report.result === 'win' ? 1 : 0);
      S.n++; S.win += r.report.result === 'win'; S.withdrawn += r.report.result === 'withdrawn';
      S.dead += r.report.losses.reduce((a, l) => a + l.dead, 0); S.sent += r.input.force.reduce((a, f) => a + f.alive, 0);
      S.destroyed += r.report.losses.filter(l => l.destroyed).length; S.wiped += r.report.losses.filter(l => l.wiped).length;
      const space = m.stages.some(st => st.theater === 'space');
      if (space) {
        S.spaceMissions++;
        if (r.battle.flagship) { const f = r.battle.flagship, dm = Math.round(((f.start - f.left) * 100) / f.max); S.flagFought++; S.crippled += f.crippled ? 1 : 0; S.flagDmg = (S.flagDmg || 0) + dm; S.flagDmg20 = (S.flagDmg20 || 0) + (dm >= 20 ? 1 : 0); }
        if (r.battle.fledPct) S.fledMissions++;
        // fled share: the battle's fledPct (threat points that fled over those of every space battle fought), averaged over space missions
        S.fledPts += (r.battle.fledPct | 0); S.spacePtsAll += 100;
      }
      for (const e of r.battle.events) { if (e.t === 'stage') S.stages++; else if (e.t === 'turn') S.turns++; }
      for (const f of r.input.force) { const a = UNIT_BY_ID[f.type].arm; S['sent_' + a] = (S['sent_' + a] || 0) + f.alive; }
      for (const l of r.report.losses) { const a = UNIT_BY_ID[l.type].arm; S['dead_' + a] = (S['dead_' + a] || 0) + l.dead; S['destr_' + a] = (S['destr_' + a] || 0) + (l.destroyed ? 1 : 0); }
      r.battle.stages.forEach(st => { S['st_' + st.theater] = (S['st_' + st.theater] || 0) + 1; S['sw_' + st.theater] = (S['sw_' + st.theater] || 0) + (st.result === 'won' ? 1 : 0); });
  }
}
