// Battle playback. The server already fought the battle; we re-run simulate() on its input (same
// engine, same seed), check the hash, and animate the event list stage by stage. Then the
// after-action report, which is built from the server's report, not from our re-run.
// The same playback serves Deep Strike: showBattle(report, { sc: RUN, ended }) changes only the
// report's wording and where it sends you next (the spoils, or the run summary).
import { DOCTRINE_BY_ID, FIRE_BY_ID, ORBITAL_BY_ID, SUPPORT_BY_ID } from '../data/orders.js';
import * as G from './state.js';
import { el, esc, credits, toast } from './ui.js';
import { simulate } from '../engine/battle.js';
import { simulateMap, mapCompatible } from '../engine/battle-map.js';
import { playMapBattle } from './map-view.js';
import { engineCompatible } from '../data/version.js';
import { UNIT_BY_ID, unitDefAt } from '../data/units.js';
import { ENEMY_BY_ID, FACTIONS } from '../data/enemies.js';
import { HERO_BY_ID, heroUnitDef } from '../data/heroes.js';
import { HULL_BY_ID, TRACKS } from '../data/hulls.js';
import { THEATERS, VET_NAMES, ENV_PENALTY_PCT, ENV_THEATERS } from '../data/combat.js';
import { ENVIRONMENTS } from '../data/missions.js';
import { token, aAn, envTag, rankName, unitKind } from './parts.js';
import { unitById, memberOf, sizeOf, strOf } from '../game/rules.js';
import { itemCard } from './gear-ui.js';
import { MAIN, strikeView } from './scope.js';
import { RUN_CREDIT_PCT } from '../data/run.js';
import * as AT from '../data/attack.js';
import { itemName } from '../data/gear.js';

let cur = null;   // { report, sc, ended, done, running, paused, speed, stop: 'skip'|'cancel'|null, sim, replay }
// opts.sc: the scope the battle was fought in (scope.js); opts.ended: a Deep Strike's final summary, if the battle ended it.
// opts.before: the save's units from before the mission, for the promotion summary (merged units are gone after it).
export function showBattle(report, opts = {}) { cur = { report, sc: opts.sc || MAIN, ended: opts.ended || null, before: opts.before || [], done: false, running: false, paused: false, speed: 1, stop: null, sim: null, replay: false }; }
export const playing = () => !!(cur && cur.running);
export const watchingRun = () => !!(cur && cur.sc.isRun);
// Leaving the battle screen: stop playback and stop hiding the credits.
export function abandonBattle() {
  if (!cur) return;
  if (cur.running) cur.stop = 'cancel';
  G.holdCredits(0);
  cur = null;
}

// One line on the orders the battle was fought under (nothing when they were all the defaults).
function ordersLine(inp, rep) {
  const o = inp.orders || {}, bits = [];
  if (o.doctrine && o.doctrine !== 'standard') bits.push(DOCTRINE_BY_ID[o.doctrine].name);
  if (o.fire && o.fire !== 'line') bits.push(FIRE_BY_ID[o.fire].name);
  if (o.orbital && o.orbital !== 'spread') bits.push(ORBITAL_BY_ID[o.orbital].name);
  if (o.support && o.support !== 'none') bits.push(`${SUPPORT_BY_ID[o.support].name} (${credits(rep.supportCost || 0)} cr)`);
  const held = inp.force.filter(f => f.from > 0).length;
  if (held) bits.push(`${held} held in reserve`);
  return bits.length ? `<p class="small ordline"><span class="lbl">Orders</span> ${bits.map(esc).join(' · ')}</p>` : '';
}
const SUP = { air: 'Air strike', orb: 'Orbital bombardment', strafe: 'Strafing run', close: 'Danger close' };
const RESULT = { win: ['Mission accomplished', 'good'], loss: ['Mission failed', 'bad'], withdrawn: ['Force withdrawn', 'warn'] };
// An attack on the flagship (section 13): the report of the defense.
const ATTACK_RESULT = { win: ['Attack repelled', 'good'], loss: ['The ship was hit hard', 'bad'], withdrawn: ['The ship was hit hard', 'bad'] };
const STAGE_R = { won: ['Won', 'good'], lost: ['Lost', 'bad'], withdrawn: ['Withdrawn', 'warn'] };
// Base delays (ms at 1x).
const T = { stage: 1700, in: 260, sup: 850, round: 420, atk: 560, withdraw: 1500, stall: 1500, stageEnd: 1700 };

class Stop extends Error {}

export function renderBattle(panel, ctx) {
  if (!cur) { ctx.go('bridge'); return; }
  if (cur.done) { panel.append(afterAction(ctx)); return; }
  const c = cur, rep = c.report, inp = rep.input;
  if (mapCompatible(inp.engineVersion)) {            // a map battle: its own playback (map-view.js)
    if (!c.sim) { c.sim = simulateMap(inp); if (c.sim.hash !== rep.hash && !c.replay) toast('Playback mismatch: this replay may differ slightly from the battle the server fought. The report below is the official one.'); }
    c.running = true; c.stop = null; c.paused = false;
    playMapBattle(panel, c).then(() => { c.running = false; if (cur !== c || c.stop === 'cancel') return; finish(panel, ctx); });
    return;
  }
  if (!engineCompatible(inp.engineVersion)) { toast('This battle was fought on an older engine: showing the result only.'); finish(panel, ctx); return; }
  if (!c.sim) {
    c.sim = simulate(inp);
    if (c.sim.hash !== rep.hash && !c.replay) toast('Playback mismatch: this replay may differ slightly from the battle the server fought. The report below is the official one.');
  }

  // Our side: names and running counts carry over between stages.
  const ours = inp.force.map(f => {
    const def = f.solo ? heroUnitDef(HERO_BY_ID[f.solo]) : unitDefAt(f.type, inp.engineVersion);
    const size = !f.solo && f.size > 0 ? f.size : def.size, alive = Math.max(0, Math.min(size, f.alive | 0));
    return { name: f.solo ? HERO_BY_ID[f.solo].name : f.name, short: def.short, arm: def.arm, size, mhp: def.mhp, alive, dmg: 0, vet: f.vet || 0, lead: f.hero ? HERO_BY_ID[f.hero.id].name : '' };
  });
  let foes = [], stage = null, pen = new Set();
  const env = ENVIRONMENTS[inp.env] || ENVIRONMENTS.temperate;
  const penTitle = env.kit ? `No ${env.name} kit: ${ENV_PENALTY_PCT}% attack` : '';

  const wrap = el(`<div class="bv">
    <div class="bv-top spread"><div><div class="kicker">${esc(inp.mission.name)} · ${esc(inp.mission.planet)}</div>
      <div class="small"><span class="fac" style="--c:${FACTIONS[inp.mission.faction]?.color || '#888'}">${esc(FACTIONS[inp.mission.faction]?.name || '')}</span></div></div>
      <div class="row ctl"><button id="pp">Pause</button>
        <span class="seg">${[1, 2, 4].map(s => `<button data-sp="${s}" class="${s === c.speed ? 'on' : ''}">${s}x</button>`).join('')}</span>
        <button id="skip">Skip to result</button></div></div>
    <div class="bv-main">
      <div class="arena">
        <div class="hud spread"><span id="stg" class="lbl"></span><span id="rnd" class="lbl"></span></div>
        <div class="queue enemyq" id="eq"></div>
        <div class="lanes" id="el"></div>
        <div class="midline"><span id="sup"></span></div>
        <div class="lanes" id="pl"></div>
        <div class="queue ourq" id="pq"></div>
        <div class="titlecard" id="tc" hidden></div>
      </div>
      <div class="log card" id="log"></div>
    </div>
  </div>`);
  panel.append(wrap);
  const $ = (id) => wrap.querySelector('#' + id);
  const logEl = $('log');
  const log = (html, cls = '') => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; logEl.append(d); logEl.scrollTop = logEl.scrollHeight; };

  $('pp').onclick = () => { c.paused = !c.paused; $('pp').textContent = c.paused ? 'Play' : 'Pause'; };
  wrap.querySelectorAll('[data-sp]').forEach(b => { b.onclick = () => { c.speed = +b.dataset.sp; wrap.querySelectorAll('[data-sp]').forEach(x => x.classList.toggle('on', x === b)); }; });
  $('skip').onclick = () => { c.stop = 'skip'; };

  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  async function wait(ms) {
    let left = ms;
    while (left > 0) {
      if (c.stop) throw new Stop();
      await sleep(40);
      if (!c.paused) left -= 40 * c.speed;
    }
    if (c.stop) throw new Stop();
  }

  const unitOf = (s, i) => (s === 'p' ? ours[i] : foes[i]);
  const nameOf = (s, i) => { const u = unitOf(s, i); return `<b class="${s === 'p' ? 'us' : 'them'}">${esc(u.name)}</b>`; };
  function cardHtml(s, i) {
    const u = unitOf(s, i);
    let p = ''; for (let n = 0; n < u.size; n++) p += `<i class="p ${n < u.alive ? 'fit' : 'lost'}"></i>`;
    const hp = u.alive <= 0 ? 0 : Math.max(0, Math.floor(((u.alive * u.mhp - u.dmg) * 100) / (u.size * u.mhp)));
    const tok = s === 'p' ? token(u.short, u.arm) : token(u.short, 'enemy', '', `--c:${u.color}`);
    return `${tok}<div class="nm">${esc(u.name)}</div>${u.vet ? `<div class="vt">${VET_NAMES[u.vet]}</div>` : ''}${u.lead ? `<div class="vt">Led by ${esc(u.lead)}</div>` : ''}${s === 'p' && pen.has(i) ? `<div class="penb" title="${esc(penTitle)}">No kit · ${ENV_PENALTY_PCT}%</div>` : ''}
      <div class="pips ${u.size > 12 ? 'dense' : ''}">${p}</div><div class="bar"><i style="width:${hp}%"></i></div>`;
  }
  const keyEls = (s, i) => wrap.querySelectorAll(`[data-k="${s}${i}"]`);
  const paint = (s, i) => { for (const n of keyEls(s, i)) { if (n.classList.contains('ucard')) n.innerHTML = cardHtml(s, i); else n.innerHTML = queueChip(s, i); n.classList.toggle('dead', unitOf(s, i).alive <= 0); } };
  const queueChip = (s, i) => { const u = unitOf(s, i); return `${s === 'p' ? token(u.short, u.arm, 'sm') : token(u.short, 'enemy', 'sm', `--c:${u.color}`)}<span>${u.alive}/${u.size}</span>${s === 'p' && pen.has(i) ? `<span class="penb" title="${esc(penTitle)}">${ENV_PENALTY_PCT}%</span>` : ''}`; };
  function drawQueues() {
    for (const s of ['p', 'e']) {
      const q = $(s === 'p' ? 'pq' : 'eq');
      const list = stage[s + 'Q'];
      q.innerHTML = `<span class="lbl">${s === 'p' ? 'Your reserves' : 'Enemy reserves'}</span>` + (list.length ? list.map(i => `<span class="qchip ${unitOf(s, i).alive <= 0 ? 'dead' : ''}" data-k="${s}${i}">${queueChip(s, i)}</span>`).join('') : '<span class="dim small">none</span>');
    }
  }
  function drawLanes() {
    for (const s of ['p', 'e']) {
      const row = $(s === 'p' ? 'pl' : 'el');
      row.style.setProperty('--w', stage.width);
      row.innerHTML = stage[s + 'L'].map((i, lane) => (i === null ? `<div class="lane empty"><span>Lane ${lane + 1}</span></div>`
        : `<div class="lane"><div class="ucard ${s === 'p' ? 'ours' : 'theirs'} ${s === 'p' && pen.has(i) ? 'pen' : ''} ${unitOf(s, i).alive <= 0 ? 'dead' : ''}" data-k="${s}${i}" ${s === 'p' && pen.has(i) ? `title="${esc(penTitle)}"` : ''}>${cardHtml(s, i)}</div></div>`)).join('');
    }
  }
  function floatDmg(s, i, dmg, down) {
    for (const n of keyEls(s, i)) {
      const f = document.createElement('span'); f.className = 'dmg'; f.textContent = `-${dmg}${down ? ` ✕${down}` : ''}`;
      n.append(f); setTimeout(() => f.remove(), 1000);
      n.classList.remove('hit'); void n.offsetWidth; n.classList.add('hit');
    }
  }
  function flash(s, i) { for (const n of keyEls(s, i)) { n.classList.remove('fire'); void n.offsetWidth; n.classList.add('fire'); } }
  // Mirror the engine's wound(): damage carries within a member until it drops one; resync to the event's count.
  function applyHit(u, dmg, alive) {
    u.dmg += dmg;
    while (u.alive > 0 && u.dmg >= u.mhp) { u.alive--; u.dmg -= u.mhp; }
    u.alive = alive; if (u.alive <= 0) u.dmg = 0;
  }
  async function banner(text, cls, ms) {
    const tc = $('tc'); tc.className = 'titlecard ' + cls; tc.innerHTML = text; tc.hidden = false;
    try { await wait(ms); } finally { tc.hidden = true; }
  }

  async function play() {
    const total = inp.stages.length;
    for (const e of c.sim.events) {
      if (e.t === 'stage') {
        const th = THEATERS[e.theater];
        foes = e.e.map(x => { const d = ENEMY_BY_ID[x.type]; return { name: d.name, short: d.short, arm: d.arm, size: d.size, mhp: d.mhp, alive: x.alive, dmg: 0, vet: x.vet || 0, color: FACTIONS[d.faction].color }; });
        pen = new Set(e.pen || []);
        const envHere = env.kit && ENV_THEATERS.includes(e.theater) ? env : null;
        stage = { width: th.width, pL: new Array(th.width).fill(null), eL: new Array(th.width).fill(null), pQ: e.p.slice(), eQ: foes.map((_, i) => i) };
        wrap.querySelector('.arena').className = 'arena th-' + e.theater;
        $('stg').textContent = `Stage ${e.i + 1}/${total} · ${th.name}${envHere ? ` · ${envHere.name}` : ''}`; $('rnd').textContent = ''; $('sup').textContent = '';
        drawLanes(); drawQueues();
        log(`<span class="lbl">Stage ${e.i + 1} · ${esc(th.name)}</span>${envHere ? ` ${envTag(inp.env)}` : ''}`, 'stagehead');
        if (pen.size) log(`<span class="warn">${[...pen].map(i => esc(ours[i].name)).join(', ')}: no ${esc(env.kit)} kit, ${ENV_PENALTY_PCT}% attack.</span>`);
        await banner(`<div class="kicker">Stage ${e.i + 1} of ${total}</div><div class="tc-big">${esc(th.name)}</div><div>${esc(inp.mission.planet)}${envHere ? ` · ${esc(envHere.name)}` : ''}</div>`, 'title', T.stage);
        if (!e.p.length) log(`No unit of yours can fight in the ${esc(th.name)}.`, 'bad');
      } else if (e.t === 'in') {
        const q = e.s + 'Q', l = e.s + 'L';
        stage[q] = stage[q].filter(i => i !== e.u); stage[l][e.lane] = e.u;
        drawLanes(); drawQueues();
        for (const n of keyEls(e.s, e.u)) n.classList.add('enter');
        log(`${nameOf(e.s, e.u)} takes lane ${e.lane + 1}.`, 'dim');
        await wait(T.in);
      } else if (e.t === 'sup') {
        const tside = e.k === 'strafe' || e.k === 'close' ? 'p' : 'e', t = unitOf(tside, e.to);
        applyHit(t, e.dmg, e.alive);
        const by = e.k === 'air' ? ` by ${nameOf('p', e.u)}` : '';
        $('sup').innerHTML = `<span class="suplbl ${e.k}">${SUP[e.k]}</span> ${esc(t.name)} <b>-${e.dmg}</b>`;
        drawQueues(); paint(tside, e.to); floatDmg(tside, e.to, e.dmg, e.down);
        log(`<span class="suplbl ${e.k}">${SUP[e.k]}</span>${by} hits ${nameOf(tside, e.to)} for ${e.dmg}${e.down ? `, ${e.down} down` : ''}${e.alive <= 0 ? ' · <b>wiped out</b>' : ''}.`);
        await wait(T.sup);
      } else if (e.t === 'round') {
        $('rnd').textContent = `Round ${e.n}`; $('sup').textContent = '';
        await wait(T.round);
      } else if (e.t === 'atk') {
        const ts = e.s === 'p' ? 'e' : 'p', t = unitOf(ts, e.to);
        applyHit(t, e.dmg, e.alive);
        flash(e.s, e.u); paint(ts, e.to); floatDmg(ts, e.to, e.dmg, e.down);
        log(`${nameOf(e.s, e.u)} → ${nameOf(ts, e.to)} ${e.dmg}${e.down ? ` · ${e.down} down` : ''}${e.alive <= 0 ? ` · <b>${ts === 'p' ? 'lost' : 'destroyed'}</b>` : ''}`, e.s === 'p' ? 'by-us' : 'by-them');
        await wait(T.atk);
      } else if (e.t === 'withdraw') {
        log('<b class="warn">Withdrawal ordered.</b> The force pulls out.');
        await banner('<div class="tc-big">Withdrawing</div><div>Losses passed your withdrawal order.</div>', 'warn', T.withdraw);
      } else if (e.t === 'stall') {
        log('<b class="bad">Stalemate.</b> The enemy holds.');
        await banner('<div class="tc-big">Stalemate</div><div>The enemy holds its ground.</div>', 'bad', T.stall);
      } else if (e.t === 'stageEnd') {
        const [txt, cls] = STAGE_R[e.r];
        const th = THEATERS[inp.stages[e.i].theater];
        const note = e.r === 'lost' && inp.stages[e.i].theater === 'space' && e.i < total - 1 ? '<div>The sky is lost: the landing will be strafed, with no support.</div>' : '';
        log(`<b class="${cls}">${esc(th.name)}: ${txt}</b>`);
        await banner(`<div class="kicker">${esc(th.name)}</div><div class="tc-big">${txt}</div>${note}`, cls, T.stageEnd);
      }
    }
  }

  c.running = true; c.stop = null; c.paused = false;
  play().then(() => true, (err) => { if (!(err instanceof Stop)) console.error(err); return false; }).then(() => {
    c.running = false;
    if (cur !== c || c.stop === 'cancel') return;     // left the screen
    finish(panel, ctx);
  });
}

function finish(panel, ctx) {
  const c = cur;
  c.done = true; c.stop = null;
  panel.innerHTML = '';
  panel.append(afterAction(ctx));
  if (!c.replay) G.holdCredits(0);
  c.replay = true;
  ctx.checkShip();
}

// After a promotion: what merged into the new hull's formations (rules.js mergeForHull) and what became whole units.
function mergedHtml(rep) {
  const mg = rep.merged; if (!mg) return '';
  const s = G.state(), before = new Map(cur.before.map(u => [u.uid, u])), now = new Map(((s && s.units) || []).map(u => [u.uid, u]));
  const nameOf = (uid) => esc((now.get(uid) || before.get(uid) || { name: 'a unit' }).name);
  const sizeTxt = (uid) => { const u = now.get(uid); return u && s ? ` <span class="small dim">(${esc(unitKind(u.type, sizeOf(s, u)))}, ${strOf(u)}/${sizeOf(s, u)})</span>` : ''; };
  const rows = [
    ...mg.combined.map(c => `<li><b>${nameOf(c.into)}</b>${sizeTxt(c.into)} took in ${c.from.map(nameOf).join(', ')}.</li>`),
    ...(mg.converted.length ? [`<li>Now whole units: ${mg.converted.map(uid => `<b>${nameOf(uid)}</b>${sizeTxt(uid)}`).join(', ')}. Their people's names stay on each unit's roster; from here on, losses are replaced by Reinforce.</li>`] : []),
  ];
  return `<section class="card merged"><h3>Your forces in their new berths</h3>${rows.length ? `<ul class="plain">${rows.join('')}</ul>
    <p class="small dim">Units of one type combined until the new, bigger berths were full; the higher-XP unit kept its equipment and the rest went to the Armory. People kept their designation, rank and experience.</p>` : '<p class="small">Everything fits the new berths as it is: nothing had to merge.</p>'}</section>`;
}

// Engine 9: what the battle did to the flagship (rules.js flagshipAfter), and the enemies that jumped to hyperspace.
function flagshipHtml(rep, isRun) {
  const f = rep.flagship; if (!f || (!f.fought && !f.repair && f.hullPct >= 100)) return '';
  const hull = HULL_BY_ID[rep.input.ship && rep.input.ship.hull], nm = hull ? hull.name : 'Flagship';
  const pct = (n) => (f.max ? Math.floor((n * 100) / f.max) : 0), tname = (id) => (TRACKS.find(t => t.id === id) || { name: id }).name;
  const bar = `<div class="bar hullbar"><i style="width:${Math.max(0, Math.min(100, f.hullPct))}%"></i></div>`;
  const rows = [];
  if (f.fought) rows.push(`<li>Hull in the fight: <b>${pct(f.start)}%</b> → <b class="${f.left <= 0 ? 'bad' : f.left < f.start ? 'warn' : 'good'}">${pct(f.left)}%</b> <span class="small dim">(${f.left} of ${f.max} points)</span></li>`);
  if (f.crippled) rows.push(`<li class="bad"><b>Crippled.</b> Her hull gave out, and the mission was lost with her.</li>`);
  if (f.lost.length) rows.push(`<li><span class="bad">Destroyed:</span> ${f.lost.map(l => `${esc(tname(l.track))} ${l.from} → ${l.to}`).join(', ')}. Rebuy them on the Flagship screen.</li>`);
  rows.push(f.repair ? `<li class="warn">Under repair: <b>${f.repair}</b> more mission${f.repair === 1 ? '' : 's'}. Until then she fights at half attack and half hull at most.</li>` : '');
  rows.push(f.owed ? `<li class="warn">No time for repairs: hull <b>${f.hullPct}%</b> as the mission left her. The yard's patch waits until the attack is over.</li>` : f.hullPct <= 0 ? '<li>Hull now <b class="bad">0%</b>: she cannot fight until repairs patch her up.</li>' : `<li>Hull after the yard's repairs: <b>${f.hullPct}%</b>.</li>`);
  return `<section class="card flagcard ${f.crippled ? 'bad' : ''}"><h3>${esc(nm)}</h3>${bar}<ul class="plain">${rows.join('')}</ul>${isRun ? '' : '<p class="small dim">Every completed mission patches the hull; a crippled ship is under repair for a few missions (the Medbay & Repair Bays speed this up).</p>'}</section>`;
}
function fledHtml(rep) {
  const fd = rep.fled; if (!fd || !fd.units.length) return '';
  const n = {}; for (const x of fd.units) { const d = ENEMY_BY_ID[x.type]; const k = d ? d.name : x.type; n[k] = (n[k] || 0) + 1; }
  return `<section class="card"><h3>Jumped to hyperspace</h3><p class="small">${Object.entries(n).map(([k, c]) => `${c > 1 ? `${c} × ` : ''}${esc(k)}`).join(', ')}.</p>
    <p class="small ${fd.lootPct < 100 ? 'warn' : 'dim'}">${fd.pct}% of the enemy fled instead of dying${fd.lootPct < 100 ? `: salvage and equipment chances were cut to <b>${fd.lootPct}%</b>` : ''}.</p></section>`;
}

// An attack on the flagship (section 13): what the defense cost or earned (rules.js defendAttack report.effects).
function effectsHtml(rep) {
  const at = rep.attack; if (!at || !rep.effects) return '';
  const tname = (id) => (TRACKS.find(t => t.id === id) || { name: id }).name;
  const line = (e) => ({
    reward: () => `<li class="good">Salvage from the wrecks: <b>${credits(e.materiel)}</b> materiel.</li>`,
    materiel: () => `<li class="bad">Stores and salvage lost in the fighting: <b>${credits(e.n)}</b> materiel.</li>`,
    bridge: () => (e.lost.length ? `<li class="bad">They held the bridge long enough to wreck ${e.lost.map(l => `${esc(tname(l.track))} ${l.from} → ${l.to}`).join(', ')}. Rebuy it on the Flagship screen.</li>` : '<li>They held the bridge, but found nothing they could wreck without stranding your people.</li>'),
    prisoner: () => `<li class="bad">The prisoner is gone, and the bounty with them: <b>${credits(e.credits)}</b> credits.</li>`,
    prototype: () => (e.item ? `<li class="bad">Stolen: <b>${esc(itemName(e.item))}</b>${e.from ? ` from ${esc(e.from)}` : ' from the Armory'}.</li>` : '<li>They found nothing worth stealing.</li>'),
    reactor: () => `<li class="bad">The reactor is damaged: hull <b>${e.hullPct}%</b>, under repair for ${e.repair} mission${e.repair === 1 ? '' : 's'}.</li>`,
    intel: () => `<li class="bad">They got the codes: your next <b>${e.missions}</b> Orders missions meet enemies ${e.pct}% stronger.</li>`,
  })[e.k]();
  const how = at.nofight ? '<p class="small bad">Nobody aboard was fit to fight: they had the run of the ship.</p>' : at.boarded === false ? '<p class="small good">No boarding craft got across: the fight never reached the corridors.</p>' : '';
  return `<section class="card attackfx"><h3>${esc(AT.ATTACK_KIND_NAME[at.kind])}${at.goal && at.kind === 'raid' ? `: ${esc(AT.GOAL_NAME[at.goal])}` : ''}</h3>${how}<ul class="plain">${rep.effects.map(line).join('')}</ul></section>`;
}
// A mission that brought an attack (rules.js runMission report.attack): the alarm, and the only way on.
function attackAlarm(rep) {
  const at = rep.attack, s = G.state(); if (!at || rep.effects || !s || !s.attack || s.attack.id !== at.id) return '';
  return `<div class="banner red attackbanner"><div class="kicker">Alert</div><div class="tc-big">${esc(AT.ATTACK_KIND_NAME[at.kind])}!</div>
    <p>${esc(AT.FACTION_FLAVOR[at.faction])} are hitting the ${esc(s.ship.name)} before anyone can heal or repair. ${esc(at.kind === 'raid' ? AT.GOAL_TEXT[at.goal] : AT.ATTACK_TEXT[at.kind])}</p>
    <button class="primary big" data-go="defend">Battle stations</button></div>`;
}

function afterAction(ctx) {
  const rep = cur.report, inp = rep.input, isAttack = !!(rep.attack && rep.effects), [title, cls] = (isAttack ? ATTACK_RESULT : RESULT)[rep.result], isRun = cur.sc.isRun, ended = cur.ended;
  const alarm = attackAlarm(rep);
  const isF = (type) => type && UNIT_BY_ID[type] && UNIT_BY_ID[type].arm !== 'infantry';
  // Named units: who was hit, by designation (and name, from the save or the Memorial), and any field promotion.
  const save = cur.sc.save(), memorial = (G.state() && G.state().memorial) || [];
  const who = (l, id, dead) => {
    const m = dead ? (save && save.memorial || memorial).find(x => x.kind === 'member' && x.id === id) : (() => { const u = save && unitById(save, l.uid); return u && u.members ? memberOf(u, id) : null; })();
    return `${esc(id)}${m && m.name ? ` “${esc(m.name)}”` : ''}${m && m.rank ? ` <span class="small dim">(${esc(rankName(l.type, m.rank))})</span>` : ''}`;
  };
  const named = (l) => {
    if (!l.hit || !l.hit.length) return '';
    const [k, w] = isF(l.type) ? ['Lost', 'Damaged'] : ['Killed', 'Wounded'];
    const dead = l.hit.filter(h => h.dead), hurt = l.hit.filter(h => !h.dead);
    return `${dead.length ? `<div class="small hitlist"><span class="bad">${k}:</span> ${dead.map(h => who(l, h.id, true)).join(', ')}</div>` : ''}${hurt.length ? `<div class="small hitlist"><span class="warn">${w}:</span> ${hurt.map(h => who(l, h.id, false)).join(', ')}</div>` : ''}`;
  };
  const promo = (l) => (l.promoted ? `<div class="small good">${esc(l.promoted.id)}${l.promoted.name ? ` “${esc(l.promoted.name)}”` : ''} promoted to ${esc(rankName(l.type, l.promoted.rank))} in the field.</div>` : '');
  const lossLine = (l) => {
    const [k, w] = isF(l.type) ? ['destroyed', 'damaged'] : ['killed', 'wounded'];
    if (l.destroyed) return `<b>${esc(l.name)}</b>: <span class="bad">destroyed for good</span>${l.dead ? ` (${l.dead} ${k})` : ''}. ${isRun ? 'Gone for the rest of the run.' : 'Struck from your forces: its berth is free, its rank is gone.'}${named(l)}`;
    const parts = [];
    if (l.wiped) parts.push('<span class="bad">wiped out</span>');
    if (l.dead) parts.push(`<span class="bad">${l.dead} ${k}</span>`);
    if (l.out) parts.push(`<span class="warn">${l.out} ${w}</span>`);
    return `<b>${esc(l.name)}</b>${parts.length ? ': ' + parts.join(', ') : ''}${l.wiped ? `<div class="small dim">Survives only through those ${l.out ? 'pulled out alive' : 'left aboard'}.</div>` : ''}${named(l)}${promo(l)}`;
  };
  const goneForGood = rep.losses.filter(l => l.destroyed);
  const destroyed = new Set(rep.losses.filter(l => l.destroyed).map(l => l.uid));
  const kia = new Set(rep.heroes.filter(h => h.fate === 'kia').map(h => h.id));
  const gained = inp.force.filter(f => (f.solo ? !kia.has(f.solo) : !destroyed.has(f.uid))).map(f => esc(f.solo ? HERO_BY_ID[f.solo].name : f.name));
  for (const f of inp.force) if (f.hero && !kia.has(f.hero.id)) gained.push(esc(HERO_BY_ID[f.hero.id].name));
  const FATE = { ok: ['returned unhurt', 'good'], wounded: [isRun ? 'wounded, sits out the next mission' : 'wounded, in the medbay', 'warn'], kia: ['killed in action', 'bad'] };
  const drop = (d) => d.kind === 'special' ? `New Special Order found: <b>${esc(d.name)}</b>`
    : d.kind === 'arc' ? `Story arc <b>${esc(d.arc)}</b>: next chapter, <b>${esc(d.name)}</b>, is in your orders`
    : `Story arc <b>${esc(d.arc)}</b> complete`;
  const got = rep.gear || [], salv = rep.salvaged || [], lost = rep.gearLost || [];
  const fromLine = (x) => `<div class="small dim">${esc(x.from)} carried it</div>`;
  const gearHtml = [
    got.length ? `<section class="card"><h3>Equipment recovered</h3><div class="ilist">${got.map(it => itemCard(it)).join('')}</div></section>` : '',
    salv.length ? `<section class="card"><h3>Recovered from the field</h3><div class="ilist">${salv.map(x => itemCard(x.item, { actions: fromLine(x) })).join('')}</div></section>` : '',
    lost.length ? `<section class="card"><h3>Lost with the unit</h3><div class="ilist">${lost.map(x => itemCard(x.item, { extra: 'lost', actions: fromLine(x) })).join('')}</div></section>` : '',
  ].join('');
  const stages = cur.sim ? cur.sim.stages.map((s, i) => `<span class="chip th-${s.theater}">${i + 1}. ${esc(THEATERS[s.theater].name)}: ${s.skipped ? '<b class="good">Not boarded</b>' : `<b class="${STAGE_R[s.result][1]}">${STAGE_R[s.result][0]}</b>`}</span>`).join('') : '';

  const box = el(`<div class="aar">
    <div class="aar-head ${cls}"><div class="kicker">After-action report · ${esc(inp.mission.name)} · ${esc(inp.mission.planet)}</div><div class="tc-big">${title}</div>${stages ? `<div class="chips">${stages}</div>` : ''}</div>
    ${alarm}${effectsHtml(rep)}
    ${rep.promoted ? `<div class="banner red"><b>Promoted.</b> Sector Command has given you ${esc(aAn(HULL_BY_ID[rep.promoted].name))}.</div>${mergedHtml(rep)}` : ''}
    ${isRun && ended ? `<div class="banner ${ended.how === 'complete' ? '' : 'red'}"><b>${ended.how === 'complete' ? 'Deep Strike complete.' : 'The Deep Strike is over.'}</b> ${ended.how === 'complete' ? `All ${ended.length} missions won.` : `${ended.wins} of ${ended.length} missions won.`} What the run earned has gone to your main account.</div>` : ''}
    ${rep.gambit && rep.gambit.taken ? `<section class="card gambit on ${rep.gambit.ok ? 'made' : 'missed'}"><div class="kicker">Gambit · ${esc(rep.gambit.name)}</div>
      <h3 class="${rep.gambit.ok ? 'good' : 'bad'}">${rep.gambit.ok ? 'Gambit made' : 'Gambit missed'}</h3>
      <ul class="plain gchecks">${rep.gambit.checks.map(c => `<li><span class="${c.ok ? 'good' : 'bad'}">${c.ok ? '✓' : '✕'}</span> ${esc(c.text)}</li>`).join('')}</ul>
      <p class="small">${rep.gambit.ok ? 'The bonus is in the reward below, with the item you were promised.' : rep.result === 'win' ? 'You won the mission, but the bet is lost: it pays no credits and no materiel.' : 'The mission was lost, and the bet with it.'}</p></section>` : ''}
    ${rep.gambit && !rep.gambit.taken && rep.result === 'win' ? `<p class="small dim">You left the ${esc(rep.gambit.name)} Gambit alone. ${rep.gambit.checks.every(c => c.ok) ? 'As it turned out, every objective was met.' : 'It would not have come off.'}</p>` : ''}
    ${goneForGood.length ? `<div class="banner red"><b>Destroyed for good:</b> ${goneForGood.map(l => esc(l.name)).join(', ')}. Everyone in ${goneForGood.length === 1 ? 'that unit' : 'those units'} fell and nobody was recovered.</div>` : ''}
    ${ordersLine(inp, rep)}
    <div class="aar-grid">
      <section class="card"><h3>Reward</h3><div class="big">${isAttack ? `<span class="matc"><b>${credits(rep.materiel)}</b> materiel</span>` : `<b>${credits(rep.credits)}</b> cr${rep.materiel ? ` · <span class="matc"><b>${credits(rep.materiel)}</b> materiel</span>` : ''}`}</div>
        ${isRun && rep.credits ? `<p class="small dim">Added to the run's winnings. ${RUN_CREDIT_PCT}% of them is paid to your account when the run ends.</p>` : ''}
        <p class="small">${gained.length ? `<b>+${rep.xp} xp</b> each: ${gained.join(', ')}` : 'No survivors to gain experience.'}</p>
        ${rep.result !== 'win' ? `<p class="small dim">${isAttack ? 'No salvage when they get what they came for; survivors still learn something.' : `No credits for a failed mission${isRun ? '' : '; survivors still learn something'}.`}</p>` : ''}</section>
      <section class="card"><h3>Casualties</h3>${rep.losses.length ? `<ul class="plain">${rep.losses.map(l => `<li>${lossLine(l)}</li>`).join('')}</ul><p class="small dim">${isRun ? (ended ? "They were the run's own: your main forces are untouched." : 'The wounded and damaged sit out the next mission, then return.') : 'The wounded and damaged return to duty after a spell in the medbay or repair bay.'}</p>` : '<p class="good">No casualties.</p>'}</section>
      ${flagshipHtml(rep, isRun)}${fledHtml(rep)}
      ${rep.heroes.length ? `<section class="card"><h3>Officers</h3><ul class="plain">${rep.heroes.map(h => `<li><b>${esc(HERO_BY_ID[h.id].name)}</b>: <span class="${FATE[h.fate][1]}">${FATE[h.fate][0]}</span></li>`).join('')}</ul></section>` : ''}
      ${gearHtml}
      ${rep.drops.length ? `<section class="card"><h3>Intelligence</h3><ul class="plain">${rep.drops.map(d => `<li>${drop(d)}</li>`).join('')}</ul></section>` : ''}
    </div>
    <div class="row">${alarm ? '<button class="primary" data-go="defend">Battle stations</button>' : isAttack ? '<button class="primary" data-go="bridge">Bridge</button><button data-go="forces">Forces</button><button data-go="flagship">Flagship</button>' : isRun
      ? (ended ? '<button class="primary" id="summary">See the run summary</button>' : '<button class="primary" data-go="strike">Choose your spoils</button>')
      : `<button class="primary" data-go="orders">Back to Orders</button><button data-go="forces">Forces</button>${got.length || salv.length ? '<button data-go="armory">Armory</button>' : ''}<button data-go="bridge">Bridge</button>`}${cur.sim ? '<button id="again">Watch again</button>' : ''}</div>
  </div>`);
  box.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => ctx.go(b.dataset.go); });
  const sum = box.querySelector('#summary');
  if (sum) sum.onclick = () => { strikeView.summary = true; ctx.go('strike'); };
  const again = box.querySelector('#again');
  if (again) again.onclick = () => { cur.done = false; ctx.render(); };
  return box;
}
