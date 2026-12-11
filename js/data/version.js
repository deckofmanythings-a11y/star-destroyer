// Bump ENGINE_VERSION on ANY change that alters a battle's outcome, and gate the new behavior on
// input.engineVersion so older recorded missions still hash the same.
// 6 (0.9.0, the scale redesign): saves and battles from before it are not migrated or replayed.
export const ENGINE_VERSION = 6;
export const COMPAT_VERSIONS = [6];
export const SAVE_VERSION = 6;
// Map combat (docs/MAP-COMBAT.md). false: missions are fought on the lane engine, and the map engine runs only in the
// offline dev build with ?map=1. true: every mission and Deep Strike run is fought on the map engine. One switch for
// the server and the client; missions already fought keep replaying on the engine that fought them.
export const MAP_COMBAT = true;
export const engineCompatible = (v) => COMPAT_VERSIONS.includes(v);
