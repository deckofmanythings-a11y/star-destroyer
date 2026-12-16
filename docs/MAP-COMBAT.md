# Map combat design

Status: design, not built. Decided on 2026-12-08:

- **Real map.** Position, range, cover and flanking decide the fight. New engine version.
- **Plan, then watch.** The Captain sets everything on the deploy screen. The battle plays itself.
- **Square grid.**
- **Web first, Unity later.** 2D icons now; the engine and its event log are built so a Unity
  client can replay the same battle with 3D assets.

## 1. What stays and what changes

Stays:
- The engine is deterministic, integer-only, seeded, and runs unchanged in the browser, Node and
  the Edge Function. The server decides the result; the client replays it.
- A mission is a list of stages (space, ground, objective, covert). A lost space stage is still a
  penalty and not the end.
- Unit stats (members, hp per member, attack, armor, the slack rule, `vs` multipliers), veterancy,
  gear, officers leading units, environment kits, aftermath and permanent losses.
- Withdrawal orders, paid support, hold-back by stage.

Changes:
- Lanes go away. Each stage is fought on a grid. Units occupy one tile, move, and shoot at range.
- Two new stats per unit: **move** (tiles per turn) and **range** (tiles). The old `spd` stays as
  initiative only.
- The deploy screen gains **placement** and a **stance per unit**.
- Doctrine, fire orders and the bombardment plan are reworked to mean something on a map (section 5).
- All balance numbers are retuned (section 9).

## 2. The battlefield

One tile holds one unit (a platoon, a squadron, a walker lance, or one officer going alone).
The one exception is the AT-AT, which takes two tiles (see "The AT-AT" below).

| Theater | Grid | Who fights | Notes |
|---|---|---|---|
| Space Battle | 10 x 6 | starfighters | Open, with a few asteroid or wreck tiles and one enemy capital ship or station on big missions |
| Ground Assault | 10 x 6 | armor, infantry, officers | Cover, high ground, impassable tiles, roads |
| Objective | 7 x 5 | infantry, officers | Interior: walls, doors as chokepoints, the objective room |
| Covert Action | 6 x 4 | officers | Tight interior, patrols |

The Captain's force deploys in the two left-hand columns (three on the 10 x 6 grids). The enemy
starts on the right. Reserves beyond the deploy zone's capacity arrive at the left edge on later
turns, in force order, as tiles free up. This replaces "reserves step into an empty lane".

### Terrain

| Tile | Effect |
|---|---|
| Open | none |
| Cover (rubble, tree line, crates) | +30 armor against shots that do not come from the flank or rear. Costs 2 move to enter for armor |
| High ground | +1 range and +15% attack shooting down. Costs 2 move to enter |
| Road | Armor and infantry move +1 along it |
| Rough (mud, deep snow, lava crust) | Costs 2 move. Infantry with the right environment kit ignore it |
| Blocked (wall, cliff, hull) | Impassable, blocks line of sight |
| Objective | The enemy defends it. Holding it at the end of a turn with no enemy adjacent counts toward a capture win |
| Asteroid / wreck (space) | Blocks line of sight and movement |

The environment penalty stays as it is (75% attack for infantry without the kit) and now also
turns that planet's rough tiles into a real movement problem. Kits matter twice.

### Maps

Maps are authored data in `js/data/maps.js`: a small text grid per map, tagged by theater and
environment. About four maps per theater to start (16 total), mirrored and picked by the mission's
own seed, so the Captain sees the map on the mission card before committing. The enemy's starting
tiles are slots on the map; the mission generator fills them from the same enemy budget as today.

## 3. Turn structure

A stage runs up to 20 turns. Each turn:

1. Every living unit gets one activation, ordered by initiative (`spd * 10 + d10`, as now).
2. An activation is **move, then shoot** (or shoot, then nothing). A unit that does not move gets
   +10% attack ("set" fire); Heavy Weapons platoons get +25% instead, and cannot shoot at all on a
   turn they moved.
3. Reactions: a unit on **Overwatch** stance shoots once per turn at the first enemy that moves
   into its range and line of sight, at 70% attack.

A stage is won when no enemy is left, or (ground and objective stages) when the objective has been
held for two turns running. It is lost when the force is gone, withdraws, or turn 20 passes.

### Shooting

- Needs range and line of sight (a straight tile line not crossing a Blocked tile; other units do
  not block).
- Damage formula is today's (`atk * efficacy * vs * 85..115% / (100 + armor)`), plus:
  - target in cover and not flanked: +30 armor
  - **flank**: the shooter is more than 45 degrees off the target's facing: +25% damage, ignores cover
  - **rear**: +50% damage, ignores cover
  - **adjacent** (range 1): infantry and officers do +20%; armor and fighters do not
  - high ground: +15%
- Facing: a unit faces the last enemy it shot at or moved toward. This is what makes a flank a
  thing the Captain can plan for.

### Movement and AI

Each unit moves toward what its stance says (section 4) by a deterministic path search (breadth
first, fixed tie-break order: fewest steps, then lowest row, then lowest column). No randomness in
pathing; the only dice are initiative and the damage roll, as now.

The enemy uses the same stances, set per enemy type in data (militia hold cover, pirates rush,
rebel troopers advance, snipers overwatch).

### Starting stats

First pass, to be tuned by simulation:

| Unit | Move | Range | Note |
|---|---|---|---|
| Navy Trooper | 3 | 3 | |
| Stormtrooper | 3 | 3 | |
| Scout Trooper | 5 | 4 | Ignores rough. +50% damage on flank instead of +25% |
| Heavy Weapons | 2 | 5 | Must stand still to fire |
| Shock Trooper | 3 | 2 | +35% adjacent instead of +20% |
| Death Trooper | 4 | 4 | Not revealed until it shoots or an enemy is within 2 |
| Dark Trooper | 3 | 3 | Jump: ignores cover and rough move costs |
| Occupier Tank | 3 | 4 | Road +2 |
| AT-ST | 4 | 4 | |
| AT-AP | 4 | 5 | |
| AT-AT | 1 | 7 | Two tiles; shoots over Blocked tiles; see below |
| TIE Fighter | 5 | 2 | |
| TIE Interceptor | 6 | 2 | |
| TIE Bomber | 3 | 2 | 250% vs capital ship and station tiles |
| Gunboat | 4 | 4 | |
| TIE Defender | 6 | 3 | |
| Officer alone | 4 | 2-4 | By officer; Force users get range 1 and a large adjacent bonus |

### The AT-AT

- **Map engine 8 (0.11.0):** unless it holds, the AT-AT walks one tile straight ahead every turn when the tile takes
  its feet, even with a target in range (it keeps the steady-fire bonus for that step). A friendly one-tile unit in
  that tile passes beneath it to the tile its rear legs leave. Before 8 it stood still while anything was in range.

The top ground unit is the one thing on the map bigger than a tile. It should look and play that way.

- It occupies **two tiles in a line along its facing**: a front tile and a rear tile. It moves
  forward one tile a turn; turning 90 degrees takes its whole move, and needs the tile it swings
  into to be free.
- It can be shot at through either tile. Flank and rear bonuses apply (a walker caught side-on is
  in trouble), but it never gets cover.
- It **blocks line of sight** like a wall, for both sides. Infantry of its own side standing
  directly behind its rear tile count as in cover. Advancing behind the walker is a real plan.
- It cannot enter cover, rough or high-ground tiles, and nothing can share or pass through its tiles
  (engine 9: infantry and heroes can; see section 11).
- In the deploy zone it takes two tiles of the Captain's choice, facing the enemy.
- Pathing treats it as a two-tile body: the search runs on (front tile, facing) pairs. This is the
  only multi-tile unit, so the cost is confined to one code path; enemy heavy walkers or
  emplacements can reuse it later.
- Director: any AT-AT shot is a beat of weight 6 (not 4), framed from below, with a slow pan up on
  its first shot of the stage.

### The flagship

**Map engine 9 (0.12.0): the flagship is a real unit in Space Battles. See section 11.** What follows is
the design for engines 7 and 8, still how they replay.

The Captain's flagship is drawn at the left edge of every Space Battle map, at its real hull size
relative to the fighters (a Raider is a few tiles long; an Executor runs off the frame). It is
**cosmetic**: it cannot be targeted, takes no damage and does not block tiles in play. It is where
the squadrons launch from in the opening shot, and on a Ground Assault the orbital strikes are
shown coming from it in a cutaway to orbit.

Planned for later, not part of this design: random events in which the Rebels strike at the
flagship itself. Those would be their own mission type with the flagship as a real unit on the
map. Nothing in this engine version should make that harder: the flagship is placed by map data
(tiles reserved along the left edge), not painted on by the renderer.

Fighters in space never stand still: a fighter must move at least 2 tiles each turn and may shoot
at any point along its path (a pass). That gives space battles a different rhythm from ground
ones without a second engine.

## 4. What the Captain decides

The deploy screen becomes a two-step plan per stage: who goes, then where and how.

1. **Force** (as now): which units, officers, hold-back by stage.
2. **Placement**: drag each unit onto a tile in the deploy zone, on the real map. A one-tap
   "Auto-place" puts armor in front, infantry behind cover, Heavy Weapons on high ground or at
   the back, so a Captain who does not want to place can skip it.
3. **Stance per unit** (default in bold comes from the unit type):
   - **Advance**: close to own range of the nearest enemy and fight.
   - **Assault**: go for the objective tile, or adjacent to the nearest enemy.
   - **Hold**: stay on the tile, shoot what comes into range.
   - **Overwatch**: hold, with reaction fire.
   - **Flank left / Flank right**: move along that edge until level with the enemy line, then turn in.
   - **Escort**: stay adjacent to a named unit and shoot what it shoots.
4. **Orders for the whole force** (section 5), withdrawal order, paid support.

Placement and stances are stored in the plan as integers and sent to the server:
`at: { [uid]: [stageIndex, col, row] }`, `stance: { [uid]: id }`, `escort: { [uid]: uid }`.
A plan with none given gets Auto-place and each unit's default stance, so the simulators and old
clients still work.

The mission card and the planner show the map, the enemy's starting tiles and types before the
Captain commits. Unrevealed units (snipers, ambushers) show as a "?" tile at higher difficulty,
which is what the ISB intercepts support now buys (section 5).

## 5. Existing orders on the map

| Order | Today | On the map |
|---|---|---|
| Shock assault | +20% attack, -25 armor | +1 move, +20% attack adjacent, -25 armor |
| Methodical advance | -15% attack, +35 armor | Units only advance to tiles with cover or beside a friendly unit; +35 armor; -1 move |
| Hold your lanes | Shoot the unit opposite | Shoot the nearest enemy |
| Focus fire | Everyone shoots the weakest | Everyone in range shoots the weakest enemy in range |
| Kill the big guns | Everyone shoots the hardest hitter, -5% attack | Everyone in range shoots the hardest hitter; units out of range move to get range on it |
| Spread fire | Random strikes | Random enemy tiles |
| Concentrate | All on the toughest | All on the toughest |
| Danger close | +50%, hits one of yours | Hits a 3 x 3 area around the enemy nearest your line; anything of yours in it is hit too |
| New: Walking barrage | | Strikes land one column further right each turn for `turbo` turns; nothing can stand in that column |
| Air support (won sky) | One opening strike per squadron | Each surviving squadron makes one strafing run along a row the Captain picks |
| Lost sky | Every unit strafed at landing | Enemy fighters strafe one random row on turns 1 and 3 |
| Medevac | -20 on loss rolls | Unchanged |
| Ordnance resupply | +3 strikes | +3 strikes |
| ISB intercepts | +2 speed | Reveals every hidden enemy before deploy, and +2 speed |
| Extra munitions | +10% attack | Unchanged |

Gambits carry over. New objectives the map makes possible: capture the objective by turn N, win
without anything of yours leaving cover, lose no armor, never let the enemy reach your deploy zone.

## 6. The event log

Engine version 6. The log is the only thing a client needs to replay a battle. It carries
positions, so any renderer (2D canvas now, Unity later) shows the same fight.

```
{ t:'stage', i, theater, map, flip, p:[{ u, c, r, f }], e:[{ type, vet, alive, c, r, f, hid }], pen:[...] }
{ t:'turn', n }
{ t:'move', s, u, path:[[c,r]...] }                 path walked this activation
{ t:'face', s, u, f }
{ t:'shot', s, u, to, dmg, down, alive, k }         k = bit flags: flank, rear, cover, high, adjacent, overwatch
{ t:'sup', k:'air'|'orb'|'strafe'|'close'|'barrage', tiles:[[c,r]...], hits:[{ s, u, dmg, down, alive }] }
{ t:'reveal', u }                                   a hidden enemy shows itself
{ t:'arrive', s, u, c, r }                          a reserve comes on
{ t:'hold', s, n }                                  objective held n turns running
{ t:'withdraw' } | { t:'stall' }
{ t:'stageEnd', i, r }
{ t:'end', result }
{ t:'beat', k, w, at:[c,r], who:[...] }             a key moment for the director (section 7)
```

Beats are computed by the engine as it runs (it already knows them) and are part of the hashed
log, so every client cuts to the same moments. A beat changes nothing in the battle.

## 7. The director: making it cinematic

The director is a client-side module (`js/app/director.js`) that turns the log into a shot list
before playback starts. It reads the whole log first, which is what lets it frame a moment before
it happens, the way an editor would.

### Beats and their weight

| Beat | Weight | Typical shot |
|---|---|---|
| Stage opens | 6 | Wide establishing shot, slow push in from the Captain's side. In space: starts on the flagship as the squadrons launch |
| First contact | 5 | Cut to the two units, shooter in the foreground |
| Orbital strike / walking barrage | 8 | High wide shot, screen shake, hold on the craters |
| Strafing run | 7 | Tracking shot along the row with the fighters |
| A unit is wiped out | 6 (enemy) / 8 (yours) | Punch in, brief slow motion on the last hit |
| Officer goes down | 10 | Punch in, slow motion, half a second of silence |
| Flank lands (first flank or rear shot from a flanking stance) | 7 | Cut to behind the flanking unit |
| Hidden unit reveals | 6 | Whip pan to the tile |
| Overwatch trap springs | 5 | Quick cut, no slow motion |
| Walker or AT-AT fires | 4 | Low angle on the walker (2D: tight crop from below) |
| Objective taken | 8 | Push in on the objective tile |
| Last stand (one of yours left, three or more enemies) | 9 | Slow orbit (2D: slow zoom) |
| Breakthrough (first of yours in the enemy's rear third) | 6 | Tracking shot |
| Victory / defeat | 10 | Pull back to wide, hold |

### Rules the director follows

- At most one cut every 1.5 seconds; a beat below the current shot's weight never interrupts it.
- Beats closer together than that are merged into one shot framing all of them.
- Between beats the camera goes back to a slow drifting wide shot ("general action") that keeps
  the densest fighting in frame.
- Slow motion at most once per turn, and never twice for the same kind of beat in a stage.
- Turns with no beat play at double speed in the wide shot, so long quiet stretches do not drag.
- Controls: pause, 1x / 2x / 4x, "tactical view" (fixed top-down, no cuts, every move shown),
  skip to result. The tactical view is also what the planner's map uses.

### In 2D

The battlefield is one canvas drawn in world coordinates; the camera is a transform (center,
zoom, small rotation, shake). A cut sets the transform instantly; a push or track eases it. Units
are the existing black-and-blue portraits as round tokens with a facing wedge and a member-count
ring; shots are tracers, strikes are flashes with a brief letterbox. This is enough for cuts,
punch-ins, slow motion and shake without any 3D.

### In Unity later

The shot list is renderer-independent: each shot is `{ from, to, frame: [tiles], style, dur }`.
A Unity client maps `style` to a Cinemachine virtual camera (wide, over-shoulder, low angle,
orbit, tracking) and plays the same list. The engine runs inside Unity through Jint, as the
Breach Team Unity build does, so the result and the log are identical to the web client's.

## 8. Build order

Each phase ends playable and tested. The live game keeps the lane engine until phase 4.

1. **Engine v6 behind a flag.** Maps data, move and range stats, stances, pathing, line of sight,
   the new log, beats. Tests and a simulator. No UI. The old engine stays as v5 for replays.
2. **Tactical view.** A plain top-down canvas replay of a v6 log in the offline dev build, plus
   the placement and stance planner.
3. **Balance.** Rerun the hull, order, Gambit and Deep Strike simulators against v6 with an
   Auto-place captain and a "good placement" captain. The gap between the two is the measure of
   how much placement matters; target is 10 to 15 points of win rate at difficulty 3.
4. **Director and release.** Shot list, camera, effects, sound hooks. Switch the live game to v6.
   Missions fought on v5 keep replaying on v5.
5. **Unity client** (when 3D assets exist). Same server, same saves, same log.

## 8a. Phase 1 as built (2026-12-08)

Built and tested; not used by the live game. `rules.js` still calls the lane engine.

- `js/engine/battle-map.js`: `simulateMap(input)`, same result shape as `simulate()`, so the
  aftermath code runs on it unchanged. The event list at the top of that file is the current
  format and replaces section 6 where they differ.
- `js/data/maps.js`: 10 maps (3 ground, 3 objective, 2 covert, 2 space). The design asked for
  about 16; the rest wait until the tactical view exists and maps can be looked at.
- `js/data/mapstats.js`: move, range, traits and default stance for every unit and enemy, the
  stance list and every tunable number.
- `test/map-engine.mjs` (part of `npm test`): 300 battles replayed from their logs alone, checking
  that no unit overlaps another, walks through a wall, shoots out of range or shoots a hidden unit,
  and that the log's casualty counts match the result. Plus cases for placement, Hold, the AT-AT,
  Heavy Weapons, hidden units, the objective, air support and the walking barrage.
- `test/map-sim.mjs` (`npm run map-sim`): map engine against lane engine on the same missions.

Where the build differs from the sections above:

- **Damage scale.** Every hit does 30% of the lane engine's damage (`MAP_DMG_PCT`). Undamped,
  stages ended in about 2 turns, because on a map the whole force fires every turn where a lane
  fight had 2 to 5 units a side shooting. At 30% a stage runs about 4 to 7 turns. This is a first
  setting, not a balance pass.
- **Plan format.** Placement is `place: [ per stage: { uid: [col, row] } ]`; stance and escort
  ride on each force entry (`force[i].stance`, `force[i].escort`); the strafing row is
  `airRow: [ per stage: row ]`.
- **Starfighters** relocate at least 2 tiles every turn and fire from where they end up. They do
  not yet fire mid-path.
- **Danger close** lands one strike a turn from turn 2 (the first turn nobody of yours is near the
  enemy, so there would be no danger). **Walking barrage** starts on the enemy's front column.
- **Hold and Overwatch**: a unit shot by something it cannot answer stops holding and goes after it.
  An Overwatch unit that used its reaction shot does not also fire on its own turn.
- **Roads** give half a move again, not a flat +1.
- **Facing**: emplacements (turrets) cover every side and cannot be flanked.
- **Enemies defend the objective**: they are placed on and around it. In practice it is captured
  only once its defenders have left or died.
- **Reserves** come on in the middle rows of their own edge.
- Not built yet: the new Gambit objectives, unrevealed "?" tiles on the mission card, maps tagged
  by environment. Those belong with the planner in phase 2.

What the simulator shows at this setting (150 missions per hull, no placement, default stances):

- Win rates sit within a few points of the lane engine on every hull (94 to 99% against 91 to 95%
  at all difficulties). That is a starting point for phase 3, not a result of tuning.
- Stances matter at the extremes: putting the whole force on Hold wins about half as often.
- The lighter plans tested (scouts flank, Heavy Weapons on overwatch) change almost nothing yet.
  Flank and cover shots are common in the logs (about a third and a fifth of all shots), but the
  default Advance already gets them. Making placement and stance worth the 10 to 15 points the
  design asks for is phase 3 work.
- A battle takes under 1 ms to simulate, so server cost is not a concern.

## 8b. Phase 2 as built (2026-12-08)

Map combat can be played in the offline dev build. The live game is unchanged.

- **How to turn it on:** start the dev server and open `http://localhost:4397/?offline=1&map=1`
  (`&map=0` turns it off again; the choice is remembered for the tab). The live site ignores the flag.
- **Rules:** `runMission(g, plan, now, { map: true })` fights on the map engine. Only the dev
  server passes that option; the Edge Function does not. The plan gains `place`, `stance`,
  `escort` and `airRow`. A stage's map is fixed by the mission's id (`stageMap` in `data/maps.js`),
  so the planner shows the same map the battle uses, with no change to saved missions.
- **Planner** (`js/app/planner.js`): each stage card shows its map with the enemy's starting
  positions and your own. Click a unit, then a tile in the blue columns, to place it; Auto-place
  clears your placements for that stage. Each committed unit has a stance menu (and an escort
  target when its stance is Escort). Walking barrage is in the bombardment menu, and a Ground
  Assault after a Space Battle lets you pick the row to strafe.
- **Tactical view** (`js/app/map-view.js`, drawing in `js/app/map-draw.js`): top-down playback of
  the log: moves along their paths, tracers, damage numbers, support strikes, reveals, the
  flagship beside Space Battle maps, and the same log panel, speed, pause and skip controls as
  the lane view. No camera yet; that is phase 4.

Not done in this phase: the new Gambit objectives, "?" tiles for hidden enemies on the planner
(hidden enemies are shown as "?" but always in their true position), dragging (placement is
click, then click), portraits on tokens (they show the unit's short code), and any phone layout work.

## 8c. Phase 3 as built (2026-12-08)

The balance pass. Still offline only (`?offline=1&map=1`); the live game is unchanged.

**Enemy strength is fitted per theater and hull.** `MAP_FOE_PCT` in `js/data/mapstats.js` scales enemy attack and toughness on the map; `test/map-fit.mjs` fits it so a bare ship on the default plan wins about 73 to 85% at difficulty 3. Difficulty 4 and 5 add a further percentage (`MAP_DIFF_PCT`; see 8e for today's values). Armored hulls needed 185 to 290% strength to be contested on the ground, which made every enemy a sponge, so ground stages field more enemy units instead (`MAP_FOE_COUNT_PCT`: 150%, 200%, 250% of the listed enemies on Arquitens, Victory, Imperial) and strength stays near 120%. The economy tables shared with the lane game were not touched.

**What a plan is worth** (`test/plan-sim.mjs`: a simulated Captain searches stances and placement on some seeds, scored on seeds it has not seen, difficulty 3, bare ship):

| Hull | Searched plan against the default |
|---|---|
| Raider | +9 |
| Arquitens | +4 (the default already wins 93%, so little headroom) |
| Victory | +12 |
| Imperial | +8 |

A random plan costs 12 to 20 points against the default. A searched plan also loses about 30% fewer men for good. No blanket plan (everyone on Assault, everyone flanking) beats the default, and everyone on Hold wins 18 to 39%. That is inside the 10 to 15 point target on three hulls; the Arquitens default is too safe and is the first thing to retune.

**Orders on the map.** The lane wording did not carry over, so each order was redefined (`MAP_ORDER_DESC`, shown in the planner):

- Shock assault: +1 move, +10% attack, +20% more against adjacent targets, -25 armor.
- Methodical advance: -15% attack, +30 armor, strong preference for cover. The first version restricted which tiles a unit could enter and cost 7 to 27 points of win rate; the restriction is gone.
- Fire orders carry no attack penalty. Kill the big guns picks the most firepower per hit point and no longer changes movement.
- ISB intercepts: hidden enemies shown, +2 speed, +50% on each unit's first shot of a stage.
- Orbital has a fourth mode on the map, the walking barrage.

All are roughly neutral trade-offs against By the book in `SD_MAP=1 node test/orders-sim.mjs`.

**Gambits.** `gambitForMap` adjusts the two limits that depend on fight length and force size: the round limit becomes a turn limit with 5 added, and the lean-force limit scales with the extra ground enemies plus up to 2. Success rates with one objective: Raider 72%, Arquitens 81%, Victory 61%, Imperial 70%. Still low and to be revisited: lean force on Victory (53%) and Imperial (35%), and two- and three-objective Gambits on those hulls (24 to 29%, 13 to 20%).

**Deep Strike.** With the mission table alone, runs on the map finished 46 / 50 / 9 / 20% (Raider to Imperial) against 35 / 36 / 31 / 43% on lanes. `MAP_RUN_PCT = [104, 106, 88, 92]` scales enemy strength for runs only and brings it to 40 / 39 / 35 / 43%.

**Simulators.** `SD_MAP=1` in front of `tier-sim`, `run-sim`, `orders-sim` or `gambit-sim` plays them on the map engine. `test/map-sim.mjs` compares map and lane; `test/map-fit.mjs` and `test/plan-sim.mjs` are new.

## 8d. Phase 4 as built (2026-12-08): the director

Built and playable offline (`?offline=1&map=1`). The live switch is prepared but **off**.

**The director** is `js/app/director.js`: `direct(events)` reads a whole map log and returns a shot list, a shot per log event that starts one (`byEvent`), and the turns with no beat (`quiet`). It is pure (no DOM), so a Unity client can use the same list. Each shot is `{ i, k, w, style, frame, follow, dur, cut, slow, shake, bars, cue }`. The rules of section 7 are enforced and tested (`test/director.mjs`, in `npm test`): no two cuts within 1.5 s, beats closer than that merge into one shot, a lighter beat never interrupts a heavier shot, slow motion at most once a turn and once per kind of beat per stage, quiet turns marked for double speed, every stage opens with a push in and closes with a pull back. Over 300 test battles: about 12 shots a battle, 5 of them cuts.

**The camera** is in `js/app/map-view.js`: a transform on the one canvas (center, zoom, a little rotation, shake), clamped so it never shows past the edge of the field. Cuts jump, pushes and tracking shots ease, a wide "general action" shot drifts over the middle of the fighting between beats. Slow motion and double speed are a tempo on the playback clock. Letterbox bars and a slow-motion tint are CSS. Tokens show the unit's black-and-blue portrait when the camera is close enough, for the units that have one.

**Controls:** a Cinematic / Tactical button beside Pause; the choice is remembered. Tactical is the fixed top-down view of phase 2.

**Sound hooks:** each shot carries a `cue` name and the playback fires a `sd:cue` window event with it. Nothing listens yet; there are no sound files.

**The live switch** is one constant, `MAP_COMBAT` in `js/data/version.js`, read by the Edge Function, the dev server and the client. With it on, every mission and Deep Strike run is fought on the map engine, the planner shows maps and stances, and the Codex describes map combat (terrain, flanking, objectives, stances). Missions already fought keep replaying on the lane engine. A rehearsal with it on locally passed the test suite and a Deep Strike mission planned and played at phone width. Measured cost: 1.3 ms a battle on average for 13 units at Imperial tier, 6 ms at worst.

The balance gaps listed in 8c were closed in 8e.

## 8e. Balance gaps closed (2026-12-08)

Still offline only; `MAP_COMBAT` is still off.

**Why the map felt harsher at the top.** On lanes each unit fights the unit opposite, so strength adds up in a straight line. On a map everyone can shoot at the same target, so an advantage compounds: upgrades are worth more and each step of difficulty bites harder. A half-upgraded Victory won 4% of difficulty-5 space missions on the map against 48% on lanes. A per-stage random swing in enemy strength (up to 20% either way) was tried and barely moved the odds, so it was dropped. The fix is in the difficulty table: `MAP_DIFF_PCT` is now 108% at difficulty 4 and 106% at difficulty 5 (was 105% and 112%).

Win rate, half-upgraded ship, default plan (`test/tier-sim.mjs`, which now has a half-upgraded row), lane / map:

| Hull | Space d4 | Space d5 | Other d4 | Other d5 |
|---|---|---|---|---|
| Arquitens | 88 / 88 | 72 / 71 | 71 / 80 | 42 / 49 |
| Victory | 83 / 61 | 48 / 15 | 61 / 69 | 38 / 30 |
| Imperial | 73 / 88 | 25 / 18 | 69 / 80 | 39 / 39 |
| Executor | 56 / 77 | 16 / 7 | 56 / 72 | 35 / 29 |

The map rewards upgrades more than lanes did. At difficulty 5 a maxed ship wins 35 to 75% on the map (35 to 75% on lanes), while a bare ship wins 0 to 5% (10 to 19% on lanes). Space at difficulty 5 on a half-upgraded Victory or Executor is the one place still well under its lane number.

**Arquitens.** Enemy strength raised (space 84 to 88, ground 104 to 109, objective 90 to 95). The default plan at difficulty 3 on a bare ship now wins 79% (was 93%) and a searched plan 95%, so planning is worth +16 (was +4). The other hulls are unchanged at +9 (Raider), +12 (Victory), +12 (Imperial).

**Lean-force Gambit.** Most of the reported gap was a fault in the simulator, not the game: `test/gambit-sim.mjs` was cutting the force to the lane limit while the game judged by the map limit. With that fixed, the limit is the lane number scaled by the extra ground enemies, plus one unit on every hull above the Raider. Gambit success, lane / map:

| Hull | 1 objective | 2 objectives | 3 objectives | Lean force |
|---|---|---|---|---|
| Raider | 66 / 65 | 47 / 51 | 38 / 34 | 82 / 76 |
| Arquitens | 73 / 80 | 54 / 54 | 46 / 48 | 70 / 84 |
| Victory | 65 / 63 | 35 / 36 | 30 / 33 | 72 / 78 |
| Imperial | 62 / 69 | 35 / 36 | 16 / 27 | 66 / 71 |

**Deep Strike** was refitted for the new values (`MAP_RUN_PCT = [104, 103, 88, 93]`). Runs finished, lane / map over 400 runs: Raider 38 / 36, Arquitens 37 / 34, Victory 34 / 33, Imperial 37 / 42.

**Orders** were rechecked and are still roughly neutral trade-offs (each within 3 points of By the book).

## 8f. Live (2026-12-08, Ver. 0.8.0)

`MAP_COMBAT` is on: every mission and Deep Strike run in the live game is fought on the map engine. Missions fought before the switch keep replaying on the lane engine. To go back, set `MAP_COMBAT` to false, sync, redeploy `fleet-api` and push.

## 9. Risks and open questions

- **Balance is a full redo.** Today's numbers assume every unit shoots every round. On a map,
  slow and short-ranged units lose turns walking. Expect several passes; the Deep Strike budgets
  were already sensitive to a 3% change.
- **Battle length.** 20 turns on a 10 x 6 grid with up to 13 units a side is far more events than
  a lane fight. The director's double-speed quiet turns and the skip button are how this stays
  under about 90 seconds a stage. Needs measuring.
- **Phone screens.** Dragging tokens onto a 10 x 6 grid is workable on a phone only with
  Auto-place as the default and tap-to-move as the alternative to dragging.
- **Server cost.** Pathing for 26 units over 20 turns is still small (hundreds of breadth-first
  searches on 60 tiles), but it should be measured inside the Edge Function.
- **Fog.** Only specific enemy types are hidden. Full fog of war is left out on purpose: the
  Captain plans from the briefing, and a plan-then-watch game with full fog is mostly guessing.
- **Decided 2026-12-08:** the AT-AT takes two tiles (section 3, "The AT-AT").
- **Decided 2026-12-08:** the flagship appears on the space map and is purely cosmetic for now;
  Rebel strikes on the flagship are a planned later event (section 3, "The flagship").

## 8g. Phase 5 started: Unity client (2026-12-08)

Project: `../star-destroyer-unity` (Unity 6000.5.5f1, URP, local git only so far). Same pattern as
the Breach Team Unity build. Its README has the layout and commands.

- **Engine.** `Tools/sync-engine.mjs` copies `js/{engine,data,game}` and `js/app/director.js`
  byte-for-byte; `bridge.js` is the only Unity-owned JS. They run in Jint. `Tools/EngineCheck`
  proves Jint equals Node on 18 fixtures (hash, result, event count, shot list). Run the sync and
  EngineCheck after every engine or data change here. Cost: about 100 ms per map battle in Jint
  (300 ms for a four-stage Executor mission), off the main thread.
- **Battle.** `Assets/Scripts/Battle/` replays the log in 3D with the web timings (`T` from
  director.js) and plays the director's shot list as real camera moves; Tactical is a free camera.
  HUD and result panel in UI Toolkit. `Cue(name)` is the sound hook; no sound yet.
- **Art.** One mapping file, `Assets/Resources/ArtMap.json` (`standIn: true` marks inexact
  matches). Ships: glTF models from the user's folder (through glTFast). Infantry and officers:
  Breach Team's rigged humanoids. Ground vehicles, walkers and turrets: primitive placeholders
  until models are found. Art is not in git; `Tools/sync-art.mjs` copies what is mapped.
- **Tested.** Offline demo battles only (`-sddemo`, `-sdtest`): 11 of 11 self-test battles ran
  clean across all hulls and theaters. The build prefers Direct3D 11 (the D3D12 player crashed on
  quit).
- **Not done.** Sign-in and the home screen are written but untested. Deploying a mission from
  Unity (the planner) is not built. Past missions cannot be replayed by any client: fleet-api has
  no action that returns a stored mission's input.

## 8h. Unity client: mission board and deploy planner (2026-12-08)

The Unity client now covers the main loop: board, planner (map mode), deploy, 3D battle,
after-action report, back to the refreshed board. Details and flags are in its README.

- **Planner logic is a second copy.** `Assets/StreamingAssets/engine/plan.js` in the Unity project
  is a DOM-free port of `js/app/planner.js`, `orders.js` and the after-action text. It calls the
  synced rules and data, but the planner flow itself is not shared with the web client: a change
  to the web planner (a new stance, limit or warning) must be repeated there. The server still
  validates every plan. EngineCheck's five planner fixtures check that Jint and Node build the
  same payload and fight the same battle from the same clicks.
- **Local testing.** `-sdapi http://localhost:<port>/fleet-api` (loopback only) points the client
  at `scripts/dev-server.mjs` and skips sign-in. `-sdflow` drives board, planner, deploy and
  result unattended.
- **Tested.** Against the dev server only: ground, space, three-stage, support purchase and a
  rejected plan; the replay hash matched the server on every deploy. All ended in wins.
- **Not in Unity.** Deep Strike, requesting new orders, Forces, kits, Armory, Requisitions, Records
  detail, officer leader assignment. Sign-in and a live deploy are still untested.

## 8i. Unity client: Forces, Armory, Requisition, new orders, leaders (2026-12-08)

Added to the Unity client behind an Orders / Forces / Armory / Requisition menu: requesting new
orders, the Forces screen (reinforce, dismiss, rename, recruit, kit slots, auto-equip), the
Armory (issue, scrap, scrap all Standard), all five Requisition packs with their reveals, and
officer leader assignment (reflected in the planner).

- **Second copy.** `Assets/StreamingAssets/engine/manage.js` in the Unity project ports the view
  logic of `forces.js`, `gear-ui.js`, `armory.js`, `requisition.js` and the `orders.js` toasts.
  Rules, costs and text still come from the synced modules, but a change to those web screens
  must be repeated there.
- **Server actions the client may send:** me, deploy, newOrders, recruit, reinforce, dismiss,
  rename, assignHero, equip, unequip, autoEquip, scrap, pack.
- **Tested.** Local dev server only: 183 checks per run at 1600x900 and 1920x1080, a run on a
  save without credits (refusals), and 23 Node-versus-Jint management steps in EngineCheck.
- **Not in Unity.** Flagship (upgrades, rooms, ship name), Deep Strike, Records detail, drag and
  drop in Forces and Armory, art on these screens, the requisition reveal animation.

## 8j. Unity client: Flagship, Deep Strike, Records (2026-12-08)

The Unity menu is now Orders, Forces, Armory, Requisition, Flagship, Deep Strike, Records, which
covers every web screen except the Codex.

- **Flagship:** systems and upgrades, special rooms, the Proving Action and promotion to the next
  hull, ship naming.
- **Deep Strike:** the whole run loop (launch, run screen with its own force and stock, run
  planner, deploy with hash check, spoils, abandon, summary).
- **Records:** the mission log and memorial, as on the web. No replay of old missions: the
  server returns no past reports.
- **Second copy.** `Assets/StreamingAssets/engine/strike.js` in the Unity project ports the view
  logic of `flagship.js`, `strike.js`, `records.js` and the ship-naming check; `manage.js` copies
  the `scope.js` action map for runs; `plan.js` copies the run wording of the planner and report.
- **Server actions added:** upgrade, buildRoom, nameShip, runStart, runPick, runAbandon,
  runDeploy, runEquip, runUnequip, runAutoEquip, runAssignHero.
- **Tested.** Local dev server only. Flagship flow 83 checks (1600x900 and 1920x1080); runs flow
  185 checks, 12 battles with 12 hash matches, including lost, abandoned and completed runs.
  EngineCheck: 55 Node-versus-Jint strike steps. Not pressed by any flow: runUnequip.

## 8k. Unity client: web card art, smaller squadrons (2026-12-08)

- **Card art.** `node Tools/sync-card-art.mjs` in the Unity project (also run by
  `sync-engine.mjs`) imports this repo's `art-data.js` and `art.js`, renders what `artFor` and
  `blueprintSheet` return with headless Edge, and writes white-on-transparent images to
  `Assets/Resources/CardArt/` (committed; 22 images at the time). New art ids or views here carry
  over by re-running it. `engine/cardart.js` asks the synced `art.js` which art an id has, so the
  Unity client shows art exactly where the web does: Forces unit, recruit and officer cards,
  Deep Strike run cards and retired ships, item cards, and the Flagship blueprint sheet.
- **Squadrons.** Fighter lengths in `ArtMap.json` are about 0.11 to 0.15 of a tile, and
  `UnitActor.LayoutShips()` lays each squadron out from the models' measured footprints so ships
  never intersect and the formation stays inside its tile.

## 8l. Unity client: Codex (2026-12-08)

- **No second copy.** `Tools/sync-engine.mjs` copies `js/app/codex.js` as-is and generates stand-ins
  for its four app imports from this repo's own source (`ui.js` esc and credits, `parts.js`
  ARM_WORD and token, `strike.js` rulesHtml; `el()` returns the HTML string, `MAPMODE` is true).
  The sync fails loudly if one of those pieces changes shape. `engine/codexview.js` turns the HTML
  into heading, paragraph, list and table blocks and throws on markup it does not know, so a new
  tag or style in the Codex shows up in the checks. `Codex.cs` draws the blocks.
- **Reach.** Last nav button, and from the sign-in screen without an account, with a way back.
- **Checks.** `EngineCheck` compares the Jint HTML and blocks with Node's; `-sdcodex` checks the
  screen at 1600x900 and 1920x1080. Jint's culture is pinned to en-US so `credits()` formats as an
  en-US browser does.
- **Stray commas fixed.** `codex.js` now joins `enemyBlocks`; the Unity client was re-synced the same day.

## 8m. Unity client: sound (2026-12-08)

- **What plays is one table.** `Assets/Resources/SoundMap.json` holds every sound, the defaults per
  arm (fire, hit, member lost, destroyed), per-unit overrides, and the event, director-cue, ambient
  and UI tables. A new unit id needs no entry. The web game still has no sound; the director's
  `cue` names in `js/app/director.js` are what the Unity client plays for camera shots.
- **Sources.** 42 files copied from the Breach Team Unity client (Kenney CC0 packs and that
  project's own synthesized clips); cannons, turbolasers, strikes, stings and UI sounds are
  synthesized at startup. No music.
- **Mixing.** 16 battle voices, 4 UI, 2 ambient beds, a limiter on the whole mix, cooldowns that
  stretch with playback speed, pause and skip silence the battle.
- **Settings.** Master, effects, ambient and mute in PlayerPrefs; a SOUND button in the header and
  in the battle HUD, M mutes in a battle.
- **Check.** `-sdaudio` measures real output (audible, no clipping, silent on pause and mute, voice
  cap) and that every unit id resolves to a sound. Nobody has judged it by ear yet.

## 8n. Imperial and Executor blueprint art (0.8.1, 2026-12-08)

- `art-ref/Imperial.jpg` and `art-ref/executor.jpg` are traced as `imperial` and `executor` (top,
  side, front), so both hulls now have card art and a full blueprint sheet on the web and, after
  a sync, in the Unity client. All five hulls have drawings.
- `tools/trace-art.py` gained three options (documented in `refs.json` `_help`): `chan` (judge by
  one color channel, for white lines on a blue gridded page), `fill` (everything inside the
  outermost outline is the subject, for a hull drawn as a thin outline) and `turn` (quarter-turn
  one view's crop, for a plan view drawn bow-down).
- `art-data.js` grew from 2.0 MB to 2.9 MB; the Imperial plan view alone is about 370 KB.

## 8o. Environment kits as a special case (0.8.2, 2026-12-08)

- `js/game/kits.js` (shared, no DOM): `kitChoices(save, unit, envId)`, `kitWorn`, `takesKits`.
  Kits are still ordinary armor items; this only adds a quicker way to issue them.
- **Planner.** Each infantry row has a kit dropdown ("No kit" plus every kit the unit wears or the
  store holds). A kit is issued with the normal equip action; "No kit" unequips the armor slot and
  re-issues the armor the kit replaced, if the swap was made on this screen and the item is still
  in the store. Works in a Deep Strike run from the run's stock.
- **Portraits.** `art.js` `unitArtId(u)`: infantry wearing a kit show the art whose id is the kit's
  item id (`kit_arctic` ...) when it exists. `art-ref/refs.json` has `photo` entries for the six
  kits (snowtrooper, sandtrooper, shoretrooper, magma_trooper, swamp_trooper, spacetrooper); they
  are skipped until the image is in `art-ref/`.
- **Unity client.** Same dropdown (under the kit note, since its left column is narrow) and the
  same portrait rule through the synced modules; `-sdmanage <dir> <name> kits` checks it.

## 8p. Unity client: kit portraits, walker models, gridless battles (0.8.3, 2026-12-08)

- **Kit portraits (web 0.8.3).** Six trooper photos keyed by kit item id (`kit_arctic` ...) in
  `PHOTOS`; infantry wearing a kit and the kit's item card show them, web and Unity.
- **Walker models (Unity).** `Tools/convert-stl.py` reduces the AT-AT and AT-ST STLs in `art-ref/`
  (3.1M and 2.0M triangles) to about 36k and 24k and writes `.glb` files to `Assets/Art/Vehicles/`
  (not in git; placeholders show when they are absent). Settings are in `ArtMap.json` `meshes`.
  `at_dp` uses the AT-ST as a stand-in. The STLs are ignored by this repo's `.gitignore`.
- **Gridless battles (Unity, drawing only).** The battlefield is one continuous surface with
  blended terrain, rock outcrops for blocking tiles and an objective ring; the planner keeps its
  grid. Moves follow the engine's path straightened and rounded (`PathSmoother.cs`), never closer
  than half a tile to a blocking tile, same duration and end position. Infantry turn instantly;
  vehicles and ships turn at capped rates (`ArtMap.json`), settling up to 1.5 s after the event.
  `-sdtest` fails on any motion violation.
- **Play copy.** The desktop shortcut runs `Builds/Play`, a copy that builds never write to, after
  a rebuild into `Builds/Windows` crashed a running game.

## 8q. Unity client: rigged, textured walkers (2026-12-09)

- **Source.** The AT-AT and AT-ST come from two CC0 Meshy models, downloaded as textured GLBs into
  `art-ref/` (ignored by git). `Tools/convert-stl.py` reads the GLB, reduces it with its texture,
  and cuts it into rigid parts at the joints listed in `ArtMap.json` `meshes.<model>.rig`
  (AT-AT 16 parts, AT-ST 12). `at_dp` reuses the AT-ST with a lighter tint.
- **Animation (`WalkerRig.cs`, drawing only).** Feet plant on the ground and step (two-bone IK;
  four-beat AT-AT gait, two-beat AT-ST gait), the head aims within its limits, shots leave the
  chin guns with recoil, hits shudder, and a destroyed walker buckles (AT-AT) or topples (AT-ST).
  A model without rig nodes is drawn static.
- **Walk speed.** A unit entry's `stepMs` in `ArtMap.json` sets how long it is drawn taking per
  tile: AT-AT 750 ms, AT-ST and AT-AP 950 ms, everything else the web's 150 ms. Battles with
  walkers play longer; the event log and results are unchanged.
- **Checks.** `-sdtest` prints a `RIG` line and fails on a planted foot off the ground, a NaN
  transform, a head past its limit or a shot leaving from anywhere but the gun.

## 10. Map engine 9: large maps by hull (0.12.0, 2026-12-13)

Engine 9 changes the battlefield, not the units' tables. Battles fought on engines 7 and 8 replay
byte-identically on the original maps (1200 frozen battles and the 300-case regression hash
`4d09511b` checked), so everything below is gated on `engineVersion >= 9`.

### Maps and size classes

The flagship's tier picks the size class (`data/maps.js mapClassFor`): Raider and Arquitens fight
on class 1, Victory, Imperial and Executor on class 2. Class 0 is the original maps.

| Theater | Class 0 | Class 1 | Class 2 |
|---|---|---|---|
| Space Battle | 10 x 6 | 20 x 12 | 30 x 18 |
| Ground Assault | 10 x 6 | 20 x 12 | 30 x 18 |
| Objective | 7 x 5 | 14 x 10 | 21 x 15 |
| Covert | 6 x 4 | 12 x 8 | 18 x 12 |

22 hand-drawn maps in `data/maps-large.js`: three per theater per class (two for Covert). Every
passable tile connects to every other, Ground and Objective maps have exactly one `O` (inside the
enemy's deploy zone), and space maps keep a `flagship` row range with columns 0 and 1 clear for the
flagship that a later version puts on the left edge. `test/data-check.mjs` checks all of this,
plus that each deploy zone holds the hull's whole deployment cap (36 on class 2).

Deploy zones: `deployCols(w)` is 2 or 3 columns on the original maps and 18% of the width after
that (14 and 18 wide: 3; 20 and 21: 4; 30: 5).

### One scale per class (`data/mapstats.js MAP_CLASS`)

| | Class 0 | Class 1 | Class 2 |
|---|---|---|---|
| move and range | 100% | 150% | 200% |
| turn limit | 20 | 24 | 28 |
| Lightning Strike, extra turns | 0 | 1 | 1 |
| strafe rows, barrage columns (`band`) | 1 | 2 | 3 |
| meters per tile (`mpt`) | (1 tile) | 200 | 160 |
| longest footprint (`maxLen`) | 1 | 4 | 5 |

Move and range are scaled in one place, as the stage starts: `scaleTiles(n, pct)` rounds half up,
keeps anything above 0 at 1 or more, and keeps 0 at 0 (emplacements never move). The unit tables,
the planner's numbers and the Codex all derive from it.

Turn limits come from runs with no limit at all: on the default plan 99% of the stages the Captain
wins are won by turn 18 (class 1) and 17 (class 2); on slow plans (everyone holding, heavies on
overwatch) 24 and 28 keep all but 1 to 2% of the stages those plans win at all.

Tile-distance constants, scaled or kept (class 1 / class 2):

| Constant | Decision | Value |
|---|---|---|
| High-ground range bonus | scaled like range | +2 / +2 |
| Point blank (adjacent) | scaled like range | 2 / 2 tiles |
| Hidden units revealed within (`REVEAL_RANGE`) | scaled like range | 3 / 4 |
| Objective clear of enemies within (`HOLD_CLEAR`) | scaled like move | 3 / 4 |
| Starfighter's shortest pass | scaled like move | 3 / 4 |
| Enemy guard radius around the objective | scaled like move | 5 / 6 |
| Strafing run rows, walking barrage columns | map factor (`band`) | 2 / 3 |
| Turns on the objective that win (`HOLD_TURNS`) | kept | 2 |
| Flank waypoint reached within | kept | 2 steps |
| Danger close radius | kept | 1 |
| Overwatch, escort | no tile constant | (follow range and move) |

### Capital ships (arm `capital`)

- **Footprint.** A capital ship is `footprint(meters, class)` tiles long, one tile wide:
  meters / mpt rounded, at least 1, at most `maxLen`. Hulls and enemies carry `meters`. On these
  maps the Munificent (825 m) is 4 tiles on class 1 and 5 on class 2; the GR-75, CR90, Pirate Gunship and
  System Patrol Craft stay at 1 tile. The Victory and larger would be clamped to `maxLen`; the
  flagship is not on the map yet.
- **Turning.** Facing is persistent. In one activation a capital ship makes at most one quarter
  turn (left or right, never about), pivoting about its middle tile, then moves 0 to `move` tiles
  straight ahead. It never moves sideways or backward, and its facing changes nowhere else (shots
  do not turn it). Of the plans that put a target in its arcs it takes the fewest tiles moved, then
  no turn, then straight before left before right; with nothing in reach it takes the plan that
  brings its guns nearest the enemy, with its bow toward the nearest of them. A ship told to hold
  only turns in place.
- **Arcs.** It fires from its middle tile (`anchor - dir * floor((len - 1) / 2)`), range and line
  of sight measured from there, only at targets in its front or flank arc (`arcOf`), never astern.
  Reaction fire follows the same rule.
- **Arrival.** Reserves arrive with their full length on the map, the front tile `len - 1` in from
  the edge.

Walkers keep engine 8's rules; their length (2) is now in the log too.

### New fields

Input:

| Field | Type | Meaning |
|---|---|---|
| `mapClass` | int 1 or 2 | size class of the maps; with `engineVersion` 9 and no `map` on a stage, the stage map is drawn from that class |

Data: `meters` (number) on every hull (`data/hulls.js`) and every enemy (`data/enemies.js`).

Events (engine 9 only; older logs are unchanged):

| Event | Field | Type | Meaning |
|---|---|---|---|
| `stage` | `cls` | int | the map's size class |
| `stage` | `mpt` | int | meters per tile (0 on class 0) |
| `stage` | `turns` | int | the stage's turn limit |
| `stage` | `p[].len`, `e[].len` | int, only when > 1 | tiles long, back from `c, r` against the facing |
| `arrive` | `len` | int, only when > 1 | as above |
| `turnTo` | `c`, `r` | int | the front tile after the turn (a capital ship's front moves when it pivots about its middle); walkers too |

`move` events for a capital ship are one tile each, straight ahead.

### Speed

Path searches are now a generation-stamped Dijkstra on a binary heap (no clearing between
searches; ties broken exactly as the old linear scan did), with step costs cached per movement
profile per stage, line of sight cached per tile pair, distance fields shared per profile until a
side moves, and target scans narrowed to enemies within reach. Results are identical for engines
7 and 8. Milliseconds per battle in Node: the frozen set (1200 real engine 7 and 8 battles, original
maps) before and after, and engine 9 on the large maps through `test/map-sim.mjs` (default plan;
Executor through a half-upgraded mission sample, not in map-sim):

| Hull | engines 7/8, 0.11.1 | engines 7/8, 0.12.0 | engine 9, 0.12.0 |
|---|---|---|---|
| Raider | 0.35 | 0.09 | 0.36 (20 x 12) |
| Arquitens | 0.39 | 0.16 | 0.49 (20 x 12) |
| Victory | 0.68 | 0.35 | 1.78 (30 x 18) |
| Imperial | 1.86 | 0.70 | 4.14 (30 x 18) |
| Executor | 4.05 | 1.58 | about 6.7 to 8 (30 x 18) |

map-sim on the original maps before this change: Raider 0.24, Arquitens 0.36, Victory 0.70,
Imperial 2.44 ms. Engine 9 on the largest maps stays within 2.6 times that.

### Re-fit

`MAP_FOE_PCT`, `MAP_FOE_BARE` and `MAP_RUN_PCT` were refitted by paired simulation: the same
missions and forces fought on engine 8 and the original maps, and on engine 9 and the large maps,
with the engine 9 strength searched until both win equally often (per hull, theater and upgrade
level), then checked against `test/tier-sim.mjs` and `test/run-sim.mjs`. The 0.9.0 tables stay as
`*_V8`. One structural change remains: on the original maps a fast unit closes and fires on its
first turn; on the large maps the gap between deploy zones is more than one turn's move plus
range, so the side that closes first is often fired on first. The re-fit compensates on average,
not per encounter.

### Clients

Web: `map-draw.js` takes a smaller tile floor on large maps (30 x 18 fits a phone at about 9 px a
tile; text on tokens is dropped below 14 px), draws a capital ship as a hull of its length and
animates its quarter turns about the middle tile; tracers leave from amidships. Unity: not yet
updated for engine 9 (it must read `len`, `cls`, `turns`, the `turnTo` position, and fire capital
ship shots from the middle tile).

## 11. Map engine 9: the flagship fights, walkers share, enemies flee (0.12.0, 2026-12-13)

Three rule changes, all inside engine 9 (gated on `engineVersion >= 9`; engines 7 and 8 replay bit for bit,
frozen hashes `4d09511b` and `fb95f6a7` unchanged). Code: `js/engine/battle-map.js`, data in
`js/data/hulls.js` (`FLAGSHIP`, new tracks), `js/data/mapstats.js` (point defense, fleeing, loot floor),
`js/data/enemies.js` (`hyper`, `vs.capital`), save and report in `js/game/rules.js`.

### AT-ATs share tiles with infantry and heroes

A walker (`ms.big`) lives on its own occupancy layer. Infantry and heroes (arm `infantry`/`hero`) may stand on a
walker's tiles and a walker may stand over them, from deployment on; nothing else shares. A tile with a walker
still blocks line of sight. An infantry unit standing under a walker counts as "behind" it (in its cover) like one
directly behind its rear tile. Pressing forward, a walker walks over friendly soft units instead of swapping
them behind it. Objectives count either layer. Everything else (cover, rough, two-tile body, turning) is engine 8.

### The flagship in Space Battles

The flagship fights every Space Battle that the Captain sends at least one unit to (conceding the sky is
unchanged: no fighters, no flagship). It is a capital ship on side `p` with force index `input.force.length`
(not in `force`, not in the returned units), placed before the squadrons:

| Hull | Hull points | Attack | Shots a turn | Armor | Speed | Launched a turn |
|---|---|---|---|---|---|---|
| Raider | 300 | 55 | 1 | 50 | 4 | 1 |
| Arquitens | 600 | 70 | 1 | 60 | 3 | 1 |
| Victory | 1400 | 95 | 2 | 75 | 2 | 2 |
| Imperial | 2600 | 120 | 3 | 90 | 2 | 3 |
| Executor | 6000 | 160 | 4 | 110 | 1 | 4 |

- Move 1, range 5 before the class scale (`FLAG_MOVE`, `FLAG_RANGE`); capital ship turning and arcs (section 10).
  Footprint `footprint(meters)` (capped at the deploy depth so the bow fits the zone: Raider 1, Arquitens 2,
  Victory and bigger 5 on the largest maps); `vlen` is the unclamped length a client draws, the stern overhanging
  the map edge.
- Turbolaser Batteries: +10% attack a level (`TURBO_ATK_PCT`). Deflector Shields (new track): +10 armor a level.
  Doctrine and support attack modifiers do not apply to it; fire orders and the first-shot intel do.
- Extra shots: each shot picks its target afresh (same rules as any unit), only within the firing arcs; the
  steady-fire bonus applies to all of them when it did not move.
- Stance: `hold` (default) never moves forward but may quarter-turn in place to bring guns to bear, and is never
  roused; `advance` moves on the enemy like any capital ship.
- Placement: `input.place[i].flagship = [c, r]`, its bow tile, facing east, every tile inside the deploy zone.
  Absent or invalid: stern on column 0 in the middle row (then the nearest row that takes it, alternating below
  and above), else the first fit scanning columns from the back, rows top down; no fit at all: it stays out.
- Hangar: the first `launch + flight level` squadrons in launch order (`input.launch[i]`, uids; unknown or
  missing ones fall back to force order) start on the map; the rest wait in the hangar and launch that many a turn
  from turn 2, each on the free tile nearest the flagship's middle tile (Chebyshev distance, then lowest tile
  index). Hangar squadrons count as alive for withdrawal and stage results.
- Point-Defense Batteries (new track): once a turn, as a reaction, the flagship fires at an enemy starfighter that
  moves (any step, including its last) within `PD_RANGE` 2 tiles (scaled by the class) of its nearest tile: attack
  `PD_ATK` 50 at `PD_PCT` 100% per level, all round, no line of sight. Logged as a `shot` with `k` bit 64.
- Flight Control (new track): one more squadron launched a turn per level.
- Y-wings and Hyena bombers do 150% against capital ships (`vs.capital`).
- Hull: starts at `floor(hp * hullPct / 100)`; under repair (`repair > 0`) at most half and half attack.
  Damage carries from one space stage to the next. Its hull points stay out of the withdrawal sums.
- **Crippled**: hull points at 0. Event `crippled`, beat `crippled` (weight 10), the stage and the mission are lost
  on the spot (result `loss`, ahead of the withdrawn and sky-lost checks).

### Hyperspace-capable enemies flee

`hyper: true` on every enemy capital ship and on X-wings, A-wings, Y-wings, Z-95s and Uglies. At the end of every
turn from turn `FLEE_FROM_TURN` 3 of a Space Battle, when the HP left of the enemies not gone (reserves included)
is under `FLEE_HP_PCT` 40% of what the stage started with, each hyper enemy alive and on the map rolls in index
order: `FLEE_PCT` 35% to jump out (lifted from the map, gone, not destroyed; event `flee`, beat `flee` weight 7 on
the first jump of a stage). Gone enemies do not keep a stage alive. The fled share is the threat points that fled
over the threat points of every Space Battle fought; loot (salvage, gear drops including guaranteed ones,
artifacts) rolls at `lootPctFor(fledPct) = max(25, 100 - fledPct)` % of normal. Gambit items and card drops are
not cut.

### Save, repair and upgrade loss (save version 7)

- `ship.hullPct` (0..100, default 100), `ship.repair` (missions left under repair, default 0), tracks `shields`,
  `pd`, `flight` (default 0). `migrate` fills them on a version 6 save (and on a Deep Strike's ship) and keeps
  everything else. The new tracks count toward "every system maxed" for the Proving Action.
- After a mission that did not cripple it: hull carries the damage taken (not the repair cap), then every
  completed mission (space or not) patches `hullRepairPct = floor(34 * 100 / timerPct)` points and ticks `repair`
  down by one.
- Crippled: `hullPct` 25 (`FLAG_CRIPPLED_PCT`; no patch that mission, so it fights the next space battle at a quarter hull), `repair =
  max(2, floor((4 * timerPct + 50) / 100))`, and, unless it was already under repair, `FLAG_LOSS[tier]` (1, 1, 2, 2, 2)
  upgrade levels are destroyed: each pick with the mission seed's rng (`seed ^ 0x0f1a6c5d`) among tracks above 0
  whose loss still leaves every unit and officer a berth, re-evaluated per pick (one track may lose twice).
- Deep Strike runs the same rules on the run's ship.

### Interface changes (for the Unity client)

Input (engine 9): `ship = { turbo, survival, hull, tracks: { turbo, shields, pd, flight }, hullPct, repair,
stance: 'hold'|'advance' }`, `place[i].flagship = [c, r]`, `launch = [per stage: [uid...]]`. Deploy plan:
`plan.place[i].flagship`, `plan.stance.flagship` ('advance' or absent), `plan.launch[i]`.

| Event | Field | Meaning |
|---|---|---|
| `stage` | `flag: { u, c, r, f, len, vlen, hp, max, stance }` | the flagship when it fights: index, bow tile, facing, tiles in play, tiles drawn, hull points left and full |
| `stage` | `launch: { per, q: [u...] }` | squadrons launched a turn, and the hangar queue in launch order |
| `arrive` | `from: 'hangar'` | a squadron launched from the flagship |
| `shot` | `k & 64` | a point-defense reaction shot |
| `crippled` | `u, c, r` | the flagship's hull is gone; the mission is lost |
| `flee` | `s: 'e', u, c, r` | an enemy jumps to hyperspace |
| `beat` | `k: 'crippled'` (10), `k: 'flee'` (7) | for the director |

Result: `flagship: { max, start, left, crippled }` when it fought; `fledPct`; `stages[i].fled = [enemy index...]`,
`stages[i].fledPct`. Report: `flagship: { fought, max, start, left, crippled, hullPct, repair, lost: [{ track,
from, to }] }`, `fled: { pct, lootPct, units: [{ stage, type }] }`.

Hashes: engine 9 determinism `3cfb4a06` (was `b5c4f559`), engine 9 flagship determinism `7e41d9c3` (`abab8fb5` after section 12), engine 9 map
regression `c23c380c` (was `0aab500f`), flagship regression `e36e2ae1` (`b2780448` after section 12).

### Measured (150 space-only missions a cell, half-upgraded systems, before -> after, win %)

Superseded: section 12 changes the flagship's numbers (table above), adds the break-off and retunes enemy strength.

| Hull | diff 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Raider | 99 -> 100 | 99 -> 100 | 99 -> 100 | 83 -> 100 | 50 -> 89 |
| Arquitens | 100 -> 100 | 100 -> 100 | 100 -> 100 | 95 -> 100 | 83 -> 61 |
| Victory | 100 -> 100 | 100 -> 100 | 100 -> 100 | 82 -> 100 | 47 -> 99 |
| Imperial | 100 -> 100 | 100 -> 100 | 100 -> 100 | 79 -> 100 | 17 -> 97 |
| Executor | 100 -> 100 | 100 -> 100 | 100 -> 100 | 92 -> 99 | 19 -> 91 |

The flagship was crippled in none of these missions (also with the new tracks at 0, and at 25% hull under
repair). Enemy strength was deliberately not re-tuned: at today's numbers the flagship is close to invulnerable
and lifts hard space battles a long way, and enemies flee in 1 to 95% of missions (most on the big hulls at high
difficulty). A later balance pass should look at both. Speed is unchanged within noise (Executor 6.1 ms a battle).

### Clients

Web: the replay draws the flagship as a hull to scale (in-play tiles shaded, stern overhanging), with a hull bar,
hangar launches, point-defense tracers (yellow), a crippled banner and a hyperspace streak; the planner shows it
on each Space Battle map (click it, then a tile, to move its bow), a stance select and the launch order; infantry
can be placed under an AT-AT. The Flagship screen shows hull %, repair state and the three new tracks; the
after-action report shows the hull, crippling, destroyed upgrades and fled enemies with the loot cut. Unity: not
yet updated.

## 12. Difficulty pass: wiped units, what the stars mean, a lighter flagship (0.12.0, 2026-12-13)

The owner's brief: losing a whole squad or squadron must be a real thing; 1 star no risk, 2 light risk, 3 noticeable
losses, 4 and 5 need planning (escorts, overwatch, setup, the right support) to avoid heavy losses. Engines 7 and 8 are
untouched (hashes `fb95f6a7`, `4d09511b`); the engine 9 tests without a flagship are unchanged (`3cfb4a06`, `c23c380c`).

### Wiped units (`data/combat.js WIPED_DEATH_PCT`, `engine/aftermath.js`)

- A unit **wiped out** (it lost members and nobody who went is standing at the end) rolls every fallen member at
  85% on a won mission, 95% on a lost or withdrawn one, whatever the arm, instead of `DEATH_PCT`. Survival (gear,
  Medevac, the Bacta Ward) still takes points off; the result stays between `MIN_DEATH_PCT` and 95%. Units with a
  survivor keep the old odds. The aftermath marks such a unit `wiped: true`, and so does the report's loss entry.
- The rolls stay per member, so a wiped unit is destroyed outright with probability 0.85^n or 0.95^n (a 6-man squad
  38% / 74%, a TIE element of 2: 72% / 90%, a 10-man squad 20% / 60%); the rest keep the unit alive on those pulled out.
- **Destroyed for good** is the old rule (`rules.js runMission`): nobody left at all, aboard or recovered. The unit
  leaves the roster and goes on the Memorial with its veterancy; its berth is free; an officer leading it is relieved
  (the officer's own roll is unchanged: certain hit, 60% death when the unit was wiped); its gear is lost, or salvaged
  at `SALVAGE_PCT` on a won mission. Members left aboard (wounded before the mission) keep a wiped unit alive.
- After-action report (web `battle-view.js`): a red "Destroyed for good" banner naming the units, the line reads
  "destroyed for good ... Struck from your forces: its berth is free, its rank is gone"; a wiped unit that survives reads
  "wiped out" with who keeps it alive.

### The flagship cannot hold the sky alone (`battle-map.js`, `data/mapstats.js FLAG_ALONE_TURNS`)

Engine 9 only. With no squadron left (on the map or in the hangar), the flagship fights on for at most
`FLAG_ALONE_TURNS` (2) more turns; then event `{ t: 'breakoff', u }` and the stage is lost (`stageEnd 'lost'`),
afloat. Before this a lone flagship won most hard space battles by itself, so space win rates did not move with
difficulty while squadron losses did.

### Tables (old -> new)

`FLAGSHIP` (`data/hulls.js`; hp / atk / armor / shots / spd / launch):

| Hull | before | after |
|---|---|---|
| Raider | 300 / 55 / 50 / 1 / 4 / 1 | 200 / 45 / 45 / 1 / 4 / 1 |
| Arquitens | 600 / 70 / 60 / 1 / 3 / 1 | 360 / 55 / 50 / 1 / 3 / 2 |
| Victory | 1400 / 95 / 75 / 2 / 2 / 2 | 700 / 70 / 60 / 1 / 2 / 2 |
| Imperial | 2600 / 120 / 90 / 3 / 2 / 3 | 1200 / 85 / 70 / 2 / 2 / 4 |
| Executor | 6000 / 160 / 110 / 4 / 1 / 4 | 2400 / 100 / 80 / 3 / 1 / 6 |

Enemy strength on a stage (`foePct(tier, theater, diff, tpl, faction)`) = `MAP_FOE_PCT` (unchanged) x `MAP_DIFF_PCT`
x `MAP_TPL_PCT` x `MAP_FACTION_PCT`, then (as before) the ship's `scale` and, in Deep Strike, `MAP_RUN_PCT`.

- `MAP_DIFF_PCT`: was one row for every hull and theater, `[100, 100, 100, 108, 106]` by difficulty 1..5 (kept as
  `MAP_DIFF_PCT_V8`). Now by theater and hull (Raider .. Executor), difficulty 1..5:

| | Raider | Arquitens | Victory | Imperial | Executor |
|---|---|---|---|---|---|
| space | 74 81 98 245 252 | 115 153 170 229 192 | 77 96 105 142 113 | 48 64 87 123 102 | 38 60 81 117 98 |
| ground | 170 209 209 229 187 | 153 158 150 150 145 | 98 145 167 188 167 | 52 68 89 105 92 | 38 58 81 109 91 |
| objective | 93 117 142 128 116 | 89 111 119 117 100 | 78 78 98 105 87 | 156 213 258 277 245 | 78 111 142 170 144 |

  Difficulty also still sets the enemy budget (`DIFF_PCT`, unchanged, as are rewards), so a lower factor at 5 stars
  than at 4 can still mean a stronger enemy.
- `MAP_TPL_PCT` (new; multi-stage missions, by hull): hideout 106 101 103 94 52, garrison 111 113 105 101 73,
  assault 100 111 103 75 55, subjugate 100 100 101 81 62. The deploy cap is shared by every theater of a mission, so on
  the big hulls a multi-stage mission brings far fewer infantry to each surface stage than a single-stage one.
- `MAP_FACTION_PCT` (new; by theater, faction, hull): space rebels 62 105 107 114 115, pirates 103 74 95 88 94,
  planetary 100 105 102 99 101, droids 142 102 94 95 101; ground rebels 124 96 115 114 121, pirates 83 72 89 92 98,
  planetary 94 88 95 92 94, droids 95 79 94 100 107; objective rebels 112 110 107 107 114, pirates 93 93 81 83 86,
  planetary 109 107 107 100 105, droids 99 109 98 101 105. Before it, the same stars ranged from 0% (pirates holding a
  building against a Victory at 5 stars) to 90%+ (rebels) for the default Captain.
- `MAP_RUN_PCT`: 117 77 77 86 -> 99 76 66 72. Deep Strike finish rates (run-sim captain, 360 runs a hull): Raider 29%,
  Arquitens 42%, Victory 41%, Imperial 43% (targets 28 / 38 / 40 / 47).

### How it was fitted (`test/difficulty-fit.mjs`, `test/difficulty-sim.mjs`)

Both run on worker threads (about 26) with common random numbers. The ship is half-upgraded with every berth
filled (`fixtures.mjs stock`), no officers, no Covert Operations; every mission goes through `rules.js runMission`.

- **default** Captain: autoPick, default stances and orders, automatic placement, fight to the last.
- **skilled** Captain: for each mission, a greedy pass over a small grid, each candidate scored on 3 private seeds
  (win first, then the share of members lost for good), the best plan then fought on the mission's own seed: base =
  launch order strongest squadron first; then support (none / Extra munitions / Medevac / ISB intercepts / Ordnance
  with a Ground Assault), doctrine (book / shock / methodical), fire (lanes / focus / big guns), orbital (spread /
  concentrate / walking barrage, with a Ground Assault), stances (default / range 5+ units on overwatch / infantry
  escort the walkers / both), flagship hold / advance (with a Space Battle), retreat (never / at heavy losses).
- Fits, in order: `MAP_FACTION_PCT` on single-stage missions forced to each faction (wins at 4 and 5 stars summing to
  69 + 49); `MAP_DIFF_PCT` on single-stage missions (largest strength with default wins >= 99.5 / 96.5 / 88.5 / 69 /
  49% and, up to 3 stars, members lost <= 1.5 / 6.5 / 20%); `MAP_TPL_PCT` (multi-stage wins at 3 to 5 stars summing to
  the same targets); then a hand nudge at 5 stars on the Raider and Executor. `MAP_RUN_PCT` by bisection on run-sim.

### Measured (100 missions per mission kind per cell; win % / members lost for good % / units destroyed per mission)

Flagship crippled: 0.0% of space missions in every cell, both Captains, with a full hull every mission. Superseded by
"Second part" below (the flagship's hunters, her hull carried between missions).

| Hull | Stars | default | skilled |
|---|---|---|---|
| Raider | 1 | 100 / 1.4 / 0.00 | 100 / 0.9 / 0.00 |
| | 2 | 100 / 6.5 / 0.02 | 100 / 3.8 / 0.01 |
| | 3 | 93 / 20.5 / 0.06 | 97 / 9.6 / 0.01 |
| | 4 | 70 / 45.9 / 0.53 | 88 / 23.1 / 0.24 |
| | 5 | 46 / 57.3 / 0.63 | 73 / 27.7 / 0.30 |
| Arquitens | 1 | 100 / 1.5 / 0.00 | 100 / 0.8 / 0.00 |
| | 2 | 100 / 6.6 / 0.03 | 100 / 3.7 / 0.01 |
| | 3 | 97 / 17.9 / 0.16 | 99 / 10.5 / 0.08 |
| | 4 | 69 / 50.1 / 1.01 | 84 / 27.9 / 0.37 |
| | 5 | 48 / 63.8 / 1.34 | 71 / 35.9 / 0.58 |
| Victory | 1 | 100 / 1.4 / 0.00 | 100 / 0.8 / 0.00 |
| | 2 | 100 / 6.2 / 0.00 | 100 / 3.1 / 0.00 |
| | 3 | 100 / 18.5 / 0.14 | 100 / 9.3 / 0.03 |
| | 4 | 68 / 60.7 / 1.92 | 86 / 35.6 / 0.62 |
| | 5 | 50 / 66.8 / 2.35 | 75 / 39.5 / 0.78 |
| Imperial | 1 | 100 / 1.4 / 0.00 | 100 / 0.7 / 0.00 |
| | 2 | 100 / 6.1 / 0.08 | 100 / 3.0 / 0.02 |
| | 3 | 100 / 20.5 / 0.88 | 100 / 11.4 / 0.27 |
| | 4 | 70 / 61.6 / 5.64 | 88 / 40.3 / 2.00 |
| | 5 | 48 / 72.5 / 7.75 | 74 / 47.1 / 2.80 |
| Executor | 1 | 100 / 1.2 / 0.00 | 100 / 0.6 / 0.00 |
| | 2 | 100 / 5.8 / 0.11 | 100 / 2.9 / 0.01 |
| | 3 | 100 / 20.1 / 0.99 | 100 / 10.5 / 0.20 |
| | 4 | 66 / 61.7 / 7.60 | 89 / 37.5 / 2.22 |
| | 5 | 47 / 69.7 / 10.20 | 79 / 43.2 / 3.06 |

By mission kind (default, 4 stars) most kinds sit within 6 to 10 points of the hull's figure; the widest are
Raider garrison 58 and Victory blockade 86. Per kind and faction, cells of 15 to 50 missions still spread 10 to 20
points, much of it sampling noise.

Other measurements (default Captain): turns per stage Raider 7.4, Arquitens 7.6, Victory 8.2, Imperial 8.6,
Executor 9.2. Space missions with an enemy jump to hyperspace (share of their threat that fled), by stars 1..5:
Raider 4-9% (4-9%), Arquitens 7-13% (5-12%), Victory 2 / 12 / 35 / 52 / 45% (2-29%), Imperial 8 / 31 / 55 / 46 / 36%
(7-27%), Executor 17 / 43 / 63 / 52 / 45% (12-24%); the flee rules are unchanged. Milliseconds per battle (Node, one
thread, 80 default missions of every kind and difficulty, before -> after this pass): Raider 0.37 -> 0.28, Arquitens
0.57 -> 0.81, Victory 2.22 -> 2.01, Imperial 3.80 -> 4.19, Executor 8.25 -> 8.04.

### Where it misses, and why

- **3 stars wins too often** on the Victory and up (100% against 85-92; Raider 93, Arquitens 97). Losses there are
  already at the top of the 12-20% band, and big battles are nearly deterministic: the strength at which they start
  to be lost is only a few percent above the one where the losses reach 20%. Fitted to the loss cap.
- **Members lost at 4 and 5 stars** are 46-73% for the default Captain (target 25-35 / 35-50) and 23-47% skilled
  (target 10-18 / 15-25). A fight to the last ends with one side gone, so every lost mission costs nearly everyone
  sent (wiped units at 95%); with 30-50% of missions lost the floor alone is 30-50%. Only withdrawal orders or a
  rule that ends lost fights earlier would bring this down.
- **Units destroyed per mission** on the Imperial and Executor (5.6-10 at 4-5 stars) are far above 0.6-1.8: they
  deploy 24 and 36 units; per unit sent the rate matches the small hulls.
- **Flagship crippled** never happened in these runs (measured with a full hull every mission). Holding station (the
  default) she was not reached before the squadrons decided the fight. Fixed in "Second part" below.
- The skilled Captain is clearly ahead at 4 and 5 stars (+14 to +27 points of wins, about half the losses), at the
  low end of the 85-90 / 70-80 targets.

### Second part: the flagship's hunters and her hull carried between missions

Crippling (and the upgrades it destroys) is a decided feature, so 0% would not do. Engine 9 only; engines 7 / 8 and the
engine 9 battles without a flagship are unchanged (`fb95f6a7`, `4d09511b`, `3cfb4a06`, `c23c380c`).

**Targeting rule** (`battle-map.js`, `hunts(u)`): in a Space Battle with the flagship afloat and on the map, an enemy
unit hunts her when it is a capital ship or has an attack bonus against capital ships (`vs.capital`: Y-wings, Hyena
bombers). A hunter:
- picks her first whenever she is among the targets it can shoot from where it fires (`pickTarget`: the same `canShoot`,
  and for a capital ship the same arc);
- moving (`destination`, stance advance, starfighters included): when she is within its move + range it takes the
  reachable tile, of those it can hit her from, that scores best by the usual rule (arc, cover, path cost); when it can hit
  her from none, or she is beyond that, it steps along the shared distance field toward her tiles (`sharedField(u, 'flag')`,
  memoized like the field toward the enemy: no extra path search per unit). A non-starfighter hunter that can already
  hit her stays put and fires;
- as a capital ship (`activateCapital`): of its plans (quarter turn, then up to its move), the one that brings her into
  its arc soonest; failing that, of the plans that shoot at anything, the one that ends nearest her on that field;
  failing that, the one that closes on her.
Every other enemy chooses as before. A hunter caught in the melee often cannot get through the squadrons (occupied tiles),
which is what the screen is for.

Also: a flagship with any hull left fights with at least 1 hull point (`hullPct` 1 on a 36-point hull used to round to 0).

**Numbers** (old -> new): `FLAGSHIP` hp / armor: Raider 200 / 45 -> 36 / 10, Arquitens 360 / 50 -> 38 / 10, Victory
700 / 60 -> 60 / 15, Imperial 1200 / 70 -> 220 / 15, Executor 2400 / 80 -> 660 / 20 (attack, shots, speed, launch
unchanged). Space rows of `MAP_DIFF_PCT` at 4 and 5 stars refitted (`difficulty-fit.mjs 80 1234 s`; hunters chasing her
took pressure off the squadrons, 5-star wins on the big hulls had risen 6-9 points): Arquitens 229 192 -> 245 202, Victory
142 113 -> 153 123, Imperial 123 102 -> 137 111, Executor 117 98 -> 130 109. `MAP_RUN_PCT` 99 76 66 72 -> 97 85 68 73
(Deep Strike finish rates had moved to 29 / 58 / 47 / 49%; now Raider 28% over 720 runs, Arquitens 40%, Victory 39%,
Imperial 44% over 360; targets 28 / 38 / 40 / 47).
`FLAG_ALONE_TURNS` stays 2, point defense and `FLAG_REPAIR_PCT` (34) unchanged:
- longer last stands were tried (3, 4, 6, 8): a lone flagship then wins the battles her squadrons lost (Raider 5-star
  interdiction wins 47% -> 86% -> 99% at 2 / 4 / 8), and the few enemies left barely reach her;
- slower repair was tried (10 and 5% a mission): her damage per mission (under 5% of the old hull) never accumulated.
Her hull is small because so few enemy shots reach her: 1 to 3 a Space Battle on average. With these numbers a bomber
flight that gets through hurts; a Raider or Arquitens can be crippled by two or three volleys.

**How it is measured** (`SD_CAMPAIGN=20 node test/difficulty-sim.mjs 80`): 80 campaigns of 20 missions per hull and
difficulty, the mission kind drawn with the board's weights. Hull and repair carry over as in the game (crippled -> 25%
and under repair, otherwise +34% a mission). The force is restocked every mission. Systems stay half-upgraded (as if
lost levels were bought back). The skilled Captain also counts a crippled flagship against a plan, chooses Hold or
Advance per mission, and with her hull under 50% or under repair takes a mission without a Space Battle instead.
The 0% of the first part came from single missions with a full hull.

Crippled, % of space missions fought (about 750 to 920 per cell; 1 to 3 stars 0.0 everywhere, both Captains):

| Hull | default 4 | default 5 | skilled 4 | skilled 5 | default 4 / 5, shields and PD 0 | default 4 / 5, both maxed |
|---|---|---|---|---|---|---|
| Raider | 0.1 | 4.9 | 0.0 | 1.0 | 11.1 / 32.2 | 0.1 / 6.8 |
| Arquitens | 0.0 | 9.5 | 1.1 | 1.3 | 14.8 / 42.0 | 0.0 / 0.5 |
| Victory | 6.0 | 6.4 | 3.1 | 3.0 | 24.9 / 20.9 | 3.9 / 4.1 |
| Imperial | 5.8 | 5.8 | 2.6 | 2.3 | 17.0 / 12.8 | 2.5 / 1.5 |
| Executor | 5.3 | 4.8 | 1.8 | 2.4 | 11.5 / 17.2 | 2.5 / 2.9 |

Targets: 0 / ~0 / <1 / 2-5 / 6-12 (default), skilled clearly lower. Misses: the Raider and Arquitens at 4 stars are near 0
(they take half the 5-star damage, and a hull that survives two volleys rarely meets three); the Victory, Imperial and
Executor take the same damage at 4 and 5 stars (their 5-star enemy is not stronger in space, `MAP_DIFF_PCT` falls where
`DIFF_PCT` rises), so both sit between the two targets (4.8 to 6.4). The Raider at 5 stars (4.9) is just under.

Win / loss after this part (single missions, full hull, 100 per kind; win % / members lost % / units destroyed), within
3 points of the first part's table everywhere:

| Hull | 4 default | 5 default | 4 skilled | 5 skilled |
|---|---|---|---|---|
| Raider | 71 / 45.1 / 0.50 | 48 / 55.7 / 0.58 | 89 / 22.7 / 0.23 | 74 / 27.1 / 0.29 |
| Arquitens | 69 / 48.1 / 0.94 | 49 / 62.1 / 1.28 | 84 / 27.0 / 0.35 | 71 / 34.1 / 0.54 |
| Victory | 66 / 58.0 / 1.82 | 50 / 64.2 / 2.25 | 84 / 33.4 / 0.57 | 74 / 37.1 / 0.69 |
| Imperial | 72 / 59.6 / 5.30 | 50 / 70.5 / 7.28 | 87 / 39.0 / 1.97 | 75 / 44.3 / 2.47 |
| Executor | 69 / 59.7 / 7.20 | 51 / 66.8 / 9.55 | 88 / 35.3 / 2.16 | 78 / 40.5 / 2.89 |

1 to 3 stars are unchanged (1 star 100%, about 1.4% lost; 2 stars 100%, about 6%; 3 stars 93 / 97 / 100 / 100 / 100).
Milliseconds per battle (one thread, 80 default missions): Raider 0.33, Arquitens 0.54, Victory 2.04, Imperial 4.70,
Executor 7.53 (first part: 0.28 / 0.81 / 2.01 / 4.19 / 8.04); no slowdown.

Hashes: engine 9 flagship determinism `c57a7645` (was `abab8fb5`), flagship regression `e78e4249` (was `b2780448`).
`test/map-engine.mjs` checks that Y-wings take an advancing Arquitens as their target far more often than X-wings do in
the same battles, and that hunters aim at her far more than other fighters across the 200 flagship battles.

## 13. Attacks on the flagship (0.12.0, 2026-12-13)

Rarely, straight after an Orders mission, Rebels or Pirates hit the Captain's own flagship. Constants in
`js/data/attack.js`; the roll, the lock and the resolution in `js/game/rules.js`; the enemies in `js/game/missiongen.js`
`genAttack`; the fight in map engine 9 (`js/engine/battle-map.js`), with the options below. Engine 7 and 8 behavior and
every earlier hash is unchanged (all of it is gated on `stages[i].defend`, which only an attack sets).

### 13.1 The roll

In `runMission`, after `stats.missions++`, only when the mission is on the map engine, not a Deep Strike mission and not a
Proving Action (`kind !== 'proving'`): `attackRoll(g, input.seed)`.
- None while `stats.missions <= ATTACK_GRACE` (5), and none when `attackLast === stats.missions - 1` (never twice running).
- `rng = createRng((seed ^ ATTACK_SALT) >>> 0)` (`ATTACK_SALT = 0x0a77ac4e`); `rng.roll(ATTACK_PCT)` (4); then in this order:
  kind = weighted `ATTACK_KINDS` `[['assault', 45], ['boarding', 30], ['raid', 25]]` (same `weighted` as packs: `rng.int(total)`);
  faction = `ATTACK_FACTIONS[rng.int(2)]` (`rebels`, `pirates`); goal = raid: `RAID_GOALS[rng.int(4)]`
  (`prisoner`, `prototype`, `reactor`, `intel`), boarding: `'bridge'`, assault: `null`; diff = `ATTACK_DIFFS[rng.int(3)]` (2, 3, 4);
  seed = `rng.next()`.
- On a hit, in the same call: the flagship report is made with the between-mission patch withheld (`flagshipAfter(..., patch
  false)`: no `repair--`, no `+hullRepairPct`, `report.flagship.owed = true`; a mission that crippled her is unaffected),
  `save.attack = makeAttack(...)`, `save.attackLast = stats.missions`, `report.attack = attackBrief(save.attack)`.

### 13.2 Save fields (save version 7, no new version)

- `attack`: `null`, or the pending attack:
  `{ id: 'a<n>' (from nextId), kind, faction, goal, diff, seed, at (ms: when the mission ended; fitness is judged then),
  after: { name, planet } (the mission), went: [uid...] (units that went, officers going alone, and the officers leading
  units that went), patch (bool: the between-mission patch is owed), stages: [{ theater, enemies, map: { id, flip },
  defend: true, foePct, foeLaunch? (space), boardAfter? (aboard, boarding only) }], threat, materiel, xp }`
- `attackLast`: the mission count of the mission that brought the last attack (0: none).
- `intelLeak`: Orders missions left whose enemies are `INTEL_PCT` (15) % stronger.
- `stats.attacks`, `stats.attacksWon` (absent until the first attack).
- `newGame` sets `attack: null, attackLast: 0, intelLeak: 0`; the 6 -> 7 migration sets the same; a version 7 save without
  the fields (made before this) gets them on load.

### 13.3 While an attack is pending

- Every action but `defend` fails with "The flagship is under attack! Deal with the attack first." (`runMission`, `recruit`,
  `reinforce`, `dismiss`, `dismissMember`, `rename`, `renameMember`, `assignHero`, `equip`, `unequip`, `autoEquip`, `scrap`,
  `upgrade`, `nameShip`, `newOrders`, `openPack`, `seatRecruit`, `saveTaskForce`, `deleteTaskForce`, `runStart`, `runDeploy`,
  `runPick`, `runAbandon`, `runEquip`, `runUnequip`, `runAutoEquip`, `runAssignHero`, `buildRoom`).
- `upkeep` does not clear expired whole-unit `out` timers and does not send the rescue recruit. Named members are judged
  against `attack.at`, so nobody heals. The board may still be redealt.

### 13.4 Building an attack (`makeAttack`, `genAttack`)

`genAttack(seed, { tier, kind, faction, diff })`, `rng = createRng(seed)`, `base = floor(TIER_BUDGET[tier] * DIFF_PCT[diff] / 100)`:
- assault, boarding: a space stage. `budget = floor(floor(base * TIER_SPACE_PCT[tier] / 100) * ATTACK_BUDGET_PCT.space / 100)`
  (space 200). Capital ships first, `fillStage` from the faction's space capitals with
  `max(cheapest capital, floor(budget * ATTACK_CAPITAL_PCT / 100))` (45); then fighters from the faction's space fighters with
  `max(cheapest fighter, budget - spent)`. Of the n fighters the first `ceil(n / 2)` start on the map; the rest are marked
  `hangar: true`.
- boarding, raid: an aboard stage, `fillStage` from `ATTACK_POOLS[faction][kind]` with `floor(base * ATTACK_BUDGET_PCT[kind] / 100)`
  (boarding 120, raid 80); a raid picks `ATTACK_RAID_LEAD[faction]` first if affordable (pirates: `pir_hunter`).
  Pools: rebels boarding `reb_troopers, reb_commandos`, raid `reb_commandos`; pirates boarding `pir_raiders, pir_enforcers,
  pir_hunter`, raid `pir_enforcers` (plus the lead hunter).
- `fillStage(rng, faction, theater, budget, diff, only, first)`: the two new arguments are optional and default to the old
  behavior.
- `threat` = points spent; `pay = floor(threat * TIER_PAY[tier] / TIER_BUDGET[tier])`; `materiel = max(10, materielFor(floor(floor(pay *
  REWARD_PCT[diff] / 100) * ATTACK_REWARD_PCT / 100)))` (60); `xp = max(5, floor(pay * XP_PCT / 100))`.

`makeAttack(g, { kind, faction, goal, diff, seed, at, went, after, patch })` then, per stage (t = tier, cls = `mapClassFor(t)`):
- aboard: enemies padded to `min(ATTACK_MAX_ABOARD (14), max(n, round(n * ATTACK_COUNT_PCT[key][t] / 100)))` with copies in
  order (`key` = `board` for a boarding, `raid` for a raid).
- `foePct = max(1, floor(floor(foePct(t, th, diff, '', faction) * scale[th] / 100) * ATTACK_FOE_PCT[key][t] / 100))`, th =
  `space` or (aboard) `objective`, `scale = foeScale(ship)`, key = space: the kind; aboard: `board` / `raid`.
- map: space `stageMap(id, i, 'space', cls)`; aboard `aboardMap(id, goal || 'bridge', cls)`: of the class's interior maps with
  that goal, `pool[h % pool.length]`, flip `(h >>> 8) & 1`, `h = hashString(id + ':aboard')`.
- space: `foeLaunch = ATTACK_LAUNCH` (1); boarding's aboard stage: `boardAfter = BOARD_TURN` (3).

Fitted tables (test/attack-sim.mjs), by flagship Raider .. Executor:

| | Raider | Arquitens | Victory | Imperial | Executor |
|---|---|---|---|---|---|
| `ATTACK_FOE_PCT.assault` | 60 | 60 | 55 | 85 | 80 |
| `ATTACK_FOE_PCT.boarding` (space) | 60 | 35 | 50 | 85 | 80 |
| `ATTACK_FOE_PCT.board` (aboard) | 140 | 80 | 95 | 110 | 110 |
| `ATTACK_FOE_PCT.raid` | 145 | 115 | 100 | 100 | 100 |
| `ATTACK_COUNT_PCT.board` | 100 | 100 | 100 | 100 | 100 |
| `ATTACK_COUNT_PCT.raid` | 100 | 100 | 200 | 220 | 260 |

### 13.5 The battle input (`attackInput(g, att, plan, seed)`)

Read-only; the client builds the same input for the planner's maps (seed 1). `defendAttack` uses `randomSeed()`.
- `force`: every unit whose arm fights in one of the attack's theaters with `active(u, att.at) >= 1`, in save order:
  `{ uid, type, name, alive, vet, size, gear, from: 0, hero, members?, lead? }` as in a mission (the leader goes if
  `woundedUntil <= at`); then, when there is an aboard stage, every officer with `woundedUntil <= at` who is not leading a
  unit in the force: `{ uid, solo, name, alive: 1, vet, gear, from: 0 }`. Starfighter units never get `late`; any other
  entry whose uid is in `att.went` gets `late = lateTurns(att, uid) = LATE_MIN + createRng((att.seed ^ hashString(uid)) >>>
  0).int(LATE_MAX - LATE_MIN + 1)` (1 or 2: on the map on turn 2 or 3). `stance` from `plan.stance[uid]` if valid; `escort`
  from `plan.escort[uid]` if it names another entry.
- `ship`: as a mission's, `stance` from `plan.stance.flagship` (`'advance'` or `'hold'`).
- `engineVersion: MAP_ENGINE_VERSION`, `mapClass: mapClassFor(tier)`, `env: 'temperate'`, `retreat: 'never'`,
  `orders: cleanOrders({})`, `airRow: [-1 per stage]`.
- `stages`: `{ theater, enemies, map, defend: true, foeLaunch?, boardAfter? }`; `foePct` per stage; `place[i]` (uids of the
  force and `flagship` only, integer pairs), `launch[i]` (force uids).
- `mission: { id: att.id, name: '<kind name>: <faction flavor>', planet: att.after.planet, faction, diff, tpl: 'attack',
  kind: 'attack' }`; `attack: { kind, goal }` (for the clients; the engine does not read it).

### 13.6 Engine options (map engine 9)

New theater `aboard` (`data/combat.js` THEATERS: arms infantry, hero; width 3), in `CAPTURE_THEATERS`, `MAP_SIZE` class 1
`[14, 10]`, class 2 `[21, 15]`. Never dealt as a mission (`data-check` skips it in the faction-enemy check).

**`stages[i].defend = true`** (v9 only):
- Space: the flagship takes the field even when no squadron is sent (`mine.length || defend`).
- On a capture stage (`inside`: `aboard`): `LAST_TURN = DEFEND_TURNS[K]` (`data/mapstats.js` `[12, 12, 14]` by class).
  After the usual stance setup, every unit with move > 0: enemies get stance `assault`, the Captain's units without a valid
  `force[i].stance` get `hold` (the flagship excepted). `destination()` for `assault` aims at the objective for the side
  that holds it (`holder`: `e` aboard, else `p`). Placement: the enemy near-objective bonus is off; the Captain's units get
  `+2 * max(0, OBJ_NEAR - cheb(tile, obj))` before the `* 4`. The deploy zones are unchanged (the enemy's is the far `D`
  columns). Hold check at the end of each turn: the tile's occupant must be an enemy with no Captain's unit (on the map)
  within `HOLD_R`; event `{ t:'hold', n, s:'e' }` (n 0 when broken); `held >= HOLD_TURNS` -> stage `lost`. At the turn limit:
  event `{ t:'timeup' }`, stage `won` (instead of `stall` / lost). All enemies dead -> `won`; all the Captain's units dead
  (late ones included once on, and those still to come count as alive) -> `lost` as usual. No defender at all -> `lost`
  before turn 1 (the usual `!mine.length`).

**`force[i].late = k`** (only read on an `inside` stage): the unit is not placed at the start. At the start of turn `1 + k`,
after the turn event, it joins `reserves.p` and comes on with `arrivals()` at column 0. Its row is the first free one in
`DOORS` order: all rows sorted by `min(|r - floor(H/4)|, |r - (H - 1 - floor(H/4))|)`, ties the lower row. Event
`{ t:'arrive', s:'p', u, c, r, f, from:'doors' }`. The stage event lists them: `late: [{ u, at }]` (`at` = arrival turn).

**`stages[i].foeLaunch = per`** (space with `defend`): enemies with `enemies[k].hangar` and arm `fighter` are not placed
(`c = r = -1` in the stage event). From turn 2, after the Captain's arrivals and the flagship's launches, each enemy capital
ship in enemy index order that is on the map, alive and not gone launches up to `per` of them in queue order (enemy index),
each on the free tile nearest the capital's gun tile (Chebyshev, then lowest tile index): event
`{ t:'arrive', s:'e', u, c, r, f, from:'hangar', by }` (`by` = the capital's enemy index). At the end of every turn (after
`flee`), if fighters are still waiting and no enemy capital ship is alive and not gone, they are gone: each gets `gone`,
event `{ t:'hangarLost', s:'e', u:[index...] }`. Stage event: `foeLaunch: { per, q:[index...] }`.

**`stages[i].boardAfter = n`** (an aboard stage after a `defend` Space Battle): during that Space Battle, at the end of turn n
(after `flee` and `hangarLost`) it records whether any enemy capital ship is alive and not gone; if the battle ended before
that, the same test is made on how it ended. If none: the aboard stage is not fought: events `{ t:'noBoard', i }` and
`{ t:'stageEnd', i, r }` with r = `won` if the sky was won, `withdrawn` if withdrawn, else `lost`; `stages[i] = { theater,
result, skipped: true }`. A flagship crippled in the Space Battle still ends the battle at once (as in section 11).

Stage event additions: `defend: 1`, `late`, `foeLaunch`. Result addition: `boarded: true | false` when a `boardAfter` check
was made. Enemy `gone` units (hangar losses) are not counted as killed.

### 13.7 Interior maps (`js/data/maps-aboard.js`, appended to `MAPS` last)

Each has `goal`; the objective lies in the Captain's deploy columns; doors are gaps in the bulkhead lines.

| id | class | goal | name |
|---|---|---|---|
| `deck_bridge` | 1 | bridge | Bridge Approaches |
| `deck_detention` | 1 | prisoner | Detention Block |
| `deck_reactor` | 1 | reactor | Reactor Room |
| `deck_core` | 1 | intel | Computer Core |
| `deck_bay` | 1 | prototype | Vehicle Bay |
| `deck2_bridge` | 2 | bridge | Bridge Approaches |
| `deck2_detention` | 2 | prisoner | Detention Block |
| `deck2_reactor` | 2 | reactor | Reactor Room |
| `deck2_core` | 2 | intel | Computer Core |
| `deck2_bay` | 2 | prototype | Vehicle Bay |

Class 1 (Raider, Arquitens) uses the class 1 list, the larger hulls class 2 (`mapClassFor`). `test/data-check.mjs` checks a
map per class and goal, the objective inside the deploy columns, doors on both edges, size and connectivity.

### 13.8 Resolving it (`defendAttack(g, plan, now)`, server action `defend`)

1. `input = attackInput(g, att, plan, randomSeed())`, `battle = simulateMap(input)`, `after = aftermath(input, battle)`,
   `won = battle.result === 'win'`, `xp = won ? att.xp : floor(att.xp / 3)`.
2. Casualties: the same code as a mission (`settleForce`, shared with `runMission`): Memorial entries name the mission
   `'<kind name>: <faction>'` on `'Aboard the <ship name>'`; recovery timers `now + RECOVER_MS[arm] * timerPct / 100`; gear lost
   with destroyed units (salvage rolls on a win); field promotions; officer fates. `stats.membersLost += dead`.
3. Flagship: `report.flagship = flagshipAfter(g, input, battle, att.patch)` (Space Battle damage, crippled rules with their
   usual upgrade loss), then the owed patch is applied (`owed` never appears in this report).
4. Consequences, `rng = createRng((input.seed ^ 0x5a1e0c0d) >>> 0)`, into `report.effects`:
   - won: `g.materiel += att.materiel`, `{ k:'reward', materiel }` (`report.materiel` too).
   - lost assault / boarding: `n = floor(materiel * ATTACK_MATERIEL_LOSS_PCT[kind] / 100)` (15 / 20), `{ k:'materiel', n }`.
     A boarding whose aboard stage was fought and lost, without the flagship crippled in this battle, also loses
     `BRIDGE_LOSS` (1) upgrade level with the crippled rule's berth-safe picker: `{ k:'bridge', lost:[{ track, from, to }] }`.
   - lost raid, `prisoner`: `n = floor(credits * PRISONER_CREDIT_PCT / 100)` (25), `{ k:'prisoner', credits: n }`.
   - `prototype`: pool = the Armory's items then every armor unit's equipped items (save order, slot order);
     `rng.int(pool.length)`; removed; `{ k:'prototype', item, from: unit name | null }` (`item: null` if nothing to take).
   - `reactor`: `hullPct = min(hullPct, REACTOR_HULL_PCT)` (20), `repair = max(repair, REACTOR_REPAIR)` (1),
     `{ k:'reactor', hullPct, repair }` (also written into `report.flagship`).
   - `intel`: `intelLeak = max(intelLeak, INTEL_MISSIONS)` (3), `{ k:'intel', missions, pct }`.
5. `stats.attacks++` (and `attacksWon` on a win); a log entry `{ at, name, planet: after.planet, faction, diff, result,
   credits: 0, dead, kind:'attack' }`; `g.attack = null`.

Report: the mission report's shape with `credits: 0`, plus `attack: { id, kind, faction, goal, diff, after, boarded: bool |
null, nofight?: true }` (`nofight` when the attack had an aboard stage and nobody in the force could fight there) and
`effects`. The fleet-api logs it in `sd_missions` with `tpl: 'attack_<kind>'`, `credits: 0`,
`engine_version: input.engineVersion`.

**Intel leak** (`runMission`, Orders on the map engine only): while `intelLeak > 0`, every stage's `foePct` is multiplied by
`(100 + INTEL_PCT) / 100` (after the usual computation, floored), `intelLeak--` after the battle, `report.leak = { pct, left }`.

### 13.9 Servers and clients

- fleet-api: `defend` `{ plan: { place, stance, escort, launch } }` -> `{ report, save, notes, name, now }`.
- Dev server (`scripts/dev-server.mjs`): `defend` as above; dev only `devAttack` `{ kind, faction, goal, diff, went:
  'none'|'some'|'all' }` (`some` = every unit and officer but each third; refused while one is pending) -> `{ attack:
  attackBrief }`; `SD_SAVE` env var: the save file to use instead of `.dev-save.json`.
- Web client: route `defend` (`js/app/defense.js`): the alert, then the planner (placement per stage, stances, launch
  order, flagship stance; late units listed with their turn; nothing that costs). While `save.attack` is set, every route
  but `battle` and `codex` goes there (so a reload resumes at the alert). The mission report shows an alarm with a single
  "Battle stations" button; the attack's report shows `effects`; skipped stages read "Not boarded". Replay: interior deck
  look for `aboard`, enemy hangar launches, `doors`, `hold` with `s:'e'`, `timeup`, `noBoard`, `hangarLost`. Bridge (offline
  only): a dev tool calling `devAttack`. Codex section "Attacks on the flagship".

### 13.10 Balance (measured with `node test/attack-sim.mjs 100`)

Half-upgraded hull, every berth full, a quarter of the members who went on the mission unfit; "third" = about a third of
each arm stayed aboard (at least one unit), "all" = everyone went. Diff 2-4 and both factions rotated. Win %; casualties =
members put out of action (killed or wounded) / members who fought, "third".

| Hull | assault third / all | boarding third / all (boarded) | raid third / all | casualties assault / boarding / raid |
|---|---|---|---|---|
| Raider | 75 / 64 | 63 / 33 (74%) | 73 / 57 | 54 / 56 / 57 |
| Arquitens | 70 / 63 | 59 / 17 (93%) | 75 / 52 | 72 / 59 / 58 |
| Victory | 71 / 61 | 69 / 52 (100%) | 78 / 77 | 60 / 58 / 60 |
| Imperial | 66 / 64 | 68 / 52 (100%) | 79 / 58 | 62 / 51 / 57 |
| Executor | 67 / 66 | 67 / 66 (100%) | 75 / 74 | 64 / 57 / 68 |
| average | 70 / 64 | 65 / 44 | 76 / 64 | |

Targets: assault 65-75, boarding 60-70, raid 70-80 ("third"): all met per hull except the Arquitens boarding (59).
"All" at least 15 points worse: met on average for boarding (21) and missed for raid (12) and assault (6, where nobody
arrives late: only the mission's wear differs). Per hull the gap is large on the small hulls and small on the Victory raid
and the Executor (a big garrison is still big without the third that went). Holds rarely decide a fight: late troops come
in at most 3-4 rows from the objective and break a hold at once, so most losses are the defenders wiped out.

Hash: attack determinism `036d02a6` (test/attack.mjs, 60 attacks). Engine 7/8/9 hashes unchanged: v6 regression
`fb95f6a7`, map regression `4d09511b`, map engine 9 determinism `3cfb4a06`, map engine 9 regression `c23c380c`, flagship
determinism `c57a7645`, flagship regression `e78e4249`, lane regression `492ce000`.

## 14. Map engine 10: the two-tank Occupier section (0.13.0, 2026-12-14)

The 3D client draws the TX-225 much bigger, two to a tile, so the Occupier Tank Section is now two tanks, not three.
No rule changes; only the unit's numbers, and the version they are read with.

### Data (old -> new)

| | 0.12 | 0.13.0 |
|---|---|---|
| `units.js` occupier `size` / `mhp` | 3 / 30 | 2 / 45 |
| `BERTH_SEATS.tank` (Raider .. Executor) | 1, 3, 3, 3, 3 | 1, 2, 2, 2, 2 |
| `atk` / `armor` / `slack` / `spd` / `cost` | 32 / 30 / 0 / 5 / 300 | unchanged |
| Armor Requisition (whole pack, Imperial and Executor) | 175 a head x 3 = 525 | fixed `price: 525` |
| `rules.js` `FIELD_VALUE.tank` (price per head) | 100 | 150 (the same 300 a berth, so `fieldPct` and mission scale are unchanged) |

`atk` is the whole unit's attack at full efficacy (`combat.js efficacy`: alive / (size - slack)), not per member, and
`armor` is taken off every hit, so only `mhp` scales: a full section is 90 hp, 32 attack and 30 armor on both. Costs per
section are unchanged; costs per tank follow from `cost / size`: recruiting 300, a tank to reinforce 45 on the Imperial
and Executor (was 30; 90 a section either way), dismiss refund 75 a full section, 150 a head in the Codex. The named
Vehicle Allocation pack (175, one vehicle of a random type) is unchanged, so a named section on the Arquitens or Victory
fills with two pulls instead of three. A Raider's berth still seats one tank, now the 45 hp one.

Fewer, bigger steps: a section fights at 100% until it has taken 45 damage (was 30), then 50% (was 67%, then 33%).
Losing one tank of two is a bigger step; a section is destroyed a little more often.

### Versions

- **Map engine 10** (`MAP_ENGINE_VERSION`, compat `[7, 8, 9, 10]`). A battle input names its units by type and size and
  the engine reads the rest from `data/units.js`, so a battle recorded on 7 to 9 replays bit for bit only with the old
  section: `units.js UNIT_V9` and `unitDefAt(type, engineVersion)` give the occupier `size: 3, mhp: 30` below engine 10
  (`engine/battle.js playerUnit`; the replay views use it for their hp bars). The lane engine (`ENGINE_VERSION` 6, off
  since 0.8.0) always reads the old section. Every frozen hash is unchanged; a new pin covers engine 10
  (test/determinism.mjs `533121e0`).
- **Save version 8** (`rules.js migrate`, `occupierTo8`, on the save and on a Deep Strike run in progress): a section
  with more tanks than its berth seats keeps the best. Named: the highest-ranked (XP, then roll order); the rest are
  discharged, wounds stay, the unit's gear and leader stay. Whole: str drops to 2, those recovering are discharged first
  (the soonest back kept), XP is kept, the roster keeps the Captain's names first. Sections of two or one, and every
  other type, are left alone; a 6 save goes on through 7 to 8.

### Measured (paired, same missions and seeds; every armor berth holds Occupiers; Ground Assault missions; half / maxed systems; 300 a cell)

Win % before -> after, difficulty 2 / 3 / 4:

| | half | maxed |
|---|---|---|
| Raider (bay built) | 100 / 87 / 65 -> 100 / 90 / 75 | 100 / 83 / 57 -> 100 / 85 / 70 |
| Arquitens | 99 / 95 / 56 -> 99 / 95 / 57 | 99 / 99 / 71 -> 100 / 99 / 73 |
| Victory | 100 / 96 / 39 -> 100 / 97 / 39 | 100 / 100 / 82 -> 100 / 100 / 83 |
| Imperial | 100 / 100 / 31 -> 100 / 100 / 32 | 100 / 99 / 28 -> 100 / 99 / 28 |
| Executor | 100 / 100 / 43 -> 100 / 100 / 45 | 100 / 100 / 91 -> 100 / 100 / 91 |

From the Arquitens on everything is within noise (tank hp lost for good 0 to 4 points lower, sections destroyed 0 to 2
points higher). On the Raider the lone tank is 1.5x as tough: Ground Assault wins rise 3 points at 3 stars and 10 to 13 at
4, and its tank losses halve. `test/difficulty-sim.mjs 100 01234 d 234` (the default Captain, mixed forces): every hull
from the Arquitens on unchanged; Raider 4 stars 71 -> 74% (uprising 69 -> 78, garrison 58 -> 68). The Raider's Proving
Action (a hideout: space and objective) has no tanks in it. Not applied: `MAP_FOE_PCT.ground[0]` 44 -> 48 with
`MAP_FOE_BARE.ground[0]` 131 -> 120 measured back to the old Raider-with-tank win rates while leaving a Raider without
one where it was.

### Servers and clients

Publish the client first, then sync and deploy `fleet-api`. A new client with the old server replays engine 9 inputs on
the old section (hashes match) and shows 3-tank sections as 3/2 until the server migrates the save. An old client with the
new server cannot play engine 10 battles back: it shows the result only (no mismatch toast), and may offer a Reinforce or
a seat the server then refuses; a reload fixes it. The Unity client needs the engine, data and game folders re-synced, and
any fixture of its own that sizes an Occupier from `UNIT_BY_ID.size` rather than from a recorded input.

## 15. Real Time Combat (engine 11, experimental) (0.14.0, 2026-12-15)

A per-Captain option, off by default. With it on, the Captain's battles are still autobattles under the same rules, but
they are fought on a clock instead of in turns: every unit moves and fires on its own time. Real missions are decided
this way (the server runs it), so it is a rule set, not a way of playing a turn-based battle back.

Map engine 11 is engine 10 unless the battle input carries `realtime: true` (and `engineVersion >= 11`; the flag is
ignored on anything older). Without the flag the 150-case engine 10 hash is unchanged (`533121e0`), and every recorded
battle on engines 7 to 10 replays as before. `MAP_COMPAT_VERSIONS` is `[7, 8, 9, 10, 11]`. `SAVE_VERSION` stays 8.

Code: `js/engine/battle-map.js` (`runRealtime`, inside the same `runStage` as the turn loop: it calls the turn loop's own
`reach`, `destination`, `pickTarget`, `shoot`, `capitalPlan`, `bigNext`, `arrivals`, `launches`, `turnSupport`, `flee`,
`pointDefense`, `afterMove` and `revealNear`; nothing is forked), constants in `js/data/mapstats.js` (`RT`, `RT_FOE_PCT`,
`RT_ATTACK_PCT`, `RT_RUN_PCT`), the option in `js/game/rules.js`. Tests: `test/realtime.mjs` (in `npm test`).

### The clock

Time is whole ticks. `RT.turn` = 60 ticks is one old turn, and everything that used to be counted in turns keeps its
number and is multiplied by it. `RT.tps` = 30 is what a viewer plays at 1x (a suggestion for clients: one old turn in two
seconds; the rules never read it). Each stage has its own clock, starting at 0.

The scheduler jumps from one tick where something is due to the next. Within a tick the order is fixed:

1. Turn-boundary work, when `tick % 60 === 0`. First the end of the old turn that just passed (not at tick 0), in the
   turn loop's order: enemies flee (from `FLEE_FROM_TURN`), fighters still in a hangar with no carrier left are lost, the
   boarding watch (`boardAfter`), the end checks (step 4), the withdrawal check, the time limit (`stage.turns` old turns:
   `stall`, or `timeup` on a defend stage). Then the start of the next: the `turn` marker, late arrivals and reserves,
   flagship and enemy hangar launches, support (`turnSupport`: air strikes, orbital fire, strafing, barrages, on the
   same turn numbers as before), reveals, and new arrivals get their first-shot time.
2. Movement and decisions, unit by unit: higher `spd` first, then the Captain's side, then index.
3. Fire, unit by unit in the same order.
4. End checks: flagship crippled, objective held long enough, no enemy left (won), none of the Captain's left (lost),
   the flagship alone too long.

Initiative rolls are gone. The only new random numbers are the first-shot jitter; damage, targeting and everything else
draw from the same seeded generator in this fixed order, so the same input always gives the same battle.

### What each turn concept became

| Turn-based | Real time |
|---|---|
| A turn | 60 ticks. `{t:'turn', n}` is still logged at tick `(n-1)*60`, as a time marker |
| Initiative (spd + a roll decides who acts first) | A unit's first shot comes `max(0, RT.first - spd*RT.firstSpd) + 0..RT.firstJitter-1` ticks after it enters play (33 - 3 x spd, + 0 to 5): faster units shoot first. Ties at a tick go spd, Captain's side, index |
| Move: up to `move` tiles, then shoot | Entering a tile takes `cost * 60 / (move * 6)` ticks (cost 6 open, 4 road, 12 rough, as before), so a unit still covers `move` open tiles in an old turn; remainders carry to the next step. It moves one stride at a time: to the next tile of its path it can stand on (tiles a friend stands on are passed through without stopping) |
| One unit per tile | A unit takes its destination tile the moment a stride starts and gives up the one it left, so no two units are ever on, or headed for, the same tile. It can be shot at its new tile for the whole stride |
| One shot per activation | A reload takes 60 ticks. A unit fires as soon as it is loaded and has a target, moving or not |
| Flagship: `shots` a turn | One shot every `60 / shots` ticks |
| Where to go (`destination`, one turn's move ahead) | The same search and the same choice, made when a unit has no path, at most every `RT.plan` (20) ticks per unit. A unit that is content where it is looks again every `RT.think` (15); one with nowhere better to go, every `RT.idle` (30) |
| Steady fire (did not move this turn: `SET_PCT`) | Stood still for `RT.steady` (30) ticks |
| `set` weapons (cannot move and fire) | Fire only after `RT.set` (60) ticks standing still |
| Overwatch (a reaction shot at `OVERWATCH_PCT`, once a turn) | Starts loaded; fires at the first enemy that starts a stride into its field of fire; reloads in `RT.owReloadPct` (70) % of 60 ticks |
| Point-Defense Batteries (once a turn) | A cooldown of `RT.pd` (60) ticks between reaction shots |
| Starfighters (`pass`: fly through, shoot on the way) | Never sit still: a new run at least every old turn. With only a frontal shot a fighter holds it up to `RT.passHold` (20) ticks looking for a flank or rear pass; loaded with nothing in reach, it drops its run and turns after its quarry |
| AT-AT (one step or pivot per move point) | One action at a time: a step takes `60 / move` ticks, a pivot `max(step, RT.pivot)` (45). With a target or no way on it presses one tile ahead per old turn without unsteadying its guns |
| Capital ships (a quarter turn, then ahead) | The same plan (`capitalPlan`) once every 60 ticks: the quarter turn takes `RT.quarter` (20), then each tile ahead `60 / move` |
| Hold the objective `HOLD_TURNS` end-of-turn checks | Stand on it (arrived, not in mid-stride) with no enemy within `HOLD_CLEAR` for `RT.hold` (90) ticks without a break |
| Flagship alone `FLAG_ALONE_TURNS` turns breaks off | `RT.alone` (150) ticks with no squadron left |
| Reserves, late arrivals, hangar launches, support, flee, withdrawal, boarding watch | Unchanged, on turn boundaries (every 60 ticks) |
| Turn limit (`stage.turns`) | `stage.turns * 60` ticks |
| Stances, hidden units, cover, high ground, flank and rear, arcs, Force powers, environment penalties | Unchanged (shared code) |

### Constants (`data/mapstats.js`)

```js
export const RT = {
  turn: 60, tps: 30,
  first: 33, firstSpd: 3, firstJitter: 6,
  steady: 30, set: 60, owReloadPct: 70, pd: 60, passHold: 20,
  think: 15, plan: 20, idle: 30,
  pivot: 45, quarter: 20,
  hold: 90, alone: 150,
};
```

`RT_FOE_PCT[template][hull] = [up to 3 stars, 4 stars, 5 stars]`, `RT_ATTACK_PCT[stage kind][hull]` and
`RT_RUN_PCT[hull]` are enemy-strength percentages applied only to real-time battles, on top of the turn-based `foePct`
(see Balance below). They are the only balance levers of this mode: no turn-based number or enemy table was changed.

### Events and the timeline (what a client needs)

The result object has the same shape (`result`, `space`, `stages`, `units`, `events`, `hash`, `flagship`, ...). The
events are the same types with the same fields, in the order they happened. A real-time battle adds:

- `tick` on **every** event: whole ticks since its stage began. It never decreases within a stage, and starts again at 0
  with each `stage` event. `stageEnd` carries the tick the stage ended at; `noBoard` and `end` carry the last stage's.
  (The field is `tick`, not `at`: `beat` events already use `at` for a position.)
- `stage.rt = { tps, turn, limit }`: ticks a second at 1x, ticks per old turn, and the tick the stage is called at.
  `stage.rt` present = a real-time stage.
- `move.dur`, `turnTo.dur`: how many ticks the move or turn takes from its `tick`. The unit owns its last `path` tile from
  the move's tick; draw it sliding along `path` over `dur`. A unit's next move never starts before `tick + dur`, and its
  speed never exceeds its `move` in open tiles per 60 ticks.
- `hold`: `n: 1` with `left` (ticks until the stage is decided if the hold stands) when the objective is taken, `n: 0`
  when it is broken, `n: HOLD_TURNS` when it has stood long enough. `s: 'e'` on a defend stage, as before.
- `turn`: `{t:'turn', n, tick: (n-1)*turn}`. A marker; a client can show it as a clock or ignore it.
- Shots are instant and land on their tick. An overwatch (`k` bit 32) or point-defense (`k` bit 64) shot has the tick of
  the move that set it off and follows that move's event.

To play one back: seconds since the stage began = `tick / rt.tps` (divided by the playback speed). Events sharing a tick
are simultaneous; apply them in array order. A client that ignores `tick` and `dur` and plays the events one after
another (the web client does) still shows a correct battle, only not a simultaneous one.

Worked example (a Raider's stormtroopers against one enemy squad on an Objective map; `beat` events left out):

```
{"t":"stage","i":1,"theater":"objective","map":"command","w":14,"h":10,...,"turns":24,"rt":{"tps":30,"turn":60,"limit":1440},"tick":0}
{"t":"turn","n":1,"tick":0}
{"t":"move","s":"e","u":0,"path":[[12,4]],"f":3,"dur":12,"tick":0}     both squads set off at tick 0: move 5,
{"t":"move","s":"p","u":0,"path":[[1,2]],"f":3,"dur":12,"tick":0}      so 12 ticks (0.4 s at 1x) an open tile
{"t":"move","s":"e","u":0,"path":[[12,3]],"f":3,"dur":12,"tick":12}
{"t":"move","s":"p","u":0,"path":[[2,2]],"f":0,"dur":12,"tick":12}
...
{"t":"move","s":"p","u":0,"path":[[5,2]],"f":0,"dur":12,"tick":48}
{"t":"shot","s":"p","u":0,"to":0,"dmg":18,"down":2,"alive":8,"k":4,"tick":48}   in range as the stride starts: fires at once
{"t":"turn","n":2,"tick":60}
{"t":"move","s":"e","u":0,"path":[[9,2]],"f":2,"dur":12,"tick":60}
{"t":"move","s":"e","u":0,"path":[[8,2]],"f":2,"dur":12,"tick":72}
{"t":"shot","s":"e","u":0,"to":0,"dmg":2,"down":0,"alive":10,"k":0,"tick":72}
{"t":"move","s":"e","u":0,"path":[[7,2]],"f":2,"dur":12,"tick":84}
{"t":"move","s":"e","u":0,"path":[[6,2]],"f":2,"dur":12,"tick":96}
{"t":"shot","s":"p","u":0,"to":0,"dmg":31,"down":5,"alive":3,"k":16,"tick":108}  48 + a 60-tick reload, now steady
{"t":"turn","n":3,"tick":120}
{"t":"shot","s":"e","u":0,"to":0,"dmg":1,"down":0,"alive":10,"k":16,"tick":132}  72 + 60
{"t":"shot","s":"p","u":0,"to":0,"dmg":32,"down":3,"alive":0,"k":16,"tick":168}
{"t":"stageEnd","i":1,"r":"won","tick":168}
{"t":"end","result":"win","tick":168}
```

At 1x this stage lasts 168 / 30 = 5.6 seconds.

### The option, the server action, and what is recorded

- **Save field**: `save.options = { realtime: true }`. Absent (or anything but `true`) = off; switching it off removes
  the key. No save version change, no migration; `migrate` leaves it alone. Read it with `rules.js realtimeOn(save)` or
  `optionsOf(save)` (`{ realtime: boolean }`).
- **Action**: `setOption`, payload `{ "option": "realtime", "value": true | false }`. Response: the usual save
  response of every save-changing `fleet-api` action plus `options: { realtime: boolean }`. Errors (refused like any other rule failure,
  nothing changed): `Unknown option.` and `That option is either on or off.` (the value must be a JSON boolean).
  `rules.js setOption(save, key, value)`; wired in `supabase/functions/fleet-api/index.ts` and `scripts/dev-server.mjs`.
- **What is fought in real time while it is on**: missions (`deploy`), Deep Strike fights (the option is read from the
  Captain's save, not the run), and attacks on the flagship (`defendAttack`; read when the attack is fought, not when it
  was rolled). Covert stages and the old lane engine are never real time.
- **What is recorded**: the battle input carries `realtime: true` (it is `report.input` in the action's response, and
  the `input` stored in `sd_missions`), and its `foePct` already includes the real-time strength. The Captain's log
  entry carries `rt: 1`. A replay or a client-side verification is `simulateMap(storedInput)`: it reads only the input,
  so a real-time battle replays in real time, and a turn-based one in turns, whatever the option says later.
  `test/realtime.mjs` checks this (fight, switch the option off, re-simulate the stored input: same hash). No code
  rebuilds an input from a mission: every replay path reads the stored one.

### Web client

The battle header shows `REAL TIME · turn n`; the viewer plays the events in order, as before (it does not use `tick`
or `dur` yet). Flagship screen: a checkbox, "Real Time Combat (experimental)", which calls `setOption`.

### Balance (measured)

The same fight goes differently on a clock. In turns the side that moves into range first gets a whole move and a shot
before the other can answer, and starfighters get a flank or rear shot on most passes; on a clock exchanges are
simultaneous. Before any correction real time won the same share of missions overall (73% -> 72% at 3 to 5 stars) but
not mission by mission: fighter-only Space Battles went the Captain's way (Arquitens 5-star blockade 30% -> 78%), ground
and objective stages on small hulls the enemy's (Arquitens 5-star uprising 50% -> 16%); rms gap 12.5 points over the 111
template x hull x stars cells, 33 of them 8 or more apart.

`RT_FOE_PCT` closes that: per template, hull and stars, the enemy strength at which the default Captain of
`test/difficulty-sim.mjs` (half-upgraded ship, `autoPick`, default plan) wins as often in real time as in turns on the
same missions and seeds (`test/realtime-fit.mjs`, paired bisection, 300 missions a cell). Most cells are 95 to 105;
the outliers are blockade on the two small hulls (130 to 158) and intercept on the Arquitens (115 to 126).

Missions, win % turn-based -> real time (`node test/difficulty-sim.mjs 200 01234 d 12345`, then the same with `SD_RT=1`;
37,000 missions each; 1 and 2 stars are 100 -> 100 on every hull):

| Hull | 3 stars | 4 stars | 5 stars |
|---|---|---|---|
| Raider | 94 -> 94 | 74 -> 76 | 51 -> 55 |
| Arquitens | 97 -> 97 | 67 -> 67 | 48 -> 48 |
| Victory | 100 -> 100 | 65 -> 66 | 51 -> 52 |
| Imperial | 100 -> 100 | 74 -> 76 | 49 -> 52 |
| Executor | 100 -> 100 | 68 -> 69 | 53 -> 54 |

By mission kind (all hulls, all stars): sweep 84 -> 84, intercept 90 -> 90, blockade 81 -> 81, hideout 82 -> 83, uprising
84 -> 85, garrison 81 -> 83, assault 83 -> 84, subjugate 82 -> 82. Members lost: within 2 points in every cell. On
seeds the fit never saw (`node test/realtime-fit.mjs check 300`): rms gap 4.0 points per template x hull x stars cell,
9 of 111 cells 8 or more apart (300 missions a cell is about +-4 points of noise by itself).

Attacks on the flagship, % repelled, turn-based -> real time (`node test/attack-sim.mjs 300`, with `SD_RT=1`; a third
of the troops left aboard / everyone away). `RT_ATTACK_PCT`: assault `[94, 104, 98, 100, 100]`, boarding
`[100, 122, 100, 100, 100]`, board `[96, 103, 105, 103, 103]`, raid 100.

| Hull | assault | boarding | raid |
|---|---|---|---|
| Raider | 74 / 60 -> 74 / 56 | 64 / 32 -> 64 / 35 | 73 / 56 -> 69 / 58 |
| Arquitens | 73 / 61 -> 74 / 51 | 65 / 19 -> 65 / 18 | 74 / 53 -> 72 / 56 |
| Victory | 69 / 66 -> 68 / 65 | 69 / 50 -> 72 / 50 | 78 / 81 -> 78 / 80 |
| Imperial | 66 / 64 -> 67 / 66 | 66 / 51 -> 67 / 53 | 77 / 60 -> 76 / 60 |
| Executor | 67 / 64 -> 67 / 67 | 67 / 66 -> 68 / 66 | 73 / 73 -> 74 / 73 |

The one cell left well apart is an Arquitens assault with everyone away (61 -> 51).

Deep Strike, runs finished (`SD_MAP=1 node test/run-sim.mjs 1000`, with `SD_RT=1`; two runs of each, which differ by up
to 3 points between themselves). `RT_RUN_PCT = [106, 95, 99, 96, 96]`: Raider 29, 26 -> 30, 28; Arquitens 39, 40 -> 41,
43; Victory 39, 38 -> 44, 42; Imperial 46, 46 -> 50, 48. Real time is 2 to 4 points easier here; a run is sensitive to
small changes (Victory at 100 measured 34), so it was not chased further.

Not measured: Captains who play differently from the default (other stances, hand placement, heroes, gambits, maxed or
bare ships). The fit is to one style; treat per-mission parity for other styles as approximate.

### Speed (measured)

One thread, node 24, 5-star missions on the largest maps (class 2) with full task forces, `simulateMap` only, turn-based
-> real time per battle: Executor (36 units sent, subjugate and assault) 12.5 to 16.6 ms -> 22 to 26 ms, slowest single
battle 22 -> 43 ms; Imperial (24 units) 6.4 to 7.4 -> 10.9 to 13.7 ms; Raider 0.3 -> 0.4 to 0.6 ms. Across the whole
difficulty sim: Raider 0.8 -> 1.1, Arquitens 1.3 -> 1.9, Victory 4.5 -> 7.4, Imperial 9.0 -> 15.3, Executor 23.9 -> 39.4
ms (workers sharing cores). So 1.4x to 1.85x, inside the 2x budget. Path searches (`reach`), the main cost, rise about
25% (13.5k -> 16.6k per 37 Executor battles); the rest is the scheduler and about 1.6x as many events (a move is logged
a stride at a time). Not measured: the Deno edge function itself, and Jint in the Unity client (it re-simulates to
verify; expect the same ratio on a much slower base).

### Servers and clients

Nothing here changes a battle unless a Captain switches the option on, and no client can switch it on before the server
knows `setOption`. Order: publish the web client, then `node scripts/sync-engine.mjs` and deploy `fleet-api`. An old
client with the new server never sees a real-time battle unless the option was set from a newer one; if it does, it
cannot replay engine 11 and shows the result only. The Unity client must re-sync the engine, data and game folders
before it offers the toggle: it verifies battles by re-simulating them, and an engine 10 copy would report a mismatch.
