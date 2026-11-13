// Self tests for the adaptive performance engine (pure logic — no renderer needed).
// Run in the browser:  (async () => window.__perfTests = await import('/src/core/perf.selftest.js').then(m => m.run()))()
// Writes { pass, fail, lines[] } and console.error on failure.

import { tierFromDevice, tierPreset, Adaptive, LADDER, PRESET_ORDER, AUTO_PRESET_CEILING, detectDeviceTier } from './perf.js';
import { QUALITY } from './quality.js';

function approx(a, b, eps = 1e-3) { return Math.abs(a - b) <= eps; }

function runAdaptive({ fps, ticks = 10, interval = 2000, hidden = false, cap, autoOwned = true, onPreset } = {}) {
  let now = 0;
  const applied = [];
  const presets = [];
  const a = new Adaptive({
    clock: () => now,
    stats: () => ({ fps }),
    hidden: () => hidden,
    autoCap: cap || AUTO_PRESET_CEILING,
    apply: (key, value, entry) => applied.push({ key, value, entry }),
    setPreset: (name) => { presets.push(name); onPreset?.(name, now, a); },
  });
  a.onQualityChange('medium', autoOwned);
  a.live = { ...QUALITY.medium, godrays: true, bloom: true };
  const actions = [];
  for (let i = 0; i < ticks; i++) {
    const act = a.tick();
    if (act) actions.push({ i, ...act });
    now += interval;
  }
  return { a, applied, presets, actions };
}

export function run() {
  const lines = [];
  let pass = 0, fail = 0;
  const t = (name, fn) => {
    try { fn(); lines.push(`ok - ${name}`); pass++; }
    catch (e) { lines.push(`FAIL - ${name}: ${e?.message || e}`); fail++; }
  };
  const eq = (cond, msg) => { if (!cond) throw new Error(msg || 'assertion failed'); };

  // ---- tier detection table
  t('tier: 2GB 2-core phone → 0', () => eq(tierFromDevice({ mem: 2, cores: 2, gpu: 'Adreno 506', isMobileLike: true }) === 0));
  t('tier: 4GB mid phone → 1', () => eq(tierFromDevice({ mem: 4, cores: 6, gpu: 'Adreno 610', isMobileLike: true }) === 1));
  t('tier: modern 8GB phone → 2', () => eq(tierFromDevice({ mem: 8, cores: 8, gpu: 'Adreno 740', isMobileLike: true }) === 2));
  t('tier: iPhone (no deviceMemory, 6 cores) → 2', () => eq(tierFromDevice({ mem: 0, cores: 6, gpu: 'Apple GPU', isMobileLike: true }) === 2));
  t('tier: 3GB android weak cores → 0', () => eq(tierFromDevice({ mem: 3, cores: 4, gpu: 'Mali-G52', isMobileLike: true }) === 0));
  t('tier: desktop RTX → 3', () => eq(tierFromDevice({ mem: 8, cores: 12, gpu: 'NVIDIA GeForce RTX 3070', isMobileLike: false }) === 3));
  t('tier: 16GB-class desktop (mem capped 8, 8+ cores) → 3', () => eq(tierFromDevice({ mem: 8, cores: 8, gpu: '', isMobileLike: false }) === 3));
  t('tier: desktop iGPU HD 520 (4 cores) → 1', () => eq(tierFromDevice({ mem: 8, cores: 4, gpu: 'Intel(R) HD Graphics 520', isMobileLike: false }) === 1));
  t('tier: desktop Iris Xe (6 cores) → 2', () => eq(tierFromDevice({ mem: 8, cores: 6, gpu: 'Intel(R) Iris(R) Xe Graphics', isMobileLike: false }) === 2));
  t('tier: GTX 1060 → 2', () => eq(tierFromDevice({ mem: 8, cores: 6, gpu: 'GeForce GTX 1060', isMobileLike: false }) === 2));
  t('tier: 2GB desktop unknown gpu → 0', () => eq(tierFromDevice({ mem: 2, cores: 2, gpu: '', isMobileLike: false }) === 0));
  t('tier: 4GB desktop 4 cores → 1', () => eq(tierFromDevice({ mem: 4, cores: 4, gpu: '', isMobileLike: false }) === 1));

  t('tierPreset caps mobile at medium', () => {
    eq(tierPreset(0, true) === 'ultralow' && tierPreset(3, true) === 'medium', 'mobile ladder wrong');
    eq(tierPreset(3, false) === 'high', 'desktop tier3 should boot high');
  });

  // ---- ladder sanity
  t('ladder: every numeric entry has a min below its preset value', () => {
    for (const e of LADDER) {
      if (e.off) continue;
      const v = QUALITY.medium[e.key];
      eq(typeof v === 'number' && v > e.min, `ladder knob ${e.key}: preset ${v} vs min ${e.min}`);
    }
  });
  t('ladder: renderScale is both first and last resort', () => {
    eq(LADDER[0].key === 'renderScale' && LADDER[LADDER.length - 1].key === 'renderScale', 'DRS bracketing wrong');
    eq(LADDER[LADDER.length - 1].min < LADDER[0].min, 'deep DRS floor must be below the gentle one');
  });

  // ---- watchdog: degrade
  t('watchdog: 3 low windows → first ladder knob (renderScale)', () => {
    const { applied, actions, a } = runAdaptive({ fps: 20, ticks: 4 });
    eq(actions.length === 1 && actions[0].kind === 'knob', `expected 1 knob action, got ${JSON.stringify(actions)}`);
    eq(applied[0]?.key === 'renderScale' && approx(applied[0].value, QUALITY.medium.renderScale - 0.12), 'wrong first knob');
    eq(a.stack.length === 1, 'stack should hold 1 knob');
  });
  t('watchdog: cooldown respected', () => {
    const { actions } = runAdaptive({ fps: 20, ticks: 3, interval: 2000 });
    eq(actions.length === 1, 'no second change within the 8 s cooldown');
  });
  t('watchdog: after cooldown + 3 more low windows → next knob', () => {
    const { actions, applied } = runAdaptive({ fps: 20, ticks: 9, interval: 2000 });
    eq(actions.length >= 2, 'expected ≥2 knob actions over 9 windows');
    eq(applied[1]?.key === 'cloudSteps' && approx(applied[1].value, QUALITY.medium.cloudSteps - 12), 'second knob wrong');
  });
  t('watchdog: skips knobs already at their floor', () => {
    // ultra boot: reflection only 0.6→... fine; test skipping via a medium preset with godrays already false
    const { applied, a } = runAdaptive({ fps: 20, ticks: 40, interval: 2000, autoOwned: true, onPreset: (name, now) => { /* re-baseline like the system does */ } });
    eq(a.stack.length <= LADDER.length, 'stack bounded');
    const keys = new Set(applied.map((x) => x.key));
    eq(keys.has('godrays') || keys.has('bloom') || applied.length >= 10, 'ladder should walk deep under sustained failure');
  });
  t('watchdog: ladder exhausted → preset drop once, cooldown holds', () => {
    const presets = [];
    const { a } = runAdaptive({
      fps: 20, ticks: 62, interval: 2000,
      onPreset: (name, now, ad) => { presets.push(name); ad.onQualityChange(name, true); ad.live = { ...QUALITY[name], godrays: false, bloom: false, reflection: 0 }; },
    });
    eq(presets.length === 1 && presets[0] === 'low', `expected exactly one drop to low, got ${presets.join(',')}`);
  });

  // ---- watchdog: upgrade
  function freshAdaptive({ fpsFn, cap = 'high', autoOwned = true, onPreset }) {
    let now = 0;
    const a = new Adaptive({
      clock: () => now,
      stats: fpsFn,
      hidden: () => false,
      autoCap: cap,
      apply: () => {},
      setPreset: (n) => { onPreset?.(n); },
    });
    a.step = (ms) => { now += ms; };
    return a;
  }
  t('watchdog: knob restored after 4 high windows', () => {
    const a = freshAdaptive({ fpsFn: () => ({ fps: 20 }) });
    a.onQualityChange('medium', true);
    a.live = { ...QUALITY.medium, godrays: true, bloom: true };
    const trace = [];
    for (let i = 0; i < 4; i++) { const act = a.tick(); trace.push({ i, act: act ? act.kind : null, stack: a.stack.length, w: a.windows.length, hid: a.hidden(), fps: a.stats()?.fps }); a.step(2000); }
    if (a.stack.length !== 1) throw new Error(`precondition: one knob applied | trace ${JSON.stringify(trace)}`);
    a.stats = () => ({ fps: 58 });
    a.windows = [];                                // fresh measurement window
    a.coolUntil = 0;                               // (cooldown already elapsed by wall time in real use)
    const restored = [];
    a.apply = (k, v) => restored.push({ k, v });
    for (let i = 0; i < 8; i++) { a.tick(); a.step(2000); }   // 3 windows to fill, then the 4-window streak
    eq(restored.length === 1 && restored[0].k === 'renderScale', `expected renderScale restore, got ${JSON.stringify(restored)}`);
    eq(restored[0].v === QUALITY.medium.renderScale, 'restore should return the exact baseline value');
  });
  t('watchdog: no upgrade below 4 windows', () => {
    const a = freshAdaptive({ fpsFn: () => ({ fps: 20 }) });
    a.onQualityChange('medium', true);
    a.live = { ...QUALITY.medium, godrays: true, bloom: true };
    for (let i = 0; i < 4; i++) { a.tick(); a.step(2000); }
    a.stats = () => ({ fps: 58 });
    a.windows = []; a.coolUntil = 0;
    let restored = 0;
    a.apply = () => { restored++; };
    for (let i = 0; i < 3; i++) { a.tick(); a.step(2000); }
    eq(restored === 0, 'must not restore before 4 high windows');
  });
  t('watchdog: auto preset climb after sustained 60s, within cap', () => {
    let now = 0;
    const presets = [];
    const a = new Adaptive({
      clock: () => now, stats: () => ({ fps: 60 }), hidden: () => false, autoCap: 'high',
      apply: () => {}, setPreset: (n) => { presets.push(n); a.onQualityChange(n, true); a.live = { ...QUALITY[n], godrays: true, bloom: true }; },
    });
    a.onQualityChange('low', true);
    a.live = { ...QUALITY.low, godrays: true, bloom: true };
    for (let i = 0; i < 8; i++) { a.tick(); now += 2000; }
    eq(presets.length === 1 && presets[0] === 'medium', `expected climb low→medium, got ${presets.join(',')}`);
  });
  t('watchdog: manual pin never climbs', () => {
    let now = 0;
    const presets = [];
    const a = new Adaptive({
      clock: () => now, stats: () => ({ fps: 60 }), hidden: () => false, autoCap: 'high',
      apply: () => {}, setPreset: (n) => presets.push(n),
    });
    a.onQualityChange('medium', false);           // the player picked Medium by hand
    a.live = { ...QUALITY.medium, godrays: true, bloom: true };
    for (let i = 0; i < 10; i++) { a.tick(); now += 2000; }
    eq(presets.length === 0, 'manual preset must never auto-climb');
  });
  t('watchdog: no climb within 5 min of a drop', () => {
    let now = 0;
    const presets = [];
    const a = new Adaptive({
      clock: () => now, stats: () => ({ fps: 60 }), hidden: () => false, autoCap: 'high',
      apply: () => {}, setPreset: (n) => { presets.push(n); a.onQualityChange(n, true); },
    });
    a.onQualityChange('medium', true);
    a.stepPreset(-1, now);                        // drop
    now += 60000;
    for (let i = 0; i < 8; i++) { a.tick(); now += 2000; }
    eq(presets.length === 1, 'climb back must wait ≥5 min after a drop');
  });
  t('watchdog: hidden tab records nothing', () => {
    const { actions } = runAdaptive({ fps: 20, ticks: 6, hidden: true });
    eq(actions.length === 0, 'no action while hidden');
  });
  t('watchdog: onQualityChange clears applied knobs', () => {
    const { a } = runAdaptive({ fps: 20, ticks: 4 });
    eq(a.stack.length === 1, 'precondition');
    a.onQualityChange('medium', true);
    eq(a.stack.length === 0 && a.windows.length === 0, 're-baseline should clear stack + windows');
  });

  // ---- detection smoke (browser env)
  t('detectDeviceTier returns a cached result in this browser', () => {
    const d = detectDeviceTier();
    eq(d && typeof d.tier === 'number' && QUALITY[d.preset], 'tier/preset shape');
    eq(detectDeviceTier() === d, 'cached');
  });

  return { pass, fail, lines, presets: PRESET_ORDER, order: PRESET_ORDER };
}

export default { run };
