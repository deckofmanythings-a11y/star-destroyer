// Bridge (home): the flagship, berths, career, the hull ladder and a way to the Orders screen.
import * as G from './state.js';
import { el, esc, credits, toast } from './ui.js';
import { OFFLINE } from './api.js';
import { HULLS, HULL_BY_ID, berths, allTracksMaxed } from '../data/hulls.js';
import { ARMS } from '../data/combat.js';
import { countdown } from './parts.js';
import { hullArt } from './art.js';
import { RUN_COOLDOWN_MS } from '../data/run.js';
import { runReady } from '../game/rules.js';

// Deep Strike at a glance: the run under way, or which retired ships are ready.
function strikePanel(s) {
  const r = s.run, sch = `<span class="lbl">Prototype Schematics</span> <b>${s.schematics || 0}</b>`;
  let body;
  if (r) {
    body = `<h3>${esc(r.ship.name)} is on a run</h3>
      <p>${r.phase === 'spoils' ? `Mission ${r.step} of ${r.length} won: spoils to choose.` : `${r.step === r.length - 1 ? 'Final Objective' : `Mission ${r.step + 1} of ${r.length}`} awaits. ${r.wins} won so far.`}</p>
      <button class="primary" data-go="strike">Continue the run</button>`;
  } else if (s.pastShips.length) {
    const now = G.now(), ready = s.pastShips.filter(p => runReady(p, now));
    const next = s.pastShips.filter(p => !runReady(p, now)).sort((a, b) => a.sortieAt - b.sortieAt)[0];
    body = `<h3>${ready.length ? `${ready.length} retired ship${ready.length === 1 ? '' : 's'} ready` : 'Every retired ship is refitting'}</h3>
      <p class="small">${ready.length ? `Ready: ${ready.map(p => esc(p.name)).join(', ')}` : ''}${next ? `${ready.length ? ' · ' : ''}<span class="dim">${esc(next.name)} refitting, done in ${countdown(next.sortieAt + RUN_COOLDOWN_MS, true)}</span>` : ''}</p>
      <button ${ready.length ? 'class="primary"' : ''} data-go="strike">Deep Strike</button>`;
  } else {
    body = `<p class="small dim">Unlocks when you earn your first new flagship: your old ship can then go out on short, brutal runs for rewards you cannot get anywhere else.</p>
      <button data-go="strike">What is Deep Strike?</button>`;
  }
  return `<section class="card strikepanel"><div class="spread"><div class="kicker">Deep Strike</div><div>${sch}</div></div>${body}</section>`;
}

export function renderBridge(panel, { go }) {
  const s = G.state(), hull = HULL_BY_ID[s.ship.hull], cap = berths(s.ship), used = G.berthsUsed(), t = G.tier();
  const st = s.stats, next = G.nextHull();
  const proving = s.cards.find(c => c.kind === 'proving');
  const ready = s.units.filter(u => G.active(u) > 0).length;

  const berthRow = ['infantry', 'fighter', 'armor', 'hero'].map(a =>
    `<div class="berth"><span class="lbl">${ARMS[a]}</span><b>${used[a]}<span class="dim">/${cap[a]}</span></b></div>`).join('');

  const ladder = HULLS.map((h, i) => {
    const past = s.pastShips.filter(p => p.hull === h.id);
    const cls = i === t ? 'now' : i < t ? 'past' : 'future';
    const names = i === t ? esc(s.ship.name || 'unnamed') : past.map(p => esc(p.name)).join(', ');
    return `<li class="${cls}"><span class="rung" data-n="${i + 1}"></span><div><b>${esc(h.short)}</b><span class="small dim"> ${esc(h.len)}</span>
      <div class="small">${names ? names : i > t ? '<span class="dim">not yet earned</span>' : ''}</div></div></li>`;
  }).join('');

  panel.append(el(`<div class="bridge">
    ${proving && allTracksMaxed(s.ship) ? `<div class="banner red"><b>Every system aboard is at its limit.</b> A Proving Action for ${next ? 'the ' + esc(next.name) : 'your next command'} is in your orders. Win it to be given a bigger ship. <button class="primary" data-go="orders">To the Orders</button></div>` : ''}
    <section class="flag card">${hullArt(hull.id)}
      <div class="kicker">Flagship</div>
      <div class="shipname-big">${esc(s.ship.name || '— unnamed —')}</div>
      <div class="hullline">${esc(hull.name)} · ${esc(hull.len)}</div>
      <div class="berths">${berthRow}</div>
      <div class="spread flagfoot">
        <div><span class="lbl">Credits</span> <b class="big">${credits(G.shownCredits())}</b></div>
        <div><span class="lbl">Materiel</span> <b class="big matc">${credits(G.shownMateriel())}</b></div>
        <div><span class="lbl">Special Orders in hand</span> <b class="big">${s.cards.length}</b></div>
        <div><span class="lbl">Units fit for duty</span> <b class="big">${ready}<span class="dim">/${s.units.length}</span></b></div>
      </div>
    </section>
    <section class="cta card">
      <div class="kicker">Mission board</div>
      <h2>${s.board.offers.length} mission${s.board.offers.length === 1 ? '' : 's'} awaiting orders</h2>
      <p class="dim">New orders in ${countdown(s.board.until)}.</p>
      <button class="primary big" data-go="orders">Open the Orders</button>
    </section>
    ${strikePanel(s)}
    <div class="two-col">
      <section class="card"><h3>Service record</h3>
        <div class="record">
          <div><b>${st.missions}</b><span>Missions</span></div><div><b class="good">${st.wins}</b><span>Won</span></div>
          <div><b class="bad">${st.losses}</b><span>Lost</span></div><div><b class="warn">${st.withdrawn}</b><span>Withdrawn</span></div>
          <div><b>${credits(st.earned)}</b><span>Credits earned</span></div><div><b>${st.membersLost}</b><span>Men and machines lost</span></div>
          <div><b>${st.unitsLost}</b><span>Units destroyed</span></div><div><b>${st.heroesLost}</b><span>Officers fallen</span></div>
          ${st.attacks ? `<div><b>${st.attacks}</b><span>Attacks on the flagship</span></div><div><b class="good">${st.attacksWon || 0}</b><span>Repelled</span></div>` : ''}
        </div>${s.intelLeak ? `<p class="small warn">Your codes are compromised: the next ${s.intelLeak} Orders mission${s.intelLeak === 1 ? '' : 's'} meet${s.intelLeak === 1 ? 's' : ''} enemies stronger than usual.</p>` : ''}</section>
      <section class="card"><h3>Chain of command</h3><ol class="ladder">${ladder}</ol>
        ${next ? `<p class="small dim">Max every Flagship system to earn a Proving Action for the ${esc(next.name)}.</p>` : '<p class="small dim">There is no bigger ship in the Navy.</p>'}</section>
    </div>
  </div>`));
  panel.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => go(b.dataset.go); });
  if (OFFLINE) devAttackTool(panel, go);
}

// Local dev server only (scripts/dev-server.mjs devAttack): force an attack on the flagship of a chosen kind.
function devAttackTool(panel, go) {
  const box = el(`<section class="card devtool"><div class="kicker">Dev · offline only</div><h3>Force an attack on the flagship</h3>
    <div class="row small">
      <select id="dk"><option value="assault">Fleet assault</option><option value="boarding">Boarding action</option><option value="raid">Infiltration</option></select>
      <select id="df"><option value="rebels">Rebels</option><option value="pirates">Pirates</option></select>
      <select id="dg"><option value="prisoner">Prisoner</option><option value="prototype">Prototype</option><option value="reactor">Reactor</option><option value="intel">Intel</option></select>
      <select id="dd"><option value="2">2 stars</option><option value="3" selected>3 stars</option><option value="4">4 stars</option></select>
      <select id="dw" title="Who counts as having gone on the mission (they arrive late aboard)"><option value="none">Nobody went</option><option value="some">Two thirds went</option><option value="all">Everyone went</option></select>
      <button class="mini" id="dgo">Attack!</button></div></section>`);
  const v = (id) => box.querySelector('#' + id).value;
  box.querySelector('#dgo').onclick = async () => {
    try { await G.act('devAttack', { kind: v('dk'), faction: v('df'), goal: v('dg'), diff: +v('dd'), went: v('dw') }); go('defend'); }
    catch (e) { toast(e.message); }
  };
  panel.querySelector('.bridge').append(box);
}
