// Star Destroyer client. The server (fleet-api) owns each Captain's save; this file routes, signs
// in, and hands each screen what it needs. Battles are re-simulated locally for playback.
import * as G from './state.js';
import * as api from './api.js';
import { el, esc, toast, modal, closeModal, timeLeft, credits } from './ui.js';
import { ENGINE_VERSION } from '../data/version.js';
import { HULL_BY_ID } from '../data/hulls.js';
import { renderBridge } from './bridge.js';
import { renderOrders } from './orders.js';
import { renderPlanner, planningRun } from './planner.js';
import { renderBattle, playing, abandonBattle, watchingRun } from './battle-view.js';
import { renderForces } from './forces.js';
import { renderArmory } from './armory.js';
import { renderRequisition, recruitBanner } from './requisition.js';
import { renderFlagship } from './flagship.js';
import { renderRecords } from './records.js';
import { renderCodex } from './codex.js';
import { renderStrike } from './strike.js';
import { renderDefend } from './defense.js';
import { aAn, startForceText } from './parts.js';

export const APP_VERSION = '0.13.0';
document.getElementById('ver').textContent = `Ver. ${APP_VERSION} · engine v${ENGINE_VERSION}`;

const panel = document.getElementById('panel');
const nav = document.getElementById('nav');
const acct = document.getElementById('acct');
const devcr = document.getElementById('devcr');
const ROUTES = ['bridge', 'orders', 'plan', 'battle', 'forces', 'armory', 'requisition', 'flagship', 'strike', 'records', 'codex', 'defend'];
let route = location.hash.slice(1).split('&')[0] || 'bridge';
let authMode = api.isRecoveryLink ? 'recover' : 'signin';
let needsName = false;

function refreshTop() {
  const on = G.signedIn();
  document.getElementById('cr').textContent = credits(G.shownCredits());
  document.getElementById('mat').textContent = credits(G.shownMateriel());
  nav.hidden = !on; document.querySelectorAll('.cr').forEach(e => { e.hidden = !on; });
  devcr.hidden = !(on && api.OFFLINE);
  acct.hidden = !on;
  acct.textContent = on ? `Captain ${G.captain()} · ${api.OFFLINE ? 'Offline' : 'Sign out'}` : '';
}
G.onChange(refreshTop);

export function go(r) { route = r; if (location.hash.slice(1) !== r) location.hash = r; render(); }
window.addEventListener('hashchange', () => { const r = location.hash.slice(1); if (r && r !== route && /^[a-z]+$/.test(r)) { route = r; closeModal(); render(); } });
nav.addEventListener('click', e => { const b = e.target.closest('button[data-go]'); if (b) go(b.dataset.go); });
acct.onclick = async () => {
  if (api.OFFLINE) return;               // offline has no account to leave
  abandonBattle(); await api.signOut(); G.clear(); closeModal(); authMode = 'signin'; render();
};
devcr.onclick = () => run(() => G.act('devCredits', {})).then(r => { if (r) render(); });

// Run a server action; show its error as a toast. Returns the response or null.
export async function run(fn) {
  panel.classList.add('busy');
  try { return await fn(); }
  catch (e) { toast(e.message || 'Something went wrong.'); if (e.status === 401) { G.clear(); render(); } return null; }
  finally { panel.classList.remove('busy'); }
}

const ctx = { go, run, render: () => render(), checkShip: () => checkShip() };

export function render() {
  if (!ROUTES.includes(route)) route = 'bridge';
  // An attack on the flagship (section 13) blocks everything else: every screen but a playback and the Codex goes to it.
  const s0 = G.state();
  if (s0 && s0.attack && !['battle', 'defend', 'codex'].includes(route)) { route = 'defend'; if (location.hash.slice(1) !== route) history.replaceState(null, '', '#defend'); }
  if (route === 'defend' && !(s0 && s0.attack)) route = 'bridge';
  if (route !== 'battle') abandonBattle();
  refreshTop();
  // The planner and the battle belong to Orders, or to Deep Strike when they are a run's.
  const navOn = route === 'plan' ? (planningRun() ? 'strike' : 'orders') : route === 'battle' && watchingRun() ? 'strike' : route === 'defend' ? 'bridge' : route;
  for (const b of document.querySelectorAll('#nav button')) b.classList.toggle('on', b.dataset.go === navOn);
  panel.innerHTML = '';
  if (!G.signedIn()) {
    if (route === 'codex') { panel.append(el('<p class="small"><a href="#bridge">← Back to sign in</a></p>')); return renderCodex(panel); }
    return needsName ? commissionScreen() : api.OFFLINE ? start() : authScreen();
  }
  const screens = { defend: renderDefend, bridge: renderBridge, orders: renderOrders, plan: renderPlanner, battle: renderBattle, forces: renderForces, armory: renderArmory, requisition: renderRequisition, flagship: renderFlagship, strike: renderStrike, records: renderRecords, codex: renderCodex };
  screens[route](panel, ctx);
  if (route !== 'battle') {
    // A recruit waiting for a seat blocks other requisitions and every launch: offer the choice everywhere.
    const rb = recruitBanner(ctx); if (rb) panel.prepend(rb);
    checkShip();
  }
}

// A promotion leaves the new flagship nameless; nothing else works until it has a name.
function checkShip() {
  const s = G.state();
  if (!s || !s.needShipName || document.querySelector('#modal .shipname')) return;
  const hull = HULL_BY_ID[s.ship.hull];
  const box = el(`<div class="box shipname"><div class="kicker">Orders from Sector Command</div>
    <h2>You have been given command of ${esc(aAn(hull.name))}</h2>
    <p class="dim">${esc(hull.len)}. Your crew, your forces and your officers transfer with you. Every ship you command gets its own name.</p>
    <form><label>Ship name<input id="sn" maxlength="28" minlength="2" required placeholder="e.g. Relentless" autocomplete="off"></label>
    <button class="primary" style="margin-top:12px;width:100%">Take command</button><div class="small bad" id="snerr" style="margin-top:8px"></div></form></div>`);
  box.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    try { await G.act('nameShip', { name: box.querySelector('#sn').value }); closeModal(); toast(`The ${G.state().ship.name} is yours, Captain.`); if (!playing()) render(); }
    catch (er) { box.querySelector('#snerr').textContent = er.message; }
  };
  modal(box, true);
  box.querySelector('#sn').focus();
}

// Recovery timers and the board countdown tick visibly; when one runs out the server applies it on
// the next refresh. Never re-render under an open modal or a running playback. A countdown marked
// data-rerender (a retired ship's refit) redraws the screen when it runs out.
setInterval(async () => {
  let due = false;
  for (const n of document.querySelectorAll('[data-until]')) { n.textContent = timeLeft(+n.dataset.until, G.now()); if (n.hasAttribute('data-rerender') && +n.dataset.until <= G.now()) due = true; }
  if (!G.signedIn() || playing() || !document.getElementById('modal').hidden) return;
  if (due) { render(); return; }
  if (await G.refreshIfDue() && !playing() && document.getElementById('modal').hidden) render();
}, 1000);

// ---------- Auth ----------
function authScreen() {
  const recovering = authMode === 'recover';
  if (!recovering) panel.append(el(`<div class="landing"><div class="landing-title">STAR <span>DESTROYER</span></div><div class="landing-sub">Take command of an Imperial warship. Raider to Executor, one mission at a time.</div></div>`));
  const wrap = el(`<div class="auth card">
    <h2>${recovering ? 'Set a new password' : authMode === 'signup' ? 'Create account' : authMode === 'forgot' ? 'Reset password' : 'Sign in'}</h2>
    <p class="dim">${recovering ? 'Choose a new password for your account.' : 'Command soldiers, starfighters and walkers, take missions across the sector, and earn a bigger ship. Your career is saved online.'}</p>
    ${api.authLinkError ? `<div class="bad small">${esc(api.authLinkError)}</div>` : ''}
    <form id="authf">
      ${recovering ? '' : '<label>Email<input type="email" id="em" autocomplete="email" required></label>'}
      ${authMode === 'forgot' ? '' : `<label>${recovering ? 'New password' : 'Password'}<input type="password" id="pw" minlength="6" autocomplete="${authMode === 'signin' ? 'current-password' : 'new-password'}" required>${authMode === 'signup' || recovering ? '<span class="small dim">At least 6 characters.</span>' : ''}</label>`}
      <button class="primary" style="margin-top:12px;width:100%">${({ signin: 'Sign in', signup: 'Create account', forgot: 'Send reset email', recover: 'Save password' })[authMode]}</button>
      <div class="small" id="aerr" style="margin-top:8px"></div>
    </form>
    ${recovering ? '' : `<div class="spread small" style="margin-top:10px">
      <a href="#" data-mode="${authMode === 'signin' ? 'signup' : 'signin'}">${authMode === 'signin' ? 'New here? Create an account' : 'Have an account? Sign in'}</a>
      ${authMode === 'signin' ? '<a href="#" data-mode="forgot">Forgot password</a>' : ''}</div>`}
    <p class="small dim" style="margin-top:16px">Want to read the rules first? <a href="#codex">Open the Codex</a>.</p>
  </div>`);
  wrap.onclick = (e) => { const m = e.target.closest('[data-mode]'); if (m) { e.preventDefault(); authMode = m.dataset.mode; render(); } };
  wrap.querySelector('#authf').onsubmit = async (e) => {
    e.preventDefault();
    const em = wrap.querySelector('#em')?.value.trim(), pw = wrap.querySelector('#pw')?.value, err = wrap.querySelector('#aerr');
    err.className = 'small bad'; err.textContent = '';
    let r;
    if (authMode === 'signin') r = await api.signIn(em, pw);
    else if (authMode === 'signup') r = await api.signUp(em, pw);
    else if (authMode === 'forgot') { r = await api.resetPassword(em); if (!r.error) { err.className = 'small good'; err.textContent = 'Check your email for a reset link.'; return; } }
    else r = await api.sb.auth.updateUser({ password: pw });
    if (r.error) {
      // Accounts are shared with our other games on the same server, so "already registered" is common: say what to do.
      err.textContent = authMode === 'signup' && /already (registered|exists)/i.test(r.error.message)
        ? 'That email already has an account (it may be from one of our other games). Sign in with that password, or use Forgot password.'
        : r.error.message;
      return;
    }
    if (authMode === 'signup' && !r.data.session) { err.className = 'small good'; err.textContent = 'Check your email to confirm your account, then sign in.'; return; }
    authMode = 'signin';
    await start();
  };
  panel.append(wrap);
}

// New Captain: a name for you and one for the Raider you start in.
function commissionScreen() {
  const wrap = el(`<div class="auth card commission"><div class="kicker">Imperial Navy · Commission</div><h2>Take command</h2>
    <p class="dim">Sector Command has given you a Raider-class corvette, ${esc(startForceText())}. Earn the rest.</p>
    <form id="nf">
      <label>Captain name<input id="cn" maxlength="20" minlength="2" required placeholder="Captain name" autocomplete="off"><span class="small dim">2–20 characters. Other players will see it.</span></label>
      <label>Name your Raider<input id="shn" maxlength="28" minlength="2" required placeholder="e.g. Relentless" autocomplete="off"><span class="small dim">2–28 characters. Each ship you command gets its own name.</span></label>
      <button class="primary" style="margin-top:12px;width:100%">Commission the ship</button><div class="small bad" id="nerr" style="margin-top:8px"></div>
    </form>
    ${api.OFFLINE ? '' : '<a href="#" id="so" class="small">Sign out</a>'}</div>`);
  wrap.querySelector('#nf').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await G.register(wrap.querySelector('#cn').value.trim(), wrap.querySelector('#shn').value);
      needsName = false; toast(`Welcome aboard the ${G.state().ship.name}, Captain.`); go('bridge');
    } catch (er) { wrap.querySelector('#nerr').textContent = er.message; }
  };
  wrap.querySelector('#so')?.addEventListener('click', async (e) => { e.preventDefault(); await api.signOut(); needsName = false; render(); });
  panel.append(wrap);
}

let starting = false;
async function start() {
  if (starting) return;
  if (!(await api.session())) { render(); return; }
  starting = true;
  panel.innerHTML = '<div class="dim loading">Contacting Sector Command…</div>';
  try { needsName = (await G.boot()) === 'name'; }
  catch (e) { panel.innerHTML = ''; panel.append(el(`<div class="card bad">Couldn't reach the server: ${esc(e.message)} <button id="retry">Retry</button></div>`)); panel.querySelector('#retry').onclick = start; return; }
  finally { starting = false; }
  render();
}
if (!api.OFFLINE) api.sb.auth.onAuthStateChange((evt) => { if (evt === 'PASSWORD_RECOVERY') { authMode = 'recover'; G.clear(); render(); } });

start();
