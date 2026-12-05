// Codex: the rules in plain language. Every number comes from the data modules, so it can't drift.
// Readable without signing in (it never touches the save).
import { el, esc, credits } from './ui.js';
import { UNITS, UNIT_BY_ID } from '../data/units.js';
import { ENEMIES, FACTIONS } from '../data/enemies.js';
import { HEROES, HERO_RARITY, HERO_AURA_PER_LVL, HERO_SOLO_PER_LVL } from '../data/heroes.js';
import { HULLS, TRACKS, TRACK_BASE_COST, BOARD_BASE, MEDBAY_PCT } from '../data/hulls.js';
import { THEATRES, ARMS, MAX_ROUNDS, VET_XP, VET_NAMES, VET_ATK, VET_ARMOR, RETREAT, AIR_SUPPORT_PCT, ORBITAL_ATK, STRAFE_ATK, efficacy, DEATH_PCT, LEADER_HIT_CAP, LEADER_DEATH_PCT } from '../data/combat.js';
import * as E from '../data/economy.js';
import { TEMPLATES, ARCS } from '../data/missions.js';
import { token, ARM_WORD } from './parts.js';

const min = (ms) => `${Math.round(ms / 60000)} min`;
const pct = (n, total) => `${Math.round((n * 1000) / total) / 10}%`;
const table = (head, rows) => `<div class="tablewrap"><table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table></div>`;
const vs = (d) => [d.vs ? Object.entries(d.vs).map(([a, p]) => `${p}% vs ${a}`).join(', ') : '', d.support ? `air strike ${d.support}%` : ''].filter(Boolean).join('; ');

export function renderCodex(panel) {
  const unitRows = UNITS.map(d => [token(d.short, d.arm, 'sm'), `<b>${esc(d.name)}</b><div class="small dim">${esc(d.desc)}</div>`, ARMS[d.arm], d.size, d.slack, d.mhp, d.atk, d.armor, d.spd, vs(d), esc(HULLS[d.tier].short), d.buy ? credits(d.cost) : `<span class="dim">Requisition</span>`]);
  const enemyBlocks = Object.values(FACTIONS).map(f => `<h3 style="color:${f.color}">${esc(f.name)}</h3>` + table(['', 'Unit', 'Kind', 'Size', 'HP', 'Atk', 'Armour', 'Spd', 'Special', 'Seen in', 'Threat'],
    ENEMIES.filter(e => e.faction === f.id).map(e => [token(e.short, 'enemy', 'sm', `--c:${f.color}`), esc(e.name), e.arm, e.size, e.mhp, e.atk, e.armor, e.spd, vs(e), e.theatres.map(t => THEATRES[t].name).join(', '), e.pts])));
  const heroRows = HEROES.map(h => [`<b>${esc(h.name)}</b><div class="small dim">${esc(h.title)}</div>`, HERO_RARITY[h.rar].name, h.canon ? 'Canon' : 'Original', h.leads.map(a => ARMS[a]).join(', ') || '–', h.leads.length ? `+${h.aura.atk}% / +${h.aura.armor}` : '–', `${h.solo.atk} / ${h.solo.armor} / ${h.solo.hp} / ${h.solo.spd}`]);
  const hullRows = HULLS.map((h, i) => [`<b>${esc(h.name)}</b>`, h.len, `${h.base.infantry} / ${h.base.fighter} / ${h.base.armour} / ${h.base.hero}`, h.trackMax, `${credits(TRACK_BASE_COST * h.costMul)}–${credits(TRACK_BASE_COST * h.costMul * h.trackMax)}`, credits(E.NEW_ORDERS_COST[i]), credits(E.TIER_BUDGET[i])]);
  const effRows = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(a => [a, `${efficacy(a, 10, 2)}%`]);
  const vetRows = VET_NAMES.map((n, i) => [n, VET_XP[i], `+${VET_ATK * i}%`, `+${VET_ARMOR * i}`, `+${HERO_AURA_PER_LVL * i}% aura, +${HERO_SOLO_PER_LVL * i}% solo`]);
  const deathRows = Object.entries(DEATH_PCT).map(([a, [w, l]]) => [ARMS[a], `${w}%`, `${l}%`]);
  const packBlocks = E.PACKS.map(p => {
    if (!p.table) {
      const tot = Object.values(HERO_RARITY).reduce((n, r) => n + r.w, 0);
      return `<h3>${esc(p.name)} · ${credits(p.price)} cr</h3><p>${esc(p.desc)}</p>` + table(['Rarity', 'Chance'], Object.values(HERO_RARITY).map(r => [r.name, pct(r.w, tot)]));
    }
    const tot = p.table.reduce((n, r) => n + r[1], 0), vt = p.vet.reduce((n, r) => n + r[1], 0);
    return `<h3>${esc(p.name)} · ${credits(p.price)} cr</h3><p>${esc(p.desc)}</p>` +
      table(['Unit', 'Weight', 'Chance (all unlocked)', 'Needs'], p.table.map(([id, w]) => [esc(UNIT_BY_ID[id].name), w, pct(w, tot), esc(HULLS[UNIT_BY_ID[id].tier].short)])) +
      `<p class="small">Starting veterancy: ${p.vet.map(([v, w]) => `${VET_NAMES[v]} ${pct(w, vt)}`).join(' · ')}</p>`;
  }).join('');
  const dsum = E.DIFF_WEIGHTS.reduce((a, b) => a + b, 0);

  panel.append(el(`<div class="codex">
    <h1>Codex</h1>
    <p>You are the Captain of an Imperial warship. You start in a Raider-class corvette with ${E.START_UNITS.map(t => UNIT_BY_ID[t].name).join(', ')} and ${credits(E.START_CREDITS)} credits. Take missions from the board, keep your forces alive, upgrade your ship, and earn a bigger one.</p>

    <h2>Missions</h2>
    <p>The board holds ${BOARD_BASE} missions plus one per Bridge level (at most 9) and is redealt every ${min(E.BOARD_MS)}; you can pay to redeal it sooner. A board mission is gone once you attempt it, win or lose. Special Orders (cards) stay in your hand until you win them.</p>
    ${table(['Mission', 'Stages', 'From', 'Against'], TEMPLATES.map(t => [`<b>${esc(t.name)}</b><div class="small dim">${esc(t.text)}</div>`, t.stages.map(s => THEATRES[s].name).join(' → '), esc(HULLS[t.minTier].short), t.factions.map(f => FACTIONS[f].short).join(', ') + (t.heroOnly ? ' <span class="small dim">(only offered once you have a hero)</span>' : '')]))}
    ${table(['Difficulty', 'Enemy strength', 'Pay per 100 threat', 'How often', 'Special Order drop on a win'], E.DIFF_NAMES.slice(1).map((n, i) => [`${i + 1}. ${n}`, `${E.DIFF_PCT[i + 1]}%`, `${E.REWARD_PCT[i + 1]} cr`, pct(E.DIFF_WEIGHTS[i + 1], dsum), `${E.CARD_DROP_PCT[i + 1]}%`]))}
    <p>Win: the full reward, and every surviving unit gains the mission's xp. Lose or withdraw: no credits, a third of the xp. Special Operations pay ${E.CARD_REWARD_PCT}% of a normal mission. Each win also has a ${E.ARC_DROP_PCT}% chance to start a story arc you haven't begun; winning a chapter deals the next one.</p>
    <h3>Story arcs</h3>
    <ul>${ARCS.map(a => `<li><b>${esc(a.name)}</b> (${esc(FACTIONS[a.faction].name)}): ${a.chapters.map(c => esc(c.name)).join(' → ')}</li>`).join('')}</ul>

    <h2>Battle</h2>
    <p>A mission is a sequence of stages, each fought in one theatre. In every stage both sides line up in lanes. Your force order is your lane order: the first units that can fight in that theatre take the lanes, the rest wait in reserve and step in when a lane empties. Each round every unit in a lane attacks the enemy opposite, or the nearest one if that lane is empty; faster units shoot first. A stage not won in ${MAX_ROUNDS} rounds is lost.</p>
    ${table(['Theatre', 'Lanes', 'Who fights'], Object.values(THEATRES).map(t => [`<b>${t.name}</b>`, t.width, t.arms.map(a => ARM_WORD[a]).join(', ')]))}
    <h3>Carry-over between stages</h3>
    <ul>
      <li>Units keep their losses from stage to stage. Only survivors fight on.</li>
      <li>Win the Space Battle and each surviving squadron opens every Ground Assault with an air strike (${AIR_SUPPORT_PCT}% of its attack; bombers more). Your Turbolaser Batteries add one orbital strike (attack ${ORBITAL_ATK}) per level.</li>
      <li>Lose a Space Battle that is not the last stage and the mission goes on, but you land under fire: enemy fighters strafe every landing unit (attack ${STRAFE_ATK}) and you get no air or orbital support. You can choose to send no fighters at all and concede the sky.</li>
      <li>Losing any other stage ends the mission.</li>
    </ul>
    <h3>The 10-man rule</h3>
    <p>A unit fights at full strength while no more than its slack of members are out (2 for a 10-man platoon). Beyond that its attack falls in proportion. Example, a 10-man platoon:</p>
    ${table(['Members fit', 'Efficacy'], effRows)}
    <h3>Withdrawal orders</h3>
    ${table(['Order', 'Meaning'], Object.values(RETREAT).map(r => [esc(r.name), esc(r.desc)]))}

    <h2>Losses</h2>
    <p>After the battle, every member put out of action is either lost for good or comes back after a while. Losing the mission makes it worse. A unit reduced to nobody is destroyed and goes on the Memorial.</p>
    ${table(['Arm', 'Lost for good (mission won)', '(mission lost)'], deathRows)}
    <p>A hero leading a unit is hit with a chance equal to the unit's losses (at most ${LEADER_HIT_CAP}%, or certain if the unit is wiped out); a hit hero dies ${LEADER_DEATH_PCT[0]}% of the time on a won mission, ${LEADER_DEATH_PCT[1]}% on a lost one, ${LEADER_DEATH_PCT[2]}% if the unit was wiped out. Otherwise they are wounded.</p>

    <h2>Timers</h2>
    ${table(['What', 'Time (before Medbay)'], [...Object.entries(E.RECOVER_MS).map(([a, ms]) => [`${ARMS[a]} recovering`, min(ms)]), ['Reinforcements arriving', min(E.REINFORCE_MS)], ['Mission board redeal', min(E.BOARD_MS)]])}
    <p>Each Medbay level makes recovery and reinforcement ${MEDBAY_PCT}% faster (down to 36% of the time). Reinforcing costs ${E.REINFORCE_COST_PCT}% of a member's share of the unit's price per missing member; the replacements are green and dilute the unit's experience. Dismissing a unit refunds ${E.DISMISS_REFUND_PCT}% of its price, scaled by its strength.</p>

    <h2>Veterancy</h2>
    ${table(['Rank', 'XP', 'Attack', 'Armour', 'Hero level bonus'], vetRows)}

    <h2>Your units</h2>
    ${table(['', 'Unit', 'Arm', 'Size', 'Slack', 'HP', 'Atk', 'Armour', 'Spd', 'Special', 'From', 'Cost'], unitRows)}

    <h2>Heroes</h2>
    <p>Officers lead a unit (it gets their aura and they go with it) or go alone as a one-member unit into Ground, Objective and Covert stages. They level on the same xp ladder as units. They can be wounded and killed.</p>
    ${table(['Officer', 'Rarity', '', 'Leads', 'Aura (atk / armour)', 'Solo (atk / armour / hp / spd)'], heroRows)}

    <h2>The flagship</h2>
    ${table(['Hull', 'Length', 'Berths (inf / fighter / armour / hero)', 'Track max', 'Upgrade prices', 'New orders', 'Enemy budget'], hullRows)}
    ${table(['System', 'Effect'], TRACKS.map(t => [`<b>${t.name}</b>`, esc(t.desc)]))}
    <p>When every system is at the hull's limit, a Proving Action (difficulty ${E.PROVING_DIFF}, double pay) appears in your Special Orders. Win it and you are given the next hull, which you name. Your units and officers move with you; the new hull's systems start again at level 0, from bigger base berths.</p>

    <h2>Requisition</h2>
    <p>Boosters rolled by Sector Command. Each needs a free berth of its arm. Any of them has a ${E.PACK_CARD_PCT}% chance to also hold a Special Order. Units your hull cannot yet carry are left out of the draw.</p>
    ${packBlocks}

    <h2>Enemies</h2>
    ${enemyBlocks}
  </div>`));
}
