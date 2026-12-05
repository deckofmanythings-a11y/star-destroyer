# Star Destroyer: plan

Sibling of Breach Team: same stack, same Supabase project and accounts, separate saves.

## Locked decisions (2026-12-05)

1. Natively Star Wars. No skin layer. Title: Star Destroyer.
2. Battles are a fast lane-style clash for now. Visualised map battles come later.
3. Missions resolve instantly, with playback. Recovery, repair and reinforcement run on real-time timers afterwards.
4. Permadeath and permanent destruction. Named characters can die. A 10-man platoon fights at 100% with 1 or 2 members out; any more degrades it (`efficacy()` in `js/data/combat.js`).
5. Heroes are both canon characters and originals.
6. Fresh Captain name; nothing crosses over with Breach Team. The player names each flagship, and each one gets its own name.
7. Co-op for up to four. If nobody joins, the accepting player may run it solo at a reduced reward, or cancel.
8. Web only for now. A Unity client later.

## Stack

- Vanilla ES modules, no build step, GitHub Pages.
- One Edge Function, `fleet-api`, dispatched on `action`. One JSON save per player in `sd_players` with an optimistic version lock. `sd_missions` records every mission (seed, input, hash).
- Server-authoritative: the server rolls the board, requisitions, seeds, battles and aftermath. The browser re-simulates from the returned input and checks the hash.
- `scripts/sync-engine.mjs` copies `js/engine`, `js/data`, `js/game` into the function before each deploy.
- Bump `ENGINE_VERSION` on any outcome change and gate on it.

## Model

- **Arms:** infantry (platoons), starfighters (squadrons), armour. A unit has `size` members; losses are per member.
- **Heroes:** lead a unit (aura) or go solo as a one-member unit. Covert stages take heroes only.
- **Missions:** an ordered list of stages, each in a theatre: Space Battle (fighters), Ground Assault (armour, infantry, solo heroes), Objective (infantry, solo heroes), Covert (heroes). Lanes per theatre; extra units are reserves.
- **Carry-over:** win the Space Battle and surviving squadrons open each Ground Assault with an air strike, and Turbolasers add orbital strikes. Lose it (when it is not the last stage) and the mission goes on, but the landing is strafed and gets no support.
- **Board:** dealt by the server, redealt hourly, sized by the Bridge. A board mission is gone once attempted.
- **Cards:** Special Operations and story-arc chapters are rare drops from won missions and requisitions. They stay in hand until won. Winning an arc chapter gives the next one.
- **Flagship:** six upgrade tracks per hull. Maxing them all puts a Proving Action card in hand; winning it grants the next hull, which the player names. Raider → Arquitens → Victory → Imperial → Executor.

## Phases

1. **Done (0.1.0):** scaffold, data, engine, rules, mission board, requisition, heroes, flagship ladder, story arcs, lane playback, offline dev server, tests.
2. Deploy: `sd_` migration, `fleet-api`, GitHub Pages repo.
3. Co-op: Realtime presence, Joint Operations offered to online players, join modal, shared lobby, one battle for the combined forces (`sd_coop`).
4. Balance pass per hull (the late hulls are untuned), more enemy types, bases and capital ships as targets.
5. Art: unit, hero and ship portraits through the ComfyUI pipeline.
6. Codex doc, changelog, tutorial.
7. Map battles visualised (PixiJS), replacing the lane view per theatre.
8. Unity client.
