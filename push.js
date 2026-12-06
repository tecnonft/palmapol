// Avisos push: le llegan al compañero aunque tenga la app cerrada.
// Usa Web Push estándar (VAPID). El envío lo hace un pequeño servicio gratuito (Cloudflare Worker).
import { db, uid } from './db.js';
import * as sync from './sync.js';

// Clave pública VAPID (puede ser pública; la privada vive solo en el servicio de envío).
const VAPID_PUBLIC = 'BIDA4ggbIwVwdP1H99KHyda3exA5j3rxtrnnwwFO0s3XAVU7iLjfQWPKG8ui2njEwkrB8gCDv7gfYnUXJ6yjxE8';
// URL del servicio de envío (se rellena al desplegar el Worker). Vacío = push desactivado.
export const PUSH_URL = 'https://palmapol-push.tecnonft.workers.dev/';

export function soportado() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function b64ToU8(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const b = (base64 + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function deviceId() {
  let id = localStorage.getItem('palmapol_device');
  if (!id) { id = uid(); localStorage.setItem('palmapol_device', id); }
  return id;
}

// Pide permiso, se suscribe y comparte la suscripción con el equipo (cifrada).
export async function activar() {
  if (!soportado()) return { ok: false, motivo: 'no_soportado' };
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return { ok: false, motivo: 'denegado' };
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(VAPID_PUBLIC) });
  }
  const obj = { deviceId: deviceId(), sub: sub.toJSON(), actualizado: Date.now() };
  await db.put('subs', obj);
  try { sync.pushSub(obj); } catch (e) { /* se subirá al conectar */ }
  return { ok: true };
}

export async function estaActivo() {
  if (!soportado() || Notification.permission !== 'granted') return false;
  try { const reg = await navigator.serviceWorker.ready; return !!(await reg.pushManager.getSubscription()); } catch (e) { return false; }
}

// Envía un aviso a los compañeros del equipo (todas las suscripciones menos la mía).
export async function avisarNuevoServicio(servicio) {
  if (!PUSH_URL) return;
  try {
    const mine = deviceId();
    const subs = (await db.all('subs')).filter((x) => x.deviceId !== mine).map((x) => x.sub);
    if (!subs.length) return;
    await fetch(PUSH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subs,
        title: 'Nuevo servicio asignado',
        body: 'Toca para ver los datos y la ubicación',
        url: `#/servicio/${servicio.id}`,
      }),
    });
  } catch (e) { /* sin conexión: el compañero lo verá al abrir la app */ }
}
