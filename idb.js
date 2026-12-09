// Stores the chosen folder handle (it does not fit in chrome.storage). Used by popup.js and offscreen.js.
const db = () => new Promise((ok, ko) => {
  const r = indexedDB.open('ymr', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ko(r.error);
});
const tx = async (mode, fn) => {
  const store = (await db()).transaction('kv', mode).objectStore('kv');
  return new Promise((ok, ko) => { const r = fn(store); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
};
export const idbGet = (k) => tx('readonly', (s) => s.get(k));
export const idbSet = (k, v) => tx('readwrite', (s) => s.put(v, k));
