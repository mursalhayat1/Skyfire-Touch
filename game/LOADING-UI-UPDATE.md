# Skyfire Loading & UI Refresh

- Replaced the old boot background with the user-provided Skyfire poster, optimized as `assets/ui/skyfire-loading-poster.jpg`.
- Added a dragon-shaped progress runner whose position follows the real `Game.init()` progress callback.
- Added accessible progress semantics and a live percentage readout.
- Refined the title menu, settings panels, buttons, and results accents to match the poster's azure/celestial palette.
- Preserved existing menu structure, localization of dynamic loading status, gameplay, and game-state flow.
- The dragon wing animation respects `prefers-reduced-motion`; no timer-based fake progress was introduced.
