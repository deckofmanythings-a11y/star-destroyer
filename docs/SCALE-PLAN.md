# Scale redesign: from single soldiers to fleets (design, not built)

Status: design for review, 2026-12-10. Nothing here is implemented. Target version 0.9.0.
Shipping it resets every Captain to a fresh Raider (login and Captain name kept).

Items marked **[proposed]** are my choices, not yours; change any of them. Section 12 lists the
questions I could not settle on my own.

## 1. The idea

What the Captain manages grows with the hull. On a Raider you recruit one soldier at a time and
know each by operating number. On a Star Destroyer you requisition whole squadrons. The unit of
play (what you buy, lose and replace) moves up a level as the ship gets bigger.

## 2. Berths and sizes

Your table, as the fully upgraded maximum for each hull. **Bold** = the level the player's loop
works at on that hull (buying, replacing).

| | Raider | Arquitens | Victory | Imperial | Executor |
|---|---|---|---|---|---|
| Soldier berths | 1 | 2 | **5** | **20** | **60** |
| Soldiers per berth | **10** | **10** | 10 | 10 | 10 |
| TIE berths | 1 | 3 | 4 | **24** | **12** |
| TIEs per berth | **2** | **3** | **6** | 6 | 12 |
| Ground berths | 1 | 1 | 4 | **15** | **24** |
| AT-AT per berth | 0 | 0 | **1** | 1 | 1 |
| AT-ST / AT-DP per berth | 0 | **1** | **2** | 2 | 2 |
| Tanks per berth | **1** | **3** | **3** | 3 | 3 |

So the loop level per arm is:

| Arm | One at a time, named | Whole units |
|---|---|---|
| Soldiers | Raider, Arquitens | Victory onward |
| TIEs | Raider, Arquitens, Victory | Imperial onward |
| Ground vehicles | Raider, Arquitens, Victory | Imperial onward |

Rules that follow from the table:

- A berth holds one unit of one type. Its size is set by the hull and the type, no longer by the
  type alone (today a TIE squadron is always 6).
- A ground berth holds one kind of vehicle: 1 AT-AT, or up to 2 AT-STs / AT-DPs, or up to 3 tanks.
- Unlocks: tank on the Raider, AT-ST and AT-DP on the Arquitens, AT-AT on the Victory.
- Officer berths are unchanged.

**[proposed]** Starting berths. A new hull starts with the previous hull's maximum and upgrades to
its own, so nothing is lost on promotion:

| | Raider | Arquitens | Victory | Imperial | Executor |
|---|---|---|---|---|---|
| Soldier berths | 1 | 1 to 2 | 2 to 5 | 5 to 20 | 20 to 60 |
| TIE berths | 1 | 1 to 3 | 3 to 4 | 4 to 24 | 12 |
| Ground berths | 0 to 1 | 1 | 1 to 4 | 4 to 15 | 15 to 24 |

Big ranges (5 to 20) upgrade several berths per level, not one. Deep Strike "Expanded bays" still
add one berth per arm.

**[proposed]** Odd-sized units keep their character:

- Death Trooper squads stay 8 and Dark Trooper phalanxes stay 6 on every hull.
- Gunboats and TIE Defenders fill two thirds of a TIE berth, rounded up: 2, 2, 4, 4, 8.

## 3. Named individuals

While an arm is at the one-at-a-time level, each member of a unit is a person:

- **Designation.** Unique per Captain. **[proposed]** prefixes: Stormtrooper TK, Scout TB,
  Heavy Weapons TH, Shock TS, Navy NT, Death Trooper DT, Dark Trooper DK, pilots DS, vehicle
  commanders AC; four digits (TK-4821).
- **Rank.** Rolled when recruited, separate from XP, never changes. **[proposed]** three steps per
  arm: Trooper / Corporal / Sergeant; Pilot / Flight Leader / Lieutenant;
  Crewman / Commander / Lieutenant. Roll weights 70 / 22 / 8.
- **XP level.** Per person, on today's thresholds (Green, Regular, Veteran, Elite, Legendary).
  Survivors of a deployed unit each gain the mission's XP.
- **Status.** Fit, or wounded with a return time (today's recovery timers, per person).

**Leaders.** The highest-ranked fit member leads the unit and gives it a bonus; only one leader
counts. **[proposed]** second rank +4% attack, third rank +8% attack and +2 armor. If the leader
is wounded or dead the next highest rank leads; a unit of rank-and-file has no bonus.

**In battle.** The engine still fights the unit as one piece. Its XP rank is the average of its fit
members, its strength is the fit head count. When the unit takes losses, the engine picks which
members are hit (seeded, so replays match), then rolls each for death or wounds as today. Dead
members are gone for good, leader included.

A squad is one type. A recruit can join a squad of their type with an empty seat, or start a new
squad in an empty berth.

## 4. Whole units

Once an arm is past its named stage it works as the game does today: a unit has one XP value and a
head count, you buy it whole, and Reinforce refills it for credits. Rank and leaders do not exist
at this level.

## 5. Requisition packs by stage

| Stage | Pack | Contents |
|---|---|---|
| Soldiers, named | Recruit Call-up | One soldier: random type, random rank, about 25% chance of one gear item |
| TIEs, named | Pilot Posting | One fighter with its pilot, same rolls |
| Vehicles, named | Vehicle Allocation | One vehicle with its commander, same rolls |
| Any arm, whole units | Infantry / Starfighter / Armor Requisition | One full unit sized for the hull, as today |

- **Recruit XP rule.** After rank is rolled, the recruit's XP is rolled as today (mostly Green) and
  then raised to at least the XP of your lowest-XP member of that rank in that arm. A new Sergeant
  is never worse than your worst Sergeant.
- **[proposed]** The type roll only offers types you can seat: types of squads with an empty seat,
  plus every unlocked type when a berth is empty. With one squad on a Raider every recruit after
  the first is usable. A pack cannot be opened with nowhere to seat its contents.
- **[proposed]** Gear the recruit brings goes to the Armory; gear stays attached to units, three
  slots each, as today.
- **[proposed]** Prices keep today's per-head cost: Recruit Call-up 25, Pilot Posting 55, Vehicle
  Allocation 175. Whole-unit packs are priced per head times the hull's unit size.
- Replacements: at the named stage an empty seat is filled only by a pack. There is no Reinforce.
- Command Dispatch (officers) and Armory Crate are unchanged.

## 6. Moving up a hull

Promotion merges what you have into the new hull's formations automatically:

- **Still named, bigger berth** (TIEs Raider to Arquitens to Victory, AT-STs Arquitens to
  Victory): units of the same type combine until berths are full; people keep their designation,
  rank and XP. Leftover seats are empty.
- **Named to whole units** (soldiers at the Victory; TIEs and vehicles at the Imperial): each unit
  becomes a whole unit with the average XP and the same head count. The roster is retired.
- **Whole units, bigger berth** (TIE squadrons of 6 into wings of 12 at the Executor): pairs of the
  same type merge, XP averaged by head count.
- **[proposed]** When two units merge, the higher-XP unit's gear stays on and the other's returns
  to the Armory.

## 7. Battles: task forces

The ship carries everything; a mission takes a task force.

- Each hull has a deployment cap (units on the map at once, officers extra). **[proposed]**
  Raider 3, Arquitens 6, Victory 13, Imperial 24, Executor 36. The first three are "everything";
  the cap only bites from the Imperial. 36 matches the largest battle the maps handle today.
- Before a mission you pick the task force. The Quartermaster can pick for you, and task forces
  can be saved, like saved squads.
- Only deployed units take losses and earn XP. Units left aboard are your reserve for the next
  mission while the wounded recover.

## 8. Balance

Fielded strength changes at every tier (a Raider brings 10 soldiers, 2 TIEs and a tank instead of
up to 30 soldiers and 6 TIEs). Enemy forces, mission rewards and pack prices are retuned per tier
with the existing simulator before anything ships. Targets: win rates per tier close to today's,
and a Raider squad that can be filled from scratch in roughly the time today's Raider fills its
berths.

## 9. Fresh start

**[proposed]** A new Captain gets a Raider with six Stormtroopers (one a Corporal), an element of
two TIE fighters, and today's starting credits. The "no units and no credits" rescue becomes one
free recruit.

## 10. Reset and versions

- Save version and engine version go to 6. Older versions are not migrated or replayed.
- One SQL step at release: every `sd_players` row gets a fresh save (user and Captain name kept),
  and `sd_missions` is emptied. Only `sd_` tables are touched; the other games on the same
  Supabase project are not.
- This is live player data. The reset and the `fleet-api` deploy each run only on your explicit
  go-ahead at release time.

## 11. Work plan

1. **Rules and data.** Hull table, sizes by hull, the member model, packs, per-member losses,
   promotion merges, task forces. Engine tests and new parity fixtures.
2. **Balance pass.** Simulator runs per tier; set enemy forces, prices and rewards.
3. **Web screens.** Roster with seats and soldier cards, pack reveal for a single recruit, task
   force picker, promotion summary.
4. **Server.** Sync the engine to `fleet-api`, version bump, reset script written but not run.
5. **Unity client.** Same rules through the synced engine, roster and task force screens, figures
   on the map equal to the unit's actual size.
6. **Release.** Deploy, reset, push, in that order, each on approval.

## 12. Open questions

1. **Personal gear.** Should a named soldier wear their own gear (the piece they arrived with),
   or does gear stay on the squad as proposed?
2. **Promotion of rank.** As designed, rank is fixed at recruitment. Should a long-serving soldier
   ever be promoted, for example when a squad loses its only leader?
3. **Losing the names.** At the Victory your named soldiers become an anonymous squad. Do you want
   anything kept, such as the squad's name or a service record in the Codex?
4. **Executor TIEs.** The table gives the Executor the same 144 fighters as the Imperial, in 12
   wings instead of 24 squadrons. Intended, or should it carry more?
5. **Dismissing.** Can a Captain dismiss a single soldier to free a seat for a better recruit, and
   is there any refund?
6. **Squad type on a Raider.** With one soldier berth, the first recruit fixes the squad's type
   until it is disbanded. Is that acceptable, or should the Raider's starting squad always be
   Stormtroopers?
