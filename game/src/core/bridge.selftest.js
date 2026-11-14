// Self tests for the Playgama Bridge integration (pure logic — no SDK, no network).
// Run in the browser:  (async () => window.__bridgeTests = await import('/src/core/bridge.selftest.js').then(m => m.run()))()
// Writes { pass, fail, lines[] } and console.error on failure.

import { BridgeCore, clampProgress } from './bridge.js';

/** A mock of the Bridge v2 globals the module touches. */
function mockBridge({ failInit = false, storageError = false } = {}) {
  const calls = { messages: [], progress: [], storageSet: [], interstitial: null, storageGet: 0 };
  const b = {
    initialize: async () => { if (failInit) throw new Error('no sdk'); },
    setGameLoadingProgress: (v) => calls.progress.push(v),
    platform: {
      id: 'playgama',
      language: 'en',
      sendMessage: (m) => calls.messages.push(m),
    },
    advertisement: { isInterstitialSupported: true, isRewardedSupported: true, showInterstitial: (p) => { calls.interstitial = p; } },
    storage: {
      get: async (keys) => { calls.storageGet++; if (storageError) throw new Error('storage down'); return keys.map(() => null); },
      set: async (keys, values) => { if (storageError) throw new Error('storage down'); for (let i = 0; i < keys.length; i++) calls.storageSet.push([keys[i], values[i]]); },
    },
  };
  b.__calls = calls;
  return b;
}

export async function run() {
  const lines = [];
  let pass = 0, fail = 0;
  const pending = [];
  const t = (name, fn) => {
    try {
      const r = fn();
      if (r && typeof r.then === 'function') {
        pending.push(r.then(
          () => { lines.push(`ok - ${name}`); pass++; },
          (e) => { lines.push(`FAIL - ${name}: ${e?.message || e}`); fail++; },
        ));
      } else { lines.push(`ok - ${name}`); pass++; }
    } catch (e) { lines.push(`FAIL - ${name}: ${e?.message || e}`); fail++; }
  };
  const eq = (cond, msg) => { if (!cond) throw new Error(msg || 'assertion failed'); };

  // ---- degraded safety (no SDK global — offline CDN, blocked script)
  t('no global: init → unavailable', async () => {
    const c = new BridgeCore({ bridge: null });
    await c.init();
    eq(c.available === false, 'available should be false');
  });
  t('no global: progress() no-op returns null', async () => {
    const c = new BridgeCore({ bridge: null });
    await c.init();
    eq(c.progress(50) === null, 'progress should be null when unavailable');
  });
  t('no global: gameReady() returns false', async () => {
    const c = new BridgeCore({ bridge: null });
    await c.init();
    eq(c.gameReady() === false, 'gameReady should be false when unavailable');
  });

  // ---- init success path
  t('init success: available, platform id, language, ad caps read', async () => {
    const b = mockBridge();
    const c = new BridgeCore({ bridge: b });
    await c.init();
    eq(c.available === true, 'available true');
    eq(c.platformId === 'playgama', 'platform id');
    eq(c.language === 'en', 'language');
    eq(c.interstitialSupported === true, 'interstitial supported');
    eq(c.storageOk === true, 'storage optimistic at init');
  });
  t('init failure: degrades, initError captured, no gameReady', async () => {
    const b = mockBridge({ failInit: true });
    const c = new BridgeCore({ bridge: b });
    await c.init();
    eq(c.available === false, 'degraded');
    eq(!!c.initError, 'error captured');
    eq(c.gameReady() === false, 'no gameReady when degraded');
    eq(c.progress(10) === null, 'no progress when degraded');
  });

  // ---- loading progress
  t('progress: clamps to 0..100 and forwards integers', async () => {
    const b = mockBridge();
    const c = new BridgeCore({ bridge: b });
    await c.init();
    eq(c.progress(-5) === 0, 'negative → 0');
    eq(c.progress(150) === 100, 'over → 100');
    eq(c.progress(42.6) === 43, 'rounded');
    eq(b.__calls.progress.join(',') === '0,100,43', 'forwarded values');
  });

  // ---- game_ready
  t('gameReady: sends exactly once (idempotent)', async () => {
    const b = mockBridge();
    const c = new BridgeCore({ bridge: b });
    await c.init();
    eq(c.gameReady() === true, 'sent');
    eq(c.gameReady() === false, 'second call refused');
    eq(b.__calls.messages.join(',') === 'game_ready', 'message');
  });

  // ---- storage passthrough
  t('storage: get returns array, set forwards key/value', async () => {
    const b = mockBridge();
    const c = new BridgeCore({ bridge: b });
    await c.init();
    const v = await c.storageGet(['skyfire.settings']);
    eq(v instanceof Array, 'array back');
    await c.storageSet(['skyfire.settings'], ['{"quality":"low"}']);
    eq(b.__calls.storageSet[0][0] === 'skyfire.settings' && b.__calls.storageSet[0][1] === '{"quality":"low"}', 'pair forwarded');
  });
  t('storage: failure flips storageOk off, never throws', async () => {
    const b = mockBridge({ storageError: true });
    const c = new BridgeCore({ bridge: b });
    await c.init();
    eq(c.storageOk === true, 'optimistic at init');
    await c.storageSet(['k'], ['v']);
    eq(c.storageOk === false, 'flipped off after failure');
    await c.storageGet(['k']);           // must not throw
    eq(c.storageOk === false, 'stays off');
  });

  // ---- cloud settings adoption (boot-time restore)
  t('adopt: null cloud → keep local', () => {
    eq(BridgeCore.adoptSettings('{"a":1}', null) === null, 'no cloud');
  });
  t('adopt: identical cloud → no adopt', () => {
    eq(BridgeCore.adoptSettings('{"a":1}', '{"a":1}') === null, 'same');
  });
  t('adopt: different valid cloud → adopt cloud string', () => {
    eq(BridgeCore.adoptSettings('{"a":1}', '{"a":2}') === '{"a":2}', 'cloud wins');
  });
  t('adopt: corrupt local + valid cloud → adopt', () => {
    eq(BridgeCore.adoptSettings('{{{', '{"a":1}') === '{"a":1}', 'cloud wins over corrupt local');
  });
  t('adopt: corrupt cloud → keep local', () => {
    eq(BridgeCore.adoptSettings('{"a":1}', '{{{') === null, 'bad cloud ignored');
  });
  t('adopt: both empty → keep local', () => {
    eq(BridgeCore.adoptSettings('', null) === null, 'nothing to do');
  });

  // ---- pause/resume decision matrix
  t('pause: play + paused=true → pause', () => {
    eq(BridgeCore.pauseAction(true, 'play', false) === 'pause', 'pause');
  });
  t('pause: bridge-paused + paused=false → resume', () => {
    eq(BridgeCore.pauseAction(false, 'paused', true) === 'resume', 'resume');
  });
  t('pause: resume refused when not bridge-paused (menu-pause is user-owned)', () => {
    eq(BridgeCore.pauseAction(false, 'paused', false) === null, 'no auto-resume');
  });
  t('pause: pause refused outside play', () => {
    eq(BridgeCore.pauseAction(true, 'title', false) === null, 'title unaffected');
    eq(BridgeCore.pauseAction(true, 'paused', false) === null, 'already paused');
  });
  t('pause: unpaused during play → nothing', () => {
    eq(BridgeCore.pauseAction(false, 'play', false) === null, 'no-op');
  });

  // ---- interstitial transition wrapper (retry / quit → page reload)
  t('interstitial: unsupported → action runs immediately', async () => {
    const b = mockBridge();
    b.advertisement.isInterstitialSupported = false;
    const c = new BridgeCore({ bridge: b });
    await c.init();
    let ran = 0;
    c.beforePageTransition('run_end', () => ran++);
    eq(ran === 1, 'immediate when unsupported');
  });
  t('interstitial: unavailable → immediate', () => {
    const c = new BridgeCore({ bridge: null });
    let ran = 0;
    c.beforePageTransition('run_end', () => ran++);
    eq(ran === 1, 'immediate when unavailable');
  });
  t('interstitial: supported → shows, holds action until closed', async () => {
    const b = mockBridge();
    const c = new BridgeCore({ bridge: b });
    await c.init();
    let ran = 0;
    c.beforePageTransition('run_end', () => ran++);
    eq(ran === 0, 'held while ad opens');
    eq(b.__calls.interstitial === 'run_end', 'placement passed');
    c.adState('closed');
    eq(ran === 1, 'ran after close');
  });
  t('interstitial: failed state also releases the action', async () => {
    const b = mockBridge();
    const c = new BridgeCore({ bridge: b });
    await c.init();
    let ran = 0;
    c.beforePageTransition('run_end', () => ran++);
    c.adState('failed');
    eq(ran === 1, 'ran after failed');
  });
  t('interstitial: timeout releases the action (no stuck page)', async () => {
    let now = 0;
    const b = mockBridge();
    const c = new BridgeCore({ bridge: b, clock: () => now, transitionTimeoutMs: 8000 });
    await c.init();
    let ran = 0;
    c.beforePageTransition('run_end', () => ran++);
    now += 8001;
    c.adState('unrelated-noise');        // any later state call checks the timeout first
    eq(ran === 1, 'timeout fired');
  });

  // ---- clampProgress pure
  t('clampProgress table', () => {
    eq(clampProgress(0) === 0 && clampProgress(100) === 100, 'bounds');
    eq(clampProgress(-1) === 0 && clampProgress(101) === 100, 'clamp');
    eq(clampProgress(33.4) === 33, 'rounds');
  });

  await Promise.all(pending);
  return { pass, fail, lines };
}
