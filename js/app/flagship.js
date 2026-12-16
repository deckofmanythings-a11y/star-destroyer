// Flagship: the six upgrade tracks, what they give, the special rooms (Deep Strike), and what the
// next hull brings.
import * as G from './state.js';
import { el, esc, credits, toast } from './ui.js';
import { HULL_BY_ID, TRACKS, trackCost, trackMaxOf, tracksOf, baseBerths, berths, boardSize, timerPct, allTracksMaxed, MEDBAY_PCT, deployCap, hullIndex, FLAGSHIP, TURBO_ATK_PCT, SHIELD_ARMOR, hullRepairPct } from '../data/hulls.js';
import { PD_ATK, PD_PCT } from '../data/mapstats.js';
import { UNITS, BERTH_SEATS, isNamed } from '../data/units.js';
import { TEMPLATES } from '../data/missions.js';
import { ARMS } from '../data/combat.js';
import { blueprintSheet } from './art.js';
import { ROOMS, ROOM_MAX, ROOM_COST, roomBonus } from '../data/run.js';
import { roomCost, realtimeOn } from '../game/rules.js';

// What a room's levels add up to, in words.
const ROOM_UNIT = { bacta_ward: (n) => `-${n} points on permanent-loss rolls`, ion_battery: (n) => `+${n} orbital strike${n === 1 ? '' : 's'}`, sim_deck: (n) => `+${n}% experience`, salvage_bay: (n) => `+${n}% gear salvage`, isb_office: (n) => `+${n}% Special Orders` };
const roomWords = (id, n) => (ROOM_UNIT[id] ? ROOM_UNIT[id](n) : `+${n}`);

function roomsHtml(s) {
  const have = s.schematics || 0;
  const room = (r) => {
    const lvl = (s.rooms && s.rooms[r.id]) || 0, full = lvl >= ROOM_MAX, cost = full ? 0 : roomCost(s, r.id);
    const why = full ? 'Fully built' : have < cost ? `Need ${cost} schematic${cost === 1 ? '' : 's'}` : '';
    let p = ''; for (let i = 0; i < ROOM_MAX; i++) p += `<i class="tp ${i < lvl ? 'on' : ''}"></i>`;
    return `<div class="card track room">
      <div class="spread"><h3>${esc(r.name)}</h3><span class="lbl">${lvl}/${ROOM_MAX}</span></div>
      <div class="tpips">${p}</div>
      <p class="small dim">${esc(r.desc)}</p>
      <div class="small">${lvl ? `Now: <b>${esc(roomWords(r.id, roomBonus(s, r.id)))}</b>` : '<span class="dim">Not built</span>'}${full ? '' : ` · Next: <b>${esc(roomWords(r.id, (lvl + 1) * r.per))}</b>`}</div>
      <div class="spread">${full ? '<span class="good small">Fully built</span>' : `<b>${cost} schematic${cost === 1 ? '' : 's'}</b>`}<button class="${full ? '' : 'primary'}" data-room="${r.id}" ${why ? 'disabled' : ''}>${why ? esc(why) : lvl ? 'Expand' : 'Build'}</button></div></div>`;
  };
  return `<section class="rooms" id="rooms"><div class="spread head"><div><h2 class="sect">Special rooms</h2>
      <p class="small dim">Built with Prototype Schematics, which only Deep Strike gives. Unlike the ship's systems, rooms are kept when you move to a new hull. Levels cost ${ROOM_COST.join(', ')} schematics.</p></div>
      <div class="schem"><span class="lbl">Schematics</span> <b>${have}</b> <button data-go="strike">Deep Strike</button></div></div>
    <div class="grid tracks">${ROOMS.map(room).join('')}</div></section>`;
}

// What one more level of a track does, in words, from the current ship.
function nextGives(ship, t) {
  const b = berths(ship), lvl = ship.tracks[t.id];
  const after = berths({ ...ship, tracks: { ...ship.tracks, [t.id]: lvl + 1 } });
  if (t.cap) return `${ARMS[t.cap]} berths ${b[t.cap]} → ${after[t.cap]}`;
  if (t.id === 'bridge') return `Missions on the board ${boardSize(ship)} → ${Math.min(9, boardSize(ship) + 1)}${after.hero > b.hero ? `, hero berths ${b.hero} → ${after.hero}` : ''}`;
  const F = FLAGSHIP[ship.hull];
  if (t.id === 'turbo') return `Orbital strikes per Ground Assault ${lvl} → ${lvl + 1}, flagship attack in space +${lvl * TURBO_ATK_PCT}% → +${(lvl + 1) * TURBO_ATK_PCT}%`;
  if (t.id === 'medbay') return `Recovery timers ${timerPct(ship)}% → ${Math.max(36, timerPct(ship) - MEDBAY_PCT)}%, hull patched ${hullRepairPct(ship)}% → ${hullRepairPct({ ...ship, tracks: { ...ship.tracks, medbay: lvl + 1 } })}% a mission`;
  if (t.id === 'shields' && F) return `Flagship armor ${F.armor + lvl * SHIELD_ARMOR} → ${F.armor + (lvl + 1) * SHIELD_ARMOR}`;
  if (t.id === 'pd') return `Point-defense shot ${lvl ? `${Math.floor((PD_ATK * PD_PCT * lvl) / 100)} attack` : 'none'} → ${Math.floor((PD_ATK * PD_PCT * (lvl + 1)) / 100)} attack, once a turn`;
  if (t.id === 'flight' && F) return `Squadrons launched a turn ${F.launch + lvl} → ${F.launch + lvl + 1}`;
  return '';
}

// How many a berth seats on a hull, and which arms there are still people known by name.
function seatsLine(hull) {
  const i = hullIndex(hull), S = BERTH_SEATS, named = ['infantry', 'fighter', 'armor'].filter(a => isNamed(hull, a));
  const walk = [S.at_at[i] ? `${S.at_at[i]} AT-AT` : '', S.walker[i] ? `${S.walker[i]} AT-ST or AT-AP` : '', `${S.tank[i]} tank${S.tank[i] === 1 ? '' : 's'}`].filter(Boolean).join(', or ');
  return `Each berth seats ${S.soldier[i]} soldiers, ${S.tie[i]} TIEs, ${walk}. ${named.length ? `${named.map(a => ARMS[a]).join(', ')}: one person at a time, by name.` : 'Every arm in whole units.'}${named.length < 3 ? ` ${['infantry', 'fighter', 'armor'].filter(a => !named.includes(a)).map(a => ARMS[a]).join(', ')}: whole units, refilled by Reinforce.` : ''}`;
}

// The flagship in a Space Battle (map engine 9): its fighting numbers on this hull with these upgrades.
function flagLine(ship) {
  const F = FLAGSHIP[ship.hull]; if (!F) return '';
  const lv = (k) => ship.tracks[k] | 0, under = (ship.repair | 0) > 0, pct = ship.hullPct ?? 100;
  const hp = Math.min(Math.floor((F.hp * pct) / 100), under ? F.hp >> 1 : F.hp), atk = Math.floor(((under ? F.atk >> 1 : F.atk) * (100 + TURBO_ATK_PCT * lv('turbo'))) / 100);
  return `<p class="small flagstats"><span class="lbl">In space battles</span> ${hp}/${F.hp} hull · ${under ? `<span class="warn">${atk} attack (under repair)</span>` : `${atk} attack`} × ${F.shots} shot${F.shots === 1 ? '' : 's'} · ${F.armor + SHIELD_ARMOR * lv('shields')} armor · ${F.launch + lv('flight')} squadron${F.launch + lv('flight') === 1 ? '' : 's'} launched a turn${lv('pd') ? ' · point defense' : ''}.
    ${pct <= 0 ? '<br><span class="bad">Her hull is gone: she sits out space battles until repairs patch her up.</span>' : under ? '<br><span class="warn">Under repair: half attack and half hull at most until the repairs are done.</span>' : ''}
    <br><span class="dim">She fights every Space Battle you send starfighters to. If her hull reaches 0 she is crippled: the mission is lost, she goes in for repairs and loses some upgrades.</span></p>`;
}

export function renderFlagship(panel, ctx) {
  const s = G.state(), ship = s.ship, hull = HULL_BY_ID[ship.hull], b = berths(ship), next = G.nextHull();
  const maxed = allTracksMaxed(ship);
  const track = (t) => {
    const max = trackMaxOf(ship.hull, t.id), lvl = ship.tracks[t.id], full = lvl >= max, cost = full ? 0 : trackCost(ship.hull, lvl);
    const why = full ? 'At this hull\'s limit' : s.needShipName ? 'Name your ship first' : G.shownMateriel() < cost ? 'Not enough materiel' : '';
    let p = ''; for (let i = 0; i < max; i++) p += `<i class="tp ${i < lvl ? 'on' : ''}"></i>`;
    return `<div class="card track">
      <div class="spread"><h3>${esc(t.name)}</h3><span class="lbl">${lvl}/${max}</span></div>
      <div class="tpips">${p}</div>
      <p class="small dim">${esc(t.desc)}</p>
      <div class="small">${full ? '<span class="good">Fully upgraded for this hull</span>' : `Next: <b>${esc(nextGives(ship, t))}</b>`}</div>
      <div class="spread">${full ? '<span></span>' : `<b class="matc">${credits(cost)} materiel</b>`}<button class="${full ? '' : 'primary'}" data-up="${t.id}" ${why ? 'disabled' : ''}>${why ? esc(why) : 'Upgrade'}</button></div></div>`;
  };
  let nextHtml = '<p class="dim">The Executor is the summit of the Imperial Navy. There is no bigger command.</p>';
  if (next) {
    const ni = G.tier() + 1;
    const units = UNITS.filter(u => u.tier === ni).map(u => esc(u.name));
    const tpls = TEMPLATES.filter(x => x.minTier === ni).map(x => esc(x.name));
    nextHtml = `<h3>${esc(next.name)}</h3><div class="small dim">${esc(next.len)}</div>
      <ul class="plain small">
        <li>Berths from the start: ${Object.entries(baseBerths(next.id)).map(([a, n]) => `${n} ${ARMS[a].toLowerCase()}`).join(', ')}</li>
        <li>${seatsLine(next.id)}</li>
        <li>Task forces of up to ${deployCap({ hull: next.id })} units</li>
        <li>Systems go to level ${next.levels}${tracksOf(next.id).length > tracksOf(ship.hull).length ? `, and it has ${tracksOf(next.id).filter(x => !trackMaxOf(ship.hull, x.id)).map(x => esc(x.name)).join(' and ')}` : ''}</li>
        <li>Bigger, better-paid missions on the board</li>
        ${units.length ? `<li>Unlocks: ${units.join(', ')}</li>` : ''}${tpls.length ? `<li>New mission types: ${tpls.join(', ')}</li>` : ''}
      </ul>`;
  }
  const wrap = el(`<div class="flagship">
    <div class="spread head"><div><div class="kicker">${esc(hull.name)}</div><div class="shipname-big">${esc(ship.name || '— unnamed —')}</div></div></div>
    ${(() => { const bp = blueprintSheet(hull.id, { title: hull.name, length: hull.len, lines: [ship.name ? 'ISD ' + ship.name : '', 'Imperial Navy'] }); return bp ? `<div class="blueprint">${bp}</div>` : ''; })()}
    <div class="summary card"><div class="record">
      <div><b>${b.infantry}</b><span>Soldier berths</span></div><div><b>${b.fighter}</b><span>Starfighter berths</span></div>
      <div><b>${b.armor}</b><span>Vehicle berths</span></div><div><b>${b.hero}</b><span>Hero berths</span></div>
      <div><b>${deployCap(ship)}</b><span>Units per task force</span></div>
      <div><b>${boardSize(ship)}</b><span>Missions on the board</span></div><div><b>${ship.tracks.turbo}</b><span>Orbital strikes</span></div>
      <div><b>${timerPct(ship)}%</b><span>Recovery time</span></div>
      <div><b class="${(ship.hullPct ?? 100) <= 0 ? 'bad' : (ship.hullPct ?? 100) < 100 ? 'warn' : ''}">${ship.hullPct ?? 100}%</b><span>Hull</span></div>
      <div><b class="${ship.repair ? 'warn' : ''}">${ship.repair ? `${ship.repair} mission${ship.repair === 1 ? '' : 's'}` : 'None'}</b><span>Under repair</span></div></div>
      ${flagLine(ship)}</div>
    ${maxed && next ? `<div class="banner red"><b>Every system is at its limit.</b> Sector Command has issued a Proving Action (a Severe mission paying double). It sits in your Special Orders until you win it; win it and you are given the ${esc(next.name)}, which you name.</div>` : ''}
    <div class="grid tracks">${tracksOf(ship.hull).map(track).join('')}</div>
    ${next && !maxed ? '<p class="small dim">Take every system to its limit to earn a Proving Action for the next hull.</p>' : ''}
    ${roomsHtml(s)}
    <section class="card"><label class="small"><input type="checkbox" id="rtopt" ${realtimeOn(s) ? 'checked' : ''}> <b>Real Time Combat (experimental)</b></label>
      <p class="small dim">Your battles are fought on a clock instead of in turns: every unit moves and fires on its own time. Still an autobattle, by the same rules. Battles already fought replay as they were.</p></section>
    <section class="card nexthull"><div class="kicker">Next command</div>${nextHtml}</section>
  </div>`);
  wrap.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => ctx.go(b.dataset.go); });
  wrap.querySelector('#rtopt').onchange = async (e) => { const on = e.target.checked; if (await ctx.run(() => G.act('setOption', { option: 'realtime', value: on }))) toast(`Real Time Combat is ${on ? 'on' : 'off'}.`); ctx.render(); };
  wrap.querySelectorAll('[data-room]').forEach(btn => { btn.onclick = async () => {
    const r = ROOMS.find(x => x.id === btn.dataset.room);
    if (await ctx.run(() => G.act('buildRoom', { room: r.id }))) { toast(`${r.name} is now level ${G.state().rooms[r.id]}.`); ctx.render(); document.getElementById('rooms')?.scrollIntoView({ block: 'start' }); }
  }; });
  wrap.querySelectorAll('[data-up]').forEach(btn => { btn.onclick = async () => {
    const t = TRACKS.find(x => x.id === btn.dataset.up);
    if (!(await ctx.run(() => G.act('upgrade', { track: t.id })))) return;
    toast(`${t.name} upgraded.`);
    // The server deals the Proving Action in upkeep, which runs before an action, not after it: ask again.
    const s2 = G.state();
    if (allTracksMaxed(s2.ship) && G.nextHull() && !s2.cards.some(c => c.kind === 'proving')) await ctx.run(() => G.act('me'));
    ctx.render();
  }; });
  panel.append(wrap);
}
