// Forces: every unit and officer aboard, by arm, with reinforce / dismiss / rename / leaders, and a
// Recruit panel per arm. The unit and officer cards and the leader pickers are shared with Deep
// Strike: with ctx.sc = RUN (scope.js) they show and change the run's force instead, and leave out
// what a run does not allow (reinforce, dismiss, rename).
import * as G from './state.js';
import { el, esc, credits, toast, modal, closeModal } from './ui.js';
import { UNITS, UNIT_BY_ID } from '../data/units.js';
import { HERO_BY_ID, HERO_RARITY, HERO_AURA_PER_LVL, HERO_SOLO_PER_LVL } from '../data/heroes.js';
import { HULLS, berths, timerPct } from '../data/hulls.js';
import { REINFORCE_MS } from '../data/economy.js';
import { vetOf } from '../data/combat.js';
import { leaderOf, unitById } from '../game/rules.js';
import { ARM_ORDER, ARMS, aAn, token, pips, unitStatus, vetTag, xpProgress, countdown, returnText } from './parts.js';
import { scopeOf } from './scope.js';
import { slotsHtml, kitSummary, bindSlots } from './gear-ui.js';
import { unitArt } from './art.js';

let tab = 'infantry';
const TABS = [...ARM_ORDER, 'hero'];

export function renderForces(panel, ctx) {
  const s = G.state(), cap = berths(s.ship), used = G.berthsUsed();
  const wrap = el(`<div class="forces">
    <div class="tabs">${TABS.map(a => `<button data-tab="${a}" class="${a === tab ? 'on' : ''}">${ARMS[a]} <span class="small">${used[a]}/${cap[a]}</span></button>`).join('')}</div>
    <div id="tabbody"></div></div>`);
  const body = wrap.querySelector('#tabbody');
  wrap.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => { tab = b.dataset.tab; ctx.render(); }; });
  if (tab === 'hero') heroTab(body, ctx, used, cap);
  else armTab(body, ctx, tab, used, cap);
  panel.append(wrap);
}

// One unit as a card: strength, veterancy, kit, leader and what can be done with it.
export function unitCard(u, ctx) {
  const sc = scopeOf(ctx), s = sc.save(), arm = UNIT_BY_ID[u.type].arm;
  const repMin = Math.round((REINFORCE_MS * timerPct(s.ship)) / 100 / 60000);
  const [k, w] = arm === 'infantry' ? ['killed', 'wounded'] : ['destroyed', 'in repair'];
  const st = unitStatus(u, sc), d = st.def, lead = leaderOf(s, u.uid), xp = xpProgress(u.xp);
  const canLead = s.heroes.some(h => HERO_BY_ID[h.id].leads.includes(arm));
  const store = sc.isRun ? "the run's stock" : 'the Armory';
  return `<div class="card unit" data-u="${esc(u.uid)}">${unitArt(u.type)}
    <div class="uhead">${token(d.short, d.arm, 'lg')}<div class="grow">${sc.isRun ? `<b class="uname">${esc(u.name)}</b>` : `<a href="#" class="uname" data-rename="${esc(u.uid)}" title="Rename">${esc(u.name)}</a>`}
      <div class="small dim">${esc(d.name)}</div></div>${vetTag(st.vet)}</div>
    <div class="bar xp" title="${xp.text}"><i style="width:${xp.pct}%"></i></div><div class="small dim">${xp.text}</div>
    ${pips(st.fit, st.rec, st.lost)}
    <div class="small">${st.fit} fit${st.rec ? ` · <span class="warn">${st.rec} ${w}, ${sc.isRun ? '' : 'first '}${returnText(st.soonest, sc)}</span>` : ''}${st.lost ? ` · <span class="bad">${st.lost} ${k}</span>` : ''}</div>
    <div class="small">Efficacy <b class="${st.eff < 100 ? 'warn' : 'good'}">${st.eff}%</b> <span class="dim">(full while no more than ${d.slack} of ${d.size} are out)</span></div>
    ${slotsHtml(u)}${kitSummary(u)}
    <div class="small">${lead ? `Leader: <b>${esc(HERO_BY_ID[lead.id].name)}</b>${lead.woundedUntil > sc.clock() ? ' <span class="warn">(wounded)</span>' : ''}` : '<span class="dim">No leader</span>'}</div>
    <div class="row acts">
      ${!sc.isRun && u.str < d.size ? `<button data-reinf="${esc(u.uid)}" title="Replacements arrive in about ${repMin} min and dilute the unit's experience">Reinforce · ${credits(G.reinforceCost(u))} cr</button>` : ''}
      ${canLead ? `<button data-lead="${esc(u.uid)}">${lead ? 'Change leader' : 'Assign leader'}</button>` : ''}
      <button data-auto="${esc(u.uid)}" title="Fill each slot with the best item in ${store} (never swaps environment kits)">Auto-equip</button>
      ${sc.isRun ? '' : `<button class="danger" data-dismiss="${esc(u.uid)}">Dismiss</button>`}
    </div></div>`;
}

// Wire the buttons unitCard() and heroCard() draw.
export function bindForceCards(root, ctx) {
  const sc = scopeOf(ctx), unit = (uid) => unitById(sc.save(), uid);
  root.querySelectorAll('[data-reinf]').forEach(b => { b.onclick = async () => { if (await ctx.run(() => G.act('reinforce', { unit: b.dataset.reinf }))) { toast('Replacements are on their way.'); ctx.render(); } }; });
  root.querySelectorAll('[data-dismiss]').forEach(b => { b.onclick = () => confirmDismiss(ctx, unit(b.dataset.dismiss)); });
  root.querySelectorAll('[data-rename]').forEach(a => { a.onclick = (e) => { e.preventDefault(); renameUnit(ctx, unit(a.dataset.rename)); }; });
  root.querySelectorAll('[data-lead]').forEach(b => { b.onclick = () => pickLeader(ctx, unit(b.dataset.lead)); });
  root.querySelectorAll('[data-relieve]').forEach(b => { b.onclick = async () => { if (await ctx.run(() => G.act(sc.act.assignHero, { hero: b.dataset.relieve, unit: null }))) ctx.render(); }; });
  root.querySelectorAll('[data-assign]').forEach(b => { b.onclick = () => assignFor(ctx, sc.save().heroes.find(h => h.uid === b.dataset.assign)); });
  bindSlots(root, ctx);
}

function armTab(body, ctx, arm, used, cap) {
  const s = G.state();
  const list = s.units.filter(u => UNIT_BY_ID[u.type].arm === arm);
  const repMin = Math.round((REINFORCE_MS * timerPct(s.ship)) / 100 / 60000);
  const cardOf = (u) => unitCard(u, ctx);
  const t = G.tier();
  const rec = UNITS.filter(d => d.arm === arm && d.buy).map(d => {
    const why = d.tier > t ? `Needs ${aAn(HULLS[d.tier].name)}` : used[arm] >= cap[arm] ? 'No free berth' : G.shownCredits() < d.cost ? 'Not enough credits' : '';
    return `<div class="card rec ${why ? 'off' : ''}">${unitArt(d.id)}<div class="uhead">${token(d.short, d.arm, 'lg')}<div class="grow"><b>${esc(d.name)}</b><div class="small dim">${esc(d.desc)}</div></div></div>
      ${statLine(d)}
      <div class="spread"><span><b>${credits(d.cost)}</b> cr</span><button class="primary" data-recruit="${d.id}" ${why ? 'disabled' : ''}>${why ? esc(why) : 'Recruit'}</button></div></div>`;
  }).join('');

  body.append(el(`<div>
    <div class="spread head"><h2>${ARMS[arm]}</h2><span class="lbl">Berths ${used[arm]}/${cap[arm]}</span></div>
    ${list.length ? '' : '<p class="dim">None aboard.</p>'}
    <div class="grid">${list.map(cardOf).join('')}</div>
    <p class="small dim">Reinforcing fills every empty place at once. Replacements arrive about ${repMin} min later, and green recruits dilute the unit's experience.</p>
    <h2 class="sect">Recruit</h2>
    ${cap[arm] === 0 ? '<p class="small dim">This hull has no berths for that arm. Upgrade the flagship, or win a bigger ship.</p>' : ''}
    <div class="grid">${rec || '<p class="dim">Nothing to recruit directly.</p>'}</div>
    <p class="small dim">Other types come only from Requisition.</p></div>`));

  body.querySelectorAll('[data-recruit]').forEach(b => { b.onclick = async () => { const r = await ctx.run(() => G.act('recruit', { type: b.dataset.recruit })); if (r) { toast(`${r.unit ? r.unit.name : 'A new unit'} reports aboard.`); ctx.render(); } }; });
  bindForceCards(body, ctx);
}

export const statLine = (d) => `<div class="statline"><span><b>${d.size}</b>members</span><span><b>${d.mhp}</b>hp each</span><span><b>${d.atk}</b>attack</span><span><b>${d.armor}</b>armor</span><span><b>${d.spd}</b>speed</span></div>
  ${d.vs ? `<div class="small dim">${Object.entries(d.vs).map(([a, p]) => `${p}% vs ${a}`).join(' · ')}</div>` : ''}${d.support ? `<div class="small dim">Air strike at ${d.support}% of attack</div>` : ''}`;

function confirmDismiss(ctx, u) {
  const box = el(`<div class="box"><h3>Dismiss ${esc(u.name)}?</h3><p>The unit is struck off the roll and its berth is freed. Its experience is lost; its equipment goes back to the Armory. Sector Command refunds <b>${credits(G.dismissRefund(u))} cr</b>.</p>
    <div class="row"><button class="primary danger" id="y">Dismiss</button><button id="n">Keep</button></div></div>`);
  box.querySelector('#n').onclick = closeModal;
  box.querySelector('#y').onclick = async () => { closeModal(); if (await ctx.run(() => G.act('dismiss', { unit: u.uid }))) { toast(`${u.name} dismissed.`); ctx.render(); } };
  modal(box);
}

function renameUnit(ctx, u) {
  const box = el(`<div class="box"><h3>Rename unit</h3><form><input id="nm" maxlength="28" minlength="2" required value="${esc(u.name)}" style="width:100%">
    <div class="row" style="margin-top:10px"><button class="primary">Save</button><button type="button" id="n">Cancel</button></div><div class="small bad" id="err"></div></form></div>`);
  box.querySelector('#n').onclick = closeModal;
  box.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    try { await G.act('rename', { unit: u.uid, name: box.querySelector('#nm').value }); closeModal(); ctx.render(); }
    catch (er) { box.querySelector('#err').textContent = er.message; }
  };
  modal(box);
  box.querySelector('#nm').select();
}

export function pickLeader(ctx, u) {
  const sc = scopeOf(ctx), arm = UNIT_BY_ID[u.type].arm, s = sc.save();
  const fit = s.heroes.filter(h => HERO_BY_ID[h.id].leads.includes(arm));
  const box = el(`<div class="box"><h3>Leader for ${esc(u.name)}</h3>
    <p class="small dim">A leader gives the unit an aura and goes into battle with it. One leader per unit; assigning a hero moves them from any unit they lead now.</p>
    <div class="pickl">${fit.map(h => { const d = HERO_BY_ID[h.id], cur = h.unit ? unitById(s, h.unit) : null; return `<button data-h="${esc(h.uid)}" class="${h.unit === u.uid ? 'on' : ''}">
      <b>${esc(d.name)}</b> <span class="small">+${d.aura.atk + HERO_AURA_PER_LVL * vetOf(h.xp)}% atk, +${d.aura.armor} armor</span>
      <span class="small dim">${cur ? `now leading ${esc(cur.name)}` : 'unassigned'}${h.woundedUntil > sc.clock() ? ' · wounded' : ''}</span></button>`; }).join('')}</div>
    <div class="row">${leaderOf(s, u.uid) ? '<button id="relieve">Relieve current leader</button>' : ''}<button id="n">Cancel</button></div></div>`);
  box.querySelector('#n').onclick = closeModal;
  box.querySelectorAll('[data-h]').forEach(b => { b.onclick = async () => { closeModal(); if (await ctx.run(() => G.act(sc.act.assignHero, { hero: b.dataset.h, unit: u.uid }))) ctx.render(); }; });
  const rl = box.querySelector('#relieve');
  if (rl) rl.onclick = async () => { closeModal(); if (await ctx.run(() => G.act(sc.act.assignHero, { hero: leaderOf(s, u.uid).uid, unit: null }))) ctx.render(); };
  modal(box);
}

// One officer as a card.
export function heroCard(h, ctx) {
    const sc = scopeOf(ctx), s = sc.save(), now = sc.clock();
    const d = HERO_BY_ID[h.id], lvl = vetOf(h.xp), xp = xpProgress(h.xp), u = h.unit ? unitById(s, h.unit) : null;
    const store = sc.isRun ? "the run's stock" : 'the Armory';
    return `<div class="card hero rar-${d.rar}">
      <div class="uhead">${token('HERO', 'hero', 'lg')}<div class="grow"><b class="hname">${esc(d.name)}</b><div class="small dim">${esc(d.title)}</div></div>
        <div class="right"><span class="rar">${HERO_RARITY[d.rar].name}</span><div class="small dim">${d.canon ? 'Canon' : 'Original'}</div></div></div>
      <div class="small">Level <b>${lvl}</b> · ${xp.text}</div><div class="bar xp"><i style="width:${xp.pct}%"></i></div>
      <div class="small">${d.leads.length ? `Leads ${d.leads.map(a => ARMS[a]).join(', ')}: <b>+${d.aura.atk + HERO_AURA_PER_LVL * lvl}% attack, +${d.aura.armor} armor</b>` : '<span class="dim">Leads no one: works alone</span>'}</div>
      <div class="small">Solo: ${d.solo.atk} attack (+${HERO_SOLO_PER_LVL * lvl}%) · ${d.solo.armor} armor · ${d.solo.hp} hp · ${d.solo.spd} speed</div>
      <div class="small">${h.woundedUntil > now ? `<span class="warn">Wounded, ${sc.isRun ? returnText(h.woundedUntil, sc) : `in the medbay for ${countdown(h.woundedUntil)}`}</span>` : '<span class="good">Fit for duty</span>'}</div>
      <div class="small">${u ? `Leading <b>${esc(u.name)}</b>` : '<span class="dim">Not leading a unit</span>'}</div>
      ${slotsHtml(h)}${kitSummary(h)}
      <div class="small dim">While leading a unit, a hero's gear only protects the hero (survival). All of it counts when the hero goes alone.</div>
      <div class="row acts">${d.leads.length ? `<button data-assign="${esc(h.uid)}">${u ? 'Reassign' : 'Assign'}</button>` : ''}${u ? `<button data-relieve="${esc(h.uid)}">Relieve</button>` : ''}
        <button data-auto="${esc(h.uid)}" title="Fill each slot with the best item in ${store}">Auto-equip</button></div></div>`;
}

function heroTab(body, ctx, used, cap) {
  const s = G.state(), card = (h) => heroCard(h, ctx);
  body.append(el(`<div>
    <div class="spread head"><h2>Heroes</h2><span class="lbl">Berths ${used.hero}/${cap.hero}</span></div>
    <p class="small dim">Officers either lead a unit (it gets their aura, and they share its danger) or go alone into Ground, Objective and Covert stages. They can be killed. Officers join only through an Imperial Command Dispatch in Requisition.</p>
    <div class="grid">${s.heroes.map(card).join('') || '<p class="dim">No officers aboard.</p>'}</div></div>`));
  bindForceCards(body, ctx);
}

export function assignFor(ctx, h) {
  const sc = scopeOf(ctx), d = HERO_BY_ID[h.id], s = sc.save();
  const units = s.units.filter(u => d.leads.includes(UNIT_BY_ID[u.type].arm));
  const box = el(`<div class="box"><h3>${esc(d.name)}: lead which unit?</h3>
    <div class="pickl">${units.map(u => { const l = leaderOf(s, u.uid); return `<button data-u="${esc(u.uid)}" class="${h.unit === u.uid ? 'on' : ''}">${token(UNIT_BY_ID[u.type].short, UNIT_BY_ID[u.type].arm, 'sm')} <b>${esc(u.name)}</b>
      <span class="small dim">${l && l.uid !== h.uid ? `replaces ${esc(HERO_BY_ID[l.id].name)}` : ''}</span></button>`; }).join('') || '<p class="dim">No unit of a kind this officer leads.</p>'}</div>
    <div class="row"><button id="n">Cancel</button></div></div>`);
  box.querySelector('#n').onclick = closeModal;
  box.querySelectorAll('[data-u]').forEach(b => { b.onclick = async () => { closeModal(); if (await ctx.run(() => G.act(sc.act.assignHero, { hero: h.uid, unit: b.dataset.u }))) ctx.render(); }; });
  modal(box);
}
