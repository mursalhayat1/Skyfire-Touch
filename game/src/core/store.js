// Player-data storage. Playgama moderation 3.2.1: progress and settings must be saved and loaded through the Bridge
// storage module — the game must not write localStorage (or any other browser store) on the platform. This module is the
// one choke point: systems call storeGet/storeSet (sync API, same signatures as localStorage), and
//  - with a cloud adapter installed (Playgama, after bridge init): reads come from the in-memory cache seeded at boot
//    from Bridge storage, writes update the cache and go fire-and-forget to Bridge storage. localStorage is never
//    touched (the local copies that existed before the cloud was seeded stay readable until then).
//  - without one (local dev, standalone, Bridge storage unavailable): the same calls fall back to localStorage, so the
//    game keeps working — that fallback is exactly what Playgama documents for offline play.
// Keys owned by systems (do not invent new ones silently): 'skyfire.settings' (ui/settings.js), 'skyfire.camera'
// (camera.js), 'skyfire.survival.best' (director.js), 'skyfire.survival.hud' + legacy survival keys (ui/hud.js),
// 'skyfire.tips' (ui/tips.js).
const cache = new Map();
let cloud = null;               // { get(keys) → Promise<values[]>, set(key, value) → Promise }
let cloudBroken = false;        // the adapter failed at least once: stop routing writes to it this session

export function setCloudStore(adapter) {
  cloud = adapter && typeof adapter.get === 'function' && typeof adapter.set === 'function' ? adapter : null;
  cloudBroken = false;
}
export function cloudReady() { return !!cloud && !cloudBroken; }

/** Raw string value, or null. Cache first; without a cloud adapter, fall back to localStorage. */
export function storeGet(key) {
  if (cache.has(key)) return cache.get(key);
  if (cloudReady()) return null;          // on the platform the boot preload owns the truth; an unknown key is simply unset
  let v = null;
  try { v = localStorage.getItem(key); } catch { /* storage blocked */ }
  cache.set(key, v);
  return v;
}

/** Parsed JSON value, or the fallback (missing or corrupt). */
export function storeGetJson(key, fallback = null) {
  const raw = storeGet(key);
  if (raw == null) return fallback;
  try {
    const v = JSON.parse(raw);
    return v === null || typeof v !== 'object' ? (fallback !== null ? fallback : v) : v;
  } catch { return fallback; }
}

/** Write through: cache always; cloud when installed (never throws); localStorage only in the degraded fallback. */
export function storeSet(key, value) {
  const s = String(value);
  cache.set(key, s);
  if (cloudReady()) {
    try { Promise.resolve(cloud.set(key, value)).catch(() => { cloudBroken = true; }); } catch { cloudBroken = true; }
    return;
  }
  try { localStorage.setItem(key, s); } catch { /* private mode: cache still holds it for this session */ }
}

export function storeSetJson(key, obj) { storeSet(key, JSON.stringify(obj)); }

/** Read-only access to the old localStorage copies — ONLY for the boot migration (main.js) that moves a returning
 * player's data into Bridge storage the first time. Progress never round-trips through here afterwards (3.2.1). */
export function legacyLocalGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

/**
 * Boot preload: adopt the values the Bridge storage answered (main.js awaits storageGet for the known keys, then
 * calls this once before any system reads). Cloud values win when present; strings pass as-is, objects are
 * serialized back (storageGet with tryParseJson returns parsed objects); null/undefined keeps whatever the
 * degraded fallback would say later.
 */
export function seedCache(entries) {
  if (!entries || typeof entries !== 'object') return;
  for (const [k, v] of Object.entries(entries)) {
    if (v === null || v === undefined) continue;
    cache.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  }
}
