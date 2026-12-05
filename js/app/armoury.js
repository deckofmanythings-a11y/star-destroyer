// Armoury: equipment not issued to anyone. Issue it (click, or drag onto the roster), or scrap it.
import * as G from './state.js';
import { el, esc, credits, toast, modal, closeModal } from './ui.js';
import { GEAR_SLOTS, RARITY_BY_ID, ITEM_BY_ID } from '../data/gear.js';
import { GEAR_MAX, SALVAGE_PCT } from '../data/economy.js';
import { ownerArm, ownerName, canEquip } from '../game/rules.js';
import { ARMS } from './parts.js';
import { SLOT_WORD, itemCard, sortItems, slotsHtml, bindSlots, ownerToken, ownerPicker, scrapItem, allOwners } from './gear-ui.js';

let armF = 'all', slotF = 'all';
const ARM_F = ['all', 'infantry', 'fighter', 'armour', 'hero'];

export function renderArmoury(panel, ctx) {
  const s = G.state(), stock = s.gear || [];
  const shown = sortItems(stock.filter(it => {
    const b = ITEM_BY_ID[it.base]; if (!b) return armF === 'all' && slotF === 'all';
    return (armF === 'all' || b.arm === armF) && (slotF === 'all' || b.slot === slotF);
  }));
  const std = stock.filter(it => it.rarity === 'standard');
  const full = stock.length >= GEAR_MAX;

  const cards = shown.map(it => itemCard(it, {
    extra: 'drag', attrs: `draggable="true" data-item="${esc(it.uid)}"`,
    actions: `<button class="primary" data-give="${esc(it.uid)}">Issue to…</button><button class="danger" data-scrap="${esc(it.uid)}">Scrap · ${credits((RARITY_BY_ID[it.rarity] || RARITY_BY_ID.standard).scrap)} cr</button>`,
  })).join('');

  const owners = allOwners();
  const group = (arm) => {
    const list = owners.filter(o => ownerArm(o) === arm);
    if (!list.length) return '';
    return `<div class="armgroup"><div class="armhead arm-${arm}">${ARMS[arm]}</div>${list.map(o => `<div class="rrow" data-drop="${esc(o.uid)}">
      <div class="row">${ownerToken(o)}<b class="grow">${esc(ownerName(o))}</b><button class="mini" data-auto="${esc(o.uid)}" title="Fill each slot with the best item in the Armoury">Auto</button></div>
      ${slotsHtml(o, true)}</div>`).join('')}</div>`;
  };

  const empty = `<div class="card empty-note"><h3>The Armoury is empty</h3>
    <p>Equipment comes from won missions (harder missions drop it more often, and better), Armoury Crates in Requisition, and story chapters, which always pay out in gear.</p>
    <p class="small dim">Issued gear goes into battle with its unit or officer. It is lost if the unit is destroyed or the hero falls; on a won mission each lost item has a ${SALVAGE_PCT}% chance to be recovered from the field.</p>
    <button data-go="requisition">To Requisition</button></div>`;

  const wrap = el(`<div class="armoury">
    <div class="spread head"><div><h2>Armoury</h2><div class="small ${full ? 'bad' : 'dim'}">Stock <b>${stock.length}</b> / ${GEAR_MAX}${full ? ': full. Crates cannot be opened until you issue or scrap something.' : ''}</div></div>
      <button id="scrapstd" class="danger" ${std.length ? '' : 'disabled'}>Scrap all Standard${std.length ? ` (${std.length})` : ''}</button></div>
    <div class="arm-cols">
      <section class="stock">
        ${stock.length ? `<div class="filters">
          <span class="seg">${ARM_F.map(a => `<button data-af="${a}" class="${armF === a ? 'on' : ''}">${a === 'all' ? 'All' : ARMS[a]}</button>`).join('')}</span>
          <span class="seg">${['all', ...GEAR_SLOTS].map(sl => `<button data-sf="${sl}" class="${slotF === sl ? 'on' : ''}">${sl === 'all' ? 'Any slot' : SLOT_WORD[sl]}</button>`).join('')}</span></div>
          <p class="small dim dragtip">Drag an item onto a unit or officer to issue it, or use Issue to…</p>
          <div class="igrid">${cards || '<p class="dim">Nothing in stock matches these filters.</p>'}</div>` : empty}
      </section>
      <aside class="roster card"><h3>Your forces</h3>
        <p class="small dim">Click a slot to see it, swap it or remove it.</p>
        ${['infantry', 'fighter', 'armour', 'hero'].map(group).join('') || '<p class="dim">No one aboard.</p>'}</aside>
    </div></div>`);

  wrap.querySelectorAll('[data-af]').forEach(b => { b.onclick = () => { armF = b.dataset.af; ctx.render(); }; });
  wrap.querySelectorAll('[data-sf]').forEach(b => { b.onclick = () => { slotF = b.dataset.sf; ctx.render(); }; });
  wrap.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => ctx.go(b.dataset.go); });
  const find = (uid) => stock.find(x => x.uid === uid);
  wrap.querySelectorAll('[data-give]').forEach(b => { b.onclick = () => ownerPicker(ctx, find(b.dataset.give)); });
  wrap.querySelectorAll('[data-scrap]').forEach(b => { b.onclick = () => scrapItem(ctx, find(b.dataset.scrap)); });
  wrap.querySelector('#scrapstd').onclick = () => scrapStandard(ctx, std);
  bindSlots(wrap, ctx);
  bindDrag(wrap, ctx, find);
  panel.append(wrap);
}

function scrapStandard(ctx, std) {
  const kits = std.filter(it => ITEM_BY_ID[it.base] && ITEM_BY_ID[it.base].env);
  const box = el(`<div class="box"><h3>Scrap all Standard equipment?</h3>
    <p>Every Standard item in the Armoury is broken down for ${RARITY_BY_ID.standard.scrap} cr each. Issued gear is not touched. This cannot be undone.</p>
    ${kits.length ? `<label class="check"><input type="checkbox" id="keep" checked> Keep environment kits (${kits.length})</label>` : ''}
    <p id="sum"></p>
    <div class="row"><button class="primary danger" id="y">Scrap</button><button id="n">Cancel</button></div></div>`);
  const keep = box.querySelector('#keep');
  const pick = () => (keep && keep.checked ? std.filter(it => !kits.includes(it)) : std);
  const sum = () => { const n = pick().length; box.querySelector('#sum').innerHTML = `<b>${n}</b> item${n === 1 ? '' : 's'} for <b>${credits(n * RARITY_BY_ID.standard.scrap)} cr</b>.`; box.querySelector('#y').disabled = !n; };
  if (keep) keep.onchange = sum;
  sum();
  box.querySelector('#n').onclick = closeModal;
  box.querySelector('#y').onclick = async () => {
    const ids = pick().map(it => it.uid); closeModal();
    const r = await ctx.run(() => G.act('scrap', { items: ids }));
    if (r) { toast(`${r.scrapped} item${r.scrapped === 1 ? '' : 's'} scrapped for ${credits(r.credits)} cr.`); ctx.render(); }
  };
  modal(box);
}

// HTML5 drag and drop from the stock onto a roster row. Rows that cannot take the item never light up.
function bindDrag(wrap, ctx, find) {
  let dragging = null;
  const rows = [...wrap.querySelectorAll('[data-drop]')];
  const ownerOf = (row) => G.unitById(row.dataset.drop) || G.heroByUid(row.dataset.drop);
  const clear = () => { dragging = null; wrap.classList.remove('dragon'); for (const r of rows) r.classList.remove('can-drop', 'no-drop', 'over'); for (const c of wrap.querySelectorAll('.item.dragging')) c.classList.remove('dragging'); };
  wrap.querySelectorAll('[data-item]').forEach(card => {
    card.addEventListener('dragstart', (e) => {
      dragging = find(card.dataset.item);
      if (!dragging) return;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', dragging.uid);
      card.classList.add('dragging'); wrap.classList.add('dragon');
      for (const r of rows) { const o = ownerOf(r); r.classList.add(o && canEquip(dragging, o) ? 'can-drop' : 'no-drop'); }
    });
    card.addEventListener('dragend', clear);
  });
  for (const r of rows) {
    const ok = () => { const o = dragging && ownerOf(r); return !!(o && canEquip(dragging, o)); };
    r.addEventListener('dragover', (e) => { if (!ok()) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; r.classList.add('over'); });
    r.addEventListener('dragleave', (e) => { if (!r.contains(e.relatedTarget)) r.classList.remove('over'); });
    r.addEventListener('drop', async (e) => {
      if (!ok()) return;
      e.preventDefault();
      const item = dragging, owner = r.dataset.drop;
      clear();
      if (await ctx.run(() => G.act('equip', { item: item.uid, owner }))) { const o = G.unitById(owner) || G.heroByUid(owner); toast(`Issued to ${o ? ownerName(o) : 'them'}.`); ctx.render(); }
    });
  }
}
