// Parses every browser module in js/app (node --check) and checks that each relative import
// resolves to a file and names exports that exist. No DOM: nothing is executed.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const appDir = join(root, 'js', 'app');
let bad = 0;
const fail = (m) => { console.error('FAIL ' + m); bad++; };

const exportsOf = (file) => {
  const src = readFileSync(file, 'utf8'), names = new Set();
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) for (const p of m[1].split(',')) { const n = p.trim().split(/\s+as\s+/).pop(); if (n) names.add(n); }
  return names;
};

for (const f of readdirSync(appDir).filter(f => f.endsWith('.js'))) {
  const file = join(appDir, f);
  try { execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' }); }
  catch (e) { fail(`${f}: ${String(e.stderr || e.message).trim()}`); continue; }
  const src = readFileSync(file, 'utf8');
  for (const m of src.matchAll(/import\s+(?:([\s\S]*?)\s+from\s+)?['"]([^'"]+)['"]/g)) {
    const spec = m[2];
    if (!spec.startsWith('.')) continue;
    if (spec.includes('?')) fail(`${f}: import "${spec}" carries a query string`);
    const target = resolve(dirname(file), spec);
    if (!existsSync(target)) { fail(`${f}: import "${spec}" not found`); continue; }
    const named = m[1] && m[1].match(/\{([^}]*)\}/);
    if (!named) continue;
    const have = exportsOf(target);
    for (const p of named[1].split(',')) {
      const n = p.trim().split(/\s+as\s+/)[0];
      if (n && !have.has(n)) fail(`${f}: "${n}" is not exported by ${spec}`);
    }
  }
}
console.log(bad ? `${bad} problem(s)` : 'client modules: all parse, all imports resolve');
process.exit(bad ? 1 : 0);
