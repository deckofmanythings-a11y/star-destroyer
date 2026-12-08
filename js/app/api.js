// Supabase auth + fleet-api calls. The publishable key is public by design; all game data sits
// behind RLS with no policies and is only reachable through the fleet-api Edge Function.
//
// Offline dev mode: on localhost with ?offline=1 (remembered for the tab), there is no sign-in and
// calls go to scripts/dev-server.mjs, which runs the same rules against a save file on disk.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { MAP_COMBAT } from '../data/version.js';

export const SUPABASE_URL = 'https://uaoxvhihwiygrajicend.supabase.co';
const KEY = 'sb_publishable_91Zn_uJ9anW46vAClx6-bQ__wLL4fXl';

const local = ['localhost', '127.0.0.1'].includes(location.hostname);
try { if (local && new URLSearchParams(location.search).has('offline')) sessionStorage.setItem('sd.offline', '1'); } catch { /* storage unavailable */ }
export const OFFLINE = local && (() => { try { return sessionStorage.getItem('sd.offline') === '1'; } catch { return false; } })();

// Map combat (docs/MAP-COMBAT.md) is offline-only for now: add ?map=1 (or ?map=0 to turn it off again).
try { const q = new URLSearchParams(location.search); if (OFFLINE && q.has('map')) sessionStorage.setItem('sd.map', q.get('map') === '0' ? '0' : '1'); } catch { /* storage unavailable */ }
export const MAPMODE = MAP_COMBAT || OFFLINE && (() => { try { return sessionStorage.getItem('sd.map') === '1'; } catch { return false; } })();

// Read the auth redirect BEFORE supabase-js consumes and clears the URL hash. A password-reset
// link lands here as #access_token=…&type=recovery, or as #error=…&error_description=… when the
// link is expired or already used.
const hashParams = new URLSearchParams(location.hash.replace(/^#/, ''));
export const isRecoveryLink = hashParams.get('type') === 'recovery';
export const authLinkError = hashParams.get('error_description')?.replace(/\+/g, ' ') || null;
if (authLinkError) history.replaceState(null, '', location.pathname + location.search);

// Its own storage key: Star Destroyer and Breach Team share accounts but not sign-in state.
export const sb = createClient(SUPABASE_URL, KEY, { auth: { storageKey: 'sd-auth' } });

export async function session() {
  if (OFFLINE) return { access_token: 'offline' };
  try { const { data } = await sb.auth.getSession(); return data.session; } catch { return null; }
}

export async function call(action, payload = {}) {
  const s = await session();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  try {
    const res = await fetch(OFFLINE ? '/fleet-api' : `${SUPABASE_URL}/functions/v1/fleet-api`, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + (s?.access_token || KEY) },
      body: JSON.stringify({ action, ...payload }),
    });
    const body = await res.json().catch(() => ({ ok: false, error: `Server error (${res.status})` }));
    if (!body.ok) { const e = new Error(body.error || 'Request failed'); e.status = res.status; throw e; }
    return body;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('The server took too long, try again.');
    throw e;
  } finally { clearTimeout(timer); }
}

export const signIn = (email, password) => sb.auth.signInWithPassword({ email, password });
export const signUp = (email, password) => sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
export const signOut = () => (OFFLINE ? Promise.resolve() : sb.auth.signOut());
export const resetPassword = (email) => sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
