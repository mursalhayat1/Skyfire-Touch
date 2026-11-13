// Adaptive performance engine (12.11): device-tier detection, runtime knob ladder, watchdog.
//
//   detectDeviceTier()  — one-shot hardware probe (no UA-only decisions): deviceMemory, cores,
//                         unmasked GPU string, pointer type, screen size. Picks the boot preset.
//   Adaptive            — the watchdog: every WINDOW it reads game.stats and, with a cooldown,
//                         degrades the cheapest still-not-floored knob when the median fps sits
//                         below target, or undoes the last knob when fps has clear headroom.
//                         Only knobs that systems read live every frame are in the ladder — the
//                         watchdog never emits 'quality' (that would re-save settings, reset
//                         cloud history and realloc shadow maps). terrainLod is the one exception
//                         and is pushed straight through terrain.setLodRatio.
//
// Manual play: a preset picked in Settings (or ?quality=) is respected — the watchdog still runs
// the ladder (it only trims live knobs within the preset), but never switches presets on its own
// unless the preset itself was resolved from 'auto'.
//
// Self tests: src/core/perf.selftest.js (pure logic, run in the browser).

import { QUALITY } from './quality.js';

// --------------------------------------------------------------------------- tier detection

/** Order for preset auto-steps (watchdog presetUp / presetDown walk this). */
export const PRESET_ORDER = ['ultralow', 'low', 'medium', 'high', 'ultra'];
/** Never auto-climb past this (ultra stays a manual pick: 128-step clouds are over any budget). */
export const AUTO_PRESET_CEILING = 'high';

/** Map device signals (mem GB, cores, gpu string, mobile-like) → tier 0..3. */
export function tierFromDevice({ mem, cores, gpu, isMobileLike }) {
  const g = String(gpu || '').toLowerCase();
  const strongDesktop = /rtx|rx [5-9]|arc a|gtx 1070|gtx 1080|apple m/.test(g);
  const midDesktop = /gtx 9[0-9]{2}|gtx 1050|gtx 1060|gtx 1650|mx[1-9]|iris xe|uhd 6[0-9]{2}|rx 5[0-9]0/.test(g);
  const weakDesktop = /intel.*(hd|uhd) graphics|intel.*iris (r )?x?e?/.test(g);
  const strongMobile = /apple a1[3-9]|apple a[2-9][0-9]|apple m|adreno 7[4-9]0|xclipse|mali-g7[7-9]/.test(g);

  if (isMobileLike) {
    // iOS hides deviceMemory; cores (6 on A12+, 8 on M-series iPads) carry the signal instead.
    if (strongMobile || (mem >= 6 && cores >= 6) || (mem === 0 && cores >= 6)) return 2; // modern phone / tablet
    if (mem >= 4 || cores >= 6) return 1;                                                // mid phone (4 GB class)
    return 0;                                                                            // 2–3 GB android
  }
  if (strongDesktop) return 3;
  if (mem >= 8 && cores >= 8) return 3;            // ≥16 GB desktop (Chrome caps deviceMemory at 8)
  if (midDesktop || cores >= 6) return 2;          // mid desktop GPU or many cores
  if (weakDesktop) return 1;                       // integrated graphics — before the big-memory check:
                                                   // an 8 GB Core i5 with an HD 520 is still an iGPU class
  if (mem >= 6) return 2;
  if (mem >= 4 || cores >= 4) return 1;
  return 0;                                        // 2 GB, 2 cores, unknown-weak
}

/** Tier → boot preset. Mobile never boots above medium (the watchdog may still climb one step). */
export function tierPreset(tier, isMobileLike) {
  const desktop = ['ultralow', 'low', 'medium', 'high'];
  const mobile = ['ultralow', 'low', 'medium', 'medium'];
  return (isMobileLike ? mobile : desktop)[Math.max(0, Math.min(3, tier))];
}

let tierCache = null;

/** One-shot probe. Cheap (a lost offscreen context); cached for the session. */
export function detectDeviceTier() {
  if (tierCache) return tierCache;
  let mem = 0, cores = 0, gpu = '';
  try { mem = navigator.deviceMemory || 0; } catch { /* ignore */ }
  try { cores = navigator.hardwareConcurrency || 0; } catch { /* ignore */ }
  try { gpu = probeGpuString(); } catch { /* ignore */ }
  let isMobileLike = false;
  try {
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const touch = (navigator.maxTouchPoints || 0) > 1;
    const side = Math.min(screen.width || 0, screen.height || 0);
    const uaMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || '');
    isMobileLike = (coarse && touch) || (touch && side > 0 && side < 500) || (coarse && uaMobile);
  } catch { /* ignore */ }
  const tier = tierFromDevice({ mem, cores, gpu, isMobileLike });
  tierCache = { tier, isMobileLike, gpu, mem, cores, preset: tierPreset(tier, isMobileLike) };
  return tierCache;
}

/** Unmasked GPU string via a throwaway WebGL2 context ('' when hidden or unavailable). */
function probeGpuString() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? (gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : (gl.getParameter(gl.RENDERER) || '');
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();               // hand the probe context back immediately
    return String(name);
  } catch { return ''; }
}

// --------------------------------------------------------------------------- runtime knob ladder

/**
 * The degradation ladder, cheapest visual change first. Each entry:
 *   key   — game.quality field (systems read it live every frame)
 *   down  — additive step when degrading (multiplicative when mult)
 *   mult  — multiply instead of add
 *   min   — never below (renderScale2 has its own deeper floor)
 *   maxF  — never above on the way up: the value recorded at the last preset switch
 * 'godrays'/'bloom' are booleans: down = false, up = restore the baseline flag.
 * renderScale appears twice: gentle DRS first, a deeper cut as the last resort before a preset drop.
 */
export const LADDER = [
  { key: 'renderScale', down: -0.12, min: 0.55 },
  { key: 'cloudSteps', down: -12, min: 32 },
  { key: 'cloudLightSteps', down: -1, min: 3 },
  { key: 'cloudScale', down: -0.06, min: 0.15 },
  { key: 'reflection', down: -0.1, min: 0 },
  { key: 'vegetation', down: -0.3, min: 0.15, mult: true },
  { key: 'particles', down: -0.3, min: 0.2, mult: true },
  { key: 'terrainLod', down: -0.15, min: 0.4, terrain: true },
  { key: 'godrays', off: true },
  { key: 'bloom', off: true },
  { key: 'renderScale', down: -0.08, min: 0.35 },
];

// --------------------------------------------------------------------------- watchdog

const WINDOW_MS = 2000;          // sample interval (game.stats.fps is smoothed over ~0.5 s)
const KEEP_WINDOWS = 3;          // median over the last 3 samples before acting
const COOLDOWN_MS = 8000;        // no two ladder changes closer than this
const PRESET_COOLDOWN_MS = 30000;
const DOWN_FPS = 27;             // median below → degrade (30 fps target minus hysteresis)
const UP_FPS = 52;               // median above → undo the last knob
const UP_WINDOWS = 4;            // …for this many windows
const UP_PRESET_WINDOWS = 6;     // sustained 60-class fps before a preset climb
const PRESET_RECLIMB_MS = 300000; // after an auto drop, wait 5 min before climbing back (anti-flap)

/**
 * Pure-logic watchdog. All side effects are injected (clock, stats, apply, setPreset, hidden),
 * so perf.selftest.js can drive it without a renderer.
 */
export class Adaptive {
  constructor(deps = {}) {
    this.clock = deps.clock || (() => performance.now());
    this.stats = deps.stats || (() => ({ fps: 60 }));
    this.hidden = deps.hidden || (() => typeof document !== 'undefined' && document.hidden);
    this.apply = deps.apply || (() => {});           // (key, value, entry) — mutate game.quality (+ terrain push)
    this.setPreset = deps.setPreset || (() => {});   // (name) — full preset switch through game.setQuality
    this.cap = deps.cap || AUTO_PRESET_CEILING;
    this.stack = [];                                 // applied knobs [{key, value(=old), off, base}]
    this.windows = [];
    this.coolUntil = 0;
    this.presetCoolUntil = 0;
    this.highStreak = 0;
    this.lastDropAt = -1;                            // anti-flap: no climb back within 5 min of a drop
    this.base = null;                                // {quality snapshot, capName} at the last preset switch
    this.enabled = true;
    this.autoOwned = true;                           // does the watchdog own the current preset?
    this.autoCap = deps.autoCap || AUTO_PRESET_CEILING;
  }

  /** Baseline after any preset switch (watchdog or manual): ladder restarts from the fresh preset. */
  onQualityChange(name, autoOwned) {
    if (autoOwned !== undefined) this.autoOwned = !!autoOwned;
    this.stack = [];
    this.windows = [];
    this.highStreak = 0;
    if (name && QUALITY[name]) {
      this.base = { ...QUALITY[name] };
      this.baseName = name;
    }
  }

  /** Force the current game.quality values into the baseline (used when knobs were trimmed pre-init). */
  syncBase(q) { if (q) this.base = { ...q }; }

  tick() {
    if (!this.enabled || this.hidden()) { this.windows = []; this.highStreak = 0; return null; }
    const now = this.clock();
    const fps = this.stats()?.fps ?? 0;
    if (!(fps > 0)) return null;                     // no believable sample yet
    this.windows.push(fps);
    if (this.windows.length > KEEP_WINDOWS) this.windows.shift();
    if (this.windows.length < KEEP_WINDOWS) return null;

    const s = [...this.windows].sort((a, b) => a - b);
    const median = s[1];

    // --- degrade
    if (median < DOWN_FPS) {
      this.highStreak = 0;
      if (now < this.coolUntil) return null;
      const action = this.degrade(now);
      if (action) return action;
      if (now >= this.presetCoolUntil) return this.stepPreset(-1, now);   // ladder exhausted → preset drop
      return null;
    }

    // --- upgrade (undo knobs; then, rarely, climb one preset)
    if (median >= UP_FPS) {
      this.highStreak++;
      if (this.stack.length) {
        if (this.highStreak >= UP_WINDOWS && now >= this.coolUntil) return this.upgrade(now);
        return null;
      }
      if (this.highStreak >= UP_PRESET_WINDOWS && now >= this.presetCoolUntil
        && (this.lastDropAt < 0 || now - this.lastDropAt >= PRESET_RECLIMB_MS)) {
        return this.stepPreset(+1, now);
      }
      return null;
    }

    this.highStreak = 0;
    return null;
  }

  /** One ladder step down. Returns a record of what changed (for the overlay + tests). */
  degrade(now) {
    let pos = this.stack.length;
    while (pos < LADDER.length) {
      const entry = LADDER[pos];
      const baseVal = this.current(entry.key);
      if (entry.off) {
        if (baseVal === false) { pos++; continue; } // already off in this preset — try the next knob
        this.apply(entry.key, false, entry);
        this.stack.push({ key: entry.key, off: true, base: baseVal });
        this.coolUntil = now + COOLDOWN_MS;
        return { kind: 'knob', key: entry.key, value: false, entry };
      }
      const val = typeof baseVal === 'number' ? baseVal : 0;
      const next = entry.mult
        ? Math.max(entry.min, val * (1 + entry.down))
        : Math.max(entry.min, val + entry.down);
      if (!(next < val - 1e-4)) { pos++; continue; } // floored already — try the next knob
      this.apply(entry.key, next, entry);
      this.stack.push({ key: entry.key, value: val });
      this.coolUntil = now + COOLDOWN_MS;
      return { kind: 'knob', key: entry.key, value: next, entry };
    }
    return null;
  }

  /** Undo the most recent knob (exact previous value). */
  upgrade(now) {
    const top = this.stack.pop();
    if (!top) return null;
    if (top.off) this.apply(top.key, top.base, LADDER.find((e) => e.key === top.key) || {});
    else this.apply(top.key, top.value, LADDER.find((e) => e.key === top.key) || {});
    this.coolUntil = now + COOLDOWN_MS;
    this.highStreak = 0;
    return { kind: 'knob', key: top.key, value: top.off ? top.base : top.value, restore: true };
  }

  /** Climb/drop one preset. Only an auto-owned preset climbs (manual pins never), and never
   *  above the mode ceiling (mobile: medium) or within 5 min of an auto drop (anti-flap). */
  stepPreset(dir, now) {
    const cur = this.baseName;
    const i = PRESET_ORDER.indexOf(cur);
    if (i < 0) return null;
    if (dir > 0) {
      if (!this.autoOwned) return null;
      const capI = PRESET_ORDER.indexOf(this.autoCap);
      const targetI = Math.min(i + 1, Math.max(capI, 0));
      if (targetI <= i) return null;
      const target = PRESET_ORDER[targetI];
      this.presetCoolUntil = now + PRESET_COOLDOWN_MS;
      this.setPreset(target);
      this.highStreak = 0;
      return { kind: 'preset', dir: +1, name: target };
    }
    const target = PRESET_ORDER[Math.max(0, i - 1)];
    if (target === cur) return null;
    this.presetCoolUntil = now + PRESET_COOLDOWN_MS;
    this.lastDropAt = now;
    this.setPreset(target);
    this.highStreak = 0;
    return { kind: 'preset', dir: -1, name: target };
  }

  /** Live value of a knob on the object the game is currently reading. */
  current(key, q) {
    if (q) return q[key];
    return this.live?.[key];
  }
}

// --------------------------------------------------------------------------- the game system

export function createPerfSystem(game) {
  const tierInfo = detectDeviceTier();

  const adaptive = new Adaptive({
    stats: () => game.stats,
    hidden: () => document.hidden || game.state === 'paused',
    autoCap: tierInfo.isMobileLike ? 'medium' : AUTO_PRESET_CEILING,   // a mobile never auto-climbs past medium
    apply: (key, value, entry) => {
      game.quality[key] = value;
      if (entry?.terrain) game.terrain?.setLodRatio?.(value);
    },
    setPreset: (name) => {
      game.perfAuto = true;                        // a watchdog climb/drop keeps auto semantics
      game.setQuality(name);
    },
    cap: AUTO_PRESET_CEILING,
  });
  adaptive.onQualityChange(game.quality?.name, game.perfAuto);   // seed the baseline from the boot preset

  const perf = {
    name: 'perf',
    order: 95,
    tier: tierInfo,
    adaptive,
    acc: 0,
    events: [],                                    // recent watchdog actions for the overlay
    /** Settings picked 'auto': resolve the tier preset now and mark the watchdog a full owner. */
    applyTier() {
      const t = detectDeviceTier();
      game.perfAuto = true;
      game.setQuality(t.preset);
      return t.preset;
    },
  };

  perf.update = (simDt, realDt) => {
    adaptive.live = game.quality;                // knobs degrade against what the game reads now
    adaptive.acc = (adaptive.acc ?? 0) + realDt;
    if (adaptive.acc < WINDOW_MS / 1000) { if (overlay) refreshOverlay(); return; }
    adaptive.acc = 0;
    const action = adaptive.tick();
    if (action) {
      perf.events.push({ at: game.time.real, ...action });
      if (perf.events.length > 12) perf.events.shift();
    }
    if (overlay) refreshOverlay();
  };

  // Re-baseline whenever the preset changes for any reason (settings pick, watchdog preset step,
  // URL pin). The watchdog's own knob mutations never emit 'quality', so no loop. The preset's
  // owner (auto vs the player's manual pick) decides whether the watchdog may climb it later.
  game.events.on('quality', (q) => adaptive.onQualityChange(q?.name, game.perfAuto));

  // ---- dev-only overlay (?debug in the URL, F3 to hide/show): never exists without the debug flag,
  // so the production build ships none of it.
  let overlay = null;
  if (game.debugMode || game.params?.has?.('debug')) {
    overlay = document.createElement('div');
    overlay.id = 'perf-overlay';
    overlay.style.cssText = 'position:fixed;left:8px;top:8px;z-index:9999;font:11px/1.45 ui-monospace,Consolas,monospace;'
      + 'color:#e8f4ff;background:rgba(6,10,18,.82);padding:8px 10px;border:1px solid rgba(140,180,255,.35);'
      + 'border-radius:8px;pointer-events:none;white-space:pre;min-width:250px;text-shadow:0 1px 2px rgba(0,0,0,.8);';
    document.body.appendChild(overlay);
    perf.toggleOverlay = () => { overlay.hidden = !overlay.hidden; };
    window.addEventListener('keydown', (e) => { if (e.code === 'F3') { e.preventDefault(); perf.toggleOverlay(); } });
  }
  const mb = (b) => (b == null ? '?' : (b / 1048576).toFixed(0));
  function refreshOverlay() {
    const q = game.quality, s = game.stats, st = game.size || {};
    const gl = game.renderer?.getContext?.();
    let heap = '';
    try {
      const m = performance.memory;
      if (m) heap = `\nheap      ${mb(m.usedJSHeapSize)}/${mb(m.jsHeapSizeLimit)} MB`;
    } catch { /* ignore */ }
    const scale = (q.renderScale ?? 1).toFixed(2);
    const eff = st.pw ? `${Math.round(st.pw * (q.renderScale ?? 1))}×${Math.round(st.ph * (q.renderScale ?? 1))}` : '?';
    const evts = perf.events.slice(-4).map((e) => (e.kind === 'preset' ? `${e.dir > 0 ? '▲' : '▼'} preset→${e.name}` : `knob ${e.key}=${typeof e.value === 'boolean' ? e.value : (+e.value).toFixed(2)}`)).join('  ');
    overlay.textContent =
      `fps ${s.fps.toFixed(1)}  frame ${s.frameMs.toFixed(1)}ms  cpu ${s.cpuMs.toFixed(1)}ms\n`
      + `profile   ${q.name}${game.perfAuto ? ' (auto)' : ' (pinned)'}  ladder ${adaptive.stack.length}/${LADDER.length}\n`
      + `render    ${st.pw || '?'}×${st.ph || '?'} @dpr ${(st.dpr || 1).toFixed(2)}  scale ${scale} → ${eff}\n`
      + `scene     ${s.drawCalls} draws  ${(s.triangles / 1000).toFixed(0)}k tris\n`
      + `backend   ${gl ? 'webgl2' : 'webgl'}${tierInfo.gpu ? ' · ' + tierInfo.gpu.slice(0, 46) : ''}${heap}\n`
      + `device    ${tierInfo.isMobileLike ? 'mobile' : 'desktop'} tier${tierInfo.tier}  mem ${tierInfo.mem || '?'}GB  cores ${tierInfo.cores || '?'}  dpr ${(window.devicePixelRatio || 1).toFixed(2)}\n`
      + (evts ? `recent    ${evts}\n` : '');
  }

  game.perf = perf;
  return perf;
}

export default createPerfSystem;
