// El motor: PDF.js para leer y dibujar, pdf-lib para modificar y AutoScript para hablar con AutoFirma.
// Todo se carga desde /vendor, nunca desde otro servidor.

const RAIZ = new URL('../', import.meta.url);

export class ErrorRubrica extends Error {
  constructor(tipo, mensaje, causa) {
    super(mensaje);
    this.name = 'ErrorRubrica';
    this.tipo = tipo;
    this.causa = causa;
  }
}

export const TEXTO_PROTEGIDO = 'Este PDF está protegido con contraseña o con permisos, así que Rúbrica puede mostrarlo pero no modificarlo. Ábrelo en tu lector habitual, elige Imprimir y luego Guardar como PDF: tendrás una copia sin protección con la que trabajar.';

let promesaMotor = null;
let trabajador = null;
let pdfjs = null;
const scripts = new Map();

function cargarScript(ruta) {
  if (!scripts.has(ruta)) {
    scripts.set(ruta, new Promise((resolver, rechazar) => {
      const s = document.createElement('script');
      s.src = new URL(ruta, RAIZ).href;
      s.async = true;
      s.onload = () => resolver();
      s.onerror = () => { scripts.delete(ruta); rechazar(new ErrorRubrica('motor', `No se ha podido cargar ${ruta}. Recarga la página.`)); };
      document.head.append(s);
    }));
  }
  return scripts.get(ruta);
}

/** Carga PDF.js, su trabajador y pdf-lib. Se llama en cuanto la página queda libre, para que todo funcione sin conexión. */
export function cargarMotor() {
  if (!promesaMotor) {
    promesaMotor = (async () => {
      const [lib] = await Promise.all([
        import(new URL('vendor/pdf.min.mjs', RAIZ).href),
        cargarScript('vendor/pdf-lib.min.js'),
      ]);
      pdfjs = lib;
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', RAIZ).href;
      // Un solo trabajador para todos los documentos de la sesión.
      trabajador = new pdfjs.PDFWorker({ name: 'rubrica' });
      await trabajador.promise;
      return { pdfjs, PDFLib: window.PDFLib };
    })();
    promesaMotor.catch(() => { promesaMotor = null; });
  }
  return promesaMotor;
}

export const cargarAutoScript = () => cargarScript('vendor/autoscript.js').then(() => window.AutoScript);
export const motorListo = () => Boolean(pdfjs && window.PDFLib);

/** Libera un documento de PDF.js. En la versión 6 el documento ya no tiene destroy(): se cierra su tarea de carga.
 *  El trabajador es compartido y sigue vivo para los demás documentos. */
export function cerrarPdf(pdf) {
  if (!pdf) return;
  try {
    const tarea = pdf.loadingTask;
    const fin = typeof tarea?.destroy === 'function' ? tarea.destroy() : pdf.destroy?.();
    fin?.catch?.(() => {});
  } catch { /* ya estaba cerrado */ }
}

/* ---------------------------------------------------------- tipos de archivo */

function latin1(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
  return s;
}

export function tipoDeArchivo(bytes) {
  const cabecera = latin1(bytes.subarray(0, 1024));
  if (cabecera.includes('%PDF-')) return 'pdf';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e) return 'imagen';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'imagen';
  if (cabecera.startsWith('GIF8') || cabecera.slice(8, 12) === 'WEBP') return 'imagen';
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return 'ofimatica';
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) return 'ofimatica';
  if (!bytes.length) return 'vacio';
  return 'desconocido';
}

export function textoNoPdf(tipo, nombre) {
  const quien = nombre ? `«${nombre}»` : 'Este archivo';
  if (tipo === 'imagen') return `${quien} es una imagen, no un PDF. Si es tu firma escaneada, súbela en Rubricar, en «Subir una imagen».`;
  if (tipo === 'ofimatica') return `${quien} parece un documento de Word, Excel o LibreOffice. Guárdalo como PDF desde ese programa (Archivo, Exportar como PDF) y ábrelo aquí.`;
  if (tipo === 'vacio') return `${quien} está vacío: tiene 0 bytes. Vuelve a descargarlo o a guardarlo.`;
  return `${quien} no es un PDF, o está tan dañado que no se reconoce. Comprueba que lo descargaste entero.`;
}

/** Cuenta diccionarios de firma con certificado: cada uno lleva su /ByteRange. */
export function contarFirmasCert(bytes) {
  const patron = [0x2f, 0x42, 0x79, 0x74, 0x65, 0x52, 0x61, 0x6e, 0x67, 0x65];
  let n = 0;
  const fin = bytes.length - patron.length;
  for (let i = 0; i <= fin; i += 1) {
    if (bytes[i] !== 0x2f || bytes[i + 1] !== 0x42) continue;
    let igual = true;
    for (let j = 2; j < patron.length; j += 1) if (bytes[i + j] !== patron[j]) { igual = false; break; }
    if (igual) { n += 1; i += patron.length - 1; }
  }
  return n;
}

export function contieneTexto(bytes, texto) {
  const p = [...texto].map((c) => c.charCodeAt(0));
  const fin = bytes.length - p.length;
  for (let i = 0; i <= fin; i += 1) {
    if (bytes[i] !== p[0]) continue;
    let igual = true;
    for (let j = 1; j < p.length; j += 1) if (bytes[i + j] !== p[j]) { igual = false; break; }
    if (igual) return true;
  }
  return false;
}

/* ---------------------------------------------------------- abrir y dibujar con PDF.js */

export async function abrirPdf(bytes, { pedirContrasena } = {}) {
  const { pdfjs: lib } = await cargarMotor();
  const tarea = lib.getDocument({
    data: bytes.slice(),
    worker: trabajador,
    isEvalSupported: false,
    useSystemFonts: true,
    enableXfa: false,
  });
  let contrasena = null;
  let cancelado = false;
  tarea.onPassword = async (actualizar, motivo) => {
    if (!pedirContrasena) { cancelado = true; tarea.destroy(); return; }
    const incorrecta = motivo === lib.PasswordResponses.INCORRECT_PASSWORD;
    const c = await pedirContrasena(incorrecta);
    if (c === null || c === undefined) { cancelado = true; tarea.destroy(); return; }
    contrasena = c;
    actualizar(c);
  };
  try {
    const pdf = await tarea.promise;
    return { pdf, contrasena };
  } catch (e) {
    if (cancelado) throw new ErrorRubrica(pedirContrasena ? 'cancelado' : 'contrasena', 'Este PDF pide una contraseña para abrirse.', e);
    throw traducirError(e);
  }
}

export function traducirError(e) {
  if (e instanceof ErrorRubrica) return e;
  const nombre = e?.name || '';
  const msj = String(e?.message || '');
  if (nombre === 'PasswordException') return new ErrorRubrica('contrasena', 'Este PDF pide una contraseña para abrirse.', e);
  if (nombre === 'InvalidPDFException' || /Invalid PDF|corrupt|bad XRef|FormatError/i.test(msj)) {
    return new ErrorRubrica('danado', 'Este PDF está dañado o incompleto y no se puede leer. Si lo descargaste, vuelve a descargarlo y prueba otra vez.', e);
  }
  if (nombre === 'EncryptedPDFError' || /is encrypted/i.test(msj)) return new ErrorRubrica('protegido', TEXTO_PROTEGIDO, e);
  if (nombre === 'RangeError' || /allocation failed|out of memory/i.test(msj)) {
    return new ErrorRubrica('memoria', 'Este navegador se ha quedado sin memoria con un archivo tan grande. Cierra otras pestañas o divide el PDF en partes.', e);
  }
  return new ErrorRubrica('desconocido', 'No he podido leer este PDF. Prueba a guardarlo de nuevo desde tu lector y vuelve a abrirlo.', e);
}

const PIXELES_MAX = 16_000_000;

/** Dibuja una página ajustada a un ancho en píxeles CSS. Devuelve null si se canceló. */
export async function pintarPagina(pdf, numero, lienzo, anchoCss, { senal, maxAlto } = {}) {
  const pagina = await pdf.getPage(numero);
  if (senal?.aborted) return null;
  const base = pagina.getViewport({ scale: 1 });
  let escala = anchoCss / base.width;
  if (maxAlto && base.height * escala > maxAlto) escala = maxAlto / base.height;
  const vp = pagina.getViewport({ scale: escala });
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (vp.width * vp.height * dpr * dpr > PIXELES_MAX) dpr = Math.sqrt(PIXELES_MAX / (vp.width * vp.height));
  lienzo.width = Math.max(1, Math.floor(vp.width * dpr));
  lienzo.height = Math.max(1, Math.floor(vp.height * dpr));
  lienzo.style.width = `${Math.floor(vp.width)}px`;
  lienzo.style.height = `${Math.floor(vp.height)}px`;
  const ctx = lienzo.getContext('2d', { alpha: false });
  const tarea = pagina.render({
    canvasContext: ctx,
    viewport: vp,
    transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
  });
  const cancelar = () => tarea.cancel();
  senal?.addEventListener('abort', cancelar, { once: true });
  try {
    await tarea.promise;
  } catch (e) {
    if (e?.name === 'RenderingCancelledException' || senal?.aborted) return null;
    throw e;
  } finally {
    senal?.removeEventListener('abort', cancelar);
  }
  return { pagina, vp, base };
}

/* ---------------------------------------------------------- modificar con pdf-lib */

export async function cargarEditable(bytes) {
  const { PDFLib } = await cargarMotor();
  try {
    return await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    const err = traducirError(e);
    if (err.tipo === 'desconocido') {
      throw new ErrorRubrica('estructura', 'Este PDF tiene una estructura interna que no puedo modificar sin estropearlo. Prueba a guardarlo otra vez como PDF desde tu lector (Imprimir, Guardar como PDF) y vuelve a intentarlo.', e);
    }
    throw err;
  }
}

export async function guardar(docLib) {
  return docLib.save({ useObjectStreams: true });
}

export function copiarDatos(origen, destino) {
  const pares = [
    ['getTitle', 'setTitle'], ['getAuthor', 'setAuthor'], ['getSubject', 'setSubject'],
    ['getCreator', 'setCreator'], ['getProducer', 'setProducer'],
  ];
  for (const [leer, escribir] of pares) {
    try { const v = origen[leer](); if (v) destino[escribir](v); } catch { /* sin datos */ }
  }
  try {
    const k = origen.getKeywords();
    if (k) destino.setKeywords(k.split(/\s*[,;]\s*/).filter(Boolean));
  } catch { /* sin palabras clave */ }
}

/* ---------------------------------------------------------- geometría de página */

export const normRot = (a) => ((Math.round((Number(a) || 0) / 90) * 90) % 360 + 360) % 360;

function geometria({ x0, y0, W, H, R }) {
  const giro = R === 90 || R === 270;
  return { x0, y0, W, H, R, Wd: giro ? H : W, Hd: giro ? W : H };
}

/** Geometría de una página de pdf-lib: caja visible y giro. */
export function geometriaLib(pagina) {
  const caja = pagina.getCropBox();
  return geometria({ x0: caja.x, y0: caja.y, W: caja.width, H: caja.height, R: normRot(pagina.getRotation().angle) });
}

/** Geometría de una página de PDF.js. */
export function geometriaVista(pagina) {
  const [a, b, c, d] = pagina.view;
  return geometria({ x0: Math.min(a, c), y0: Math.min(b, d), W: Math.abs(c - a), H: Math.abs(d - b), R: normRot(pagina.rotate) });
}

/**
 * Pasa un punto de la página tal como se ve (origen abajo a la izquierda, ya girada)
 * al espacio de la página sin girar, que es el que usan pdf-lib y AutoFirma.
 * /Rotate gira la página en el sentido de las agujas del reloj al mostrarla.
 */
export function aPagina(g, dx, dy) {
  switch (g.R) {
    case 90: return { x: g.x0 + g.W - dy, y: g.y0 + dx };
    case 180: return { x: g.x0 + g.W - dx, y: g.y0 + g.H - dy };
    case 270: return { x: g.x0 + dy, y: g.y0 + g.H - dx };
    default: return { x: g.x0 + dx, y: g.y0 + dy };
  }
}

/** Rectángulo visible en fracciones (x, y desde arriba, ancho, alto) a rectángulo en puntos sin girar. */
export function rectAPagina(g, { x, y, ancho, alto }) {
  const izq = x * g.Wd;
  const sup = y * g.Hd;
  const w = ancho * g.Wd;
  const hgt = alto * g.Hd;
  const a = aPagina(g, izq, g.Hd - sup - hgt);
  const b = aPagina(g, izq + w, g.Hd - sup);
  return {
    x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y),
    x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y),
  };
}
