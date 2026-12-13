// After the battle: who is gone for good, who is only out of action. Deterministic from the
// mission seed (its own rng stream), so the browser can show exactly what the server decided.
//
// aftermath(input, battle) -> {
//   units:  [{ uid, dead, out, hit?, wiped? }] per force entry: members lost for good / returning after a timer
//           wiped (0.12.0): true when nobody who went was standing at the end; each member then rolled WIPED_DEATH_PCT
//           hit (named units only, 0.9.0): [{ id, dead }] which members were hit, by designation; dead false = wounded
//   heroes: [{ id, uid, fate:'ok'|'wounded'|'kia' }]   leaders (uid = the unit they led) and solo heroes (uid = their own)
// }
import { createRng } from './rng.js';
import { UNIT_BY_ID } from '../data/units.js';
import { DEATH_PCT, WIPED_DEATH_PCT, LEADER_HIT_CAP, LEADER_DEATH_PCT, MIN_DEATH_PCT } from '../data/combat.js';
import { gearMods } from '../data/gear.js';

// Survival gear lowers the chance that someone put out of action is lost for good.
// input.ship.survival does the same for the whole force (the Bacta Ward; negative in Deep Strike, where more die).
const deathPct = (pct, gear, ship) => Math.min(95, Math.max(MIN_DEATH_PCT, pct - gearMods(gear).survival - ((ship && ship.survival) | 0)));

export function aftermath(input, battle) {
  const rng = createRng((input.seed ^ 0x5eed1e55) >>> 0);
  const won = battle.result === 'win';
  const col = won ? 0 : 1;
  const units = [], heroes = [];
  input.force.forEach((f, i) => {
    const b = battle.units[i];
    if (f.solo) {
      let fate = 'ok';
      if (b.lost > 0) fate = rng.roll(deathPct(DEATH_PCT.hero[col], f.gear, input.ship)) ? 'kia' : 'wounded';
      else if (b.hurt) fate = 'wounded';
      heroes.push({ id: f.solo, uid: f.uid, fate });
      units.push({ uid: f.uid, dead: 0, out: 0 });
      return;
    }
    const arm = UNIT_BY_ID[f.type].arm;
    let dead = 0, out = b.hurt;
    // Wiped out (0.12.0): nobody who went is standing at the end, so few of the fallen are recovered (WIPED_DEATH_PCT).
    const wipedOut = b.lost > 0 && b.alive <= 0;
    const pct = deathPct((wipedOut ? WIPED_DEATH_PCT : DEATH_PCT[arm])[col], f.gear, input.ship);
    if (Array.isArray(f.members)) {
      // A unit of named members: pick who was hit among those who went, then roll each as usual.
      const pool = f.members.map(String), hit = [];
      out = 0;
      for (let n = 0; n < b.lost && pool.length; n++) { const id = pool.splice(rng.int(pool.length), 1)[0], d = rng.roll(pct); hit.push({ id, dead: d }); if (d) dead++; else out++; }
      if (b.hurt && pool.length) { hit.push({ id: pool.splice(rng.int(pool.length), 1)[0], dead: false }); out++; }
      units.push(wipedOut ? { uid: f.uid, dead, out, hit, wiped: true } : { uid: f.uid, dead, out, hit });
    } else {
      for (let n = 0; n < b.lost; n++) { if (rng.roll(pct)) dead++; else out++; }
      units.push(wipedOut ? { uid: f.uid, dead, out, wiped: true } : { uid: f.uid, dead, out });
    }
    if (f.hero) {
      let fate = 'ok';
      const wiped = b.alive <= 0;
      const hitPct = wiped ? 100 : Math.min(LEADER_HIT_CAP, b.start ? Math.floor((b.lost * 100) / b.start) : 0);
      if (b.lost > 0 && rng.roll(hitPct)) fate = rng.roll(deathPct(LEADER_DEATH_PCT[wiped ? 2 : col], f.hero.gear, input.ship)) ? 'kia' : 'wounded';
      heroes.push({ id: f.hero.id, uid: f.uid, fate });
    }
  });
  return { units, heroes };
}
