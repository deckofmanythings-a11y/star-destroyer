// Playback of a map battle (engine/battle-map.js): every move and shot in order, on one canvas.
// Two views of the same log: cinematic, where the director's shot list (director.js) drives a
// camera (cuts, punch-ins, slow motion, shake), and tactical, a fixed top-down view of the whole field.
// battle-view.js owns the screen, the report and the after-action; this file only plays the log.
import { el, esc } from './ui.js';
import { unitDefAt } from '../data/units.js';
import { ENEMY_BY_ID, FACTIONS } from '../data/enemies.js';
import { HERO_BY_ID, heroUnitDef } from '../data/heroes.js';
import { THEATERS, ENV_PENALTY_PCT, ENV_THEATERS } from '../data/combat.js';
import { ENVIRONMENTS } from '../data/missions.js';
import { MAP_BY_ID } from '../data/maps.js';
import { mapStat } from '../data/mapstats.js';
import { envTag } from './parts.js';
import { direct, T } from './director.js';
import { PHOTOS } from './art-data.js';
import { fit, cellFor, drawTerrain, drawUnit, drawTracer, drawBlast, drawFloat, drawStreak, ARM_COLOR, DIR } from './map-draw.js';
import { HULL_BY_ID } from '../data/hulls.js';

const SUP = { air: 'Strafing run', orb: 'Orbital bombardment', strafe: 'Enemy strafing run', close: 'Danger close', barrage: 'Walking barrage' };
const STAGE_R = { won: ['Won', 'good'], lost: ['Lost', 'bad'], withdrawn: ['Withdrawn', 'warn'] };
const CAM_KEY = 'sd.cam';
const RATE = { wide: 1.6, pull: 2.2, push: 0.9, track: 5, whip: 14, orbit: 1.2 };       // how fast the camera eases, per second
const ANG = [0, Math.PI / 2, Math.PI, -Math.PI / 2];                                  // facing f as an angle on screen
// Engine 9 capital ships fire from their middle tile; u.x, u.y is the front tile.
const gunAt = (u) => { if (!u.cap || !(u.len > 1)) return [u.x, u.y]; const h = (u.len - 1) >> 1, a = u.ang !== undefined ? u.ang : ANG[u.f]; return [u.x - Math.cos(a) * h, u.y - Math.sin(a) * h]; };
// The middle of a unit's footprint, where the camera and the damage numbers look.
const midAt = (u) => { if (!u.big) return [u.x, u.y]; const b = ((u.len || 2) - 1) / 2, a = u.ang !== undefined ? u.ang : ANG[u.f]; return [u.x - Math.cos(a) * b, u.y - Math.sin(a) * b]; };
const portrait = (id) => { const ph = PHOTOS[id]; if (!ph) return null; const im = new Image(); im.src = ph.src; return im; };
const FLAGS = [[1, 'flank'], [2, 'rear'], [4, 'into cover'], [8, 'from high ground'], [16, 'point blank'], [32, 'overwatch'], [64, 'point defense']];
// Engine 9: the Captain's flagship, drawn as a hull on the map. Its token label, by hull.
const FLAG_SHORT = { raider: 'RDR', arquitens: 'ARQ', victory: 'VSD', imperial: 'ISD', executor: 'SSD' };
const STANCE_WORD = { hold: 'holding station', advance: 'advancing' };
class Stop extends Error {}

// Plays c.sim.events into `panel`. Resolves true when it ran to the end, false when stopped (c.stop set).
export function playMapBattle(panel, c) {
  const rep = c.report, inp = rep.input, total = inp.stages.length;
  const env = ENVIRONMENTS[inp.env] || ENVIRONMENTS.temperate;
  const wrap = el(`<div class="bv">
    <div class="bv-top spread"><div><div class="kicker">${esc(inp.mission.name)} · ${esc(inp.mission.planet)}</div>
      <div class="small"><span class="fac" style="--c:${FACTIONS[inp.mission.faction]?.color || '#888'}">${esc(FACTIONS[inp.mission.faction]?.name || '')}</span> </div></div>
      <div class="row ctl"><button id="view" title="Cinematic: the camera follows the key moments. Tactical: the whole field, top down."></button><button id="pp">Pause</button>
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
  if (c.cine === undefined) { try { c.cine = localStorage.getItem(CAM_KEY) !== 'tactical'; } catch (e) { c.cine = true; } }
  const showView = () => { $('view').textContent = c.cine ? 'Cinematic' : 'Tactical'; $('view').classList.toggle('on', c.cine); };
  $('view').onclick = () => { c.cine = !c.cine; try { localStorage.setItem(CAM_KEY, c.cine ? 'cinematic' : 'tactical'); } catch (e) { /* private mode */ } showView(); };
  showView();
  const D = direct(c.sim.events);

  // ---- the model the canvas shows
  const ours = inp.force.map((f, idx) => {
    const def = f.solo ? heroUnitDef(HERO_BY_ID[f.solo]) : unitDefAt(f.type, inp.engineVersion);   // the numbers it was fought with
    const ms = mapStat(def, f.solo ? HERO_BY_ID[f.solo] : null);
    return { side: 'p', idx, name: f.solo ? HERO_BY_ID[f.solo].name : f.name, short: f.solo ? HERO_BY_ID[f.solo].name.split(' ').pop().slice(0, 5).toUpperCase() : def.short, color: ARM_COLOR[def.arm] || '#e6ecf2', img: portrait(f.solo || f.type),
      big: !!ms.big, len: ms.big ? 2 : 1, cap: false, size: !f.solo && f.size > 0 ? f.size : def.size, mhp: def.mhp, alive: Math.max(0, Math.min(!f.solo && f.size > 0 ? f.size : def.size, f.alive | 0)), dmg: 0, x: 0, y: 0, f: 0, on: false, hid: false, flash: 0, hit: 0 };
  });
  let foes = [], rows = null, theater = 'ground', stageW = 10, stageH = 6, flagHere = false, crippled = false;
  const hull = inp.ship && HULL_BY_ID[inp.ship.hull], shipName = (() => { try { const sv = c.sc && c.sc.save(); return (sv && sv.ship && sv.ship.name) || ''; } catch (err) { return ''; } })();
  const flagName = shipName || (hull ? `the ${hull.short}` : 'the flagship');
  const unitOf = (s, i) => (s === 'p' ? ours[i] : foes[i]);
  const nameOf = (s, i) => `<b class="${s === 'p' ? 'us' : 'them'}">${esc(unitOf(s, i).name)}</b>`;
  const hpOf = (u) => (u.alive <= 0 ? 0 : Math.max(0, Math.floor(((u.alive * u.mhp - u.dmg) * 100) / (u.size * u.mhp))));
  const applyHit = (u, dmg, alive) => { u.dmg += dmg; while (u.alive > 0 && u.dmg >= u.mhp) { u.alive--; u.dmg -= u.mhp; } u.alive = alive; if (u.alive <= 0) u.dmg = 0; u.hit = 1; };
  const layer = (u) => (u.flag ? 0 : u.big ? 1 : 2);
  const fx = [];                                    // { kind, t0, dur, ... } in playback time
  let clock = 0, last = performance.now(), alive = true;

  // Playback time advances from whoever asks first, so it keeps running when the tab is not being drawn.
  // `tempo` is the director's: slow motion on a key hit, double speed through a turn where nothing happens.
  let tempo = 1, camDt = 0;
  const advance = () => { const n = performance.now(), real = c.paused ? 0 : Math.min(200, n - last) * c.speed, dt = real * (c.cine ? tempo : 1); last = n; clock += dt; camDt += real; return dt; };

  // ---- the camera: a transform on the canvas (center, zoom, a little rotation, shake)
  const cam = { x: 0, y: 0, z: 1, rot: 0, shake: 0, set: false };
  let shot = null, shotAt = 0;
  const wrapEl = wrap.querySelector('.mapwrap');
  function startShot(s) {
    shot = s; shotAt = clock; cam.jump = !!s.cut;
    if (s.shake) cam.shake = Math.max(cam.shake, s.shake);
    wrapEl.classList.toggle('bars', c.cine && !!s.bars);
    if (s.cue) window.dispatchEvent(new CustomEvent('sd:cue', { detail: { cue: s.cue, shot: s } }));   // sound hook
  }
  // Where the camera wants to be for the current shot, in canvas CSS pixels.
  function aim(m) {
    const mid = { x: m.cw / 2, y: m.ch / 2, z: 1, rot: 0, rate: RATE.pull };
    if (!c.cine || !shot || shot.style === 'pull') return mid;
    const px = (cc) => m.ox + (cc + 0.5) * m.cell, py = (r) => m.oy + (r + 0.5) * m.cell;
    let pts = shot.frame, t = { ...mid, rate: RATE[shot.style] || 3 };
    if (shot.follow) { const u = unitOf(shot.follow[0], shot.follow[1]); if (u && u.on) pts = [midAt(u)]; }
    if (shot.style === 'wide' || !pts.length) {                       // general action: drift over where the fighting is
      const live = foes.concat(ours).filter(u => u.on && u.alive > 0);
      if (!live.length) return mid;
      t.x = px(live.reduce((n, u) => n + u.x, 0) / live.length) + Math.sin(clock / 2900) * m.cell * 0.25;
      t.y = py(live.reduce((n, u) => n + u.y, 0) / live.length) + Math.cos(clock / 3700) * m.cell * 0.15;
      t.z = 1.1; t.rate = RATE.wide;
    } else {
      let c0 = 1e9, c1 = -1e9, r0 = 1e9, r1 = -1e9;
      for (const [cc, r] of pts) { c0 = Math.min(c0, cc); c1 = Math.max(c1, cc); r0 = Math.min(r0, r); r1 = Math.max(r1, r); }
      const pad = 1.6, bw = (c1 - c0 + 1 + 2 * pad) * m.cell, bh = (r1 - r0 + 1 + 2 * pad) * m.cell;
      t.x = px((c0 + c1) / 2); t.y = py((r0 + r1) / 2); t.z = Math.max(1, Math.min(2.3, m.cw / bw, m.ch / bh));
      const k = shot.dur ? Math.min(1, (clock - shotAt) / shot.dur) : 1;
      if (shot.style === 'punch') t.z = Math.min(2.6, t.z * 1.15);
      else if (shot.style === 'high') t.z = Math.min(t.z, 1.25);
      else if (shot.style === 'low') { t.z = Math.min(2.6, t.z * 1.08); t.rot = -0.035; t.y -= m.cell * 0.25; }
      else if (shot.style === 'orbit') { t.z = Math.min(2.6, t.z * (1 + 0.22 * k)); t.rot = 0.03 * Math.sin(k * Math.PI); }
      else if (shot.style === 'push') t.z = Math.min(2.6, t.z * (0.8 + 0.25 * k));
    }
    const hw = m.cw / (2 * t.z), hh = m.ch / (2 * t.z);                 // never show past the edge of the field
    t.x = Math.max(hw, Math.min(m.cw - hw, t.x)); t.y = Math.max(hh, Math.min(m.ch - hh, t.y));
    return t;
  }
  function moveCam(m) {
    const t = aim(m), dt = camDt / 1000; camDt = 0;
    if (!cam.set || cam.jump || !c.cine) { cam.x = t.x; cam.y = t.y; cam.z = t.z; cam.rot = t.rot; cam.set = true; cam.jump = false; }
    else { const k = 1 - Math.exp(-t.rate * dt); cam.x += (t.x - cam.x) * k; cam.y += (t.y - cam.y) * k; cam.z += (t.z - cam.z) * k; cam.rot += (t.rot - cam.rot) * k; }
    cam.shake = Math.max(0, cam.shake - dt * 1.6);
    const sh = c.cine ? cam.shake * m.cell * 0.14 : 0, g = m.g;
    g.fillStyle = '#04060a'; g.fillRect(0, 0, m.cw, m.ch);
    g.translate(m.cw / 2 + (Math.random() - 0.5) * sh, m.ch / 2 + (Math.random() - 0.5) * sh);
    g.scale(cam.z, cam.z); g.rotate(cam.rot); g.translate(-cam.x, -cam.y);
    m.zoom = cam.z;
  }
  function frame() {
    if (!alive || !canvas.isConnected) { alive = false; return; }
    const dt = advance();
    if (rows) {
      const m = fit(canvas, stageW, stageH, cellFor(canvas.parentElement.clientWidth, stageW, theater, 84, stageW > 10 ? 8 : 18), theater);
      moveCam(m);
      drawTerrain(m, rows, theater, { flagship: flagHere });
      for (const f of fx) if (f.kind === 'blast') drawBlast(m, f.tiles, Math.min(1, (clock - f.t0) / f.dur), f.color);
      const all = foes.concat(ours).filter(u => u.on).sort((a, b) => layer(a) - layer(b));   // the flagship's hull under everything, then walkers, so infantry under an AT-AT still show
      for (const u of all) {
        u.flash = Math.max(0, u.flash - dt / 260); u.hit = Math.max(0, u.hit - dt / 420);
        drawUnit(m, { ...u, hp: hpOf(u), dead: u.alive <= 0 && u.hit <= 0 });
      }
      for (const f of fx) {
        const k = Math.min(1, (clock - f.t0) / f.dur);
        if (f.kind === 'tracer') drawTracer(m, f.a, f.b, k, f.color);
        else if (f.kind === 'streak') drawStreak(m, f.at, f.d, k, f.color);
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
  const float = (u, text, color) => fx.push({ kind: 'float', t0: clock, dur: 900, at: midAt(u), text, color });
  const hitLine = (ts, h) => `${nameOf(ts, h.u)} ${h.dmg}${h.down ? ` · ${h.down} down` : ''}${h.alive <= 0 ? ` · <b>${ts === 'p' ? 'lost' : 'destroyed'}</b>` : ''}`;

  async function play() {
    const evs = c.sim.events;
    let quietTurn = false;
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i], sh = D.byEvent[i];
      if (e.t === 'beat') continue;
      if (e.t === 'turn') quietTurn = !!D.quiet[i];
      else if (e.t === 'stage' || e.t === 'stageEnd') quietTurn = false;
      if (sh) startShot(sh);
      tempo = sh && sh.slow ? sh.slow : quietTurn ? 2 : 1;
      wrapEl.classList.toggle('slow', c.cine && tempo < 1);
      if (e.t === 'stage') {
        const th = THEATERS[e.theater], map = MAP_BY_ID[e.map];
        rows = e.flip ? map.rows.slice().reverse() : map.rows; theater = e.theater; stageW = e.w; stageH = e.h; fx.length = 0;
        for (const u of ours) u.on = false;
        // Engine 9: the flagship fights this Space Battle. It is unit e.flag.u (input.force.length) on our side.
        flagHere = !!e.flag;
        if (e.flag) {
          const F = e.flag;
          ours[F.u] = { side: 'p', idx: F.u, flag: true, name: flagName.replace(/^the /, 'The '), short: (inp.ship && FLAG_SHORT[inp.ship.hull]) || 'FLAG', color: '#c7d3df', img: null,
            big: F.len > 1, len: F.len, vlen: F.vlen, cap: true, size: 1, mhp: F.max, alive: F.hp > 0 ? 1 : 0, dmg: F.max - F.hp, x: F.c, y: F.r, f: F.f, on: true, hid: false, flash: 0, hit: 0 };
        }
        for (const x of e.p) Object.assign(ours[x.u], { x: x.c, y: x.r, f: x.f, on: true, hid: !!x.hid, ang: undefined }, x.len ? { len: x.len, big: true } : {});
        // Engine 9 logs each multi-tile unit's length (len) and fights capital ships by its turning rules (cap).
        const v9 = e.cls !== undefined;
        foes = e.e.map((x, idx) => { const d = ENEMY_BY_ID[x.type], ms = mapStat(d, null), len = x.len || (ms.big ? 2 : 1); return { side: 'e', idx, img: portrait(x.type), name: d.name, short: d.short, color: FACTIONS[d.faction].color, big: len > 1, len, cap: v9 && d.arm === 'capital', size: d.size, mhp: d.mhp, alive: x.alive, dmg: 0, x: x.c, y: x.r, f: x.f, on: x.c >= 0 && !e.res.e.includes(idx), hid: !!x.hid, flash: 0, hit: 0 }; });
        const envHere = env.kit && ENV_THEATERS.includes(e.theater) ? env : null;
        $('stg').textContent = `Stage ${e.i + 1}/${total} · ${th.name} · ${map.name}${envHere ? ` · ${envHere.name}` : ''}`; $('rnd').textContent = ''; $('sup').textContent = '';
        log(`<span class="lbl">Stage ${e.i + 1} · ${esc(th.name)} · ${esc(map.name)}</span>${envHere ? ` ${envTag(inp.env)}` : ''}`, 'stagehead');
        if (e.pen.length) log(`<span class="warn">${e.pen.map(i => esc(ours[i].name)).join(', ')}: no ${esc(env.kit)} kit, ${ENV_PENALTY_PCT}% attack.</span>`);
        if (e.res.p.length) log(`In reserve: ${e.res.p.map(i => esc(ours[i].name)).join(', ')}.`, 'dim');
        if (e.flag) log(`<b class="us">${esc(ours[e.flag.u].name)}</b> takes the field, ${STANCE_WORD[e.flag.stance] || 'holding station'}: hull ${Math.floor((e.flag.hp * 100) / Math.max(1, e.flag.max))}%.`);
        // An attack on the flagship (section 13): who is still on the way back, and what the enemy keeps in its hangars.
        if (e.late && e.late.length) log(`Back from the mission, coming aboard: ${e.late.map(l => `${esc(ours[l.u].name)} (turn ${l.at})`).join(', ')}.`, 'dim');
        if (e.foeLaunch && e.foeLaunch.q.length) log(`Enemy fighters waiting in their hangars: ${e.foeLaunch.q.length}. Each capital ship launches ${e.foeLaunch.per} a turn from turn 2.`, 'dim');
        if (e.defend && e.theater === 'aboard') log('<b class="warn">They are aboard.</b> Keep them off the objective: if they hold it for two turns running, it is lost. Hold out until the time runs out, or kill them all.');
        if (e.launch && e.launch.q.length) log(`In the hangar: ${e.launch.q.map(i => esc(ours[i].name)).join(', ')}. ${e.launch.per} launch${e.launch.per === 1 ? 'es' : ''} a turn from turn 2.`, 'dim');
        await banner(`<div class="kicker">Stage ${e.i + 1} of ${total}</div><div class="tc-big">${esc(th.name)}</div><div>${esc(map.name)} · ${esc(inp.mission.planet)}${envHere ? ` · ${esc(envHere.name)}` : ''}</div>`, 'title', T.stage);
        if (!e.p.length && !e.res.p.length && !(e.late && e.late.length)) log(`No unit of yours can fight in the ${esc(th.name)}.`, 'bad');
      } else if (e.t === 'turn') {
        // Real Time Combat (map engine 11): the battle ran on a clock; this viewer still plays its events in order, and a
        // turn event is only a time marker (every e.rt.turn ticks).
        $('rnd').textContent = inp.realtime ? `REAL TIME · turn ${e.n}` : `Turn ${e.n}`; $('sup').textContent = '';
        await wait(T.turn);
      } else if (e.t === 'arrive') {
        Object.assign(unitOf(e.s, e.u), { x: e.c, y: e.r, f: e.f, on: true }, e.len ? { len: e.len, big: true } : {});
        log(e.from === 'hangar' ? (e.s === 'e' ? `${nameOf('e', e.u)} launch from ${nameOf('e', e.by)}.` : `${nameOf(e.s, e.u)} launches from ${esc(flagName)}'s hangar.`) : e.from === 'doors' ? `${nameOf(e.s, e.u)} are back aboard and come in through the doors.` : `${nameOf(e.s, e.u)} comes on from reserve.`, e.from === 'doors' ? 'by-us' : 'dim');
        await wait(T.arrive);
      } else if (e.t === 'move') {
        const u = unitOf(e.s, e.u);
        for (const [tc, tr] of e.path) {
          const x0 = u.x, y0 = u.y;
          if (!u.big && !u.cap) u.f = Math.abs(tc - x0) >= Math.abs(tr - y0) ? (tc >= x0 ? 0 : 2) : tr > y0 ? 1 : 3;
          await wait(T.step, (k) => { u.x = x0 + (tc - x0) * k; u.y = y0 + (tr - y0) * k; });
          u.x = tc; u.y = tr;
        }
        u.f = e.f;
      } else if (e.t === 'turnTo') {
        const u = unitOf(e.s, e.u);
        log(`${nameOf(e.s, e.u)} turns.`, 'dim');
        if (u.cap) {
          // A capital ship swings a quarter turn about its middle tile; the engine gives the front tile it ends on.
          const a0 = ANG[u.f], a1 = a0 + ((e.f - u.f + 4) % 4 === 1 ? Math.PI / 2 : -Math.PI / 2), h = ((u.len || 1) - 1) >> 1;
          const px = u.x - Math.cos(a0) * h, py = u.y - Math.sin(a0) * h;
          // The forward moves that follow at once are played with the turn, as one sweep: the hull swings while it advances.
          let fwd = 0, last = i, ex = e.c, ey = e.r;
          for (let j = i + 1; j < evs.length; j++) {
            const n = evs[j];
            if (n.t === 'beat') continue;
            if (n.t !== 'move' || n.s !== e.s || n.u !== e.u) break;
            fwd += n.path.length; last = j; ex = n.path[n.path.length - 1][0]; ey = n.path[n.path.length - 1][1];
          }
          const dx = Math.cos(a1) * fwd, dy = Math.sin(a1) * fwd;
          await wait(T.turnTo + T.step * fwd, (k) => { const a = a0 + (a1 - a0) * k; u.ang = a; u.x = px + dx * k + Math.cos(a) * h; u.y = py + dy * k + Math.sin(a) * h; });
          u.ang = undefined; u.f = e.f;
          if (ex !== undefined) { u.x = ex; u.y = ey; }
          i = last;
        } else {
          u.f = e.f;
          if (e.c !== undefined) { u.x = e.c; u.y = e.r; }
          await wait(T.turnTo);
        }
      } else if (e.t === 'shot') {
        const ts = e.s === 'p' ? 'e' : 'p', a = unitOf(e.s, e.u), t = unitOf(ts, e.to);
        a.flash = 1;
        fx.push({ kind: 'tracer', t0: clock, dur: 360, a: gunAt(a), b: midAt(t), color: e.k & 64 ? '#ffe27a' : e.s === 'p' ? '#7dffb0' : '#ff5468' });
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
        if (e.s === 'e') log(e.n ? `<b class="bad">The enemy holds the objective</b> (${e.n} turn${e.n === 1 ? '' : 's'}).` : '<b class="good">The objective is contested again.</b>');
        else log(e.n ? `<b class="good">Objective held</b> (${e.n} turn${e.n === 1 ? '' : 's'}).` : '<b class="warn">The objective is contested again.</b>');
        await wait(T.hold);
      } else if (e.t === 'crippled') {
        // Engine 9: the flagship's hull is gone. It drops out of the fight, and the mission is lost.
        const u = ours[e.u], tiles = [];
        for (let k = 0; k < (u.len || 1); k++) tiles.push([e.c - DIR[u.f || 0][0] * k, e.r - DIR[u.f || 0][1] * k]);
        fx.push({ kind: 'blast', t0: clock, dur: 1400, tiles, color: '#ff5468' });
        u.alive = 0; u.dmg = 0; u.hit = 1;
        log(`<b class="bad">${esc(u.name)} is crippled.</b> She falls out of the line, and the mission is lost.`);
        await banner(`<div class="tc-big">Flagship crippled</div><div>${esc(u.name)} can fight no more. The mission is lost.</div>`, 'bad', T.crippled);
        u.on = false; crippled = true;              // (flagHere stays set: no scenery flagship in her place)
      } else if (e.t === 'flee') {
        // Engine 9: a hyperspace-capable enemy jumps out: gone, not destroyed.
        const u = unitOf(e.s, e.u);
        fx.push({ kind: 'streak', t0: clock, dur: 700, at: midAt(u), d: DIR[u.f || 0], color: '#cfe6ff' });
        u.on = false;
        log(`${nameOf(e.s, e.u)} jumps to hyperspace.`, 'warn');
        await wait(T.flee);
      } else if (e.t === 'withdraw') {
        log('<b class="warn">Withdrawal ordered.</b> The force pulls out.');
        await banner('<div class="tc-big">Withdrawing</div><div>Losses passed your withdrawal order.</div>', 'warn', T.withdraw);
      } else if (e.t === 'breakoff') {
        // Engine 9 (0.12.0): no squadron left; the flagship cannot hold the sky alone.
        log('<b class="bad">No squadrons left.</b> The flagship breaks off and the sky is lost.');
        await banner('<div class="tc-big">Breaking off</div><div>With every squadron gone, the flagship cannot hold the sky alone.</div>', 'bad', T.breakoff);
      } else if (e.t === 'hangarLost') {
        log(`No enemy capital ship left to launch from: ${e.u.length} squadron${e.u.length === 1 ? '' : 's'} never get${e.u.length === 1 ? 's' : ''} into the fight.`, 'good');
        await wait(T.hangarLost);
      } else if (e.t === 'timeup') {
        log('<b class="good">Time is up.</b> The attackers never took the objective.');
        await banner('<div class="tc-big">Held out</div><div>The attackers never took the objective. Help is here.</div>', 'good', T.timeup);
      } else if (e.t === 'noBoard') {
        log('<b class="good">No boarding craft got through.</b> The boarding party never reached the ship.');
        await banner('<div class="tc-big">Boarding stopped</div><div>Every enemy capital ship was out of the fight before the boarders could cross.</div>', 'good', T.noBoard);
      } else if (e.t === 'stall') {
        log('<b class="bad">Out of time.</b> The enemy holds.');
        await banner('<div class="tc-big">Stalemate</div><div>The enemy holds its ground.</div>', 'bad', T.stall);
      } else if (e.t === 'stageEnd') {
        const [txt, cls] = STAGE_R[e.r], th = THEATERS[inp.stages[e.i].theater];
        const note = e.r === 'lost' && !crippled && inp.stages[e.i].theater === 'space' && e.i < total - 1 ? (inp.attack ? '<div>Boarding craft are crossing to the ship.</div>' : '<div>The sky is lost: the landing will be strafed, with no support.</div>') : '';
        log(`<b class="${cls}">${esc(th.name)}: ${txt}</b>`);
        await banner(`<div class="kicker">${esc(th.name)}</div><div class="tc-big">${txt}</div>${note}`, cls, T.stageEnd);
      }
    }
  }
  return play().then(() => true, (err) => { if (!(err instanceof Stop)) console.error(err); return false; }).finally(() => { alive = false; wrapEl.classList.remove('bars', 'slow'); });
}
