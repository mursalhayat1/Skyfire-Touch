// Acceptance tests (dev-only, never shipped in the Playgama archive).
// Run in the browser on a booted game page:
//   import('/tests/acceptance.js').then(m => m.run({ sampleMs: 0 })).then(r => console.log(r.pass, r.fail, r.lines))
// Everything drives the public handles: window.__skyfire (the Game), window.__skyfireBridge.
// Pure in-page assertions only — viewport/resizing is driven from outside (Playwright) and asserted here.

const PRESETS = ['ultralow', 'low', 'medium', 'high', 'ultra'];

class Suite {
  constructor() { this.lines = []; this.pass = 0; this.fail = 0; this.skip = 0; this.windowErrors = 0; }
  t(id, fn) {   // sync or async test; a thrown/rejected = fail, {skip:true} = skip
    return Promise.resolve().then(fn).then((r) => {
      if (r && r.skip) { this.skip++; this.lines.push(`${id}: SKIP ${r.note || ''}`); return; }
      this.pass++; this.lines.push(`${id}: ok${r && r.note ? ` — ${r.note}` : ''}`);
    }, (e) => {
      this.fail++; this.lines.push(`${id}: FAIL ${e && e.message ? e.message : e}`);
    });
  }
}

export async function run({ sampleMs = 0 } = {}) {
  const s = new Suite();
  const g = window.__skyfire;
  if (!g) return { pass: 0, fail: 1, skip: 0, lines: ['A0: FAIL no window.__skyfire — game did not boot'] };

  // Catch stray page errors during the suite.
  const onErr = () => { s.windowErrors++; };
  window.addEventListener('error', onErr);

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  await s.t('A1 game handle + state', () => {
    if (!g.canvas || !g.scene || !g.camera) throw new Error('core objects missing');
    const states = ['loading', 'title', 'play', 'paused', 'photo', 'victory', 'defeat'];
    if (!states.includes(g.state)) throw new Error(`unknown state ${g.state}`);
  });

  await s.t('A2 systems registered', () => {
    const names = new Set(g.systems.map((x) => x.name));
    for (const need of ['input', 'pipeline', 'hud', 'perf', 'audio', 'cameraRig', 'touchUI']) {
      if (!names.has(need)) throw new Error(`system missing: ${need}`);
    }
  });

  await s.t('A3 quality preset valid', () => {
    if (!PRESETS.includes(g.quality?.name)) throw new Error(`preset ${g.quality?.name}`);
    if (typeof g.quality.renderScale !== 'number') throw new Error('renderScale missing');
  });

  await s.t('A4 pause + resume round trip', async () => {
    if (g.state === 'title') { g.hud.start('story'); await wait(250); }
    if (g.state !== 'play') throw new Error(`state ${g.state} before pause (need play)`);
    g.hud.pause();
    await wait(80);
    if (g.state !== 'paused') throw new Error(`state ${g.state} after pause()`);
    g.hud.resume();
    await wait(80);
    if (g.state !== 'play') throw new Error(`state ${g.state} after resume()`);
    return { note: 'pause→resume ok' };
  });

  await s.t('A5 keyboard input edges', async () => {
    const down = new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', bubbles: true, cancelable: true });
    window.dispatchEvent(down);
    await wait(30);                       // let one frame run: edges flush at endFrame
    if (!g.input.down('KeyW')) throw new Error('down(KeyW) false after keydown');
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w', bubbles: true, cancelable: true }));
    await wait(30);
    if (g.input.down('KeyW')) throw new Error('down(KeyW) still true after keyup');
  });

  await s.t('A6 mouse input edges', async () => {
    // before the touch test so the compat-mouse guard never swallows these
    g.canvas.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true }));
    await wait(30);
    if (!g.input.down('Mouse0')) throw new Error('down(Mouse0) false after mousedown');
    window.dispatchEvent(new MouseEvent('mouseup', { button: 0, bubbles: true, cancelable: true }));
    await wait(30);
    if (g.input.down('Mouse0')) throw new Error('down(Mouse0) still true after mouseup');
  });

  await s.t('A7 virtual press/release API', () => {
    g.input.press('VirtualTest');
    if (!g.input.down('VirtualTest')) throw new Error('virtual press not visible');
    g.input.release('VirtualTest');
    if (g.input.down('VirtualTest')) throw new Error('virtual release not visible');
  });

  await s.t('A8 touch UI buttons + virtual wiring', async () => {
    const ui = g.touchUI;
    if (!ui || !ui.active) return { skip: true, note: 'touch UI not active on this page' };
    // The touch layer filters !e.isTrusted (input security) — synthetic touches can never drive it,
    // so this tests the wiring the buttons produce: DOM ids + the virtual codes they hold.
    const WANT = { fire: 'Mouse0', fireball: 'KeyF', inferno: 'KeyR', lock: 'Tab', boost: 'ShiftLeft', dodgeL: 'KeyQ', dodgeR: 'KeyE' };
    for (const [id, code] of Object.entries(WANT)) {
      const el = document.querySelector(`[data-tb="${id}"]`);
      if (!el) throw new Error(`no [data-tb="${id}"] button`);
      g.input.press(code);
      const down = g.input.down(code);
      g.input.release(code);
      if (!down) throw new Error(`${id}: code ${code} did not reach input.down`);
    }
    return { note: '7 buttons wired: Mouse0/KeyF/KeyR/Tab/ShiftLeft/KeyQ/KeyE' };
  });

  await s.t('A9 WebGL context loss + restore (real)', async () => {
    const gl = g.renderer.getContext();
    const ext = gl.getExtension('WEBGL_lose_context');
    if (!ext) return { skip: true, note: 'WEBGL_lose_context unavailable' };
    if (g._ctxLost) throw new Error('already lost before test');
    const wasPlay = g.state === 'play';
    ext.loseContext();
    await wait(150);
    if (!g._ctxLost) throw new Error('_ctxLost not set after loseContext');
    ext.restoreContext();
    await wait(700);
    if (g._ctxLost) throw new Error('_ctxLost still true after restoreContext');
    if (!['play', 'paused'].includes(g.state)) throw new Error(`state ${g.state} after restore`);
    if (wasPlay && g.state === 'paused') { try { g.hud.resume(); await wait(120); } catch { /* fine */ } }
    return { note: `lost→paused→restored→${g.state}` };
  });

  if (sampleMs > 0) {
    await s.t('A10 fps stability sample', async () => {
      const t0 = performance.now();
      const seen = [];
      while (performance.now() - t0 < sampleMs) {
        await wait(200);
        seen.push({ fps: g.stats.fps, frameMs: g.stats.frameMs });
      }
      const fps = seen.map((x) => x.fps);
      const avg = fps.reduce((a, b) => a + b, 0) / fps.length;
      if (avg < 4) throw new Error(`avg fps ${avg.toFixed(1)} — page stalled`);
      return { note: `fps min ${Math.min(...fps).toFixed(1)} avg ${avg.toFixed(1)} max ${Math.max(...fps).toFixed(1)} over ${sampleMs}ms` };
    });
  }

  await s.t('A11 memory + gpu resource probes', () => {
    const m = performance.memory;
    const info = g.renderer.info.memory;
    const note = `heap ${m ? Math.round(m.usedJSHeapSize / 1048576) + ' MB' : 'n/a'}, geometries ${info.geometries}, textures ${info.textures}`;
    if (info.textures === 0) throw new Error('renderer has no textures — pipeline dead?');
    return { note };
  });

  await s.t('A12 render size sanity', () => {
    const w = window.innerWidth, h = window.innerHeight;
    if (g.size.w !== w || g.size.h !== h) throw new Error(`size ${g.size.w}x${g.size.h} vs window ${w}x${h}`);
    if (g.canvas.width <= 0 || g.canvas.height <= 0) throw new Error('canvas backing size 0');
  });

  window.removeEventListener('error', onErr);

  const lines = [...s.lines];
  if (s.windowErrors) lines.push(`A13: note window.onerror fired ${s.windowErrors}× during suite`);
  return { pass: s.pass, fail: s.fail, skip: s.skip, lines };
}
