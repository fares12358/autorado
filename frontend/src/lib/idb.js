// A small key-value store in the browser's IndexedDB (localStorage is too small for thousands of items).
// Every function gives up quietly (returns null/false) if the browser blocks IndexedDB, so the page still works without it.
const NAME = 'autorado', STORE = 'kv';
const open = () => new Promise((ok, no) => {
  if (typeof indexedDB === 'undefined') return no(new Error('no indexedDB'));
  const q = indexedDB.open(NAME, 1);
  q.onupgradeneeded = () => q.result.createObjectStore(STORE);
  q.onsuccess = () => ok(q.result);
  q.onerror = () => no(q.error);
});
const tx = async (mode, fn) => {
  const db = await open();
  try {
    return await new Promise((ok, no) => { const t = db.transaction(STORE, mode), r = fn(t.objectStore(STORE)); t.oncomplete = () => ok(r && r.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error); });
  } finally { db.close(); }
};
export const idbGet = (key) => tx('readonly', (s) => s.get(key)).catch(() => null);
export const idbSet = (key, value) => tx('readwrite', (s) => s.put(value, key)).then(() => true, () => false);
export const idbDel = (key) => tx('readwrite', (s) => s.delete(key)).then(() => true, () => false);
