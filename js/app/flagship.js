// Flagship: the six upgrade tracks, what they give, the special rooms (Deep Strike), and what the
// next hull brings.
import * as G from './state.js';
import { el, esc, credits, toast } from './ui.js';
import { HULL_BY_ID, TRACKS, trackCost, berths, boardSize, timerPct, allTracksMaxed, MEDBAY_PCT } from '../data/hulls.js';
import { UNITS } from '../data/units.js';
import { TEMPLATES } from '../data/missions.js';
import { ARMS } from '../data/combat.js';
import { blueprintSheet } from './art.js';
import { ROOMS, ROOM_MAX, ROOM_COST, roomBonus } from '../data/run.js';
import { roomCost } from '../game/rules.js';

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
      <p class="small dim">Built with Prototype Schematics, which only Deep Strike gives. Unlike the six systems, rooms are kept when you move to a new hull. Levels cost ${ROOM_COST.join(', ')} schematics.</p></div>
      <div class="schem"><span class="lbl">Schematics</span> <b>${have}</b> <button data-go="strike">Deep Strike</button></div></div>
    <div class="grid tracks">${ROOMS.map(room).join('')}</div></section>`;
}

// What one more level of a track does, in words, from the current ship.
function nextGives(ship, t) {
  const b = berths(ship), lvl = ship.tracks[t.id];
  if (t.cap) return `${ARMS[t.cap]} berths ${b[t.cap]} → ${b[t.cap] + 1}`;
  if (t.id === 'bridge') return `Missions on the board ${boardSize(ship)} → ${Math.min(9, boardSize(ship) + 1)}${(lvl + 1) % 2 === 0 ? `, hero berths ${b.hero} → ${b.hero + 1}` : ''}`;
  if (t.id === 'turbo') return `Orbital strikes per Ground Assault ${lvl} → ${lvl + 1}`;
  if (t.id === 'medbay') return `Recovery timers ${timerPct(ship)}% → ${Math.max(36, timerPct(ship) - MEDBAY_PCT)}%`;
  return '';
}

export function renderFlagship(panel, ctx) {
  const s = G.state(), ship = s.ship, hull = HULL_BY_ID[ship.hull], b = berths(ship), next = G.nextHull();
  const maxed = allTracksMaxed(ship);
  const track = (t) => {
    const lvl = ship.tracks[t.id], full = lvl >= hull.trackMax, cost = full ? 0 : trackCost(ship.hull, lvl);
    const why = full ? 'At this hull\'s limit' : s.needShipName ? 'Name your ship first' : G.shownMateriel() < cost ? 'Not enough materiel' : '';
    let p = ''; for (let i = 0; i < hull.trackMax; i++) p += `<i class="tp ${i < lvl ? 'on' : ''}"></i>`;
    return `<div class="card track">
      <div class="spread"><h3>${esc(t.name)}</h3><span class="lbl">${lvl}/${hull.trackMax}</span></div>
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
        <li>Berths from the start: ${Object.entries(next.base).map(([a, n]) => `${n} ${ARMS[a].toLowerCase()}`).join(', ')}</li>
        <li>Upgrade tracks go to level ${next.trackMax}</li>
        <li>Bigger, better-paid missions on the board</li>
        ${units.length ? `<li>Unlocks: ${units.join(', ')}</li>` : ''}${tpls.length ? `<li>New mission types: ${tpls.join(', ')}</li>` : ''}
      </ul>`;
  }
  const wrap = el(`<div class="flagship">
    <div class="spread head"><div><div class="kicker">${esc(hull.name)}</div><div class="shipname-big">${esc(ship.name || '— unnamed —')}</div></div></div>
    ${(() => { const bp = blueprintSheet(hull.id, { title: hull.name, length: hull.len, lines: [ship.name ? 'ISD ' + ship.name : '', 'Imperial Navy'] }); return bp ? `<div class="blueprint">${bp}</div>` : ''; })()}
    <div class="summary card"><div class="record">
      <div><b>${b.infantry}</b><span>Platoon berths</span></div><div><b>${b.fighter}</b><span>Squadron berths</span></div>
      <div><b>${b.armor}</b><span>Armor berths</span></div><div><b>${b.hero}</b><span>Hero berths</span></div>
      <div><b>${boardSize(ship)}</b><span>Missions on the board</span></div><div><b>${ship.tracks.turbo}</b><span>Orbital strikes</span></div>
      <div><b>${timerPct(ship)}%</b><span>Recovery time</span></div></div></div>
    ${maxed && next ? `<div class="banner red"><b>Every system is at its limit.</b> Sector Command has issued a Proving Action (a Severe mission paying double). It sits in your Special Orders until you win it; win it and you are given the ${esc(next.name)}, which you name.</div>` : ''}
    <div class="grid tracks">${TRACKS.map(track).join('')}</div>
    ${next && !maxed ? '<p class="small dim">Max all six tracks to earn a Proving Action for the next hull.</p>' : ''}
    ${roomsHtml(s)}
    <section class="card nexthull"><div class="kicker">Next command</div>${nextHtml}</section>
  </div>`);
  wrap.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => ctx.go(b.dataset.go); });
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
