/* Base de datos en el propio teléfono (IndexedDB). */
(function () {
  'use strict';
  const STORES = ['kv', 'orders', 'products', 'sales', 'clients', 'movements', 'photos', 'users', 'log', 'outbox', 'synced'];
  let db = null;
  const mem = Object.fromEntries(STORES.map(s => [s, new Map()]));

  function open() {
    return new Promise(res => {
      try {
        const r = indexedDB.open('conexiones-taller', 3);
        r.onupgradeneeded = () => STORES.forEach(s => { if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' }); });
        r.onsuccess = () => { db = r.result; res(true); };
        r.onerror = () => res(false);
      } catch (e) { res(false); }
    });
  }
  function run(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => res(req && req.result);
      t.onerror = t.onabort = () => rej(t.error);
    });
  }
  const putRaw = (s, v) => db ? run(s, 'readwrite', o => o.put(v)) : Promise.resolve(mem[s].set(v.id, v));
  const delRaw = (s, id) => db ? run(s, 'readwrite', o => o.delete(id)) : Promise.resolve(mem[s].delete(id));
  window.DB = {
    STORES, open, putRaw, delRaw, onWrite: null,
    get persistent() { return !!db; },
    all: s => db ? run(s, 'readonly', o => o.getAll()) : Promise.resolve([...mem[s].values()]),
    get: (s, id) => db ? run(s, 'readonly', o => o.get(id)) : Promise.resolve(mem[s].get(id)),
    async put(s, v) { await putRaw(s, v); if (window.DB.onWrite) await window.DB.onWrite(s, v.id, v); },
    async del(s, id) { await delRaw(s, id); if (window.DB.onWrite) await window.DB.onWrite(s, id, null); },
    // Reemplaza todo en una sola transacción: si algo falla, no se pierde lo anterior.
    replaceAll(data) {
      if (!db) { STORES.forEach(s => { mem[s] = new Map((data[s] || []).map(v => [v.id, v])); }); return Promise.resolve(); }
      return new Promise((res, rej) => {
        const t = db.transaction(STORES, 'readwrite');
        t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error);
        try { STORES.forEach(s => { const o = t.objectStore(s); o.clear(); (data[s] || []).forEach(v => o.put(v)); }); }
        catch (e) { t.abort(); rej(e); }
      });
    },
  };
})();
