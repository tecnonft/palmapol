// Compartir filiaciones y servicios entre dos iPhones con un código QR.
// Sin Internet y sin servidores: el dato va de pantalla a cámara.
import { jsQR, qrcode } from './vendor/qr.js';
import { db } from './db.js';

const PREFIX = 'PPOL1:';

function b64url(bytes) {
  let s = '';
  bytes.forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
async function pipe(bytes, stream) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

// Quita lo que no hace falta enviar para que el QR sea pequeño.
function slimF(f) {
  const o = {};
  for (const [k, v] of Object.entries(f)) if (v !== '' && v !== null && v !== undefined && k !== 'gps') o[k] = v;
  return o;
}
function slimS(s) {
  const o = { ...s };
  delete o.gps;
  return o;
}

export async function encode({ de, servicio, filiaciones }) {
  const json = JSON.stringify({ v: 1, de, s: servicio ? slimS(servicio) : null, f: filiaciones.map(slimF) });
  const raw = new TextEncoder().encode(json);
  let packed = raw, z = 0;
  if (typeof CompressionStream !== 'undefined') { packed = await pipe(raw, new CompressionStream('deflate-raw')); z = 1; }
  return PREFIX + z + b64url(packed);
}

export async function decode(text) {
  if (!text || !text.startsWith(PREFIX)) return null;
  const z = text[PREFIX.length];
  let bytes = unb64url(text.slice(PREFIX.length + 1));
  if (z === '1') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
  return JSON.parse(new TextDecoder().decode(bytes));
}

// Devuelve un <svg> con el QR, o null si los datos no caben.
export function qrSvg(text) {
  try {
    const qr = qrcode(0, 'L');
    qr.addData(text, 'Byte');
    qr.make();
    return qr.createSvgTag({ cellSize: 6, margin: 3, scalable: true });
  } catch (e) {
    return null;
  }
}

// Busca un QR de PalmaPOL en un fotograma.
export function findQr(canvasOrVideo) {
  let c = canvasOrVideo;
  if (!(c instanceof HTMLCanvasElement)) {
    const v = canvasOrVideo;
    const w = Math.min(960, v.videoWidth), h = Math.round(v.videoHeight * (w / v.videoWidth));
    c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d', { willReadFrequently: true }).drawImage(v, 0, 0, w, h);
  }
  const g = c.getContext('2d', { willReadFrequently: true });
  const img = g.getImageData(0, 0, c.width, c.height);
  const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
  return r && r.data && r.data.startsWith(PREFIX) ? r.data : null;
}

// Guarda lo recibido sin pisar cambios más recientes del propio teléfono.
export async function importar(p) {
  let nS = 0, nF = 0;
  if (p.s) {
    const cur = await db.get('servicios', p.s.id);
    if (!cur) { await db.put('servicios', { ...p.s, recibidoDe: p.de }); nS = 1; }
    else {
      const notas = [...(cur.notas || [])];
      for (const n of p.s.notas || []) if (!notas.some((x) => x.t === n.t && x.texto === n.texto)) notas.push(n);
      notas.sort((a, b) => a.t - b.t);
      const merged = { ...cur, notas };
      for (const k of ['tipo', 'direccion', 'incidencia', 'codigo', 'resolucion']) if (!merged[k] && p.s[k]) merged[k] = p.s[k];
      await db.put('servicios', merged); nS = 1;
    }
  }
  for (const f of p.f || []) {
    const cur = await db.get('filiaciones', f.id);
    if (!cur || (f.actualizado || 0) > (cur.actualizado || 0)) {
      await db.put('filiaciones', { ...(cur || {}), ...f, recibidoDe: p.de });
      nF++;
    }
  }
  return { nS, nF };
}
