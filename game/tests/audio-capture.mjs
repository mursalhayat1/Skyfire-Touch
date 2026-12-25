// Skyfire audio capture harness (Playgama moderation 3.3.2 — sound must ship as compressed audio files).
// Captures the game's OWN synthesized audio into MP3 for game/assets/audio/:
//   ?run=music   records the synth title score through the real game mixer (audio.taps.music) with
//                MediaRecorder, restarts it bar-aligned for a sample-exact loop, encodes 128 kbps stereo.
//   ?run=sfx     renders the one-shot synth voices through the same code in an OfflineAudioContext (no bed,
//                no bleed — one clean take per sound) and encodes 112 kbps stereo.
//   ?run=probe   boots + unlocks audio and reports mixer state only.
// Encoder: lamejs (./lame.min.js, tests-only). Results land as browser downloads; status in window.__capture
// and the #cap overlay. NOTE: re-running ?run=music requires assets/audio/music.mp3 to be absent first —
// with the file shipped, audio.js plays the file loop instead of the synth score on the title screen.
const $cap = document.getElementById('cap');
const state = (window.__capture = { status: 'init', log: [], result: null, downloads: [] });
const show = () => { $cap.textContent = state.status + (state.result ? '\n' + JSON.stringify(state.result) : '') + '\n' + state.log.slice(-8).join('\n'); };
const log = (...a) => { state.log.push(a.map(String).join(' ')); show(); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MODE = new URLSearchParams(location.search).get('run') || 'probe';

// ---------- MP3 encode (lamejs) ----------
const f2i16 = (f) => { const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) { const x = Math.max(-1, Math.min(1, f[i])); o[i] = Math.round(x * 32767); } return o; };
function encodeMp3(buf, kbps) {
  const ch = Math.min(2, buf.numberOfChannels), sr = buf.sampleRate;
  const enc = new lamejs.Mp3Encoder(ch, sr, kbps);
  const L = f2i16(buf.getChannelData(0));
  const R = ch > 1 ? f2i16(buf.getChannelData(1)) : null;
  const block = 1152, parts = [];
  for (let i = 0; i < L.length; i += block) {
    const d = enc.encodeBuffer(L.subarray(i, i + block), R ? R.subarray(i, i + block) : null);
    if (d.length) parts.push(new Int8Array(d));
  }
  const end = enc.flush();
  if (end.length) parts.push(new Int8Array(end));
  return new Blob(parts, { type: 'audio/mpeg' });
}
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  state.downloads.push({ name, bytes: blob.size });
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  log('download', name, blob.size, 'B');
}
/** Uniform headroom scale-down (never up): keeps the captures at the game's own mix levels. */
function headroom(buf) {
  let peak = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i += 3) { const v = Math.abs(d[i]); if (v > peak) peak = v; } }
  if (peak > 0.94) {
    const k = 0.94 / peak;
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= k; }
    log('headroom', 'x' + k.toFixed(3), '(peak ' + peak.toFixed(3) + ')');
    peak = 0.94;
  }
  return peak;
}

// ---------- audio unlock (the game creates the ctx on the first gesture) ----------
async function ensureAudio() {
  for (let i = 0; i < 300 && !(window.__skyfire?.audio?.ctx); i++) {
    window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));   // synthetic gesture -> unlock()
    await sleep(500);
  }
  const g = window.__skyfire, a = g?.audio;
  if (!a?.ctx) return { ok: false, why: 'no AudioContext after boot wait' };
  for (let i = 0; i < 40 && a.ctx.state !== 'running'; i++) {
    try { await a.ctx.resume(); } catch { /* blocked until a real gesture */ }
    if (a.ctx.state !== 'running') await sleep(500);
  }
  return { ok: a.ctx.state === 'running', why: 'ctx ' + a.ctx.state, a };
}

// ---------- ?run=music ----------
async function runMusic() {
  const u = await ensureAudio();
  if (!u.ok) { state.status = 'blocked: ' + u.why; show(); return; }
  const g = window.__skyfire, a = g.audio, ctx = a.ctx;
  for (let i = 0; i < 40 && (g.state !== 'title' || a.musicMode !== 'title'); i++) await sleep(500);
  if (a.musicMode !== 'title') { state.status = 'title music not playing (state ' + g.state + ', mode ' + a.musicMode + ')'; show(); return; }
  if (a.files?.loaded?.includes('musicTitle')) { state.status = 'music.mp3 already shipped — remove it to re-capture the synth score'; show(); return; }
  // full music level for the capture (transient: only hud.change persists settings)
  g.settings.master = 1; g.settings.music = 1;
  g.events.emit('settings', { settings: g.settings, key: 'music' });
  // tap the music bus: exactly the synth score's own output (no wind, no sfx, no master stage)
  const dest = ctx.createMediaStreamDestination();
  a.taps.music.connect(dest);
  const rec = new MediaRecorder(dest.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 320000 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise((res) => { rec.onstop = res; });
  rec.start();
  rec._t0 = ctx.currentTime;
  // Bar-aligned restart for a sample-exact loop: 'silent' takes effect at the next bar line (its current
  // bar + tails die out), then 'title' re-enters at bar 0 — the decoded onset of that re-entry IS the loop
  // start, so the file is cut there without any crossfade.
  a.music('silent');
  for (let i = 0; i < 24 && a.musicMode !== 'silent'; i++) await sleep(250);
  await sleep(3600);                       // last bar's release + hall tail decay
  const tRestart = ctx.currentTime;
  a.music('title');
  state.status = 'recording'; show();
  await sleep(52000);                      // re-entry wait + two title loops (45.71 s) + margin
  rec.stop();
  await stopped;
  state.status = 'decoding'; show();
  const buf = await ctx.decodeAudioData(await new Blob(chunks, { type: 'audio/webm' }).arrayBuffer());
  const sr = buf.sampleRate;
  const LOOP = 2 * 8 * 4 * (60 / 84);      // title song: 8 bars × 4 beats @ 84 bpm, melody alternates per loop
  const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
  // onset of the re-entry: first sample clearing the floor after the silent gap
  const search = Math.floor(sr * Math.max(4, tRestart - (rec._t0 || 0)));
  let onset = -1;
  for (let i = search; i < L.length; i++) { if (Math.abs(L[i]) > 0.015 || Math.abs(R[i]) > 0.015) { onset = i; break; } }
  let cut = onset >= 0 ? Math.max(0, onset - Math.floor(sr * 0.003)) : -1;
  const len = Math.round(LOOP * sr);
  let barAligned = onset >= 0 && cut + len <= buf.length;
  if (!barAligned) {
    // fallback: no clean onset — lowest-energy cut with a 0.35 s equal-power crossfade seam
    const hop = Math.floor(sr * 0.05);
    let best = Math.floor(sr * 3), bestE = Infinity;
    for (let i = Math.floor(sr * 3); i < Math.min(buf.length - len, Math.floor(sr * 14)); i += hop) {
      let e = 0; for (let k = 0; k < hop; k += 7) e += L[i + k] * L[i + k];
      if (e < bestE) { bestE = e; best = i; }
    }
    cut = best;
    barAligned = false;
    log('onset fallback at', (cut / sr).toFixed(2), 's');
  }
  const out = new AudioBuffer({ length: len, sampleRate: sr, numberOfChannels: buf.numberOfChannels });
  const cross = barAligned ? 0 : Math.floor(sr * 0.35);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const src = buf.getChannelData(c), dst = out.getChannelData(c);
    dst.set(src.subarray(cut, cut + len));
    if (cross) {
      const tail = Float32Array.from(dst.subarray(len - cross, len));
      for (let i = 0; i < cross; i++) { const w = i / cross, a = Math.cos(w * Math.PI / 2), b = Math.sin(w * Math.PI / 2); dst[len - cross + i] = tail[i] * a + dst[i] * b; }
    }
  }
  const peak = headroom(out);
  state.status = 'encoding'; show();
  const mp3 = encodeMp3(out, 128);
  download(mp3, 'skyfire-music-title.mp3');
  state.result = {
    loopSeconds: +LOOP.toFixed(3), captured: +buf.duration.toFixed(2), cutAt: +(cut / sr).toFixed(3),
    barAligned, peak: +peak.toFixed(3), mp3Bytes: mp3.size, rate: sr,
  };
  state.status = 'done'; show();
}

// ---------- ?run=sfx ----------
// One clean OfflineAudioContext take per sound: the exact synth functions the game plays (SOUNDS/MOVE_SOUNDS),
// default/reference parameters matching the in-game play() calls, rendered without the master compressor
// (the live master chain applies it at playback, as for the synth path).
const SFX = [
  ['fireball', { size: 1.3 }], ['explosion', { size: 2 }], ['hit', { strength: 0.8 }], ['hitmarker', {}],
  ['kill', {}], ['lock', {}], ['boost', { volume: 0.8 }], ['dodge', {}],
  ['uiMove', {}], ['uiSelect', {}], ['uiBack', {}],
  ['levelUp', { big: false, element: 'ember' }], ['levelUpBig', { fn: 'levelUp', big: true, element: 'ember' }],
  ['wingbeat', { strength: 0.7 }], ['roar', { voice: 'dragon' }], ['waveHorn', { big: false }],
  ['boltThunder', { strength: 1 }],
];
const SFX_FILES = {
  fireball: 'sfx-fireball.mp3', explosion: 'sfx-explosion.mp3', hit: 'sfx-hit.mp3', hitmarker: 'sfx-hitmarker.mp3',
  kill: 'sfx-kill.mp3', lock: 'sfx-lock.mp3', boost: 'sfx-boost.mp3', dodge: 'sfx-dodge.mp3',
  uiMove: 'sfx-ui-move.mp3', uiSelect: 'sfx-ui-select.mp3', uiBack: 'sfx-ui-back.mp3',
  levelUp: 'sfx-levelup.mp3', levelUpBig: 'sfx-levelup-big.mp3',
  wingbeat: 'sfx-wingbeat.mp3', roar: 'sfx-roar.mp3', waveHorn: 'sfx-wave-horn.mp3', boltThunder: 'sfx-bolt.mp3',
};
async function runSfx() {
  const only = new URLSearchParams(location.search).get('only');
  const list = only ? SFX.filter(([k]) => k === only) : SFX;
  const { makeBank, SOUNDS } = await import('../src/audio/synth.js');
  const { MOVE_SOUNDS } = await import('../src/audio/audio.js');
  const FN = { ...SOUNDS, ...MOVE_SOUNDS };
  // the live context's rate (44100 in this dev browser): a shipped file decodes with no resampling
  const sr = window.__skyfire?.audio?.ctx?.sampleRate || 44100, LEN = 10;
  const takes = [];
  for (const [key, params] of list) {
    const fn = FN[params.fn || key];
    if (typeof fn !== 'function') { log('no synth for', key); continue; }
    const oc = new OfflineAudioContext(2, sr * LEN, sr);
    const bank = makeBank(oc);
    const out = oc.createGain(); out.connect(oc.destination);
    let dur = 1;
    try { dur = fn(oc, bank, out, 0.02, params) || 1; } catch (e) { log('render fail', key, e?.message || e); continue; }
    const buf = await oc.startRendering();
    takes.push({ key, buf, dur: Math.min(LEN - 0.1, dur) });
    log('rendered', key, dur.toFixed(2) + 's');
  }
  if (!takes.length) { state.status = 'no takes'; show(); return; }
  // trim each take at its own energy end (+ a short tail); one uniform headroom scale across all takes
  for (const t of takes) {
    const { buf } = t, sr2 = buf.sampleRate;
    const c0 = buf.getChannelData(0), c1 = buf.getChannelData(1);
    let last = Math.floor(t.dur * sr2);
    for (let i = Math.floor(t.dur * sr2); i < buf.length; i++) {
      if (Math.abs(c0[i]) > 0.0012 || Math.abs(c1[i]) > 0.0012) last = i;
    }
    t.len = Math.min(buf.length - 1, Math.max(Math.floor(sr2 * 0.12), last + Math.floor(sr2 * 0.08)));
    log('trim', t.key, (t.len / sr2).toFixed(2) + 's');
  }
  state.status = 'encoding'; show();
  const results = {};
  for (const t of takes) {
    const { buf } = t, sr2 = buf.sampleRate;
    const out = new AudioBuffer({ length: t.len, sampleRate: sr2, numberOfChannels: 2 });
    for (let c = 0; c < 2; c++) {
      const src = buf.getChannelData(Math.min(c, buf.numberOfChannels - 1)), dst = out.getChannelData(c);
      dst.set(src.subarray(0, t.len));
      const fi = Math.floor(sr2 * 0.004), fo = Math.floor(sr2 * 0.01);
      for (let i = 0; i < fi; i++) dst[i] *= i / fi;
      for (let i = 0; i < fo; i++) dst[t.len - 1 - i] *= i / fo;
    }
    t.peak = headroom(out);
    const mp3 = encodeMp3(out, 112);
    t.mp3Bytes = mp3.size;
    download(mp3, 'skyfire-' + SFX_FILES[t.key]);
    results[t.key] = { file: SFX_FILES[t.key], seconds: +(t.len / sr2).toFixed(2), peak: +t.peak.toFixed(3), mp3Bytes: mp3.size };
  }
  state.result = results;
  state.status = 'done'; show();
}

// ---------- ?run=probe ----------
async function runProbe() {
  const u = await ensureAudio();
  const g = window.__skyfire;
  state.result = u.ok ? {
    state: g.state, ctx: g.audio.ctx.state, musicMode: g.audio.musicMode,
    taps: !!g.audio.taps, settings: { ...g.settings }, rate: g.audio.ctx.sampleRate,
  } : { why: u.why };
  state.status = u.ok ? 'probe ok' : 'blocked'; show();
}

async function run() {
  if (MODE === 'music') await runMusic();
  else if (MODE === 'sfx') await runSfx();
  else await runProbe();
}
run().catch((e) => { state.status = 'failed: ' + (e?.message || e); log(e?.stack || String(e)); show(); });
show();
