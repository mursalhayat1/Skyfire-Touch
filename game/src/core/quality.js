// Quality presets. Systems read game.quality.<key>; add keys here rather than inventing local presets.
// 'ultralow' (Adaptive perf engine, 12.11): the floor preset for 2 GB phones / weak iGPUs — every expensive
// pass reduced or off (see core/perf.js, which also trims these knobs at runtime under 'auto').
export const QUALITY = {
  ultralow: {
    maxDpr: 1, renderScale: 0.55, shadows: 0, shadowSize: 512, reflection: 0, shadowRefresh: 3,
    cloudScale: 0.16, cloudSteps: 36, cloudLightSteps: 3,
    godrays: false, bloom: false, ao: false, vegetation: 0.18, terrainLod: 0.5, particles: 0.25, outlines: false,
  },
  low: {
    maxDpr: 1, renderScale: 0.75, shadows: 0, shadowSize: 1024, reflection: 0.3, shadowRefresh: 3,
    cloudScale: 0.25, cloudSteps: 48, cloudLightSteps: 4,
    godrays: false, bloom: true, ao: false, vegetation: 0.35, terrainLod: 0.6, particles: 0.5, outlines: true,
  },
  medium: {
    maxDpr: 1.5, renderScale: 1, shadows: 1, shadowSize: 2048, reflection: 0.4, shadowRefresh: 2,
    cloudScale: 0.33, cloudSteps: 64, cloudLightSteps: 5,
    godrays: true, bloom: true, ao: false, vegetation: 0.6, terrainLod: 0.8, particles: 0.75, outlines: true,
  },
  high: {
    maxDpr: 2, renderScale: 1, shadows: 1, shadowSize: 2048, reflection: 0.5, shadowRefresh: 1,
    cloudScale: 0.5, cloudSteps: 80, cloudLightSteps: 6,
    godrays: true, bloom: true, ao: true, vegetation: 1, terrainLod: 1, particles: 1, outlines: true,
  },
  ultra: {
    maxDpr: 2, renderScale: 1, shadows: 2, shadowSize: 4096, reflection: 0.6, shadowRefresh: 1,
    cloudScale: 0.5, cloudSteps: 128, cloudLightSteps: 8,
    godrays: true, bloom: true, ao: true, vegetation: 1.4, terrainLod: 1.3, particles: 1.25, outlines: true,
  },
};

/**
 * Resolves the quality to run:
 *   1. a URL ?quality= value (the player pinned it, or a host page did) — 'auto' allowed;
 *   2. the saved 'skyfire.quality' mirror (the settings row writes it; 'auto' allowed);
 *   3. 'auto' — resolved through resolver (core/perf.js device-tier detection; set by main.js);
 *   4. 'high' if no resolver is installed (the pre-adaptive default).
 * The saved value wins over 'auto' so a player who pinned Ultra keeps Ultra on a better day,
 * and a player who picked Auto gets the tier preset fresh on every boot.
 */
let autoResolver = null;
export function setAutoQualityResolver(fn) { autoResolver = fn; }

export function pickQuality(requested, savedQuality) {
  // savedQuality comes from the boot (main.js): the quality key of the adopted settings JSON
  // (src/core/store.js keeps 'skyfire.settings' in cloud storage on a platform — no mirror read here).
  let pick = requested || savedQuality || 'auto';
  let name = QUALITY[pick] ? pick : 'auto';
  const auto = name === 'auto';
  if (auto) {
    const resolved = autoResolver ? autoResolver() : null;
    name = QUALITY[resolved] ? resolved : 'high';
  }
  return { ...(QUALITY[name] || QUALITY.high), name, auto };   // auto: the watchdog owns this preset
}
