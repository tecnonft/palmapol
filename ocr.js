// Lectura de documentos en el propio iPhone: OCR (Tesseract) + MRZ.
// Las imágenes nunca se guardan ni se envían a ningún sitio.
import { parse } from './vendor/mrz.js';

const base = new URL('./vendor/', import.meta.url).href;
let mrzWorkerP = null;
let textWorkerP = null;

function makeWorker() {
  return self.Tesseract.createWorker('eng', 1, {
    workerPath: base + 'worker.min.js',
    corePath: base + 'core',
    langPath: base + 'lang',
    gzip: true,
    workerBlobURL: false,
  });
}

export function mrzWorker() {
  if (!mrzWorkerP) {
    mrzWorkerP = makeWorker().then(async (w) => {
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
export function toCanvas(source, sx, sy, sw, sh, maxW = 1400) {
  const scale = Math.min(1, maxW / sw);
  const c = document.createElement('canvas');
  c.width = Math.round(sw * scale);
  c.height = Math.round(sh * scale);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(source, sx, sy, sw, sh, 0, 0, c.width, c.height);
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
export function findMrz(text, strict = true) {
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
      if (keyFieldsValid(r)) best = best || { result: r, lines: fixed, confident: true };
      else if (!strict) best = best || { result: r, lines: fixed, confident: false };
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
function nombreDesdeLinea(raw) {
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
  if (code.startsWith('P')) tipoDoc = 'Pasaporte';
  if (estado === 'ESP' && found.lines[0].length === 30) {
    tipoDoc = code.startsWith('ID') ? 'DNI' : 'NIE/TIE';
    if (/^[XYZ0-9]\d{7}[A-Z]$/.test(optional)) numDoc = optional;
  }
  return {
    origen: 'mrz',
    confianza: found.confident ? 'alta' : 'baja',
    nombre: [nombreLimpio(f.firstName), nombreLimpio(f.lastName)].filter(Boolean).join(' '),
    tipoDoc,
    numDoc,
    paisEmisor: paisNombre(estado),
    nacionalidad: paisNombre(f.nationality),
    fechaNac: fecha(f.birthDate, false),
    sexo: f.sex === 'female' ? 'M' : f.sex === 'male' ? 'H' : '',
    caducidad: fecha(f.expirationDate, true),
  };
}

// Busca el domicilio en el texto del reverso del DNI (campo "DOMICILIO").
export function findDomicilio(text) {
  const t = text.replace(/\r/g, '');
  const m = t.match(/DOMICILI[O0][^\n]*\n?([\s\S]{0,160})/i);
  if (!m) return '';
  const stop = /(LUGAR DE NACIMIENTO|LUGAR DE NAC|HIJO|EQUIPO|IDESP|<<)/i;
  const lines = m[1].split('\n').map((l) => l.trim()).filter(Boolean);
  const out = [];
  for (const l of lines) {
    if (stop.test(l)) break;
    if (/[A-Za-zÁÉÍÓÚÑ]{3,}/.test(l)) out.push(l);
    if (out.length >= 3) break;
  }
  return out.join(', ').replace(/\s+/g, ' ').trim();
}
