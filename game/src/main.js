// Boot: create the Game, load every system from systems.js, then hand control to the UI (title screen).
//   ?quality=low|medium|high|ultra   ?debug (exposes debug helpers)   ?sandbox=<name> (src/sandbox/<name>.js)
//   ?skip=riders|titan (debug only: jump the director to a phase)    ?capture (preserveDrawingBuffer for screenshots)
import { Game } from './core/game.js';
import { createInput } from './core/input.js';
import { setAutoQualityResolver } from './core/quality.js';
import { detectDeviceTier } from './core/perf.js';
import { BridgeCore, SETTINGS_KEY } from './core/bridge.js';
import { storeGet, storeGetJson, storeSet, seedCache, setCloudStore, legacyLocalGet } from './core/store.js';
import { SYSTEMS } from './systems.js';
import { tr, lang, onLang, setLangAuto } from './ui/i18n.js';

// Quality 'auto' (the default): resolve the boot preset from the device tier (core/perf.js).
setAutoQualityResolver(() => detectDeviceTier().preset);

const params = new URLSearchParams(location.search);
// a host page may preset parameters (the web build of the keyboard-and-mouse link sets 'touch=0', since a claude.ai
// artifact gets no query string); a parameter in the address still wins
for (const [k, v] of new URLSearchParams(globalThis.SKYFIRE_PARAMS || '')) if (!params.has(k)) params.set(k, v);
const canvas = document.getElementById('view');
const bootFill = document.getElementById('boot-fill');
const bootNote = document.getElementById('boot-note');
const bootTrack = document.getElementById('boot-track');
const bootDragon = document.getElementById('boot-dragon');
const bootPercent = document.getElementById('boot-percent');

// Keep the dragon aligned with real loader progress; no fake timer is used.
let currentBootProgress = 0;
function setBootProgress(value) {
  const p = Math.max(0, Math.min(1, Number.isFinite(Number(value)) ? Number(value) : 0));
  currentBootProgress = p;
  const percent = Math.round(p * 100);
  if (bootFill) bootFill.style.width = percent + '%';
  if (bootPercent) bootPercent.textContent = percent + '%';
  if (bootTrack) bootTrack.setAttribute('aria-valuenow', String(percent));
  if (bootDragon && bootTrack) {
    const inset = 28;
    const travel = Math.max(0, bootTrack.clientWidth - inset * 2);
    bootDragon.style.transform = `translate3d(${inset + travel * p}px, 0, 0) translateX(-50%)`;
  }
}
if (typeof window !== 'undefined') window.addEventListener('resize', () => setBootProgress(currentBootProgress), { passive: true });
const errors = [];

// Languages (29.09): the boot screen in the player's language — index.html's static English lines are replaced at once
// (the logo SKYFIRE stays); the "Preparing …" line per system (English: `Preparing ${name}…`, the system's own name).
// (fix 29.09: index.html keeps its two lines visibility: hidden — a Russian player saw the English ones for ~20 ms
// before this module ran; they are shown here once they read in the player's language. The tab title follows too.)
const BOOT_STEP = {
  sky: () => tr('Preparing sky…'), terrain: () => tr('Preparing terrain…'), water: () => tr('Preparing water…'),
  vegetation: () => tr('Preparing vegetation…'), clouds: () => tr('Preparing clouds…'), progress: () => tr('Preparing progress…'),
  player: () => tr('Preparing player…'), enemies: () => tr('Preparing enemies…'), titan: () => tr('Preparing titan…'),
  fx: () => tr('Preparing fx…'), director: () => tr('Preparing director…'), ambient: () => tr('Preparing ambient…'),
  cameraRig: () => tr('Preparing cameraRig…'), audio: () => tr('Preparing audio…'), hud: () => tr('Preparing hud…'),
  movesHud: () => tr('Preparing movesHud…'), touchUI: () => tr('Preparing touchUI…'), pipeline: () => tr('Preparing pipeline…'),
};
const bootStep = (name) => (BOOT_STEP[name] ? BOOT_STEP[name]() : lang() === 'en' ? `Preparing ${name}…` : tr('Preparing…'));
if (bootNote) bootNote.textContent = tr('Loading…');
setBootProgress(0);
const setTitle = () => { document.title = 'Skyfire: ' + tr('Riders of the Cloud Sea'); };
setTitle();
onLang(setTitle);

function showError(msg) {
  errors.push(msg);
  let box = document.getElementById('boot-errors');
  if (!box) {
    box = document.createElement('div');
    box.id = 'boot-errors';
    box.className = 'boot-errors';
    document.body.appendChild(box);
  }
  box.textContent = errors.slice(-6).join('\n');
}

async function boot() {
  // Playgama Bridge (v2, perf 11.26): initialize per the wiki before anything else — including the
  // WebGL2 gate: the platform's build check runs the archive on a harness that may have no WebGL2,
  // and a game that returns before bridge.initialize() fails the check (BRIDGE_NOT_INITIALIZED).
  // Then restore the platform's cloud copy of the settings before the Game reads the local mirror.
  // The SDK is absent on plain hosts (mock platform) and possibly unreachable offline — a stalled
  // init may not delay the first playable frame, so it races a 5 s fallback into degraded mode.
  const bridge = new BridgeCore();
  window.__skyfireBridge = bridge;       // test handle
  const bridgeStalled = (ms) => new Promise((r) => setTimeout(() => r(false), ms));
  await Promise.race([bridge.init(), bridgeStalled(5000)]);
  // Storage (perf 11.26, Playgama 3.2.1): every persisted key routes through src/core/store.js —
  // cloud storage on a platform, localStorage only when cloud storage is unavailable. The legacy
  // local copies fill the keys the cloud doesn't have yet (one-time migration; the write below
  // sends them to the cloud) and 'skyfire.settings' additionally compares saved copies.
  const STORE_KEYS = [SETTINGS_KEY, 'skyfire.camera', 'skyfire.survival.best', 'skyfire.survival.hud', 'skyfire.tips'];
  let cloudValues = [];
  try { cloudValues = (await bridge.storageGet(STORE_KEYS)) || []; } catch { /* storage blocked: local only */ }
  seedCache(STORE_KEYS.map((k, i) => [k, cloudValues[i] ?? null]));
  setCloudStore((k, v) => { bridge.storageSet([k], [v]); });   // write-behind; never awaited
  for (let i = 0; i < STORE_KEYS.length; i++) {
    const k = STORE_KEYS[i];
    const localRaw = legacyLocalGet(k);      // the older local copy (read-only legacy access)
    let out = storeGet(k);                   // the cloud-backed cache value (string) or null
    if (out == null) out = localRaw;         // cloud empty → adopt the local copy (migrates it)
    else if (k === SETTINGS_KEY) {
      const adopted = BridgeCore.adoptSettings(localRaw, out);
      if (adopted) out = adopted;            // cloud wins when the copies differ
    }
    if (out != null) storeSet(k, String(out));   // cache + one fire-and-forget cloud write
  }
  const bootSettings = storeGetJson(SETTINGS_KEY, null);
  const savedQuality = typeof bootSettings?.quality === 'string' ? bootSettings.quality : undefined;
  // Language (Playgama 3.4.2): the player's platform language wins when their preference is auto.
  const langPref = typeof bootSettings?.language === 'string' ? bootSettings.language : 'auto';
  if (langPref === 'auto' && bridge.available && bridge.language) setLangAuto(bridge.language);

  if (!canvas.getContext('webgl2')) {
    bootNote.textContent = tr('This game needs WebGL 2. Please open it in a recent version of Chrome, Edge, Safari or Firefox.');
    bridge.progress(100);              // the page is interactive from here: the compat note is the screen
    bridge.gameReady();
    return;
  }

  const game = new Game(canvas, params, { savedQuality });
  window.__skyfire = game;              // read-only handle for tests and the debug overlay

  // Bridge event wiring: pause (ads AND tab switches raise the same event) and the platform mute.
  let bridgePaused = false;
  bridge.onPause = (paused) => {
    const act = BridgeCore.pauseAction(paused, game.state, bridgePaused);
    if (act === 'pause') { bridgePaused = true; game.setState('paused'); }
    else if (act === 'resume') { bridgePaused = false; game.setState('play'); }
  };
  bridge.onAudio = (enabled) => {
    try {
      const a = game.audio;
      if (a?.setPlatformMuted) a.setPlatformMuted(!enabled);
      else a?.setMuted?.(!enabled || !!game.hud?.settings?.muted);
    } catch { /* audio may not exist yet */ }
  };
  // The results/pause page transition (Retry / Quit) is the game's natural interstitial break.
  game.bridgeAd = (then) => bridge.beforePageTransition('run_end', then);

  game.add(createInput(game), 0);
  game.events.on('system:error', ({ name, error }) => showError(`${name}: ${error?.message || error}`));

  const sandbox = params.get('sandbox');
  let list = SYSTEMS;
  let sandboxModule = null;
  if (sandbox) {
    sandboxModule = await import(`./sandbox/${sandbox}.js`);
    list = sandboxModule.systems ? SYSTEMS.filter((s) => sandboxModule.systems.some((n) => s.path.includes(n))) : SYSTEMS;
  }

  // Load modules in parallel, register in order.
  const loaded = await Promise.all(list.map(async (entry) => {
    try {
      const mod = await import(entry.path);
      return { entry, create: mod.default };
    } catch (e) {
      console.error('[boot] failed to load', entry.path, e);
      showError(`${entry.path}: ${e.message}`);
      return null;
    }
  }));
  for (const item of loaded) {
    if (!item || typeof item.create !== 'function') continue;
    try {
      const sys = item.create(game);
      if (sys) game.add(sys, item.entry.order);
    } catch (e) {
      console.error('[boot] create failed', item.entry.path, e);
      showError(`${item.entry.path}: ${e.message}`);
    }
  }

  await game.init((p, name) => {
    bridge.progress(p * 100);            // platform loading progress (no-op without the SDK)
    setBootProgress(p);
    bootNote.textContent = bootStep(name);
  });
  setBootProgress(1);
  if (sandboxModule?.setup) await sandboxModule.setup(game);

  document.getElementById('boot').classList.add('hidden');
  game.setState(sandbox ? 'play' : 'title');
  game.start();
  bridge.gameReady();                    // first interactive frame (once)
}

boot().catch((e) => {
  console.error(e);
  showError(e.message || String(e));
  bootNote.textContent = tr('Something went wrong while loading. Please reload the page.');
});
