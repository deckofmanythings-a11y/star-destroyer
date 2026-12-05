// Bridge (home): the flagship, berths, career, the hull ladder and a way to the Orders screen.
import * as G from './state.js';
import { el, esc, credits } from './ui.js';
import { HULLS, HULL_BY_ID, berths, allTracksMaxed } from '../data/hulls.js';
import { ARMS } from '../data/combat.js';
import { countdown } from './parts.js';
import { hullArt } from './art.js';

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
    <div class="two-col">
      <section class="card"><h3>Service record</h3>
        <div class="record">
          <div><b>${st.missions}</b><span>Missions</span></div><div><b class="good">${st.wins}</b><span>Won</span></div>
          <div><b class="bad">${st.losses}</b><span>Lost</span></div><div><b class="warn">${st.withdrawn}</b><span>Withdrawn</span></div>
          <div><b>${credits(st.earned)}</b><span>Credits earned</span></div><div><b>${st.membersLost}</b><span>Men and machines lost</span></div>
          <div><b>${st.unitsLost}</b><span>Units destroyed</span></div><div><b>${st.heroesLost}</b><span>Officers fallen</span></div>
        </div></section>
      <section class="card"><h3>Chain of command</h3><ol class="ladder">${ladder}</ol>
        ${next ? `<p class="small dim">Max every Flagship system to earn a Proving Action for the ${esc(next.name)}.</p>` : '<p class="small dim">There is no bigger ship in the Navy.</p>'}</section>
    </div>
  </div>`));
  panel.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => go(b.dataset.go); });
}
