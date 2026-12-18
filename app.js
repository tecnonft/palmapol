// PalmaPOL — versión 1 (todo en local, sin servidor)
import { db, uid, persist } from './db.js';
import * as ocr from './ocr.js';
import * as share from './share.js';
import * as sync from './sync.js';
import * as push from './push.js';

const VERSION = '1.9.10';
const $app = document.getElementById('app');

// ---------- Ajustes por defecto (editables en Ajustes) ----------
const DEFAULTS = {
  placa: '',
  companero: '',
  mapas: 'apple',
  ciudad: 'Palma',
  tipos: ['Molestias por ruidos', 'Discusión en vía pública', 'Conflicto familiar', 'Accidente de circulación',
    'Posible robo', 'Venta ambulante', 'Control de tráfico', 'Persona sospechosa', 'Requerimiento ciudadano'],
  codigos: ['90.10 · Servicio sin actuación', '90.20 · Resuelto sin realizar informe',
    '90.30 · Finalizado, se realizará informe', '90.50 · Informe judicial en sala de atestados',
    '90.60 · Finalizado con detenido', 'Servicio nulo', 'CNP · Lo resuelve Policía Nacional'],
  condiciones: ['Identificado', 'Requirente', 'Testigo', 'Víctima', 'Perjudicado', 'Conductor', 'Investigado',
    'Detenido', 'Padre/Madre/Tutor', 'Otro'],
  horasServicioActivo: 4,
  horasTurno: 10,
  equipo: '',
  unidades: ['USEI-81', 'USEI-82', 'USEI-83', 'USEI-84'],
  oficiales: [],
  vehiculos: [],
  companeros: [],
  ultimaUnidad: '',
  ultimoOficial: '',
  ultimoVehiculo: '',
};
let cfg = { ...DEFAULTS };

async function loadCfg() {
  const row = await db.get('ajustes', 'cfg');
  cfg = { ...DEFAULTS, ...(row ? row.v : {}) };
}
async function saveCfg() { await db.put('ajustes', { k: 'cfg', v: cfg }); }

// ---------- Utilidades ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const hora = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fechaCorta = (t) => { const d = new Date(t); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
const codeOf = (s) => (s || '').split(' · ')[0];
const ICON = {
  pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z"/><path d="M12 7v6M9 10h6"/></svg>',
  scan: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V6a2 2 0 0 1 2-2h2"/><path d="M16 4h2a2 2 0 0 1 2 2v2"/><path d="M20 16v2a2 2 0 0 1-2 2h-2"/><path d="M8 20H6a2 2 0 0 1-2-2v-2"/><rect x="7" y="8" width="10" height="8" rx="1"/><path d="M9.5 11h5M9.5 13.5h3"/></svg>',
  go: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 11 18-8-8 18-2-8Z"/></svg>',
  pen: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  doc: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></svg>',
  warn: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#F5B83D" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg>',
};

let toastT;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('show'), 1800);
}

// Ventana con el código QR para que el compañero lo escanee.
async function showQr(titulo, payload) {
  const text = await share.encode({ de: cfg.placa, ...payload });
  const svg = share.qrSvg(text);
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="sheet"><div class="row between"><b style="font-size:18px">${esc(titulo)}</b><button class="back" id="qrClose">Cerrar</button></div>
    ${svg ? `<div class="qrbox">${svg}</div><span class="muted" style="text-align:center">Tu compañero abre PalmaPOL → <b>NUEVA FILIACIÓN</b> (o <b>Recibir</b>) y enfoca este código. No hace falta Internet.</span>`
    : '<div class="alert">Hay demasiados datos para un solo código. Comparte las filiaciones de una en una.</div>'}</div>`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
  ov.querySelector('#qrClose').onclick = close;
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
  }
  toast('Copiado');
}

function gps() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 },
    );
  });
}

// Abre la app de Mapas directamente (esquema de URL): en iPhone lanza Apple Maps / Google Maps.
function abrirMaps(s) {
  // Enlace con esquema de app (maps:// o comgooglemaps://): abre Mapas sin cambiar la página.
  const a = document.createElement('a');
  a.href = mapsUrl(s);
  document.body.appendChild(a); a.click(); a.remove();
}

// Comprueba si una dirección existe en Palma (OpenStreetMap). Solo con conexión; si falla, no bloquea.
async function geocodePalma(texto) {
  const dir = (texto || '').trim();
  if (dir.length < 4) return { estado: 'vacio' };
  try {
    const q = encodeURIComponent(`${dir}, Palma de Mallorca, Illes Balears`);
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=1&countrycodes=es&q=${q}`;
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 6000);
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'Accept-Language': 'ca,es' } });
    clearTimeout(to);
    if (!r.ok) return { estado: 'error' };
    const arr = await r.json();
    if (!arr.length) return { estado: 'no_encontrada' };
    const a = arr[0];
    const ad = a.address || {};
    const ciudad = (ad.city || ad.town || ad.village || ad.municipality || '').toLowerCase();
    const enPalma = ciudad.includes('palma') || (a.display_name || '').toLowerCase().includes('palma');
    return { estado: enPalma ? 'palma' : 'fuera', lat: a.lat, lon: a.lon, nombre: a.display_name };
  } catch (e) { return { estado: 'error' }; }
}

function mapsUrl(s) {
  const dest = (s.destLat && s.destLon) ? `${s.destLat},${s.destLon}`
    : s.direccion ? `${s.direccion}, ${cfg.ciudad}` : (s.gps ? `${s.gps.lat},${s.gps.lng}` : cfg.ciudad);
  const q = encodeURIComponent(dest);
  // Esquemas que abren la app nativa directamente (no una pestaña del navegador).
  return cfg.mapas === 'google'
    ? `comgooglemaps://?daddr=${q}&directionsmode=driving`
    : `maps://?daddr=${q}&dirflg=d`;
}

const go = (hash) => { location.hash = hash; };

// ---------- Datos ----------
// Guarda en la nube si la sincronización está activa (no bloquea la interfaz).
const cloud = (kind, obj) => { try { sync.push(kind, obj); } catch (e) { /* */ } };

async function servicios() {
  return (await db.all('servicios')).sort((a, b) => b.creado - a.creado);
}
async function turnos() {
  return (await db.all('turnos')).sort((a, b) => b.inicio - a.inicio);
}
// Turno abierto = el último sin cerrar cuyo inicio está dentro de la ventana de horas configurada.
async function turnoActivo() {
  const lim = Date.now() - (cfg.horasTurno || 10) * 3600e3;
  return (await turnos()).find((t) => !t.cerrado && t.inicio > lim) || null;
}
async function filiaciones() {
  return (await db.all('filiaciones')).sort((a, b) => b.creado - a.creado);
}
// Servicio abierto = el último sin cerrar creado en las últimas X horas.
async function servicioActivo() {
  const lim = Date.now() - cfg.horasServicioActivo * 3600e3;
  return (await servicios()).find((s) => !s.cerrado && s.creado > lim) || null;
}

const CAMPOS_CLAVE = [
  ['nombre', 'nombre'],
  ['numDoc', 'documento'],
  ['domicilio', 'domicilio'],
  ['telefono', 'teléfono'],
];
function faltan(f) {
  return CAMPOS_CLAVE.filter(([k]) => !(f[k] && f[k].trim()) && !f[k + 'Estado']).map(([, n]) => n);
}

function fichaTexto(f) {
  const est = (k) => (f[k] && f[k].trim()) || (f[k + 'Estado'] ? f[k + 'Estado'] : '—');
  const lines = [
    `${(f.condicion || 'Identificado').toUpperCase()}: ${f.nombre || '—'}`,
    `${f.tipoDoc || 'Documento'}: ${f.numDoc || est('numDoc')}`,
  ];
  if (f.nacionalidad) lines.push(`Nacionalidad: ${f.nacionalidad}`);
  if (f.fechaNac) lines.push(`F. nacimiento: ${f.fechaNac}`);
  lines.push(`Domicilio: ${est('domicilio')}`);
  lines.push(`Teléfono: ${est('telefono')}`);
  if (f.observaciones) lines.push(`Observaciones: ${f.observaciones}`);
  return lines.join('\n');
}

async function servicioTexto(s) {
  const fs = (await filiaciones()).filter((f) => f.servicioId === s.id).sort((a, b) => a.creado - b.creado);
  const out = [`${hora(s.creado)} · ${s.tipo || 'Servicio'} · ${s.direccion || 'sin dirección'}${s.extra ? ' (' + s.extra + ')' : ''}`];
  if (s.atestado) out.push(`Nº atestado: ${s.atestado}`);
  else if (s.incidencia) out.push(`Incidencia: ${s.incidencia}`);
  if (s.notas && s.notas.length) {
    out.push('', 'Anotaciones:');
    s.notas.forEach((n) => out.push(`- ${hora(n.t)} ${n.texto}`));
  }
  if (fs.length) {
    out.push('', `Filiaciones (${fs.length}):`);
    fs.forEach((f, i) => out.push('', `${i + 1}. ${fichaTexto(f)}`));
  }
  if (s.relato) out.push('', `Informe de actuación: ${s.relato}`);
  if (s.codigo || s.resolucion) out.push('', `Resolución: ${[codeOf(s.codigo), s.resolucion].filter(Boolean).join(' — ')}`);
  return out.join('\n');
}

// ---------- Vistas ----------
function setTabs(tab, show = true) {
  document.body.classList.toggle('notabs', !show);
  $app.classList.toggle('full', !show);
  document.querySelectorAll('#tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
}

let homeTimer = null;
async function vHome() {
  setTabs('home');
  const act = await servicioActivo();
  const turno = await turnoActivo();
  const todos = await servicios();
  const hoy = turno ? todos.filter((s) => s.turnoId === turno.id) : todos.filter((s) => Date.now() - s.creado < 14 * 3600e3);
  const nFil = act ? (await filiaciones()).filter((f) => f.servicioId === act.id).length : 0;
  $app.innerHTML = `
    <div class="row between">
      <div class="col" style="gap:2px">${cfg.headerImg ? `<img src="${cfg.headerImg}" alt="PalmaPOL" style="height:42px;width:auto;border-radius:8px">` : '<span class="brand">Palma<em>POL</em></span>'}
      <span class="muted">${cfg.placa ? 'Agente ' + esc(cfg.placa) : '<a href="#/ajustes" style="color:var(--warn)">Pon tu nº de placa en Ajustes</a>'}</span></div>
      ${sync.isStarted() ? '<span class="pill ok"><span class="dot"></span>Equipo conectado</span>' : (cfg.equipo ? '<span class="pill blue">Conectando…</span>' : '<a href="#/ajustes" class="pill warn">Conectar equipo ›</a>')}
    </div>
    ${turno ? `
      <a class="card link" href="#/turno" style="flex-direction:row;align-items:center;justify-content:space-between;border:1px solid #2A3340">
        <span class="col" style="gap:2px"><b style="font-size:15px">${esc(turno.unidad || 'Turno')}</b>
        <span class="muted small">${[turno.agente, turno.companero].filter(Boolean).join(' · ')} · desde ${hora(turno.inicio)} · ${hoy.length} servicio${hoy.length === 1 ? '' : 's'}</span></span>
        <span class="pill ok"><span class="dot"></span>En turno</span>
      </a>`
    : `<a class="big" href="#/turno" style="background:#1A1F26;min-height:72px"><svg viewBox="0 0 24 24" aria-hidden="true" style="stroke:var(--blue-soft)"><path d="M12 8v4l3 2"/><circle cx="12" cy="12" r="9"/></svg><div><b style="font-size:19px">INICIAR TURNO</b><span style="color:var(--muted)">Unidad y compañero · agrupa los servicios</span></div></a>`}
    ${turno && turno.ordenes && turno.ordenes.length ? `
      <div class="card" style="gap:0" id="ordHome">
        <a class="row between" href="#/turno" style="padding-bottom:4px"><b style="font-size:15px">Órdenes de servicio</b>
          <span class="muted small">${turno.ordenes.filter((o) => o.hecha).length}/${turno.ordenes.length} hechas ›</span></a>
        ${ordenaOrdenes(turno.ordenes, turno.inicio).map((o) => ordenFila(o, turno.inicio, true, false)).join('')}
      </div>` : ''}
    <a class="big orange" href="#/nuevo">${ICON.pin}<div><b>NUEVO SERVICIO</b><span>Aviso de emisora · calle y navegar</span></div></a>
    <a class="big blue" href="#/scan">${ICON.scan}<div><b>NUEVA FILIACIÓN</b><span>Abre la cámara al momento</span></div></a>
    <div class="grid2">
      <a class="btn" href="#/ficha/nueva" style="justify-content:flex-start">${ICON.pen} A mano</a>
      <a class="btn" href="#/scan" style="justify-content:flex-start">${ICON.scan.replace('<svg', '<svg width="20" height="20"')} Recibir de compañero</a>
    </div>
    ${act ? `
      <h2>Servicio abierto</h2>
      <div class="card">
        <a href="#/servicio/${act.id}" class="col">
          <div class="row between"><b style="font-size:18px">${esc(act.tipo || 'Servicio')}</b><span class="muted">${hora(act.creado)}</span></div>
          <span class="soft" style="font-size:14px">${esc(act.direccion || 'Sin dirección')}</span>
        </a>
        <div class="row"><span class="pill blue">${nFil} filiaciones</span>
          <a class="pill" style="margin-left:auto;background:var(--orange);color:var(--on-orange);padding:8px 14px;font-size:13px;font-weight:800" href="${esc(mapsUrl(act))}">IR ›</a></div>
      </div>` : '<div class="empty">No hay ningún servicio abierto</div>'}
    <a class="card link" href="#/fin" style="flex-direction:row;align-items:center;justify-content:space-between">
      <span class="row" style="font-weight:700">${ICON.doc.replace('<svg', '<svg width="22" height="22" fill="none" stroke="#93B4F8" stroke-width="1.8"')} Hoja de fin de turno</span>
      <span class="muted">${hoy.length} servicios</span>
    </a>`;
  $app.querySelectorAll('#ordHome [data-hecha]').forEach((b) => { b.onclick = async () => {
    const o = turno.ordenes.find((x) => x.id === b.dataset.hecha);
    if (!o) return;
    o.hecha = !o.hecha; turno.actualizado = Date.now();
    await db.put('turnos', turno); cloud('turnos', turno);
    vHome();
  }; });
  // Con órdenes en pantalla, repinta cada minuto para que «Ahora» y «Pronto» vayan con la hora.
  clearInterval(homeTimer);
  if (turno && turno.ordenes && turno.ordenes.length) {
    homeTimer = setInterval(() => {
      const h = location.hash.replace(/^#\/?/, '');
      if (h !== '') { clearInterval(homeTimer); return; }
      if (document.visibilityState === 'visible') liveRefresh();
    }, 60e3);
  }
  ocr.warmUp();
}

// ----- Órdenes de servicio del turno (ej.: punto presencial en Plaza España de 03:00 a 05:00) -----
const minDe = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ''); return m ? +m[1] * 60 + +m[2] : null; };
// Franja real de la orden: un turno de noche que empieza a las 22:00 pone las 03:00 en el día siguiente.
function ordenFranja(o, inicio) {
  const d = minDe(o.desde);
  if (d === null) return null;
  const dia = new Date(inicio); dia.setHours(0, 0, 0, 0);
  let ini = dia.getTime() + d * 60e3;
  if (ini < inicio - 3 * 3600e3) ini += 86400e3;
  const h = minDe(o.hasta);
  const fin = h === null ? ini + 15 * 60e3 : ini + (((h - d + 1440) % 1440) || 1440) * 60e3;
  return { ini, fin };
}
function ordenEstado(o, inicio, now = Date.now()) {
  if (o.hecha) return 'hecha';
  const f = ordenFranja(o, inicio);
  if (!f) return '';
  if (now < f.ini) return f.ini - now <= 30 * 60e3 ? 'pronto' : '';
  return now < f.fin ? 'ahora' : 'pasada';
}
const ordenHoras = (o) => (o.desde ? (o.hasta ? `${o.desde}–${o.hasta}` : `${o.desde}`) : 'Sin hora');
const ordenaOrdenes = (ordenes, inicio) => [...(ordenes || [])].sort((a, b) => {
  const fa = ordenFranja(a, inicio), fb = ordenFranja(b, inicio);
  return (fa ? fa.ini : 9e15) - (fb ? fb.ini : 9e15);
});
const ORDEN_PILL = { ahora: '<span class="pill ok"><span class="dot"></span>Ahora</span>', pronto: '<span class="pill warn">Pronto</span>' };
// Fila de una orden. conCheck: botón para marcarla como hecha.
const ordenFila = (o, inicio, conCheck, conBorrar) => {
  const est = ordenEstado(o, inicio);
  return `<div class="orden ${est}">
    ${conCheck ? `<button class="ord-check" data-hecha="${o.id}" aria-label="${o.hecha ? 'Marcar como pendiente' : 'Marcar como hecha'}">${o.hecha ? '✓' : ''}</button>` : ''}
    <span class="ord-h">${ordenHoras(o)}</span><span class="ord-t">${esc(o.texto)}</span>${ORDEN_PILL[est] || ''}
    ${conBorrar ? `<button class="back" data-delord="${o.id}" aria-label="Quitar orden" style="padding:0 4px;color:var(--muted)">✕</button>` : ''}</div>`;
};
// Lista editable + fila para añadir. Devuelve recoge(): añade lo que esté escrito sin pulsar «Añadir».
function editorOrdenes(box, ordenes, inicio, onChange, conCheck) {
  const leer = () => {
    const txt = document.getElementById('ordTxt').value.trim();
    if (!txt) return null;
    return { id: uid(), texto: txt, desde: document.getElementById('ordDesde').value, hasta: document.getElementById('ordHasta').value, hecha: false };
  };
  const pinta = () => {
    box.innerHTML = `${ordenaOrdenes(ordenes, inicio()).map((o) => ordenFila(o, inicio(), conCheck, true)).join('') || '<span class="muted small">Sin órdenes todavía</span>'}
      <div class="ord-add">
        <input id="ordTxt" placeholder="Ej.: Punto presencial Plaza España" autocomplete="off">
        <div class="grid2">
          <div class="field"><label for="ordDesde">Desde</label><input id="ordDesde" type="time"></div>
          <div class="field"><label for="ordHasta">Hasta</label><input id="ordHasta" type="time"></div>
        </div>
        <button class="btn ghost" id="ordAdd" type="button">+ Añadir orden</button>
      </div>`;
    document.getElementById('ordAdd').onclick = () => {
      const o = leer();
      if (!o) { toast('Escribe la orden'); document.getElementById('ordTxt').focus(); return; }
      ordenes.push(o); pinta(); onChange();
    };
    box.querySelectorAll('[data-delord]').forEach((b) => { b.onclick = () => {
      const i = ordenes.findIndex((o) => o.id === b.dataset.delord);
      if (i >= 0 && confirm(`¿Quitar la orden «${ordenes[i].texto}»?`)) { ordenes.splice(i, 1); pinta(); onChange(); }
    }; });
    box.querySelectorAll('[data-hecha]').forEach((b) => { b.onclick = () => {
      const o = ordenes.find((x) => x.id === b.dataset.hecha);
      if (o) { o.hecha = !o.hecha; pinta(); onChange(); }
    }; });
  };
  pinta();
  return () => { const o = leer(); if (o) ordenes.push(o); };
}

// ----- Turno -----
// Crea un <select> a partir de una lista de cfg, con el último elegido por defecto y opción de añadir.
function selectLista(id, lista, ultimo, etiquetaAdd) {
  const opts = (lista || []).map((v) => `<option ${v === ultimo ? 'selected' : ''}>${esc(v)}</option>`).join('');
  return `<select id="${id}">${lista && lista.length ? '' : '<option value="">—</option>'}${opts}<option value="__add">${esc(etiquetaAdd)}</option></select>`;
}
function montarAddSelect(id, lista, onAdd) {
  const el = document.getElementById(id);
  el._prev = el.value;
  el.addEventListener('change', () => {
    if (el.value === '__add') {
      const v = (prompt(onAdd) || '').trim();
      if (v) { if (!lista.includes(v)) lista.push(v); el.value = v; rellenaSelect(el, lista, v); }
      else el.value = el._prev || (lista[0] || '');
    }
    el._prev = el.value;
  });
}
function rellenaSelect(el, lista, sel) {
  el.innerHTML = lista.map((v) => `<option ${v === sel ? 'selected' : ''}>${esc(v)}</option>`).join('') + `<option value="__add">${el.dataset.add || '➕ Añadir…'}</option>`;
}

async function vTurno() {
  setTabs('home', false);
  const t = await turnoActivo();
  if (t) {
    const ss = (await servicios()).filter((x) => x.turnoId === t.id);
    const fila = (lbl, val) => `<div class="row between"><span class="muted small">${lbl}</span><b>${esc(val || '—')}</b></div>`;
    $app.innerHTML = `
      <div class="row between"><a class="back" href="#/">‹ Inicio</a><span class="pill ok"><span class="dot"></span>En turno</span></div>
      <h1>Turno en curso</h1>
      <div class="card" style="gap:6px">
        ${fila('UNIDAD', t.unidad)}
        ${fila('OFICIAL', t.oficial)}
        ${fila('AGENTES', [t.agente, t.companero].filter(Boolean).join(' · '))}
        ${fila('VEHÍCULO', t.vehiculo)}
        ${fila('INICIO', `${fechaCorta(t.inicio)} · ${hora(t.inicio)}`)}
        ${fila('SERVICIOS', String(ss.length))}
      </div>
      <h2>Órdenes de servicio</h2>
      <div class="card" id="ordBox" style="gap:0"></div>
      <a class="btn lg primary" href="#/fin">Ver hoja de fin de turno</a>
      <button class="btn lg" id="cerrarT">Finalizar turno</button>
      <span class="muted small" style="text-align:center">Al finalizar, los próximos servicios empezarán un turno nuevo. Nada se borra.</span>`;
    t.ordenes = t.ordenes || [];
    editorOrdenes(document.getElementById('ordBox'), t.ordenes, () => t.inicio, async () => {
      t.actualizado = Date.now(); await db.put('turnos', t); cloud('turnos', t);
    }, true);
    document.getElementById('cerrarT').onclick = async () => {
      if (!confirm('¿Finalizar el turno? Los servicios siguientes irán a un turno nuevo.')) return;
      t.cerrado = true; t.fin = Date.now(); t.actualizado = Date.now();
      await db.put('turnos', t); cloud('turnos', t);
      toast('Turno finalizado'); go('#/');
    };
    return;
  }
  $app.innerHTML = `
    <div class="row between"><a class="back" href="#/">‹ Inicio</a></div>
    <h1>Iniciar turno</h1>
    <span class="muted">Se agruparán aquí todos los servicios de las próximas ${cfg.horasTurno || 10} horas, aunque pasen de medianoche.</span>
    <div class="field"><label for="t_unidad">Unidad</label>${selectLista('t_unidad', cfg.unidades, cfg.ultimaUnidad || cfg.unidades[0], '➕ Añadir unidad…')}</div>
    <div class="field"><label for="t_oficial">Oficial (CP)</label>${cfg.oficiales.length ? selectLista('t_oficial', cfg.oficiales, cfg.ultimoOficial, '➕ Añadir oficial…') : '<select id="t_oficial"><option value="">— Añade oficiales en Ajustes —</option><option value="__add">➕ Añadir oficial…</option></select>'}</div>
    <div class="grid2">
      <div class="field"><label for="t_placa">Tu carné / placa</label><input id="t_placa" value="${esc(cfg.placa)}" inputmode="numeric"></div>
      <div class="field"><label for="t_comp">Compañero (CP)</label><input id="t_comp" list="compList" value="${esc(cfg.companero)}" inputmode="numeric" autocomplete="off"><datalist id="compList">${(cfg.companeros || []).map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div>
    </div>
    <div class="field"><label for="t_veh">Vehículo (matrícula)</label>${cfg.vehiculos.length ? selectLista('t_veh', cfg.vehiculos, cfg.ultimoVehiculo, '➕ Añadir matrícula…') : '<select id="t_veh"><option value="">— Sin vehículo —</option><option value="__add">➕ Añadir matrícula…</option></select>'}</div>
    <div class="field"><label for="t_horas">Duración del turno (horas)</label><input id="t_horas" type="number" min="1" max="24" value="${cfg.horasTurno || 10}"></div>
    <h2>Órdenes de servicio</h2>
    <span class="muted small">Opcional. Ej.: punto presencial en Plaza España de 03:00 a 05:00. Podrás añadir más durante el turno.</span>
    <div class="card" id="ordBox" style="gap:0"></div>
    <div class="sticky-bottom"><button class="btn lg primary" id="empezar">EMPEZAR TURNO</button></div>`;
  const ordenes = [];
  const recogeOrden = editorOrdenes(document.getElementById('ordBox'), ordenes, () => Date.now(), () => {}, false);
  document.getElementById('t_unidad').dataset.add = '➕ Añadir unidad…';
  document.getElementById('t_oficial').dataset.add = '➕ Añadir oficial…';
  document.getElementById('t_veh').dataset.add = '➕ Añadir matrícula…';
  montarAddSelect('t_unidad', cfg.unidades, 'Nueva unidad (ej.: USEI-85)');
  montarAddSelect('t_oficial', cfg.oficiales, 'Oficial — CP y nombre (ej.: CP 12345 · J. García)');
  montarAddSelect('t_veh', cfg.vehiculos, 'Matrícula del vehículo (ej.: 1234 ABC)');
  document.getElementById('empezar').onclick = async () => {
    const val = (id) => { const e = document.getElementById(id); return e && e.value && e.value !== '__add' ? e.value.trim() : ''; };
    cfg.ultimaUnidad = val('t_unidad');
    cfg.ultimoOficial = val('t_oficial');
    cfg.ultimoVehiculo = val('t_veh');
    cfg.placa = document.getElementById('t_placa').value.trim();
    cfg.companero = document.getElementById('t_comp').value.trim();
    if (cfg.companero && !cfg.companeros.includes(cfg.companero)) cfg.companeros.unshift(cfg.companero);
    cfg.horasTurno = Math.max(1, +document.getElementById('t_horas').value || 10);
    await saveCfg(); pushAjustesCompartidos();
    recogeOrden();   // una orden escrita sin pulsar «Añadir» también se guarda
    const turno = { id: uid(), inicio: Date.now(), actualizado: Date.now(), cerrado: false, unidad: cfg.ultimaUnidad, oficial: cfg.ultimoOficial, vehiculo: cfg.ultimoVehiculo, agente: cfg.placa, companero: cfg.companero, horas: cfg.horasTurno, ordenes };
    await db.put('turnos', turno); cloud('turnos', turno);
    toast('Turno iniciado'); go('#/');
  };
}

// ----- Nuevo servicio -----// ----- Nuevo servicio -----
const VIAS = '(calle|c\\/|carrer|avenida|avinguda|avda\\.?|av\\.?|plaza|pla[çc]a|pl\\.?|paseo|passeig|pg\\.?|camino|cam[ií]|carretera|ctra\\.?|ronda|v[ií]a|traves[ií]a|pasaje|polígono|urbanización)';
// Deduce un título corto del aviso ("ruidos..." -> "Molestia por ruidos"). Para no usar desplegable.
const TITULOS = [
  [/\bruido|molest|escánd|escand|m[úu]sica|cantan|grita|voces|altavoz|fiesta/i, 'Molestia por ruidos'],
  [/\bbotell[óo]n|botellones/i, 'Botellón'],
  [/\bpelea|reyerta|agres|ri[ñn]a|golpe|puñetazo|navaja/i, 'Pelea / agresión'],
  [/\bviolencia de g[ée]nero|malos tratos|\bvg\b|maltrat/i, 'Violencia de género'],
  [/\brobo|hurto|sustrac|cartera|tir[óo]n/i, 'Robo / hurto'],
  [/\bda[ñn]os|vandal|pintada|grafit|rotura|rompe/i, 'Daños / vandalismo'],
  [/\baccidente|colisi[óo]n|atropell|choque|siniestro/i, 'Accidente de tráfico'],
  [/\bmal aparcad|estacion|doble fila|gr[úu]a|veh[íi]culo abandonad/i, 'Problema de tráfico / aparcamiento'],
  [/\balcohol|borrach|ebrio|bebid/i, 'Alcohol en vía pública'],
  [/\bdroga|trapicheo|menudeo|cogoll|porro/i, 'Consumo / venta de drogas'],
  [/\bventa ambulante|top manta|manter/i, 'Venta ambulante'],
  [/\bsospechos|merodea|rondando|vigilan/i, 'Persona sospechosa'],
  [/\bca[íi]da|desvanec|inconsciente|convuls|sanitaria|ambulancia|herid|desmay/i, 'Asistencia sanitaria'],
  [/\bindigent|sin techo|sin hogar|durmiendo en|pernocta/i, 'Persona sin hogar'],
  [/\bincendio|fuego|humo|quema/i, 'Incendio'],
  [/\bokupa|ocupaci[óo]n|allanamiento/i, 'Ocupación de inmueble'],
  [/\banimal|perro|gato|ladrid|suelto/i, 'Aviso por animal'],
  [/\bidentific|filiaci|control de/i, 'Identificación'],
];
function tituloAviso(text) {
  const low = (text || '').toLowerCase();
  if (!low.trim()) return '';
  for (const [re, tit] of TITULOS) if (re.test(low)) return tit;
  // Si no, usa uno de los tipos que el usuario tenga configurados.
  const t = cfg.tipos.find((x) => low.includes(x.toLowerCase()))
    || cfg.tipos.find((x) => { const w = x.toLowerCase().split(' ')[0]; return w.length > 4 && low.includes(w); });
  return t || '';
}
function parseAviso(text) {
  const out = {};
  const t = text.trim();
  if (!t) return out;
  const low = t.toLowerCase();
  const tipo = cfg.tipos.find((x) => low.includes(x.toLowerCase()))
    || cfg.tipos.find((x) => low.includes(x.toLowerCase().split(' ')[0]) && x.split(' ')[0].length > 4);
  if (tipo) out.tipo = tipo;
  // Quita el tipo del texto para no confundir "vía pública" con una calle.
  let t2 = t;
  if (tipo) t2 = t2.replace(new RegExp(tipo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ');
  t2 = t2.replace(/v[ií]a p[uú]blica/ig, ' ');
  const re = new RegExp(`${VIAS}\\s+([^,.;]+?)(?:\\s*(?:,|n[ºo°.]?|número|numero)?\\s*(\\d+[a-zA-Z]?))?(?=[,.;]|\\s+(?:en|con|por|requirente|requiere|hay|un|una|portal|piso|planta|escalera|esc|puerta|pta|bloque|bloc)\\b|$)`, 'i');
  const m = t2.match(re);
  if (m) {
    let via = m[1];
    via = via.charAt(0).toUpperCase() + via.slice(1).toLowerCase();
    if (/^c\/$/i.test(via) || /^calle$/i.test(via)) via = 'C/';
    const nombre = m[2].trim().toLowerCase().split(/\s+/).map((w) => (['de', 'del', 'la', 'las', 'los', "d'", 'en'].includes(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
    out.direccion = `${via} ${nombre}${m[3] ? ', ' + m[3] : ''}`.replace(/\s+/g, ' ');
  }
  // Si no había palabra de vía (calle, av...), intenta deducir la calle: "<nombre> <número>".
  if (!out.direccion) {
    const words = t.replace(/[,.;]/g, ' ').split(/\s+/).filter(Boolean);
    const stop = new Set(['ruidos', 'ruido', 'pelea', 'peleas', 'fiesta', 'fiestas', 'gitanos', 'molestias', 'molestia', 'alcohol', 'botellon', 'botellón', 'robo', 'hurto', 'accidente', 'discusion', 'discusión', 'venta', 'ambulante', 'persona', 'personas', 'sospechosa', 'sospechoso', 'aviso', 'requerimiento', 'control', 'en', 'por', 'un', 'una', 'hay', 'con', 'el', 'la', 'los', 'las', 'de', 'del', 'vía', 'via', 'publica', 'pública', 'gente', 'mucha', 'ruidosa', 'escandalo', 'escándalo', 'portal', 'piso', 'planta', 'escalera', 'esc', 'puerta', 'pta', 'bloque', 'bloc']);
    // Al dictar rápido se dice primero la calle: coge el PRIMER número que tenga una palabra de calle justo antes
    // (así "general riera 27 ruidos bar bola 9" da General Riera 27, no Bola 9).
    let numIdx = -1, numTok = '';
    for (let i = 1; i < words.length; i++) {
      if (/^\d+[a-zA-Z]?$/.test(words[i]) && !stop.has(words[i - 1].toLowerCase())) { numIdx = i; numTok = words[i]; break; }
    }
    if (numIdx < 0) for (let i = 1; i < words.length; i++) { if (/^\d+[a-zA-Z]?$/.test(words[i])) { numIdx = i; numTok = words[i]; break; } }
    if (numIdx > 0) {
      const parts = [];
      for (let i = numIdx - 1; i >= 0 && parts.length < 3; i--) {
        const w = words[i];
        if (stop.has(w.toLowerCase())) { if (parts.length) break; else continue; }
        parts.unshift(w);
      }
      if (parts.length) {
        const nombre = parts.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
        out.direccion = `C/ ${nombre}, ${numTok}`;
      }
    }
  }
  // Datos extra de la vivienda (portal, escalera, piso, puerta, bloque) para la ficha del servicio.
  const extra = [];
  const grab = (re, etq) => { const mm = t.match(re); if (mm) extra.push(`${etq} ${mm[1].toUpperCase()}`); };
  grab(/\b(?:portal)\s+(\w+)/i, 'portal');
  grab(/\b(?:bloque|bloc)\s+(\w+)/i, 'bloque');
  grab(/\b(?:escalera|esc\.?)\s+(\w+)/i, 'esc.');
  grab(/\b(?:piso|planta)\s+(\w+)/i, 'piso');
  grab(/\b(?:puerta|pta\.?)\s+(\w+)/i, 'pta.');
  if (extra.length) out.extra = extra.join(', ');
  return out;
}

async function vNuevo() {
  setTabs('home', false);
  const t0 = Date.now();
  $app.innerHTML = `
    <div class="row between"><a class="back" href="#/">‹ Cancelar</a><span class="muted">Hora de aviso: ${hora(t0)}</span></div>
    <h1>Nuevo servicio</h1>
    <div class="field"><label for="aviso">Aviso (dicta con el micrófono del teclado)</label>
      <textarea id="aviso" placeholder="Ej.: Molestias por ruidos en calle Ejemplo 12, segundo A. Requirente la vecina del primero."></textarea></div>
    <div class="field"><label>Título del servicio <span class="muted">(automático · podrás cambiarlo)</span></label>
      <input id="titulo" autocomplete="off" placeholder="Se pone solo según lo que escribas (si no, «Servicio»)"></div>
    <div class="field"><label for="dir">Calle y número</label><input id="dir" autocomplete="off" placeholder="C/ ..., nº"><span class="hint" id="geoTxt" style="text-align:left;display:none"></span></div>
    <div class="field"><label>Ubicación (GPS)</label><div class="muted" id="gpsTxt" style="min-height:46px;display:flex;align-items:center">Obteniendo GPS…</div></div>
    <div class="sticky-bottom">
      <div class="grid2" style="grid-template-columns:1fr 2fr">
        <button class="btn lg" id="solo">Solo crear</button>
        <button class="btn lg primary" id="ir">CREAR E IR ${ICON.go}</button>
      </div>
      <span class="hint">Se abre ${cfg.mapas === 'google' ? 'Google Maps' : 'Apple Maps'} (cámbialo en Ajustes)</span>
    </div>`;
  let pos = null;
  gps().then((p) => { pos = p; const el = document.getElementById('gpsTxt'); if (el) el.textContent = p ? `Guardada (±${p.acc} m)` : 'Sin GPS'; });
  const aviso = document.getElementById('aviso');
  const titulo = document.getElementById('titulo');
  const dir = document.getElementById('dir');
  let tocadoTitulo = false, tocadoDir = false, extraAuto = '';
  let geo = { estado: 'desconocido' }, geoTimer = null;
  const geoTxt = document.getElementById('geoTxt');
  function pintaGeo() {
    if (!geoTxt) return;
    const m = { palma: ['✓ Dirección encontrada en Palma', 'var(--ok-text)'], fuera: ['⚠ Esa dirección parece estar FUERA de Palma. Revisa cómo está escrita.', 'var(--warn)'], no_encontrada: ['⚠ No encuentro esa calle en Palma. ¿Está bien escrita? (ej.: en catalán: «Banc de s’Oli», no «Banco de Aceite»)', 'var(--warn)'], buscando: ['Comprobando la dirección…', 'var(--muted)'], error: ['', ''], vacio: ['', ''], desconocido: ['', ''] };
    const [txt, col] = m[geo.estado] || ['', ''];
    geoTxt.textContent = txt; geoTxt.style.color = col; geoTxt.style.display = txt ? 'block' : 'none';
  }
  function compruebaDir() {
    clearTimeout(geoTimer);
    const v = dir.value.trim();
    if (v.length < 4) { geo = { estado: 'vacio' }; pintaGeo(); return; }
    geo = { estado: 'buscando' }; pintaGeo();
    geoTimer = setTimeout(async () => {
      const r = await geocodePalma(v);
      geo = r; pintaGeo();
    }, 700);
  }
  titulo.addEventListener('input', () => { tocadoTitulo = true; });
  dir.addEventListener('input', () => { tocadoDir = true; compruebaDir(); });
  aviso.addEventListener('input', () => {
    const p = parseAviso(aviso.value);
    if (!tocadoTitulo) { const tt = tituloAviso(aviso.value); if (tt) titulo.value = tt; }
    if (p.direccion && !tocadoDir) { dir.value = p.direccion; compruebaDir(); }
    if (p.extra) extraAuto = p.extra;
  });
  aviso.focus();
  let turnoActual = null;
  turnoActivo().then((t) => { turnoActual = t; });
  // Nota: handler SÍNCRONO para no perder el "gesto" del toque (iOS exige abrir Mapas dentro del toque).
  function crear(navegar) {
    const s = {
      id: uid(), creado: t0, actualizado: t0, agente: cfg.placa, turnoId: turnoActual ? turnoActual.id : null,
      tipo: titulo.value.trim() || tituloAviso(aviso.value) || 'Servicio',
      direccion: dir.value.trim(),
      extra: extraAuto,
      atestado: '',
      notas: aviso.value.trim() ? [{ t: t0, texto: aviso.value.trim(), agente: cfg.placa }] : [],
      gps: pos, codigo: '', resolucion: '', cerrado: false,
    };
    if (!s.direccion && !s.notas.length) { toast('Escribe al menos el aviso o la calle'); return; }
    if (navegar && geo.estado === 'palma' && geo.lat) { s.destLat = geo.lat; s.destLon = geo.lon; }
    // Guarda (sin esperar) y navega a la ficha del servicio ANTES de abrir Mapas, para que no se cancele.
    db.put('servicios', s).then(() => cloud('servicios', s));
    try { push.avisarNuevoServicio(s); } catch (e) { /* */ }
    go(`#/servicio/${s.id}`);
    if (navegar) {
      if (geo.estado === 'fuera' || geo.estado === 'no_encontrada') {
        if (confirm('No encuentro esa dirección en Palma. Puede estar mal escrita (p. ej. en castellano en vez de catalán). ¿Abrir el navegador igualmente?')) abrirMaps(s);
      } else {
        abrirMaps(s);
      }
    }
  }
  document.getElementById('solo').onclick = () => crear(false);
  document.getElementById('ir').onclick = () => crear(true);
}

// ----- Escáner -----
let camStream = null;
function stopCam() {
  if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; }
}

async function vScan() {
  setTabs('home', false);
  const act = await servicioActivo();
  $app.innerHTML = `
    <div class="row between"><a class="back" href="#/">‹ Cerrar</a><span class="muted small">${act ? esc(act.tipo || 'Servicio') + ' · ' + hora(act.creado) : 'Sin servicio abierto'}</span></div>
    <div class="col" style="text-align:center;gap:2px"><h1 style="font-size:21px">Enfoca el documento</h1>
      <span class="muted">DNI (cara o reverso) · NIE/TIE · pasaporte · o el QR de tu compañero</span></div>
    <div class="cam"><video id="v" playsinline muted autoplay></video>
      <div class="guide"><div class="mrz"></div></div><div class="status" id="st">Iniciando cámara…</div></div>
    <span class="hint">Encaja el documento en el recuadro, con las líneas &lt;&lt;&lt; abajo. Se lee solo. La imagen no se guarda.</span>
    <div class="sticky-bottom"><div class="grid2">
      <a class="btn lg" href="#/ficha/nueva">A mano</a>
      <button class="btn lg primary" id="capturar">Capturar ahora</button>
    </div><input id="foto" type="file" accept="image/*" hidden></div>`;
  const video = document.getElementById('v');
  const st = document.getElementById('st');
  const setSt = (t) => { if (st) st.textContent = t; };
  let done = false;
  let paused = false;
  const myHash = location.hash;

  async function finish(found, source) {
    if (done) return;
    done = true;
    // Fotograma completo solo en memoria, para buscar el domicilio. Nunca se guarda.
    const sourceCanvas = typeof source === 'function' ? source() : source;
    stopCam();
    setSt('Leído ✓');
    const datos = ocr.mrzToFicha(found);
    // Segundo intento: domicilio del reverso (DNI/NIE). sourceCanvas viene SIN realce (mejor para texto).
    if (sourceCanvas && (datos.tipoDoc === 'DNI' || datos.tipoDoc === 'NIE/TIE')) {
      setSt('Leyendo domicilio…');
      try {
        let dom = ocr.findDomicilio(await ocr.readTextFrom(sourceCanvas));
        if (!dom) {
          // Reintento con la mitad superior ampliada (donde va el domicilio).
          const top = document.createElement('canvas');
          top.width = sourceCanvas.width; top.height = Math.round(sourceCanvas.height * 0.6);
          top.getContext('2d').drawImage(sourceCanvas, 0, 0);
          dom = ocr.findDomicilio(await ocr.readTextFrom(top));
        }
        if (dom) { datos.domicilio = dom; datos.domicilioOCR = true; }
      } catch (e) { /* sigue sin domicilio */ }
    }
    const f = await crearFiliacion(datos);
    go(`#/ficha/${f.id}`);
  }

  async function processCanvas(c, strict, full) {
    const text = await ocr.readMrzFrom(c);
    const found = ocr.findMrz(text);
    if (found) await finish(found, full);
    return !!found;
  }
  // Para fotos: prueba varias zonas; solo acepta lecturas con dígitos de control correctos.
  async function processPhoto(canvases, full) {
    for (const c of canvases) {
      const found = ocr.findMrz(await ocr.readMrzFrom(c));
      if (found) { await finish(found, full); return true; }
    }
    return false;
  }

  // Procesa una imagen (del vídeo o de un archivo): MRZ en varias zonas y, si no, lectura de texto.
  async function procesarImagen(src, W, H) {
    const plano = ocr.toCanvas(src, 0, 0, W, H, 2200, 1000, true);    // sin realce: para domicilio/texto
    const strip = (y0, y1, plain) => ocr.toCanvas(src, 0, Math.round(H * y0), W, Math.round(H * (y1 - y0)), 1800, 1400, plain);
    // Prueba con y sin realce de contraste; la MRZ puede leerse mejor de una u otra forma.
    const zonas = [strip(0.5, 1, false), strip(0.5, 1, true), strip(0.6, 1, true), strip(0.3, 0.85, false), ocr.toCanvas(src, 0, 0, W, H, 1800, 1400, false), plano];
    if (await processPhoto(zonas, plano)) return true;
    setSt('Sin MRZ · leyendo texto…');
    try {
      const datos = ocr.parseFront(await ocr.readTextFrom(plano));
      if (ocr.hayDatos(datos)) { done = true; stopCam(); const f = await crearFiliacion(datos); go(`#/ficha/${f.id}`); return true; }
    } catch (err) { /* sigue */ }
    return false;
  }

  // Botón «Capturar ahora»: hace la foto del propio vídeo, sin abrir la app de Fotos.
  document.getElementById('capturar').onclick = async () => {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) { document.getElementById('foto').click(); return; } // sin cámara: elegir archivo
    paused = true; setSt('Capturando…');
    const ok = await procesarImagen(video, vw, vh);
    if (!ok) { setSt('No lo he leído. Mantén el reverso quieto dentro del recuadro, se lee solo.'); paused = false; }
  };

  // Alternativa si no hay cámara: elegir una imagen.
  document.getElementById('foto').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    stopCam(); setSt('Leyendo foto…');
    const img = await createImageBitmap(file);
    const ok = await procesarImagen(img, img.width, img.height);
    if (img.close) img.close();
    if (!ok) { done = false; setSt('No he podido leer el documento'); if (confirm('No he podido leer el documento. Prueba con el reverso (líneas <<<), buena luz y sin reflejos. ¿Rellenar a mano?')) go('#/ficha/nueva'); }
  });

  try {
    if (!camStream || !camStream.active) {
      camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false,
      });
    }
    video.srcObject = camStream;
    await video.play();
  } catch (e) {
    setSt('Sin cámara. Toca «Capturar ahora» para elegir una foto.');
    document.getElementById('capturar').textContent = 'Elegir foto';
    return;
  }
  setSt('Preparando lector…');
  await ocr.mrzWorker();
  setSt('Buscando MRZ…');
  let tries = 0;
  while (!done && camStream && location.hash === myHash) {
    if (paused) { await new Promise((r) => setTimeout(r, 120)); continue; }
    const vw = video.videoWidth, vh = video.videoHeight;
    if (vw && vh) {
      // El recuadro guía ocupa el 28%-68% del alto visible.
      const box = video.getBoundingClientRect();
      const scale = Math.max(box.width / vw, box.height / vh);
      const offX = (vw * scale - box.width) / 2, offY = (vh * scale - box.height) / 2;
      const gx = box.width * 0.06, gw = box.width * 0.88;
      const gy = box.height * 0.22, gh = box.height * 0.54; // todo el recuadro, con margen
      const sx = (gx + offX) / scale, sy = (gy + offY) / scale, sw = gw / scale, sh = gh / scale;
      // ¿Es un QR de PalmaPOL de un compañero?
      try {
        const qr = share.findQr(video);
        if (qr) {
          done = true; stopCam(); setSt('Recibiendo…');
          const p = await share.decode(qr);
          const r = await share.importar(p);
          toast(`Recibido de ${p.de || 'compañero'}: ${r.nF} filiación${r.nF === 1 ? '' : 'es'}`);
          if (p.s) go(`#/servicio/${p.s.id}`); else if (p.f && p.f[0]) go(`#/ficha/${p.f[0].id}`); else go('#/');
          break;
        }
      } catch (e) { /* no era un QR válido */ }
      const c = ocr.toCanvas(video, sx, sy, sw, sh, 1400);
      tries++;
      try {
        const ok = await processCanvas(c, true, () => ocr.toCanvas(video, 0, 0, vw, vh, 2200, 1000, true));
        if (ok) break;
      } catch (e) { /* sigue intentando */ }
      // Si tras unos intentos no hay MRZ, prueba a leer la CARA del DNI (nombre y número van delante).
      if ((tries === 16 || tries === 34) && !done) {
        setSt('Leyendo la cara del documento…');
        try {
          const fc = ocr.toCanvas(video, 0, 0, vw, vh, 2000, 1400, true);
          const datos = ocr.parseFront(await ocr.readTextFrom(fc));
          if (ocr.hayDatos(datos)) { done = true; stopCam(); const f = await crearFiliacion(datos); go(`#/ficha/${f.id}`); break; }
        } catch (e) { /* sigue */ }
        setSt('Buscando datos…');
      }
      if (tries === 12) setSt('Acércalo o aléjalo un poco, con buena luz');
      if (tries === 46) setSt('¿No lee? Usa «Hacer foto»');
    }
    await new Promise((r) => setTimeout(r, 150));
  }
}

async function crearFiliacion(datos = {}) {
  const act = await servicioActivo();
  const f = {
    id: uid(), creado: Date.now(), actualizado: Date.now(), agente: cfg.placa,
    servicioId: act ? act.id : null,
    origen: 'manual', nombre: '', tipoDoc: 'DNI', numDoc: '', nacionalidad: '', paisEmisor: '', foto: '',
    fechaNac: '', sexo: '', caducidad: '', domicilio: '', telefono: '', condicion: 'Identificado', observaciones: '',
    gps: null,
    ...datos,
  };
  await db.put('filiaciones', f);
  cloud('filiaciones', f);
  gps().then(async (p) => { if (p) { const cur = await db.get('filiaciones', f.id); if (cur && !cur.gps) { cur.gps = p; await db.put('filiaciones', cur); cloud('filiaciones', cur); } } });
  return f;
}

// ----- Ficha (escaneada o a mano). Se guarda sola. -----
async function vFicha(id) {
  setTabs('personas', false);
  let f = id === 'nueva' ? null : await db.get('filiaciones', id);
  if (id !== 'nueva' && !f) { $app.innerHTML = '<div class="empty">Ficha no encontrada</div>'; return; }
  const act = await servicioActivo();
  const todos = await servicios();
  const base = f || { nombre: '', tipoDoc: 'DNI', numDoc: '', nacionalidad: '', fechaNac: '', domicilio: '', telefono: '', condicion: 'Identificado', observaciones: '', servicioId: act ? act.id : null };
  const scanned = base.origen === 'mrz' || base.origen === 'ocr';
  const low = scanned && base.confianza === 'baja';
  const inp = (k, label, extra = '') => `
    <div class="field ${low && ['nombre', 'numDoc', 'fechaNac'].includes(k) ? 'lowconf' : ''}" data-f="${k}">
      <div class="lblrow"><label for="f_${k}">${label}</label><span class="flag" id="fl_${k}"></span></div>
      <input id="f_${k}" data-k="${k}" value="${esc(base[k])}" ${extra}>
    </div>`;
  const servOpts = todos.slice(0, 25).map((s) => `<option value="${s.id}" ${s.id === base.servicioId ? 'selected' : ''}>${hora(s.creado)} ${fechaCorta(s.creado).slice(0, 5)} · ${esc(s.tipo || 'Servicio')} · ${esc(s.direccion || '')}</option>`).join('');
  $app.innerHTML = `
    <div class="row between">
      <button class="back" id="volver" data-href="${base.servicioId ? '#/servicio/' + base.servicioId : '#/'}">‹ Volver</button>
      <span class="pill ${f ? 'ok' : 'blue'}" id="saved">${f ? '<span class="dot"></span>Guardado · ' + hora(f.actualizado) : 'Se guarda al escribir'}</span>
    </div>
    <div class="col" style="gap:2px"><h1 style="font-size:22px">${scanned ? 'Confirmar filiación' : 'Filiación a mano'}</h1>
      <span class="muted">${base.origen === 'ocr' ? 'Leído del anverso (sin MRZ): revisa todos los datos.' : scanned ? (low ? 'Leído de la MRZ con dudas: revisa lo marcado' : 'Leído de la MRZ. Revisa y completa lo que falte.') : 'Se guarda sola desde el primer dato.'}</span></div>
    ${inp('nombre', 'Nombre y apellidos', 'autocomplete="off" autocapitalize="characters"')}
    <div class="grid2" style="grid-template-columns:2fr 3fr">
      <div class="field"><label for="f_tipoDoc">Documento</label>
        <select id="f_tipoDoc" data-k="tipoDoc">${['DNI', 'NIE/TIE', 'Pasaporte', 'Documento de identidad', 'Permiso de conducir', 'Otro', 'Sin documento'].map((x) => `<option ${x === base.tipoDoc ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      ${inp('numDoc', 'Número', 'autocomplete="off" autocapitalize="characters"')}
    </div>
    <div class="grid2">${inp('nacionalidad', 'Nacionalidad', 'autocomplete="off"')}${inp('fechaNac', 'Nacimiento', 'inputmode="numeric" placeholder="dd/mm/aaaa" autocomplete="off"')}</div>
    ${scanned ? `<div class="muted small">${[base.paisEmisor && 'Emisor: ' + esc(base.paisEmisor), base.sexo && 'Sexo: ' + base.sexo, base.caducidad && 'Caduca: ' + base.caducidad].filter(Boolean).join(' · ')}</div>` : ''}
    <div class="field" data-f="domicilio">
      <div class="lblrow"><label for="f_domicilio">Domicilio</label><span class="flag" id="fl_domicilio"></span></div>
      <div class="inwrap">
        <input id="f_domicilio" data-k="domicilio" value="${esc(base.domicilio)}" placeholder="Calle, número, piso, ciudad" autocomplete="off">
        <button class="clearx" id="domClear" type="button" aria-label="Borrar domicilio">✕</button>
      </div>
      <span class="hintwarn" id="domAviso" ${base.domicilioOCR ? '' : 'hidden'}>⚠ Comprueba en el documento si es el domicilio actual (a veces no lo es)</span>
      <div class="chips">
        ${base.domicilioOCR ? '<button class="chip" data-confirm="domicilio">Sí, es el actual</button>' : ''}
        <button class="chip" data-estado="domicilio" data-v="No facilitado">No facilitado</button>
        <button class="chip" data-estado="domicilio" data-v="No consta">No consta</button>
      </div>
    </div>
    <div class="field" data-f="telefono">
      <div class="lblrow"><label for="f_telefono">Teléfono</label><span class="flag" id="fl_telefono"></span></div>
      <input id="f_telefono" data-k="telefono" type="tel" inputmode="tel" value="${esc(base.telefono)}" placeholder="Añadir teléfono" autocomplete="off">
      <div class="chips">
        <button class="chip" data-estado="telefono" data-v="No facilitado">No facilitado</button>
        <button class="chip" data-estado="telefono" data-v="No aplicable">No aplicable</button>
      </div>
    </div>
    <div class="field"><span class="lbl">Condición</span>
      <div class="chips" id="cond">${cfg.condiciones.map((c) => `<button class="chip ${c === base.condicion ? 'on' : ''}" data-cond="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>
    <div class="field"><label for="f_observaciones">Observaciones (puedes dictar)</label>
      <textarea id="f_observaciones" data-k="observaciones">${esc(base.observaciones)}</textarea></div>
    <div class="field"><label for="f_servicioId">Servicio</label>
      <select id="f_servicioId" data-k="servicioId"><option value="">Sin servicio (pendiente)</option>${servOpts}</select></div>
    <div class="field"><span class="lbl">Foto (opcional)</span>
      <div id="fotoBox">${base.foto ? `<div class="fotoWrap"><img src="${base.foto}" class="fotoThumb" alt="foto"><button class="clearx" id="fotoDel" type="button" aria-label="Quitar foto">✕</button></div>` : '<label class="btn ghost" style="justify-content:flex-start">+ Añadir foto<input id="fotoIn" type="file" accept="image/*" capture="environment" hidden></label>'}</div>
      <span class="muted small">Se guarda cifrada en la app (no en el carrete ni en redes). Úsala solo si procede y bajo tu responsabilidad.</span>
    </div>
    <div class="sticky-bottom">
      <div class="alert" id="falta" hidden>${ICON.warn}<span></span></div>
      <div class="grid2" style="grid-template-columns:1fr 1fr 2fr">
        <button class="btn lg" id="copiar">Copiar</button>
        <button class="btn lg" id="qrF" aria-label="Compartir con QR">QR</button>
        <button class="btn lg primary" id="siguiente">+ Otra filiación</button>
      </div>
    </div>
    ${f ? '<button class="btn danger" id="borrar">Eliminar esta ficha</button>' : ''}`;

  let timer = null;
  const savedEl = document.getElementById('saved');
  const state = { ...base };

  function refreshFlags() {
    for (const k of ['nombre', 'numDoc', 'domicilio', 'telefono']) {
      const el = document.getElementById('fl_' + k);
      const box = document.querySelector(`[data-f="${k}"]`);
      if (!el) continue;
      const val = (state[k] || '').trim();
      const est = state[k + 'Estado'];
      el.className = 'flag';
      const revisar = k === 'domicilio' && val && state.domicilioOCR && !state.domicilioConfirmado;
      if (revisar) { el.textContent = 'Revisar'; el.classList.add('warn'); }
      else if (val) { el.textContent = 'OK'; el.classList.add('ok'); }
      else if (est) { el.textContent = est; el.classList.add('info'); }
      else { el.textContent = 'Falta'; el.classList.add('warn'); }
      if (box) { box.classList.toggle('missing', !val && !est); box.classList.toggle('ok', !!val && !revisar); box.classList.toggle('review', !!revisar); }
    }
    for (const k of ['nacionalidad', 'fechaNac']) {
      const el = document.getElementById('fl_' + k);
      const box = document.querySelector(`[data-f="${k}"]`);
      const val = (state[k] || '').trim();
      if (el) { el.className = 'flag'; if (val) { el.textContent = 'OK'; el.classList.add('ok'); } else el.textContent = ''; }
      if (box) { box.classList.toggle('ok', !!val); box.classList.remove('missing', 'review'); }
    }
    document.querySelectorAll('[data-estado]').forEach((b) => b.classList.toggle('on', state[b.dataset.estado + 'Estado'] === b.dataset.v));
    const conf = document.querySelector('[data-confirm]');
    if (conf) conf.classList.toggle('on', !!state.domicilioConfirmado);
    const fal = faltan(state);
    const al = document.getElementById('falta');
    al.hidden = !fal.length;
    if (fal.length) al.querySelector('span').textContent = `Falta${fal.length > 1 ? 'n' : ''} ${fal.length} dato${fal.length > 1 ? 's' : ''}: ${fal.join(', ')}`;
  }

  async function save() {
    const now = Date.now();
    if (!f) {
      f = await crearFiliacion({ ...state, origen: 'manual' });
      history.replaceState(null, '', `#/ficha/${f.id}`);
    } else {
      f = { ...f, ...state, actualizado: now };
      await db.put('filiaciones', f);
    }
    cloud('filiaciones', f);
    savedEl.className = 'pill ok';
    savedEl.innerHTML = `<span class="dot"></span>Guardado · ${hora(now)}`;
  }
  const saveSoon = () => { clearTimeout(timer); savedEl.textContent = 'Guardando…'; timer = setTimeout(save, 350); };

  const maskFecha = (v) => {
    const d = (v || '').replace(/\D/g, '').slice(0, 8);
    let out = d.slice(0, 2);
    if (d.length >= 3) out += '/' + d.slice(2, 4);
    if (d.length >= 5) out += '/' + d.slice(4, 8);
    return out;
  };
  $app.querySelectorAll('[data-k]').forEach((el) => {
    const ev = el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(ev, () => {
      const k = el.dataset.k;
      if (k === 'fechaNac' && ev === 'input') { el.value = maskFecha(el.value); }
      state[k] = el.value;
      if (k === 'domicilio' || k === 'telefono') { if (el.value.trim()) state[k + 'Estado'] = ''; }
      if (k === 'domicilio') { state.domicilioConfirmado = true; const av = document.getElementById('domAviso'); if (av) av.hidden = true; }
      refreshFlags();
      saveSoon();
    });
  });
  $app.querySelectorAll('[data-estado]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.estado;
    state[k + 'Estado'] = state[k + 'Estado'] === b.dataset.v ? '' : b.dataset.v;
    if (state[k + 'Estado']) { state[k] = ''; document.getElementById('f_' + k).value = ''; }
    refreshFlags(); saveSoon();
  }));
  const domClear = document.getElementById('domClear');
  if (domClear) domClear.onclick = () => {
    state.domicilio = ''; state.domicilioConfirmado = false; state.domicilioOCR = false; state.domicilioEstado = '';
    const el = document.getElementById('f_domicilio'); el.value = ''; el.focus();
    const av = document.getElementById('domAviso'); if (av) av.hidden = true;
    refreshFlags(); saveSoon();
  };
  // Foto opcional de la filiación (cifrada, local + sincronizada).
  function bindFoto() {
    const box = document.getElementById('fotoBox');
    const inp2 = document.getElementById('fotoIn');
    const del = document.getElementById('fotoDel');
    if (inp2) inp2.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0]; if (!file) return;
      try {
        const img = await createImageBitmap(file);
        const sc = Math.min(1, 900 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        state.foto = c.toDataURL('image/jpeg', 0.7);
        if (img.close) img.close();
        box.innerHTML = `<div class="fotoWrap"><img src="${state.foto}" class="fotoThumb" alt="foto"><button class="clearx" id="fotoDel" type="button" aria-label="Quitar foto">✕</button></div>`;
        bindFoto(); saveSoon();
      } catch (err) { toast('No he podido usar esa foto'); }
    });
    if (del) del.onclick = () => {
      state.foto = '';
      box.innerHTML = '<label class="btn ghost" style="justify-content:flex-start">+ Añadir foto<input id="fotoIn" type="file" accept="image/*" capture="environment" hidden></label>';
      bindFoto(); saveSoon();
    };
  }
  bindFoto();
  const conf = $app.querySelector('[data-confirm]');
  if (conf) conf.addEventListener('click', () => { state.domicilioConfirmado = true; const av = document.getElementById('domAviso'); if (av) av.hidden = true; refreshFlags(); saveSoon(); });
  $app.querySelectorAll('[data-cond]').forEach((b) => b.addEventListener('click', () => {
    state.condicion = b.dataset.cond;
    $app.querySelectorAll('[data-cond]').forEach((x) => x.classList.toggle('on', x === b));
    saveSoon();
  }));
  document.getElementById('copiar').onclick = () => copy(fichaTexto(state));
  document.getElementById('qrF').onclick = async () => {
    if (!f) { toast('Escribe algún dato primero'); return; }
    clearTimeout(timer); await save();
    const serv = f.servicioId ? await db.get('servicios', f.servicioId) : null;
    showQr('Compartir filiación', { servicio: serv, filiaciones: [f] });
  };
  // Al salir, avisa si faltan domicilio o teléfono (pero ya está todo guardado).
  function avisoFaltan() {
    const fal = faltan(state).filter((x) => x === 'domicilio' || x === 'teléfono');
    if (!fal.length) return true;
    return confirm(`Te falta por añadir ${fal.join(' y ')}. Ya se ha guardado la ficha. ¿Salir de todas formas?`);
  }
  document.getElementById('siguiente').onclick = () => { if (avisoFaltan()) go('#/scan'); };
  const volver = document.getElementById('volver');
  if (volver) volver.onclick = () => { if (avisoFaltan()) go(volver.dataset.href); };

  const del = document.getElementById('borrar');
  if (del) del.onclick = async () => {
    if (!confirm('¿Eliminar esta ficha? No se puede deshacer.')) return;
    await db.del('filiaciones', f.id);
    toast('Ficha eliminada');
    go(f.servicioId ? `#/servicio/${f.servicioId}` : '#/personas');
  };
  refreshFlags();
  if (!f) document.getElementById('f_nombre').focus();
}

// Hoja para elegir el código de resolución al cerrar. cb recibe el código elegido, '' (sin código) o null (cancelar).
function pedirCodigo(codigos, cb) {
  const ov = document.createElement('div');
  ov.className = 'sheet-ov';
  ov.innerHTML = `<div class="sheet"><div class="sheet-h">Elige el código de resolución</div>
    ${codigos.map((c) => `<button class="sheet-item" data-c="${esc(c)}">${esc(c)}</button>`).join('')}
    <button class="sheet-item sin">Cerrar sin código</button>
    <button class="sheet-item cancel">Cancelar</button></div>`;
  document.body.appendChild(ov);
  const fin = (val) => { ov.remove(); cb(val); };
  ov.addEventListener('click', (e) => { if (e.target === ov) fin(null); });
  ov.querySelectorAll('[data-c]').forEach((b) => { b.onclick = () => fin(b.dataset.c); });
  ov.querySelector('.sin').onclick = () => fin('');
  ov.querySelector('.cancel').onclick = () => fin(null);
}

// Redimensiona una foto a dataURL (para foto del servicio y de la comparecencia). Nunca sale del móvil salvo por la sync cifrada.
async function fotoResize(file, maxSide = 1100, q = 0.7) {
  const img = await createImageBitmap(file);
  const sc = Math.min(1, maxSide / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', q);
  if (img.close) img.close();
  return url;
}

// ----- Servicio -----
async function vServicio(id) {
  setTabs('servicios');
  let s = await db.get('servicios', id);
  if (!s) { await new Promise((r) => setTimeout(r, 250)); s = await db.get('servicios', id); } // recién creado: reintento
  if (!s) { $app.innerHTML = '<div class="empty">Servicio no encontrado</div>'; return; }
  const fs = (await filiaciones()).filter((f) => f.servicioId === id).sort((a, b) => a.creado - b.creado);
  const codigos = cfg.codigos.includes(s.codigo) || !s.codigo ? cfg.codigos : [s.codigo, ...cfg.codigos];
  $app.innerHTML = `
    <div class="row between"><a class="back" href="#/servicios">‹ Servicios</a>
      <span class="pill ${s.cerrado ? 'blue' : 'ok'}">${s.cerrado ? 'Cerrado' : '<span class="dot"></span>Abierto'}</span></div>
    <div class="row" style="align-items:flex-start">
      <div class="col" style="gap:4px;flex:1;min-width:0">
        <input id="s_tipo" value="${esc(s.tipo)}" placeholder="Tipo de servicio" list="tiposList" style="font-size:20px;font-weight:800;min-height:44px;background:transparent;border-color:transparent;padding:0">
        <datalist id="tiposList">${cfg.tipos.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
        <input id="s_direccion" value="${esc(s.direccion)}" placeholder="Calle y número" style="min-height:40px;font-size:15px">
        <span class="muted small">${fechaCorta(s.creado)} · ${hora(s.creado)}${s.agente ? ' · creado por ' + esc(s.agente) : ''}${s.gps ? ' · GPS ±' + s.gps.acc + ' m' : ''}</span>
      </div>
      <a class="mapbtn" id="irBtn" href="${esc(mapsUrl(s))}" aria-label="Navegar a la dirección">${ICON.go}IR</a>
    </div>
    <h2>Filiaciones (${fs.length})</h2>
    <div class="list">
      ${fs.map((f) => `<a class="item" href="#/ficha/${f.id}"><span class="t">${hora(f.creado)}</span>
        <span class="main"><b>${esc(f.nombre || 'Sin nombre')}</b><span class="muted small">${esc(f.condicion || '')} · ${esc(f.tipoDoc || '')} ${esc(f.numDoc || '')}${f.agente && f.agente !== cfg.placa ? ' · ' + esc(f.agente) : ''}</span></span>
        ${faltan(f).length ? '<span class="code warn">Falta</span>' : ''}</a>`).join('')}
      <div class="grid2"><a class="btn ghost" href="#/scan">+ Escanear documento</a><a class="btn ghost" href="#/ficha/nueva">+ A mano</a></div>
    </div>
    <h2>Foto del servicio</h2>
    <div id="servFotoBox">${s.foto ? `<div class="fotoWrap"><img src="${s.foto}" class="fotoThumb" alt="foto del servicio"><button class="clearx" id="servFotoDel" type="button" aria-label="Quitar foto">✕</button></div>` : '<label class="btn ghost" style="justify-content:flex-start">+ Añadir foto del servicio<input id="servFotoIn" type="file" accept="image/*" capture="environment" hidden></label>'}</div>
    <h2>Anotaciones</h2>
    <div class="card" style="gap:6px">
      ${(s.notas || []).map((n, i) => `<div class="row between" style="align-items:flex-start"><span style="font-size:14px;line-height:1.4"><span class="muted">${hora(n.t)}${n.agente ? ' · ' + esc(n.agente) : ''}</span> ${esc(n.texto)}</span><button class="back" data-delnota="${i}" aria-label="Borrar anotación" style="padding:0 4px;color:var(--muted)">✕</button></div>`).join('') || '<span class="muted">Sin anotaciones</span>'}
      <div class="row"><input id="nota" placeholder="Añadir anotación (puedes dictar)"><button class="btn" id="addNota">Añadir</button></div>
    </div>
    <div class="field"><label for="s_codigo">Código de resolución</label>
      <select id="s_codigo"><option value="">— Elegir código —</option>${codigos.map((c) => `<option ${c === s.codigo ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
    <div class="field"><label for="s_relato">Informe de actuación <span class="muted" style="text-transform:none;letter-spacing:0">(para el 90.30 o 90.50 si procede)</span></label><textarea id="s_relato" rows="4" placeholder="Describe lo ocurrido, actuaciones e indicaciones para el informe">${esc(s.relato || '')}</textarea></div>
    <details class="atestado"${(s.atestado || s.fotoAtestado) ? ' open' : ''}>
      <summary>Atestado y comparecencia <span class="muted" style="text-transform:none;letter-spacing:0">(solo si hay 90.50 o 90.60)</span></summary>
      <div class="field" style="margin-top:8px"><label for="s_atestado">Número de atestado</label><input id="s_atestado" value="${esc(s.atestado || '')}" placeholder="Nº de atestado (para consultarlo meses después)"></div>
      <label class="lbl">Foto de la comparecencia (sala de atestados)</label>
      <div id="atesFotoBox">${s.fotoAtestado ? `<div class="fotoWrap"><img src="${s.fotoAtestado}" class="fotoThumb" alt="comparecencia"><button class="clearx" id="atesFotoDel" type="button" aria-label="Quitar foto">✕</button></div>` : '<label class="btn ghost" style="justify-content:flex-start">+ Añadir foto de la comparecencia<input id="atesFotoIn" type="file" accept="image/*" capture="environment" hidden></label>'}</div>
    </details>
    <div class="sticky-bottom"><div class="grid2">
      <button class="btn lg" id="copiarS">Copiar servicio</button>
      <button class="btn lg ${s.cerrado ? '' : 'primary'}" id="cerrar">${s.cerrado ? 'Reabrir' : 'Cerrar servicio'}</button>
    </div></div>
    <button class="btn danger" id="borrarS">Eliminar servicio</button>`;

  let timer;
  const cur = { ...s };
  const save = async () => { cur.actualizado = Date.now(); await db.put('servicios', cur); cloud('servicios', cur); };
  const bind = (elId, key, ev = 'input') => document.getElementById(elId).addEventListener(ev, (e) => {
    cur[key] = e.target.value;
    if (key === 'direccion') document.getElementById('irBtn').href = mapsUrl(cur);
    clearTimeout(timer); timer = setTimeout(save, 300);
  });
  bind('s_tipo', 'tipo'); bind('s_direccion', 'direccion'); bind('s_atestado', 'atestado');
  bind('s_codigo', 'codigo', 'change'); bind('s_relato', 'relato');
  // Fotos del servicio y de la comparecencia (se guardan en el móvil y se sincronizan cifradas).
  const bindFotoServ = (boxId, inId, delId, campo, maxSide) => {
    const inp = document.getElementById(inId);
    if (inp) inp.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0]; if (!file) return;
      try {
        cur[campo] = await fotoResize(file, maxSide, 0.7);
        await save();
        const box = document.getElementById(boxId);
        box.innerHTML = `<div class="fotoWrap"><img src="${cur[campo]}" class="fotoThumb" alt="foto"><button class="clearx" id="${delId}" type="button" aria-label="Quitar foto">✕</button></div>`;
        bindFotoServ(boxId, inId, delId, campo, maxSide);
      } catch (err) { alert('No he podido usar esa foto'); }
    });
    const del = document.getElementById(delId);
    if (del) del.onclick = async () => {
      cur[campo] = ''; await save();
      const box = document.getElementById(boxId);
      box.innerHTML = `<label class="btn ghost" style="justify-content:flex-start">+ Añadir foto<input id="${inId}" type="file" accept="image/*" capture="environment" hidden></label>`;
      bindFotoServ(boxId, inId, delId, campo, maxSide);
    };
  };
  bindFotoServ('servFotoBox', 'servFotoIn', 'servFotoDel', 'foto', 1100);
  bindFotoServ('atesFotoBox', 'atesFotoIn', 'atesFotoDel', 'fotoAtestado', 1500);
  document.getElementById('addNota').onclick = async () => {
    const el = document.getElementById('nota');
    if (!el.value.trim()) return;
    cur.notas = [...(cur.notas || []), { t: Date.now(), texto: el.value.trim(), agente: cfg.placa }];
    await save(); vServicio(id);
  };
  $app.querySelectorAll('[data-delnota]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('¿Borrar esta anotación?')) return;
    cur.notas = cur.notas.filter((_, i) => i !== +b.dataset.delnota);
    await save(); vServicio(id);
  }));
  document.getElementById('copiarS').onclick = async () => copy(await servicioTexto(cur));
  async function cerrarYsalir() {
    cur.cerrado = true; cur.cerradoEn = Date.now();
    await save();
    toast('Servicio cerrado');
    go('#/servicios');
  }
  document.getElementById('cerrar').onclick = async () => {
    if (cur.cerrado) { // reabrir
      cur.cerrado = false; cur.cerradoEn = Date.now();
      await save(); toast('Servicio reabierto'); vServicio(id); return;
    }
    // Si no hay código, abre al momento el selector de resolución (en vez de un aviso).
    if (!cur.codigo) { pedirCodigo(codigos, (elegido) => {
      if (elegido === null) return;   // canceló: no se cierra
      if (elegido) { cur.codigo = elegido; const sel = document.getElementById('s_codigo'); if (sel) sel.value = elegido; }
      cerrarYsalir();
    }); return; }
    cerrarYsalir();
  };
  document.getElementById('borrarS').onclick = async () => {
    if (!confirm(`¿Eliminar el servicio? Sus ${fs.length} filiaciones quedarán sin servicio (no se borran).`)) return;
    for (const f of fs) { f.servicioId = null; await db.put('filiaciones', f); }
    await db.del('servicios', id);
    go('#/servicios');
  };
}

// ----- Listados -----
async function vServicios() {
  setTabs('servicios');
  const ss = await servicios();
  const fs = await filiaciones();
  const ts = await turnos();
  const activo = await turnoActivo();
  const count = (id) => fs.filter((f) => f.servicioId === id).length;
  const tById = new Map(ts.map((t) => [t.id, t]));

  // Agrupa por TURNO de trabajo (no por día natural): así un turno de noche que cruza medianoche va junto.
  const porTurno = new Map();
  const sinTurno = [];
  for (const s of ss) {
    if (s.turnoId && tById.has(s.turnoId)) {
      if (!porTurno.has(s.turnoId)) porTurno.set(s.turnoId, []);
      porTurno.get(s.turnoId).push(s);
    } else sinTurno.push(s);
  }
  const itemHtml = (s) => `<a class="item" href="#/servicio/${s.id}"><span class="t">${hora(s.creado)}</span>
      <span class="main"><b>${esc(s.tipo || 'Servicio')}</b><span class="muted small">${esc(s.direccion || 'Sin dirección')} · ${count(s.id)} pers.</span></span>
      <span class="code ${s.codigo ? '' : 'warn'}">${s.codigo ? esc(codeOf(s.codigo)) : (s.cerrado ? 'Sin código' : 'Abierto')}</span></a>`;
  const turnoHead = (t, n) => {
    const ini = `${fechaCorta(t.inicio).slice(0, 5)} ${hora(t.inicio)}`;
    const fin = t.cerrado && t.fin ? ` → ${hora(t.fin)}` : '';
    const extra = [t.unidad, t.vehiculo].filter(Boolean).join(' · ');
    const curso = activo && t.id === activo.id ? ' · <span style="color:var(--ok-text)">en curso</span>' : '';
    return `Turno ${ini}${fin}${extra ? ' · ' + extra : ''} · ${n} serv.${curso}`;
  };

  // Orden: turno en curso primero, luego el resto por fecha desc, y al final "Sin turno".
  const ids = ts.filter((t) => porTurno.has(t.id)).map((t) => t.id);
  if (activo && porTurno.has(activo.id)) { const i = ids.indexOf(activo.id); if (i > 0) { ids.splice(i, 1); ids.unshift(activo.id); } }
  const grupos = ids.map((tid) => ({ head: turnoHead(tById.get(tid), porTurno.get(tid).length), items: porTurno.get(tid), open: !!(activo && tid === activo.id) }));
  if (sinTurno.length) grupos.push({ head: `Sin turno · ${sinTurno.length} serv.`, items: sinTurno, open: false });
  if (grupos.length && !grupos.some((g) => g.open)) grupos[0].open = true;   // si no hay turno en curso, abre el más reciente

  const agrupado = `${grupos.map((g) => `<details class="turno"${g.open ? ' open' : ''}><summary>${g.head}</summary>
      <div class="list">${g.items.map(itemHtml).join('')}</div></details>`).join('') || '<div class="empty">Todavía no hay servicios</div>'}`;

  $app.innerHTML = `<div class="row between"><h1>Servicios</h1><a class="btn orange" href="#/nuevo">+ Nuevo</a></div>
    <input id="qs" type="search" placeholder="Buscar por título, calle o nº de atestado" autocomplete="off">
    <div id="sres">${agrupado}</div>`;
  const norm = (v) => (v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  document.getElementById('qs').addEventListener('input', (e) => {
    const qq = norm(e.target.value.trim());
    const cont = document.getElementById('sres');
    if (!qq) { cont.innerHTML = agrupado; return; }
    const match = ss.filter((s) => [s.tipo, s.direccion, s.atestado].some((v) => norm(v).includes(qq))).slice(0, 200);
    cont.innerHTML = `<div class="list">${match.map(itemHtml).join('') || '<div class="empty">Sin resultados</div>'}</div>`;
  });
}

async function vPersonas() {
  setTabs('personas');
  const fs = await filiaciones();
  const ss = await servicios();
  const byId = new Map(ss.map((s) => [s.id, s]));
  // Título del servicio: "Calle Aragón, 23 (Pelea)".
  const sTitulo = (s) => `${s.direccion || 'Sin dirección'} (${s.tipo || 'Servicio'})`;
  $app.innerHTML = `<h1>Personas</h1>
    <span class="muted small">Todas las filiaciones agrupadas por servicio (tuyas y de tu equipo si está conectado). Toca una para ver o editar.</span>
    <input id="q" type="search" placeholder="Buscar por nombre, documento, calle o atestado" autocomplete="off">
    <div class="list" id="res"></div>`;
  const render = (q) => {
    const norm = (v) => (v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); // "aragon" encuentra "Aragón"
    const qq = norm(q.trim());
    const has = (v) => norm(v).includes(qq);
    const list = fs.filter((f) => {
      if (!qq) return true;
      const s = byId.get(f.servicioId);
      return has(f.nombre) || has(f.numDoc) || (s && (has(s.direccion) || has(s.tipo) || has(s.atestado)));
    }).slice(0, 200);
    // Agrupar por servicio; el grupo con la filiación más reciente va primero (fs ya viene del más nuevo al más viejo).
    const grupos = new Map();
    for (const f of list) {
      const key = byId.has(f.servicioId) ? f.servicioId : '';
      if (!grupos.has(key)) grupos.set(key, []);
      grupos.get(key).push(f);
    }
    document.getElementById('res').innerHTML = [...grupos].map(([key, gs]) => {
      const s = byId.get(key);
      gs.sort((a, b) => a.creado - b.creado); // dentro del servicio, en orden de identificación
      const n = `${gs.length} persona${gs.length === 1 ? '' : 's'}`;
      const head = s
        ? `<a class="grp" href="#/servicio/${s.id}"><b>${esc(sTitulo(s))}</b><span class="muted small">Servicio · ${fechaCorta(s.creado).slice(0, 5)} ${hora(s.creado)} · ${n} ›</span></a>`
        : `<div class="grp"><b>Sin servicio</b><span class="muted small">${n}</span></div>`;
      return head + gs.map((f) => `
      <a class="item" href="#/ficha/${f.id}"><span class="t">${s ? '' : fechaCorta(f.creado).slice(0, 5) + '<br>'}${hora(f.creado)}</span>
      <span class="main"><b>${esc(f.nombre || 'Sin nombre')}</b><span class="muted small">${esc(f.tipoDoc || '')} ${esc(f.numDoc || '')} · ${esc(f.condicion || '')}${f.agente && f.agente !== cfg.placa ? ' · ' + esc(f.agente) : ''}</span></span>
      ${faltan(f).length ? '<span class="code warn">Falta</span>' : ''}</a>`).join('');
    }).join('') || '<div class="empty">Sin resultados</div>';
  };
  document.getElementById('q').addEventListener('input', (e) => render(e.target.value));
  render('');
}

// ----- Hoja de fin de turno -----
async function vFin() {
  setTabs('home', true);
  const turno = await turnoActivo();
  const todosT = await turnos();
  // Si hay turno activo lo usamos; si no, el último turno; si no hay turnos, por ventana de horas.
  const sel = sessionStorage.getItem('finTurno');
  const turnoSel = sel ? todosT.find((t) => t.id === sel) : (turno || todosT[0] || null);
  const horas = +(sessionStorage.getItem('finHoras') || 12);
  const all = await servicios();
  let ss, cab;
  if (turnoSel) {
    ss = all.filter((s) => s.turnoId === turnoSel.id).sort((a, b) => a.creado - b.creado);
    cab = [turnoSel.unidad || 'Turno', turnoSel.oficial ? 'Oficial: ' + turnoSel.oficial : '', 'Agentes: ' + [turnoSel.agente, turnoSel.companero].filter(Boolean).join(', '), turnoSel.vehiculo ? 'Vehículo: ' + turnoSel.vehiculo : '', `${fechaCorta(turnoSel.inicio)} ${hora(turnoSel.inicio)}`].filter(Boolean).join(' · ');
  } else {
    ss = all.filter((s) => Date.now() - s.creado < horas * 3600e3).sort((a, b) => a.creado - b.creado);
    cab = `${cfg.placa ? 'Agente ' + esc(cfg.placa) : ''} · últimas ${horas} h`;
  }
  const fs = await filiaciones();
  const n = (id) => fs.filter((f) => f.servicioId === id).length;
  const ords = turnoSel ? ordenaOrdenes(turnoSel.ordenes, turnoSel.inicio) : [];
  const ordsTxt = ords.length ? ['Órdenes de servicio:', ...ords.map((o) => `- ${ordenHoras(o)} · ${o.texto}${o.hecha ? ' (hecha)' : ''}`), ''] : [];
  const texto = [cab, '', ...ordsTxt].concat(ss.map((s) => `${hora(s.creado)} · ${s.direccion || 'Sin dirección'} · ${s.tipo || 'Servicio'} · ${codeOf(s.codigo) || 'SIN CÓDIGO'}${s.resolucion ? ' — ' + s.resolucion : ''}`)).join('\n');
  const selector = todosT.length
    ? `<select id="selTurno" style="width:auto;min-height:38px;font-size:13px;max-width:60%">${todosT.slice(0, 20).map((t) => `<option value="${t.id}" ${turnoSel && t.id === turnoSel.id ? 'selected' : ''}>${esc(t.unidad || 'Turno')} · ${fechaCorta(t.inicio).slice(0, 5)} ${hora(t.inicio)}</option>`).join('')}</select>`
    : `<select id="horas" style="width:auto;min-height:38px;font-size:13px">${[8, 10, 12, 24].map((h) => `<option value="${h}" ${h === horas ? 'selected' : ''}>Últimas ${h} h</option>`).join('')}</select>`;
  $app.innerHTML = `
    <div class="row between"><a class="back" href="#/">‹ Inicio</a>${selector}</div>
    <div class="col" style="gap:2px"><h1>Hoja de fin de turno</h1>
      <span class="muted">${esc(cab)} · ${ss.length} servicios · ${ss.reduce((a, s) => a + n(s.id), 0)} filiaciones</span></div>
    ${ords.length ? `<div class="card" style="gap:0"><b style="font-size:15px;padding-bottom:4px">Órdenes de servicio</b>${ords.map((o) => ordenFila(o, turnoSel.inicio, false, false)).join('')}</div>` : ''}
    <div class="list">${ss.map((s) => `
      <a class="card link ${s.codigo ? '' : 'warn'}" href="#/servicio/${s.id}" style="gap:3px;padding:10px 14px">
        <div class="row between"><b style="font-size:15px">${hora(s.creado)} · ${esc(s.tipo || 'Servicio')}</b><span class="code ${s.codigo ? '' : 'warn'}">${s.codigo ? esc(codeOf(s.codigo)) : 'Falta'}</span></div>
        <span class="soft" style="font-size:13px">${esc(s.direccion || 'Sin dirección')}</span>
        <span class="small" style="color:${s.codigo ? 'var(--muted)' : 'var(--warn)'}">${s.codigo ? esc(s.resolucion || s.codigo) : 'Falta el código de resolución · tocar para elegir'}</span>
      </a>`).join('') || '<div class="empty">No hay servicios en este periodo</div>'}</div>
    <div class="sticky-bottom">
      <button class="btn lg primary" id="copiarHoja">COPIAR HOJA COMPLETA</button>
      <button class="btn" id="copiarFil">Copiar filiaciones del turno</button>
    </div>`;
  const horasSel = document.getElementById('horas');
  if (horasSel) horasSel.onchange = (e) => { sessionStorage.setItem('finHoras', e.target.value); vFin(); };
  const tSel = document.getElementById('selTurno');
  if (tSel) tSel.onchange = (e) => { sessionStorage.setItem('finTurno', e.target.value); vFin(); };
  document.getElementById('copiarHoja').onclick = () => copy(texto || 'Sin servicios');
  document.getElementById('copiarFil').onclick = async () => {
    const parts = [];
    for (const s of ss) parts.push(await servicioTexto(s));
    copy(parts.join('\n\n————————\n\n') || 'Sin servicios');
  };
}

// ----- Ajustes -----
async function vAjustes() {
  setTabs('ajustes');
  const nF = (await db.all('filiaciones')).length, nS = (await db.all('servicios')).length;
  $app.innerHTML = `<h1>Ajustes</h1>
    <div class="grid2">
      <div class="field"><label for="a_placa">Tu nº de placa</label><input id="a_placa" value="${esc(cfg.placa)}" inputmode="numeric"></div>
      <div class="field"><label for="a_comp">Compañero (placa)</label><input id="a_comp" value="${esc(cfg.companero)}" inputmode="numeric"></div>
    </div>
    <div class="field"><label for="a_mapas">Navegar con</label>
      <select id="a_mapas"><option value="apple" ${cfg.mapas === 'apple' ? 'selected' : ''}>Apple Maps</option><option value="google" ${cfg.mapas === 'google' ? 'selected' : ''}>Google Maps</option></select></div>
    <div class="field"><label for="a_horas">Un servicio se considera abierto durante (horas)</label><input id="a_horas" type="number" min="1" max="24" value="${cfg.horasServicioActivo}"></div>
    <h2>Sincronización con tu compañero</h2>
    <div class="card" style="gap:8px">
      <span class="soft small">Poned los dos el <b>mismo código de equipo</b>. Hace de contraseña: con él, todo lo que cree uno le aparece al otro al momento, cifrado. Sin él, nadie puede ver vuestros datos.</span>
      <div class="field"><label for="a_equipo">Código de equipo</label><input id="a_equipo" value="${esc(cfg.equipo)}" autocomplete="off" autocapitalize="none" placeholder="Ej.: 4518-4521-nocturno"></div>
      <div class="row" style="gap:8px"><span class="pill ${sync.isStarted() ? 'ok' : 'blue'}" id="syncEstado">${sync.isStarted() ? '<span class="dot"></span>Sincronizando' : 'Sin sincronizar'}</span>
        <button class="btn" id="probarSync" style="min-height:40px">Guardar y conectar</button></div>
      <button class="btn" id="activarAvisos" style="min-height:40px">${('Notification' in window && Notification.permission === 'granted') ? '✓ Avisos activados' : 'Activar avisos de nuevo servicio'}</button>
      <span class="muted small">Para que te avise con el móvil cuando tu compañero crea un servicio, añade PalmaPOL a la pantalla de inicio y activa los avisos. Si la app está cerrada del todo, el aviso puede no llegar (ver nota del chat).</span>
    </div>
    <div class="field"><label for="a_codigos">Códigos de resolución (uno por línea)</label><textarea id="a_codigos" rows="8">${esc(cfg.codigos.join('\n'))}</textarea></div>
    <div class="field"><label for="a_tipos">Tipos de servicio (uno por línea)</label><textarea id="a_tipos" rows="8">${esc(cfg.tipos.join('\n'))}</textarea></div>
    <div class="field"><label for="a_cond">Condiciones de la persona (una por línea)</label><textarea id="a_cond" rows="6">${esc(cfg.condiciones.join('\n'))}</textarea></div>
    <h2>Imagen de cabecera (solo en este móvil)</h2>
    <div class="card" style="gap:8px">
      <span class="soft small">Elige la imagen que verás arriba en Inicio. Se comparte con tu equipo si está conectado; no se publica en internet.</span>
      <div class="row" style="gap:8px">
        <label class="btn" style="text-transform:none;letter-spacing:0;font-size:15px;color:var(--text)">Elegir imagen<input type="file" id="a_header" accept="image/*" hidden></label>
        ${cfg.headerImg ? '<button class="btn danger" id="a_headerQuitar">Quitar</button>' : ''}
      </div>
      ${cfg.headerImg ? `<img src="${cfg.headerImg}" alt="" style="height:48px;width:auto;border-radius:8px;align-self:flex-start">` : ''}
    </div>
    <h2>Inicio de turno</h2>
    <div class="field"><label for="a_unidades">Unidades (una por línea)</label><textarea id="a_unidades" rows="4">${esc(cfg.unidades.join('\n'))}</textarea></div>
    <div class="field"><label for="a_oficiales">Oficiales · CP (uno por línea)</label><textarea id="a_oficiales" rows="4" placeholder="CP 12345 · J. García">${esc(cfg.oficiales.join('\n'))}</textarea></div>
    <div class="field"><label for="a_vehiculos">Vehículos · matrículas (una por línea)</label><textarea id="a_vehiculos" rows="4" placeholder="1234 ABC">${esc(cfg.vehiculos.join('\n'))}</textarea></div>
    <button class="btn primary lg" id="guardarA">Guardar ajustes</button>
    <h2>Datos en este iPhone</h2>
    <div class="card"><span class="soft">${nS} servicios · ${nF} filiaciones. Solo están en este teléfono.</span>
      <div class="grid2"><button class="btn" id="exp">Copia de seguridad</button><label class="btn" style="text-transform:none;letter-spacing:0;font-size:15px;color:var(--text)">Restaurar<input type="file" id="imp" accept="application/json" hidden></label></div>
      <button class="btn danger" id="borrarViejo">Borrar datos de más de 30 días</button>
      <button class="btn danger" id="borrarTodo">Borrar todos los datos</button>
    </div>
    <button class="btn" id="buscarAct" style="margin-top:4px">Buscar actualización</button>
    <span class="muted small" style="text-align:center">PalmaPOL v${VERSION} · funciona sin conexión</span>`;
  const lines = (id) => document.getElementById(id).value.split('\n').map((x) => x.trim()).filter(Boolean);
  document.getElementById('guardarA').onclick = async () => {
    cfg.placa = document.getElementById('a_placa').value.trim();
    cfg.companero = document.getElementById('a_comp').value.trim();
    cfg.mapas = document.getElementById('a_mapas').value;
    cfg.horasServicioActivo = Math.max(1, +document.getElementById('a_horas').value || 4);
    cfg.codigos = lines('a_codigos'); cfg.tipos = lines('a_tipos'); cfg.condiciones = lines('a_cond');
    cfg.unidades = lines('a_unidades'); cfg.oficiales = lines('a_oficiales'); cfg.vehiculos = lines('a_vehiculos');
    await saveCfg(); pushAjustesCompartidos(); toast('Ajustes guardados');
  };
  const avBtn = document.getElementById('activarAvisos');
  if (avBtn) avBtn.onclick = async () => {
    if (!push.soportado()) { toast('Añade la app a la pantalla de inicio y ábrela desde el icono'); return; }
    avBtn.textContent = 'Activando…';
    const r = await push.activar();
    if (r.ok) { avBtn.textContent = '✓ Avisos activados'; toast('Avisos activados'); }
    else if (r.motivo === 'denegado') { avBtn.textContent = 'Activar avisos de nuevo servicio'; toast('Permítelos en Ajustes del iPhone › PalmaPOL › Notificaciones'); }
    else { avBtn.textContent = 'Activar avisos de nuevo servicio'; toast('Añade la app a la pantalla de inicio primero'); }
  };
  document.getElementById('probarSync').onclick = async () => {
    cfg.equipo = document.getElementById('a_equipo').value.trim();
    await saveCfg();
    const est = document.getElementById('syncEstado');
    if (!cfg.equipo) { sync.stop(); est.className = 'pill blue'; est.textContent = 'Sin sincronizar'; toast('Sincronización desactivada'); return; }
    est.className = 'pill blue'; est.textContent = 'Conectando…';
    try {
      await sync.start(cfg.equipo, { onChange: liveRefresh, onConfig: aplicaConfigCompartida, onNuevoServicio: avisaNuevoServicio, yo: cfg.placa });
      est.className = 'pill ok'; est.innerHTML = '<span class="dot"></span>Sincronizando';
      toast('Conectado con tu equipo');
      setTimeout(pushAjustesCompartidos, 2000);   // comparte tus catálogos al conectar
    } catch (e) {
      est.className = 'pill warn'; est.textContent = 'No se pudo conectar';
      toast('Revisa la conexión a Internet');
    }
  };
  const hdrIn = document.getElementById('a_header');
  if (hdrIn) hdrIn.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const img = await createImageBitmap(file);
      const scale = Math.min(1, 640 / img.width);
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      cfg.headerImg = c.toDataURL('image/jpeg', 0.85);
      await saveCfg(); pushAjustesCompartidos(); toast('Imagen de cabecera guardada'); vAjustes();
    } catch (err) { alert('No he podido usar esa imagen'); }
  });
  const hdrDel = document.getElementById('a_headerQuitar');
  if (hdrDel) hdrDel.onclick = async () => { cfg.headerImg = ''; await saveCfg(); pushAjustesCompartidos(); toast('Imagen quitada'); vAjustes(); };

  const btnAct = document.getElementById('buscarAct');
  if (btnAct) btnAct.onclick = async () => {
    toast('Buscando actualización…');
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) await reg.update();
      // da un momento a que instale y luego recarga para aplicar lo nuevo
      setTimeout(() => location.reload(), 1500);
    } catch (e) { location.reload(); }
  };

  document.getElementById('exp').onclick = async () => {
    const data = { app: 'PalmaPOL', v: VERSION, fecha: new Date().toISOString(), servicios: await db.all('servicios'), filiaciones: await db.all('filiaciones'), turnos: await db.all('turnos'), cfg };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const file = new File([blob], `palmapol-copia-${fechaCorta(Date.now()).replace(/\//g, '-')}.json`, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { /* cancelado */ } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  };
  document.getElementById('imp').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data.app !== 'PalmaPOL') throw new Error('archivo');
      const ts = Array.isArray(data.turnos) ? data.turnos : [];
      const conAjustes = !!(data.cfg && typeof data.cfg === 'object');
      if (!confirm(`¿Añadir ${data.servicios.length} servicios, ${data.filiaciones.length} filiaciones y ${ts.length} turnos de la copia${conAjustes ? ' y recuperar los ajustes que tenías (placa, unidades, códigos, código de equipo…)' : ''}?`)) return;
      for (const s of data.servicios) await db.put('servicios', s);
      for (const f of data.filiaciones) await db.put('filiaciones', f);
      for (const t of ts) await db.put('turnos', t);
      if (conAjustes) {
        cfg = { ...DEFAULTS, ...data.cfg };
        await saveCfg();
        toast('Copia restaurada'); setTimeout(() => location.reload(), 900);   // recarga para conectar el equipo con los ajustes recuperados
        return;
      }
      toast('Copia restaurada'); vAjustes();
    } catch (err) { alert('Ese archivo no es una copia de PalmaPOL'); }
  };
  document.getElementById('borrarViejo').onclick = async () => {
    const lim = Date.now() - 30 * 86400e3;
    const fs = (await db.all('filiaciones')).filter((f) => f.creado < lim);
    const ss = (await db.all('servicios')).filter((s) => s.creado < lim);
    if (!fs.length && !ss.length) { toast('No hay datos de más de 30 días'); return; }
    if (!confirm(`Se borrarán para siempre ${ss.length} servicios y ${fs.length} filiaciones de hace más de 30 días. ¿Seguir?`)) return;
    for (const f of fs) await db.del('filiaciones', f.id);
    for (const s of ss) await db.del('servicios', s.id);
    toast('Datos antiguos borrados'); vAjustes();
  };
  document.getElementById('borrarTodo').onclick = async () => {
    if (!confirm('Se borrarán TODOS los servicios y filiaciones de este iPhone. No se puede deshacer. ¿Seguir?')) return;
    await db.clear('filiaciones'); await db.clear('servicios');
    toast('Todo borrado'); vAjustes();
  };
}

// ---------- Router ----------
async function route() {
  if (!location.hash.startsWith('#/scan') && !location.hash.startsWith('#/ficha')) stopCam();
  const h = location.hash.replace(/^#\/?/, '');
  const [view, arg] = h.split('/');
  window.scrollTo(0, 0);
  try {
    switch (view) {
      case '': case undefined: return await vHome();
      case 'turno': return await vTurno();
      case 'nuevo': return await vNuevo();
      case 'scan': return await vScan();
      case 'ficha': return await vFicha(arg);
      case 'servicio': return await vServicio(arg);
      case 'servicios': return await vServicios();
      case 'personas': return await vPersonas();
      case 'fin': return await vFin();
      case 'ajustes': return await vAjustes();
      default: return await vHome();
    }
  } catch (e) {
    console.error(e);
    $app.innerHTML = `<div class="empty">Ha habido un error: ${esc(e.message)}<br><br><a class="btn" href="#/">Volver al inicio</a></div>`;
  }
}

// Avisa cuando el compañero crea un servicio: vibración, aviso en pantalla y notificación del móvil.
function avisaNuevoServicio(s) {
  try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) { /* */ }
  const calle = s.direccion || 'sin dirección';
  const tipo = s.tipo || 'Servicio';
  bannerServicio(`Nuevo servicio: ${tipo}`, `${calle}${s.agente ? ' · ' + s.agente : ''}`, `#/servicio/${s.id}`);
  if ('serviceWorker' in navigator && 'Notification' in window && Notification.permission === 'granted') {
    navigator.serviceWorker.ready.then((reg) => {
      reg.showNotification('Nuevo servicio asignado', {
        body: `${tipo} · ${calle}`, tag: s.id, renotify: true,
        data: { url: `#/servicio/${s.id}` }, vibrate: [200, 100, 200],
      });
    }).catch(() => {});
  }
}

// Aviso grande en pantalla, tocable, que abre el servicio.
let bannerT;
function bannerServicio(titulo, sub, url) {
  let el = document.getElementById('bigbanner');
  if (!el) { el = document.createElement('a'); el.id = 'bigbanner'; document.body.appendChild(el); }
  el.href = url;
  el.innerHTML = `<div class="bb-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z"/><path d="M12 7v6M9 10h6"/></svg></div><div class="bb-tx"><b>${esc(titulo)}</b><span>${esc(sub)}</span></div><div class="bb-go">Ver ›</div>`;
  el.classList.add('show');
  el.onclick = () => { el.classList.remove('show'); };
  clearTimeout(bannerT);
  bannerT = setTimeout(() => el.classList.remove('show'), 9000);
}

// Aplica ajustes compartidos del equipo (imagen de cabecera).
// Une dos listas sin duplicados (vale para textos u objetos).
function mergeList(a, b) {
  const out = Array.isArray(a) ? a.slice() : [];
  const seen = new Set(out.map((x) => JSON.stringify(x)));
  for (const x of (Array.isArray(b) ? b : [])) {
    const k = JSON.stringify(x);
    if (!seen.has(k)) { seen.add(k); out.push(x); }
  }
  return out;
}
async function aplicaConfigCompartida(c) {
  if (!c) return;
  let cambiado = false;
  // Imagen de cabecera: adopta solo si viene una (un vacío no borra la tuya).
  if (typeof c.headerImg === 'string' && c.headerImg && c.headerImg !== cfg.headerImg) { cfg.headerImg = c.headerImg; cambiado = true; }
  // Catálogos: se FUSIONAN (unión), así no se pierde lo que cada móvil tenga puesto.
  for (const k of ['unidades', 'oficiales', 'vehiculos', 'codigos', 'tipos', 'condiciones']) {
    if (c[k] === undefined) continue;
    const union = mergeList(cfg[k], c[k]);
    if (JSON.stringify(union) !== JSON.stringify(cfg[k] || [])) { cfg[k] = union; cambiado = true; }
  }
  if (cambiado) {
    await saveCfg();
    pushAjustesCompartidos();   // re-sube la unión para que el equipo converja
    const h = location.hash.replace(/^#\/?/, ''); if (h === '' || h.startsWith('ajustes')) liveRefresh();
  }
}

// Sube al equipo los catálogos compartidos de Ajustes.
function pushAjustesCompartidos() {
  try {
    sync.pushConfig({
      headerImg: cfg.headerImg, unidades: cfg.unidades, oficiales: cfg.oficiales,
      vehiculos: cfg.vehiculos, codigos: cfg.codigos, tipos: cfg.tipos, condiciones: cfg.condiciones,
    });
  } catch (e) { /* */ }
}

// Refresca la pantalla cuando llegan datos del compañero, sin molestar si estás escribiendo.
let pendingRefresh = false;
function liveRefresh() {
  const a = document.activeElement;
  if (a && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName)) { pendingRefresh = true; return; }
  route();
}
document.addEventListener('focusout', () => { if (pendingRefresh) { pendingRefresh = false; setTimeout(liveRefresh, 100); } });

window.addEventListener('hashchange', () => { pendingRefresh = false; route(); });
(async () => {
  // En Safari (no instalada) el contenido queda bajo la hora/isla: añade margen superior.
  const standalone = window.navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (!standalone) document.body.classList.add('inbrowser');
  await loadCfg();
  persist();
  if ('serviceWorker' in navigator) {
    const yaControlada = !!navigator.serviceWorker.controller;   // ¿la app ya estaba instalada?
    let swRecargado = false;
    const recargaUnaVez = () => { if (swRecargado || !yaControlada) return; swRecargado = true; location.reload(); };
    // updateViaCache:'none' -> el navegador NUNCA sirve sw.js desde su caché: así detecta la versión nueva al momento.
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      try { reg.update(); } catch (e) { /* */ }
      reg.addEventListener('updatefound', () => {
        const sw = reg.installing;
        if (!sw) return;
        sw.addEventListener('statechange', () => { if (sw.state === 'activated') recargaUnaVez(); });
      });
    }).catch(() => {});
    // Cuando el sw nuevo toma el control, recarga una sola vez (solo si ya estaba instalada) para ver la versión nueva.
    navigator.serviceWorker.addEventListener('controllerchange', recargaUnaVez);
    navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.goto) go(e.data.goto); });
  }
  route();
  if (cfg.equipo) sync.start(cfg.equipo, { onChange: liveRefresh, onConfig: aplicaConfigCompartida, onNuevoServicio: avisaNuevoServicio, yo: cfg.placa })
    .then(() => { setTimeout(pushAjustesCompartidos, 3000); })   // sube lo que ya tengas, tras fusionar lo recibido
    .catch(() => {});
})();
