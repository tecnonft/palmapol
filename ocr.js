// Lectura de documentos en el propio iPhone: OCR (Tesseract) + MRZ.
// Las imágenes nunca se guardan ni se envían a ningún sitio.
import { parse } from './vendor/mrz.js';

const base = new URL('./vendor/', import.meta.url).href;
let mrzWorkerP = null;
let textWorkerP = null;

function makeWorker(lang = 'eng') {
  return self.Tesseract.createWorker(lang, 1, {
    workerPath: base + 'worker.min.js',
    corePath: base + 'core',
    langPath: base + 'lang',
    gzip: true,
    workerBlobURL: false,
  });
}

export function mrzWorker() {
  if (!mrzWorkerP) {
    // Modelo entrenado para la letra OCR-B de la MRZ (DoubangoTelecom, BSD-3).
    mrzWorkerP = makeWorker('mrz').then(async (w) => {
      await w.setParameters({
        tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<',
        tessedit_pageseg_mode: '6',
      });
      return w;
    });
  }
  return mrzWorkerP;
}

function textWorker() {
  if (!textWorkerP) {
    textWorkerP = makeWorker().then(async (w) => {
      await w.setParameters({ tessedit_pageseg_mode: '3' });
      return w;
    });
  }
  return textWorkerP;
}

// Precarga en segundo plano para que el primer escaneo sea rápido.
export function warmUp() { mrzWorker().catch(() => {}); }

// Convierte una zona de imagen a gris con contraste alto (mejora la MRZ).
export function toCanvas(source, sx, sy, sw, sh, maxW = 1400, minW = 1000, plain = false) {
  const scale = sw < minW ? minW / sw : Math.min(1, maxW / sw);
  const c = document.createElement('canvas');
  c.width = Math.round(sw * scale);
  c.height = Math.round(sh * scale);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(source, sx, sy, sw, sh, 0, 0, c.width, c.height);
  if (plain) return c; // sin realce: mejor para texto impreso normal (domicilio)
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  let min = 255, max = 0;
  for (let i = 0; i < d.length; i += 4) {
    const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const range = Math.max(1, max - min);
  for (let i = 0; i < d.length; i += 4) {
    const v = ((d[i] - min) / range) * 255;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  g.putImageData(img, 0, 0);
  return c;
}

// ---------- MRZ ----------
const FORMATS = [
  { len: 30, lines: 3 }, // TD1: DNI, NIE/TIE, carnés de identidad
  { len: 44, lines: 2 }, // TD3: pasaportes
  { len: 36, lines: 2 }, // TD2
];

function cleanLines(text) {
  return text
    .toUpperCase()
    .split('\n')
    .map((l) => l.replace(/[«‹(\[{]/g, '<').replace(/\s+/g, '').replace(/[^A-Z0-9<]/g, ''))
    .filter((l) => l.length >= 26 && (l.match(/</g) || []).length >= 1);
}

function fit(line, len) {
  if (line.length > len) return line.slice(0, len);
  return line + '<'.repeat(len - line.length);
}

function keyFieldsValid(result) {
  const need = ['documentNumber', 'documentNumberCheckDigit', 'birthDate', 'birthDateCheckDigit', 'expirationDate', 'expirationDateCheckDigit'];
  const det = result.details || [];
  return need.every((f) => {
    const d = det.find((x) => x.field === f);
    return !d || d.valid;
  });
}

// Busca una MRZ válida en el texto del OCR. strict=true exige dígitos de control correctos.
export function findMrz(text) {
  const lines = cleanLines(text);
  let best = null;
  for (const f of FORMATS) {
    for (let i = 0; i + f.lines <= lines.length; i++) {
      const group = lines.slice(i, i + f.lines);
      if (!group.every((l) => Math.abs(l.length - f.len) <= 3)) continue;
      const fixed = group.map((l) => fit(l, f.len));
      let r;
      try { r = parse(fixed, { autocorrect: true }); } catch (e) { continue; }
      if (r.valid) return { result: r, lines: fixed, confident: true };
      // Sin validez total, pero con nº documento + fechas y sus dígitos de control correctos: fiable.
      if (keyFieldsValid(r)) best = best || { result: r, lines: fixed, confident: false };
    }
  }
  return best;
}

export async function readMrzFrom(canvas) {
  const w = await mrzWorker();
  const { data } = await w.recognize(canvas);
  return data.text || '';
}

export async function readTextFrom(canvas) {
  const w = await textWorker();
  const { data } = await w.recognize(canvas);
  return data.text || '';
}

// ---------- Conversión a ficha ----------
const PAISES = {
  ESP: 'España', D: 'Alemania', DEU: 'Alemania', GBR: 'Reino Unido', FRA: 'Francia', ITA: 'Italia', PRT: 'Portugal',
  NLD: 'Países Bajos', BEL: 'Bélgica', CHE: 'Suiza', AUT: 'Austria', IRL: 'Irlanda', SWE: 'Suecia', NOR: 'Noruega',
  DNK: 'Dinamarca', FIN: 'Finlandia', POL: 'Polonia', ROU: 'Rumanía', BGR: 'Bulgaria', HUN: 'Hungría', CZE: 'Chequia',
  SVK: 'Eslovaquia', GRC: 'Grecia', HRV: 'Croacia', SVN: 'Eslovenia', LTU: 'Lituania', LVA: 'Letonia', EST: 'Estonia',
  UKR: 'Ucrania', RUS: 'Rusia', GEO: 'Georgia', ALB: 'Albania', SRB: 'Serbia', MAR: 'Marruecos', DZA: 'Argelia',
  TUN: 'Túnez', SEN: 'Senegal', NGA: 'Nigeria', GHA: 'Ghana', GMB: 'Gambia', MLI: 'Malí', GIN: 'Guinea',
  COL: 'Colombia', ARG: 'Argentina', VEN: 'Venezuela', ECU: 'Ecuador', PER: 'Perú', BOL: 'Bolivia', CHL: 'Chile',
  URY: 'Uruguay', PRY: 'Paraguay', BRA: 'Brasil', MEX: 'México', CUB: 'Cuba', DOM: 'República Dominicana',
  HND: 'Honduras', NIC: 'Nicaragua', SLV: 'El Salvador', GTM: 'Guatemala', USA: 'Estados Unidos', CAN: 'Canadá',
  CHN: 'China', IND: 'India', PAK: 'Pakistán', BGD: 'Bangladés', PHL: 'Filipinas', JPN: 'Japón', KOR: 'Corea del Sur',
  TUR: 'Turquía', ISR: 'Israel', AUS: 'Australia', NZL: 'Nueva Zelanda', LUX: 'Luxemburgo', MDA: 'Moldavia',
};
export const paisNombre = (c) => (c ? (PAISES[c.replace(/</g, '')] || c.replace(/</g, '')) : '');

function fecha(yymmdd, futuro) {
  if (!yymmdd || !/^\d{6}$/.test(yymmdd)) return '';
  const yy = +yymmdd.slice(0, 2), mm = yymmdd.slice(2, 4), dd = yymmdd.slice(4, 6);
  const now = new Date().getFullYear() % 100;
  const year = futuro ? 2000 + yy : (yy > now ? 1900 + yy : 2000 + yy);
  return `${dd}/${mm}/${year}`;
}

const nombreLimpio = (s) => (s || '').replace(/</g, ' ').replace(/\s+/g, ' ').trim();

// Nombre desde la línea MRZ: APELLIDOS<<NOMBRE<<<... (lo que va tras '<<' de relleno se ignora).
const DIG2LET = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 8: 'B', 6: 'G' };
function nombreDesdeLinea(raw) {
  raw = raw.replace(/[0125869]/g, (d) => DIG2LET[d] || d);
  const parts = raw.split('<<').filter((x, i) => i < 2);
  const ap = (parts[0] || '').replace(/</g, ' ').trim();
  const no = (parts[1] || '').replace(/</g, ' ').trim();
  return { lastName: ap, firstName: no };
}

export function mrzToFicha(found) {
  const f = { ...found.result.fields };
  const nameRaw = found.lines.length === 3 ? found.lines[2] : found.lines[0].slice(5);
  const nm = nombreDesdeLinea(nameRaw);
  if (nm.lastName) { f.lastName = nm.lastName; f.firstName = nm.firstName; }
  const code = (f.documentCode || '').replace(/</g, '');
  const estado = (f.issuingState || '').replace(/</g, '');
  const optional = (f.optional1 || '').replace(/</g, '');
  let tipoDoc = 'Documento de identidad';
  let numDoc = (f.documentNumber || '').replace(/</g, '');
  let numSoporte = '';
  if (code.startsWith('P')) tipoDoc = 'Pasaporte';
  if (estado === 'ESP' && found.lines[0].length === 30) {
    // En el DNI español: documentNumber = nº de SOPORTE; optional1 = nº de DNI (NIF). Queremos el DNI.
    tipoDoc = code.startsWith('ID') ? 'DNI' : 'NIE/TIE';
    numSoporte = numDoc;
    numDoc = optional || numDoc; // el DNI va en optional1, aunque el OCR lo deje imperfecto
  }
  return {
    origen: 'mrz',
    confianza: found.confident ? 'alta' : 'baja',
    nombre: [nombreLimpio(f.firstName), nombreLimpio(f.lastName)].filter(Boolean).join(' '),
    tipoDoc,
    numDoc,
    numSoporte,
    paisEmisor: paisNombre(estado),
    nacionalidad: paisNombre(f.nationality),
    fechaNac: fecha(f.birthDate, false),
    sexo: f.sex === 'female' ? 'M' : f.sex === 'male' ? 'H' : '',
    caducidad: fecha(f.expirationDate, true),
  };
}

// Busca el domicilio en el texto del reverso del DNI (campo "DOMICILIO"/"DOMICILI").
export function findDomicilio(text) {
  const t = text.replace(/\r/g, '').toUpperCase();
  const stop = /(LUGAR DE NAC|LUGAR NAC|HIJO DE|HIJA DE|EQUIPO|IDESP|<<|NACIMIENTO|SOPORTE|VALIDEZ|FIRMA|SEXO|NACIONALID)/;
  const limpia = (arr) => arr.join(', ').replace(/\s+/g, ' ').replace(/,\s*,/g, ',').replace(/^[,\s]+|[,\s]+$/g, '').trim();
  // 1) Por etiqueta DOMICILIO / DOMICILI (admite errores de OCR).
  const idx = t.search(/DOMICIL/);
  if (idx >= 0) {
    const rest = t.slice(idx).split('\n').map((x) => x.trim()).filter(Boolean);
    const out = [];
    for (let k = 0; k < rest.length; k++) {
      const l = rest[k];
      if (/DOMICIL/.test(l)) continue; // salta la línea de la etiqueta (DOMICILIO / DOMICILI)
      if (stop.test(l)) break;
      // La dirección empieza por calle/tipo de vía o por "C."; luego ciudad y provincia.
      if (/[A-ZÁÉÍÓÚÑ]{3,}/.test(l)) out.push(l.replace(/\s+/g, ' '));
      if (out.length >= 3) break;
    }
    const r = limpia(out);
    if (r.length >= 5) return r;
  }
  // 2) Sin etiqueta: ancla en el código postal (5 cifras) y coge esa línea y la anterior.
  const lines = t.split('\n').map((x) => x.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    const cp = lines[i].match(/\b(\d{5})\b/);
    if (cp && !stop.test(lines[i])) {
      const prev = lines[i - 1] && /[A-ZÁÉÍÓÚÑ]{3,}/.test(lines[i - 1]) && !stop.test(lines[i - 1]) ? lines[i - 1] : '';
      const r = limpia([prev, lines[i]]);
      if (r.length >= 5) return r;
    }
  }
  return '';
}

// ---------- Documentos sin MRZ: anverso del DNI, permisos de conducir, tarjetas, etc. ----------
const MESES = { ENE: '01', FEB: '02', MAR: '03', ABR: '04', MAY: '05', JUN: '06', JUL: '07', AGO: '08', SEP: '09', SET: '09', OCT: '10', NOV: '11', DIC: '12',
  JAN: '01', FEV: '02', AVR: '04', MAI: '05', JUIN: '06', JUIL: '07', AOU: '08', DEC: '12' };
function fechasEn(text) {
  const out = [];
  const re = /\b(\d{2})[ .\/-]*(\d{2}|[A-Z]{3,4})[ .\/-]*(\d{4})\b/g;
  let m;
  while ((m = re.exec(text))) {
    const mm = /^\d+$/.test(m[2]) ? m[2] : MESES[m[2]];
    if (mm && +mm >= 1 && +mm <= 12 && +m[1] >= 1 && +m[1] <= 31) out.push({ d: `${m[1]}/${mm}/${m[3]}`, y: +m[3] });
  }
  return out;
}
const LETRAS_DNI = 'TRWAGMYFPDXBNJZSQVHLCKE';
function dniValido(n) {
  const m = n.match(/^([XYZ]?)(\d{7,8})([A-Z])$/);
  if (!m) return false;
  const num = +((m[1] ? 'XYZ'.indexOf(m[1]) : '') + m[2]);
  return LETRAS_DNI[num % 23] === m[3];
}
const esNombre = (l) => /^[A-ZÁÉÍÓÚÑÜÇ'’ -]{2,}$/.test((l || '').trim()) &&
  !/NOMBRE|SEXO|NACIONAL|FECHA|APELLIDO|DOCUMENTO|VÁLIDO|VALIDO|SURNAME|GIVEN|VORNAME|PERMIS|PERMISO|CONDUC|TARJETA|SANITAR|SALUT|REINO|ESPAÑA|IDENTID|NUM|SOPORTE|DOMICIL|LUGAR/.test(l || '');
function tras(lines, re, maxLines = 2) {
  const i = lines.findIndex((l) => re.test(l));
  if (i < 0) return '';
  const same = lines[i].replace(re, '').replace(/^[^A-ZÁÉÍÓÚÑ]+/, '').trim();
  if (same.length >= 2 && esNombre(same)) return same;
  const out = [];
  for (let j = i + 1; j <= i + maxLines && esNombre(lines[j]); j++) out.push(lines[j].trim());
  return out.join(' ');
}
// Campos numerados del permiso de conducir UE (igual en España y Alemania): 1 apellidos, 2 nombre, 5 número.
function campoNumerado(lines, num) {
  for (const l of lines) {
    const m = l.match(new RegExp('^' + num + '[.º°)]?\\s+(.+)$'));
    if (m && m[1].trim().length >= 2) return m[1].trim();
  }
  return '';
}
const limpiaNombre = (s) => (s || '').replace(/[0-9]+/g, '').replace(/\s+/g, ' ').trim();

// ---------- Hoja de denuncia (Policía Nacional / comisaría): texto en prosa ----------
// Ej. (datos inventados): "...con domicilio en Calle Ejemplo, Nº 10, de Palma De Mallorca, teléfono 600000000.
//       ...TARJETA DE IDENTIDAD DE EXTRANJERO (ESPAÑOLA), nación Marruecos, número X1234567L,
//       expedido a nombre de Juan Ejemplo Pérez, con fecha de nacimiento 01-01-2000, ... número de soporte A00000000."
export function esDenuncia(text) {
  return /RELACI[OÓ]N DE OBJETOS|L\s*\.?\s*E\s*\.?\s*CRIM|MANIFIESTA|DENUNCIA LOS HECHOS|CONSTE Y CERTIFICO|RESPONSABILIDAD PENAL/i.test(text || '');
}
const tit = (s) => (s || '').toLowerCase().replace(/\s+/g, ' ').trim()
  .replace(/(^|[\s.])([a-záéíóúñüç])/g, (_, a, b) => a + b.toUpperCase());
export function parseDenuncia(text) {
  const raw = (text || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ');
  const flat = raw.replace(/\n/g, ' ');            // una sola línea: la prosa cruza saltos
  const out = { origen: 'denuncia', confianza: 'media', tipoDoc: 'Otro' };
  const m = (re) => { const x = flat.match(re); return x ? x[1] : ''; };

  // Nombre: "expedido a nombre de <Nombre Apellidos>"; si no, el nombre junto al número de documento.
  let nombre = m(/expedid[oa] a nombre de\s+(.+?)\s*(?:,|\bcon\b|\bnacido\b|\bde nacionalidad\b)/i);
  if (nombre) out.nombre = tit(nombre.replace(/\s{2,}/g, ' '));

  // Documento: "número X1234567L" (NIE/TIE o DNI). Excluye el número de soporte.
  const sinSoporte = flat.replace(/n[uú]mero de soporte\s+[A-Z0-9]+/ig, ' ');
  const docs = (sinSoporte.match(/\b[XYZ]?\d{7,8}\s?[A-Z]\b/g) || []).map((x) => x.replace(/\s/g, ''));
  const doc = docs.find((d) => /^[XYZ]/.test(d)) || docs.find(dniValido) || docs[0];
  if (doc) { out.numDoc = doc; out.tipoDoc = /^[XYZ]/.test(doc) ? 'NIE/TIE' : 'DNI'; }
  if (/TARJETA DE IDENTIDAD DE EXTRANJERO|TARJETA DE EXTRANJER|\bT\.?I\.?E\.?\b/i.test(flat)) out.tipoDoc = 'NIE/TIE';
  else if (/PASAPORTE|PASSPORT/i.test(flat) && out.tipoDoc === 'Otro') out.tipoDoc = 'Pasaporte';

  // Número de soporte (útil para el informe): visible en observaciones.
  const sop = m(/n[uú]mero de soporte\s+([A-Z0-9]{6,})/i);
  if (sop) { out.soporte = sop.toUpperCase(); out.observaciones = `Nº soporte: ${out.soporte}`; }

  // Nacionalidad: "país de nacionalidad X", "nación X" o "nacionalidad X".
  let nac = m(/pa[ií]s de nacionalidad\s+([A-Za-zÁÉÍÓÚÑ ]+?)(?:,|\.|\bnacid|\bn[uú]mero|$)/i)
         || m(/\bnaci[oó]n\s+([A-Za-zÁÉÍÓÚÑ ]+?)(?:,|\.|\bn[uú]mero|$)/i)
         || m(/nacionalidad\s+([A-Za-zÁÉÍÓÚÑ ]+?)(?:,|\.|\bnacid|$)/i);
  if (nac) out.nacionalidad = tit(nac);

  // Fecha de nacimiento: etiqueta explícita (no la de expedición ni caducidad).
  const fn = flat.match(/fecha de nacimiento[:\s]*?(\d{2})[ .\/-]+(\d{2})[ .\/-]+(\d{4})/i);
  if (fn) out.fechaNac = `${fn[1]}/${fn[2]}/${fn[3]}`;

  // Domicilio: "con domicilio en <...>" hasta "teléfono"/punto. Es el del denunciante, NO el lugar de los hechos.
  let dom = m(/con domicilio en\s+(.+?)(?:,?\s*tel[eé]fono|\.|$)/i);
  if (dom) {
    dom = dom.replace(/\s*\(illes balears\)/ig, '').replace(/\bN[ºo°]\b/g, 'Nº').replace(/\s{2,}/g, ' ').trim();
    out.domicilio = tit(dom); out.domicilioOCR = true;
  }

  // Teléfono: "teléfono 600000000".
  const tel = m(/tel[eé]fono[:\s]*(\+?\d[\d ]{6,})/i);
  if (tel) out.telefono = tel.replace(/\s/g, '');

  return out;
}

// Interpreta cualquier documento legible sin MRZ. Devuelve lo que encuentre, siempre con confianza baja.
export function parseFront(text) {
  if (esDenuncia(text)) {
    const d = parseDenuncia(text);
    if (d.numDoc || d.nombre || d.domicilio || d.telefono) return d;
  }
  const T = text.toUpperCase().replace(/[|]/g, 'I');
  const lines = T.split('\n').map((l) => l.trim()).filter(Boolean);
  const out = { origen: 'ocr', confianza: 'baja' };

  const esPermiso = /PERMISO DE CONDUC|DRIVING LICEN|F[UÜ]HRERSCHEIN|PERMIS DE CONDUIRE|CONDUCCI[OÓ]N/.test(T);
  const esSanitaria = /TARJETA SANITAR|SEGURIDAD SOCIAL|IB-?SALUT|SERVEI DE SALUT|SNS|SISTEMA NACIONAL DE SALUD/.test(T);

  // Número de documento
  const cand = (T.replace(/\s/g, ' ').match(/\b[XYZ0-9]?\d{7}[ -]?[A-Z]\b/g) || []).map((x) => x.replace(/[ -]/g, ''));
  const dni = cand.find(dniValido) || cand[0];
  if (dni) { out.numDoc = dni; out.tipoDoc = /^[XYZ]/.test(dni) ? 'NIE/TIE' : 'DNI'; }

  // Nombre: etiquetas ES/EN/DE/FR, o campos numerados del permiso.
  let ap = tras(lines, /APELLIDOS|SURNAME|COGNOMS|\bNAME\b|\bNOM\b/);
  let no = tras(lines, /NOMBRE|GIVEN NAME|VORNAME|PR[EÉ]NOM/);
  if (esPermiso) {
    ap = campoNumerado(lines, 1) || ap;
    no = campoNumerado(lines, 2) || no;
    out.tipoDoc = 'Permiso de conducir';
    const n5 = campoNumerado(lines, 5);
    if (n5) out.numDoc = n5.replace(/\s/g, '');
  }
  if (esSanitaria) out.tipoDoc = out.tipoDoc && out.tipoDoc !== 'DNI' ? out.tipoDoc : 'Tarjeta sanitaria';
  let nombre = limpiaNombre([no, ap].filter(Boolean).join(' '));
  // Último recurso: la línea en mayúsculas más larga que parezca un nombre.
  if (!nombre) {
    const malas = /PALMA|MALLORCA|BALEARS|ESPAÑA|ESPANA|NACIMIENTO|NAIXEMENT|NACIONALI|DOMICIL|LUGAR|LLOC|PROVINCIA|MADRID|BARCELONA|\bDE\b|\bFILL|\bHIJO|\bHIJA|VALID|SOPORTE|REINO|EQUIP/;
    const cands = lines.filter((l) => esNombre(l) && !malas.test(l) && l.split(' ').length <= 5).sort((a, b) => b.length - a.length);
    // Si parece el reverso del DNI (hay domicilio) no inventamos nombre: irá en la MRZ.
    if (cands[0] && !out.domicilio) nombre = limpiaNombre(cands[0]);
  }
  if (nombre) out.nombre = nombre;

  // Fechas: nacimiento (la más antigua razonable) y caducidad (futura).
  const fs = fechasEn(T);
  const now = new Date().getFullYear();
  const nac = fs.filter((f) => f.y < now - 13 && f.y > now - 110).sort((a, b) => a.y - b.y)[0];
  const cad = fs.filter((f) => f.y >= now).sort((a, b) => b.y - a.y)[0];
  if (nac) out.fechaNac = nac.d;
  if (cad) out.caducidad = cad.d;

  // Domicilio del reverso del DNI (por si venimos del modo genérico sin MRZ).
  const dom = findDomicilio(text);
  if (dom) { out.domicilio = dom; out.domicilioOCR = true; if (!out.tipoDoc || out.tipoDoc === 'Otro') out.tipoDoc = 'DNI'; }
  if (/ESP\b|ESPAÑ|ESPAN/.test(T) && (out.tipoDoc === 'DNI' || !out.nacionalidad)) out.nacionalidad = out.nacionalidad || 'España';
  if (/DEUTSCH|BUNDESREP/.test(T)) out.nacionalidad = 'Alemania';
  if (/FRAN[CÇ]AIS|R[EÉ]PUBLIQUE FRAN/.test(T)) out.nacionalidad = 'Francia';
  if (!out.tipoDoc) out.tipoDoc = 'Otro';
  return out;
}
export const hayDatos = (o) => !!(o.numDoc || o.nombre || o.domicilio);
