// Sincronización en tiempo real entre agentes, con cifrado de extremo a extremo.
// Los datos viajan por Firebase (Google) SIEMPRE cifrados con el código de equipo:
// ni Google ni nadie sin ese código puede leerlos.
import * as FB from './vendor/firebase.js';
import { db } from './db.js';

const CONFIG = {
  apiKey: 'AIzaSyCTWcClYSbEFMnGEA5QKfrb7wMdOp-DtbQ',
  authDomain: 'palmapol-e9396.firebaseapp.com',
  projectId: 'palmapol-e9396',
  storageBucket: 'palmapol-e9396.firebasestorage.app',
  messagingSenderId: '157314704948',
  appId: '1:157314704948:web:538234b6bd35abda8c8c61',
};
const STORES = ['servicios', 'filiaciones', 'turnos', 'subs'];

let app = null, fs = null, teamId = null, key = null;
let started = false, onChange = null, onConfig = null, onNuevoServicio = null, yo = '', listeners = [];

export function isStarted() { return started; }

// ---- utilidades cripto ----
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(code) {
  const norm = code.trim().toLowerCase();
  const h = await crypto.subtle.digest('SHA-256', enc.encode('palmapol-team:' + norm));
  teamId = [...new Uint8Array(h)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
  const mat = await crypto.subtle.importKey('raw', enc.encode(norm), 'PBKDF2', false, ['deriveKey']);
  key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: enc.encode('palmapol-v1'), iterations: 100000, hash: 'SHA-256' },
    mat, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

async function encrypt(obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
  return { iv: b64(iv), c: b64(ct) };
}
async function decrypt(rec) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(rec.iv) }, key, unb64(rec.c));
  return JSON.parse(dec.decode(pt));
}

// ---- arranque ----
export async function start(code, opts = {}) {
  if (!code || !code.trim()) return false;
  onChange = opts.onChange || null;
  onConfig = opts.onConfig || null;
  onNuevoServicio = opts.onNuevoServicio || null;
  yo = opts.yo || '';
  await derive(code);
  if (!app) {
    app = FB.initializeApp(CONFIG);
    try {
      fs = FB.initializeFirestore(app, { localCache: FB.persistentLocalCache({ tabManager: FB.persistentMultipleTabManager() }) });
    } catch (e) {
      fs = FB.initializeFirestore(app, {});
    }
  }
  await FB.signInAnonymously(FB.getAuth(app));
  stopListeners();
  for (const kind of STORES) listen(kind);
  listenConfig();
  started = true;
  pushAllLocal(); // sube lo que ya tengas en este móvil
  return true;
}

export function stop() {
  stopListeners();
  started = false;
}
function stopListeners() { listeners.forEach((u) => { try { u(); } catch (e) { /* */ } }); listeners = []; }

function listen(kind) {
  const col = FB.collection(fs, 'equipos', teamId, kind);
  let first = true;
  const un = FB.onSnapshot(col, async (snap) => {
    let changed = false;
    const nuevos = [];
    for (const ch of snap.docChanges()) {
      if (ch.type === 'removed') continue; // los borrados no se propagan (evita borrados en cadena)
      try {
        const obj = await decrypt(ch.doc.data());
        const key = kind === 'subs' ? obj && obj.deviceId : obj && obj.id;
        if (!key) continue;
        const cur = await db.get(kind, key);
        if (!cur || (obj.actualizado || obj.creado || 0) > (cur.actualizado || cur.creado || 0)) {
          await db.put(kind, obj);
          changed = true;
          if (!first && ch.type === 'added' && !cur) nuevos.push(obj);
        }
      } catch (e) { /* de otro equipo o clave distinta: se ignora */ }
    }
    first = false;
    if (changed && onChange) onChange();
    if (kind === 'servicios' && onNuevoServicio) {
      for (const obj of nuevos) if (obj.agente && obj.agente !== yo) onNuevoServicio(obj);
    }
  }, () => { /* error de red: Firestore reintenta solo */ });
  listeners.push(un);
}

// Ajustes compartidos del equipo (p. ej. la imagen de cabecera).
function listenConfig() {
  const ref = FB.doc(fs, 'equipos', teamId, 'config', 'shared');
  const un = FB.onSnapshot(ref, async (snap) => {
    if (!snap.exists()) return;
    try { const obj = await decrypt(snap.data()); if (obj && onConfig) onConfig(obj); } catch (e) { /* */ }
  }, () => {});
  listeners.push(un);
}
export async function pushConfig(obj) {
  if (!started) return;
  try {
    const payload = await encrypt(obj);
    payload.actualizado = Date.now();
    await FB.setDoc(FB.doc(fs, 'equipos', teamId, 'config', 'shared'), payload);
  } catch (e) { /* */ }
}

// Comparte la suscripción de avisos de este dispositivo con el equipo.
export async function pushSub(obj) {
  if (!started || !obj || !obj.deviceId) return;
  try {
    const payload = await encrypt(obj);
    payload.actualizado = obj.actualizado || Date.now();
    await FB.setDoc(FB.doc(fs, 'equipos', teamId, 'subs', obj.deviceId), payload);
  } catch (e) { /* */ }
}

// Sube/actualiza un registro (cifrado). Si no hay sincronización, no hace nada.
export async function push(kind, obj) {
  if (!started || !obj || !obj.id) return;
  try {
    const payload = await encrypt(obj);
    payload.actualizado = obj.actualizado || obj.creado || Date.now();
    await FB.setDoc(FB.doc(fs, 'equipos', teamId, kind, obj.id), payload);
  } catch (e) { /* sin conexión: Firestore lo reenvía al volver */ }
}

async function pushAllLocal() {
  for (const kind of STORES) {
    if (kind === 'subs') { for (const obj of await db.all('subs')) await pushSub(obj); continue; }
    for (const obj of await db.all(kind)) await push(kind, obj);
  }
}
