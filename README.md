# Star Destroyer

You are the Captain of an Imperial warship. Take missions against Rebels, pirates, planetary governments and Separatist droid armies; manage platoons, squadrons, walkers and named officers; climb from a Raider-class corvette to an Executor.

- `docs/PLAN.md`: locked design decisions and build phases
- `js/data/`: game data (integer-only, shared with the server)
- `js/engine/`: deterministic lane-battle engine + aftermath
- `js/game/`: every save-changing rule (runs on the server; the browser uses the read-only helpers)
- `js/app/`: the client

Server: `supabase/functions/fleet-api` on the raided-hex project (`sd_` tables). Deploy: `node scripts/sync-engine.mjs` then `supabase functions deploy fleet-api --project-ref uaoxvhihwiygrajicend --no-verify-jwt --use-api`, then push the client right away. Exception: when a release adds data an older client cannot draw (a new faction, enemy or unit type, as 0.10.0 does), push the client first and deploy once GitHub Pages has published it.

Map engine 9 (0.12.0, save version 7): the flagship itself fights in Space Battles (hull damage carries over; crippled = mission lost, repairs and lost upgrades), AT-ATs share tiles with infantry, and hyperspace-capable enemies flee and cut the loot. See `docs/MAP-COMBAT.md` sections 10 and 11. Difficulty pass (section 12): a unit wiped out in battle loses its fallen at 85% / 95% (won / lost) and is destroyed for good when nobody is left; enemy strength is tabled by theater, hull, difficulty, mission kind and faction so the stars mean the same on every hull; the flagship is lighter and breaks off when her squadrons are gone. This release changes enemy data (`hyper`, `vs.capital`) and adds events an older client cannot draw: push the client first, deploy fleet-api once GitHub Pages has published it. Attacks on the flagship (section 13): after a mission the server can leave an attack pending in the save, which only the new client can show and answer (`defend`), with a new theater (`aboard`), interior maps and events: publish the client first, then deploy fleet-api. Dev: `SD_SAVE=<file> node scripts/dev-server.mjs <port>` runs on another save; the Bridge offers a dev-only attack in offline mode.

0.12.1 (client only, no fleet-api deploy): the Requisition reveal offers Dismiss & reroll when a pull made a new unit; it chains the existing `dismiss` / `dismissMember` / `seatRecruit` 'none' and `pack` actions. The spec is the comment above `rerollPlan` in `js/app/requisition.js`.

0.12.2 (client only, no fleet-api deploy): Requisition can open several of one pack at once (a count stepper per pack, up to 10, capped by credits, berths, seats, officers and Armory room); it calls the existing `pack` action once per pull, stops early on an error, a recruit waiting for a seat or a pack that can no longer be opened, and shows one summary where new units can be dismissed (`dismiss` / `dismissMember`). The spec is the comment "Requisition several at once (0.12.2)" in `js/app/requisition.js`.

0.13.0 (map engine 10, save version 8, needs a fleet-api deploy): the Occupier Tank Section is two tanks of 45 hp, not three of 30 (a Raider's berth still seats one); a full section keeps its hp, attack, armor and price. Battles recorded on engines 7 to 9 replay with the old section; a save migrates by keeping each section's best two tanks. See `docs/MAP-COMBAT.md` section 14. Push the client first, then sync and deploy fleet-api.

0.14.0 (map engine 11, save version still 8, needs a fleet-api deploy): Real Time Combat (experimental), a per-Captain option, off by default (Flagship screen; server action `setOption`). With it on, missions, Deep Strike fights and attacks on the flagship are fought on a clock instead of in turns, by the same rules; the battle input records `realtime: true`, so replays re-simulate the way the battle was fought. Engine 11 without the flag is engine 10 (same hashes). Rules, constants, the event timeline (`tick`, `dur`, `stage.rt`) and measured balance: `docs/MAP-COMBAT.md` section 15.

Run locally with no server or sign-in: `node scripts/dev-server.mjs` and open http://localhost:4396/?offline=1 (one save in `.dev-save.json`; delete it to start over). Launch config "star-destroyer" uses port 4397.

Tests: `npm test` (data, determinism, a simulated campaign through two promotions), `npm run balance`, `node test/starter.mjs`. Difficulty: `node test/difficulty-sim.mjs [missions] [hulls] [ds]` measures both simulated Captains; `node test/difficulty-fit.mjs` refits the tables.
