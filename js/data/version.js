// Bump ENGINE_VERSION on ANY change that alters a battle's outcome, and gate the new behavior on
// input.engineVersion so older recorded missions still hash the same.
export const ENGINE_VERSION = 5;
export const COMPAT_VERSIONS = [3, 4, 5];
export const SAVE_VERSION = 4;
export const engineCompatible = (v) => COMPAT_VERSIONS.includes(v);
