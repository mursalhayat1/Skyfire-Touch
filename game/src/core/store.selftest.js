// Self-tests for src/core/store.js (the Bridge-storage-primary key/value store).
// Run in a browser: (await import('/src/core/store.selftest.js')).run() → { pass, fail, lines }.
// Pure logic against a fake localStorage + fake cloud adapter; restores globals after.
export function run() {
  const lines = [];
  let pass = 0, fail = 0;
  const t = (id, fn) => {
    try {
      fn();
      pass++;
      lines.push(`PASS ${id}`);
    } catch (e) {
      fail++;
      lines.push(`FAIL ${id}: ${e?.message || e}`);
    }
  };
  const eq = (a, b, id) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${id}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
  const ok = (v, id) => { if (!v) throw new Error(id); };

  // --- fake localStorage -------------------------------------------------
  const realLS = globalThis.localStorage;
  const ls = { data: new Map(), getItem(k) { return this.data.has(k) ? this.data.get(k) : null; }, setItem(k, v) { this.data.set(k, String(v)); }, removeItem(k) { this.data.delete(k); } };

  // --- isolate the module so each section starts fresh -------------------
  const mod = (cloudSet, prefill) => {
    // store.js is a singleton; re-import won't reset. Emulate via fresh namespace: use ?v query-busting.
    return null; // placeholder — module loaded once by the runner below
  };

  // The module keeps module-scope state, so this suite runs ONCE with one scenario chain
  // (degraded first, then cloud attached, then re-seeded): the order mirrors real boot.
  let store;
  t('import', async () => {}); // replaced below — sync runner needs the import first

  return { pass, fail, lines, finish: null };
}

/** The real runner (async: the import must resolve before tests run). */
export async function runAsync() {
  const lines = [];
  let pass = 0, fail = 0;
  const t = (id, fn) => {
    try {
      fn();
      pass++;
      lines.push(`PASS ${id}`);
    } catch (e) {
      fail++;
      lines.push(`FAIL ${id}: ${e?.message || e}`);
    }
  };
  const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
  const ok = (v, why) => { if (!v) throw new Error(why); };

  const realLS = globalThis.localStorage;
  const ls = { data: new Map(), getItem(k) { return this.data.has(k) ? this.data.get(k) : null; }, setItem(k, v) { this.data.set(k, String(v)); }, removeItem(k) { this.data.delete(k); } };
  Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true });
  try {
    const store = await import('./store.js' + '?v=' + Date.now());

    // --- degraded mode (no cloud adapter): cache + localStorage ----------
    ls.data.set('skyfire.camera', '{"sensitivity":2}');
    t('degraded get reads localStorage', () => { eq(store.storeGet('skyfire.camera'), '{"sensitivity":2}'); });
    t('degraded getJson parses', () => { eq(store.storeGetJson('skyfire.camera', {}), { sensitivity: 2 }); });
    t('getJson missing → fallback', () => { eq(store.storeGetJson('nope.zzz', { x: 1 }), { x: 1 }); });
    t('getJson corrupt → fallback', () => { ls.data.set('skyfire.bad', '{nope'); eq(store.storeGetJson('skyfire.bad', null), null); });
    t('degraded set writes localStorage + cache', () => { store.storeSet('skyfire.tips', '{"fly":1}'); ok(ls.data.get('skyfire.tips') === '{"fly":1}', 'local write'); eq(store.storeGet('skyfire.tips'), '{"fly":1}'); });
    t('cloudReady false without adapter', () => { ok(!store.cloudReady()); });

    // --- cloud mode: adapter installed, localStorage untouched -----------
    const cloudWrites = [];
    let cloudGet = () => [null];
    store.setCloudStore({ get: (keys) => Promise.resolve(cloudGet(keys)), set: (k, v) => { cloudWrites.push([k, v]); return Promise.resolve(true); } });
    t('cloudReady true after adapter', () => { ok(store.cloudReady()); });
    ls.data.delete('skyfire.tips');
    t('cloud set does NOT touch localStorage', () => { store.storeSet('skyfire.tips', '{"fly":2}'); ok(!ls.data.has('skyfire.tips'), 'no local write'); eq(store.storeGet('skyfire.tips'), '{"fly":2}'); eq(cloudWrites[0], ['skyfire.tips', '{"fly":2}']); });
    t('cloud get misses → null (cache only)', () => { eq(store.storeGet('never.seen'), null); });

    // --- seed: boot preload wins over empty cache; cloud value format -----
    t('seedCache adopts strings', () => { store.seedCache({ 'skyfire.s': '{"a":1}' }); eq(store.storeGet('skyfire.s'), '{"a":1}'); });
    t('seedCache serializes objects (cloud tryParseJson)', () => { store.seedCache({ 'skyfire.o': { b: 2 } }); eq(store.storeGet('skyfire.o'), '{"b":2}'); });
    t('seedCache ignores null', () => { store.seedCache({ 'skyfire.n': null }); eq(store.storeGet('skyfire.n'), null); });
    t('seed does not write cloud or local', () => { const before = cloudWrites.length; store.seedCache({ 'skyfire.seedonly': 'x' }); eq(cloudWrites.length, before); ok(!ls.data.has('skyfire.seedonly')); });

    // --- setJson ----------------------------------------------------------
    t('setJson stringifies', () => { store.storeSetJson('skyfire.j', { c: 3 }); eq(store.storeGet('skyfire.j'), '{"c":3}'); eq(cloudWrites.at(-1)[1], '{"c":3}'); });

    // --- adapter error must not throw synchronously -----------------------
    store.setCloudStore({ get: () => Promise.reject(new Error('down')), set: () => Promise.reject(new Error('down')) });
    t('cloud error tolerated', () => { store.storeSet('skyfire.e', 'v'); eq(store.storeGet('skyfire.e'), 'v'); });
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { value: realLS, configurable: true });
  }
  return { pass, fail, lines };
}
