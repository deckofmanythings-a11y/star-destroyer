# Star Destroyer

You are the Captain of an Imperial warship. Take missions against Rebels, pirates, planetary governments and Separatist droid armies; manage platoons, squadrons, walkers and named officers; climb from a Raider-class corvette to an Executor.

- `docs/PLAN.md`: locked design decisions and build phases
- `js/data/`: game data (integer-only, shared with the server)
- `js/engine/`: deterministic lane-battle engine + aftermath
- `js/game/`: every save-changing rule (runs on the server; the browser uses the read-only helpers)
- `js/app/`: the client

Server: `supabase/functions/fleet-api` on the raided-hex project (`sd_` tables). Deploy: `node scripts/sync-engine.mjs` then `supabase functions deploy fleet-api --project-ref uaoxvhihwiygrajicend --no-verify-jwt --use-api`, then push the client right away. Exception: when a release adds data an older client cannot draw (a new faction, enemy or unit type, as 0.10.0 does), push the client first and deploy once GitHub Pages has published it.

Map engine 9 (0.12.0, save version 7): the flagship itself fights in Space Battles (hull damage carries over; crippled = mission lost, repairs and lost upgrades), AT-ATs share tiles with infantry, and hyperspace-capable enemies flee and cut the loot. See `docs/MAP-COMBAT.md` sections 10 and 11. This release changes enemy data (`hyper`, `vs.capital`) and adds events an older client cannot draw: push the client first, deploy fleet-api once GitHub Pages has published it.

Run locally with no server or sign-in: `node scripts/dev-server.mjs` and open http://localhost:4396/?offline=1 (one save in `.dev-save.json`; delete it to start over). Launch config "star-destroyer" uses port 4397.

Tests: `npm test` (data, determinism, a simulated campaign through two promotions), `npm run balance`, `node test/starter.mjs`.
