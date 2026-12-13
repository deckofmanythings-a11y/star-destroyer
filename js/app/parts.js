// Small render pieces shared by several screens: unit tokens, member pips, countdowns, mission cards.
import * as G from './state.js';
import { active, sizeOf, strOf, unitXp, unitLeader } from '../game/rules.js';
import { MAIN } from './scope.js';
import { esc, timeLeft, credits } from './ui.js';
import { UNIT_BY_ID, RANKS, slackFor } from '../data/units.js';
import { ENEMY_BY_ID, FACTIONS } from '../data/enemies.js';
import { THEATERS, ARMS, VET_NAMES, VET_XP, vetOf, efficacy, LEAD_ATK, LEAD_ARMOR } from '../data/combat.js';
import { DIFF_NAMES, DIFF_DESC, materielFor, START_FORCE } from '../data/economy.js';
import { objectiveText } from '../game/gambits.js';
import { ARC_BY_ID, ENVIRONMENTS, envOf } from '../data/missions.js';

export const ARM_ORDER = ['infantry', 'fighter', 'armor'];
// What the Codex and the planner call each arm when it fights.
export const ARM_WORD = { infantry: 'Infantry', fighter: 'Starfighters', armor: 'Armor', hero: 'Heroes (solo)' };
export { ARMS };
// Singular arm word for "a free ___ berth".
export const ARM_ONE = { infantry: 'soldier', fighter: 'starfighter', armor: 'vehicle', hero: 'hero' };
// A type without its formation word: "Stormtrooper", "TIE Fighter", "AT-ST".
export const typeLabel = (type) => UNIT_BY_ID[type].name.replace(/ (Platoon|Squadron|Squad|Flight|Lance|Section|Phalanx|Group)$/, '');
// What one berth of this type is called at this size (docs/SCALE-PLAN.md): a squad of soldiers, an
// element (2 or 3), flight (4 or 5), squadron (6 to 11) or wing (12) of fighters, a lance of walkers.
export function formationWord(type, size) {
  const d = UNIT_BY_ID[type];
  if (d.arm === 'infantry') return type === 'dark_trooper' ? 'phalanx' : 'squad';
  if (d.arm === 'fighter') return size <= 3 ? 'element' : size < 6 ? 'flight' : size < 12 ? 'squadron' : 'wing';
  if (d.berth === 'walker') return 'lance';
  if (d.berth === 'tank') return size > 1 ? 'section' : '';
  return '';
}
// "Stormtrooper squad", "TIE Fighter element", "AT-AT".
export const unitKind = (type, size) => { const w = formationWord(type, size); return typeLabel(type) + (w ? ' ' + w : ''); };
// Ranks of named members, with a small chevron insignia (one bar per step).
export const rankName = (type, rank) => RANKS[UNIT_BY_ID[type].arm][rank] || '';
export const rankTag = (type, rank) => `<span class="rk r${rank | 0}" title="${esc(rankName(type, rank))}">${'<i></i>'.repeat((rank | 0) + 1)}</span><span class="rkn">${esc(rankName(type, rank))}</span>`;
// A named member as text: "TK-4821" or "TK-4821 “Vex”".
export const memberLabel = (m) => `<b class="desig">${esc(m.id)}</b>${m.name ? ` <span class="mname">“${esc(m.name)}”</span>` : ''}`;
// A new Captain's forces in words, from data/economy.js: "6 Stormtroopers (1 a Corporal) and 2 TIE Fighters".
export function startForceText() {
  const parts = START_FORCE.map(f => {
    const ranked = (f.ranks || []).filter(r => r > 0), d = UNIT_BY_ID[f.type];
    const who = `${f.n} ${typeLabel(f.type)}${f.n === 1 ? '' : 's'}`;
    return ranked.length ? `${who} (${ranked.length} of them ${ranked.length === 1 ? aAn(RANKS[d.arm][ranked[0]]) : 'ranked'})` : who;
  });
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts.join('');
}
// What a ranking member adds to the unit they lead.
export const leadBonus = (rank) => (rank > 0 ? `+${LEAD_ATK[rank]}% attack${LEAD_ARMOR[rank] ? `, +${LEAD_ARMOR[rank]} armor` : ''}` : '');
// "an Arquitens-class…", "a Victory-class…"
export const aAn = (s) => (/^[AEIOU]/i.test(s) ? 'an ' : 'a ') + s;

// A unit drawn as a typographic token: its short code in an angled plate, colored by arm
// (or by faction for the enemy, via --c).
export const token = (short, arm, extra = '', style = '') =>
  `<span class="tok arm-${esc(arm)} ${extra}"${style ? ` style="${style}"` : ''}>${esc(short)}</span>`;
export const enemyToken = (type) => {
  const d = ENEMY_BY_ID[type];
  return token(d.short, 'enemy', '', `--c:${FACTIONS[d.faction].color}`);
};

// Live countdown: the 1-second ticker in main.js rewrites every [data-until]. rerender: redraw the
// screen when it runs out (for a countdown that unlocks a button).
export const countdown = (until, rerender = false) => `<span class="cd" data-until="${+until}"${rerender ? ' data-rerender' : ''}>${timeLeft(until, G.now())}</span>`;

export function pips(fit, recovering, lost) {
  let s = '';
  for (let i = 0; i < fit; i++) s += '<i class="p fit"></i>';
  for (let i = 0; i < recovering; i++) s += '<i class="p rec"></i>';
  for (let i = 0; i < lost; i++) s += '<i class="p lost"></i>';
  return `<span class="pips">${s}</span>`;
}

// When someone out of action is back: a live countdown on the main save, a mission count in a run
// (whose clock is the mission number). "back in 4:12" / "back after the next mission".
export function returnText(t, sc = MAIN) {
  if (!sc.isRun) return `back in ${countdown(t)}`;
  const n = t - sc.clock();
  return n <= 1 ? 'back after the next mission' : `back after ${n} missions`;
}

// A unit's state right now: fit members, those recovering (and the soonest return), empty places.
// size = seats in its berth on this hull; named = one person per seat (members), else a whole unit.
export function unitStatus(u, sc = MAIN) {
  const d = UNIT_BY_ID[u.type], t = sc.clock(), size = sizeOf(sc.save(), u), str = strOf(u), slack = slackFor(u.type, size);
  const outs = u.members ? u.members.filter(m => m.woundedUntil > t).map(m => m.woundedUntil) : u.out.filter(x => x > t);
  const fit = active(u, t), rec = Math.min(str, outs.length), xp = unitXp(u, t), leader = unitLeader(u, t);
  return { def: d, size, slack, str, named: !!u.members, fit, rec, lost: Math.max(0, size - str), soonest: outs.length ? Math.min(...outs) : 0, eff: efficacy(fit, size, slack), xp, vet: vetOf(xp), leader, lead: leader ? leader.rank : 0 };
}

export const vetTag = (v) => (v > 0 ? `<span class="vet v${v}">${VET_NAMES[v]}</span>` : '<span class="vet v0">Green</span>');
export function xpProgress(xp) {
  const v = vetOf(xp);
  if (v >= VET_XP.length - 1) return { v, pct: 100, text: `${xp} xp · max rank` };
  const lo = VET_XP[v], hi = VET_XP[v + 1];
  return { v, pct: Math.floor(((xp - lo) * 100) / (hi - lo)), text: `${xp}/${hi} xp to ${VET_NAMES[v + 1]}` };
}

// The planet's environment, as a tag; nothing for a temperate world.
export const missionEnv = (m) => m.env || envOf(m.planet);
export function envTag(env) {
  const e = ENVIRONMENTS[env];
  if (!e || !e.kit) return '';
  return `<span class="envtag" style="--c:${e.color}" title="${esc(e.name)}: infantry without a ${esc(e.kit)} kit fight at reduced attack on the surface">${esc(e.name)}</span>`;
}

export const factionTag = (id) => `<span class="fac" style="--c:${FACTIONS[id].color}">${esc(FACTIONS[id].name)}</span>`;
export const diffTag = (d) => `<span class="diff d${d}" title="Difficulty ${d} of 5. ${esc(DIFF_DESC[d] || '')}">${'◆'.repeat(d)}${'◇'.repeat(5 - d)} ${esc(DIFF_NAMES[d])}</span>`;
export const theaterChips = (stages) =>
  `<span class="chips">${stages.map((s, i) => `<span class="chip th-${s.theater}">${i + 1}. ${esc(THEATERS[s.theater].name)}</span>`).join('<span class="arrow">›</span>')}</span>`;

// "Starfighters, then Infantry or Heroes": what each stage can use, in order, de-duplicated.
export function armsNeeded(stages) {
  const seen = new Set(), parts = [];
  for (const s of stages) {
    const k = THEATERS[s.theater].arms.join('|');
    if (seen.has(k)) continue; seen.add(k);
    parts.push(THEATERS[s.theater].arms.map(a => ARM_WORD[a]).join(' or '));
  }
  return parts.join(' · ');
}

export function cardKindLabel(m) {
  if (m.kind === 'arc') { const a = ARC_BY_ID[m.arc]; return `${esc(a.name)} · Chapter ${m.step + 1} of ${a.chapters.length}`; }
  if (m.kind === 'proving') return 'Proving Action';
  if (m.kind === 'special') return 'Special Operation';
  if (m.kind === 'final') return 'Final Objective';
  return '';
}

export function missionCard(m, opts = {}) {
  const kind = cardKindLabel(m);
  return `<div class="card click mission k-${m.kind || 'board'}" data-mission="${esc(m.id)}" style="--c:${FACTIONS[m.faction].color}">
    ${kind ? `<div class="kind">${kind}</div>` : ''}
    <div class="spread"><h3>${esc(m.name)}</h3>${diffTag(m.diff)}</div>
    <div class="small"><span class="planet">${esc(m.planet)}</span>${envTag(missionEnv(m)) ? ' ' + envTag(missionEnv(m)) : ''} · ${factionTag(m.faction)}</div>
    <div class="mrow">${theaterChips(m.stages)}</div>
    <div class="small dim">Needs: ${armsNeeded(m.stages)}</div>
    <div class="small dim">Enemy units: ${m.stages.map(s => s.enemies.length).join(' / ')}</div>
    <div class="small diffdesc d${m.diff}">${esc(DIFF_DESC[m.diff] || '')}</div>
    <p class="flav">${esc(m.text)}</p>
    ${m.gambit && !opts.run ? `<div class="gtag" title="${esc(m.gambit.objs.map(objectiveText).join(' · '))}">◆ Gambit: ${esc(m.gambit.name)} · ${m.gambit.objs.length} objective${m.gambit.objs.length === 1 ? '' : 's'}</div>` : ''}
    <div class="spread reward"><span><b>${credits(m.credits)}</b> cr</span>${opts.run ? '' : `<span class="matc"><b>${credits(materielFor(m.credits))}</b> materiel</span>`}<span><b>${m.xp}</b> xp</span></div>
  </div>`;
}

// A mission offered on the board or held as a card (in the main save, or in a run).
export const findMission = (id, s = G.state()) => (s ? s.board.offers.find(o => o.id === id) || (s.cards || []).find(o => o.id === id) || null : null);
