// fleet-api — the whole Star Destroyer backend, dispatched on `action`.
// Server-authoritative: the player's save lives in sd_players and only changes here, through the
// same js/game/rules.js the browser ships (synced into _shared/sd by scripts/sync-engine.mjs).
// Missions run here with a server-chosen seed; the browser re-simulates from the returned input
// and checks the hash before playing it back.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import * as R from '../_shared/sd/game/rules.js';
import { ENGINE_VERSION, MAP_COMBAT } from '../_shared/sd/data/version.js';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
class Fail extends Error { constructor(msg: string, public status = 400) { super(msg); } }

function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  const raw = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (raw) {
    const p = JSON.parse(raw);
    if (typeof p === 'string') return p;
    if (p.default) return p.default;
    const first = Object.values(p)[0];
    if (typeof first === 'string') return first;
  }
  throw new Error('No service role key available.');
}
const db = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey(), { auth: { persistSession: false } });

async function userId(req: Request): Promise<string> {
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) throw new Fail('Not signed in.', 401);
  const { data, error } = await db.auth.getUser(jwt);
  if (error || !data?.user) throw new Fail('Session expired, please sign in again.', 401);
  return data.user.id;
}

type Row = { user_id: string; captain_name: string; save: any; version: number };
async function loadRow(uid: string): Promise<Row | null> {
  const r = await db.from('sd_players').select('user_id, captain_name, save, version').eq('user_id', uid).maybeSingle();
  if (r.error) throw new Fail('Load failed: ' + r.error.message, 500);
  return r.data as Row | null;
}

// Load the save, run upkeep and `fn` on it, write it back with an optimistic lock.
// Retries if another request changed the save in between.
async function withSave(uid: string, fn: (g: any, now: number) => any) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await loadRow(uid);
    if (!row) throw new Fail('No Captain profile yet.', 409);
    const g = R.migrate(row.save);
    const now = Date.now();
    const notes = R.upkeep(g, now);
    let out: any;
    try { out = fn(g, now) || {}; notes.push(...R.upkeep(g, now)); }   // again: e.g. the last upgrade deals the Proving Action at once
    catch (e) { if (e instanceof R.GameError) throw new Fail(e.message); throw e; }
    const w = await db.from('sd_players').update({ save: g, version: row.version + 1, updated_at: new Date(now).toISOString() })
      .eq('user_id', uid).eq('version', row.version).select('version');
    if (w.error) throw new Fail('Save failed: ' + w.error.message, 500);
    if (w.data?.length) return { ...out, save: g, notes, name: row.captain_name, now };
  }
  throw new Fail('Your save was busy, try again.', 409);
}

const actions: Record<string, (uid: string, b: any) => Promise<unknown>> = {
  async me(uid) {
    const row = await loadRow(uid);
    if (!row) return { needsName: true };
    return withSave(uid, () => ({}));
  },
  async register(uid, b) {
    const name = String(b.captain || '').trim();
    if (name.length < 2 || name.length > 20 || !/^[\p{L}\p{N} _.'-]+$/u.test(name)) throw new Fail("Captain name: 2–20 letters, numbers, spaces or _ . ' -");
    if (await loadRow(uid)) throw new Fail('You already have a Captain profile.');
    const now = Date.now();
    let g: any;
    try { g = R.newGame(now, b.ship); }
    catch (e) { if (e instanceof R.GameError) throw new Fail(e.message); throw e; }
    const r = await db.from('sd_players').insert({ user_id: uid, captain_name: name, save: g });
    if (r.error) throw new Fail(r.error.code === '23505' ? 'That Captain name is taken.' : 'Could not create profile: ' + r.error.message, r.error.code === '23505' ? 400 : 500);
    return { save: g, name, notes: [], now };
  },
  recruit: (uid, b) => withSave(uid, (g) => R.recruit(g, String(b.type || ''))),
  reinforce: (uid, b) => withSave(uid, (g, now) => R.reinforce(g, String(b.unit || ''), now)),
  dismiss: (uid, b) => withSave(uid, (g) => R.dismiss(g, String(b.unit || ''))),
  rename: (uid, b) => withSave(uid, (g) => R.rename(g, String(b.unit || ''), b.name)),
  // Named members (0.9.0): one person at a time, and task forces for the mission planner.
  dismissMember: (uid, b) => withSave(uid, (g) => R.dismissMember(g, String(b.unit || ''), String(b.member || ''))),
  renameMember: (uid, b) => withSave(uid, (g) => R.renameMember(g, String(b.unit || ''), String(b.member || ''), b.name)),
  seatRecruit: (uid, b) => withSave(uid, (g) => R.seatRecruit(g, String(b.seat || ''))),
  saveTaskForce: (uid, b) => withSave(uid, (g) => R.saveTaskForce(g, b.name, b.units)),
  deleteTaskForce: (uid, b) => withSave(uid, (g) => R.deleteTaskForce(g, String(b.id || ''))),
  assignHero: (uid, b) => withSave(uid, (g) => R.assignHero(g, String(b.hero || ''), b.unit ? String(b.unit) : null)),
  equip: (uid, b) => withSave(uid, (g) => R.equip(g, String(b.item || ''), String(b.owner || ''))),
  unequip: (uid, b) => withSave(uid, (g) => R.unequip(g, String(b.owner || ''), String(b.slot || ''))),
  autoEquip: (uid, b) => withSave(uid, (g) => R.autoEquip(g, String(b.owner || ''))),
  scrap: (uid, b) => withSave(uid, (g) => R.scrap(g, b.items)),
  // Deep Strike (roguelite) and the special rooms it pays for.
  runStart: (uid, b) => withSave(uid, (g, now) => R.runStart(g, Number(b.ship) | 0, now)),
  runDeploy: (uid, b) => withSave(uid, (g, now) => { const m = R.runDeploy(g, b.plan || {}, now, { map: MAP_COMBAT }); return { report: m.report, ended: m.ended || null }; }),
  runPick: (uid, b) => withSave(uid, (g) => R.runPick(g, Number(b.index) | 0)),
  runAbandon: (uid) => withSave(uid, (g, now) => R.runAbandon(g, now)),
  runEquip: (uid, b) => withSave(uid, (g) => R.runEquip(g, String(b.item || ''), String(b.owner || ''))),
  runUnequip: (uid, b) => withSave(uid, (g) => R.runUnequip(g, String(b.owner || ''), String(b.slot || ''))),
  runAutoEquip: (uid, b) => withSave(uid, (g) => R.runAutoEquip(g, String(b.owner || ''))),
  runAssignHero: (uid, b) => withSave(uid, (g) => R.runAssignHero(g, String(b.hero || ''), b.unit ? String(b.unit) : null)),
  buildRoom: (uid, b) => withSave(uid, (g) => R.buildRoom(g, String(b.room || ''))),
  upgrade: (uid, b) => withSave(uid, (g) => R.upgrade(g, String(b.track || ''))),
  nameShip: (uid, b) => withSave(uid, (g) => R.nameShip(g, b.name)),
  newOrders: (uid) => withSave(uid, (g, now) => R.newOrders(g, now)),
  // The Captain's options (0.14.0): b = { option: 'realtime', value: true | false } -> { options: { realtime } }.
  // realtime = Real Time Combat (experimental, docs/MAP-COMBAT.md section 15): the battles fought from then on.
  setOption: (uid, b) => withSave(uid, (g) => R.setOption(g, String(b.option || ''), b.value)),
  pack: (uid, b) => withSave(uid, (g) => R.openPack(g, String(b.pack || ''), b.seat ? String(b.seat) : null)),
  async deploy(uid, b) {
    let m: any = null;
    const out = await withSave(uid, (g, now) => { m = R.runMission(g, b.plan || {}, now, { map: MAP_COMBAT }); return { report: m.report }; });
    const { input, battle, report } = m;
    const ins = await db.from('sd_missions').insert({
      user_id: uid, name: input.mission.name, tpl: input.mission.tpl, faction: input.mission.faction, diff: input.mission.diff,
      result: battle.result, credits: report.credits, lost: report.losses.reduce((n: number, l: any) => n + l.dead, 0),
      seed: input.seed, engine_version: ENGINE_VERSION, hash: battle.hash, input,
    });
    if (ins.error) console.error('sd_missions insert failed', ins.error.message);   // the save already counts; log only
    return out;
  },
  // An attack on the flagship (0.12.0, docs/MAP-COMBAT.md section 13): the only action allowed while one is pending.
  // b.plan = { place, stance, escort, launch } (rules.js attackInput). Logged with the missions, tpl 'attack_<kind>'.
  async defend(uid, b) {
    let m: any = null;
    const out = await withSave(uid, (g, now) => { m = R.defendAttack(g, b.plan || {}, now); return { report: m.report }; });
    const { input, battle, report } = m;
    const ins = await db.from('sd_missions').insert({
      user_id: uid, name: input.mission.name, tpl: 'attack_' + input.attack.kind, faction: input.mission.faction, diff: input.mission.diff,
      result: battle.result, credits: 0, lost: report.losses.reduce((n: number, l: any) => n + l.dead, 0),
      seed: input.seed, engine_version: input.engineVersion, hash: battle.hash, input,
    });
    if (ins.error) console.error('sd_missions insert failed', ins.error.message);
    return out;
  },
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const body = await req.json().catch(() => ({}));
    const fn = actions[body.action];
    if (!fn) throw new Fail('Unknown action.');
    const uid = await userId(req);
    return json({ ok: true, ...(await fn(uid, body) as object) });
  } catch (e) {
    const status = e instanceof Fail ? e.status : 500;
    if (status >= 500) console.error(e);
    return json({ ok: false, error: (e as Error).message || String(e) }, status);
  }
});
