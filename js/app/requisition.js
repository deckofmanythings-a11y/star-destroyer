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
import { itemName } from '../data/gear.js';
import { packsFor, packPrice, seatableTypes, seatsFor, sizeOf, unitById, unitLeader, freeBerth, dismissRefund, dismiss, dismissMember, seatRecruit as seatRule } from '../game/rules.js';
import { ARMS, ARM_ONE, aAn, token, cardKindLabel, typeLabel, unitKind, formationWord, rankTag, rankName, vetTag } from './parts.js';
import { statLine } from './forces.js';
import { itemCard, rarityOf } from './gear-ui.js';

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
      <div class="spread"><b class="price">${credits(price)} cr</b><button class="primary" data-pack="${p.id}" ${why ? 'disabled' : ''}>${why ? esc(why) : 'Requisition'}</button></div>
    </div>`;
  };
  const wrap = el(`<div><div class="spread head"><h2>Requisition</h2><span class="small dim">What Sector Command issues to ${esc(aAn(hull.short))}. Soldiers, pilots and crews come one at a time until your ship is big enough for whole units. Any requisition can also hold a Special Order.</span></div>
    <div class="boosters">${packsFor(s).map(pack).join('')}</div></div>`);
  wrap.querySelectorAll('[data-pack]').forEach(b => { b.onclick = () => requisition(b.dataset.pack, ctx); });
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
