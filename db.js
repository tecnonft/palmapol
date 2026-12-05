// Almacenamiento local en el iPhone (IndexedDB). Nada sale del dispositivo.
const DB_NAME = 'palmapol';
const DB_VERSION = 3;
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('servicios')) db.createObjectStore('servicios', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('filiaciones')) db.createObjectStore('filiaciones', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('ajustes')) db.createObjectStore('ajustes', { keyPath: 'k' });
      if (!db.objectStoreNames.contains('turnos')) db.createObjectStore('turnos', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('subs')) db.createObjectStore('subs', { keyPath: 'deviceId' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then((r) => { out = r; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
  }));
}

const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const db = {
  all: (store) => tx(store, 'readonly', (s) => reqP(s.getAll())),
  get: (store, id) => tx(store, 'readonly', (s) => reqP(s.get(id))),
  put: (store, obj) => tx(store, 'readwrite', (s) => reqP(s.put(obj))),
  del: (store, id) => tx(store, 'readwrite', (s) => reqP(s.delete(id))),
  clear: (store) => tx(store, 'readwrite', (s) => reqP(s.clear())),
};

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// Pide al iPhone que no borre los datos de la app por falta de espacio.
export async function persist() {
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) { /* sin soporte */ }
}
