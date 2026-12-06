# Star Destroyer: plan

Sibling of Breach Team: same stack, same Supabase project and accounts, separate saves.

## Locked decisions (2026-12-05)

1. Natively Star Wars. No skin layer. Title: Star Destroyer.
2. Battles are a fast lane-style clash for now. Visualized map battles come later.
3. Missions resolve instantly, with playback. Recovery, repair and reinforcement run on real-time timers afterwards.
4. Permadeath and permanent destruction. Named characters can die. A 10-man platoon fights at 100% with 1 or 2 members out; any more degrades it (`efficacy()` in `js/data/combat.js`).
5. Heroes are both canon characters and originals.
6. Fresh Captain name; nothing crosses over with Breach Team. The player names each flagship, and each one gets its own name.
7. Co-op for up to four. If nobody joins, the accepting player may run it solo at a reduced reward, or cancel.
8. Web only for now. A Unity client later.
9. Equipment as in Breach Team: weapons, armor and devices with rarities and affixes. Environment-specific Stormtroopers (Snowtrooper, Sandtrooper, Shoretrooper and so on) are an armor kit issued to a platoon, not separate squads.
10. Gear is lost with a destroyed unit or a fallen hero. On a won mission each item has a small chance (25%) of being salvaged.
11. American spellings in all text and code.
12. Blueprint art is traced from reference images (`tools/trace-art.py`, `art-ref/refs.json`), line trace with shading. No hand-drawn art.
13. Roguelite ("Deep Strike"): a retired flagship goes on a short, very deadly run with a bare-bones force. Rewards go to the main account; some flagship rooms can only be earned there; the rarest rewards (Artifacts) come mostly from it.

## Stack

- Vanilla ES modules, no build step, GitHub Pages.
- One Edge Function, `fleet-api`, dispatched on `action`. One JSON save per player in `sd_players` with an optimistic version lock. `sd_missions` records every mission (seed, input, hash).
- Server-authoritative: the server rolls the board, requisitions, seeds, battles and aftermath. The browser re-simulates from the returned input and checks the hash.
- `scripts/sync-engine.mjs` copies `js/engine`, `js/data`, `js/game` into the function before each deploy.
- Bump `ENGINE_VERSION` on any outcome change and gate on it.

## Model

- **Arms:** infantry (platoons), starfighters (squadrons), armor. A unit has `size` members; losses are per member.
- **Heroes:** lead a unit (aura) or go solo as a one-member unit. Covert stages take heroes only.
- **Missions:** an ordered list of stages, each in a theater: Space Battle (fighters), Ground Assault (armor, infantry, solo heroes), Objective (infantry, solo heroes), Covert (heroes). Lanes per theater; extra units are reserves.
- **Carry-over:** win the Space Battle and surviving squadrons open each Ground Assault with an air strike, and Turbolasers add orbital strikes. Lose it (when it is not the last stage) and the mission goes on, but the landing is strafed and gets no support.
- **Board:** dealt by the server, redealt hourly, sized by the Bridge. A board mission is gone once attempted.
- **Cards:** Special Operations and story-arc chapters are rare drops from won missions and requisitions. They stay in hand until won. Winning an arc chapter gives the next one.
- **Equipment:** one item kits out a whole unit or one hero. Three slots (weapon, armor, device) per unit, with different items per arm. Rarities Standard, Mil-Spec, Prototype, Relic; rarer items have a higher multiplier and rolled affixes (`js/data/gear.js`). Gear not issued sits in the Armory (`save.gear`).
- **Environments:** each planet has one (`js/data/missions.js`). On a hostile world, infantry without the matching armor kit attack at 75% in Ground and Objective stages. Heroes, walkers and fighters are unaffected.
- **Loot:** a chance of one item on any win (better odds and rarities at higher difficulty), guaranteed from Special Operations, story chapters and Proving Actions, and three per Armory Crate. A leading hero's gear only affects that hero's survival; all of it counts when they go alone.
- **Deep Strike:** `js/data/run.js`. A run is a small save of its own in `save.run` (own units, heroes, gear), six missions with the mission number as its clock. One loss ends it. The wounded sit out one mission; permanent-loss rolls are 10 points worse. Pick one of three spoils after each win. Each retired ship can go out once per 8 hours. Ending pays credits, Prototype Schematics and gear to the main account; finishing always gives an Artifact (a fifth rarity that never drops from ordinary rolls). Difficulty was tuned so a simple scripted captain finishes about a quarter of runs (`node test/run-sim.mjs`).
- **Special rooms:** five rooms, three levels each, bought only with schematics and kept across hull promotions: Bacta Ward, Ion Pulse Battery, Simulator Deck, Salvage Bay, ISB Field Office.
- **Flagship:** six upgrade tracks per hull. Maxing them all puts a Proving Action card in hand; winning it grants the next hull, which the player names. Raider → Arquitens → Victory → Imperial → Executor.

## Phases

1. **Done (0.1.0):** scaffold, data, engine, rules, mission board, requisition, heroes, flagship ladder, story arcs, lane playback, offline dev server, tests.
1b. **Done (0.2.0):** equipment, environments and kits, Armory, loot drops, loss and salvage, Armory Crate.
1c. **Done (0.3.0):** blueprint art pipeline, Deep Strike roguelite, special rooms, Artifacts. **0.3.1:** Deep Strike balance pass (per-hull enemy strength table fitted so careful play finishes about 40%).
2. Deploy: `sd_` migration, `fleet-api`, GitHub Pages repo.
3. Co-op: Realtime presence, Joint Operations offered to online players, join modal, shared lobby, one battle for the combined forces (`sd_coop`).
4. Balance pass per hull (the late hulls are untuned), more enemy types, bases and capital ships as targets.
5. Art: unit, hero and ship portraits through the ComfyUI pipeline.
6. Codex doc, changelog, tutorial.
7. Map battles visualized (PixiJS), replacing the lane view per theater.
8. Unity client.
