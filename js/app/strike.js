// Deep Strike: the roguelite mode. A retired flagship goes out with a bare-bones force of its own
// for a short run of missions; one loss ends it. Four views on one route:
//   home      no run under way: the rules, the retired ships, the last run, schematics
//   run       a run choosing its next mission: steps, the force, its stock, the mission cards
//   spoils    after a won mission: pick one of the spoils on offer
//   summary   the run has ended: what went to the main account
// The run's force uses the same unit/officer cards, gear pickers and planner as the main save, with
// ctx.sc = RUN (scope.js). The run's clock is the mission number, not the time of day.
import * as G from './state.js';
import { el, esc, credits, toast, modal, closeModal } from './ui.js';
import * as RN from '../data/run.js';
import { HULL_BY_ID, hullIndex, berths } from '../data/hulls.js';
import { UNIT_BY_ID, berthSize } from '../data/units.js';
import { HERO_BY_ID, HERO_RARITY } from '../data/heroes.js';
import { ARMS, VET_NAMES, VET_ATK, VET_ARMOR } from '../data/combat.js';
import { DIFF_NAMES, materielFor } from '../data/economy.js';
import { runReady, berthsUsed, sizeOf, strOf } from '../game/rules.js';
import { ARM_ORDER, token, missionCard, countdown, vetTag, unitKind } from './parts.js';
import { planMission } from './planner.js';
import { unitCard, heroCard, bindForceCards, statLine } from './forces.js';
import { itemCard, sortItems, ownerPicker } from './gear-ui.js';
import { hullArt } from './art.js';
import { RUN, strikeView } from './scope.js';

const HOW = { complete: ['Run complete', 'good'], lost: ['Run lost', 'bad'], abandoned: ['Run abandoned', 'warn'] };
const SPOIL_BY_ID = Object.fromEntries(RN.SPOILS.map(x => [x.id, x]));
const startOf = (hull) => RN.RUN_START[Math.min(hullIndex(hull), RN.RUN_START.length - 1)];
const bonusOf = (hull) => RN.RUN_COMPLETE_CREDITS[Math.min(hullIndex(hull), RN.RUN_COMPLETE_CREDITS.length - 1)];
const payout = (runCredits) => Math.floor((runCredits * RN.RUN_CREDIT_PCT) / 100);
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const day = (ms) => (ms ? new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const hours = Math.round(RN.RUN_COOLDOWN_MS / 3600000);

export function renderStrike(panel, ctx) {
  const s = G.state();
  if (s.run) strikeView.summary = false;
  if (strikeView.summary && s.lastRun) return summaryScreen(panel, ctx, s.lastRun);
  strikeView.summary = false;
  if (s.run) return s.run.phase === 'spoils' ? spoilsScreen(panel, ctx, s.run) : runScreen(panel, ctx, s.run);
  return homeScreen(panel, ctx);
}

// ---------- Home ----------
// What finishing pays and what each outcome takes home, in words. Shared by the home rules and the Codex.
function rulesHtml() {
  return `<ul class="plain rules">
    <li>A retired flagship goes out with a <b>bare-bones force of its own</b>, completely separate from your main forces. Nothing from your fleet goes with it, and nothing it carries comes back.</li>
    <li><b>${RN.RUN_LENGTH} missions</b>, each harder than the last (${RN.RUN_DIFF.map(d => esc(DIFF_NAMES[d])).join(', ')}). Choose one of ${RN.RUN_OFFERS} each time; the last is a single <b>Final Objective</b>.</li>
    <li><b>One lost mission ends the run.</b> Withdrawing counts as a loss.</li>
    <li>More of the fallen die: +${RN.RUN_DEATH_ADD} points on every roll for a permanent loss. On a Victory or Imperial <b>the wounded sit out the next mission</b> and are back for the one after; a Raider or Arquitens is too small for that, and its wounded are back for the next mission.</li>
    <li>No reinforcing, recruiting or dismissing. After each win you pick one of ${RN.RUN_SPOILS} <b>spoils</b>: ${RN.SPOILS.map(x => esc(x.name)).join(', ')}.</li>
    <li>When the run ends, win or lose, your account gets <b>${RN.RUN_CREDIT_PCT}% of the credits</b> its missions paid, <b>Prototype Schematics</b> (one for every 2 missions won, +2 for finishing) and, from 2 wins, a piece of equipment. <b>Finishing always gives an Artifact</b>, the rarest equipment there is, and a credit bonus.</li>
    <li>Schematics build <b>special rooms</b> on your flagship, which you cannot get any other way and keep when you move to a new hull.</li>
    <li>A ship needs ${hours} hours to refit after a run.</li>
  </ul>`;
}

function startList(hull) {
  const st = startOf(hull), n = {};
  for (const t of st.units) n[t] = (n[t] || 0) + 1;
  return `<div class="startlist">${Object.entries(n).map(([t, c]) => `<span class="sitem">${token(UNIT_BY_ID[t].short, UNIT_BY_ID[t].arm, 'sm')} ${c > 1 ? `${c}× ` : ''}${esc(unitKind(t, berthSize(hull, t) || UNIT_BY_ID[t].size))}</span>`).join('')}
    ${st.heroes ? `<span class="sitem">${token('HERO', 'hero', 'sm')} ${plural(st.heroes, 'officer')}</span>` : ''}</div>`;
}

function lastRunLine(lr) {
  const [title, cls] = HOW[lr.how];
  return `<section class="card lastrun"><div class="spread"><div><div class="kicker">Last run · ${esc(day(lr.at))}</div>
    <h3><span class="${cls}">${title}</span>: ${esc(lr.ship)}</h3>
    <div class="small">${lr.wins} of ${lr.length} missions won · <b>${credits(lr.credits)}</b> cr · <b>${credits(lr.materiel || 0)}</b> materiel · <b>${lr.schematics}</b> schematic${lr.schematics === 1 ? '' : 's'}${lr.items.length ? ` · ${plural(lr.items.length, 'item')}` : ''}</div></div>
    <button id="lastrep">Full report</button></div></section>`;
}

function homeScreen(panel, ctx) {
  const s = G.state(), now = G.now();
  const ships = s.pastShips.map((p, i) => {
    const hull = HULL_BY_ID[p.hull], ready = runReady(p, now);
    return `<div class="card rship">${hullArt(p.hull)}
      <div class="kicker">${esc(hull.name)}</div><h3 class="rname">${esc(p.name)}</h3>
      <div class="small dim">${p.to ? `Retired ${esc(day(p.to))}` : 'Retired'}</div>
      <div class="lbl" style="margin-top:8px">Goes out with</div>${startList(p.hull)}
      <div class="small dim">Finishing adds a <b>${credits(bonusOf(p.hull))} cr</b> bonus.</div>
      <div class="spread rfoot">${ready ? '<span class="good small">Ready</span>' : `<span class="small warn">Refitting, ready in ${countdown(p.sortieAt + RN.RUN_COOLDOWN_MS, true)}</span>`}
        <button class="primary" data-launch="${i}" ${ready ? '' : 'disabled'}>Launch</button></div></div>`;
  }).join('');
  const wrap = el(`<div class="strike">
    <div class="spread head"><div><div class="kicker">Roguelite operations</div><h2>Deep Strike</h2></div>
      <div class="schem"><span class="lbl">Prototype Schematics</span> <b>${s.schematics || 0}</b> <button id="rooms">Special rooms</button></div></div>
    <section class="card"><h3>How it works</h3>${rulesHtml()}</section>
    ${s.lastRun ? lastRunLine(s.lastRun) : ''}
    <h2 class="sect">Retired flagships</h2>
    ${ships ? `<div class="grid">${ships}</div>` : `<div class="card empty-note"><h3>No retired ships yet</h3>
      <p>Deep Strike unlocks when you earn your first new flagship. Max every Flagship system, win the Proving Action, and your old ship is retired: from then on it can be taken out on a Deep Strike.</p>
      <button id="toflag">To the Flagship</button></div>`}
  </div>`);
  wrap.querySelector('#rooms').onclick = () => toRooms(ctx);
  wrap.querySelector('#toflag')?.addEventListener('click', () => ctx.go('flagship'));
  wrap.querySelector('#lastrep')?.addEventListener('click', () => { strikeView.summary = true; ctx.render(); });
  wrap.querySelectorAll('[data-launch]').forEach(b => { b.onclick = () => confirmLaunch(ctx, +b.dataset.launch); });
  panel.append(wrap);
}

function confirmLaunch(ctx, i) {
  const p = G.state().pastShips[i], hull = HULL_BY_ID[p.hull];
  const box = el(`<div class="box"><div class="kicker">Deep Strike · ${esc(hull.name)}</div><h3>Take the ${esc(p.name)} out?</h3>
    ${startList(p.hull)}
    <p>${RN.RUN_LENGTH} missions with this force alone. One lost mission ends the run. Afterward she needs ${hours} hours to refit.</p>
    <div class="row"><button class="primary" id="y">Launch the run</button><button id="n">Not yet</button></div></div>`);
  box.querySelector('#n').onclick = closeModal;
  box.querySelector('#y').onclick = async () => {
    closeModal();
    if (await ctx.run(() => G.act('runStart', { ship: i }))) { toast(`The ${p.name} slips her moorings. Good hunting, Captain.`); ctx.render(); }
  };
  modal(box);
}

function toRooms(ctx) { ctx.go('flagship'); document.getElementById('rooms')?.scrollIntoView({ block: 'start' }); }

// ---------- Run under way ----------
function tracker(r) {
  return `<ol class="steps">${RN.RUN_DIFF.slice(0, r.length).map((d, i) => {
    const st = i < r.step ? 'won' : i === r.step ? 'now' : 'next', fin = i === r.length - 1;
    return `<li class="${st} ${fin ? 'final' : ''}"><span class="pip">${st === 'won' ? '✓' : i + 1}</span>
      <span class="slbl">${fin ? 'Final Objective' : `Mission ${i + 1}`}</span><span class="diff d${d}">${esc(DIFF_NAMES[d])}</span></li>`;
  }).join('')}</ol>`;
}

function runHead(r, extra = '') {
  const hull = HULL_BY_ID[r.ship.hull];
  return `<div class="spread head"><div><div class="kicker">Deep Strike · ${esc(hull.name)}</div><div class="shipname-big runname">${esc(r.ship.name)}</div></div>${extra}</div>
    ${tracker(r)}`;
}

function runScreen(panel, outer, r) {
  const ctx = { ...outer, sc: RUN };
  const cap = berths(r.ship), used = berthsUsed(r), final = r.step === r.length - 1;
  const bonus = bonusOf(r.ship.hull);
  const berthRow = ['infantry', 'fighter', 'armor', 'hero'].map(a => `<div class="berth"><span class="lbl">${ARMS[a]}</span><b>${used[a]}<span class="dim">/${cap[a]}</span></b></div>`).join('')
    + `<div class="berth"><span class="lbl">Orbital strikes</span><b>${r.ship.tracks.turbo}</b></div>`;
  const units = ARM_ORDER.flatMap(a => r.units.filter(u => UNIT_BY_ID[u.type].arm === a));
  const stock = sortItems(r.gear || []);
  const wrap = el(`<div class="strike run">
    ${runHead(r, '<button class="danger" id="abandon">Abandon run</button>')}
    <div class="record runpay">
      <div><b>${r.wins}<span class="dim">/${r.length}</span></b><span>Missions won</span></div>
      <div><b>${credits(r.credits)}</b><span>Credits won so far</span></div>
      <div><b>${credits(payout(r.credits))}</b><span>Paid out if it ended now (${RN.RUN_CREDIT_PCT}%)</span></div>
      <div><b>${RN.schematicsFor(r.wins, false)}</b><span>Schematics if it ended now</span></div>
    </div>
    <p class="small dim">Finish all ${r.length}: ${RN.RUN_CREDIT_PCT}% of the run's winnings plus a <b>${credits(bonus)} cr</b> bonus, <b>${RN.schematicsFor(r.length, true)}</b> Prototype Schematics and an <b class="artifact-word">Artifact</b>.</p>

    <h2 class="sect">${final ? 'The Final Objective' : `Mission ${r.step + 1}: choose your target`}</h2>
    <p class="small dim">${final ? 'One mission left, and no choosing it.' : `Pick one. The others are gone once you launch.`} Mission credits go to the run's winnings.</p>
    <div class="grid missions">${r.board.offers.map(m => missionCard(m, { run: true })).join('') || '<div class="dim">No missions on offer.</div>'}</div>

    <h2 class="sect">The force</h2>
    <div class="berths runberths">${berthRow}</div>
    <p class="small dim">Members put out of action in a mission sit out the next one and are back for the one after. Nobody is replaced unless a spoil says so.</p>
    <div class="grid">${units.map(u => unitCard(u, ctx)).join('')}${r.heroes.map(h => heroCard(h, ctx)).join('')}${units.length || r.heroes.length ? '' : '<p class="dim">Nobody left.</p>'}</div>

    <h2 class="sect">Run stock</h2>
    <p class="small dim">Equipment this run has found and not issued. It stays with the run: issue it, or it is lost when the run ends.</p>
    ${stock.length ? `<div class="igrid">${stock.map(it => itemCard(it, { actions: `<button class="primary" data-give="${esc(it.uid)}">Issue to…</button>` })).join('')}</div>`
      : '<div class="empty-note">Nothing in stock. The Equipment cache spoil adds three items; gear from the fallen is sometimes salvaged on a won mission.</div>'}
  </div>`);
  wrap.querySelectorAll('[data-mission]').forEach(c => { c.onclick = () => { planMission(c.dataset.mission, RUN); ctx.go('plan'); }; });
  wrap.querySelectorAll('[data-give]').forEach(b => { b.onclick = () => ownerPicker(ctx, r.gear.find(x => x.uid === b.dataset.give)); });
  wrap.querySelector('#abandon').onclick = () => confirmAbandon(ctx, r);
  bindForceCards(wrap, ctx);
  panel.append(wrap);
}

function confirmAbandon(ctx, r) {
  const cr = payout(r.credits), sch = RN.schematicsFor(r.wins, false);
  const item = r.wins >= RN.ARTIFACT_PARTIAL_WINS
    ? `one piece of equipment, Prototype or better (${RN.ARTIFACT_PARTIAL_PCT}% chance of an Artifact)`
    : r.wins >= 2 ? 'one piece of equipment, Mil-Spec or better' : 'no equipment (that takes 2 wins)';
  const box = el(`<div class="box"><div class="kicker">Deep Strike · ${esc(r.ship.name)}</div><h3>Abandon the run?</h3>
    <p>The force is stood down and the run ends now, after ${plural(r.wins, 'won mission')}. You take home:</p>
    <ul class="plain"><li><b>${credits(cr)} cr</b> (${RN.RUN_CREDIT_PCT}% of ${credits(r.credits)}) and <b>${credits(materielFor(cr))} materiel</b></li><li><b>${sch}</b> Prototype Schematic${sch === 1 ? '' : 's'}</li><li>${item}</li></ul>
    <p class="small dim">Everything the run's force carries stays behind. The ${esc(r.ship.name)} then needs ${hours} hours to refit. This cannot be undone.</p>
    <div class="row"><button class="primary danger" id="y">Abandon run</button><button id="n">Keep going</button></div></div>`);
  box.querySelector('#n').onclick = closeModal;
  box.querySelector('#y').onclick = async () => {
    closeModal();
    if (await ctx.run(() => G.act('runAbandon'))) { strikeView.summary = true; ctx.render(); }
  };
  modal(box);
}

// ---------- Spoils ----------
function spoilBody(o, r) {
  if (o.kind === 'unit') {
    const d = UNIT_BY_ID[o.type];
    return `${token(d.short, d.arm, 'xl')}<h3>${esc(d.name)}</h3><div class="row">${vetTag(o.vet)}<span class="small dim">${ARMS[d.arm]}</span></div>
      ${statLine(d, berthSize(r.ship.hull, d.id) || d.size)}<p class="small dim">${esc(d.desc)}</p><p class="small">Joins the run at full strength.</p>`;
  }
  if (o.kind === 'gear') return `<div class="ilist">${o.items.map(it => itemCard(it)).join('')}</div><p class="small">Both go to the run's stock.</p>`;
  if (o.kind === 'refit') {
    const missing = r.units.reduce((n, u) => n + Math.max(0, sizeOf(r, u) - strOf(u)) + (u.members ? u.members.filter(m => m.woundedUntil > r.step).length : u.out.filter(t => t > r.step).length), 0);
    const hurt = r.heroes.filter(h => h.woundedUntil > r.step).length;
    return `<p>Every unit back to full strength, and every wounded member and officer returns to duty at once.</p>
      <p class="small">${missing ? `${plural(missing, 'member')} back in the ranks` : 'Every unit is already whole'}${hurt ? `, ${plural(hurt, 'officer')} out of the medbay` : ''}.</p>`;
  }
  if (o.kind === 'hero') {
    const d = HERO_BY_ID[o.hero];
    return `${token('HERO', 'hero', 'xl')}<h3>${esc(d.name)}</h3><div class="small dim">${esc(d.title)} · ${HERO_RARITY[d.rar].name}</div>
      <p class="small">${d.leads.length ? `Leads ${d.leads.map(a => ARMS[a]).join(', ')}: +${d.aura.atk}% attack, +${d.aura.armor} armor` : 'Leads no one: works alone'}</p>
      <p class="small">Alone: ${d.solo.atk} attack · ${d.solo.armor} armor · ${d.solo.hp} hp · ${d.solo.spd} speed</p>`;
  }
  if (o.kind === 'drill') {
    return `<p>Every unit in the run gains one veterancy rank: +${VET_ATK}% attack and +${VET_ARMOR} armor each.</p>
      <p class="small">${r.units.map(u => esc(u.name)).join(', ') || 'No units'}.</p>`;
  }
  return `<p>One more soldier, starfighter and vehicle berth, three more units in the task force, and one more orbital strike at the start of every Ground Assault.</p>
    <p class="small dim">Room for a Fresh unit spoil later.</p>`;
}

function spoilsScreen(panel, ctx, r) {
  const wrap = el(`<div class="strike spoils">
    ${runHead(r)}
    <div class="spread"><div><h2>Mission ${r.step} won. Choose your spoils</h2>
      <p class="small dim">Take one. The rest are gone. Then the next ${r.step === r.length - 1 ? 'mission, the Final Objective,' : 'missions'} come in.</p></div>
      <span class="small">Run winnings: <b>${credits(r.credits)}</b> cr</span></div>
    <div class="spoilgrid">${r.spoils.map((o, i) => `<div class="card click spoil sp-${o.kind}" data-spoil="${i}" role="button" tabindex="0">
      <div class="kicker">${esc(SPOIL_BY_ID[o.kind] ? SPOIL_BY_ID[o.kind].name : o.kind)}</div>${spoilBody(o, r)}
      <div class="spoilfoot"><span class="btnlike">Take this</span></div></div>`).join('')}</div>
  </div>`);
  wrap.querySelectorAll('[data-spoil]').forEach(c => {
    const pick = () => confirmSpoil(ctx, r, +c.dataset.spoil);
    c.onclick = pick; c.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } };
  });
  panel.append(wrap);
}

function confirmSpoil(ctx, r, i) {
  const o = r.spoils[i], name = SPOIL_BY_ID[o.kind] ? SPOIL_BY_ID[o.kind].name : o.kind;
  const what = o.kind === 'unit' ? UNIT_BY_ID[o.type].name : o.kind === 'hero' ? HERO_BY_ID[o.hero].name : '';
  const box = el(`<div class="box"><div class="kicker">Spoils</div><h3>Take ${esc(name)}${what ? `: ${esc(what)}` : ''}?</h3>
    <p class="small dim">The other spoils are gone once you choose.</p>
    <div class="row"><button class="primary" id="y">Take it</button><button id="n">Look again</button></div></div>`);
  box.querySelector('#n').onclick = closeModal;
  box.querySelector('#y').onclick = async () => {
    closeModal();
    if (await ctx.run(() => G.act('runPick', { index: i }))) { toast(`${name}${what ? `: ${what}` : ''}. The next orders are in.`); ctx.render(); }
  };
  modal(box);
}

// ---------- Summary ----------
function summaryScreen(panel, ctx, lr) {
  const [title, cls] = HOW[lr.how], hull = HULL_BY_ID[lr.hull], s = G.state();
  const art = lr.items.some(it => it.rarity === 'artifact');
  const wrap = el(`<div class="strike summary">
    <div class="aar-head ${cls}"><div class="kicker">Deep Strike · ${esc(lr.ship)}${hull ? ` · ${esc(hull.name)}` : ''}</div><div class="tc-big">${title}</div>
      <div>${lr.wins} of ${lr.length} missions won</div></div>
    ${art ? '<div class="banner artifact-banner"><b>Artifact recovered.</b> One of a kind, and only Deep Strike turns them up. It is in your Armory.</div>' : ''}
    <div class="aar-grid">
      <section class="card"><h3>To your account</h3>
        <div class="big"><b>${credits(lr.credits)}</b> cr · <span class="matc"><b>${credits(lr.materiel || 0)}</b> materiel</span></div>
        <div class="big"><b>${lr.schematics}</b> Prototype Schematic${lr.schematics === 1 ? '' : 's'}</div>
        <p class="small dim">You now hold ${plural(s.schematics || 0, 'schematic')}. Spend them on special rooms for your flagship.</p></section>
      <section class="card"><h3>Equipment</h3>${lr.items.length ? `<div class="ilist">${lr.items.map(it => itemCard(it)).join('')}</div><p class="small dim">In your Armory.</p>`
        : '<p class="dim">None this time. A run that wins 2 missions brings back a piece of equipment; finishing brings back an Artifact.</p>'}</section>
      <section class="card"><h3>Losses during the run</h3>
        <div class="record"><div><b class="bad">${lr.lost}</b><span>Members lost</span></div><div><b>${lr.unitsLost}</b><span>Units destroyed</span></div><div><b>${lr.heroesLost}</b><span>Officers fallen</span></div></div>
        <p class="small dim">They were the run's own. Your main forces are untouched.</p></section>
    </div>
    <div class="row">${lr.items.length ? '<button class="primary" data-go="armory">To the Armory</button>' : ''}<button ${lr.items.length ? '' : 'class="primary"'} id="rooms">Build rooms</button><button id="back">Back to Deep Strike</button></div>
  </div>`);
  wrap.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => { strikeView.summary = false; ctx.go(b.dataset.go); }; });
  wrap.querySelector('#rooms').onclick = () => { strikeView.summary = false; toRooms(ctx); };
  wrap.querySelector('#back').onclick = () => { strikeView.summary = false; ctx.render(); };
  panel.append(wrap);
}

// For the Codex: the rules list, without touching a save.
export { rulesHtml as strikeRulesHtml };
