# Publishing Skyfire to Playgama

This guide is for uploading the game to [developer.playgama.com](https://developer.playgama.com).

## What is already integrated (do not undo)

- **Playgama Bridge v2** — loaded first in `<head>` from `https://bridge.playgama.com/v2/stable/playgama-bridge.js`, initialized in `game/src/core/bridge.js` with a 5 s stall guard. The game boots normally with or without the SDK (standalone, localhost, other hosts all work; unsupported hosts get the documented mock platform).
- **`playgama-bridge-config.json`** sits next to `index.html` and is shipped in the ZIP (required by the build check): interstitial placement `run_end`, minimum delay 60 s.
- **Cloud saves** — player settings live in `skyfire.settings` (localStorage) and are mirrored to platform cloud storage on every save; at boot cloud values win when they differ from local (`BridgeCore.adoptSettings`). Do not replace this with raw localStorage-only saves — platform moderation requires cloud persistence.
- **Pause / audio lifecycle** — `PAUSE_STATE_CHANGED` pauses/resumes play (user menu-pauses are never auto-resumed); `AUDIO_STATE_CHANGED` mutes through `audio.setPlatformMuted` without polluting the player's own mute setting.
- **Interstitial ads** — shown only on page transitions (Retry / Quit → `location.reload()` path), fire-and-continue with an 8 s fallback so a stuck ad can never block the game. Gameplay never depends on ad availability.
- **`game_ready`** is sent once at the first interactive frame; loading progress is forwarded during boot.

## Build the ZIP

```powershell
node tools/publish.mjs
```

Stages `game/` → `dist/skyfire-playgama/` (dev servers, launcher scripts and the `.ico` are excluded; only `assets/`, `src/`, `vendor/`, `index.html`, `styles.css`, `playgama-bridge-config.json` ship), asserts Latin-only file names, zips via `Compress-Archive`, and verifies `index.html` + the config sit at the archive root. Current archive: **111 entries, 16.7 MB** (limit 300 MB).

`node tools/check-assets.mjs` re-verifies that every referenced asset path exists (run it against `dist/skyfire-playgama`).

## Upload flow

1. developer.playgama.com → **Add Game**.
2. Fill: Title, Game Engine (Custom / no engine), the ZIP archive, Description, How to play, **Supported Devices**, **Screen Orientation** (leave both — the game is orientation-agnostic; portrait gets native keep-outs), Game Features, Game Languages, media.
3. **Test Game** → the QA sandbox build — check the QA checklist below.
4. **Submit for moderation** (typically 1–5 business days).

## QA checklist (verified during development, re-check after any change)

- [ ] Console: **0 errors, 0 warnings** (the `f_worldFarColor` shader warning was fixed in Task 4; keep it that way).
- [ ] Boot → title → play works with the Bridge DevTools extension reporting platform `playgama`.
- [ ] No page scrolling / pinch-zoom (viewport is `user-scalable=no, viewport-fit=cover`, body is `position: fixed`, `overscroll-behavior: none`).
- [ ] Touch UI appears on coarse pointers; both orientations keep controls on-screen (phone keep-outs).
- [ ] Quality defaults to **Auto** (device-tiered; watchdog adapts at runtime) — leave it unless QA asks otherwise.
- [ ] No `Esc` conflicts — the game uses Esc for pause/photo-exit only and does not fight the browser's fullscreen-Esc.
- [ ] Fullscreen button hides itself where the Fullscreen API is unavailable (cross-origin iframes without `allow`).
- [ ] Works inside an iframe (`game/tests/iframe-host.html` is a minimal repro host).
