// Planner for one mission: pick an ordered force (lane order), solo heroes and a retreat order,
// then deploy. Mirrors the server's checks in runMission so the Launch button only lights up for a
// plan the server will accept. Works on the main save or on a Deep Strike run: the plan carries its
// scope (scope.js), which says whose units, which clock and which deploy action.
import * as G from './state.js';
import { el, esc, credits, toast } from './ui.js';
import { UNIT_BY_ID } from '../data/units.js';
import { ENEMY_BY_ID } from '../data/enemies.js';
import { HERO_BY_ID, HERO_RARITY, HERO_AURA_PER_LVL } from '../data/heroes.js';
import { THEATERS, RETREAT, VET_NAMES, vetOf, ENV_PENALTY_PCT, ENV_ARMS, ENV_THEATERS } from '../data/combat.js';
import { ENVIRONMENTS } from '../data/missions.js';
import { gearMods } from '../data/gear.js';
import { kitOf, active, unitById, heroByUid, leaderOf, autoPick, sizeOf } from '../game/rules.js';
import { deployCap, FLAGSHIP, HULL_BY_ID } from '../data/hulls.js';
import { kitChoices, kitWorn } from '../game/kits.js';
import { RUN_CREDIT_PCT } from '../data/run.js';
import { materielFor, GAMBIT_BONUS_PCT, GAMBIT_ITEM_FLOOR } from '../data/economy.js';
import { RARITY_BY_ID } from '../data/gear.js';
import { preview as gambitPreview } from '../game/gambits.js';
import { ARM_ORDER, ARM_WORD, ARMS, token, enemyToken, unitStatus, vetTag, returnText, findMission, factionTag, diffTag, cardKindLabel, envTag, missionEnv, rankName, leadBonus, unitKind } from './parts.js';
import { showBattle } from './battle-view.js';
import { MAIN } from './scope.js';
import { DOCTRINES, FIRE_ORDERS, ORBITAL_PLANS, SUPPORTS, DOCTRINE_BY_ID, FIRE_BY_ID, ORBITAL_BY_ID, SUPPORT_BY_ID, supportCost } from '../data/orders.js';
import { roomBonus } from '../data/run.js';
import { MAPMODE } from './api.js';
import { simulateMap, MAP_ENGINE_VERSION } from '../engine/battle-map.js';
import { stageMap, MAP_BY_ID, deployCols, mapClassFor } from '../data/maps.js';
import { STANCES, STANCE_BY_ID, mapStat, mapEnemies, MAP_ORDER_DESC, MAP_CLASS, scaleTiles } from '../data/mapstats.js';
import { gambitForMap } from '../game/gambits.js';
import { tier as tierOf } from '../game/rules.js';
import { fit, cellFor, tileAt, drawTerrain, drawUnit, ARM_COLOR } from './map-draw.js';
import { FACTIONS } from '../data/enemies.js';
import { INTEL_PCT } from '../data/attack.js';

let plan = null;      // { mission, units: [uid], solo: [heroUid], retreat, sc }
// The armor a kit replaced from this screen, by unit uid, so "No kit" can put it back.
const armorBefore = {};
export function planMission(id, sc = MAIN) { if (!plan || plan.mission !== id || plan.sc !== sc) plan = { mission: id, units: [], solo: [], retreat: 'never', gambit: false, orders: { doctrine: 'standard', fire: 'line', orbital: 'spread', support: 'none' }, from: {}, place: {}, stance: {}, escort: {}, airRow: {}, launch: {}, sel: null, sc, picked: false }; }
// Whether the mission being planned belongs to a Deep Strike (for the nav highlight).
export const planningRun = () => !!(plan && plan.sc.isRun);

// Map engine 9: the flagship fights the Space Battles (docs/MAP-COMBAT.md section 11).
const FLAG_STANCES = [
  { id: 'hold', name: 'Hold station', desc: 'The flagship stays where you put it, turning to bring her guns to bear.' },
  { id: 'advance', name: 'Advance', desc: 'The flagship moves on the enemy at her best speed. Closer means more targets, and more fire coming back.' },
];
const BARRAGE = { id: 'barrage', name: 'Walking barrage', desc: 'One strike a turn on a whole column, starting on the enemy front line and walking deeper. It hits anything of yours in that column too.' };
const NEED = { infantry: 'infantry', fighter: 'starfighters', armor: 'armor', hero: 'a hero going alone' };

export function renderPlanner(panel, outer) {
  const sc = plan ? plan.sc : MAIN, save = sc.save();
  // In a run, a mission can only be planned while the run is choosing its next mission.
  const m = plan && save && !(sc.isRun && save.phase !== 'mission') && findMission(plan.mission, save);
  if (!m) { plan = null; outer.go(sc.home); return; }
  const ctx = { ...outer, sc };
  const now = sc.clock();
  const U = (uid) => unitById(save, uid), H = (uid) => heroByUid(save, uid);
  const arms = new Set(m.stages.flatMap(s => THEATERS[s.theater].arms));
  // Drop anything that is no longer valid (a unit destroyed, a hero wounded since the last render).
  plan.units = plan.units.filter(uid => { const u = U(uid); return u && arms.has(UNIT_BY_ID[u.type].arm) && active(u, now) > 0; });
  plan.solo = plan.solo.filter(h => { const x = H(h); return x && arms.has('hero') && x.woundedUntil <= now && !(x.unit && plan.units.includes(x.unit)); });

  // The task force (docs/SCALE-PLAN.md section 7): at most deployCap units go; the rest stay aboard as the reserve.
  // When everything that could go fits under the cap, it is all picked to start with: small ships have no extra step.
  const cap = deployCap(save.ship);
  const eligible = save.units.filter(u => arms.has(UNIT_BY_ID[u.type].arm) && active(u, now) > 0).map(u => u.uid);
  if (!plan.picked) { plan.picked = true; if (!plan.units.length && eligible.length <= cap) plan.units = eligible.slice(); }
  const chosen = plan.units.map(U);
  const soloHeroes = plan.solo.map(H);
  const sent = new Set([...chosen.map(u => UNIT_BY_ID[u.type].arm), ...(soloHeroes.length ? ['hero'] : [])]);
  const last = m.stages.length - 1;
  // Map engine 9: whether the flagship can fight this mission's Space Battles, and what she brings.
  const FS = MAPMODE ? FLAGSHIP[save.ship.hull] : null, hullPct = Number.isInteger(save.ship.hullPct) ? save.ship.hullPct : 100;
  const flagFights = !!FS && hullPct > 0 && m.stages.some(st => st.theater === 'space');
  const perTurn = FS ? FS.launch + (save.ship.tracks.flight | 0) : 0;
  const flagShip = () => ({ turbo: 0, hull: save.ship.hull, tracks: { turbo: save.ship.tracks.turbo | 0, shields: save.ship.tracks.shields | 0, pd: save.ship.tracks.pd | 0, flight: save.ship.tracks.flight | 0 }, hullPct, repair: save.ship.repair | 0, stance: plan.stance.flagship === 'advance' ? 'advance' : 'hold' });
  // The Gambit, if this mission carries one: an optional bet the Captain takes or leaves here.
  const gb = !sc.isRun && m.gambit ? (MAPMODE ? gambitForMap(m.gambit, m, tierOf(save)) : m.gambit) : null;
  if (!gb) plan.gambit = false;
  let gambitHtml = '';
  if (gb) {
    const n = gb.objs.length, win = Math.floor((m.credits * (100 + GAMBIT_BONUS_PCT[n])) / 100);
    const force = [...chosen.map(u => { const l = leaderOf(save, u.uid); return { type: u.type, hero: l && l.woundedUntil <= now ? { id: l.id } : null }; }), ...soloHeroes.map(h => ({ solo: h.id }))];
    const rows = gambitPreview(gb, force, m).map(c => {
      const [mark, cls, note] = c.ok === undefined ? ['◇', 'dim', 'decided in the battle'] : !force.length ? ['◇', 'dim', 'depends on what you commit'] : c.ok ? ['✓', 'good', 'this force qualifies'] : ['✕', 'bad', 'this force breaks it'];
      return `<li><span class="${cls}">${mark}</span> ${esc(MAPMODE ? c.text.replace(' rounds', ' turns') : c.text)} <span class="small ${cls}">(${note})</span></li>`;
    }).join('');
    gambitHtml = `<div class="gambit ${plan.gambit ? 'on' : ''}">
      <div class="spread"><div><div class="kicker">Gambit · optional</div><h3>${esc(gb.name)}</h3></div>
        <label class="gtoggle"><input type="checkbox" id="gambit" ${plan.gambit ? 'checked' : ''}> <b>${plan.gambit ? 'Going for it' : 'Attempt the Gambit'}</b></label></div>
      <ul class="plain gchecks">${rows}</ul>
      <div class="small"><span class="good"><b>Win the mission with every objective met:</b> ${credits(win)} cr and ${credits(materielFor(win))} materiel instead of ${credits(m.credits)} and ${credits(materielFor(m.credits))}, plus one item, ${esc(RARITY_BY_ID[GAMBIT_ITEM_FLOOR[n]].name)} or better.</span><br>
        <span class="bad"><b>Miss any objective:</b> the mission pays no credits and no materiel, even if you win it.</span> Experience is earned either way.</div>
    </div>`;
  }
  let blocker = !sc.isRun && save.recruit ? 'Seat your new recruit first (the banner at the top).' : plan.units.length > cap ? `At most ${cap} units can deploy at once on this hull.` : plan.units.length + plan.solo.length ? '' : 'Commit at least one unit.';
  // Hostile environment: infantry without the kit fight at a penalty in Ground and Objective stages.
  const envId = missionEnv(m), env = ENVIRONMENTS[envId] || ENVIRONMENTS.temperate;
  const hostile = !!env.kit && m.stages.some(st => ENV_THEATERS.includes(st.theater));
  const kitted = (u) => gearMods(kitOf(u)).envs.includes(envId);
  const envNote = (u) => {
    if (!hostile || !ENV_ARMS.includes(UNIT_BY_ID[u.type].arm)) return '';
    return kitted(u) ? `<div class="small good">${esc(env.kit)} kit issued: no penalty here</div>`
      : `<div class="small warn">Fights at ${ENV_PENALTY_PCT}% attack here: no ${esc(env.kit)} kit</div>`;
  };

  // Environment kits, issued from here: every infantry unit gets a dropdown of the kits it wears or the store holds.
  const kitSel = (u) => {
    const ch = kitChoices(save, u, envId);
    if (ch.length < 2) return '';
    return `<select class="hold kitsel" data-kit="${esc(u.uid)}" title="Environment kit. It takes the armor slot; what it replaces goes back to ${sc.isRun ? "the run's stock" : 'the Armory'}.">${ch.map(c => `<option value="${c.env}" ${c.cur ? 'selected' : ''}>${esc(c.name)}${c.env && !c.cur ? ` (${c.n})` : ''}${c.here ? ' · this world' : ''}</option>`).join('')}</select>`;
  };

  // Holding back: a unit can sit out the early stages and first fight in a later one that its arm fights in.
  const stagesOf = (arm) => m.stages.map((st, i) => (THEATERS[st.theater].arms.includes(arm) ? i : -1)).filter(i => i >= 0);
  const heldTo = (uid, arm) => { const fits = stagesOf(arm), want = plan.from[uid] | 0; return want && fits.length ? Math.min(want, fits[fits.length - 1]) : 0; };
  for (const k of Object.keys(plan.from)) if (!plan.units.includes(k) && !plan.solo.includes(k)) delete plan.from[k];
  const holdSel = (uid, arm) => {
    const fits = stagesOf(arm); if (fits.length < 2) return '';
    const cur = heldTo(uid, arm);
    return `<select class="hold" data-hold="${esc(uid)}" title="Hold this unit back so it is fresh for a later stage">${fits.map((i, n) => `<option value="${n ? i : 0}" ${(n ? i : 0) === cur ? 'selected' : ''}>${n ? `Hold for stage ${i + 1}` : 'From the start'}</option>`).join('')}</select>`;
  };
  // The order squadrons leave the hangar in stage i: the Captain's order first (those still going), then the rest in force order.
  const launchOrder = (i, uids) => { const want = (plan.launch[i] || []).filter(uid => uids.includes(uid)); return [...want, ...uids.filter(uid => !want.includes(uid))]; };
  const stageHtml = m.stages.map((st, i) => {
    const th = THEATERS[st.theater];
    const line = [...chosen.filter(u => th.arms.includes(UNIT_BY_ID[u.type].arm) && heldTo(u.uid, UNIT_BY_ID[u.type].arm) <= i).map(u => ({ uid: u.uid, short: UNIT_BY_ID[u.type].short, arm: UNIT_BY_ID[u.type].arm, name: u.name })),
      ...(th.arms.includes('hero') ? soloHeroes.filter(h => heldTo(h.uid, 'hero') <= i).map(h => ({ short: 'HERO', arm: 'hero', name: HERO_BY_ID[h.id].name })) : [])];
    let warn = '';
    if (!line.length && th.arms.some(a => sent.has(a))) { const why = `Everyone who could fight the ${th.name} (stage ${i + 1}) is being held back for later.`; warn = `<div class="warnbox bad">${esc(why)}</div>`; if (!blocker) blocker = why; }
    if (!th.arms.some(a => sent.has(a))) {
      if (st.theater === 'space' && i < last) warn = `<div class="warnbox">No starfighters: you will concede the sky. Your landing comes under fire, with no air or orbital support.</div>`;
      else { const why = `You need ${th.arms.map(a => NEED[a]).join(' or ')} for the ${th.name}.`; warn = `<div class="warnbox bad">${esc(why)}</div>`; if (!blocker) blocker = why; }
    }
    const lanes = line.slice(0, th.width), res = line.slice(th.width);
    if (MAPMODE) {
      // Map engine 9: the flagship's size class picks the map, scales move and range, and sets how many rows a strafing run covers.
      const mc = mapClassFor(tierOf(save)), KC = MAP_CLASS[mc], band = KC.band;
      // Engine 9: in a Space Battle the flagship takes the field (when anything is sent), and squadrons leave her hangar in launch order.
      let flagHtml = '';
      if (st.theater === 'space' && FS) {
        if (!flagFights) flagHtml = `<div class="small warn flagrow">${esc(HULL_BY_ID[save.ship.hull].short)}: hull at 0%. She sits this battle out until repairs patch her up.</div>`;
        else if (line.length) {
          const order = launchOrder(i, line.map(x => x.uid)), nm = (uid) => esc((line.find(x => x.uid === uid) || {}).name || '');
          const fsel = `<select class="hold" data-flagstance="1" title="${esc((FLAG_STANCES.find(x => x.id === (plan.stance.flagship || 'hold')) || FLAG_STANCES[0]).desc)}">${FLAG_STANCES.map(x => `<option value="${x.id}" ${x.id === (plan.stance.flagship || 'hold') ? 'selected' : ''}>${esc(x.name)}${x.id === 'hold' ? ' (default)' : ''}</option>`).join('')}</select>`;
          flagHtml = `<div class="flagrow small"><span class="lbl">Flagship</span> ${esc(HULL_BY_ID[save.ship.hull].short)} · hull <b class="${hullPct < 100 ? 'warn' : ''}">${hullPct}%</b>${save.ship.repair ? ' · <span class="warn">under repair: half attack, half hull</span>' : ''} ${fsel}
            <span class="dim">Click her on the map, then a tile in the blue columns, to put her bow there. If her hull reaches 0 the mission is lost.</span></div>
            ${order.length > perTurn ? `<div class="launchq small"><span class="lbl">Launch order</span> <span class="dim">${perTurn} on the map at the start, then ${perTurn} a turn from turn 2.</span>
              <div class="flist">${order.map((uid, k) => `<div class="frow"><span class="n">${k + 1}</span><div class="grow">${nm(uid)} <span class="dim">· ${k < perTurn ? 'starts on the map' : `launches turn ${2 + Math.floor((k - perTurn) / perTurn)}`}</span></div>
                <button class="mini" data-lup="${i}:${k}" ${k === 0 ? 'disabled' : ''} title="Launch earlier">▲</button><button class="mini" data-ldown="${i}:${k}" ${k === order.length - 1 ? 'disabled' : ''} title="Launch later">▼</button></div>`).join('')}</div></div>` : ''}`;
        }
      }
      const mp = MAP_BY_ID[stageMap(m.id, i, st.theater, mc).id], strafes = st.theater === 'ground' && m.stages.slice(0, i).some(x => x.theater === 'space') && sent.has('fighter');
      return `<div class="card stagecard th-${st.theater}">
        <div class="spread"><h3>${i + 1}. ${esc(th.name)}</h3><span class="small dim">${esc(mp.name)} · ${th.arms.map(a => ARM_WORD[a]).join(', ')}</span></div>
        <div class="mapwrap"><canvas class="stagemap" data-stage="${i}"></canvas></div>
        <div class="small spread maptools"><span class="dim">${plan.sel && plan.sel.stage === i ? 'Now click a tile in the blue columns.' : line.length ? 'Click one of your units, then a tile in the blue columns, to place it.' : 'Commit units to place them.'}</span>
          <button class="mini" data-auto="${i}" ${plan.place[i] && Object.keys(plan.place[i]).length ? '' : 'disabled'}>Auto-place</button></div>
        ${flagHtml}
        ${strafes ? `<label class="small airrow">If you win the sky, strafe <select data-air="${i}"><option value="-1">the fullest row</option>${mp.rows.slice(0, mp.rows.length - band + 1).map((_, r) => `<option value="${r}" ${plan.airRow[i] === r ? 'selected' : ''}>${band > 1 ? `rows ${r + 1} to ${r + band}` : `row ${r + 1}`}</option>`).join('')}</select></label>` : ''}
        <div class="enemies">${mapEnemies(st.enemies, tierOf(save), st.theater).map(e => { const d = ENEMY_BY_ID[e.type]; return `<div class="erow">${enemyToken(e.type)}<span>${esc(d.name)}</span><span class="small dim">${d.size} ${d.size === 1 ? 'unit' : 'members'} · move ${scaleTiles(mapStat(d).move, KC.move)} · range ${scaleTiles(mapStat(d).range, KC.range)}</span>${e.vet ? `<span class="vet v${e.vet}">${VET_NAMES[e.vet]}</span>` : ''}</div>`; }).join('')}</div>
        ${hostile && ENV_THEATERS.includes(st.theater) ? `<div class="small envline">${envTag(envId)} Infantry without a ${esc(env.kit)} kit fight at ${ENV_PENALTY_PCT}% attack and are slowed by rough ground.</div>` : ''}
        ${i > 0 ? '<div class="small dim">Only units that survive the earlier stages fight here.</div>' : ''}
        ${warn}
      </div>`;
    }
    return `<div class="card stagecard th-${st.theater}">
      <div class="spread"><h3>${i + 1}. ${esc(th.name)}</h3><span class="small dim">${th.width} lanes · ${th.arms.map(a => ARM_WORD[a]).join(', ')}</span></div>
      <div class="enemies">${st.enemies.map(e => { const d = ENEMY_BY_ID[e.type]; return `<div class="erow">${enemyToken(e.type)}<span>${esc(d.name)}</span><span class="small dim">${d.size} ${d.size === 1 ? 'unit' : 'members'}</span>${e.vet ? `<span class="vet v${e.vet}">${VET_NAMES[e.vet]}</span>` : ''}</div>`; }).join('')}</div>
      <div class="small lineup"><span class="lbl">Your lanes</span> ${lanes.map(x => token(x.short, x.arm, 'sm', '') + ' ' + esc(x.name)).join(', ') || '<span class="dim">none</span>'}
      ${res.length ? `<br><span class="lbl">Reserves</span> ${res.map(x => esc(x.name)).join(', ')}` : ''}</div>
      ${hostile && ENV_THEATERS.includes(st.theater) ? `<div class="small envline">${envTag(envId)} Infantry without a ${esc(env.kit)} kit fight at ${ENV_PENALTY_PCT}% attack.</div>` : ''}
      ${i > 0 ? '<div class="small dim">Only units that survive the earlier stages fight here.</div>' : ''}
      ${warn}
    </div>`;
  }).join('');

  const unitRow = (u) => {
    const s = unitStatus(u, sc), d = s.def, sel = plan.units.includes(u.uid), lead = leaderOf(save, u.uid);
    const rankTxt = s.named && s.lead ? ` · led by ${esc(s.leader.id)}, ${esc(rankName(u.type, s.lead))} (${leadBonus(s.lead)})` : '';
    const ld = lead ? HERO_BY_ID[lead.id] : null;
    const leadTxt = ld ? (lead.woundedUntil > now ? `<span class="warn">${esc(ld.name)} is wounded and stays behind</span>` : `Led by <b>${esc(ld.name)}</b> (+${ld.aura.atk + HERO_AURA_PER_LVL * vetOf(lead.xp)}% atk, +${ld.aura.armor} armor), goes along`) : '';
    const off = s.fit < 1;
    return `<div class="urow ${sel ? 'sel' : ''} ${off ? 'off' : ''}" data-u="${esc(u.uid)}" ${off ? '' : 'role="button" tabindex="0"'}>
      ${token(d.short, d.arm)}<div class="grow"><b>${esc(u.name)}</b> <span class="small dim">${esc(unitKind(u.type, s.size))}</span>
      <div class="small">${s.fit}/${s.size} fit · <b class="${s.eff < 100 ? 'warn' : ''}">${s.eff}%</b> efficacy · ${vetTag(s.vet)}${rankTxt}${off ? ` · <span class="bad">nobody fit, ${returnText(s.soonest, sc)}</span>` : ''}</div>
      ${leadTxt ? `<div class="small">${leadTxt}</div>` : ''}${envNote(u)}</div>
      ${kitSel(u)}<span class="pick">${sel ? '✓' : '+'}</span></div>`;
  };
  const pool = ARM_ORDER.map(a => {
    const list = save.units.filter(u => UNIT_BY_ID[u.type].arm === a);
    if (!arms.has(a)) return list.length ? `<div class="small dim armnote">${ARMS[a]}: not used on this mission.</div>` : '';
    return `<div class="armgroup"><div class="armhead arm-${a}">${ARMS[a]}</div>${list.map(unitRow).join('') || '<div class="small dim">None aboard.</div>'}</div>`;
  }).join('');

  // Task force: the cap, Auto-pick, and (main save only) saved task forces.
  const tfs = sc.isRun ? [] : save.taskForces || [];
  const tfHtml = `<div class="taskforce">
    <div class="spread"><div><span class="lbl">Task force</span> <b class="${plan.units.length > cap ? 'bad' : ''}">${plan.units.length}</b><span class="dim">/${cap} units</span></div>
      <div class="row"><button class="mini" id="tf-auto" title="The Quartermaster's pick: the strongest fit unit for every stage, then the strongest of the rest, up to the cap">Auto-pick</button>${plan.units.length ? '<button class="mini" id="tf-clear">Clear</button>' : ''}</div></div>
    <div class="small dim">${eligible.length <= cap ? `Everything fit for this mission can go (${cap} at most on this hull).` : `${eligible.length} units could go; only ${cap} deploy at once. The rest stay aboard as your reserve. Only units that go take losses and earn experience.`}${arms.has('hero') ? ' Officers going alone are extra.' : ''}</div>
    ${sc.isRun ? '' : `<div class="tfsaved">${tfs.map(t => `<span class="tfchip"><button class="mini" data-tfload="${esc(t.id)}" title="${esc(t.units.map(id => (U(id) || {}).name).filter(Boolean).join(', '))}">${esc(t.name)} · ${t.units.length}</button><button class="mini danger" data-tfdel="${esc(t.id)}" title="Delete">✕</button></span>`).join('')}</div>
      <form class="row tfsave"><input id="tf-name" maxlength="28" placeholder="Save this task force as…" autocomplete="off"><button class="mini" ${plan.units.length ? '' : 'disabled'}>Save</button></form>`}
  </div>`;

  // Map combat: a stance for each unit (data/mapstats.js), and who an escort follows.
  for (const key of ['stance', 'escort']) for (const k of Object.keys(plan[key])) if (!(key === 'stance' && k === 'flagship') && !plan.units.includes(k) && !plan.solo.includes(k)) delete plan[key][k];
  const stanceSel = (uid, def, hero) => {
    if (!MAPMODE) return '';
    const ms = mapStat(def, hero), cur = plan.stance[uid] || ms.stance;
    const others = [...chosen.map(x => [x.uid, x.name]), ...soloHeroes.map(h => [h.uid, HERO_BY_ID[h.id].name])].filter(x => x[0] !== uid);
    return `<select class="hold" data-stance="${esc(uid)}" title="${esc(STANCE_BY_ID[cur].desc)} Move ${ms.move}, range ${ms.range}.">${STANCES.filter(s => ms.move > 0 || s.id === 'hold' || s.id === 'overwatch').map(s => `<option value="${s.id}" ${s.id === cur ? 'selected' : ''}>${esc(s.name)}${s.id === ms.stance ? ' (default)' : ''}</option>`).join('')}</select>${cur === 'escort' ? `<select class="hold" data-escort="${esc(uid)}"><option value="">Escort whom?</option>${others.map(([id, nm]) => `<option value="${esc(id)}" ${plan.escort[uid] === id ? 'selected' : ''}>${esc(nm)}</option>`).join('')}</select>` : ''}`;
  };
  const forceList = chosen.map((u, i) => { const d = UNIT_BY_ID[u.type]; return `<div class="frow"><span class="n">${i + 1}</span>${token(d.short, d.arm, 'sm')}<div class="grow">${esc(u.name)}${envNote(u)}</div>${stanceSel(u.uid, d, null)}${holdSel(u.uid, d.arm)}
    <button class="mini" data-up="${i}" ${i === 0 ? 'disabled' : ''} title="Move up">▲</button><button class="mini" data-down="${i}" ${i === chosen.length - 1 ? 'disabled' : ''} title="Move down">▼</button><button class="mini" data-rm="${esc(u.uid)}" title="Remove">✕</button></div>`; }).join('');

  let heroHtml = '';
  if (arms.has('hero')) {
    const rows = save.heroes.map(h => {
      const d = HERO_BY_ID[h.id], sel = plan.solo.includes(h.uid), led = h.unit && plan.units.includes(h.unit);
      const why = h.woundedUntil > now ? `Wounded, ${returnText(h.woundedUntil, sc)}` : led ? `Leading ${esc(U(h.unit).name)} on this mission` : '';
      return `<div class="urow ${sel ? 'sel' : ''} ${why ? 'off' : ''}" data-h="${esc(h.uid)}" ${why ? '' : 'role="button" tabindex="0"'}>${token('HERO', 'hero')}
        <div class="grow"><b>${esc(d.name)}</b> <span class="small dim">${HERO_RARITY[d.rar].name} · Level ${vetOf(h.xp)}</span>
        <div class="small">Solo: ${d.solo.atk} atk · ${d.solo.armor} armor · ${d.solo.hp} hp · ${d.solo.spd} speed</div>${why ? `<div class="small warn">${why}</div>` : ''}</div><span class="pick">${sel ? '✓' : '+'}</span></div>`;
    }).join('');
    heroHtml = `<div class="armgroup"><div class="armhead arm-hero">Heroes going alone</div>
      <div class="small dim">A hero leading a unit you send goes with it automatically. Solo heroes take the field after your units, and can die.</div>
      ${rows || `<div class="small dim">${sc.isRun ? 'No officers in this run. The Officer transfer spoil can bring one.' : 'No officers aboard. Requisition a Command Dispatch.'}</div>`}</div>`;
  }

  // Battle orders (data/orders.js).
  const hasGround = m.stages.some(st => st.theater === 'ground');
  const strikes = save.ship.tracks.turbo + roomBonus(save, 'ion_battery');
  const supCost = supportCost(m.credits), purse = sc.isRun ? save.credits : G.shownCredits();
  if (plan.orders.support !== 'none' && (purse < supCost || (SUPPORT_BY_ID[plan.orders.support].needs === 'ground' && !hasGround))) plan.orders.support = 'none';
  const orderSel = (key, label, list, by) => `<label class="retreat ord">${label}<select id="o-${key}">${list.map(x => `<option value="${x.id}" ${plan.orders[key] === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
        <div class="small dim">${esc((MAPMODE && MAP_ORDER_DESC[plan.orders[key]]) || by[plan.orders[key]].desc)}</div>`;
  const kind = cardKindLabel(m);
  const wrap = el(`<div class="planner">
    <div class="spread head"><div>${kind ? `<div class="kicker">${kind}</div>` : ''}<h2>${esc(m.name)}</h2>
      <div class="small">${esc(m.planet)} ${envTag(envId)} · ${factionTag(m.faction)} · ${diffTag(m.diff)} · <b>${credits(m.credits)}</b> cr${sc.isRun ? '' : ` · <b>${credits(materielFor(m.credits))}</b> materiel`}${sc.isRun ? ` <span class="dim">(to the run's winnings, ${RUN_CREDIT_PCT}% paid out at the end)</span>` : ''} · <b>${m.xp}</b> xp</div>
      <p class="flav">${esc(m.text)}</p></div><button id="back">← ${esc(sc.homeName)}</button></div>
    ${!sc.isRun && MAPMODE && save.intelLeak ? `<div class="warnbox bad"><b>Codes compromised.</b> The enemy stole your intelligence: they meet you ${INTEL_PCT}% stronger on this Orders mission${save.intelLeak > 1 ? ` and the next ${save.intelLeak - 1}` : ''}.</div>` : ''}
    ${sc.isRun ? `<div class="warnbox bad runwarn"><b>Deep Strike.</b> Lose this mission and the run is over. Members put out of action die more often than usual, and the wounded sit out the next mission.</div>` : ''}
    ${hostile ? `<div class="warnbox envbox" style="--c:${env.color}"><b>${esc(env.name)} world.</b> In the Ground and Objective stages, infantry without a ${esc(env.kit)} kit fight at ${ENV_PENALTY_PCT}% attack. Heroes, armor and starfighters are not affected. ${sc.isRun ? "Issue kits from the run's stock on the Deep Strike screen." : 'Issue kits on the Forces screen or in the Armory.'}${(() => { const bare = chosen.filter(u => ENV_ARMS.includes(UNIT_BY_ID[u.type].arm) && !kitted(u)); return bare.length ? `<br>Without a kit: <b>${bare.map(u => esc(u.name)).join(', ')}</b>.` : ''; })()}</div>` : ''}
    ${gambitHtml}
    <div class="stages">${stageHtml}</div>
    <div class="planner-cols">
      <section class="card"><h3>Available forces</h3>${tfHtml}${pool}${heroHtml}</section>
      <section class="card"><h3>Committed force</h3>
        <p class="small dim">${MAPMODE ? 'Each unit follows its stance once the battle starts. Order matters only for who is placed first, and who waits in reserve when the deploy zone is full.' : 'Lane order: in each stage the first units that can fight there take the lanes; the rest wait in reserve and step in when a lane empties.'}</p>
        <div class="flist">${forceList || '<div class="small dim">Click units on the left to commit them.</div>'}</div>
        ${soloHeroes.length ? `<div class="small" style="margin-top:8px"><span class="lbl">Solo</span> ${soloHeroes.map(h => `${esc(HERO_BY_ID[h.id].name)} ${stanceSel(h.uid, { arm: 'hero' }, HERO_BY_ID[h.id])} ${holdSel(h.uid, 'hero')}`).join(', ')}</div>` : ''}
        <label class="retreat">Withdrawal orders<select id="ret">${Object.values(RETREAT).map(r => `<option value="${r.id}" ${plan.retreat === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>
        <div class="small dim">${esc(RETREAT[plan.retreat].desc)}</div>
        <h3 class="ordh">Battle orders</h3>
        ${orderSel('doctrine', 'Doctrine', DOCTRINES, DOCTRINE_BY_ID)}
        ${orderSel('fire', 'Fire orders', FIRE_ORDERS, FIRE_BY_ID)}
        ${hasGround ? (strikes > 0 || plan.orders.support === 'ordnance' ? orderSel('orbital', `Bombardment plan · ${strikes + (plan.orders.support === 'ordnance' ? SUPPORT_BY_ID.ordnance.turbo : 0)} strike${strikes + (plan.orders.support === 'ordnance' ? 2 : 0) === 1 ? '' : 's'} per Ground Assault`, MAPMODE ? ORBITAL_PLANS.concat(BARRAGE) : ORBITAL_PLANS, MAPMODE ? { ...ORBITAL_BY_ID, barrage: BARRAGE } : ORBITAL_BY_ID) : '<div class="small dim ordnote">No orbital strikes: upgrade the Turbolaser Batteries, or buy an Ordnance resupply below.</div>') : ''}
        <label class="retreat ord">Support <span class="small dim">· ${credits(supCost)} cr${sc.isRun ? " from the run's winnings" : ''}, paid at launch, win or lose</span><select id="o-support">${SUPPORTS.filter(x => x.needs !== 'ground' || hasGround).map(x => `<option value="${x.id}" ${plan.orders.support === x.id ? 'selected' : ''} ${x.id !== 'none' && purse < supCost ? 'disabled' : ''}>${esc(x.name)}${x.id === 'none' ? '' : ` · ${credits(supCost)} cr`}</option>`).join('')}</select></label>
        <div class="small dim">${esc((MAPMODE && MAP_ORDER_DESC[plan.orders.support]) || SUPPORT_BY_ID[plan.orders.support].desc)}${purse < supCost ? ' <span class="warn">You cannot afford support for this mission.</span>' : ''}</div>
      </section>
    </div>
    <div class="launchbar">${blocker ? `<span class="small bad">${esc(blocker)}</span>` : `<span class="small dim">${plan.units.length + plan.solo.length} committed · ${sc.isRun ? 'one lost mission ends the run' : 'losses are permanent'}${plan.gambit ? ' · <b class="gword">Gambit on</b>' : ''}</span>`}
      <button class="primary big" id="launch" ${blocker ? 'disabled' : ''}>Launch</button></div>
  </div>`);

  const redraw = () => { panel.innerHTML = ''; renderPlanner(panel, ctx); };
  wrap.querySelector('#back').onclick = () => ctx.go(sc.home);
  const toggleUnit = (uid) => {
    const i = plan.units.indexOf(uid);
    if (i >= 0) plan.units.splice(i, 1);
    else {
      if (plan.units.length >= cap) { toast(`At most ${cap} units deploy at once on this hull. Take one out first.`); return; }
      plan.units.push(uid); const l = leaderOf(save, uid); if (l) plan.solo = plan.solo.filter(x => x !== l.uid);
    }
    redraw();
  };
  // Load a list of units into the task force: only those that can go now, in that order, up to the cap.
  const setUnits = (uids) => {
    plan.units = uids.filter(id => eligible.includes(id)).slice(0, cap);
    for (const uid of plan.units) { const l = leaderOf(save, uid); if (l) plan.solo = plan.solo.filter(x => x !== l.uid); }
    redraw();
  };
  wrap.querySelector('#tf-auto').onclick = () => setUnits(autoPick(save, m, now));
  const clr = wrap.querySelector('#tf-clear'); if (clr) clr.onclick = () => setUnits([]);
  wrap.querySelectorAll('[data-tfload]').forEach(b => { b.onclick = () => {
    const t = tfs.find(x => x.id === b.dataset.tfload); if (!t) return;
    const left = t.units.filter(id => !eligible.includes(id)).length;
    setUnits(t.units);
    if (left) toast(`${left} of ${t.name} cannot go on this mission (wounded, or no stage for them).`);
  }; });
  wrap.querySelectorAll('[data-tfdel]').forEach(b => { b.onclick = async () => { if (await ctx.run(() => G.act('deleteTaskForce', { id: b.dataset.tfdel }))) redraw(); }; });
  const tfForm = wrap.querySelector('.tfsave');
  if (tfForm) tfForm.onsubmit = async (e) => {
    e.preventDefault();
    const name = wrap.querySelector('#tf-name').value;
    if (await ctx.run(() => G.act('saveTaskForce', { name, units: plan.units }))) { toast(`Task force ${name.trim()} saved.`); redraw(); }
  };
  const toggleHero = (huid) => { const i = plan.solo.indexOf(huid); if (i >= 0) plan.solo.splice(i, 1); else plan.solo.push(huid); redraw(); };
  wrap.querySelectorAll('.urow:not(.off)').forEach(r => {
    const act = () => (r.dataset.u ? toggleUnit(r.dataset.u) : toggleHero(r.dataset.h));
    r.onclick = (e) => { if (!e.target.closest('select')) act(); }; r.onkeydown = (e) => { if (e.target.closest('select')) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } };
  });
  // The kit dropdown: issue the best kit of that environment from the store, or take the kit off (and put
  // back the armor it replaced, if this screen saw the swap and the item is still in the store).
  wrap.querySelectorAll('[data-kit]').forEach(sel => {
    sel.onchange = async (e) => {
      const uid = sel.dataset.kit, u = unitById(save, uid), want = e.target.value;
      const pick = kitChoices(save, u, envId).find(c => c.env === want);
      if (want) {
        const had = u.gear && u.gear.armor;
        if (!pick || !pick.item) return redraw();
        if (had && !kitWorn(u)) armorBefore[uid] = had.uid;
        await ctx.run(() => G.act(sc.act.equip, { item: pick.item, owner: uid }));
      } else if (await ctx.run(() => G.act(sc.act.unequip, { owner: uid, slot: 'armor' }))) {
        const back = armorBefore[uid]; delete armorBefore[uid];
        if (back && (sc.save().gear || []).some(it => it.uid === back)) await ctx.run(() => G.act(sc.act.equip, { item: back, owner: uid }));
      }
      redraw();
    };
  });
  const swap = (a, b) => { [plan.units[a], plan.units[b]] = [plan.units[b], plan.units[a]]; redraw(); };
  wrap.querySelectorAll('[data-up]').forEach(b => { b.onclick = () => swap(+b.dataset.up, +b.dataset.up - 1); });
  wrap.querySelectorAll('[data-down]').forEach(b => { b.onclick = () => swap(+b.dataset.down, +b.dataset.down + 1); });
  wrap.querySelectorAll('[data-rm]').forEach(b => { b.onclick = () => toggleUnit(b.dataset.rm); });
  const gbox = wrap.querySelector('#gambit'); if (gbox) gbox.onchange = (e) => { plan.gambit = e.target.checked; redraw(); };
  for (const key of ['doctrine', 'fire', 'orbital', 'support']) { const sel = wrap.querySelector('#o-' + key); if (sel) sel.onchange = (e) => { plan.orders[key] = e.target.value; redraw(); }; }
  wrap.querySelectorAll('[data-hold]').forEach(sel => { sel.onchange = (e) => { const v = +e.target.value; if (v) plan.from[sel.dataset.hold] = v; else delete plan.from[sel.dataset.hold]; redraw(); }; });
  wrap.querySelector('#ret').onchange = (e) => { plan.retreat = e.target.value; redraw(); };
  if (MAPMODE) {
    wrap.querySelectorAll('[data-stance]').forEach(sel => { sel.onchange = (e) => { plan.stance[sel.dataset.stance] = e.target.value; redraw(); }; });
    wrap.querySelectorAll('[data-escort]').forEach(sel => { sel.onchange = (e) => { if (e.target.value) plan.escort[sel.dataset.escort] = e.target.value; else delete plan.escort[sel.dataset.escort]; redraw(); }; });
    wrap.querySelectorAll('[data-auto]').forEach(b => { b.onclick = () => { delete plan.place[+b.dataset.auto]; plan.sel = null; redraw(); }; });
    wrap.querySelectorAll('[data-flagstance]').forEach(sel => { sel.onchange = (e) => { if (e.target.value === 'advance') plan.stance.flagship = 'advance'; else delete plan.stance.flagship; redraw(); }; });
    // Launch order: swap two neighbors in the stage's hangar queue.
    const moveLaunch = (key, by) => {
      const [i, k] = key.split(':').map(Number), st = m.stages[i], th = THEATERS[st.theater];
      const order = launchOrder(i, chosen.filter(u => th.arms.includes(UNIT_BY_ID[u.type].arm) && heldTo(u.uid, UNIT_BY_ID[u.type].arm) <= i).map(u => u.uid));
      if (k + by < 0 || k + by >= order.length) return;
      [order[k], order[k + by]] = [order[k + by], order[k]]; plan.launch[i] = order; redraw();
    };
    wrap.querySelectorAll('[data-lup]').forEach(b => { b.onclick = () => moveLaunch(b.dataset.lup, -1); });
    wrap.querySelectorAll('[data-ldown]').forEach(b => { b.onclick = () => moveLaunch(b.dataset.ldown, 1); });
    wrap.querySelectorAll('[data-air]').forEach(sel => { sel.onchange = (e) => { const v = +e.target.value; if (v >= 0) plan.airRow[+sel.dataset.air] = v; else delete plan.airRow[+sel.dataset.air]; }; });
    // Each stage's map: where the enemy starts, and where your units will (placed by you, or automatically).
    const entries = [...chosen.map(u => ({ uid: u.uid, type: u.type, name: u.name, alive: active(u, now), size: sizeOf(save, u), vet: 0, arm: UNIT_BY_ID[u.type].arm })), ...soloHeroes.map(h => ({ uid: h.uid, solo: h.id, name: HERO_BY_ID[h.id].name, alive: 1, vet: 0, arm: 'hero' }))];
    const paintStage = (cv) => {
      const i = +cv.dataset.stage, st = m.stages[i], th = THEATERS[st.theater], mc = mapClassFor(tierOf(save)), mp = stageMap(m.id, i, st.theater, mc);
      const force = entries.filter(f => th.arms.includes(f.arm) && heldTo(f.uid, f.arm) <= i);
      // The engine's own placement, by running just this stage's setup.
      const lay = simulateMap({ engineVersion: MAP_ENGINE_VERSION, mapClass: mc, seed: 1, env: envId, stages: [{ ...st, enemies: mapEnemies(st.enemies, tierOf(save), st.theater), map: mp }], force: force.length ? force : [], ship: flagShip(), retreat: 'never', place: [plan.place[i] || {}], launch: [plan.launch[i] || []] }).events.find(e => e.t === 'stage');
      const rows = mp.flip ? MAP_BY_ID[mp.id].rows.slice().reverse() : MAP_BY_ID[mp.id].rows;
      const mt = fit(cv, lay.w, lay.h, cellFor(Math.max(260, cv.parentElement.clientWidth || 360), lay.w, st.theater, 46, lay.w > 10 ? 9 : 18), st.theater);   // a large map shrinks to fit a phone (9 px tiles at 30 wide)
      drawTerrain(mt, rows, st.theater, { zone: true, flagship: !!lay.flag });
      const at = {}, mark = (c, r, uid) => { (at[c + ',' + r] = at[c + ',' + r] || []).push(uid); };
      if (lay.flag) {                                                       // engine 9: the flagship, to scale, her stern overhanging
        const F = lay.flag;
        for (let k = 0; k < F.len; k++) mark(F.c - k, F.r, 'flagship');
        drawUnit(mt, { x: F.c, y: F.r, f: F.f, side: 'p', short: { raider: 'RDR', arquitens: 'ARQ', victory: 'VSD', imperial: 'ISD', executor: 'SSD' }[save.ship.hull] || 'FLAG', color: '#c7d3df', big: F.len > 1, len: F.len, vlen: F.vlen, cap: true, alive: 1, size: 1, hp: Math.floor((F.hp * 100) / Math.max(1, F.max)), hid: false, sel: !!plan.sel && plan.sel.stage === i && plan.sel.uid === 'flagship' });
      }
      lay.e.forEach((x) => { if (x.c < 0) return; const d = ENEMY_BY_ID[x.type]; drawUnit(mt, { x: x.c, y: x.r, f: x.f, side: 'e', short: d.short, color: FACTIONS[d.faction].color, big: (x.len || 1) > 1, len: x.len, cap: lay.cls !== undefined && d.arm === 'capital', alive: x.alive, size: d.size, hp: 100, hid: !!x.hid }); });
      const hangar = new Set(lay.launch ? lay.launch.q : []);
      // Walkers first, so infantry and heroes standing under an AT-AT still show (engine 9 lets them share its tiles).
      lay.p.slice().sort((a, b) => (mapStat(force[b.u].solo ? { arm: 'hero' } : UNIT_BY_ID[force[b.u].type]).big ? 1 : 0) - (mapStat(force[a.u].solo ? { arm: 'hero' } : UNIT_BY_ID[force[a.u].type]).big ? 1 : 0)).forEach((x) => { const f = force[x.u], def = f.solo ? { arm: 'hero' } : UNIT_BY_ID[f.type], ms = mapStat(def, f.solo ? HERO_BY_ID[f.solo] : null); const len = x.len || (ms.big ? 2 : 1), D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]][x.f || 0];
        for (let k = 0; k < len; k++) mark(x.c - D4[0] * k, x.r - D4[1] * k, f.uid);
        drawUnit(mt, { x: x.c, y: x.r, f: x.f, side: 'p', short: f.solo ? HERO_BY_ID[f.solo].name.split(' ').pop().slice(0, 5).toUpperCase() : def.short, color: ARM_COLOR[f.arm], big: len > 1, len, alive: f.alive, size: f.solo ? 1 : f.size || def.size, hp: 100, hid: false, sel: !!plan.sel && plan.sel.stage === i && plan.sel.uid === f.uid }); });
      if (hangar.size) cv.title = `In the hangar: ${[...hangar].map(u => force[u].name).join(', ')}`;
      // Engine 9 (not in space): infantry and heroes may stand on an AT-AT's tiles, and an AT-AT may stand over them.
      const byUid = (uid) => force.find(f => f.uid === uid), walker = (f) => !!f && !f.solo && !!mapStat(UNIT_BY_ID[f.type]).big, soft = (f) => !!f && (f.arm === 'infantry' || f.arm === 'hero');
      const shares = (uid, here) => st.theater !== 'space' && uid !== 'flagship' && here.every(h => h !== 'flagship' && h !== uid) && (soft(byUid(uid)) ? here.every(h => walker(byUid(h))) : walker(byUid(uid)) && here.every(h => soft(byUid(h))));
      cv.onclick = (ev) => {
        const box = cv.getBoundingClientRect(), t = tileAt(mt, ev.clientX - box.left, ev.clientY - box.top); if (!t) return;
        const here = at[t[0] + ',' + t[1]] || [], mine = plan.sel && plan.sel.stage === i ? plan.sel.uid : null;
        if (here.length && !(mine && shares(mine, here))) {
          // Select what stands here (click again for the one under it, or to let go).
          const k = here.indexOf(mine), next = k < 0 ? here[here.length - 1] : k > 0 ? here[k - 1] : null;
          plan.sel = next ? { stage: i, uid: next } : null; redraw(); return;
        }
        if (!mine) return;
        if (t[0] >= deployCols(lay.w)) { toast('Place units in the blue columns on your side.'); return; }
        if (rows[t[1]][t[0]] === '#') { toast('Nothing can stand there.'); return; }
        // Keep everyone where they are now, then move the chosen unit (the flagship: her bow, with her hull inside the zone).
        const fixed = {}; lay.p.forEach((x) => { fixed[force[x.u].uid] = [x.c, x.r]; });
        if (lay.flag) fixed.flagship = [lay.flag.c, lay.flag.r];
        if (mine === 'flagship') {
          if (t[0] < lay.flag.len - 1) toast(`Her hull is ${lay.flag.len} tiles long: the bow goes at least ${lay.flag.len} columns in.`);
          fixed.flagship = [Math.max(t[0], lay.flag.len - 1), t[1]];
        } else fixed[mine] = t;
        plan.place[i] = fixed; plan.sel = null; redraw();
      };
    };
    requestAnimationFrame(() => wrap.querySelectorAll('canvas.stagemap').forEach(paintStage));
  }
  wrap.querySelector('#launch').onclick = async (e) => {
    e.target.disabled = true;
    const r = await ctx.run(() => G.act(sc.act.deploy, { map: MAPMODE, plan: { mission: plan.mission, units: plan.units, solo: plan.solo, retreat: plan.retreat, gambit: !!plan.gambit, orders: plan.orders, from: plan.from, place: plan.place, stance: plan.stance, escort: plan.escort, airRow: plan.airRow, launch: plan.launch } }));
    if (!r) { redraw(); return; }
    if (!r.report) { toast('The server sent no battle report.'); plan = null; ctx.go(sc.home); return; }
    // Hide what the mission paid into the main account until the playback ends. A run mission pays
    // the account only when it ends the run.
    G.holdCredits(sc.isRun ? (r.ended ? r.ended.credits : 0) : r.report.credits, sc.isRun ? (r.ended ? r.ended.materiel : 0) : r.report.materiel);
    plan = null;
    // The save from before the mission: a promotion merges units away, and the summary names them.
    showBattle(r.report, { sc, ended: r.ended || null, before: save.units });
    ctx.go('battle');
  };
  panel.append(wrap);
}
