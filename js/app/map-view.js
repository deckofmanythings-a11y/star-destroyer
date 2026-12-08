// Tactical playback of a map battle (engine/battle-map.js): a fixed top-down view of the whole
// field, every move and shot shown in order. This is the plain view; the cinematic camera
// (docs/MAP-COMBAT.md, section 7) will sit on top of the same log later.
// battle-view.js owns the screen, the report and the after-action; this file only plays the log.
import { el, esc } from './ui.js';
import { UNIT_BY_ID } from '../data/units.js';
import { ENEMY_BY_ID, FACTIONS } from '../data/enemies.js';
import { HERO_BY_ID, heroUnitDef } from '../data/heroes.js';
import { THEATERS, ENV_PENALTY_PCT, ENV_THEATERS } from '../data/combat.js';
import { ENVIRONMENTS } from '../data/missions.js';
import { MAP_BY_ID } from '../data/maps.js';
import { mapStat } from '../data/mapstats.js';
import { envTag } from './parts.js';
import { fit, cellFor, drawTerrain, drawUnit, drawTracer, drawBlast, drawFloat, ARM_COLOR } from './map-draw.js';

const SUP = { air: 'Strafing run', orb: 'Orbital bombardment', strafe: 'Enemy strafing run', close: 'Danger close', barrage: 'Walking barrage' };
const STAGE_R = { won: ['Won', 'good'], lost: ['Lost', 'bad'], withdrawn: ['Withdrawn', 'warn'] };
// Base delays (ms at 1x).
const T = { stage: 1700, turn: 260, step: 150, turnTo: 320, shot: 430, sup: 900, reveal: 380, arrive: 320, hold: 500, withdraw: 1500, stall: 1500, stageEnd: 1700 };
const FLAGS = [[1, 'flank'], [2, 'rear'], [4, 'into cover'], [8, 'from high ground'], [16, 'point blank'], [32, 'overwatch']];
class Stop extends Error {}

// Plays c.sim.events into `panel`. Resolves true when it ran to the end, false when stopped (c.stop set).
export function playMapBattle(panel, c) {
  const rep = c.report, inp = rep.input, total = inp.stages.length;
  const env = ENVIRONMENTS[inp.env] || ENVIRONMENTS.temperate;
  const wrap = el(`<div class="bv">
    <div class="bv-top spread"><div><div class="kicker">${esc(inp.mission.name)} · ${esc(inp.mission.planet)}</div>
      <div class="small"><span class="fac" style="--c:${FACTIONS[inp.mission.faction]?.color || '#888'}">${esc(FACTIONS[inp.mission.faction]?.name || '')}</span> <span class="dim">· tactical view</span></div></div>
      <div class="row ctl"><button id="pp">Pause</button>
        <span class="seg">${[1, 2, 4].map(s => `<button data-sp="${s}" class="${s === c.speed ? 'on' : ''}">${s}x</button>`).join('')}</span>
        <button id="skip">Skip to result</button></div></div>
    <div class="bv-main">
      <div class="arena maparena">
        <div class="hud spread"><span id="stg" class="lbl"></span><span id="rnd" class="lbl"></span></div>
        <div class="mapwrap"><canvas id="cv"></canvas></div>
        <div class="maplegend small dim"><span><i class="lg c"></i>cover</span><span><i class="lg h"></i>high ground</span><span><i class="lg r"></i>rough</span><span><i class="lg o"></i>objective</span><span id="sup"></span></div>
        <div class="titlecard" id="tc" hidden></div>
      </div>
      <div class="log card" id="log"></div>
    </div>
  </div>`);
  panel.append(wrap);
  const $ = (id) => wrap.querySelector('#' + id);
  const logEl = $('log'), canvas = $('cv');
  const log = (html, cls = '') => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; logEl.append(d); logEl.scrollTop = logEl.scrollHeight; };
  $('pp').onclick = () => { c.paused = !c.paused; $('pp').textContent = c.paused ? 'Play' : 'Pause'; };
  wrap.querySelectorAll('[data-sp]').forEach(b => { b.onclick = () => { c.speed = +b.dataset.sp; wrap.querySelectorAll('[data-sp]').forEach(x => x.classList.toggle('on', x === b)); }; });
  $('skip').onclick = () => { c.stop = 'skip'; };

  // ---- the model the canvas shows
  const ours = inp.force.map((f, idx) => {
    const def = f.solo ? heroUnitDef(HERO_BY_ID[f.solo]) : UNIT_BY_ID[f.type];
    const ms = mapStat(def, f.solo ? HERO_BY_ID[f.solo] : null);
    return { side: 'p', idx, name: f.solo ? HERO_BY_ID[f.solo].name : f.name, short: f.solo ? HERO_BY_ID[f.solo].name.split(' ').pop().slice(0, 5).toUpperCase() : def.short, color: ARM_COLOR[def.arm] || '#e6ecf2',
      big: !!ms.big, size: def.size, mhp: def.mhp, alive: Math.max(0, Math.min(def.size, f.alive | 0)), dmg: 0, x: 0, y: 0, f: 0, on: false, hid: false, flash: 0, hit: 0 };
  });
  let foes = [], rows = null, theater = 'ground', stageW = 10, stageH = 6;
  const unitOf = (s, i) => (s === 'p' ? ours[i] : foes[i]);
  const nameOf = (s, i) => `<b class="${s === 'p' ? 'us' : 'them'}">${esc(unitOf(s, i).name)}</b>`;
  const hpOf = (u) => (u.alive <= 0 ? 0 : Math.max(0, Math.floor(((u.alive * u.mhp - u.dmg) * 100) / (u.size * u.mhp))));
  const applyHit = (u, dmg, alive) => { u.dmg += dmg; while (u.alive > 0 && u.dmg >= u.mhp) { u.alive--; u.dmg -= u.mhp; } u.alive = alive; if (u.alive <= 0) u.dmg = 0; u.hit = 1; };
  const fx = [];                                    // { kind, t0, dur, ... } in playback time
  let clock = 0, last = performance.now(), alive = true;

  // Playback time advances from whoever asks first, so it keeps running when the tab is not being drawn.
  const advance = () => { const n = performance.now(), dt = c.paused ? 0 : Math.min(200, n - last) * c.speed; last = n; clock += dt; return dt; };
  function frame() {
    if (!alive || !canvas.isConnected) { alive = false; return; }
    const dt = advance();
    if (rows) {
      const m = fit(canvas, stageW, stageH, cellFor(canvas.parentElement.clientWidth, stageW, theater), theater);
      drawTerrain(m, rows, theater);
      for (const f of fx) if (f.kind === 'blast') drawBlast(m, f.tiles, Math.min(1, (clock - f.t0) / f.dur), f.color);
      const all = foes.concat(ours).filter(u => u.on);
      for (const u of all) {
        u.flash = Math.max(0, u.flash - dt / 260); u.hit = Math.max(0, u.hit - dt / 420);
        drawUnit(m, { ...u, hp: hpOf(u), dead: u.alive <= 0 && u.hit <= 0 });
      }
      for (const f of fx) {
        const k = Math.min(1, (clock - f.t0) / f.dur);
        if (f.kind === 'tracer') drawTracer(m, f.a, f.b, k, f.color);
        else if (f.kind === 'float') drawFloat(m, f.at, f.text, k, f.color);
      }
      for (let n = fx.length - 1; n >= 0; n--) if (clock - fx[n].t0 >= fx[n].dur) fx.splice(n, 1);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Wait `ms` of playback time, calling step(k) each frame with progress 0..1.
  const wait = (ms, step) => new Promise((res, rej) => {
    const t0 = clock;
    const tick = () => {
      if (c.stop) return rej(new Stop());
      advance();
      const k = ms <= 0 ? 1 : Math.min(1, (clock - t0) / ms);
      if (step) step(k);
      if (k >= 1) return res();
      setTimeout(tick, 16);
    };
    tick();
  });
  async function banner(text, cls, ms) {
    const tc = $('tc'); tc.className = 'titlecard ' + cls; tc.innerHTML = text; tc.hidden = false;
    try { await wait(ms); } finally { tc.hidden = true; }
  }
  const float = (u, text, color) => fx.push({ kind: 'float', t0: clock, dur: 900, at: [u.x, u.y], text, color });
  const hitLine = (ts, h) => `${nameOf(ts, h.u)} ${h.dmg}${h.down ? ` · ${h.down} down` : ''}${h.alive <= 0 ? ` · <b>${ts === 'p' ? 'lost' : 'destroyed'}</b>` : ''}`;

  async function play() {
    for (const e of c.sim.events) {
      if (e.t === 'stage') {
        const th = THEATERS[e.theater], map = MAP_BY_ID[e.map];
        rows = e.flip ? map.rows.slice().reverse() : map.rows; theater = e.theater; stageW = e.w; stageH = e.h; fx.length = 0;
        for (const u of ours) u.on = false;
        for (const x of e.p) Object.assign(ours[x.u], { x: x.c, y: x.r, f: x.f, on: true, hid: !!x.hid });
        foes = e.e.map((x, idx) => { const d = ENEMY_BY_ID[x.type], ms = mapStat(d, null); return { side: 'e', idx, name: d.name, short: d.short, color: FACTIONS[d.faction].color, big: !!ms.big, size: d.size, mhp: d.mhp, alive: x.alive, dmg: 0, x: x.c, y: x.r, f: x.f, on: !e.res.e.includes(idx), hid: !!x.hid, flash: 0, hit: 0 }; });
        const envHere = env.kit && ENV_THEATERS.includes(e.theater) ? env : null;
        $('stg').textContent = `Stage ${e.i + 1}/${total} · ${th.name} · ${map.name}${envHere ? ` · ${envHere.name}` : ''}`; $('rnd').textContent = ''; $('sup').textContent = '';
        log(`<span class="lbl">Stage ${e.i + 1} · ${esc(th.name)} · ${esc(map.name)}</span>${envHere ? ` ${envTag(inp.env)}` : ''}`, 'stagehead');
        if (e.pen.length) log(`<span class="warn">${e.pen.map(i => esc(ours[i].name)).join(', ')}: no ${esc(env.kit)} kit, ${ENV_PENALTY_PCT}% attack.</span>`);
        if (e.res.p.length) log(`In reserve: ${e.res.p.map(i => esc(ours[i].name)).join(', ')}.`, 'dim');
        await banner(`<div class="kicker">Stage ${e.i + 1} of ${total}</div><div class="tc-big">${esc(th.name)}</div><div>${esc(map.name)} · ${esc(inp.mission.planet)}${envHere ? ` · ${esc(envHere.name)}` : ''}</div>`, 'title', T.stage);
        if (!e.p.length && !e.res.p.length) log(`No unit of yours can fight in the ${esc(th.name)}.`, 'bad');
      } else if (e.t === 'turn') {
        $('rnd').textContent = `Turn ${e.n}`; $('sup').textContent = '';
        await wait(T.turn);
      } else if (e.t === 'arrive') {
        Object.assign(unitOf(e.s, e.u), { x: e.c, y: e.r, f: e.f, on: true });
        log(`${nameOf(e.s, e.u)} comes on from reserve.`, 'dim');
        await wait(T.arrive);
      } else if (e.t === 'move') {
        const u = unitOf(e.s, e.u);
        for (const [tc, tr] of e.path) {
          const x0 = u.x, y0 = u.y;
          if (!u.big) u.f = Math.abs(tc - x0) >= Math.abs(tr - y0) ? (tc >= x0 ? 0 : 2) : tr > y0 ? 1 : 3;
          await wait(T.step, (k) => { u.x = x0 + (tc - x0) * k; u.y = y0 + (tr - y0) * k; });
          u.x = tc; u.y = tr;
        }
        u.f = e.f;
      } else if (e.t === 'turnTo') {
        unitOf(e.s, e.u).f = e.f;
        log(`${nameOf(e.s, e.u)} turns.`, 'dim');
        await wait(T.turnTo);
      } else if (e.t === 'shot') {
        const ts = e.s === 'p' ? 'e' : 'p', a = unitOf(e.s, e.u), t = unitOf(ts, e.to);
        a.flash = 1;
        fx.push({ kind: 'tracer', t0: clock, dur: 360, a: [a.x, a.y], b: [t.x, t.y], color: e.s === 'p' ? '#7dffb0' : '#ff5468' });
        await wait(T.shot * 0.4);
        applyHit(t, e.dmg, e.alive);
        float(t, `-${e.dmg}${e.down ? ` ✕${e.down}` : ''}`, e.s === 'p' ? '#ffd27a' : '#ff8a98');
        const tags = FLAGS.filter(([bit]) => e.k & bit).map(([, w]) => w);
        log(`${nameOf(e.s, e.u)} → ${hitLine(ts, { u: e.to, dmg: e.dmg, down: e.down, alive: e.alive })}${tags.length ? ` <span class="dim">(${tags.join(', ')})</span>` : ''}`, e.s === 'p' ? 'by-us' : 'by-them');
        await wait(T.shot * 0.6);
      } else if (e.t === 'sup') {
        fx.push({ kind: 'blast', t0: clock, dur: 800, tiles: e.tiles, color: e.k === 'strafe' ? '#ff5468' : e.k === 'air' ? '#8fc7ff' : '#ffb347' });
        const by = e.k === 'air' ? ` by ${nameOf('p', e.u)}` : '';
        $('sup').innerHTML = `<span class="suplbl ${e.k}">${SUP[e.k]}</span>`;
        for (const h of e.hits) { const t = unitOf(h.s, h.u); applyHit(t, h.dmg, h.alive); float(t, `-${h.dmg}${h.down ? ` ✕${h.down}` : ''}`, '#ffb347'); }
        log(`<span class="suplbl ${e.k}">${SUP[e.k]}</span>${by}${e.hits.length ? ': ' + e.hits.map(h => hitLine(h.s, h)).join('; ') : ' hits nothing'}.`);
        await wait(T.sup);
      } else if (e.t === 'reveal') {
        const u = unitOf(e.s, e.u); u.hid = false; u.flash = 1;
        log(e.s === 'e' ? `${nameOf('e', e.u)} are spotted.` : `${nameOf('p', e.u)} break cover.`, 'dim');
        await wait(T.reveal);
      } else if (e.t === 'hold') {
        log(e.n ? `<b class="good">Objective held</b> (${e.n} turn${e.n === 1 ? '' : 's'}).` : '<b class="warn">The objective is contested again.</b>');
        await wait(T.hold);
      } else if (e.t === 'withdraw') {
        log('<b class="warn">Withdrawal ordered.</b> The force pulls out.');
        await banner('<div class="tc-big">Withdrawing</div><div>Losses passed your withdrawal order.</div>', 'warn', T.withdraw);
      } else if (e.t === 'stall') {
        log('<b class="bad">Out of time.</b> The enemy holds.');
        await banner('<div class="tc-big">Stalemate</div><div>The enemy holds its ground.</div>', 'bad', T.stall);
      } else if (e.t === 'stageEnd') {
        const [txt, cls] = STAGE_R[e.r], th = THEATERS[inp.stages[e.i].theater];
        const note = e.r === 'lost' && inp.stages[e.i].theater === 'space' && e.i < total - 1 ? '<div>The sky is lost: the landing will be strafed, with no support.</div>' : '';
        log(`<b class="${cls}">${esc(th.name)}: ${txt}</b>`);
        await banner(`<div class="kicker">${esc(th.name)}</div><div class="tc-big">${txt}</div>${note}`, cls, T.stageEnd);
      }
    }
  }
  return play().then(() => true, (err) => { if (!(err instanceof Stop)) console.error(err); return false; }).finally(() => { alive = false; });
}
