// Orders: the mission board (redealt on a timer) and the Special Orders held in hand.
import * as G from './state.js';
import { el, credits, toast } from './ui.js';
import { NEW_ORDERS_COST } from '../data/economy.js';
import { missionCard, countdown } from './parts.js';
import { planMission } from './planner.js';

export function renderOrders(panel, { go, run, render }) {
  const s = G.state(), cost = NEW_ORDERS_COST[G.tier()];
  const order = { proving: 0, arc: 1, special: 2 };
  const cards = s.cards.slice().sort((a, b) => order[a.kind] - order[b.kind]);
  const wrap = el(`<div>
    <div class="spread head"><div><h2>Mission board</h2><div class="small dim">New orders from Sector Command in ${countdown(s.board.until)}. A board mission is gone once attempted.</div></div>
      <button id="redeal" ${G.shownCredits() < cost ? 'disabled title="Not enough credits"' : ''}>Request new orders · ${credits(cost)} cr</button></div>
    <div class="grid missions">${s.board.offers.map(m => missionCard(m)).join('') || '<div class="dim">No missions on the board. Request new orders, or wait for the next redeal.</div>'}</div>
    <h2 class="sect">Special Orders</h2>
    <p class="small dim">Found on won missions and in requisitions. They do not expire: a card stays in your hand until you win it.</p>
    <div class="grid missions">${cards.map(m => missionCard(m)).join('') || '<div class="dim">No Special Orders in hand.</div>'}</div>
  </div>`);
  wrap.querySelector('#redeal').onclick = async () => {
    if (await run(() => G.act('newOrders'))) { toast('Sector Command has sent new orders.'); render(); }
  };
  wrap.querySelectorAll('[data-mission]').forEach(c => { c.onclick = () => { planMission(c.dataset.mission); go('plan'); }; });
  panel.append(wrap);
}
