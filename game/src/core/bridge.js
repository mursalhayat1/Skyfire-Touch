// Playgama Bridge v2 integration (https://wiki.playgama.com/playgama/bridge-sdk/api.md).
// The SDK script tag sits first in index.html's <head>; the global is `bridge`.
// Everything degrades safely when the SDK is absent (offline CDN, blocked script, non-platform
// hosts run Bridge's mock platform) — the game never depends on it and never waits for it.
// Pure logic is tested by src/core/bridge.selftest.js.
//
// Lifecycle the wiki requires: script tag first → bridge.initialize() awaited → load/start the
// game → setGameLoadingProgress(0..100) during loading → platform.sendMessage('game_ready') at
// the first interactive frame. Pause/audio arrive as platform events (ads AND tab switches).

export const SETTINGS_KEY = 'skyfire.settings';
const TRANSITION_TIMEOUT_MS = 8000;   // an ad that never reports a state must not hold the page

export function clampProgress(p) {
  const v = Math.round(Number(p) || 0);
  return Math.max(0, Math.min(100, v));
}

export class BridgeCore {
  constructor({ bridge = globalThis.bridge, clock = () => performance.now(), transitionTimeoutMs = TRANSITION_TIMEOUT_MS } = {}) {
    this.bridge = bridge || null;   // null (explicit or by absence of the SDK global) = degraded mode
    this.clock = clock;
    this.transitionTimeoutMs = transitionTimeoutMs;
    this.available = false;
    this.initError = null;
    this.platformId = null;
    this.language = null;
    this.interstitialSupported = false;
    this.rewardedSupported = false;
    this.storageOk = false;
    this._readySent = false;
    this._pendingTransition = null;
    // assigned by the app (main.js): onPause(paused), onAudio(enabled)
    this.onPause = null;
    this.onAudio = null;
  }

  /** Await bridge.initialize() and read capabilities. Returns true when the SDK is usable. */
  async init() {
    const b = this.bridge;
    if (!b || typeof b.initialize !== 'function') { this.available = false; return false; }
    try {
      await b.initialize();
      this.available = true;
      this.platformId = b.platform?.id || 'unknown';
      this.language = b.platform?.language || null;
      this.interstitialSupported = !!b.advertisement?.isInterstitialSupported;
      this.rewardedSupported = !!b.advertisement?.isRewardedSupported;
      this.storageOk = !!b.storage;
      // Universal handlers: these events fire for interstitials, rewarded ads, tab switches and system pauses alike.
      b.platform?.on?.(b.EVENT_NAME?.PAUSE_STATE_CHANGED, (p) => this.onPause?.(!!p));
      b.platform?.on?.(b.EVENT_NAME?.AUDIO_STATE_CHANGED, (e) => this.onAudio?.(!!e));
      b.advertisement?.on?.(b.EVENT_NAME?.INTERSTITIAL_STATE_CHANGED, (s) => this.adState(s));
    } catch (e) {
      this.available = false;
      this.initError = e;
    }
    return this.available;
  }

  /** Loading progress 0..100 during asset loading (no-op when the SDK is absent). */
  progress(p) {
    if (!this.available) return null;
    const v = clampProgress(p);
    try { this.bridge.setGameLoadingProgress(v); } catch { /* mock or late page */ }
    return v;
  }

  /** First interactive frame — sent at most once. */
  gameReady() {
    if (!this.available || this._readySent) return false;
    this._readySent = true;
    try { this.bridge.platform.sendMessage('game_ready'); } catch { /* degraded */ }
    return true;
  }

  /** Platform storage (cloud on Playgama). Returns null when unusable — callers keep localStorage. */
  async storageGet(keys) {
    if (!this.available || !this.storageOk) return null;
    try { return await this.bridge.storage.get(keys); }
    catch { this.storageOk = false; return null; }
  }

  /** Fire-and-forget friendly: writes platform storage, flips storageOk off on failure, never throws. */
  async storageSet(keys, values) {
    if (!this.available || !this.storageOk) return false;
    try { await this.bridge.storage.set(keys, values); return true; }
    catch { this.storageOk = false; return false; }
  }

  /**
   * Boot-time cloud restore decision: the platform's cloud copy is authoritative when it parses
   * and differs from the local mirror (cloud is written on every save, so it is at most one save
   * stale). Returns the cloud string to adopt, or null to keep the local settings.
   */
  static adoptSettings(localStr, cloudStr) {
    if (!cloudStr) return null;
    let cloud;
    try { cloud = JSON.parse(cloudStr); } catch { return null; }
    if (!cloud || typeof cloud !== 'object') return null;
    let local = null;
    if (localStr) { try { local = JSON.parse(localStr); } catch { local = null; } }
    if (local && typeof local === 'object' && JSON.stringify(local) === JSON.stringify(cloud)) return null;
    return cloudStr;
  }

  /**
   * Universal pause wiring: Bridge raises PAUSE_STATE_CHANGED for ads, tab switches and system
   * pauses. Returns 'pause' | 'resume' | null. A user-opened pause menu is never auto-resumed
   * (resume requires the pause to have come from Bridge).
   */
  static pauseAction(paused, gameState, bridgePaused) {
    if (paused && gameState === 'play') return 'pause';
    if (!paused && bridgePaused && gameState === 'paused') return 'resume';
    return null;
  }

  /**
   * A page transition (Retry / Quit → location.reload) is the game's natural interstitial break.
   * Shows the ad when supported and holds the transition until the ad closes, fails or times
   * out; runs immediately when the SDK is absent or interstitials are unsupported. The caller's
   * action always runs — advertising availability never blocks the game.
   */
  beforePageTransition(placement, then) {
    if (!this.available || !this.interstitialSupported) { then(); return; }
    try {
      this.bridge.advertisement.showInterstitial(placement);
    } catch { then(); return; }
    this._pendingTransition = { then, at: this.clock() };
    // real-clock fallback in case no further state event ever fires
    setTimeout(() => this._releaseIfTimedOut(), this.transitionTimeoutMs + 250);
  }

  _releaseIfTimedOut() {
    const p = this._pendingTransition;
    if (p && this.clock() - p.at >= this.transitionTimeoutMs) {
      this._pendingTransition = null;
      p.then();
    }
  }

  /** INTERSTITIAL_STATE_CHANGED handler; also the timeout check hook for tests. */
  adState(state) {
    this._releaseIfTimedOut();
    const p = this._pendingTransition;
    if (p && (state === 'closed' || state === 'failed')) {
      this._pendingTransition = null;
      p.then();
    }
  }
}
