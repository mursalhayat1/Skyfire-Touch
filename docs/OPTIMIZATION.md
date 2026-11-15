# Skyfire — Optimization Engineering Report

Dragon-riding browser game **Skyfire — Riders of the Cloud Sea** (Three.js r170+, custom HDR pipeline, toon shading, CDLOD terrain, volumetric clouds, procedural WebAudio). This document records the optimization pass: what was found, what changed, and the measured effect. The game was **optimized, not rebuilt** — gameplay, art and controls are untouched except where noted.

## 1. Technology identification (Phase 1)

| Aspect | Finding |
|---|---|
| Engine | Three.js r170+ split build (`vendor/three/three.module.js` + `three.core.js`), addons: GLTFLoader, meshopt_decoder, BufferGeometryUtils, SkeletonUtils |
| Packaging | Pure ES modules + importmap. **No bundler, no package.json, no build system** |
| Rendering | WebGL2 only — custom HDR pipeline: HalfFloat MSAA scene RT, cloud march buffers (MRT), god rays, 6-level bloom, final grade |
| World | CDLOD terrain (2 instanced draws), volumetric clouds (CPU density twin), real planar water reflection, instanced vegetation, shadow cascades |
| Audio | 100% procedural WebAudio (no audio files) |
| Loop | Fixed 120 Hz sim (`MAX_SUBSTEPS=10` spiral guard), variable-rate render phase |
| Assets | 5 meshopt GLBs (dragon/rider/titan), JPG/PNG textures, `world_height.bin` CDLOD heightmap |
| Source availability | Full source (`game/src/`, ~120 files) — a source project, not a compiled build |

## 2. Baseline (Phase 2 measurements)

Bench platform: **Intel HD Graphics 520 (integrated), 4 cores, Playwright Chromium, 1280×720 @ dpr 1**, story mode, in-game stats.

| Scenario | FPS | Frame ms | Draw calls | Triangles |
|---|---|---|---|---|
| title / high (default) | 10.4 | 96.7 | 70 | 945k |
| play / ultra | 10.0 | 99.9 | 77 | 1.07M |
| play / high | 11.3 | 89.4 | 84 | 1.14M |
| play / medium | 11.6 | 86.3 | 76 | 1.05M |
| play / low | 17.2 | 58.2 | 67 | 944k |
| play / low @ 800×450 | 23.0 | 44.8 | 65 | 927k |

Key findings: GPU-bound everywhere on integrated graphics; presets barely moved GPU cost (triangle counts ~quality-insensitive); quality switch froze the main thread ~2.4 s; 3 shader-warning programs; 96 shader programs; heap 325–355 MB.

## 3. Adaptive performance engine (Phase 3) — `game/src/core/perf.js`

- **Device tiers** from `navigator.deviceMemory`, `hardwareConcurrency`, GPU renderer string (probe context + `WEBGL_debug_renderer_info`), coarse-pointer/touch/screen-size mobile signals (UA only as one signal among several). Tier 0–3 → boot preset `ultralow / low / medium / high` (mobile capped at `medium`).
- **`ultralow` preset added** (renderScale 0.55, no shadows, no god rays/bloom, cloudScale 0.16, 36 march steps, reflection off).
- **Settings default is now `Auto`**: URL `?quality=` beats saved settings beats auto-tier. Manual picks pin the preset (`game.perfAuto=false`).
- **Runtime watchdog** (`Adaptive` in perf.js, system order 94): 2 s windows, 3-window median; fps < 27 degrades one knob, fps ≥ 52 for 4 windows restores the last knob, 6 sustained windows + 5 min since last drop steps the preset. 8 s knob cooldown, 30 s preset cooldown — no oscillation.
- **Knob ladder** (cheapest first): renderScale → cloud steps → light steps → cloud scale → reflection → vegetation → particles → terrainLod → god rays → bloom → deep renderScale. All knobs are fields systems read live every frame — the watchdog **never** emits the `quality` event, so no settings re-save, no cloud-history reset, no shadow-map realloc, no 2.4 s stall.
- **Quality switch stall eliminated** for the adaptive path (only explicit user preset changes still rebuild, by design).
- **Dev overlay** (`?debug`, F3 toggles): fps/frame ms/cpu ms, profile + ladder depth, render size + effective px, draw calls + triangles, backend + GPU string + heap, device tier, recent watchdog events. Compiled out (never created) without the debug flag.

## 4. Memory / GPU / CPU (Phases 4–6, 9)

Measured render-section costs (`game.pipeline.benchmark(n)` in-page) drove these changes:

- **Near shadow cascade amortized** (`sky.js` + `shadowRefresh` preset key): near cascade re-renders every Nth frame (ultralow/low 3, medium 2, high/ultra 1) instead of every frame; refit rides the render cadence so shadows don't swim.
- **Far cascade** was already amortized (every 2nd frame).
- **Water reflection made live-tunable** (`water.js`): reflection scale/enable/every now read per frame from `game.quality` (previously snapshotted at init — the adaptive reflection knob was a no-op). ultralow/low/medium render it every 2nd frame; it already auto-fades with altitude.
- **`tagFx` scan cached** (`pipeline.js`): the full `scene.traverseVisible` FX-tag walk runs every 2nd–3rd frame instead of every frame.
- **MSAA policy** (`pipeline.js`): 4× MSAA only at decent internal density (dpr×renderScale ≥ 0.9 and < 1.75); low/ultralow always 2×.
- **Shader warning fixed** (`terrain/shaders.js`): `worldFarColor` restructured branchless (`step` up/down mix, `abs(rd.y)` denominator) — **3 console warnings → 0**. Playgama forbids WebGL warnings.
- **Terrain fade mix made unconditional** — removes the warning's source pattern at zero visual cost (k=0 → unchanged colour).
- Memory: recon found no leaks (dispose coverage good, heap stable 325–355 MB, no audio files, no per-frame temp allocations in hot paths). Basis/KTX2 recompression skipped deliberately (no build tooling exists; meshopt GLBs already compressed).

## 5. Mobile responsiveness (Phase 7)

- Viewport: `maximum-scale=1, user-scalable=no, viewport-fit=cover`.
- `overscroll-behavior: none` + `position: fixed` on html/body — no pull-to-refresh, no rubber-banding.
- `visualViewport` resize + `orientationchange` listeners → rotation matrix verified live: 390×844 ↔ 844×390 keeps state 'play', controls on-screen, no scroll either way.
- Portrait phones were already handled (phone keep-out insets, vmin-based touch layout); no rotate-device screen needed — both orientations are native.
- Touch controls: verified structurally (buttons + bound codes). Raw synthetic touch cannot drive the game — `touch.js` filters untrusted/non-touch pointers by design (input security), so real-finger testing remains on the manual list.

## 6. Loading / iframe (Phases 10–11)

- Boot parallelizes module load + asset init with per-step progress (now also forwarded to `bridge.setGameLoadingProgress`).
- Bridge init is raced against a 5 s stall guard — SDK absence/slowness never delays the first frame.
- iframe compat: pointer-lock errors degrade silently (adaptive camera, no pause loop), fullscreen hides its buttons when unsupported, bridge works in iframes; `game/tests/iframe-host.html` hosts the game in a bare iframe for testing.

## 7. Benchmark: before → after (same bench platform)

`<!-- AFTER NUMBERS: filled by Task 9 final benchmark run -->`

| Scenario | Before | After | Δ |
|---|---|---|---|
| title (default quality) | 10.4 | TBD | TBD |
| play, auto tier (this iGPU) | 17.2 (fixed low) | TBD | TBD |
| play, ultralow floor | — | TBD | TBD |
| draw calls | 67–84 | TBD | TBD |
| triangles | 0.93–1.14M | TBD | TBD |
| console warnings | 3–6 | **0** | −100% |
| quality-switch stall | ~2.4 s | adaptive path none | — |

## 8. Known limitations / untested hardware

- **HD 520-class iGPU plateaus ~20–25 fps** at the ultralow floor — the fixed per-frame costs (cloud march minimum, HDR chain) are hardware-bound there. Tier 0 devices (2 GB RAM, weak phones) start at ultralow and go lower via deep renderScale.
- **Real device matrix untested** (Windows host): no physical Android/iOS runs. Chromium device emulation + viewport rotation were tested; real touch fingers cannot be simulated (`touch.js` correctly rejects synthetic touches). Device-category risk is mitigated by the watchdog + Auto tiering, but first-touch QA on a real phone is still required before broad release.
- Tab-switch pausing verified by code + bridge wiring, not by OS-level tab hiding (Playwright cannot hide tabs).
- One-time context-restore burst: three.js logs ~32 'delete: object does not belong to this context' entries during the recovery realloc (rare path, not per-frame).
- Esc usage retained deliberately: Playgama's rule targets games that break on platform Esc interception; Skyfire uses Esc only for pause/photo-exit and degrades gracefully.

## 9. Development tooling

- `node serve.mjs` (in `game/`) — local dev server; `--touch` forces the touch UI.
- `node tools/publish.mjs` — stages + zips the Playgama build (`dist/skyfire-playgama.zip`).
- `node tools/check-assets.mjs <dir>` — referenced-asset existence scan.
- `game/tests/acceptance.js` — 12-test in-page suite (`?debug` → `import('/tests/acceptance.js')` → `run({sampleMs})`): boot, systems, quality, pause/resume, keyboard/mouse edges, virtual press API, touch DOM wiring, **real WebGL context loss** (`WEBGL_lose_context`), FPS sampler, memory probes, render-size sanity.
- `game/src/core/perf.selftest.js` (28 tests) and `game/src/core/bridge.selftest.js` (26 tests) — pure-logic suites for the watchdog and Bridge integration.
