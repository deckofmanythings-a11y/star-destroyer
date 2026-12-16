// Local dev server: static files + an offline stand-in for the fleet-api Edge Function.
//   node scripts/dev-server.mjs [port]      then open http://localhost:4396/?offline=1
// It runs the real js/game/rules.js against one save kept in .dev-save.json (delete it to start over), or in the file
// named by the SD_SAVE environment variable (e.g. a scratch save for testing, leaving .dev-save.json alone).
// No auth, one player. Never deployed.
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from '../js/game/rules.js';
import { MAP_COMBAT } from '../js/data/version.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = +process.argv[2] || 4396;
const saveFile = process.env.SD_SAVE || join(root, '.dev-save.json');
const load = () => (existsSync(saveFile) ? JSON.parse(readFileSync(saveFile, 'utf8')) : null);
const store = (row) => writeFileSync(saveFile, JSON.stringify(row));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp' };

function withSave(fn) {
  const row = load(); if (!row) throw new R.GameError('No Captain profile yet.');
  const g = R.migrate(row.save), now = Date.now(), notes = R.upkeep(g, now);
  const out = fn(g, now) || {};
  notes.push(...R.upkeep(g, now));
  store({ ...row, save: g });
  return { ...out, save: g, notes, name: row.name, now };
}
const actions = {
  me: () => (load() ? withSave(() => ({})) : { needsName: true }),
  register(b) {
    const name = String(b.captain || '').trim();
    if (name.length < 2 || name.length > 20) throw new R.GameError('Captain name: 2–20 characters.');
    const now = Date.now(), g = R.newGame(now, b.ship);
    store({ name, save: g });
    return { save: g, name, notes: [], now };
  },
  recruit: (b) => withSave((g) => R.recruit(g, String(b.type || ''))),
  reinforce: (b) => withSave((g, now) => R.reinforce(g, String(b.unit || ''), now)),
  dismiss: (b) => withSave((g) => R.dismiss(g, String(b.unit || ''))),
  rename: (b) => withSave((g) => R.rename(g, String(b.unit || ''), b.name)),
  dismissMember: (b) => withSave((g) => R.dismissMember(g, String(b.unit || ''), String(b.member || ''))),
  renameMember: (b) => withSave((g) => R.renameMember(g, String(b.unit || ''), String(b.member || ''), b.name)),
  seatRecruit: (b) => withSave((g) => R.seatRecruit(g, String(b.seat || ''))),
  saveTaskForce: (b) => withSave((g) => R.saveTaskForce(g, b.name, b.units)),
  deleteTaskForce: (b) => withSave((g) => R.deleteTaskForce(g, String(b.id || ''))),
  assignHero: (b) => withSave((g) => R.assignHero(g, String(b.hero || ''), b.unit ? String(b.unit) : null)),
  equip: (b) => withSave((g) => R.equip(g, String(b.item || ''), String(b.owner || ''))),
  unequip: (b) => withSave((g) => R.unequip(g, String(b.owner || ''), String(b.slot || ''))),
  autoEquip: (b) => withSave((g) => R.autoEquip(g, String(b.owner || ''))),
  scrap: (b) => withSave((g) => R.scrap(g, b.items)),
  runStart: (b) => withSave((g, now) => R.runStart(g, Number(b.ship) | 0, now)),
  runDeploy: (b) => withSave((g, now) => { const m = R.runDeploy(g, b.plan || {}, now, { map: MAP_COMBAT || !!b.map }); return { report: m.report, ended: m.ended || null }; }),
  runPick: (b) => withSave((g) => R.runPick(g, Number(b.index) | 0)),
  runAbandon: () => withSave((g, now) => R.runAbandon(g, now)),
  runEquip: (b) => withSave((g) => R.runEquip(g, String(b.item || ''), String(b.owner || ''))),
  runUnequip: (b) => withSave((g) => R.runUnequip(g, String(b.owner || ''), String(b.slot || ''))),
  runAutoEquip: (b) => withSave((g) => R.runAutoEquip(g, String(b.owner || ''))),
  runAssignHero: (b) => withSave((g) => R.runAssignHero(g, String(b.hero || ''), b.unit ? String(b.unit) : null)),
  buildRoom: (b) => withSave((g) => R.buildRoom(g, String(b.room || ''))),
  // Dev only: retire a ship so Deep Strike can be tried, clear its refit timer, add schematics.
  devRetire: (b) => withSave((g, now) => { g.pastShips.push({ hull: b.hull || 'raider', name: b.name || 'Old Faithful', from: now, to: now }); }),
  devRunReady: () => withSave((g) => { for (const p of g.pastShips) delete p.sortieAt; }),
  devSchematics: (b) => withSave((g) => { g.schematics += +b.n || 5; }),
  upgrade: (b) => withSave((g) => R.upgrade(g, String(b.track || ''))),
  nameShip: (b) => withSave((g) => R.nameShip(g, b.name)),
  newOrders: () => withSave((g, now) => R.newOrders(g, now)),
  setOption: (b) => withSave((g) => R.setOption(g, String(b.option || ''), b.value)),
  pack: (b) => withSave((g) => R.openPack(g, String(b.pack || ''), b.seat ? String(b.seat) : null)),
  deploy: (b) => withSave((g, now) => ({ report: R.runMission(g, b.plan || {}, now, { map: MAP_COMBAT || !!b.map }).report })),
  // An attack on the flagship (docs/MAP-COMBAT.md section 13).
  defend: (b) => withSave((g, now) => ({ report: R.defendAttack(g, b.plan || {}, now).report })),
  // Dev only: an attack on the flagship now. b = { kind: 'assault'|'boarding'|'raid', faction: 'rebels'|'pirates',
  // goal (a raid's: 'prisoner'|'prototype'|'reactor'|'intel'), diff: 2..4, went: 'none'|'some'|'all' (who is treated as
  // having gone on the mission: arrives late aboard) }. Refused while one is pending.
  devAttack: (b) => withSave((g, now) => {
    if (g.attack) throw new R.GameError('An attack is already pending.');
    const all = [...g.units.map(u => u.uid), ...g.heroes.map(h => h.uid)], went = b.went === 'all' ? all : b.went === 'some' ? all.filter((_, i) => i % 3 !== 2) : [];
    g.attack = R.makeAttack(g, { kind: b.kind, faction: b.faction, goal: b.goal, diff: +b.diff || 3, seed: (Math.random() * 2 ** 32) >>> 0, at: now, went, after: { name: 'Dev attack', planet: 'Dev' }, patch: false });
    return { attack: R.attackBrief(g.attack) };
  }),
  // Dev only: free credits.
  devCredits: (b) => withSave((g) => { g.credits += +b.n || 5000; g.materiel += +b.n || 5000; }),
  // Dev only: one random item per arm you can use, at a chosen rarity floor.
  devGear: (b) => withSave((g) => { const rng = { int: (n) => Math.floor(Math.random() * n) }; for (const arm of R.gearArms(g)) g.gear.push(R.rollItem(g, rng, { arm, floor: b.floor || 'standard' })); }),
};

createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/fleet-api') {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      let status = 200, body;
      try {
        const b = JSON.parse(raw || '{}');
        if (!actions[b.action]) throw new R.GameError('Unknown action.');
        body = { ok: true, ...actions[b.action](b) };
      } catch (e) { status = e instanceof R.GameError ? 400 : 500; if (status === 500) console.error(e); body = { ok: false, error: e.message }; }
      res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body));
    });
    return;
  }
  let p = normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^([/\\])+/, '');
  if (!p) p = 'index.html';
  const file = join(root, p);
  if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(readFileSync(file));
}).listen(port, () => console.log(`Star Destroyer dev server: http://localhost:${port}/?offline=1`));
