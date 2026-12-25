# Skyfire: Riders of the Cloud Sea

A WebGL 2 dragon-flight game that runs entirely in the browser. There is no build step, no install, and no internet connection required: `game/` is a static site made of plain ES modules and an import map.

Take Sora and her dragon through the Cloud Sea: soar over a CDLOD terrain valley, fight waves of enemies among volumetric clouds, and bring down titans with fire breath, charged fireballs, and the INFERNO super breath.

## Features

- **Custom render pipeline on three.js** - HDR half-float target, toon shading, volumetric clouds, god rays, multi-level bloom, planar water reflection, amortized shadow cascades, and CDLOD terrain.
- **Flight combat** - fire breath, charged fireballs, target lock, wingovers, Immelmann loops, dash, dodge hops, and a super meter.
- **Adaptive performance** - the default `Auto` quality preset selects a device tier at boot, then a runtime watchdog tunes render scale, cloud and light steps, reflection, vegetation, particles, terrain LOD, god rays, and bloom to hold the frame rate. Manual presets (`ultralow` through `ultra`) are available in Settings.
- **Keyboard, mouse, or touch** - play with mouse and keyboard or with on-screen touch controls (virtual stick and buttons), detected automatically or pinned in Settings > Controls. Includes a photo mode.
- **Platform ready** - Playgama Bridge v2 integration (cloud saves, pause/audio lifecycle, interstitials on page transitions) that falls back cleanly when no SDK is present, plus iframe support.
- **Bundled audio** - music and sound effects ship as MP3 files in `game/assets/audio/`, captured from the game's own synth by the included capture harness.
- **Desktop launchers** - play without installing or install Start menu and desktop shortcuts on Windows, with touch-screen variants for Windows and macOS and a shell launcher for Linux.

## Play locally

```bash
cd game
node serve.mjs        # or: python3 serve.py
```

Then open <http://127.0.0.1:8187/>. `serve.mjs` opens the browser automatically; pass `--no-open` to skip that, `--port=<n>` to change the port, or `--touch` to start in the touch layout.

Alternatively, use the launch files in the repository root:

- **Windows** - `Play Skyfire (Windows).bat` to play, `Install Skyfire (Windows).bat` to install shortcuts, or `Play Skyfire - Touch screen (Windows).bat` for touch controls.
- **macOS** - `Play Skyfire (Mac).command` or `Play Skyfire - Touch screen (Mac).command`.
- **Linux** - `./play-skyfire-linux.sh`.

Do not open `game/index.html` directly through `file://`: browsers block ES modules there. A recent Chrome, Edge, Safari, or Firefox with WebGL 2 is required (Chrome and Edge give the best results).

## Controls

| Input | Action |
|---|---|
| Mouse | Aim; click the view to capture the pointer (`Esc` pauses and frees it) |
| `W` (hold) | Fly forward; release to flare and hover |
| `A` / `D` | Strafe while hovering; bank and turn in flight |
| `Space` | Climb; in flight, power wingbeat |
| `Ctrl` | Descend; in flight, tuck and dive |
| `S` | Drift back; in flight, flare and slow down |
| `Shift` | Boost while flying forward |
| `Q` / `E` | Dodge hop left / right |
| `A` or `D`, then `Space` | 180-degree wingover (in flight) |
| `S`, then `Space` | Immelmann loop (in flight) |
| `W`, `W` | Dash (double tap) |
| Left mouse (hold) | Fire breath |
| `F` | Fireball - tap to fire, hold to charge |
| `R` | INFERNO super breath (requires a full meter) |
| `Tab` | Cycle target lock |
| Right mouse / `Alt` | Orbit the camera around Sora |
| Mouse wheel | Camera distance |
| `V` | Toggle chase / rider camera |
| `P` | Photo mode |
| `H` / `M` / `Esc` | Controls / mute / pause |

Press `H` in game or open Controls on the title screen for the same list. Touch controls use an on-screen stick and buttons instead.

## Project layout

```text
game/                  Static game site
  index.html           Entry page (boot screen, import map)
  src/                 Game loop, rendering, world, actors, audio, UI, VFX
  assets/              Models (.glb), textures, heightmap, audio, loading art
  vendor/              three.js r170+ with addons and meshopt decoder, Playgama Bridge bundle
  tests/               Acceptance suite, self-tests, iframe host, audio capture harness
  serve.mjs, serve.py  Local dev servers
  *.ps1                Windows install / launch / uninstall helpers
tools/
  publish.mjs          Stages and zips the Playgama build into dist/
  check-assets.mjs     Verifies every referenced asset exists
tools-audio/           lamejs encoder and captured SFX takes
docs/
  OPTIMIZATION.md      Performance engineering report (adaptive engine, measurements, limitations)
  PLAYGAMA.md          Upload flow and QA checklist for developer.playgama.com
patch-tiny-game/       Small standalone canvas game ("Meteor Dodge")
README.txt             Player-facing readme shipped with the archive
THIRD-PARTY-LICENSES.txt
```

## Development

There is no `package.json`, bundler, or build step: edit files under `game/` and reload the page. three.js is vendored so the game runs offline.

Useful URL parameters:

- `?debug` - enables the dev overlay (toggle with `F3`) and exposes dev handles such as `window.__skyfire`.
- `?quality=ultralow|low|medium|high|ultra` - pins a quality preset for the session and overrides saved settings.
- `?touch=1` or `?touch=0` - forces or disables the touch layout.

## Testing

Tests run in the browser against the local dev server.

- **Acceptance suite** (boot, systems, quality switching, pause/resume, input edges, touch wiring, WebGL context loss, FPS and memory probes, render-size sanity). Start the game with `?debug`, then run in the DevTools console:

  ```js
  import('/tests/acceptance.js').then(m => m.run({ sampleMs: 2000 })).then(r => console.log(r.pass, r.fail, r.lines))
  ```

- **Pure-logic self-tests** for the adaptive performance engine, Bridge integration, and storage store. Each returns `{ pass, fail, lines }`:

  ```js
  await import('/src/core/perf.selftest.js').then(m => m.run())
  await import('/src/core/bridge.selftest.js').then(m => m.run())
  await import('/src/core/store.selftest.js').then(m => m.run())
  ```

- **Audio capture harness** - open `http://127.0.0.1:8187/tests/audio-capture.html?run=probe` to check the mixer, or `?run=music` / `?run=sfx` to re-render the shipped MP3s. See the header of `game/tests/audio-capture.mjs` for details.
- **Iframe host** - `http://127.0.0.1:8187/tests/iframe-host.html` loads the game in a bare iframe for compatibility testing.

## Publishing to Playgama

```bash
node tools/publish.mjs
node tools/check-assets.mjs
```

`publish.mjs` stages `game/` into `dist/skyfire-playgama/` (excluding dev servers and launcher scripts), verifies that every file name is Latin-only, and builds `dist/skyfire-playgama.zip` with `tar` (bsdtar) so archive entries use forward slashes. `check-assets.mjs` scans the staged build for referenced assets and reports anything missing. The upload flow and QA checklist are in [`docs/PLAYGAMA.md`](docs/PLAYGAMA.md).

## Documentation

- [`docs/OPTIMIZATION.md`](docs/OPTIMIZATION.md) - optimization engineering report: adaptive performance engine, memory and GPU work, mobile responsiveness, benchmarks, and known limitations.
- [`docs/PLAYGAMA.md`](docs/PLAYGAMA.md) - what the Playgama Bridge integration covers and how to build and submit the game.
- [`README.txt`](README.txt) - player-facing instructions that ship alongside the launch files.
- [`THIRD-PARTY-LICENSES.txt`](THIRD-PARTY-LICENSES.txt) - license texts for bundled third-party libraries.

## Third-party code

Skyfire bundles three.js and selected addons (GLTFLoader, BufferGeometryUtils, SkeletonUtils, meshoptimizer decoder) under the MIT License, and the Playgama Bridge v2 SDK. See [`THIRD-PARTY-LICENSES.txt`](THIRD-PARTY-LICENSES.txt).
