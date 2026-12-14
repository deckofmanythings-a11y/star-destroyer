// The deterministic lane-clash engine. simulate(input) -> { result, stages, units, events, hash }.
// Runs unchanged in the browser, in Node (tests) and in the fleet-api Edge Function. No Math.random,
// no Date, no floats that can differ between JS engines: integers and the seeded rng only.
//
// input = {
//   engineVersion, seed,
//   stages: [{ theater, enemies: [{ type, vet }] }],
//   env,                        the planet's environment (data/missions.js); infantry without the kit for it are penalized
//   force:  [{ uid, type, name, alive, vet, gear: [item...], hero: { id, lvl, gear } | null }   a unit, optionally led by a hero
//          | { uid, solo: heroId, name, alive: 1, vet: lvl, gear: [item...] }],                 a hero going alone
//   gear = item instances (data/gear.js). A leader's own gear only matters for their survival (aftermath).
//   ship: { turbo, survival },  orbital strikes per Ground Assault; survival = points off every permanent-loss roll (aftermath)
//   retreat: 'never' | 'heavy' | 'cautious',
//   orders: { doctrine, fire, orbital, support }   optional battle orders (data/orders.js); absent = the defaults
//   force[i].from   optional: the unit is held back and first fights in this stage (index)
//   force[i].size   optional (0.9.0): seats in the unit's berth on this hull; absent = the type's own size (as of the engine
//                   version: data/units.js unitDefAt)
//   force[i].lead   optional (0.9.0): rank (1 or 2) of a named unit's ranking member, for the leader bonus
//   force[i].members optional (0.9.0): designations of a named unit's members who went (aftermath only)
// }
// The force order is the lane order: the first units that fit a theater take the lanes, the rest
// are reserves that step in when a lane empties.
//
// events (for playback):
//   { t:'stage', i, theater, p:[force index...], e:[{ type, vet, alive }], pen:[force index...] }   pen = fighting without the right environment kit
//   { t:'in', s:'p'|'e', u, lane }                    a unit takes a lane (u = force index, or enemy index in this stage)
//   { t:'sup', k:'air'|'orb'|'strafe'|'close', u, to, dmg, down, alive }   opening support fire; air/orb hit enemy `to`, strafe/close hit our `to`
//   { t:'round', n }
//   { t:'atk', s, u, to, dmg, down, alive }           side s's unit u hits the other side's unit `to`; alive = target members left
//   { t:'withdraw' } | { t:'stall' }
//   { t:'stageEnd', i, r:'won'|'lost'|'withdrawn' }
//   { t:'end', result:'win'|'loss'|'withdrawn' }
import { createRng, fnv1a } from './rng.js';
import { unitDefAt } from '../data/units.js';
import { ENEMY_BY_ID } from '../data/enemies.js';
import { HERO_BY_ID, heroUnitDef, HERO_AURA_PER_LVL, HERO_SOLO_PER_LVL } from '../data/heroes.js';
import { THEATERS, MAX_ROUNDS, VET_ATK, VET_ARMOR, RETREAT, AIR_SUPPORT_PCT, ORBITAL_ATK, STRAFE_ATK, efficacy, ENV_PENALTY_PCT, ENV_ARMS, ENV_THEATERS, LEAD_ATK, LEAD_ARMOR } from '../data/combat.js';
import { gearMods } from '../data/gear.js';
import { DOCTRINE_BY_ID, FIRE_BY_ID, ORBITAL_BY_ID, SUPPORT_BY_ID, DANGER_CLOSE_ATK } from '../data/orders.js';

// v = the input's engineVersion: a unit fights with the numbers of the engine it was recorded on (data/units.js UNIT_V9).
export function playerUnit(f, idx, v) {
  let def, atkPct = 100, armorAdd = 0;
  if (f.solo) {
    def = heroUnitDef(HERO_BY_ID[f.solo]);
    atkPct = 100 + HERO_SOLO_PER_LVL * (f.vet || 0);
  } else {
    def = unitDefAt(f.type, v);
    // A berth's size is set by the hull (0.9.0); the slack scales with it. Absent, the type's own size.
    if (f.size > 0 && f.size !== def.size) def = { ...def, size: f.size | 0, slack: Math.floor((def.slack * f.size) / def.size) };
    const lead = Math.max(0, Math.min(LEAD_ATK.length - 1, f.lead | 0));    // a named unit's ranking member
    atkPct = 100 + VET_ATK * (f.vet || 0) + LEAD_ATK[lead];
    armorAdd = VET_ARMOR * (f.vet || 0) + LEAD_ARMOR[lead];
    if (f.hero) {
      const h = HERO_BY_ID[f.hero.id];
      atkPct = Math.floor((atkPct * (100 + h.aura.atk + HERO_AURA_PER_LVL * (f.hero.lvl || 0))) / 100);
      armorAdd += h.aura.armor;
    }
  }
  // Gear: a private copy of the definition with the kit's numbers folded in.
  const m = gearMods(f.gear);
  atkPct = Math.floor((atkPct * (100 + m.atkPct)) / 100);
  armorAdd += m.armor;
  const vs = { ...(def.vs || {}) };
  for (const arm of Object.keys(m.vs).sort()) vs[arm] = (vs[arm] || 100) + m.vs[arm];
  def = { ...def, vs, mhp: Math.max(1, Math.floor((def.mhp * (100 + m.hpPct)) / 100)), spd: Math.max(0, def.spd + m.spd), support: (def.support || AIR_SUPPORT_PCT) + m.support };
  const alive = Math.max(0, Math.min(def.size, f.alive | 0));
  return { side: 'p', idx, def, alive, start: alive, dmg: 0, atkPct, armorAdd, envs: m.envs, pen: 100 };
}
export function enemyUnit(e, idx) {
  const def = ENEMY_BY_ID[e.type], vet = e.vet || 0;
  return { side: 'e', idx, def, alive: def.size, start: def.size, dmg: 0, atkPct: 100 + VET_ATK * vet, armorAdd: VET_ARMOR * vet };
}
export const hpLeft = (u) => (u.alive <= 0 ? 0 : u.alive * u.def.mhp - u.dmg);

export function simulate(input) {
  const rng = createRng(input.seed);
  const ev = [];
  const force = input.force.map((f, i) => playerUnit(f, i, input.engineVersion));
  // Battle orders. With none given every number below is neutral and the battle runs exactly as before.
  const ord = input.orders || {};
  const doc = DOCTRINE_BY_ID[ord.doctrine] || {}, fire = FIRE_BY_ID[ord.fire] || { id: 'line' }, plan = ORBITAL_BY_ID[ord.orbital] || { id: 'spread' }, sup = SUPPORT_BY_ID[ord.support] || {};
  const ordAtk = (100 + (doc.atkPct || 0)) * (100 + (fire.atkPct || 0)) * (100 + (sup.atkPct || 0));
  force.forEach((u, i) => {
    u.from = Math.max(0, input.force[i].from | 0);
    if (ordAtk !== 1000000) u.atkPct = Math.floor((u.atkPct * ordAtk) / 1000000);
    u.armorAdd += doc.armor || 0;
    if (sup.spd) u.def = { ...u.def, spd: u.def.spd + sup.spd };
  });
  const turbo = Math.max(0, (input.ship && input.ship.turbo) | 0);
  const retreatPct = (RETREAT[input.retreat] || RETREAT.never).pct;
  const env = input.env || 'temperate';

  // Damage of one hit. pct scales it (support strikes).
  const hit = (atk, atkPct, effPct, vsPct, pct, t) => {
    const rnd = 85 + rng.int(31);
    const raw = Math.floor((atk * atkPct * effPct * vsPct * rnd * pct) / 1e10);
    return Math.max(1, Math.floor((raw * 100) / (100 + t.def.armor + t.armorAdd)));
  };
  const strike = (a, t, pct = 100) =>
    hit(a.def.atk, a.atkPct, efficacy(a.alive, a.def.size, a.def.slack), (a.def.vs && a.def.vs[t.def.arm]) || 100, Math.floor((pct * (a.pen || 100)) / 100), t);
  // Apply damage; returns members put out of action.
  const wound = (t, d) => {
    let down = 0;
    t.dmg += d;
    while (t.alive > 0 && t.dmg >= t.def.mhp) { t.alive--; t.dmg -= t.def.mhp; down++; }
    if (t.alive <= 0) t.dmg = 0;
    return down;
  };

  function runStage(st, i, space) {
    const th = THEATERS[st.theater];
    const mine = force.filter(u => th.arms.includes(u.def.arm) && u.alive > 0 && u.from <= i);
    const foes = st.enemies.map(enemyUnit);
    const hostile = env !== 'temperate' && ENV_THEATERS.includes(st.theater);
    for (const u of force) u.pen = hostile && ENV_ARMS.includes(u.def.arm) && !u.envs.includes(env) ? ENV_PENALTY_PCT : 100;
    ev.push({ t: 'stage', i, theater: st.theater, p: mine.map(u => u.idx), e: foes.map(u => ({ type: u.def.id, vet: (u.atkPct - 100) / VET_ATK, alive: u.alive })), pen: mine.filter(u => u.pen < 100).map(u => u.idx) });
    if (!mine.length) return 'lost';
    const startHp = mine.reduce((n, u) => n + u.start * u.def.mhp, 0);
    const anyAlive = (list) => list.some(u => u.alive > 0);
    const pickAlive = (list) => { const a = list.filter(u => u.alive > 0); return a.length ? a[rng.int(a.length)] : null; };

    // Opening support, decided by the space battle.
    if (st.theater === 'ground') {
      if (space === 'won') {
        for (const f of force) {
          if (f.def.arm !== 'fighter' || f.alive <= 0) continue;
          const t = pickAlive(foes); if (!t) break;
          const d = strike(f, t, f.def.support), down = wound(t, d);
          ev.push({ t: 'sup', k: 'air', u: f.idx, to: t.idx, dmg: d, down, alive: t.alive });
        }
      }
      if (space !== 'lost') {
        for (let n = 0; n < turbo; n++) {
          let t;
          if (plan.id === 'concentrate') { t = null; for (const f of foes) if (f.alive > 0 && (!t || hpLeft(f) > hpLeft(t))) t = f; }
          else t = pickAlive(foes);
          if (!t) break;
          const d = hit(ORBITAL_ATK, 100, 100, 100, plan.dmgPct || 100, t), down = wound(t, d);
          ev.push({ t: 'sup', k: 'orb', u: -1, to: t.idx, dmg: d, down, alive: t.alive });
          if (plan.id === 'danger') {
            const own = pickAlive(mine);
            if (own) { const d2 = hit(DANGER_CLOSE_ATK, 100, 100, 100, 100, own), down2 = wound(own, d2); ev.push({ t: 'sup', k: 'close', u: -1, to: own.idx, dmg: d2, down: down2, alive: own.alive }); }
          }
        }
      } else {
        for (const t of mine) {
          if (t.alive <= 0) continue;
          const d = hit(STRAFE_ATK, 100, 100, 100, 100, t), down = wound(t, d);
          ev.push({ t: 'sup', k: 'strafe', u: -1, to: t.idx, dmg: d, down, alive: t.alive });
        }
      }
    }

    const sides = { p: { line: new Array(th.width).fill(null), queue: mine.slice() }, e: { line: new Array(th.width).fill(null), queue: foes.slice() } };
    const fill = (s) => {
      const sd = sides[s];
      for (let lane = 0; lane < th.width; lane++) {
        if (sd.line[lane] && sd.line[lane].alive > 0) continue;
        sd.line[lane] = null;
        while (sd.queue.length) {
          const u = sd.queue.shift();
          if (u.alive > 0) { sd.line[lane] = u; ev.push({ t: 'in', s, u: u.idx, lane }); break; }
        }
      }
    };
    // The unit opposite, else the nearest occupied lane (lower lane first on a tie).
    const target = (s, lane) => {
      const line = sides[s === 'p' ? 'e' : 'p'].line;
      if (s === 'p' && fire.id !== 'line') {                 // fire orders: the whole force picks the same enemy
        let best = null, score = 0;
        for (const u of line) {
          if (!u || u.alive <= 0) continue;
          const v = fire.id === 'focus' ? -hpLeft(u) : u.def.atk * u.atkPct * efficacy(u.alive, u.def.size, u.def.slack);
          if (!best || v > score) { best = u; score = v; }
        }
        return best;
      }
      for (let d = 0; d < th.width; d++) {
        const a = line[lane - d]; if (a && a.alive > 0) return a;
        const b = line[lane + d]; if (b && b.alive > 0) return b;
      }
      return null;
    };

    for (let round = 1; round <= MAX_ROUNDS; round++) {
      fill('p'); fill('e');
      ev.push({ t: 'round', n: round });
      const order = [];
      for (const s of ['p', 'e']) sides[s].line.forEach((u, lane) => { if (u && u.alive > 0) order.push({ u, s, lane, init: u.def.spd * 10 + rng.int(10) }); });
      order.sort((a, b) => b.init - a.init || (a.s === b.s ? a.lane - b.lane : a.s === 'p' ? -1 : 1));
      for (const o of order) {
        if (o.u.alive <= 0) continue;
        const t = target(o.s, o.lane); if (!t) continue;
        const d = strike(o.u, t), down = wound(t, d);
        ev.push({ t: 'atk', s: o.s, u: o.u.idx, to: t.idx, dmg: d, down, alive: t.alive });
      }
      if (!anyAlive(foes)) return 'won';
      if (!anyAlive(mine)) return 'lost';
      if (retreatPct > 0 && mine.reduce((n, u) => n + hpLeft(u), 0) * 100 < startHp * retreatPct) { ev.push({ t: 'withdraw' }); return 'withdrawn'; }
    }
    ev.push({ t: 'stall' });
    return 'lost';
  }

  let space = 'none', result = 'win';
  const stages = [];
  const last = input.stages.length - 1;
  for (let i = 0; i <= last; i++) {
    const st = input.stages[i];
    const r = runStage(st, i, space);
    ev.push({ t: 'stageEnd', i, r });
    stages.push({ theater: st.theater, result: r });
    if (r === 'withdrawn') { result = 'withdrawn'; break; }
    if (st.theater === 'space' && i < last) { space = r; continue; }   // a lost sky is a penalty, not the end
    if (r === 'lost') { result = 'loss'; break; }
  }
  ev.push({ t: 'end', result });

  const units = force.map((u, i) => ({
    uid: input.force[i].uid, start: u.start, alive: u.alive, lost: u.start - u.alive,
    hurt: u.alive > 0 && u.dmg * 2 >= u.def.mhp ? 1 : 0,     // one more member is badly hit: out of action, but not lost
  }));
  const hash = fnv1a(JSON.stringify(ev) + '|' + JSON.stringify(units));
  return { result, space, stages, units, events: ev, hash };
}
