// Codex: the rules in plain language. Every number comes from the data modules, so it can't drift.
// Readable without signing in (it never touches the save).
import { el, esc, credits } from './ui.js';
import { UNITS, UNIT_BY_ID } from '../data/units.js';
import { ENEMIES, FACTIONS } from '../data/enemies.js';
import { HEROES, HERO_RARITY, HERO_AURA_PER_LVL, HERO_SOLO_PER_LVL } from '../data/heroes.js';
import { HULLS, TRACKS, TRACK_BASE_COST, BOARD_BASE, MEDBAY_PCT, baseBerths, maxBerths, tracksOf, trackMaxOf } from '../data/hulls.js';
import { ENV_PENALTY_PCT, ENV_ARMS, ENV_THEATERS, MIN_DEATH_PCT } from '../data/combat.js';
import { THEATERS, ARMS, MAX_ROUNDS, VET_XP, VET_NAMES, VET_ATK, VET_ARMOR, RETREAT, AIR_SUPPORT_PCT, ORBITAL_ATK, STRAFE_ATK, efficacy, DEATH_PCT, LEADER_HIT_CAP, LEADER_DEATH_PCT } from '../data/combat.js';
import * as E from '../data/economy.js';
import { TEMPLATES, ARCS, ENVIRONMENTS, PLANET_ENV } from '../data/missions.js';
import { GEAR_SLOTS, SLOT_NAMES, RARITIES, ITEMS, AFFIXES } from '../data/gear.js';
import { token, ARM_WORD } from './parts.js';
import * as RN from '../data/run.js';
import { OBJECTIVES } from '../game/gambits.js';
import * as OR from '../data/orders.js';
import { strikeRulesHtml } from './strike.js';
import { MAPMODE } from './api.js';
import * as MS from '../data/mapstats.js';

const mapDesc = (d) => (MAPMODE && MS.MAP_ORDER_DESC[d.id]) || d.desc;
// The Battle section when missions are fought on maps (docs/MAP-COMBAT.md).
function mapBattleHtml() {
  return `<p>A mission is a sequence of stages, each fought in one theater on its own map: a square grid you see before you commit. You deploy in the left-hand columns, the enemy in the right-hand ones. You place your units and give each a stance, then watch: once the battle starts every unit follows its stance on its own. Units that do not fit in the deploy zone wait in reserve and come on as room opens.</p>
    <p>Each turn every unit, fastest first, moves and then shoots one enemy it can see within its range. Walls, cliffs and asteroids block movement and line of sight. A stage not won in ${MS.MAX_TURNS} turns is lost.</p>
    ${table(['Theater', 'Who fights'], Object.values(THEATERS).map(t => [`<b>${t.name}</b>`, t.arms.map(a => ARM_WORD[a]).join(', ')]))}
    <h3>Terrain and position</h3>
    ${table(['What', 'Effect'], [
      ['Cover', `+${MS.COVER_ARMOR} armor against shots from the front. Infantry directly behind a friendly walker count as in cover.`],
      ['High ground', `+${MS.HIGH_PCT}% damage when shooting down at a target that is not on high ground.`],
      ['Road', 'Cheaper to move along.'], ['Rough ground', 'Costs more to cross.'],
      ['Flank shot', `+${MS.FLANK_PCT}% damage, from the side of the target's facing. Cover does not help.`],
      ['Rear shot', `+${MS.REAR_PCT}% damage, from behind. Cover does not help.`],
      ['Point blank', `Infantry and officers do +${MS.ADJ_PCT}% to an adjacent target.`],
      ['Hidden units', `Some enemies start hidden and show themselves when they fire or when one of yours comes within ${MS.REVEAL_RANGE} tiles.`],
    ])}
    <h3>Objectives</h3>
    <p>In Ground Assault and Objective stages, a unit of yours standing on the objective for ${MS.HOLD_TURNS} turns running, with no enemy within ${MS.HOLD_CLEAR} tiles, wins the stage outright. Destroying every enemy also wins it.</p>
    <h3>Stances</h3>
    ${table(['Stance', 'What the unit does'], MS.STANCES.map(s => [`<b>${esc(s.name)}</b>`, esc(s.desc)]))}
    <p>The AT-AT takes two tiles, never counts as in cover, and only steps forward or pivots.</p>
    <h3>Watching the battle</h3>
    <p>Cinematic view follows the key moments with the camera; Tactical view shows the whole field, top down. Both show the same battle.</p>`;
}
const min = (ms) => `${Math.round(ms / 60000)} min`;
const pct = (n, total) => `${Math.round((n * 1000) / total) / 10}%`;
const table = (head, rows) => `<div class="tablewrap"><table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table></div>`;
const vs = (d) => [d.vs ? Object.entries(d.vs).map(([a, p]) => `${p}% vs ${a}`).join(', ') : '', d.support ? `air strike ${d.support}%` : ''].filter(Boolean).join('; ');

export function renderCodex(panel) {
  const unitRows = UNITS.map(d => [token(d.short, d.arm, 'sm'), `<b>${esc(d.name)}</b><div class="small dim">${esc(d.desc)}</div>`, ARMS[d.arm], d.size, d.slack, d.mhp, d.atk, d.armor, d.spd, vs(d), esc(HULLS[d.tier].short), d.buy ? credits(d.cost) : `<span class="dim">Requisition</span>`]);
  const enemyBlocks = Object.values(FACTIONS).map(f => `<h3 style="color:${f.color}">${esc(f.name)}</h3>` + table(['', 'Unit', 'Kind', 'Size', 'HP', 'Atk', 'Armor', 'Spd', 'Special', 'Seen in', 'Threat'],
    ENEMIES.filter(e => e.faction === f.id).map(e => [token(e.short, 'enemy', 'sm', `--c:${f.color}`), esc(e.name), e.arm, e.size, e.mhp, e.atk, e.armor, e.spd, vs(e), e.theaters.map(t => THEATERS[t].name).join(', '), e.pts])));
  const heroRows = HEROES.map(h => [`<b>${esc(h.name)}</b><div class="small dim">${esc(h.title)}</div>`, HERO_RARITY[h.rar].name, h.canon ? 'Canon' : 'Original', h.leads.map(a => ARMS[a]).join(', ') || '–', h.leads.length ? `+${h.aura.atk}% / +${h.aura.armor}` : '–', `${h.solo.atk} / ${h.solo.armor} / ${h.solo.hp} / ${h.solo.spd}`]);
  const hullRows = HULLS.map((h, i) => [`<b>${esc(h.name)}</b>`, h.len, Object.values(baseBerths(h.id)).join(' / '), Object.values(maxBerths(h.id)).join(' / '), tracksOf(h.id).map(t => `${esc(t.name)} ${trackMaxOf(h.id, t.id)}`).join(', '), `${credits(TRACK_BASE_COST * h.costMul)}${h.levels > 1 ? '–' + credits(TRACK_BASE_COST * h.costMul * h.levels) : ''} materiel`, credits(E.NEW_ORDERS_COST[i]), credits(E.TIER_BUDGET[i])]);
  const effRows = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(a => [a, `${efficacy(a, 10, 2)}%`]);
  const vetRows = VET_NAMES.map((n, i) => [n, VET_XP[i], `+${VET_ATK * i}%`, `+${VET_ARMOR * i}`, `+${HERO_AURA_PER_LVL * i}% aura, +${HERO_SOLO_PER_LVL * i}% solo`]);
  const deathRows = Object.entries(DEATH_PCT).map(([a, [w, l]]) => [ARMS[a], `${w}%`, `${l}%`]);
  // Rarity odds of one item: Standard keeps its weight, the rest are boosted; a floor removes the rarities below it.
  const rarOdds = (floor, boost) => {
    const fi = RARITIES.findIndex(r => r.id === (floor || 'standard'));
    const rows = RARITIES.map((r, i) => (i < fi || r.special ? 0 : r.id === 'standard' ? r.weight : Math.floor((r.weight * (boost || 100)) / 100)));
    const tot = rows.reduce((a, b) => a + b, 0);
    return rows.map((w, i) => (RARITIES[i].special ? '<span class="dim">Deep Strike only</span>' : w ? pct(w, tot) : '–'));
  };
  const packBlocks = E.PACKS.map(p => {
    if (p.arm === 'gear') {
      const first = rarOdds(p.floor, p.boost), rest = rarOdds('standard', p.boost);
      return `<h3>${esc(p.name)} · ${credits(p.price)} cr</h3><p>${esc(p.desc)} No berth needed, but it cannot be opened if the Armory would go over ${E.GEAR_MAX} items.</p>` +
        table(['Rarity', 'First item', `Other ${p.items - 1}`], RARITIES.map((r, i) => [`<span style="color:${r.color}">${esc(r.name)}</span>`, first[i], rest[i]]));
    }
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
    ${table(['Mission', 'Stages', 'From', 'Against'], TEMPLATES.map(t => [`<b>${esc(t.name)}</b><div class="small dim">${esc(t.text)}</div>`, t.stages.map(s => THEATERS[s].name).join(' → '), esc(HULLS[t.minTier].short), t.factions.map(f => FACTIONS[f].short).join(', ') + (t.heroOnly ? ' <span class="small dim">(only offered once you have a hero)</span>' : '')]))}
    ${table(['Difficulty', 'Enemy strength', 'Pay per 100 threat', 'How often', 'Special Order drop on a win'], E.DIFF_NAMES.slice(1).map((n, i) => [`${i + 1}. ${n}`, `${E.DIFF_PCT[i + 1]}%`, `${E.REWARD_PCT[i + 1]} cr`, pct(E.DIFF_WEIGHTS[i + 1], dsum), `${E.CARD_DROP_PCT[i + 1]}%`]))}
    <p>Win: the full reward, and every surviving unit gains the mission's xp. Lose or withdraw: no credits, a third of the xp. Special Operations pay ${E.CARD_REWARD_PCT}% of a normal mission. Each win also has a ${E.ARC_DROP_PCT}% chance to start a story arc you haven't begun; winning a chapter deals the next one.</p>
    <h3>Story arcs</h3>
    <ul>${ARCS.map(a => `<li><b>${esc(a.name)}</b> (${esc(FACTIONS[a.faction].name)}): ${a.chapters.map(c => esc(c.name)).join(' → ')}</li>`).join('')}</ul>

    <h2>Battle</h2>
    ${MAPMODE ? mapBattleHtml() : ''}
    <p${MAPMODE ? ' hidden' : ''}>A mission is a sequence of stages, each fought in one theater. In every stage both sides line up in lanes. Your force order is your lane order: the first units that can fight in that theater take the lanes, the rest wait in reserve and step in when a lane empties. Each round every unit in a lane attacks the enemy opposite, or the nearest one if that lane is empty; faster units shoot first. A stage not won in ${MAX_ROUNDS} rounds is lost.</p>
    ${MAPMODE ? '' : table(['Theater', 'Lanes', 'Who fights'], Object.values(THEATERS).map(t => [`<b>${t.name}</b>`, t.width, t.arms.map(a => ARM_WORD[a]).join(', ')]))}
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
    ${table(['What', 'Time (before Medbay)'], [...Object.entries(E.RECOVER_MS).map(([a, ms]) => [`${ARMS[a]} recovering`, min(ms)]), ['Mission board redeal', min(E.BOARD_MS)]])}
    <p>Each Medbay level makes recovery ${MEDBAY_PCT}% faster (down to 36% of the time). Reinforcing costs ${E.REINFORCE_COST_PCT}% of a member's share of the unit's price per missing member. Replacements report at once and are fit for duty; they are green and dilute the unit's experience.</p>
    <h2>Battle orders</h2>
    <p>Set on the deploy screen, for that mission only. The first choice in each list is the default and changes nothing.</p>
    <h3>Doctrine</h3><ul>${OR.DOCTRINES.map(d => `<li><b>${esc(d.name)}</b>: ${esc(mapDesc(d))}</li>`).join('')}</ul>
    <h3>Fire orders</h3><ul>${OR.FIRE_ORDERS.map(d => `<li><b>${esc(d.name)}</b>: ${esc(mapDesc(d))}</li>`).join('')}</ul>
    <h3>Bombardment plan</h3><p>Only matters in a Ground Assault, and only if the flagship has Turbolaser Batteries.</p><ul>${OR.ORBITAL_PLANS.map(d => `<li><b>${esc(d.name)}</b>: ${esc(mapDesc(d))}</li>`).join('')}${MAPMODE ? '<li><b>Walking barrage</b>: the strikes fall one column at a time, working toward the enemy’s edge of the map.</li>' : ''}</ul>
    <h3>Support</h3><p>One paid extra per mission. It costs ${OR.SUPPORT_COST_PCT}% of the mission's credits (at least ${OR.SUPPORT_MIN_COST} cr), paid at launch whether you win or lose.</p><ul>${OR.SUPPORTS.slice(1).map(d => `<li><b>${esc(d.name)}</b>: ${esc(mapDesc(d))}</li>`).join('')}</ul>
    <h3>Holding a unit back</h3><p>On a mission with more than one stage, each committed unit can be told to join from a later stage. It sits out the earlier stages untouched and arrives fresh; the units that go in first carry those stages alone. A stage cannot be left with every eligible unit held back.</p>
    <h2>Gambits</h2>
    <p>Some missions carry a <b>Gambit</b>: an optional bet with one to three objectives. You decide on the deploy screen whether to try for it. The chance a mission has one rises with difficulty: ${E.GAMBIT_PCT.slice(1).map((p, i) => `${esc(E.DIFF_NAMES[i + 1])} ${p}%`).join(', ')}. Deep Strike missions never have one.</p>
    <p><b>Make it</b> (win the mission with every objective met) and the mission pays far more, plus a guaranteed item. <b>Miss any objective</b> and the mission pays no credits and no materiel at all, even if you win. Experience is earned either way, and leaving a Gambit alone costs nothing.</p>
    ${table(['Objectives', 'Extra credits and materiel', 'Guaranteed item'], [1, 2, 3].map(n => [n, `+${E.GAMBIT_BONUS_PCT[n]}%`, `${esc(RARITIES.find(r => r.id === E.GAMBIT_ITEM_FLOOR[n]).name)} or better`]))}
    ${table(['Objective', 'What it asks'], Object.values(OBJECTIVES).map(d => [`<b>${esc(d.name)}</b>${d.limit ? ' <span class="small dim">(limit)</span>' : ''}`, esc(d.text(d.make ? { n: 'N' } : {}))]))}
    <p class="small dim">N scales with the size of the opposition. A limit only restricts what you send, so a Gambit never consists of limits alone.</p>
    <h2>Materiel</h2>
    <p>Flagship systems are built with <b>materiel</b>, not credits, and materiel is spent on nothing else. Every won mission pays materiel equal to ${E.MATERIEL_PCT}% of its credits, and a Deep Strike pays it the same way on what the run brings home. A new Captain starts with ${E.START_MATERIEL}. Credits pay for units, reinforcements, Requisition and new orders.</p>
    <p> Dismissing a unit refunds ${E.DISMISS_REFUND_PCT}% of its price, scaled by its strength.</p>

    <h2>Veterancy</h2>
    ${table(['Rank', 'XP', 'Attack', 'Armor', 'Hero level bonus'], vetRows)}

    <h2>Your units</h2>
    ${table(['', 'Unit', 'Arm', 'Size', 'Slack', 'HP', 'Atk', 'Armor', 'Spd', 'Special', 'From', 'Cost'], unitRows)}

    <h2>Heroes</h2>
    <p>Officers lead a unit (it gets their aura and they go with it) or go alone as a one-member unit into Ground, Objective and Covert stages. They level on the same xp ladder as units. They can be wounded and killed.</p>
    ${table(['Officer', 'Rarity', '', 'Leads', 'Aura (atk / armor)', 'Solo (atk / armor / hp / spd)'], heroRows)}

    <h2>The flagship</h2>
    ${table(['Hull', 'Length', 'Berths at the start (inf / fighter / armor / hero)', 'Fully upgraded', 'Systems and their levels', 'Price per level', 'New orders', 'Enemy budget'], hullRows)}
    ${table(['System', 'Effect'], TRACKS.map(t => [`<b>${t.name}</b>`, esc(t.desc)]))}
    <p>When every system is at the hull's limit, a Proving Action (difficulty ${E.PROVING_DIFF}, double pay) appears in your Special Orders. Win it and you are given the next hull, which you name. Your units and officers move with you; the new hull's systems start again at level 0, with at least the berths you had. The Raider is a short first command: one squadron, no armor, and one level in each of its four systems.</p>

    <h2>Requisition</h2>
    <p>Boosters rolled by Sector Command. Each needs a free berth of its arm. Any of them has a ${E.PACK_CARD_PCT}% chance to also hold a Special Order. Units your hull cannot yet carry are left out of the draw.</p>
    ${packBlocks}

    ${equipment()}

    ${deepStrike()}

    <h2>Enemies</h2>
    ${enemyBlocks.join('')}
  </div>`));
}

// ---------- Deep Strike ----------
function deepStrike() {
  const startRows = HULLS.slice(0, RN.RUN_START.length).map((h, i) => {
    const st = RN.RUN_START[i], n = {};
    for (const t of st.units) n[t] = (n[t] || 0) + 1;
    return [`<b>${esc(h.short)}</b>`, Object.entries(n).map(([t, c]) => `${c > 1 ? c + '× ' : ''}${esc(UNIT_BY_ID[t].name)}`).join(', '), st.heroes, `${credits(RN.RUN_COMPLETE_CREDITS[i])} cr`];
  });
  const SPOIL_TEXT = {
    unit: 'A new unit, sometimes a veteran or better. Needs a free berth.',
    gear: `${RN.RUN_GEAR_ITEMS} items, Mil-Spec or better and better than usual, for the run's stock.`,
    refit: 'Every unit back to full strength; the wounded return at once. Only offered when someone is hurt.',
    hero: 'A named officer joins the run. Needs a free hero berth.',
    drill: 'Every unit gains one veterancy rank.',
    berth: 'One more platoon, squadron and armor berth, and one more orbital strike.',
  };
  const wsum = RN.SPOILS.reduce((n, x) => n + x.w, 0);
  const schRows = [...Array(RN.RUN_LENGTH + 1).keys()].map(w => [w, w === RN.RUN_LENGTH ? `${RN.schematicsFor(w, true)} (finished)` : RN.schematicsFor(w, false)]);
  const roomRows = RN.ROOMS.map(r => [`<b>${esc(r.name)}</b>`, esc(r.desc), RN.ROOM_COST.join(' / ')]);
  const arts = ITEMS.filter(i => i.rarity === 'artifact');
  return `<h2>Deep Strike</h2>
    <p>Every flagship you are promoted out of is retired, not scrapped. A retired ship can be taken on a Deep Strike: a short, brutal run that is completely separate from your main forces.</p>
    ${strikeRulesHtml()}
    ${table(['Mission', 'Difficulty', ...RN.RUN_BUDGET_PCT.map((_, t) => esc(HULLS[t].short))], RN.RUN_DIFF.map((d, i) => [i === RN.RUN_LENGTH - 1 ? '<b>Final Objective</b>' : `Mission ${i + 1}`, esc(E.DIFF_NAMES[d]), ...RN.RUN_BUDGET_PCT.map(row => `${row[i]}%`)]))}
    <p class="small dim">Enemy strength, as a share of a normal mission of that difficulty for a full ship of that hull. A bare-bones big ship carries far less than a full one, so its opposition is scaled down further.</p>
    <h3>What each ship goes out with</h3>
    ${table(['Retired hull', 'Units', 'Officers', 'Bonus for finishing'], startRows)}
    <h3>The clock is the mission number</h3>
    <p>Inside a run, time does not matter. On a Victory or Imperial a member put out of action in one mission sits out the next and is back for the one after; on a Raider or Arquitens they are back for the next mission. A wounded officer the same. Every roll for a permanent loss is ${RN.RUN_DEATH_ADD} points worse than usual.</p>
    <h3>Spoils</h3>
    ${table(['Spoil', 'What it gives', 'How often'], RN.SPOILS.map(x => [`<b>${esc(x.name)}</b>`, esc(SPOIL_TEXT[x.id] || ''), pct(x.w, wsum)]))}
    <h3>Rewards</h3>
    <ul>
      <li>Credits: ${RN.RUN_CREDIT_PCT}% of what the run's won missions paid, plus the bonus above for finishing.</li>
      <li>Equipment: from 2 wins, one item (Mil-Spec or better); from ${RN.ARTIFACT_PARTIAL_WINS} wins, Prototype or better with a ${RN.ARTIFACT_PARTIAL_PCT}% chance of an Artifact instead. Finishing always gives an Artifact.</li>
      <li>Prototype Schematics, by missions won:</li>
    </ul>
    ${table(['Missions won', 'Schematics'], schRows)}
    <h3>Special rooms</h3>
    <p>Schematics build rooms on your flagship, up to level ${RN.ROOM_MAX}. They cannot be had any other way, and you keep them when you move to a new hull. Rooms do not go out on a Deep Strike.</p>
    ${table(['Room', 'Each level', 'Schematics per level'], roomRows)}
    <h3>Artifacts</h3>
    <p>The top rarity: base bonuses at ${RARITIES.find(r => r.id === 'artifact').mult}%, two affixes at full strength. An Artifact roll is usually one of the named pieces below; otherwise it is an ordinary item made to Artifact standard. Scrapping one pays ${credits(RARITIES.find(r => r.id === 'artifact').scrap)} cr.</p>
    ${table(['Artifact', 'For', 'Slot', `Base bonuses (before the ${RARITIES.find(r => r.id === 'artifact').mult}% rarity scaling)`], arts.map(a => [`<b style="color:${RARITIES.find(r => r.id === 'artifact').color}">${esc(a.name)}</b><div class="small dim">${esc(a.desc)}</div>`, ARMS[a.arm], SLOT_WORD[a.slot], esc(Object.entries(a.mods).map(([k, v]) => (k === 'vs' ? Object.entries(v).map(([x, n]) => `+${n}% vs ${x}`).join(', ') : `${AFFIX_WORD[k] ? AFFIX_WORD[k].replace('+', '+' + v) : `${k} ${v}`}`)).join(', '))]))}`;
}

// ---------- Equipment ----------
const SLOT_WORD = { weapon: 'Weapon', armor: 'Armor', device: 'Device' };
const AFFIX_WORD = { atkPct: '+% attack', spd: '+ speed', armor: '+ armor', hpPct: '+% hit points', xpPct: '+% experience', survival: '+ survival', support: '+% air strikes' };
function equipment() {
  const slotRows = ['infantry', 'fighter', 'armor', 'hero'].map(a => [ARMS[a], ...GEAR_SLOTS.map(sl => esc(SLOT_NAMES[a][sl]))]);
  const rarRows = RARITIES.map(r => [`<b style="color:${r.color}">${esc(r.name)}</b>`, `${r.mult}%`, r.affixes, `${credits(r.scrap)} cr`]);
  const envRows = Object.values(ENVIRONMENTS).filter(e => e.kit).map(e => {
    const planets = Object.entries(PLANET_ENV).filter(([, env]) => env === e.id).map(([p]) => esc(p));
    const kit = ITEMS.find(i => i.env === e.id);
    return [`<b style="color:${e.color}">${esc(e.name)}</b>`, planets.join(', '), kit ? esc(kit.name) : esc(e.kit)];
  });
  const affRows = AFFIXES.map(a => [esc(a.name), a.slots.map(sl => SLOT_WORD[sl]).join(', '), a.arms ? a.arms.map(x => ARMS[x]).join(', ') : 'Any', a.key === 'vs' ? `+% vs ${esc(a.vs)}` : AFFIX_WORD[a.key] || esc(a.key), a.values.join(' / ')]);
  return `<h2>Equipment</h2>
    <p>Every unit and every officer has three slots: a weapon, armor and a device. One item kits out the whole unit. Items belong to one arm: infantry gear only fits infantry, and so on. A few officer items are for Force users only. Unissued gear waits in the Armory (at most ${E.GEAR_MAX} items); scrap what you do not need for credits.</p>
    ${table(['Arm', 'Weapon slot', 'Armor slot', 'Device slot'], slotRows)}
    <h3>Rarity</h3>
    <p>Better items have bigger numbers (the base item's bonuses scaled, penalties are not) and extra named properties (affixes), whose size also depends on the rarity.</p>
    ${table(['Rarity', 'Base bonuses', 'Affixes', 'Scrap value'], rarRows)}
    ${table(['Affix', 'Slot', 'Arms', 'Adds', 'Mil-Spec / Prototype / Relic and Artifact'], affRows)}
    <p class="small dim">Survival takes points off the chance that someone put out of action is lost for good (never below ${MIN_DEATH_PCT}%).</p>
    <h3>Environments</h3>
    <p>Some worlds are hostile. On their surface (${ENV_THEATERS.map(t => THEATERS[t].name).join(' and ')} stages) ${ENV_ARMS.map(a => ARMS[a].toLowerCase()).join(', ')} without the matching armor kit fight at ${ENV_PENALTY_PCT}% attack. Heroes, armor and starfighters are not affected, and space battles never are. Every other world is temperate. Auto-equip never swaps an environment kit in or out: that is your call.</p>
    ${table(['Environment', 'Planets', 'Kit'], envRows)}
    <h3>Where gear comes from, and where it goes</h3>
    <ul>
      <li>Won missions: one item ${E.GEAR_DROP_PCT.slice(1).map(p => `${p}%`).join(' / ')} of the time by difficulty 1–5, with better rarities on harder missions.</li>
      <li>Special Operations always drop at least a Mil-Spec item; story chapters and Proving Actions at least a Prototype; the last chapter of a story arc a Relic.</li>
      <li>Armory Crates in Requisition.</li>
      <li>Artifacts never drop from ordinary missions or crates: they come from Deep Strike, and rarely (${RN.ARTIFACT_ARC_PCT}%) from the last chapter of a story arc.</li>
      <li>Gear is lost with a unit that is destroyed or an officer who falls. On a won mission each of those items has a ${E.SALVAGE_PCT}% chance to be recovered from the field. A dismissed unit hands its gear back to the Armory.</li>
      <li>A hero leading a unit adds their aura, not their gear, to the unit: their own gear only helps them survive. All of it counts when they go alone.</li>
    </ul>`;
}
