// Records: the mission log and the Memorial.
import * as G from './state.js';
import { el, esc, credits } from './ui.js';
import { UNIT_BY_ID } from '../data/units.js';
import { HERO_BY_ID } from '../data/heroes.js';
import { VET_NAMES } from '../data/combat.js';
import { factionTag, token, rankName, typeLabel } from './parts.js';
import { DIFF_NAMES } from '../data/economy.js';

const when = (ms) => new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const RES = { win: ['Won', 'good'], loss: ['Lost', 'bad'], withdrawn: ['Withdrawn', 'warn'] };
// A Deep Strike's log entry: planet holds "n of 6 missions"; withdrawn means abandoned.
const RUN_RES = { win: ['Complete', 'good'], loss: ['Lost', 'bad'], withdrawn: ['Abandoned', 'warn'] };
const KIND = { arc: 'story arc', proving: 'Proving Action', special: 'Special Order', attack: 'attack on the flagship' };

export function renderRecords(panel) {
  const s = G.state();
  const log = s.log.map(l => { const isRun = l.kind === 'run', res = (isRun ? RUN_RES : RES)[l.result] || ['?', 'dim']; return `<tr class="${isRun ? 'runlog' : ''}"><td class="small dim">${when(l.at)}</td><td><b>${esc(l.name)}</b>${KIND[l.kind] ? ` <span class="small dim">(${KIND[l.kind]})</span>` : ''}</td>
    <td>${isRun ? `<span class="small">${esc(l.planet)} won</span>` : esc(l.planet)}</td><td>${isRun ? '<span class="small dim">Deep Strike</span>' : factionTag(l.faction)}</td><td class="small">${isRun ? '–' : esc(DIFF_NAMES[l.diff])}</td>
    <td class="${res[1]}">${res[0]}</td><td>${l.credits ? credits(l.credits) + ' cr' : '–'}</td><td>${l.dead ? `<span class="bad">${l.dead}</span>` : '–'}</td></tr>`; }).join('');
  const mem = s.memorial.map(m => {
    const isHero = m.kind === 'hero', isMember = m.kind === 'member', d = isHero ? HERO_BY_ID[m.hero] : UNIT_BY_ID[m.type];
    if (isMember) {
      return `<div class="mem member">${token(d ? d.short : '?', d ? d.arm : 'infantry')}
      <div><b>${esc(m.id)}</b>${m.name ? ` “${esc(m.name)}”` : ''} <span class="small dim">${d ? `${esc(rankName(m.type, m.rank))} · ${esc(typeLabel(m.type))}` : ''}${m.vet ? ` · ${VET_NAMES[m.vet]}` : ''}</span>
      <div class="small">${d && d.arm !== 'infantry' ? 'Lost' : 'Killed in action'}: ${esc(m.mission)}, ${esc(m.planet)}${m.unit ? ` · of ${esc(m.unit)}` : ''} · <span class="dim">${when(m.at)}</span></div></div></div>`;
    }
    return `<div class="mem ${isHero ? 'hero' : ''}">${isHero ? token('HERO', 'hero') : token(d ? d.short : '?', d ? d.arm : 'infantry')}
      <div><b>${esc(m.name)}</b> <span class="small dim">${isHero ? esc(d ? d.title : '') : esc(d ? d.name : '')}${m.vet ? ` · ${VET_NAMES[m.vet]}` : ''}</span>
      <div class="small">${isHero ? 'Killed in action' : 'Destroyed'}: ${esc(m.mission)}, ${esc(m.planet)} · <span class="dim">${when(m.at)}</span></div></div></div>`;
  }).join('');
  panel.append(el(`<div class="records">
    <h2>Mission log</h2>
    ${log ? `<div class="tablewrap"><table class="rep"><tr><th>When</th><th>Mission</th><th>Planet</th><th>Against</th><th>Difficulty</th><th>Result</th><th>Credits</th><th>Lost</th></tr>${log}</table></div>` : '<p class="dim">No missions flown yet.</p>'}
    <h2 class="sect">Memorial</h2>
    <p class="small dim">Soldiers, pilots and crews known by name who fell, units wiped out to the last member, and officers who did not come back.</p>
    <div class="memorial">${mem || '<p class="dim">No names on the wall. Yet.</p>'}</div>
  </div>`));
}
