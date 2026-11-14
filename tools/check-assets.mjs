// Referenced-asset existence check (v2): scan ONLY our own code (index.html, styles.css, src/**)
// for asset-path-like strings, then verify each. Basename-only refs are runtime-composed
// (assetUrl(name) with a module-relative base) — they must exist somewhere under the stage;
// refs with a path must resolve directly from the stage root. Vendor/ is upstream library code
// whose JSDoc examples would be noise.
//   node tools/check-assets.mjs <stageRoot>
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.argv[2] || path.join(process.cwd(), 'dist', 'skyfire-playgama'));
if (!existsSync(path.join(ROOT, 'index.html'))) { console.error('CHECK FAIL: no index.html under ' + ROOT); process.exit(1); }

const ASSET_RE = /\.(glb|bin|jpg|jpeg|png|webp|svg|mp3|ogg|wav|wasm|json|ico)$/i;
const SKIP_BASE = new Set(['.png', '.jpg', '.webp']);   // bare extension strings, not refs
const files = [path.join(ROOT, 'index.html'), path.join(ROOT, 'styles.css')];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(js|mjs|html|css)$/.test(name)) files.push(p);
  }
})(path.join(ROOT, 'src'));

// Every asset file that actually ships (relative to ROOT), plus a basename index.
const shipped = [];
(function walk(dir, rel) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name), r = rel ? rel + '/' + name : name;
    if (statSync(p).isDirectory()) walk(p, r);
    else shipped.push(r);
  }
})(ROOT, '');
const byBase = new Map();
for (const r of shipped) {
  const base = path.basename(r);
  if (!byBase.has(base)) byBase.set(base, []);
  byBase.get(base).push(r);
}

const refs = new Set();
for (const f of files) {
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(/['"`]([^'"\n]{2,200}?)['"`]/g)) {
    let s = m[1];
    if (!s || /\s/.test(s) || s.startsWith('data:')) continue;
    if (ASSET_RE.test(s) && !s.includes('://') && !s.includes('//')) {
      s = s.replace(/[?#].*$/, '');
      if (s.endsWith('/')) continue;
      if (SKIP_BASE.has(s)) continue;
      if (s.includes('${') || s.includes('+')) continue;
      refs.add(s);
    }
  }
}

const missing = [];
for (const ref of refs) {
  if (ref.includes('/')) {
    const clean = ref.replace(/^\.\//, '');
    if (!existsSync(path.join(ROOT, clean))) missing.push(ref + '  (not found at path)');
  } else if (!byBase.has(path.basename(ref))) {
    missing.push(ref + '  (basename not shipped)');
  }
}

console.log(`[assets] ${refs.size} referenced paths, ${missing.length} missing`);
if (missing.length) {
  for (const m of missing) console.log('  MISSING: ' + m);
  process.exit(1);
}
