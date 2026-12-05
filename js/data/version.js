// Bump ENGINE_VERSION on ANY change that alters a battle's outcome, and gate the new behaviour on
// input.engineVersion so older recorded missions still hash the same.
export const ENGINE_VERSION = 2;
export const COMPAT_VERSIONS = [2];
export const SAVE_VERSION = 2;
export const engineCompatible = (v) => COMPAT_VERSIONS.includes(v);
