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
import { packsFor, packPrice, seatableTypes, seatsFor, sizeOf, unitById, unitLeader } from '../game/rules.js';
import { ARMS, ARM_ONE, aAn, token, cardKindLabel, typeLabel, unitKind, formationWord, rankTag, rankName, vetTag } from './parts.js';
import { statLine } from './forces.js';
import { itemCard, rarityOf } from './gear-ui.js';

const GLYPH = { infantry: 'TK', fighter: 'TIE', armor: 'AT', hero: '★', gear: 'KIT' };
const KICKER = { ...ARMS, gear: 'Equipment' };

export function renderRequisition(panel, ctx) {
  const s = G.state(), hull = HULL_BY_ID[s.ship.hull];
  const pack = (p) => {
    const price = packPrice(s, p), named = p.level === 'named';
    let why = '', can = [];
    if (p.arm === 'gear') { if ((s.gear || []).length + (p.items || 0) > GEAR_MAX) why = 'Armory full: issue or scrap gear'; }
    else if (named) {
      can = seatableTypes(s, p.arm);
      if (s.recruit) why = 'Seat your last recruit first';
      else if (!can.length) why = 'No open seat';
    } else if (!G.freeBerth(p.arm)) why = p.arm === 'hero' ? 'No free hero berth' : `No free ${ARM_ONE[p.arm]} berth`;
    else if (p.arm === 'hero' && s.heroes.length >= HEROES.length) why = 'Every officer already serves aboard';
    if (!why && G.shownCredits() < price) why = 'Not enough credits';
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
  wrap.querySelectorAll('[data-pack]').forEach(b => { b.onclick = async () => {
    const r = await ctx.run(() => G.act('pack', { pack: b.dataset.pack }));
    if (r && r.pulled) reveal(r, ctx); else if (r) ctx.render();
  }; });
  panel.append(wrap);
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

function reveal(r, ctx) {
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
  const box = el(`<div class="box reveal"><div class="flip"><div class="flip-in"><div class="back">${back}</div>${face}</div></div>
    ${bonusHtml(r)}${seated}
    ${waiting ? `<h3>Where do they go?</h3>${seatButtons(G.state(), p.type)}<div class="row"><button id="away" class="danger">Turn away</button><button id="later">Decide later</button></div>`
      : `<div class="row">${p.item ? '<button id="arm">Open the Armory</button>' : ''}<button class="primary" id="ok">Continue</button></div>`}</div>`);
  const ok = box.querySelector('#ok'); if (ok) ok.onclick = () => { closeModal(); ctx.render(); };
  const arm = box.querySelector('#arm'); if (arm) arm.onclick = () => { closeModal(); ctx.go('armory'); };
  const later = box.querySelector('#later'); if (later) later.onclick = () => { closeModal(); ctx.render(); };
  if (waiting) bindSeats(box, ctx);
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
