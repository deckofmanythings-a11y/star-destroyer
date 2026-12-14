// Client view of the player's save. The server (fleet-api) owns the save; every change is an API
// call that returns the updated save. Read-only helpers come from the shared rules module.
import * as R from '../game/rules.js';
import * as api from './api.js';
import { toast } from './ui.js';

let S = null, NAME = '', SKEW = 0;
const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
const notify = () => { for (const fn of listeners) fn(S); };

export const state = () => S;
export const captain = () => NAME;
export const signedIn = () => !!S;
// Server time: every timer in the save is in server milliseconds.
export const now = () => Date.now() + SKEW;

export function setFrom(r) {
  if (r.now) SKEW = r.now - Date.now();
  if (r.save) S = r.save;
  if (r.name) NAME = r.name;
  for (const n of r.notes || []) toast(n);
  notify();
}
export function clear() { S = null; NAME = ''; notify(); }

// Returns 'name' if this account still needs a Captain profile.
export async function boot() {
  const r = await api.call('me');
  if (r.needsName) return 'name';
  setFrom(r); return 'ok';
}
export async function register(captainName, shipName) { const r = await api.call('register', { captain: captainName, ship: shipName }); setFrom(r); return r; }
// Run a server action and take the save it returns. Resolves to the whole response.
export async function act(action, payload = {}) { const r = await api.call(action, payload); setFrom(r); return r; }

// Refresh from the server when a recovery timer or the mission board is due (the server applies upkeep).
let refreshing = false, lastRefresh = 0;
export async function refreshIfDue() {
  // While the flagship is under attack (section 13) nothing heals, so the server's timers stay put: no point asking.
  if (!S || S.attack || refreshing || Date.now() - lastRefresh < 5000) return false;
  const t = now();
  // A whole unit's returns are applied by the server; a named member is simply fit once woundedUntil passes.
  const due = t >= S.board.until || S.units.some(u => u.out && u.out.some(x => x <= t));
  if (!due) return false;
  refreshing = true; lastRefresh = Date.now();
  try { await act('me'); return true; } catch { return false; } finally { refreshing = false; }
}

// Credits won by a mission are hidden from the top bar until its playback ends (no spoilers).
let held = 0, heldMat = 0;
export const shownCredits = () => (S ? S.credits - held : 0);
export const shownMateriel = () => (S ? (S.materiel || 0) - heldMat : 0);
export function holdCredits(n, materiel = 0) { held = n; heldMat = materiel; notify(); }

// ---------- Read-only helpers ----------
export const unitById = (uid) => R.unitById(S, uid);
export const heroByUid = (uid) => R.heroByUid(S, uid);
export const active = (u) => R.active(u, now());
export const leaderOf = (uid) => R.leaderOf(S, uid);
export const tier = () => R.tier(S);
export const berthsUsed = () => R.berthsUsed(S);
export const freeBerth = (arm) => R.freeBerth(S, arm);
export const reinforceCost = (u) => R.reinforceCost(S, u);
export const dismissRefund = R.dismissRefund;
export const canRecruit = (type) => R.canRecruit(S, type);
export const recruitCost = (type) => R.recruitCost(S, type);
export const sizeOf = (u) => R.sizeOf(S, u);
export const nextHull = () => R.nextHull(S);
