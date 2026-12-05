// Requisition: server-rolled boosters. The reveal is pure show: the pull is already decided.
import * as G from './state.js';
import { el, esc, credits, modal, closeModal } from './ui.js';
import { PACKS, GEAR_MAX } from '../data/economy.js';
import { UNIT_BY_ID } from '../data/units.js';
import { HEROES, HERO_BY_ID, HERO_RARITY } from '../data/heroes.js';
import { VET_NAMES, vetOf } from '../data/combat.js';
import { ARMS, ARM_ONE, token, cardKindLabel } from './parts.js';
import { statLine } from './forces.js';
import { itemCard, rarityOf } from './gear-ui.js';

const GLYPH = { infantry: 'TK', fighter: 'TIE', armour: 'AT', hero: '★', gear: 'KIT' };
const KICKER = { ...ARMS, gear: 'Equipment' };

export function renderRequisition(panel, ctx) {
  const s = G.state(), t = G.tier();
  const pack = (p) => {
    let why = '';
    if (p.arm === 'gear') { if ((s.gear || []).length + (p.items || 0) > GEAR_MAX) why = 'Armoury full: issue or scrap gear'; else if (G.shownCredits() < p.price) why = 'Not enough credits'; }
    else if (!G.freeBerth(p.arm)) why = p.arm === 'hero' ? 'No free hero berth' : `No free ${ARM_ONE[p.arm]} berth`;
    else if (p.arm === 'hero' && s.heroes.length >= HEROES.length) why = 'Every officer already serves aboard';
    else if (G.shownCredits() < p.price) why = 'Not enough credits';
    const odds = p.table ? p.table.filter(([id]) => UNIT_BY_ID[id].tier <= t).map(([id]) => UNIT_BY_ID[id].name.replace(/ (Platoon|Squadron|Squad|Flight|Lance|Section|Phalanx)$/, '')).join(', ') : '';
    return `<div class="booster arm-${p.arm} ${why ? 'off' : ''}">
      <div class="bglyph">${GLYPH[p.arm]}</div>
      <div class="kicker">${KICKER[p.arm] || ''}</div><h3>${esc(p.name)}</h3>
      <p class="small">${esc(p.desc)}</p>
      ${odds ? `<p class="small dim">Your hull can draw: ${esc(odds)}</p>` : ''}
      ${p.arm === 'gear' ? `<p class="small dim">Only for arms you can use. No berth needed. Armoury stock ${(s.gear || []).length}/${GEAR_MAX}.</p>` : ''}
      <div class="spread"><b class="price">${credits(p.price)} cr</b><button class="primary" data-pack="${p.id}" ${why ? 'disabled' : ''}>${why ? esc(why) : 'Requisition'}</button></div>
    </div>`;
  };
  const wrap = el(`<div><div class="spread head"><h2>Requisition</h2><span class="small dim">Unit and officer requisitions need a free berth of their arm. Any can also hold a Special Order.</span></div>
    <div class="boosters">${PACKS.map(pack).join('')}</div></div>`);
  wrap.querySelectorAll('[data-pack]').forEach(b => { b.onclick = async () => {
    const r = await ctx.run(() => G.act('pack', { pack: b.dataset.pack }));
    if (r && r.pulled) reveal(r, ctx); else if (r) ctx.render();
  }; });
  panel.append(wrap);
}

function reveal(r, ctx) {
  const p = r.pulled;
  let face;
  if (p.kind === 'gear') return revealGear(r, ctx);
  if (p.kind === 'hero') {
    const d = HERO_BY_ID[p.hero.id];
    face = `<div class="face rar-${d.rar}">${token('HERO', 'hero', 'xl')}<div class="kicker">${HERO_RARITY[d.rar].name} · ${d.canon ? 'Canon' : 'Original'}</div>
      <h2>${esc(d.name)}</h2><div class="dim">${esc(d.title)}</div>
      <p class="small">${d.leads.length ? `Leads ${d.leads.map(a => ARMS[a]).join(', ')} (+${d.aura.atk}% attack, +${d.aura.armor} armour)` : 'Works alone'} · Solo ${d.solo.atk} atk / ${d.solo.hp} hp</p></div>`;
  } else {
    const u = p.unit, d = UNIT_BY_ID[u.type], v = vetOf(u.xp);
    face = `<div class="face">${token(d.short, d.arm, 'xl')}<div class="kicker">${ARMS[d.arm]}${v ? ` · <span class="vet v${v}">${VET_NAMES[v]}</span>` : ''}</div>
      <h2>${esc(u.name)}</h2><div class="dim">${esc(d.name)}</div>${statLine(d)}<p class="small dim">${esc(d.desc)}</p></div>`;
  }
  const bonus = r.card ? `<div class="bonus"><div class="kicker">Also in the crate</div><b>${cardKindLabel(r.card) || 'Special Order'}: ${esc(r.card.name)}</b>
    <div class="small dim">${esc(r.card.planet)} · now in your Special Orders</div></div>` : '';
  const box = el(`<div class="box reveal"><div class="flip"><div class="flip-in"><div class="back">${GLYPH[p.kind === 'hero' ? 'hero' : UNIT_BY_ID[p.unit.type].arm]}</div>${face}</div></div>
    ${bonus}<div class="row"><button class="primary" id="ok">Continue</button></div></div>`);
  box.querySelector('#ok').onclick = () => { closeModal(); ctx.render(); };
  modal(box, true);
  requestAnimationFrame(() => requestAnimationFrame(() => box.querySelector('.flip').classList.add('open')));
}

const bonusHtml = (r) => (r.card ? `<div class="bonus"><div class="kicker">Also in the crate</div><b>${cardKindLabel(r.card) || 'Special Order'}: ${esc(r.card.name)}</b>
    <div class="small dim">${esc(r.card.planet)} · now in your Special Orders</div></div>` : '');

// An Armoury Crate: three cards turn over one after another.
function revealGear(r, ctx) {
  const items = r.pulled.items || [];
  const box = el(`<div class="box reveal wide"><div class="kicker">Armoury Crate</div>
    <div class="gearreveal">${items.map((it, i) => `<div class="flip mini" style="transition-delay:${i * 350}ms"><div class="flip-in" style="transition-delay:${i * 350}ms"><div class="back">KIT</div>
      <div class="face" style="border-color:${rarityOf(it).color}">${itemCard(it)}</div></div></div>`).join('')}</div>
    ${bonusHtml(r)}<p class="small dim">Now in the Armoury.</p><div class="row"><button id="arm">Open the Armoury</button><button class="primary" id="ok">Continue</button></div></div>`);
  box.querySelector('#ok').onclick = () => { closeModal(); ctx.render(); };
  box.querySelector('#arm').onclick = () => { closeModal(); ctx.go('armoury'); };
  modal(box, true);
  requestAnimationFrame(() => requestAnimationFrame(() => box.querySelectorAll('.flip').forEach(f => f.classList.add('open'))));
}
