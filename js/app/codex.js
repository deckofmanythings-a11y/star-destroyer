// Codex: the rules in plain language. Every number comes from the data modules, so it can't drift.
// Readable without signing in (it never touches the save).
import { el, esc, credits } from './ui.js';
import { UNITS, UNIT_BY_ID, BERTH_SEATS, berthSize, canCarry, isNamed, RANKS, RANK_WEIGHTS } from '../data/units.js';
import { ENEMIES, FACTIONS } from '../data/enemies.js';
import { HEROES, HERO_RARITY, HERO_AURA_PER_LVL, HERO_SOLO_PER_LVL } from '../data/heroes.js';
import { HULLS, TRACKS, TRACK_BASE_COST, BOARD_BASE, MEDBAY_PCT, DEPLOY_CAP, baseBerths, maxBerths, tracksOf, trackMaxOf, FLAGSHIP, TURBO_ATK_PCT, SHIELD_ARMOR, FLAG_REPAIR_PCT, FLAG_REPAIR_MISSIONS, FLAG_REPAIR_MIN, FLAG_LOSS } from '../data/hulls.js';
import { ENV_PENALTY_PCT, ENV_ARMS, ENV_THEATERS, MIN_DEATH_PCT } from '../data/combat.js';
import { THEATERS, ARMS, MAX_ROUNDS, VET_XP, VET_NAMES, VET_ATK, VET_ARMOR, RETREAT, AIR_SUPPORT_PCT, ORBITAL_ATK, STRAFE_ATK, efficacy, DEATH_PCT, WIPED_DEATH_PCT, LEADER_HIT_CAP, LEADER_DEATH_PCT } from '../data/combat.js';
import * as E from '../data/economy.js';
import { TEMPLATES, ARCS, ENVIRONMENTS, PLANET_ENV } from '../data/missions.js';
import { GEAR_SLOTS, SLOT_NAMES, RARITIES, ITEMS, AFFIXES } from '../data/gear.js';
import { token, ARM_WORD, startForceText, unitKind, typeLabel, leadBonus } from './parts.js';
import { packHeads } from '../game/rules.js';
import * as RN from '../data/run.js';
import { OBJECTIVES } from '../game/gambits.js';
import * as OR from '../data/orders.js';
import { strikeRulesHtml } from './strike.js';
import { MAPMODE } from './api.js';
import * as MS from '../data/mapstats.js';
import * as AT from '../data/attack.js';

const mapDesc = (d) => (MAPMODE && MS.MAP_ORDER_DESC[d.id]) || d.desc;
// The Battle section when missions are fought on maps (docs/MAP-COMBAT.md).
function mapBattleHtml() {
  return `<p>A mission is a sequence of stages, each fought in one theater on its own map: a square grid you see before you commit. You deploy in the left-hand columns, the enemy in the right-hand ones. You place your units and give each a stance, then watch: once the battle starts every unit follows its stance on its own. Units that do not fit in the deploy zone wait in reserve and come on as room opens.</p>
    <p>Each turn every unit, fastest first, moves and then shoots one enemy it can see within its range. Walls, cliffs and asteroids block movement and line of sight. A stage not won in ${MS.MAP_CLASS[1].turns} turns is lost (${MS.MAP_CLASS[2].turns} on the largest maps).</p>
    <p>The bigger the flagship, the bigger the battlefield: a Raider or Arquitens fights on maps twice the old size, a Victory, Imperial or Executor on maps three times the size. On the larger maps every unit moves and shoots farther in proportion (half as far again on the middle size, twice as far on the largest), so a battle lasts about as many turns as before.</p>
    ${table(['Theater', 'Who fights'], Object.values(THEATERS).map(t => [`<b>${t.name}</b>`, t.arms.map(a => ARM_WORD[a]).join(', ')]))}
    <h3>Terrain and position</h3>
    ${table(['What', 'Effect'], [
      ['Cover', `+${MS.COVER_ARMOR} armor against shots from the front. Infantry directly behind a friendly walker count as in cover.`],
      ['High ground', `+${MS.HIGH_PCT}% damage when shooting down at a target that is not on high ground.`],
      ['Road', 'Cheaper to move along.'], ['Rough ground', 'Costs more to cross.'],
      ['Flank shot', `+${MS.FLANK_PCT}% damage, from the side of the target's facing. Cover does not help.`],
      ['Rear shot', `+${MS.REAR_PCT}% damage, from behind. Cover does not help.`],
      ['Point blank', `Infantry and officers do +${MS.ADJ_PCT}% to an adjacent target.`],
      ['Hidden units', `Some enemies start hidden and show themselves when they fire or when one of yours comes within ${MS.scaleTiles(MS.REVEAL_RANGE, MS.MAP_CLASS[1].range)} tiles (${MS.scaleTiles(MS.REVEAL_RANGE, MS.MAP_CLASS[2].range)} on the largest maps).`],
    ])}
    <h3>Objectives</h3>
    <p>In Ground Assault and Objective stages, a unit of yours standing on the objective for ${MS.HOLD_TURNS} turns running, with no enemy within ${MS.scaleTiles(MS.HOLD_CLEAR, MS.MAP_CLASS[1].move)} tiles (${MS.scaleTiles(MS.HOLD_CLEAR, MS.MAP_CLASS[2].move)} on the largest maps), wins the stage outright. Destroying every enemy also wins it.</p>
    <h3>Stances</h3>
    ${table(['Stance', 'What the unit does'], MS.STANCES.map(s => [`<b>${esc(s.name)}</b>`, esc(s.desc)]))}
    <p>The AT-AT takes two tiles, never counts as in cover, and only steps forward or pivots. Unless ordered to hold, it presses one tile ahead every turn when the ground takes its feet, firing as steadily as if it stood; friendly troops in its way pass beneath it and come out behind its rear legs, in its cover. Infantry and officers may also stand on an AT-AT's tiles, from deployment on: you can place a squad under its legs, and it can walk over them.</p>
    <p>Capital ships take as many tiles as their length on the map's scale and turn slowly: at most a quarter turn a turn, about their middle, and otherwise only straight ahead. They fire from amidships into their front and side arcs, never astern, so a starfighter behind one is safe from its guns.</p>
    <h3>The flagship in a Space Battle</h3>
    <p>Your flagship fights every Space Battle you send starfighters to. She deploys first, facing the enemy, with her bow anywhere in your deploy columns (click her on the deploy map to move her), and takes as many tiles as her length on the map's scale; she is drawn to scale, so a big hull's stern runs off the edge of the map. She moves and turns like any capital ship. <b>Hold station</b> (the default) keeps her where you put her, turning to bring her guns to bear; <b>Advance</b> takes her toward the enemy.</p>
    ${table(['Hull', 'Hull points', 'Attack', 'Shots a turn', 'Armor', 'Squadrons launched a turn'], HULLS.filter(h => FLAGSHIP[h.id]).map(h => { const F = FLAGSHIP[h.id]; return [`<b>${esc(h.short)}</b>`, F.hp, F.atk, F.shots, F.armor, F.launch]; }))}
    <ul>
      <li>Turbolaser Batteries add ${TURBO_ATK_PCT}% to her attack per level; Deflector Shields add ${SHIELD_ARMOR} armor per level; Flight Control launches one more squadron a turn per level.</li>
      <li>Point-Defense Batteries: once a turn she fires at an enemy starfighter that comes within ${MS.PD_RANGE} tiles of her (more on the larger maps), all round and with no line of sight needed: attack ${MS.PD_ATK} per level.</li>
      <li>What threatens her: enemy capital ships and bombers built to crack them (Y-wings, Hyena bombers) go for her. Whenever she is in their reach they shoot her before anything else, and they fly or steer for a spot to hit her from. Other enemy fighters take the nearest target. Your squadrons are her screen. Point-Defense picks off bombers that get close, and Deflector Shields soften every hit. Hull damage stays with her between missions; after each one ${FLAG_REPAIR_PCT}% of her hull is patched (more with the Medbay).</li>
      <li>She cannot hold the sky alone: once no squadron is left (on the map or in her hangar) she fights on for ${MS.FLAG_ALONE_TURNS} more turns at most, then breaks off and the Space Battle is lost.</li>
      <li>Your starfighters launch from her hangar: as many as she launches a turn start on the map, the rest come out from turn 2, that many a turn, on the free tiles nearest her. You set the order on the deploy screen.</li>
      <li>Her hull damage carries over to the next stage and the next mission. Every completed mission patches ${FLAG_REPAIR_PCT}% of her hull (more with the Medbay & Repair Bays).</li>
      <li><b>Crippled</b>: if her hull reaches 0 the mission is lost on the spot. She goes in for repairs for ${FLAG_REPAIR_MISSIONS} missions (at least ${FLAG_REPAIR_MIN}, fewer with the Medbay), during which she fights at half attack and with half her hull at most, and the damage destroys ${[...new Set(FLAG_LOSS)].join(' or ')} levels of her systems (${HULLS.map((h, i) => `${esc(h.short)} ${FLAG_LOSS[i]}`).join(', ')}), never one that would leave a unit without a berth. A flagship crippled again while still under repair loses nothing more. She limps home with a quarter of her hull, so the next Space Battle finds her fragile.</li>
    </ul>
    <h3>Enemies that jump to hyperspace</h3>
    <p>From turn ${MS.FLEE_FROM_TURN} of a Space Battle, once the enemy is down to less than ${MS.FLEE_HP_PCT}% of the hull and strength it started with, each of its capital ships and hyperdrive-equipped starfighters (X-wings, A-wings, Y-wings, Z-95s, Uglies) still on the map has a ${MS.FLEE_PCT}% chance at the end of every turn to jump out. A ship that jumps is gone, not destroyed: it counts toward winning the stage, but the share of the enemy that fled cuts the mission's salvage, equipment and artifact chances by as much, to no less than ${MS.LOOT_FLOOR_PCT}% of normal.</p>
    <h3>Watching the battle</h3>
    <p>Cinematic view follows the key moments with the camera; Tactical view shows the whole field, top down. Both show the same battle.</p>`;
}
const min = (ms) => `${Math.round(ms / 60000)} min`;
const pct = (n, total) => `${Math.round((n * 1000) / total) / 10}%`;
const table = (head, rows) => `<div class="tablewrap"><table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table></div>`;
const vs = (d) => [d.vs ? Object.entries(d.vs).map(([a, p]) => `${p}% vs ${a}`).join(', ') : '', d.support ? `air strike ${d.support}%` : ''].filter(Boolean).join('; ');

export function renderCodex(panel) {
  // Members per berth on each hull ('–' where that hull cannot carry it), and the price per head of a whole unit.
  const seatsBy = (d) => HULLS.map(h => (canCarry(h.id, d.id) ? berthSize(h.id, d.id) : '–')).join(' / ');
  const unitRows = UNITS.map(d => [token(d.short, d.arm, 'sm'), `<b>${esc(typeLabel(d.id))}</b><div class="small dim">${esc(d.desc)}</div>`, ARMS[d.arm], seatsBy(d), `${d.slack} per ${d.size}`, d.mhp, d.atk, d.armor, d.spd, vs(d), esc(HULLS[d.tier].short), d.buy ? `${credits(Math.ceil(d.cost / d.size))} a head` : `<span class="dim">Requisition</span>`]);
  const enemyBlocks = Object.values(FACTIONS).map(f => `<h3 style="color:${f.color}">${esc(f.name)}</h3>${f.desc ? `<p class="small dim">${esc(f.desc)}</p>` : ''}` + table(['', 'Unit', 'Kind', 'Size', 'HP', 'Atk', 'Armor', 'Spd', 'Special', 'Seen in', 'Threat'],
    ENEMIES.filter(e => e.faction === f.id).map(e => [token(e.short, 'enemy', 'sm', `--c:${f.color}`), esc(e.name), e.arm, e.size, e.mhp, e.atk, e.armor, e.spd, vs(e), e.theaters.map(t => THEATERS[t].name).join(', '), e.pts])));
  const heroRows = HEROES.map(h => [`<b>${esc(h.name)}</b><div class="small dim">${esc(h.title)}</div>`, HERO_RARITY[h.rar].name, h.canon ? 'Canon' : 'Original', h.leads.map(a => ARMS[a]).join(', ') || '–', h.leads.length ? `+${h.aura.atk}% / +${h.aura.armor}` : '–', `${h.solo.atk} / ${h.solo.armor} / ${h.solo.hp} / ${h.solo.spd}`]);
  const hullRows = HULLS.map((h, i) => [`<b>${esc(h.name)}</b>`, h.len, Object.values(baseBerths(h.id)).join(' / '), Object.values(maxBerths(h.id)).join(' / '), DEPLOY_CAP[i], tracksOf(h.id).map(t => `${esc(t.name)} ${trackMaxOf(h.id, t.id)}`).join(', '), `${credits(TRACK_BASE_COST * h.costMul)}${h.levels > 1 ? '–' + credits(TRACK_BASE_COST * h.costMul * h.levels) : ''} materiel`, credits(E.NEW_ORDERS_COST[i]), credits(E.TIER_BUDGET[i])]);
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
  // A pack's price: fixed, one head (named packs), or a head times a full berth on each hull that issues it (whole packs).
  const priceOf = (p) => {
    if (p.price !== undefined) return `${credits(p.price)} cr`;
    if (p.level === 'named') return `${credits(p.head)} cr`;
    return HULLS.filter(h => !isNamed(h.id, p.arm)).map(h => `${esc(h.short)} ${credits(p.head * packHeads(h.id, p.arm))} cr`).join(', ');
  };
  const issued = (p) => (p.level ? `<p class="small dim">Issued on: ${HULLS.filter(h => (p.level === 'named') === isNamed(h.id, p.arm)).map(h => esc(h.short)).join(', ')}.</p>` : '');
  const packBlocks = E.PACKS.map(p => {
    if (p.arm === 'gear') {
      const first = rarOdds(p.floor, p.boost), rest = rarOdds('standard', p.boost);
      return `<h3>${esc(p.name)} · ${priceOf(p)}</h3><p>${esc(p.desc)} No berth needed, but it cannot be opened if the Armory would go over ${E.GEAR_MAX} items.</p>` +
        table(['Rarity', 'First item', `Other ${p.items - 1}`], RARITIES.map((r, i) => [`<span style="color:${r.color}">${esc(r.name)}</span>`, first[i], rest[i]]));
    }
    if (!p.table) {
      const tot = Object.values(HERO_RARITY).reduce((n, r) => n + r.w, 0);
      return `<h3>${esc(p.name)} · ${priceOf(p)}</h3><p>${esc(p.desc)}</p>` + table(['Rarity', 'Chance'], Object.values(HERO_RARITY).map(r => [r.name, pct(r.w, tot)]));
    }
    const tot = p.table.reduce((n, r) => n + r[1], 0), vt = p.vet.reduce((n, r) => n + r[1], 0);
    return `<h3>${esc(p.name)} · ${priceOf(p)}</h3><p>${esc(p.desc)}</p>${issued(p)}` +
      table(['Type', 'Weight', 'Chance (all unlocked)', 'Needs'], p.table.map(([id, w]) => [esc(typeLabel(id)), w, pct(w, tot), esc(HULLS[UNIT_BY_ID[id].tier].short)])) +
      `<p class="small">Starting veterancy: ${p.vet.map(([v, w]) => `${VET_NAMES[v]} ${pct(w, vt)}`).join(' · ')}${p.level === 'named' ? `. Rank: ${RANK_WEIGHTS.map((w, i) => `${esc(RANKS[p.arm][i])} ${pct(w, RANK_WEIGHTS.reduce((a, b) => a + b, 0))}`).join(' · ')}. ${E.PACK_GEAR_PCT}% chance of one item for the Armory.` : ''}</p>`;
  }).join('');
  const dsum = E.DIFF_WEIGHTS.reduce((a, b) => a + b, 0);

  panel.append(el(`<div class="codex">
    <h1>Codex</h1>
    <p>You are the Captain of an Imperial warship. You start in a Raider-class corvette with ${esc(startForceText())}, and ${credits(E.START_CREDITS)} credits. Take missions from the board, keep your forces alive, upgrade your ship, and earn a bigger one.</p>

    <h2>Missions</h2>
    <p>The board holds ${BOARD_BASE} missions plus one per Bridge level (at most 9) and is redealt every ${min(E.BOARD_MS)}; you can pay to redeal it sooner. A board mission is gone once you attempt it, win or lose. Special Orders (cards) stay in your hand until you win them.</p>
    ${table(['Mission', 'Stages', 'From', 'Against'], TEMPLATES.map(t => [`<b>${esc(t.name)}</b><div class="small dim">${esc(t.text)}</div>`, t.stages.map(s => THEATERS[s].name).join(' → '), esc(HULLS[t.minTier].short), t.factions.map(f => FACTIONS[f].short).join(', ') + (t.heroOnly ? ' <span class="small dim">(only offered once you have a hero)</span>' : '')]))}
    ${table(['Difficulty', 'What to expect', 'Enemy strength', 'Pay per 100 threat', 'How often', 'Special Order drop on a win'], E.DIFF_NAMES.slice(1).map((n, i) => [`${i + 1}. ${n}`, esc(E.DIFF_DESC[i + 1]), `${E.DIFF_PCT[i + 1]}%`, `${E.REWARD_PCT[i + 1]} cr`, pct(E.DIFF_WEIGHTS[i + 1], dsum), `${E.CARD_DROP_PCT[i + 1]}%`]))}
    <p>The stars mean the same on every flagship: the enemy is scaled to the ship you command, the mission's stages and the faction you face. From four stars on, how you fight matters as much as what you send: doctrine and fire orders, stances (overwatch for long guns, escorts for walkers), the bombardment plan, the support you buy, the flagship's station and the order your squadrons launch in, and when to withdraw.</p>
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
      <li>Win the Space Battle and each surviving fighter unit opens every Ground Assault with an air strike (${AIR_SUPPORT_PCT}% of its attack; bombers more). Your Turbolaser Batteries add one orbital strike (attack ${ORBITAL_ATK}) per level.</li>
      <li>Lose a Space Battle that is not the last stage and the mission goes on, but you land under fire: enemy fighters strafe every landing unit (attack ${STRAFE_ATK}) and you get no air or orbital support. You can choose to send no fighters at all and concede the sky.</li>
      <li>Losing any other stage ends the mission.</li>
    </ul>
    <h3>The 10-man rule</h3>
    <p>A unit fights at full strength while no more than its slack of members are out (2 for a 10-man squad; the slack scales with the size of the berth). Beyond that its attack falls in proportion. Example, a 10-man squad:</p>
    ${table(['Members fit', 'Efficacy'], effRows)}
    <h3>Withdrawal orders</h3>
    ${table(['Order', 'Meaning'], Object.values(RETREAT).map(r => [esc(r.name), esc(r.desc)]))}

    <h2>Losses</h2>
    <p>After the battle, every member put out of action is either lost for good or comes back after a while. Losing the mission makes it worse, and a unit <b>wiped out</b> (nobody of those who went is standing at the end) loses far more: each of its fallen is lost for good ${WIPED_DEATH_PCT[0]}% of the time on a won mission, ${WIPED_DEATH_PCT[1]}% on a lost or withdrawn one, whatever the arm. A unit with nobody left, aboard or recovered, is <b>destroyed for good</b>: it goes on the Memorial, its berth is free, its veterancy is gone, an officer leading it is relieved, and its gear is lost (some salvaged on a win). In a named unit the battle picks who was hit, by designation; the dead go on the Memorial by name, the wounded go to the medbay one by one.</p>
    ${table(['Arm', 'Lost for good (mission won)', '(mission lost)'], [...deathRows, ['<b>Unit wiped out</b>', `${WIPED_DEATH_PCT[0]}%`, `${WIPED_DEATH_PCT[1]}%`]])}
    <p>A hero leading a unit is hit with a chance equal to the unit's losses (at most ${LEADER_HIT_CAP}%, or certain if the unit is wiped out); a hit hero dies ${LEADER_DEATH_PCT[0]}% of the time on a won mission, ${LEADER_DEATH_PCT[1]}% on a lost one, ${LEADER_DEATH_PCT[2]}% if the unit was wiped out. Otherwise they are wounded.</p>

    <h2>Timers</h2>
    ${table(['What', 'Time (before Medbay)'], [...Object.entries(E.RECOVER_MS).map(([a, ms]) => [`${ARMS[a]} recovering`, min(ms)]), ['Mission board redeal', min(E.BOARD_MS)]])}
    <p>Each Medbay level makes recovery ${MEDBAY_PCT}% faster (down to 36% of the time). A named member's wound has its own timer. Reinforcing (whole units only) costs ${E.REINFORCE_COST_PCT}% of a member's share of the unit's price per missing member. On an Imperial or Executor it costs ${E.REINFORCE_HULL_PCT[3]}% of that. Replacements report at once and are fit for duty; they are green and dilute the unit's experience.</p>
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
    <p>Dismissing a whole unit refunds ${E.DISMISS_REFUND_PCT}% of its price, scaled by its strength. A named member, or a unit of them, goes for nothing.</p>

    <h2>Veterancy</h2>
    ${table(['Rank', 'XP', 'Attack', 'Armor', 'Hero level bonus'], vetRows)}

    <h2>Berths and formations</h2>
    <p>A berth holds one unit of one type. How many it seats depends on the hull and the type. A ground berth holds one kind of vehicle. A soldier berth is a squad; fighters fly as an element of two or three, a squadron of six or a wing of twelve; walkers form a lance, and tanks a section of two.</p>
    ${table(['Members per berth', ...HULLS.map(h => esc(h.short))], [
      ['Soldiers', ...BERTH_SEATS.soldier], ['TIEs', ...BERTH_SEATS.tie], ['Gunboats, TIE Defenders', ...BERTH_SEATS.heavy],
      ['AT-AT', ...BERTH_SEATS.at_at.map(n => n || '–')], ['AT-ST, AT-AP', ...BERTH_SEATS.walker.map(n => n || '–')], ['Tanks', ...BERTH_SEATS.tank],
      ['Death Troopers, Dark Troopers', ...HULLS.map(h => ['death_trooper', 'dark_trooper'].map(t => (canCarry(h.id, t) ? berthSize(h.id, t) : '–')).join(', '))],
    ].map(r => [`<b>${r[0]}</b>`, ...r.slice(1)]))}
    ${table(['Arm', ...HULLS.map(h => esc(h.short))], ['infantry', 'fighter', 'armor'].map(a => [ARMS[a], ...HULLS.map(h => (isNamed(h.id, a) ? 'By name' : 'Whole units'))]))}
    <h3>People known by name</h3>
    <p>While an arm is at the named stage, every member of a unit is a person with a designation (TK-4821), a name if you give one, a rank and their own experience. Survivors who went on a mission each gain its experience; a unit's veterancy is the average of its fit members, and its strength is its fit head count. A unit is one type; the Raider's one squad is always Stormtroopers.</p>
    ${table(['Arm', 'Ranks (rolled when recruited)', 'Leader bonus'], ['infantry', 'fighter', 'armor'].map(a => [ARMS[a], RANKS[a].map((r, i) => `${esc(r)} ${pct(RANK_WEIGHTS[i], RANK_WEIGHTS.reduce((x, y) => x + y, 0))}`).join(' · '), RANKS[a].slice(1).map((r, i) => `${esc(r)} ${leadBonus(i + 1)}`).join('; ')]))}
    <ul>
      <li>The highest-ranked fit member leads the unit; only one leader counts. If they are wounded, the next highest leads until they return.</li>
      <li>When a unit's leader is killed, the highest-ranked survivor (experience breaks ties) is promoted one step in the field, never above the fallen leader. There is no other way to gain rank.</li>
      <li>A new recruit's experience is rolled on its own: most are Green, each higher level is rarer, and it does not depend on the unit they join. A green replacement lowers the unit's average.</li>
      <li>Empty seats are filled only by requisition. Dismissing one member frees their seat, with no refund.</li>
      <li>Once an arm is past its named stage its units are whole: one experience value, a head count, Reinforce for credits. They keep their list of names as flavor.</li>
    </ul>
    <h3>Task forces</h3>
    <p>The ship carries everything; a mission takes a task force of at most ${DEPLOY_CAP.map((n, i) => `${n} (${esc(HULLS[i].short)})`).join(', ')} units. Officers going alone are extra. Only the units that go take losses and earn experience. The Quartermaster can pick for you, and up to ${E.TASK_FORCE_MAX} task forces can be saved.</p>

    <h2>Your units</h2>
    ${table(['', 'Unit', 'Arm', `Per berth (${HULLS.map(h => h.short.slice(0, 3)).join(' / ')})`, 'Slack', 'HP', 'Atk', 'Armor', 'Spd', 'Special', 'From', 'Cost'], unitRows)}

    <h2>Heroes</h2>
    <p>Officers lead a unit (it gets their aura and they go with it) or go alone as a one-member unit into Ground, Objective and Covert stages. They level on the same xp ladder as units. They can be wounded and killed.</p>
    ${table(['Officer', 'Rarity', '', 'Leads', 'Aura (atk / armor)', 'Solo (atk / armor / hp / spd)'], heroRows)}

    <h2>The flagship</h2>
    ${table(['Hull', 'Length', 'Berths at the start (inf / fighter / armor / hero)', 'Fully upgraded', 'Task force', 'Systems and their levels', 'Price per level', 'New orders', 'Enemy budget'], hullRows)}
    ${table(['System', 'Effect'], TRACKS.map(t => [`<b>${t.name}</b>`, esc(t.desc)]))}
    <p>When every system is at the hull's limit, a Proving Action (difficulty ${E.PROVING_DIFF}, double pay) appears in your Special Orders. Win it and you are given the next hull, which you name. Your units and officers move with you; the new hull's systems start again at level 0, with at least the berths you had. Bigger berths fill up as units of one type merge (people keep their designation, rank and experience; the higher-XP unit keeps its equipment, the rest goes to the Armory), and an arm that moves past its named stage becomes whole units with the same head count and the average experience. The Raider is a short first command: one squad, one TIE element, a tank once its Vehicle Bay is built, and one level in each of its systems.</p>

    ${attackHtml()}

    <h2>Requisition</h2>
    <p>Boosters rolled by Sector Command. What is issued depends on the hull: while an arm is named, its pack brings one person, who needs an empty seat in a unit of their type or a free berth (the type roll only offers types you can seat). After that, its pack brings one whole unit sized for the hull and needs a free berth. A recruit with more than one place to go waits until you choose; until then no other requisition can be opened and no mission launched. Any of them has a ${E.PACK_CARD_PCT}% chance to also hold a Special Order. Units your hull cannot yet carry are left out of the draw.</p>
    <p>When a pull makes a new unit (a whole unit, or a recruit who starts a new one or could), the reveal offers <b>Dismiss &amp; reroll</b>: the new unit goes exactly as if you dismissed it in Forces (a whole unit refunds its usual share, a recruit nothing) and the same pack is opened again at its price. Anything else in the crate stays.</p>
    <p>To requisition <b>several at once</b>, set the count beside a pack's button (up to 10, and no more than your credits, berths, seats, officers or Armory room allow right now). They are opened one after another and shown together in one list; the batch stops early, keeping what it brought, if one fails, a recruit has to wait for you to pick a seat, or the pack can no longer be opened, and the list says how many were bought and why it stopped. Nothing is charged for the ones not opened. From the list you can dismiss any new unit the batch made, as in Forces.</p>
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
    return [`<b>${esc(h.short)}</b>`, Object.entries(n).map(([t, c]) => `${c > 1 ? c + '× ' : ''}${esc(unitKind(t, berthSize(h.id, t) || UNIT_BY_ID[t].size))}`).join(', '), st.heroes, `${credits(RN.RUN_COMPLETE_CREDITS[i])} cr`];
  });
  const SPOIL_TEXT = {
    unit: 'A new unit, sometimes a veteran or better. Needs a free berth.',
    gear: `${RN.RUN_GEAR_ITEMS} items, Mil-Spec or better and better than usual, for the run's stock.`,
    refit: 'Every unit back to full strength; the wounded return at once. Only offered when someone is hurt.',
    hero: 'A named officer joins the run. Needs a free hero berth.',
    drill: 'Every unit gains one veterancy rank.',
    berth: 'One more soldier, starfighter and vehicle berth, three more units in the task force, and one more orbital strike.',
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

// Attacks on the flagship (0.12.0, docs/MAP-COMBAT.md section 13).
function attackHtml() {
  const goals = AT.RAID_GOALS.map(g => `<li><b>${esc(AT.GOAL_NAME[g])}</b>: ${esc(AT.GOAL_TEXT[g])} ${({
    prisoner: `If they get away, the bounty on the prisoner goes with them: you lose ${AT.PRISONER_CREDIT_PCT}% of your credits.`,
    prototype: 'If they get away, they take one item with them: from the Armory, or the gear issued to a vehicle unit (never the unit itself).',
    reactor: `If they get away, the hull drops to ${AT.REACTOR_HULL_PCT}% at most, and she is under repair for at least ${AT.REACTOR_REPAIR} mission${AT.REACTOR_REPAIR === 1 ? '' : 's'}.`,
    intel: `If they get away, the enemy knows your codes: your next ${AT.INTEL_MISSIONS} Orders missions meet enemies ${AT.INTEL_PCT}% stronger.`,
  })[g]}</li>`).join('');
  return `<h2>Attacks on the flagship</h2>
    <p>Now and then (${AT.ATTACK_PCT}% of Orders missions, never in your first ${AT.ATTACK_GRACE}, never two missions running, never on a Deep Strike or a Proving Action) Rebels or Pirates hit your flagship straight after a mission. There is no time to heal, repair, reinforce or requisition anything: until the attack is dealt with, nothing else can be done, and you fight with the ship exactly as the mission left her. Everyone fit when the mission ended defends her. Troops who went on the mission are still on the way back: aboard, they come in through the side doors on turn ${1 + AT.LATE_MIN} or ${1 + AT.LATE_MAX}. Leave a few aboard if you can.</p>
    <ul class="plain">
      <li><b>${esc(AT.ATTACK_KIND_NAME.assault)}</b>: a Space Battle against capital ships and fighters. Every squadron aboard launches and the flagship fights in the line. Their capital ships carry more fighters and launch ${AT.ATTACK_LAUNCH} a turn each from turn 2, until they are put out of the fight. Lose and their fire costs you ${AT.ATTACK_MATERIEL_LOSS_PCT.assault}% of your materiel, besides the hull damage (a crippled flagship loses upgrades, as after a mission).</li>
      <li><b>${esc(AT.ATTACK_KIND_NAME.boarding)}</b>: the same Space Battle, but if any of their capital ships is still in the fight at the end of turn ${AT.BOARD_TURN}, the boarders get across and you fight them inside the ship, on the way to the bridge. Lose and you lose ${AT.ATTACK_MATERIEL_LOSS_PCT.boarding}% of your materiel; if they took the bridge, they also wreck ${AT.BRIDGE_LOSS} upgrade level (never one a unit needs for its berth), unless she was crippled in space already.</li>
      <li><b>${esc(AT.ATTACK_KIND_NAME.raid)}</b>: a small elite team is already aboard, after one thing:<ul class="plain">${goals}</ul></li>
    </ul>
    <p>Inside the ship the roles are reversed: the attackers must stand on the objective, with none of your units within ${MS.HOLD_CLEAR} tiles, for ${MS.HOLD_TURNS} turns running. Hold out for ${MS.DEFEND_TURNS[1]} turns (${MS.DEFEND_TURNS[2]} on the biggest ships), or kill them all, and the ship is safe. Your units hold their ground unless you give them another stance. Nobody fit to fight aboard means the ship is lost without a fight. Repel an attack and the wrecks pay materiel, and everyone who fought earns experience; casualties are the same as on a mission.</p>`;
}
