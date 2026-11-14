// Playgama publication: stage game/ → dist/skyfire-playgama/ and verify the archive structure.
//   node tools/publish.mjs          (stages + zips + verifies)
// Excluded from the archive: the dev/launcher scripts (serve.mjs, serve.py, server.ps1,
// install.ps1, launch.ps1, uninstall.ps1, skyfire.ico — the page's icon is a data URI).
import { cpSync, mkdirSync, rmSync, existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const GAME = path.join(ROOT, 'game');
const DIST = path.join(ROOT, 'dist');
const STAGE = path.join(DIST, 'skyfire-playgama');
const ZIP = path.join(DIST, 'skyfire-playgama.zip');
const EXCLUDE = new Set(['serve.mjs', 'serve.py', 'server.ps1', 'install.ps1', 'launch.ps1', 'uninstall.ps1', 'skyfire.ico', 'skyfire.pdb']);

function fail(msg) { console.error('PUBLISH FAIL: ' + msg); process.exitCode = 1; process.exit(1); }
if (!existsSync(path.join(GAME, 'index.html'))) fail('game/index.html not found');

// 1. Stage (fresh).
rmSync(STAGE, { recursive: true, force: true });
mkdirSync(STAGE, { recursive: true });
const copy = (rel) => cpSync(path.join(GAME, rel), path.join(STAGE, rel), { recursive: true });
for (const rel of ['assets', 'src', 'vendor', 'index.html', 'styles.css', 'playgama-bridge-config.json']) {
  if (!existsSync(path.join(GAME, rel))) fail('missing required path: game/' + rel);
  copy(rel);
}
// Top-level exclusions only (dirs copied wholesale are Latin-only by design — checked below).
for (const name of readdirSync(STAGE)) {
  if (EXCLUDE.has(name)) fail('excluded file leaked into stage: ' + name);
}

// 2. Latin-only names everywhere in the stage (Playgama requirement).
const bad = [];
(function walk(dir, rel) {
  for (const name of readdirSync(dir)) {
    if (!/^[\x20-\x7E]+$/.test(name)) bad.push(rel + '/' + name);
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, rel + '/' + name);
  }
})(STAGE, '');
if (bad.length) fail('non-Latin file names: ' + bad.join(', '));

// 3. Zip via PowerShell Compress-Archive (entry at archive root = staged dir contents).
if (existsSync(ZIP)) rmSync(ZIP, { force: true });
const ps = spawnSync('powershell', [
  '-NoProfile', '-Command',
  `Compress-Archive -Path '${STAGE}\\*' -DestinationPath '${ZIP}' -CompressionLevel Optimal; if ($?) { exit 0 } else { exit 1 }`,
], { stdio: ['ignore', 'pipe', 'pipe'] });
if (ps.status !== 0) fail('Compress-Archive failed: ' + (ps.stderr?.toString() || ps.stdout?.toString() || ps.status));

// 4. Verify the archive: index.html at root, size budget, entry sanity.
const zps = spawnSync('powershell', [
  '-NoProfile', '-Command',
  `Add-Type -AssemblyName System.IO.Compression.FileSystem; ` +
  `$z = [System.IO.Compression.ZipFile]::OpenRead('${ZIP}'); ` +
  `$names = $z.Entries.FullName; ` +
  `$idx = $names -contains 'index.html'; ` +
  `$cfg = $names -contains 'playgama-bridge-config.json'; ` +
  `$uncompressed = ($z.Entries | Measure-Object Length -Sum).Sum; ` +
  `$zipBytes = (Get-Item '${ZIP}').Length; ` +
  `$count = $z.Entries.Count; ` +
  `$z.Dispose(); ` +
  `"indexHtml=$idx configJson=$cfg count=$count uncompressed=$uncompressed zipBytes=$zipBytes"`,
], { stdio: ['ignore', 'pipe', 'pipe'] });
const out = zps.stdout?.toString() || '';
console.log('[zip] ' + out.trim());
if (!out.includes('indexHtml=True')) fail('index.html is not at the archive root');
if (!out.includes('configJson=True')) fail('playgama-bridge-config.json is not at the archive root');
const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
const mUncompressed = out.match(/uncompressed=(\d+)/), mZip = out.match(/zipBytes=(\d+)/), mCount = out.match(/count=(\d+)/);
if (mUncompressed && Number(mUncompressed[1]) > 300 * 1048576) fail('uncompressed size over 300 MB');
console.log(`[publish] OK — ${mCount?.[1]} entries, ${mb(Number(mZip?.[1] || 0))} zip / ${mb(Number(mUncompressed?.[1] || 0))} unpacked → ${path.relative(ROOT, ZIP)}`);
