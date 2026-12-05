// After the battle: who is gone for good, who is only out of action. Deterministic from the
// mission seed (its own rng stream), so the browser can show exactly what the server decided.
//
// aftermath(input, battle) -> {
//   units:  [{ uid, dead, out }]              per force entry: members lost for good / returning after a timer
//   heroes: [{ id, uid, fate:'ok'|'wounded'|'kia' }]   leaders (uid = the unit they led) and solo heroes (uid = their own)
// }
import { createRng } from './rng.js';
import { UNIT_BY_ID } from '../data/units.js';
import { DEATH_PCT, LEADER_HIT_CAP, LEADER_DEATH_PCT } from '../data/combat.js';

export function aftermath(input, battle) {
  const rng = createRng((input.seed ^ 0x5eed1e55) >>> 0);
  const won = battle.result === 'win';
  const col = won ? 0 : 1;
  const units = [], heroes = [];
  input.force.forEach((f, i) => {
    const b = battle.units[i];
    if (f.solo) {
      let fate = 'ok';
      if (b.lost > 0) fate = rng.roll(DEATH_PCT.hero[col]) ? 'kia' : 'wounded';
      else if (b.hurt) fate = 'wounded';
      heroes.push({ id: f.solo, uid: f.uid, fate });
      units.push({ uid: f.uid, dead: 0, out: 0 });
      return;
    }
    const arm = UNIT_BY_ID[f.type].arm;
    let dead = 0, out = b.hurt;
    for (let n = 0; n < b.lost; n++) { if (rng.roll(DEATH_PCT[arm][col])) dead++; else out++; }
    units.push({ uid: f.uid, dead, out });
    if (f.hero) {
      let fate = 'ok';
      const wiped = b.alive <= 0;
      const hitPct = wiped ? 100 : Math.min(LEADER_HIT_CAP, b.start ? Math.floor((b.lost * 100) / b.start) : 0);
      if (b.lost > 0 && rng.roll(hitPct)) fate = rng.roll(LEADER_DEATH_PCT[wiped ? 2 : col]) ? 'kia' : 'wounded';
      heroes.push({ id: f.hero.id, uid: f.uid, fate });
    }
  });
  return { units, heroes };
}
