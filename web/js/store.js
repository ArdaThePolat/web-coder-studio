// Projects: one JSON file each in the Mac app, IndexedDB in a plain browser.

const app = globalThis.webkit?.messageHandlers?.studio;
export const native = !!app;
/** Ask the app for something; rejects with its message. */
export const ask = (cmd, more = {}) => app.postMessage({ cmd, ...more });

let db;
const open = () => (db ??= new Promise((ok, no) => {
  const r = indexedDB.open('web-coder-studio', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('projects', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
}));
const run = async (mode, f) => {
  const s = (await open()).transaction('projects', mode).objectStore('projects');
  return new Promise((ok, no) => { const r = f(s); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
};

export async function list() {
  const all = native ? (await ask('list')).flatMap((t) => { try { return [JSON.parse(t)]; } catch { return []; } }) : await run('readonly', (s) => s.getAll());
  return all.sort((a, b) => b.updated - a.updated);
}
export const put = (p) => (native ? ask('put', { name: p.id, text: JSON.stringify(p) }) : run('readwrite', (s) => s.put(structuredClone(p))));
export const remove = (p) => (native ? ask('delete', { name: p.id }) : run('readwrite', (s) => s.delete(p.id)));

export const setting = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('studio.' + k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem('studio.' + k, JSON.stringify(v)),
};
