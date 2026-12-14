// Requisition: server-rolled boosters. The reveal is pure show: the pull is already decided.
// Named packs (0.9.0) bring one recruit; when more than one unit (or a new berth) could take them,
// the Captain picks the seat, here or later from the banner main.js shows on every screen.
import * as G from './state.js';
import { el, esc, credits, modal, closeModal, toast } from './ui.js';
import { GEAR_MAX } from '../data/economy.js';
import { UNIT_BY_ID, berthSize, canCarry } from '../data/units.js';
import { HULL_BY_ID } from '../data/hulls.js';
import { HEROES, HERO_BY_ID, HERO_RARITY } from '../data/heroes.js';
import { VET_NAMES, vetOf } from '../data/combat.js';
import { itemName, RARITY_ORDER } from '../data/gear.js';
import { packsFor, packPrice, seatableTypes, seatsFor, sizeOf, unitById, unitLeader, freeBerth, newBerthTypes, dismissRefund, dismiss, dismissMember, seatRecruit as seatRule } from '../game/rules.js';
import { ARMS, ARM_ONE, aAn, token, cardKindLabel, typeLabel, unitKind, formationWord, rankTag, rankName, vetTag } from './parts.js';
import { statLine } from './forces.js';
import { itemCard, itemChip, rarityOf } from './gear-ui.js';

const GLYPH = { infantry: 'TK', fighter: 'TIE', armor: 'AT', hero: '★', gear: 'KIT' };
const KICKER = { ...ARMS, gear: 'Equipment' };

export function renderRequisition(panel, ctx) {
  const s = G.state(), hull = HULL_BY_ID[s.ship.hull];
  const pack = (p) => {
    const price = packPrice(s, p), named = p.level === 'named';
    const why = packWhy(s, p, G.shownCredits()), can = named ? seatableTypes(s, p.arm) : [];
    const pool = !p.table ? [] : named ? p.table.filter(([id]) => can.includes(id)) : p.table.filter(([id]) => canCarry(s.ship.hull, id));
    const odds = pool.map(([id]) => named ? typeLabel(id) : unitKind(id, berthSize(s.ship.hull, id))).join(', ');
    return `<div class="booster arm-${p.arm} ${why ? 'off' : ''}">
      <div class="bglyph">${GLYPH[p.arm]}</div>
      <div class="kicker">${KICKER[p.arm] || ''}</div><h3>${esc(p.name)}</h3>
      <p class="small">${esc(p.desc)}</p>
      ${named ? `<p class="small dim">${odds ? `Can roll now: ${esc(odds)}. Only types you have a seat for.` : 'Nowhere to seat a recruit: dismiss someone, or upgrade for another berth.'}</p>`
        : odds ? `<p class="small dim">Sized for ${esc(aAn(hull.short))}: ${esc(odds)}</p>` : ''}
      ${p.arm === 'gear' ? `<p class="small dim">Only for arms you can use. No berth needed. Armory stock ${(s.gear || []).length}/${GEAR_MAX}.</p>` : ''}
      <div class="spread"><b class="price">${credits(price)} cr</b><span class="buy">${why ? '' : qtyStepper()}<button class="primary" data-pack="${p.id}" ${why ? 'disabled' : ''}>${why ? esc(why) : 'Requisition'}</button></span></div>
    </div>`;
  };
  const wrap = el(`<div><div class="spread head"><h2>Requisition</h2><span class="small dim">What Sector Command issues to ${esc(aAn(hull.short))}. Soldiers, pilots and crews come one at a time until your ship is big enough for whole units. Any requisition can also hold a Special Order.</span></div>
    <div class="boosters">${packsFor(s).map(pack).join('')}</div></div>`);
  wrap.querySelectorAll('[data-pack]').forEach(b => {
    const p = packsFor(s).find(x => x.id === b.dataset.pack), card = b.closest('.booster');
    if (b.disabled || !p) return;
    const plan = batchPlan(s, p, G.shownCredits());
    if (!(QTY[p.id] <= plan.max)) QTY[p.id] = 1;            // a lower maximum than the remembered choice: back to 1
    paintQty(card, plan, QTY[p.id]);
    card.querySelectorAll('[data-qd]').forEach(q => { q.onclick = () => { QTY[p.id] = Math.max(1, Math.min(plan.max, QTY[p.id] + +q.dataset.qd)); paintQty(card, plan, QTY[p.id]); }; });
    b.onclick = () => { if (batching) return; const n = QTY[p.id] || 1; QTY[p.id] = 1; if (n > 1) requisitionBatch(p.id, n, ctx, wrap, b); else requisition(p.id, ctx); };
  });
  panel.append(wrap);
}

// Why a pack cannot be opened now ('' = it can), given the credits to spend. s may be a scratch copy of the save.
function packWhy(s, p, cr) {
  let why = '';
  if (p.arm === 'gear') { if ((s.gear || []).length + (p.items || 0) > GEAR_MAX) why = 'Armory full: issue or scrap gear'; }
  else if (p.level === 'named') {
    if (s.recruit) why = 'Seat your last recruit first';
    else if (!seatableTypes(s, p.arm).length) why = 'No open seat';
  } else if (!freeBerth(s, p.arm)) why = p.arm === 'hero' ? 'No free hero berth' : `No free ${ARM_ONE[p.arm]} berth`;
  else if (p.arm === 'hero' && s.heroes.length >= HEROES.length) why = 'Every officer already serves aboard';
  if (!why && cr < packPrice(s, p)) why = 'Not enough credits';
  return why;
}

// Open a pack and show what came out. The units aboard before the call are remembered, so the reveal knows
// for certain which unit the pull created (only that one may be dismissed by Dismiss & reroll).
async function requisition(packId, ctx) {
  const before = new Set(G.state().units.map(u => u.uid));
  const r = await ctx.run(() => G.act('pack', { pack: packId }));
  // No pull (an error, already shown): never leave an old reveal up; show the pack screen as the save now stands.
  if (r && r.pulled) reveal(r, ctx, packId, before); else { closeModal(); if (G.state()) ctx.render(); }
}

// ---------- Dismiss & reroll (0.12.1) ----------
// Spec (the Unity client ports this as is). Client only: it chains server actions that already exist.
// Which reveals offer it: only a pull that created a NEW unit, checked against the unit uids aboard before
// the pack call, and only while that unit is still exactly as the pull left it:
//   1. whole-unit pack (pulled.kind 'unit'): the new unit is still aboard.
//        chain: dismiss { unit: uid }  (refunds dismissRefund(unit), as Forces does), then pack { pack: same id }.
//   2. named pack, recruit seated in a new unit (pulled.kind 'recruit', pulled.unit not aboard before): that
//      unit still holds only this recruit.
//        chain: dismissMember { unit: uid, member: id }  (no refund; the last one out takes the unit), then pack.
//   3. named pack, recruit waiting for a seat (save.recruit is this member) and a new unit is among the seats
//      (seatsFor includes 'new').
//        chain: seatRecruit { seat: 'none' }  (sent home, no refund), then pack.
//   Never offered for a recruit seated in a unit that already existed, a hero pack, or an Armory Crate.
// Whatever else the pull gave stays: an item the recruit brought (in the Armory), a Special Order card.
// Label: "Dismiss & reroll · <net> cr" (case 3: "Turn away & reroll"), net = current pack price - refund;
//   with a refund the label says "net" and the title shows both. No confirmation: the button is the confirmation.
// Disabled (reason in the title and in the label) when, after the dismissal is applied to a scratch copy of
//   the save, the pack could not be opened (same checks as the pack button, credits = shown credits + refund).
//   It also stays disabled for REROLL_ARM_MS after a reveal appears, so a double click cannot reroll by accident.
// On click: re-check the guard against the current save (if it no longer holds, nothing is dismissed and the
//   reveal closes); run the dismissal; if that fails, show the error, close the reveal, fetch the save ('me')
//   and show the pack screen;
//   then the pack call: a pull shows its reveal in place (with the button again); a failure shows the error and
//   leaves the player on the pack screen with the save refreshed (the unit is gone, any refund is in).
const REROLL_ARM_MS = 500;
function rerollPlan(r, packId, before) {
  const s = G.state(), p = r.pulled, pk = packsFor(s).find(x => x.id === packId);
  if (!pk || !p || !before) return null;
  let step, refund = 0, verb = 'Dismiss';
  if (p.kind === 'unit') {
    const u = unitById(s, p.unit.uid); if (!u || before.has(u.uid)) return null;
    step = ['dismiss', { unit: u.uid }]; refund = dismissRefund(u);
  } else if (p.kind === 'recruit' && p.unit) {
    const u = unitById(s, p.unit.uid);
    if (!u || before.has(u.uid) || !u.members || u.members.length !== 1 || u.members[0].id !== p.member.id) return null;
    step = ['dismissMember', { unit: u.uid, member: p.member.id }];
  } else if (p.kind === 'recruit' && s.recruit && s.recruit.member.id === p.member.id && seatsFor(s, s.recruit.type).includes('new')) {
    step = ['seatRecruit', { seat: 'none' }]; verb = 'Turn away';
  } else return null;
  // The pack as it would stand once the dismissal is done, on a scratch copy of the save.
  const t = structuredClone(s);
  let why;
  try {
    if (step[0] === 'dismiss') dismiss(t, step[1].unit);
    else if (step[0] === 'dismissMember') dismissMember(t, step[1].unit, step[1].member);
    else seatRule(t, 'none');
    why = packWhy(t, pk, G.shownCredits() + refund);
  } catch (e) { why = e.message || 'Not possible now'; }
  const price = packPrice(t, pk), net = price - refund;
  const cost = net >= 0 ? `${credits(net)} cr` : `+${credits(-net)} cr`;
  return { step, verb, why, label: `${verb} & reroll · ${cost}${refund ? ' net' : ''}`,
    title: why || `${verb === 'Turn away' ? 'Send this recruit home' : 'Dismiss what this requisition just brought'}${refund ? ` (refund ${credits(refund)} cr)` : ''} and requisition ${pk.name} again for ${credits(price)} cr. Anything else the crate held stays.` };
}
const rerollButton = (plan) => (plan ? `<button id="reroll" class="danger" disabled title="${esc(plan.title)}">${esc(plan.why ? `${plan.verb} & reroll: ${plan.why}` : plan.label)}</button>` : '');
function bindReroll(box, ctx, r, packId, before, plan) {
  const b = box.querySelector('#reroll'); if (!b) return;
  if (!plan.why) setTimeout(() => { if (b.isConnected) b.disabled = false; }, REROLL_ARM_MS);
  b.onclick = async () => {
    if (b.disabled) return;
    box.querySelectorAll('button').forEach(x => { x.disabled = true; });
    const now = rerollPlan(r, packId, before);
    if (!now || now.why || JSON.stringify(now.step) !== JSON.stringify(plan.step)) { closeModal(); ctx.render(); return; }
    // The dismissal failed (error already shown): fetch the save as the server has it, then the pack screen.
    if (!await ctx.run(() => G.act(plan.step[0], plan.step[1]))) { closeModal(); await ctx.run(() => G.act('me')); if (G.state()) ctx.render(); return; }
    await requisition(packId, ctx);
  };
}

// ---------- Requisition several at once (0.12.2) ----------
// Spec (the Unity client ports this as is). Client only: it calls the existing pack action several times in a row.
// The control: a stepper (minus, count, plus) beside each pack's button, shown only when more than one can be
//   opened right now. Default 1, and 1 is exactly the single requisition above (card flip, Dismiss & reroll).
//   With a count above 1 the price shows the total and "<price> each", and the button reads "Requisition ×N".
// The maximum (batchPlan): at most BATCH_MAX, worked out on a scratch copy of the save (structuredClone) by adding
//   one placeholder pull at a time until the pack button's own checks (packWhy, with the shown credits less what
//   the pulls so far cost) refuse the next one. Each pull costs packPrice as the scratch save then stands (it only
//   depends on the hull today, so it is the same every time; the total is still summed pull by pull). That caps it
//   by credits, Armory room (a crate's items each), a free berth (whole unit, officer), officers not yet aboard,
//   and for a named pack the open seats: empty seats in units of that arm first, then a new unit per free berth,
//   assuming the largest berth of the arm. For a named pack that is an upper bound: the rolled type decides where
//   a recruit can go, and the batch stops when one cannot (rule c) or must wait for a seat (rule b).
//   The stepper's title says what caps it. The count is kept per pack while the screen is re-rendered, falls back
//   to 1 when the maximum drops below it, and is back to 1 once that pack is requisitioned.
// Running a batch of N: every button on the screen is disabled and the pack's button shows "k of N"; then pack
//   { pack: id } N times, each call after the previous one has answered, with no seat (a recruit with exactly
//   one place to go is seated by the server, as for a single pull). Before each call the pack's checks run again
//   on the save as it now stands (packWhy, shown credits). It stops early, keeping everything bought, when:
//   a. a call fails: the error shows as a toast, as any error does, the save is fetched ('me', quietly) and the
//      summary repeats the error;
//   b. a named recruit is left waiting for a seat (save.recruit): the player has to choose;
//   c. the pack can no longer be opened (packWhy's reason, e.g. "No open seat" or "Not enough credits").
//   Credits only move on a pack call that succeeded, so the pulls not made cost nothing and nothing is refunded.
//   No pull at all (the first call failed): no summary; the pack screen as the save now stands.
// The summary (one modal instead of N card flips): "Requisitioned N × <pack>", or "Bought k of N" with the reason
//   it stopped and how many were not requisitioned. One numbered entry per pull: a whole unit (type, veterancy),
//   a recruit (rank, veterancy, the unit they joined or "waiting for a seat", any item they brought), an officer
//   (Officer / Elite / Legend), a crate's items (rarity colored), a Special Order. Marked to stand out (rarity
//   colors): Prototype or better items, Elite or Legend officers, Veteran or better units and recruits, every
//   Special Order. Totals: spent; after a dismissal, refunded and net. The list scrolls on a phone.
//   Buttons: Open the Armory (if anything went there), Continue; with a recruit waiting: Decide later and
//   Choose a seat (the usual seat choice).
// Dismiss in the summary (no reroll there): an entry whose pull made a NEW unit (uid not aboard before the batch)
//   gets a Dismiss button, guarded by uid as Dismiss & reroll is:
//     whole unit, still aboard: dismiss { unit: uid }, refund dismissRefund(unit) shown on the button;
//     recruit seated in a unit the batch created, still in it: dismissMember { unit: uid, member: id }, no refund
//     (the last one out takes the unit and frees its berth). Two recruits of one batch can share such a unit.
//   Never a unit that was aboard before the batch, an officer, or gear. Armed after REROLL_ARM_MS. On click the
//   guard is checked again on the current save (no longer holds: the entry says "Gone", nothing is sent); success
//   marks the entry "Dismissed" and updates the totals; a failure shows the error, fetches the save ('me') and
//   re-checks every entry.
const BATCH_MAX = 10;
const QTY = {};          // pack id -> chosen count
let batching = false;
const qtyStepper = () => `<span class="qty" hidden><button class="mini" data-qd="-1" aria-label="One fewer">&minus;</button><b class="qn">1</b><button class="mini" data-qd="1" aria-label="One more">+</button></span>`;

// One pull's effect on what can still be opened, with placeholders (never sent anywhere): t is a scratch copy.
function simPull(t, p, k) {
  const member = { id: `sim${k}`, rank: 0, xp: 0, woundedUntil: 0 };
  if (p.arm === 'gear') { for (let i = 0; i < p.items; i++) t.gear.push({ uid: `sim${k}.${i}` }); return; }
  if (p.arm === 'hero') { const have = new Set(t.heroes.map(h => h.id)), d = HEROES.find(h => !have.has(h.id)); t.heroes.push({ uid: `sim${k}`, id: d ? d.id : `sim${k}` }); return; }
  if (p.level !== 'named') { t.units.push({ uid: `sim${k}`, type: p.table.map(r => r[0]).find(id => canCarry(t.ship.hull, id)), str: 0, out: [] }); return; }
  const u = t.units.find(x => UNIT_BY_ID[x.type].arm === p.arm && x.members && x.members.length < sizeOf(t, x));
  if (u) { u.members.push(member); return; }
  const type = newBerthTypes(t, p.arm).sort((a, b) => berthSize(t.ship.hull, b) - berthSize(t.ship.hull, a))[0];
  t.units.push({ uid: `sim${k}`, type, members: [member] });
}
// How many of this pack can be opened now (max), the total price for each count (totals[n]), and what caps it.
function batchPlan(s, p, cr) {
  const totals = [0];
  let cap = `${BATCH_MAX} at a time at most`;
  try {
    const t = structuredClone(s);
    for (let k = 1; k <= BATCH_MAX; k++) {
      const why = packWhy(t, p, cr - totals[k - 1]);
      if (why) { cap = `then: ${why}`; break; }
      totals.push(totals[k - 1] + packPrice(t, p));
      simPull(t, p, k);
    }
  } catch { if (totals.length < 2) totals.push(packPrice(s, p)); cap = 'one at a time for now'; }
  return { max: totals.length - 1, totals, cap, named: p.level === 'named' };
}
function paintQty(card, plan, q) {
  const box = card.querySelector('.qty'), b = card.querySelector('[data-pack]'), price = card.querySelector('.price');
  if (!box) return;
  box.hidden = plan.max < 2;
  box.title = `Up to ${plan.max} now (${plan.cap}).${plan.named ? ' Stops early if a recruit must wait for a seat.' : ''}`;
  box.querySelector('.qn').textContent = q;
  box.querySelector('[data-qd="-1"]').disabled = q <= 1;
  box.querySelector('[data-qd="1"]').disabled = q >= plan.max;
  price.innerHTML = `${credits(plan.totals[q])} cr${q > 1 ? ` <span class="each">${credits(plan.totals[1])} each</span>` : ''}`;
  b.textContent = q > 1 ? `Requisition ×${q}` : 'Requisition';
}

async function requisitionBatch(packId, n, ctx, wrap, btn) {
  const s0 = G.state(); if (!s0) return;
  const before = new Set(s0.units.map(u => u.uid)), name = (packsFor(s0).find(x => x.id === packId) || {}).name || 'Requisition';
  const pulls = [];
  let spent = 0, stop = null;
  batching = true;
  wrap.querySelectorAll('button').forEach(x => { x.disabled = true; });
  try {
    for (let i = 0; i < n; i++) {
      btn.textContent = `${i + 1} of ${n}`;
      const s = G.state(); if (!s) return;                   // signed out mid-batch (the sign-in screen is up)
      const pk = packsFor(s).find(x => x.id === packId);
      const why = pk ? packWhy(s, pk, G.shownCredits()) : 'No longer issued';
      if (why) { stop = { kind: 'why', text: why }; break; }
      const price = packPrice(s, pk);
      let err = null;
      const r = await ctx.run(async () => { try { return await G.act('pack', { pack: packId }); } catch (e) { err = e; throw e; } });
      if (!r || !r.pulled) { stop = { kind: 'error', text: String((err && err.message) || 'Something went wrong').replace(/\.$/, '') }; break; }
      spent += price; pulls.push(r);
      const st = G.state();
      if (r.pulled.kind === 'recruit' && !r.pulled.unit && st && st.recruit) { stop = { kind: 'seat', text: r.pulled.member.id }; break; }
    }
  } finally { batching = false; }
  if (!G.state()) return;
  // A call failed: take the save as the server now has it (as Dismiss & reroll does), quietly.
  if (stop && stop.kind === 'error') { try { await G.act('me'); } catch { /* the error is already shown */ } if (!G.state()) return; }
  if (!pulls.length) { closeModal(); ctx.render(); return; }
  batchSummary(ctx, { pulls, n, stop, spent, name, before });
}

// Where a summary entry's Dismiss would go now: null if it must not (gone, or not made by this batch).
function batchDismissStep(d, before) {
  const s = G.state(), u = s && unitById(s, d.uid);
  if (!u || before.has(u.uid)) return null;
  if (d.member) return u.members && u.members.some(m => m.id === d.member) ? { step: ['dismissMember', { unit: u.uid, member: d.member }], refund: 0 } : null;
  return u.members ? null : { step: ['dismiss', { unit: u.uid }], refund: dismissRefund(u) };
}

const VET_RC = ['', '', 'var(--blue)', 'var(--warn)', 'var(--red)'];
// One summary entry's rows. dis collects what may be dismissed; the row carries its index (data-dis).
function batchRows(r, dis, before) {
  const p = r.pulled, rows = [];
  const row = (tok, html, rc, d) => {
    let btn = '';
    if (d && batchDismissStep(d, before)) { dis.push(d); btn = `<button class="mini danger" data-dis="${dis.length - 1}" disabled></button>`; }
    rows.push(`<div class="brow ${rc ? 'hi' : ''}" ${rc ? `style="--rc:${rc}"` : ''}>${tok}<span class="bt">${html}</span>${btn}</div>`);
  };
  if (p.kind === 'gear') {
    for (const it of p.items || []) {
      const rr = rarityOf(it), hi = RARITY_ORDER.indexOf(it.rarity) >= RARITY_ORDER.indexOf('prototype');
      row('<span class="tok sm">KIT</span>', `${itemChip(it)} <span class="small" style="color:${rr.color}">${esc(rr.name)}</span>`, hi ? rr.color : '');
    }
  } else if (p.kind === 'hero') {
    const d = HERO_BY_ID[p.hero.id];
    row(token('HERO', 'hero', 'sm'), `<b>${esc(d.name)}</b> <span class="small" style="color:${d.rar === 'legendary' ? 'var(--warn)' : d.rar === 'rare' ? 'var(--blue)' : 'inherit'}">${HERO_RARITY[d.rar].name}</span> <span class="small dim">${esc(d.title)}</span>`,
      d.rar === 'legendary' ? 'var(--warn)' : d.rar === 'rare' ? 'var(--blue)' : '');
  } else if (p.kind === 'recruit') {
    const d = UNIT_BY_ID[p.type], v = vetOf(p.member.xp);
    row(token(d.short, d.arm, 'sm'), `<b>${esc(p.member.id)}</b> <span class="small dim">${esc(typeLabel(p.type))}</span> ${rankTag(p.type, p.member.rank)} ${vetTag(v)}
      <span class="small">${p.unit ? `Joins <b>${esc(p.unit.name)}</b>${before.has(p.unit.uid) ? '' : ' (new)'}` : '<span class="warn">Waiting for a seat</span>'}</span>${p.item ? ` <span class="small">Brought ${itemChip(p.item)}, now in the Armory</span>` : ''}`,
      VET_RC[v] || (p.item && RARITY_ORDER.indexOf(p.item.rarity) >= RARITY_ORDER.indexOf('prototype') ? rarityOf(p.item).color : ''),
      p.unit && !before.has(p.unit.uid) ? { uid: p.unit.uid, member: p.member.id } : null);
  } else {
    const u = p.unit, d = UNIT_BY_ID[u.type], v = vetOf(u.xp);
    row(token(d.short, d.arm, 'sm'), `<b>${esc(u.name)}</b> <span class="small dim">${esc(unitKind(u.type, sizeOf(G.state(), u)))}</span> ${vetTag(v)}`, VET_RC[v], before.has(u.uid) ? null : { uid: u.uid });
  }
  if (r.card) row('<span class="tok sm">SO</span>', `<b>${cardKindLabel(r.card) || 'Special Order'}: ${esc(r.card.name)}</b> <span class="small dim">${esc(r.card.planet)} · now in your Special Orders</span>`, 'var(--warn)');
  return rows.join('');
}

function batchSummary(ctx, b) {
  const { pulls, n, stop, before } = b, k = pulls.length, dis = [];
  let refunded = 0;
  const waiting = stop && stop.kind === 'seat' && G.state().recruit;
  const left = n - k, notBought = left ? ` ${left} not requisitioned; nothing was charged for ${left === 1 ? 'it' : 'them'}.` : '';
  const why = !stop ? '' : stop.kind === 'seat' ? `${esc(stop.text)} has more than one place to go and is waiting for your choice.${notBought}`
    : stop.kind === 'error' ? `Stopped: the next requisition failed (${esc(stop.text)}).${notBought}` : `Stopped: ${esc(stop.text)}.${notBought}`;
  const armory = pulls.some(r => r.pulled.kind === 'gear' || r.pulled.item);
  const box = el(`<div class="box reveal wide batch"><div class="kicker">${esc(b.name)}</div>
    <h2>${k === n ? `Requisitioned ${n} × ${esc(b.name)}` : `Bought ${k} of ${n}`}</h2>
    ${why ? `<p class="small ${stop.kind === 'seat' ? 'warn' : 'bad'}">${why}</p>` : ''}
    <div class="batchlist">${pulls.map((r, i) => `<div class="bpull"><span class="bn">${i + 1}</span><div class="bprows">${batchRows(r, dis, before)}</div></div>`).join('')}</div>
    <p class="btot"></p>
    <div class="row">${armory ? '<button id="arm">Open the Armory</button>' : ''}${waiting ? '<button id="later">Decide later</button><button class="primary" id="seat">Choose a seat</button>' : '<button class="primary" id="ok">Continue</button>'}</div></div>`);
  const tot = box.querySelector('.btot');
  const paintTot = () => { tot.innerHTML = `Spent <b>${credits(b.spent)} cr</b>${refunded ? ` · refunded <b>${credits(refunded)} cr</b> · net <b>${credits(b.spent - refunded)} cr</b>` : ''}`; };
  paintTot();
  const gone = (btn, text) => { btn.closest('.brow').classList.add('gone'); btn.replaceWith(el(`<span class="small dim">${esc(text)}</span>`)); };
  const recheck = () => box.querySelectorAll('[data-dis]').forEach(x => {
    const now = batchDismissStep(dis[x.dataset.dis], before);
    if (!now) { gone(x, 'Gone'); return; }
    x.textContent = now.refund ? `Dismiss · +${credits(now.refund)} cr` : 'Dismiss';
    x.title = now.step[0] === 'dismiss' ? `Dismiss this unit, as in Forces (refund ${credits(now.refund)} cr).` : `Dismiss ${dis[x.dataset.dis].member}: no refund; the last one out takes the unit and frees its berth.`;
  });
  recheck();
  setTimeout(() => box.querySelectorAll('[data-dis]').forEach(x => { if (x.isConnected) x.disabled = false; }), REROLL_ARM_MS);
  box.querySelectorAll('[data-dis]').forEach(x => { x.onclick = async () => {
    if (x.disabled) return;
    const now = batchDismissStep(dis[x.dataset.dis], before);
    if (!now) { gone(x, 'Gone'); return; }
    box.style.pointerEvents = 'none';
    try {
      if (await ctx.run(() => G.act(now.step[0], now.step[1]))) { refunded += now.refund; gone(x, `Dismissed${now.refund ? ` · +${credits(now.refund)} cr` : ''}`); paintTot(); }
      else await ctx.run(() => G.act('me'));
      if (!G.state()) { closeModal(); return; }
      recheck();
    } finally { box.style.pointerEvents = ''; }
  }; });
  const done = () => { closeModal(); ctx.render(); };
  const on = (id, fn) => { const x = box.querySelector(id); if (x) x.onclick = fn; };
  on('#ok', done); on('#later', done);
  on('#arm', () => { closeModal(); ctx.go('armory'); });
  on('#seat', () => { done(); seatRecruit(ctx); });
  modal(box, true);
}

// One named recruit as a card face: designation, type, rank, XP level, and the item they brought.
function recruitFace(type, m, item) {
  const d = UNIT_BY_ID[type], v = vetOf(m.xp);
  return `<div class="face recruit">${token(d.short, d.arm, 'xl')}<div class="kicker">${ARMS[d.arm]} · ${esc(typeLabel(type))}</div>
    <h2 class="desig">${esc(m.id)}</h2>
    <div class="row" style="justify-content:center">${rankTag(type, m.rank)} ${vetTag(v)}</div>
    <p class="small dim">${esc(d.desc)}</p>
    ${item ? `<div class="small">Brought along: <b style="color:${rarityOf(item).color}">${esc(itemName(item))}</b>, now in the Armory.</div>` : ''}</div>`;
}

// Where the waiting recruit can sit, as buttons (data-seat): units of their type with an empty seat, and a new berth.
function seatButtons(s, type) {
  const seats = seatsFor(s, type);
  if (!seats.length) return '<p class="small bad">There is no open seat for them now. Dismiss someone to make room, or turn them away.</p>';
  return `<div class="pickl">${seats.map(id => {
    if (id === 'new') return `<button data-seat="new"><b>New ${esc(formationWord(type, berthSize(s.ship.hull, type)) || 'unit')}</b> <span class="small dim">in a free ${ARM_ONE[UNIT_BY_ID[type].arm]} berth; they will be its first member</span></button>`;
    const u = unitById(s, id), size = sizeOf(s, u), l = unitLeader(u, G.now());
    return `<button data-seat="${esc(id)}"><b>${esc(u.name)}</b> <span class="small">${u.members.length}/${size} seats filled</span>
      <span class="small dim">${l ? `led by ${esc(l.id)} (${esc(rankName(type, l.rank))})` : 'nobody fit to lead'}</span></button>`;
  }).join('')}</div>`;
}

// The seat choice: in the reveal, or from the banner whenever a recruit is waiting (it blocks other
// requisitions and every mission launch until they are seated or sent home).
function bindSeats(box, ctx, after) {
  box.querySelectorAll('[data-seat]').forEach(b => { b.onclick = async () => {
    const r = await ctx.run(() => G.act('seatRecruit', { seat: b.dataset.seat }));
    if (r) { toast(`${r.unit ? `Seated in ${r.unit.name}.` : 'Seated.'}`); closeModal(); after ? after() : ctx.render(); }
  }; });
  const away = box.querySelector('#away');
  if (away) away.onclick = () => turnAway(ctx, after);
}
function turnAway(ctx, after) {
  const rec = G.state().recruit; if (!rec) return;
  const box = el(`<div class="box"><h3>Turn ${esc(rec.member.id)} away?</h3><p>They go home and the requisition is spent: no refund. Any equipment they brought stays in the Armory.</p>
    <div class="row"><button class="primary danger" id="y">Send them home</button><button id="n">Keep them</button></div></div>`);
  box.querySelector('#n').onclick = () => seatRecruit(ctx, after);
  box.querySelector('#y').onclick = async () => { closeModal(); if (await ctx.run(() => G.act('seatRecruit', { seat: 'none' }))) { toast(`${rec.member.id} has been sent home.`); after ? after() : ctx.render(); } };
  modal(box, true);
}
export function seatRecruit(ctx, after) {
  const s = G.state(), rec = s.recruit; if (!rec) return;
  const box = el(`<div class="box reveal"><div class="kicker">A recruit is waiting for a seat</div>
    <div class="flip open static"><div class="flip-in">${recruitFace(rec.type, rec.member, null)}</div></div>
    <h3>Where do they go?</h3>${seatButtons(s, rec.type)}
    <div class="row"><button id="away" class="danger">Turn away</button><button id="later">Later</button></div></div>`);
  box.querySelector('#later').onclick = closeModal;
  bindSeats(box, ctx, after);
  modal(box, true);
}
// A strip for the top of any screen while a recruit waits.
export function recruitBanner(ctx) {
  const rec = G.state().recruit; if (!rec) return null;
  const b = el(`<div class="banner recruitwait"><span><b>${esc(rec.member.id)}</b> (${esc(rankName(rec.type, rec.member.rank))}, ${esc(typeLabel(rec.type))}) is waiting for a seat. Other requisitions and missions wait until they are seated or sent home.</span><button class="primary">Choose a seat</button></div>`);
  b.querySelector('button').onclick = () => seatRecruit(ctx);
  return b;
}

function reveal(r, ctx, packId, before) {
  const p = r.pulled;
  let face, back;
  if (p.kind === 'gear') return revealGear(r, ctx);
  if (p.kind === 'recruit') {
    face = recruitFace(p.type, p.member, p.item);
    back = GLYPH[UNIT_BY_ID[p.type].arm];
  } else if (p.kind === 'hero') {
    const d = HERO_BY_ID[p.hero.id];
    back = GLYPH.hero;
    face = `<div class="face rar-${d.rar}">${token('HERO', 'hero', 'xl')}<div class="kicker">${HERO_RARITY[d.rar].name} · ${d.canon ? 'Canon' : 'Original'}</div>
      <h2>${esc(d.name)}</h2><div class="dim">${esc(d.title)}</div>
      <p class="small">${d.leads.length ? `Leads ${d.leads.map(a => ARMS[a]).join(', ')} (+${d.aura.atk}% attack, +${d.aura.armor} armor)` : 'Works alone'} · Solo ${d.solo.atk} atk / ${d.solo.hp} hp</p></div>`;
  } else {
    const u = p.unit, d = UNIT_BY_ID[u.type], v = vetOf(u.xp), size = sizeOf(G.state(), u);
    back = GLYPH[d.arm];
    face = `<div class="face">${token(d.short, d.arm, 'xl')}<div class="kicker">${ARMS[d.arm]}${v ? ` · <span class="vet v${v}">${VET_NAMES[v]}</span>` : ''}</div>
      <h2>${esc(u.name)}</h2><div class="dim">${esc(unitKind(u.type, size))}</div>${statLine(d, size)}<p class="small dim">${esc(d.desc)}</p></div>`;
  }
  // A recruit with more than one place to go waits in save.recruit: the seat choice follows the card.
  const waiting = p.kind === 'recruit' && !p.unit && G.state().recruit;
  const seated = p.kind === 'recruit' && p.unit ? `<p class="small">Joins <b>${esc(p.unit.name)}</b> (${p.unit.members.length}/${sizeOf(G.state(), p.unit)} seats filled).</p>` : '';
  const plan = rerollPlan(r, packId, before);
  const box = el(`<div class="box reveal"><div class="flip"><div class="flip-in"><div class="back">${back}</div>${face}</div></div>
    ${bonusHtml(r)}${seated}
    ${waiting ? `<h3>Where do they go?</h3>${seatButtons(G.state(), p.type)}<div class="row">${rerollButton(plan)}<button id="away" class="danger">Turn away</button><button id="later">Decide later</button></div>`
      : `<div class="row">${rerollButton(plan)}${p.item ? '<button id="arm">Open the Armory</button>' : ''}<button class="primary" id="ok">Continue</button></div>`}</div>`);
  const ok = box.querySelector('#ok'); if (ok) ok.onclick = () => { closeModal(); ctx.render(); };
  const arm = box.querySelector('#arm'); if (arm) arm.onclick = () => { closeModal(); ctx.go('armory'); };
  const later = box.querySelector('#later'); if (later) later.onclick = () => { closeModal(); ctx.render(); };
  if (waiting) bindSeats(box, ctx);
  if (plan) bindReroll(box, ctx, r, packId, before, plan);
  modal(box, true);
  requestAnimationFrame(() => requestAnimationFrame(() => box.querySelector('.flip').classList.add('open')));
}

const bonusHtml = (r) => (r.card ? `<div class="bonus"><div class="kicker">Also in the crate</div><b>${cardKindLabel(r.card) || 'Special Order'}: ${esc(r.card.name)}</b>
    <div class="small dim">${esc(r.card.planet)} · now in your Special Orders</div></div>` : '');

// An Armory Crate: three cards turn over one after another.
function revealGear(r, ctx) {
  const items = r.pulled.items || [];
  const box = el(`<div class="box reveal wide"><div class="kicker">Armory Crate</div>
    <div class="gearreveal">${items.map((it, i) => `<div class="flip mini" style="transition-delay:${i * 350}ms"><div class="flip-in" style="transition-delay:${i * 350}ms"><div class="back">KIT</div>
      <div class="face" style="border-color:${rarityOf(it).color}">${itemCard(it)}</div></div></div>`).join('')}</div>
    ${bonusHtml(r)}<p class="small dim">Now in the Armory.</p><div class="row"><button id="arm">Open the Armory</button><button class="primary" id="ok">Continue</button></div></div>`);
  box.querySelector('#ok').onclick = () => { closeModal(); ctx.render(); };
  box.querySelector('#arm').onclick = () => { closeModal(); ctx.go('armory'); };
  modal(box, true);
  requestAnimationFrame(() => requestAnimationFrame(() => box.querySelectorAll('.flip').forEach(f => f.classList.add('open'))));
}
