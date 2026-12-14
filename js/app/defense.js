// An attack on the flagship (0.12.0, docs/MAP-COMBAT.md section 13): the alert, then the defense planner, then the fight.
// While an attack is pending the server refuses everything else, so main.js sends every screen here (the Codex and a
// battle playback excepted). The planner only places and orders what is aboard: nothing in it costs anything.
//   plan = { place: [per stage: { uid: [c, r], flagship: [c, r] }], stance: { uid: id, flagship: 'advance' }, launch: [per stage: [uid...]] }
import * as G from './state.js';
import { el, esc, toast } from './ui.js';
import { UNIT_BY_ID } from '../data/units.js';
import { ENEMY_BY_ID, FACTIONS } from '../data/enemies.js';
import { HERO_BY_ID } from '../data/heroes.js';
import { THEATERS, VET_NAMES } from '../data/combat.js';
import { HULL_BY_ID, FLAGSHIP } from '../data/hulls.js';
import { MAP_BY_ID, deployCols } from '../data/maps.js';
import { STANCES, STANCE_BY_ID, mapStat, MAP_CLASS, scaleTiles, DEFEND_TURNS, HOLD_TURNS } from '../data/mapstats.js';
import { simulateMap } from '../engine/battle-map.js';
import { attackInput } from '../game/rules.js';
import * as AT from '../data/attack.js';
import { token, enemyToken, factionTag, diffTag } from './parts.js';
import { fit, cellFor, tileAt, drawTerrain, drawUnit, ARM_COLOR } from './map-draw.js';
import { showBattle } from './battle-view.js';
import { MAIN } from './scope.js';

let plan = null;      // { id (the attack's), alerted, place, stance, launch, sel }
const FLAG_SHORT = { raider: 'RDR', arquitens: 'ARQ', victory: 'VSD', imperial: 'ISD', executor: 'SSD' };
const FLAG_STANCES = [
  { id: 'hold', name: 'Hold station', desc: 'The flagship stays where you put it, turning to bring her guns to bear.' },
  { id: 'advance', name: 'Advance', desc: 'The flagship moves on the enemy at her best speed. Closer means more targets, and more fire coming back.' },
];

export function renderDefend(panel, ctx) {
  const s = G.state(), att = s && s.attack;
  if (!att) { plan = null; ctx.go('bridge'); return; }
  if (!plan || plan.id !== att.id) plan = { id: att.id, alerted: false, place: att.stages.map(() => ({})), stance: {}, launch: att.stages.map(() => []), sel: null };
  const fac = FACTIONS[att.faction], hull = HULL_BY_ID[s.ship.hull];
  const goalText = att.kind === 'raid' ? AT.GOAL_TEXT[att.goal] : AT.ATTACK_TEXT[att.kind];
  const head = `<div class="kicker bad">Battle stations · straight after ${esc(att.after.name)}</div>
    <h2>${esc(AT.ATTACK_KIND_NAME[att.kind])}: ${esc(AT.FACTION_FLAVOR[att.faction])}</h2>
    <div class="small">${factionTag(att.faction)} · ${diffTag(att.diff)} · against the ${esc(s.ship.name)} (${esc(hull.short)})${att.goal && att.kind === 'raid' ? ` · their goal: <b>${esc(AT.GOAL_NAME[att.goal])}</b>` : ''}</div>`;

  // ---- the alert: first thing after the mission report, and again after a reload until the Captain answers it
  if (!plan.alerted) {
    const box = el(`<div class="defend alert"><div class="banner red attackbanner">${head}
      <p class="flav">${esc(goalText)}</p>
      ${att.kind === 'boarding' ? `<p class="small">If any enemy capital ship is still in the fight at the end of turn ${AT.BOARD_TURN}, the boarders get across and the fight moves inside the ship.</p>` : ''}
      <p class="small">There is no time to heal, repair or reinforce: you fight with the ship as the mission left her. Everyone who went on the mission is still on the way back${att.stages.some(x => x.theater === 'aboard') ? ' and comes aboard on turn 2 or 3' : ''}.</p>
      <div class="row"><button class="primary big" id="go">To battle stations</button><a class="small" href="#codex">What happens if we lose?</a></div></div></div>`);
    box.querySelector('#go').onclick = () => { plan.alerted = true; ctx.render(); };
    panel.append(box);
    return;
  }

  // ---- the planner
  const input = attackInput(s, att, plan, 1), force = input.force;
  const mc = input.mapClass, KC = MAP_CLASS[mc], FS = FLAGSHIP[s.ship.hull], perTurn = FS ? FS.launch + (s.ship.tracks.flight | 0) : 0;
  const hullPct = input.ship.hullPct;
  const armOf = (f) => (f.solo ? 'hero' : UNIT_BY_ID[f.type].arm);
  const defOf = (f) => (f.solo ? { arm: 'hero' } : UNIT_BY_ID[f.type]);
  const short = (f) => (f.solo ? HERO_BY_ID[f.solo].name.split(' ').pop().slice(0, 5).toUpperCase() : UNIT_BY_ID[f.type].short);
  const launchOrder = (i, uids) => { const want = (plan.launch[i] || []).filter(uid => uids.includes(uid)); return [...want, ...uids.filter(uid => !want.includes(uid))]; };

  const stageHtml = input.stages.map((st, i) => {
    const th = THEATERS[st.theater], here = force.filter(f => th.arms.includes(armOf(f))), mp = MAP_BY_ID[st.map.id];
    let extra = '';
    if (st.theater === 'space') {
      const order = launchOrder(i, here.map(f => f.uid)), nm = (uid) => esc((force.find(f => f.uid === uid) || {}).name || '');
      const fsel = `<select class="hold" data-flagstance="1">${FLAG_STANCES.map(x => `<option value="${x.id}" ${x.id === (plan.stance.flagship || 'hold') ? 'selected' : ''}>${esc(x.name)}${x.id === 'hold' ? ' (default)' : ''}</option>`).join('')}</select>`;
      extra = `<div class="flagrow small"><span class="lbl">Flagship</span> ${esc(hull.short)} · hull <b class="${hullPct < 100 ? 'warn' : ''}">${hullPct}%</b>${s.ship.repair ? ' · <span class="warn">under repair: half attack, half hull</span>' : ''} ${fsel}
        <span class="dim">She fights this one whatever happens${here.length ? '' : ', alone: no squadron is fit to fly'}. If her hull reaches 0 she is crippled and the attack is lost.</span></div>
        ${hullPct <= 0 ? '<div class="warnbox bad">Her hull is at 0%: she is crippled already, and cannot fight.</div>' : ''}
        ${order.length > perTurn ? `<div class="launchq small"><span class="lbl">Launch order</span> <span class="dim">${perTurn} on the map at the start, then ${perTurn} a turn from turn 2.</span>
          <div class="flist">${order.map((uid, k) => `<div class="frow"><span class="n">${k + 1}</span><div class="grow">${nm(uid)} <span class="dim">· ${k < perTurn ? 'starts on the map' : `launches turn ${2 + Math.floor((k - perTurn) / perTurn)}`}</span></div>
            <button class="mini" data-lup="${i}:${k}" ${k === 0 ? 'disabled' : ''}>▲</button><button class="mini" data-ldown="${i}:${k}" ${k === order.length - 1 ? 'disabled' : ''}>▼</button></div>`).join('')}</div></div>` : ''}
        ${st.foeLaunch ? `<div class="small warn">Their capital ships carry more fighters: each launches ${st.foeLaunch} a turn from turn 2 while it is still in the fight.</div>` : ''}`;
    } else {
      const late = here.filter(f => f.late), staying = here.filter(f => !f.late);
      extra = `<div class="small">${staying.length ? `<span class="lbl">Aboard</span> ${staying.map(f => esc(f.name)).join(', ')}` : '<span class="bad">Nobody who stayed aboard is fit to fight.</span>'}</div>
        ${late.length ? `<div class="small"><span class="lbl">Back from the mission</span> ${late.map(f => `${esc(f.name)} <span class="dim">(turn ${1 + f.late})</span>`).join(', ')} <span class="dim">· they come in through the side doors on the left</span></div>` : ''}
        ${!here.length ? '<div class="warnbox bad">Nobody fit to defend the ship: it is lost without a fight.</div>' : ''}
        <div class="small dim">They must hold the objective (the red diamond) for ${HOLD_TURNS} turns running. Hold out for ${DEFEND_TURNS[mc] || DEFEND_TURNS[1]} turns, or kill them all, and the ship is safe.${st.boardAfter ? ` This fight happens only if the boarders get across (an enemy capital ship still in the fight at the end of turn ${st.boardAfter}).` : ''}</div>`;
    }
    return `<div class="card stagecard th-${st.theater}">
      <div class="spread"><h3>${i + 1}. ${esc(th.name)}</h3><span class="small dim">${esc(mp.name)}</span></div>
      <div class="mapwrap"><canvas class="stagemap" data-stage="${i}"></canvas></div>
      <div class="small spread maptools"><span class="dim">${plan.sel && plan.sel.stage === i ? 'Now click a tile in the blue columns.' : 'Click one of your units, then a tile in the blue columns, to place it.'}</span>
        <button class="mini" data-auto="${i}" ${Object.keys(plan.place[i] || {}).length ? '' : 'disabled'}>Auto-place</button></div>
      ${extra}
      <div class="enemies">${st.enemies.map(e => { const d = ENEMY_BY_ID[e.type]; return `<div class="erow">${enemyToken(e.type)}<span>${esc(d.name)}</span><span class="small dim">${d.size} ${d.size === 1 ? 'unit' : 'members'} · move ${scaleTiles(mapStat(d).move, KC.move)} · range ${scaleTiles(mapStat(d).range, KC.range)}${e.hangar ? ' · <b>in the hangar</b>' : ''}</span>${e.vet ? `<span class="vet v${e.vet}">${VET_NAMES[e.vet]}</span>` : ''}</div>`; }).join('')}</div>
    </div>`;
  }).join('');

  const stanceSel = (f) => {
    const def = defOf(f), ms = mapStat(def, f.solo ? HERO_BY_ID[f.solo] : null), inside = armOf(f) !== 'fighter';
    const dflt = inside ? 'hold' : ms.stance, cur = plan.stance[f.uid] || dflt;
    return `<select class="hold" data-stance="${esc(f.uid)}" title="${esc((STANCE_BY_ID[cur] || STANCE_BY_ID.hold).desc)}">${STANCES.filter(x => x.id !== 'escort' && (ms.move > 0 || x.id === 'hold' || x.id === 'overwatch')).map(x => `<option value="${x.id}" ${x.id === cur ? 'selected' : ''}>${esc(x.name)}${x.id === dflt ? ' (default)' : ''}</option>`).join('')}</select>`;
  };
  const forceRows = force.map(f => { const def = defOf(f); return `<div class="frow">${token(short(f), def.arm, 'sm')}<div class="grow">${esc(f.name)} <span class="small dim">${f.alive}${f.size ? '/' + f.size : ''} fit${f.late ? ` · back aboard turn ${1 + f.late}` : ''}${f.hero ? ` · led by ${esc(HERO_BY_ID[f.hero.id].name)}` : ''}</span></div>${stanceSel(f)}</div>`; }).join('');

  const wrap = el(`<div class="planner defend">
    <div class="banner red attackbanner">${head}<p class="flav">${esc(goalText)}</p></div>
    <div class="stages">${stageHtml}</div>
    <section class="card"><h3>Defenders</h3>
      <p class="small dim">Everyone fit when the mission ended fights: ${[att.stages.some(x => x.theater === 'space') ? 'starfighters in space' : '', att.stages.some(x => x.theater === 'aboard') ? 'soldiers and officers aboard' : ''].filter(Boolean).join(', ')}. Aboard, units hold their ground unless you give them another stance.</p>
      <div class="flist">${forceRows || '<div class="small bad">Nobody is fit to fight.</div>'}</div></section>
    <div class="launchbar"><span class="small dim">No withdrawal: this is your own ship. Losses are permanent.</span><button class="primary big" id="fight">Repel them</button></div>
  </div>`);
  const redraw = () => { panel.innerHTML = ''; renderDefend(panel, ctx); };
  wrap.querySelectorAll('[data-stance]').forEach(sel => { sel.onchange = (e) => { plan.stance[sel.dataset.stance] = e.target.value; redraw(); }; });
  wrap.querySelectorAll('[data-flagstance]').forEach(sel => { sel.onchange = (e) => { if (e.target.value === 'advance') plan.stance.flagship = 'advance'; else delete plan.stance.flagship; redraw(); }; });
  wrap.querySelectorAll('[data-auto]').forEach(b => { b.onclick = () => { plan.place[+b.dataset.auto] = {}; plan.sel = null; redraw(); }; });
  const moveLaunch = (key, by) => {
    const [i, k] = key.split(':').map(Number), th = THEATERS[input.stages[i].theater];
    const order = launchOrder(i, force.filter(f => th.arms.includes(armOf(f))).map(f => f.uid));
    if (k + by < 0 || k + by >= order.length) return;
    [order[k], order[k + by]] = [order[k + by], order[k]]; plan.launch[i] = order; redraw();
  };
  wrap.querySelectorAll('[data-lup]').forEach(b => { b.onclick = () => moveLaunch(b.dataset.lup, -1); });
  wrap.querySelectorAll('[data-ldown]').forEach(b => { b.onclick = () => moveLaunch(b.dataset.ldown, 1); });

  // Each stage's map: the engine's own setup for that stage alone (where the enemy starts, and your placement).
  const paintStage = (cv) => {
    const i = +cv.dataset.stage, st = input.stages[i];
    const lay = simulateMap({ ...input, stages: [st], foePct: [input.foePct[i]], place: [input.place[i]], launch: [input.launch[i]], airRow: [-1] }).events.find(e => e.t === 'stage');
    if (!lay) return;
    const rows = st.map.flip ? MAP_BY_ID[st.map.id].rows.slice().reverse() : MAP_BY_ID[st.map.id].rows;
    const mt = fit(cv, lay.w, lay.h, cellFor(Math.max(260, cv.parentElement.clientWidth || 360), lay.w, st.theater, 46, lay.w > 10 ? 9 : 18), st.theater);
    drawTerrain(mt, rows, st.theater, { zone: true, flagship: !!lay.flag });
    const at = {}, mark = (c, r, uid) => { (at[c + ',' + r] = at[c + ',' + r] || []).push(uid); };
    if (lay.flag) {
      const F = lay.flag;
      for (let k = 0; k < F.len; k++) mark(F.c - k, F.r, 'flagship');
      drawUnit(mt, { x: F.c, y: F.r, f: F.f, side: 'p', short: FLAG_SHORT[s.ship.hull] || 'FLAG', color: '#c7d3df', big: F.len > 1, len: F.len, vlen: F.vlen, cap: true, alive: 1, size: 1, hp: Math.floor((F.hp * 100) / Math.max(1, F.max)), hid: false, sel: !!plan.sel && plan.sel.stage === i && plan.sel.uid === 'flagship' });
    }
    lay.e.forEach((x) => { if (x.c < 0) return; const d = ENEMY_BY_ID[x.type]; drawUnit(mt, { x: x.c, y: x.r, f: x.f, side: 'e', short: d.short, color: FACTIONS[d.faction].color, big: (x.len || 1) > 1, len: x.len, cap: d.arm === 'capital', alive: x.alive, size: d.size, hp: 100, hid: !!x.hid }); });
    lay.p.forEach((x) => { const f = force[x.u]; if (!f) return; const def = defOf(f), len = x.len || 1, D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]][x.f || 0];
      for (let k = 0; k < len; k++) mark(x.c - D4[0] * k, x.r - D4[1] * k, f.uid);
      drawUnit(mt, { x: x.c, y: x.r, f: x.f, side: 'p', short: short(f), color: ARM_COLOR[def.arm], big: len > 1, len, alive: f.alive, size: f.solo ? 1 : f.size || def.size, hp: 100, hid: false, sel: !!plan.sel && plan.sel.stage === i && plan.sel.uid === f.uid }); });
    cv.onclick = (ev) => {
      const box = cv.getBoundingClientRect(), t = tileAt(mt, ev.clientX - box.left, ev.clientY - box.top); if (!t) return;
      const here = at[t[0] + ',' + t[1]] || [], mine = plan.sel && plan.sel.stage === i ? plan.sel.uid : null;
      if (here.length) { const k = here.indexOf(mine), next = k < 0 ? here[here.length - 1] : k > 0 ? here[k - 1] : null; plan.sel = next ? { stage: i, uid: next } : null; redraw(); return; }
      if (!mine) return;
      if (t[0] >= deployCols(lay.w)) { toast('Place units in the blue columns on your side.'); return; }
      if (rows[t[1]][t[0]] === '#') { toast('Nothing can stand there.'); return; }
      const fixed = {}; lay.p.forEach((x) => { fixed[force[x.u].uid] = [x.c, x.r]; });
      if (lay.flag) fixed.flagship = [lay.flag.c, lay.flag.r];
      if (mine === 'flagship') {
        if (t[0] < lay.flag.len - 1) toast(`Her hull is ${lay.flag.len} tiles long: the bow goes at least ${lay.flag.len} columns in.`);
        fixed.flagship = [Math.max(t[0], lay.flag.len - 1), t[1]];
      } else fixed[mine] = t;
      plan.place[i] = fixed; plan.sel = null; redraw();
    };
  };
  requestAnimationFrame(() => wrap.querySelectorAll('canvas.stagemap').forEach(paintStage));

  wrap.querySelector('#fight').onclick = async (e) => {
    e.target.disabled = true;
    const before = s.units;
    const r = await ctx.run(() => G.act('defend', { plan: { place: plan.place, stance: plan.stance, launch: plan.launch } }));
    if (!r) { redraw(); return; }
    if (!r.report) { toast('The server sent no battle report.'); ctx.go('bridge'); return; }
    G.holdCredits(0, r.report.materiel || 0);
    plan = null;
    showBattle(r.report, { sc: MAIN, before });
    ctx.go('battle');
  };
  panel.append(wrap);
}
