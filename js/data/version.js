// Bump ENGINE_VERSION on ANY change that alters a battle's outcome, and gate the new behavior on
// input.engineVersion so older recorded missions still hash the same.
// 6 (0.9.0, the scale redesign): saves and battles from before it are not migrated or replayed.
// 0.10.0 (the Droid Army) changes no version: a new faction only adds rows to data/enemies.js and names in mission
// factions lists. Missions are stored whole when dealt (board.offers, cards, run.board.offers), never rebuilt from a seed,
// and a battle input carries its enemy types, so no saved mission or recorded battle changes. One ordering rule: a client
// without a faction cannot draw or replay its missions, so publish the client BEFORE deploying fleet-api when adding one.
export const ENGINE_VERSION = 6;
export const COMPAT_VERSIONS = [6];
// 7 (0.12.0): the flagship fights in space battles: ship.hullPct, ship.repair and three new upgrade tracks (shields,
// pd, flight). A version 6 save is migrated (rules.js migrate) with nothing lost; anything older starts again.
// 8 (0.13.0): an Occupier Tank Section is two tanks, not three (map engine 10, engine/battle-map.js). Units, and a Deep
// Strike run's units, with more tanks than their berth now seats keep the best (rules.js occupierTo8); nothing else changes.
// The lane engine (ENGINE_VERSION 6, off since 0.8.0) keeps the three 30 hp tanks, so its battles replay as recorded; were
// MAP_COMBAT ever turned off again, it would need a version of its own for the two-tank section.
// 0.14.0 (map engine 11, Real Time Combat) changes no save version: the option is save.options.realtime, absent = off
// (rules.js setOption), and a battle fought in real time says so in its own input.
export const SAVE_VERSION = 8;
// Map combat (docs/MAP-COMBAT.md). false: missions are fought on the lane engine, and the map engine runs only in the
// offline dev build with ?map=1. true: every mission and Deep Strike run is fought on the map engine. One switch for
// the server and the client; missions already fought keep replaying on the engine that fought them.
export const MAP_COMBAT = true;
export const engineCompatible = (v) => COMPAT_VERSIONS.includes(v);
