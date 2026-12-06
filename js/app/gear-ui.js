// Equipment pieces shared by the Armory, Forces, Requisition, Deep Strike and the after-action report:
// item cards and chips, an owner's three slots, and the pickers that issue and remove gear.
// The pickers work on the main save, or on a Deep Strike run when ctx.sc is RUN (scope.js).
import * as G from './state.js';
import { el, esc, credits, toast, modal, closeModal } from './ui.js';
import { GEAR_SLOTS, SLOT_NAMES, RARITY_BY_ID, RARITY_ORDER, ITEM_BY_ID, itemMods, gearMods, itemName, itemScore } from '../data/gear.js';
import { ENVIRONMENTS } from '../data/missions.js';
import { UNIT_BY_ID } from '../data/units.js';
import { kitOf, ownerByUid, ownerArm, ownerName, canEquip } from '../game/rules.js';
import { token } from './parts.js';
import { itemArt } from './art.js';
import { scopeOf } from './scope.js';

// What each slot is called when it could belong to any arm.
export const SLOT_WORD = { weapon: 'Weapons', armor: 'Armor', device: 'Devices' };
const VS_WORD = { infantry: 'infantry', armor: 'armor', structure: 'structures', capital: 'capital ships', fighter: 'starfighters' };
const signed = (n) => (n < 0 ? `−${-n}` : `+${n}`);

// Short readable lines for a mods object (one item's itemMods, or a whole kit's gearMods).
export function effectLines(m) {
  const out = [];
  if (m.atkPct) out.push(`${signed(m.atkPct)}% attack`);
  if (m.armor) out.push(`${signed(m.armor)} armor`);
  if (m.hpPct) out.push(`${signed(m.hpPct)}% hit points`);
  if (m.spd) out.push(`${signed(m.spd)} speed`);
  for (const arm of Object.keys(m.vs || {}).sort()) if (m.vs[arm]) out.push(`${signed(m.vs[arm])}% vs ${VS_WORD[arm] || arm}`);
  if (m.support) out.push(`${signed(m.support)}% air strikes`);
  if (m.survival) out.push(`${signed(m.survival)} survival: fewer permanent losses`);
  if (m.xpPct) out.push(`${signed(m.xpPct)}% experience`);
  for (const e of m.envs || []) { const env = ENVIRONMENTS[e]; if (env) out.push(`No penalty in ${env.name} environments (${env.kit})`); }
  return out;
}

export const rarityOf = (it) => RARITY_BY_ID[it.rarity] || RARITY_BY_ID.standard;
export const slotName = (arm, slot) => (SLOT_NAMES[arm] || SLOT_NAMES.hero)[slot];
const armOfItem = (it) => (ITEM_BY_ID[it.base] ? ITEM_BY_ID[it.base].arm : 'infantry');
const ARM_SHORT = { infantry: 'Infantry', fighter: 'Starfighter', armor: 'Armor', hero: 'Hero' };

// Best first: rarity, then worth, then name.
export function sortItems(list) {
  return list.slice().sort((a, b) => RARITY_ORDER.indexOf(b.rarity) - RARITY_ORDER.indexOf(a.rarity) || itemScore(b) - itemScore(a) || itemName(a).localeCompare(itemName(b)));
}

// A full item card. opts.actions = extra HTML (buttons) for the foot; opts.extra = class names; opts.attrs = attributes.
export function itemCard(it, opts = {}) {
  const base = ITEM_BY_ID[it.base], r = rarityOf(it), arm = armOfItem(it);
  const lines = effectLines(itemMods(it));
  return `<div class="item ${r.special ? 'special' : ''} ${opts.extra || ''}" style="--rc:${r.color}" ${opts.attrs || ''}>
    ${itemArt(it)}<div class="iname">${esc(itemName(it))}</div>
    <div class="imeta"><span class="irar">${esc(r.name)}</span> · ${esc(ARM_SHORT[arm] || arm)} ${esc(slotName(arm, base ? base.slot : 'weapon').toLowerCase())}${base && base.force ? ' · <span class="warn">Force users only</span>' : ''}</div>
    ${lines.length ? `<ul class="ifx">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
    ${base ? `<div class="idesc">${esc(base.desc)}</div>` : ''}
    ${opts.actions ? `<div class="row iacts">${opts.actions}</div>` : ''}
  </div>`;
}

// One line, rarity colored. Used in slots and lists.
export const itemChip = (it, extra = '') => `<span class="ichip ${extra}" style="--rc:${rarityOf(it).color}" title="${esc(rarityOf(it).name)}: ${esc(effectLines(itemMods(it)).join(', '))}">${esc(itemName(it))}</span>`;

export const ownerToken = (o, size = 'sm') => (o.type ? token(UNIT_BY_ID[o.type].short, UNIT_BY_ID[o.type].arm, size) : token('HERO', 'hero', size));
export const allOwners = (sc = scopeOf()) => { const s = sc.save(); return [...s.units, ...s.heroes]; };
export const gearOf = (o) => o.gear || {};

// What the whole kit adds, as one highlighted line (empty string if nothing is issued).
export function kitSummary(o) {
  const lines = effectLines(gearMods(kitOf(o)));
  return lines.length ? `<div class="small kitsum"><span class="lbl">Kit</span> ${lines.map(esc).join(' · ')}</div>` : '';
}

// The owner's three slots. Each is a button: data-slot-owner + data-slot. bindSlots() wires them.
export function slotsHtml(o, compact = false) {
  const arm = ownerArm(o), g = gearOf(o);
  return `<div class="slots ${compact ? 'compact' : ''}">${GEAR_SLOTS.map(slot => {
    const it = g[slot];
    return `<button type="button" class="slot ${it ? 'full' : 'empty'}" data-slot-owner="${esc(o.uid)}" data-slot="${slot}" ${it ? `style="--rc:${rarityOf(it).color}"` : ''} title="${it ? 'Details, swap or remove' : 'Issue something from the Armory'}">
      <span class="slbl">${esc(slotName(arm, slot))}</span>${it ? `<span class="sname">${esc(itemName(it))}</span>` : '<span class="sname dim">Empty</span>'}</button>`;
  }).join('')}</div>`;
}

export function bindSlots(root, ctx) {
  root.querySelectorAll('[data-slot-owner]').forEach(b => {
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const o = ownerByUid(scopeOf(ctx).save(), b.dataset.slotOwner); if (o) slotPicker(ctx, o, b.dataset.slot); };
  });
  root.querySelectorAll('[data-auto]').forEach(b => { b.onclick = () => autoEquip(ctx, b.dataset.auto); });
}

export async function autoEquip(ctx, ownerUid) {
  const sc = scopeOf(ctx);
  const r = await ctx.run(() => G.act(sc.act.autoEquip, { owner: ownerUid }));
  if (!r) return;
  const o = ownerByUid(sc.save(), ownerUid);
  toast(r.changed ? `${o ? ownerName(o) : 'Kit'}: ${r.changed} item${r.changed === 1 ? '' : 's'} issued.` : `Nothing in ${sc.isRun ? "the run's stock" : 'the Armory'} beats what is already issued.`);
  ctx.render();
}

const issue = async (ctx, itemUid, ownerUid) => {
  closeModal();
  if (await ctx.run(() => G.act(scopeOf(ctx).act.equip, { item: itemUid, owner: ownerUid }))) ctx.render();
};

// A slot was clicked: show what is in it (with Remove), and everything in the Armory that fits.
export function slotPicker(ctx, o, slot) {
  const sc = scopeOf(ctx), arm = ownerArm(o), have = gearOf(o)[slot];
  const store = sc.isRun ? "the run's stock" : 'the Armory';
  const fits = sortItems(sc.save().gear.filter(it => ITEM_BY_ID[it.base] && ITEM_BY_ID[it.base].slot === slot && canEquip(it, o)));
  const box = el(`<div class="box picker"><div class="kicker">${esc(ownerName(o))}</div><h3>${esc(slotName(arm, slot))}</h3>
    ${have ? `<div class="lbl">Issued now</div>${itemCard(have, { actions: `<button id="rm" class="danger">Remove to ${store}</button>` })}` : '<p class="small dim">Nothing issued in this slot.</p>'}
    <div class="lbl" style="margin-top:12px">${have ? 'Swap for' : `Issue from ${store}`}</div>
    ${fits.length ? `<div class="ilist">${fits.map(it => itemCard(it, { actions: `<button class="primary" data-issue="${esc(it.uid)}">${have ? 'Swap in' : 'Issue'}</button>` })).join('')}</div>`
      : `<div class="empty-note">${sc.isRun ? "Nothing in the run's stock fits this slot. In a Deep Strike, equipment comes from the Equipment cache spoil and from gear salvaged on a won mission." : 'Nothing in the Armory fits this slot. Equipment comes from won missions, Armory Crates in Requisition and story chapters.'}</div>`}
    <div class="row" style="margin-top:12px"><button id="n">Close</button>${sc.armory ? '<button id="toarm">Open the Armory</button>' : ''}</div></div>`);
  box.querySelector('#n').onclick = closeModal;
  const toArm = box.querySelector('#toarm');
  if (toArm) toArm.onclick = () => { closeModal(); ctx.go(sc.armory); };
  const rm = box.querySelector('#rm');
  if (rm) rm.onclick = async () => { closeModal(); if (await ctx.run(() => G.act(sc.act.unequip, { owner: o.uid, slot }))) ctx.render(); };
  box.querySelectorAll('[data-issue]').forEach(b => { b.onclick = () => issue(ctx, b.dataset.issue, o.uid); });
  modal(box);
}

// An Armory item: who can take it, and what each of them has in that slot now.
export function ownerPicker(ctx, it) {
  const base = ITEM_BY_ID[it.base];
  const sc = scopeOf(ctx), fit = allOwners(sc).filter(o => canEquip(it, o));
  const box = el(`<div class="box picker"><div class="kicker">Issue to…</div>${itemCard(it)}
    <div class="pickl">${fit.map(o => { const cur = gearOf(o)[base.slot]; return `<button data-o="${esc(o.uid)}">${ownerToken(o)} <b>${esc(ownerName(o))}</b>
      <span class="small dim">${esc(slotName(ownerArm(o), base.slot))}:</span> ${cur ? itemChip(cur) : '<span class="small dim">empty</span>'}</button>`; }).join('')
      || `<p class="dim">No one ${sc.isRun ? 'in this run' : 'aboard'} can use this. ${base.force ? 'It needs a Force user.' : `It is ${ARM_SHORT[base.arm].toLowerCase()} equipment.`}</p>`}</div>
    <div class="row"><button id="n">Cancel</button></div></div>`);
  box.querySelector('#n').onclick = closeModal;
  box.querySelectorAll('[data-o]').forEach(b => { b.onclick = () => issue(ctx, it.uid, b.dataset.o); });
  modal(box);
}

// Scrap one item; Prototype, Relic and Artifact ask first.
export async function scrapItem(ctx, it) {
  const r = rarityOf(it);
  const go = async () => {
    const res = await ctx.run(() => G.act('scrap', { items: [it.uid] }));
    if (res) { toast(`Scrapped for ${credits(res.credits)} cr.`); ctx.render(); }
  };
  if (r.id !== 'prototype' && r.id !== 'relic' && !r.special) return go();
  const box = el(`<div class="box"><h3>Scrap this ${esc(r.name)} item?</h3>${itemCard(it)}
    <p>It is broken down for <b>${credits(r.scrap)} cr</b>. This cannot be undone.${r.special ? ' Artifacts come only from Deep Strike: you may not see this one again.' : ''}</p>
    <div class="row"><button class="primary danger" id="y">Scrap</button><button id="n">Keep</button></div></div>`);
  box.querySelector('#n').onclick = closeModal;
  box.querySelector('#y').onclick = () => { closeModal(); go(); };
  modal(box);
}
