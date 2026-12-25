// Firma PAdES (ETSI.CAdES.detached) de un PDF con la identidad de un .p12, aquí en el navegador.
// La firma se añade al final del archivo como una revisión nueva, sin cambiar ni un byte de lo que ya había,
// así que las firmas anteriores siguen valiendo. En esa revisión se reserva un hueco, se calcula el resumen
// de todo lo demás y se escribe la firma CMS en el hueco.

import {
  ErrorFirma, unir, tlv, secuencia, conjunto, conjuntoOrdenado, cadenaOctetos, nulo, explicito, enteroSinSigno, oidDer, aHex, leer, hijos, valor,
} from './asn1.js';

const OID = {
  data: '1.2.840.113549.1.7.1',
  signedData: '1.2.840.113549.1.7.2',
  contentType: '1.2.840.113549.1.9.3',
  messageDigest: '1.2.840.113549.1.9.4',
  signingCertificateV2: '1.2.840.113549.1.9.16.2.47',
  rsa: '1.2.840.113549.1.1.1',
};
const OID_RESUMEN = { 'SHA-256': '2.16.840.1.101.3.4.2.1', 'SHA-384': '2.16.840.1.101.3.4.2.2', 'SHA-512': '2.16.840.1.101.3.4.2.3' };
const OID_ECDSA = { 'SHA-256': '1.2.840.10045.4.3.2', 'SHA-384': '1.2.840.10045.4.3.3', 'SHA-512': '1.2.840.10045.4.3.4' };
const MARCA = '**********';

const sutil = () => globalThis.crypto.subtle;
const resumir = async (hash, datos) => new Uint8Array(await sutil().digest(hash, datos));

/* ---------------------------------------------------------- textos del sello */

const dos = (n) => String(n).padStart(2, '0');
export function formatearFecha(f, patron) {
  const partes = {
    yyyy: f.getFullYear(), MM: dos(f.getMonth() + 1), dd: dos(f.getDate()), HH: dos(f.getHours()), mm: dos(f.getMinutes()), ss: dos(f.getSeconds()),
  };
  return patron.replace(/yyyy|MM|dd|HH|mm|ss/g, (t) => partes[t]);
}

/** Rellena los huecos $$...$$ del texto del sello con los datos del certificado, como hace AutoFirma. */
export function rellenarTexto(plantilla, certificado, fecha) {
  return String(plantilla || '')
    .replace(/\$\$SUBJECTCN\$\$/g, certificado.nombre)
    .replace(/\$\$ISSUERCN\$\$/g, certificado.nombreEmisor)
    .replace(/\$\$CERTSERIAL\$\$/g, certificado.serieHex)
    .replace(/\$\$SIGNDATE=([^$]*)\$\$/g, (_, patron) => formatearFecha(fecha, patron));
}

/* ---------------------------------------------------------- CMS */

async function firmarBytes(identidad, hash, datos) {
  if (identidad.tipo === 'RSA') {
    return new Uint8Array(await sutil().sign('RSASSA-PKCS1-v1_5', identidad.claves[hash], datos));
  }
  const crudo = new Uint8Array(await sutil().sign({ name: 'ECDSA', hash }, identidad.clave, datos));
  const mitad = crudo.length / 2;
  return secuencia(enteroSinSigno(crudo.subarray(0, mitad)), enteroSinSigno(crudo.subarray(mitad)));
}

export async function construirCms(identidad, hash, resumenDocumento) {
  const cert = identidad.certificado;
  const algResumen = secuencia(oidDer(OID_RESUMEN[hash]));
  const emisorSerie = secuencia(secuencia(tlv(0xa4, [cert.emisorDer])), cert.serieDer);
  const huellaCert = await resumir(hash, cert.der);
  const idCert = hash === 'SHA-256'
    ? secuencia(cadenaOctetos(huellaCert), emisorSerie)
    : secuencia(algResumen, cadenaOctetos(huellaCert), emisorSerie);
  const atributos = conjuntoOrdenado([
    secuencia(oidDer(OID.contentType), conjunto(oidDer(OID.data))),
    secuencia(oidDer(OID.messageDigest), conjunto(cadenaOctetos(resumenDocumento))),
    secuencia(oidDer(OID.signingCertificateV2), conjunto(secuencia(secuencia(idCert)))),
  ]);
  const firma = await firmarBytes(identidad, hash, atributos);
  const firmados = atributos.slice();
  firmados[0] = 0xa0; // [0] IMPLICIT en el SignerInfo; se firma como SET.
  const algFirma = identidad.tipo === 'RSA' ? secuencia(oidDer(OID.rsa), nulo()) : secuencia(oidDer(OID_ECDSA[hash]));
  const firmante = secuencia(
    enteroSinSigno(Uint8Array.of(1)),
    secuencia(cert.emisorDer, cert.serieDer),
    algResumen,
    firmados,
    algFirma,
    cadenaOctetos(firma),
  );
  const datosFirmados = secuencia(
    enteroSinSigno(Uint8Array.of(1)),
    conjunto(algResumen),
    secuencia(oidDer(OID.data)),
    tlv(0xa0, identidad.cadena.map((c) => c.der)),
    conjunto(firmante),
  );
  return secuencia(oidDer(OID.signedData), explicito(0, datosFirmados));
}

/* ---------------------------------------------------------- aspecto del sello */

function limpiar(textoLinea, juego) {
  let s = '';
  for (const c of textoLinea) {
    if (c === '\n' || juego.has(c.codePointAt(0))) s += c;
    else if (c === '\r') continue;
    else if (c === '\t') s += ' ';
    else {
      const base = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      s += [...base].every((x) => juego.has(x.codePointAt(0))) ? base : '?';
    }
  }
  return s;
}

function partirLineas(texto, fuente, tam, ancho) {
  const lineas = [];
  for (const parrafo of texto.split('\n')) {
    const sueltas = parrafo.split(/\s+/).filter(Boolean);
    if (!sueltas.length) { lineas.push(''); continue; }
    // «NOMBRE - 12345678Z»: el guion no empieza línea, va con lo que une.
    const palabras = [];
    for (let i = 0; i < sueltas.length; i += 1) {
      if (/^[-–]$/.test(sueltas[i]) && palabras.length && i + 1 < sueltas.length) {
        palabras[palabras.length - 1] += ` ${sueltas[i]} ${sueltas[i + 1]}`;
        i += 1;
      } else palabras.push(sueltas[i]);
    }
    let actual = '';
    for (const p of palabras) {
      const prueba = actual ? `${actual} ${p}` : p;
      if (!actual || fuente.widthOfTextAtSize(prueba, tam) <= ancho) { actual = prueba; continue; }
      lineas.push(actual);
      actual = p;
    }
    lineas.push(actual);
  }
  return lineas;
}

const MATRICES = { 0: [1, 0, 0, 1, 0, 0], 90: [0, 1, -1, 0, 0, 0], 180: [-1, 0, 0, -1, 0, 0], 270: [0, -1, 1, 0, 0, 0] };

async function crearAspecto(PDFLib, docLib, visible, textoSello) {
  const {
    StandardFonts, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject, beginText, endText,
    setFontAndSize, showText, setTextMatrix, setFillingRgbColor,
  } = PDFLib;
  const { x1, y1, x2, y2 } = visible.rect;
  const girada = visible.giro === 90 || visible.giro === 270;
  const w = girada ? y2 - y1 : x2 - x1;
  const hgt = girada ? x2 - x1 : y2 - y1;
  const fuente = await docLib.embedFont(StandardFonts.Helvetica);
  await fuente.embed(); // ya, y no al guardar: la revisión nueva se escribe objeto a objeto
  const juego = new Set(fuente.getCharacterSet());
  const ops = [pushGraphicsState()];
  const recursos = { Font: { F1: fuente.ref } };
  const margen = Math.min(3, w * 0.05, hgt * 0.1);
  let textoX = margen;
  if (visible.imagenPng) {
    const img = await docLib.embedPng(visible.imagenPng);
    await img.embed();
    const altoImg = hgt - margen * 2;
    const anchoImg = Math.min(altoImg * (img.width / img.height), w * 0.45);
    const altoFinal = anchoImg * (img.height / img.width);
    ops.push(pushGraphicsState(), concatTransformationMatrix(anchoImg, 0, 0, altoFinal, margen, (hgt - altoFinal) / 2), drawObject('Im1'), popGraphicsState());
    recursos.XObject = { Im1: img.ref };
    textoX = margen * 2 + anchoImg;
  }
  const anchoTexto = Math.max(10, w - textoX - margen);
  const limpio = limpiar(textoSello, juego);
  let tam = visible.tamano || 8;
  let lineas = partirLineas(limpio, fuente, tam, anchoTexto);
  while (tam > 4 && (lineas.length * tam * 1.2 > hgt - margen * 2 || lineas.some((l) => fuente.widthOfTextAtSize(l, tam) > anchoTexto))) {
    tam -= 0.5;
    lineas = partirLineas(limpio, fuente, tam, anchoTexto);
  }
  const interlineado = tam * 1.2;
  const altoBloque = lineas.length * interlineado;
  let y = (hgt + altoBloque) / 2 - tam;
  ops.push(beginText(), setFillingRgbColor(0.106, 0.118, 0.149), setFontAndSize('F1', tam));
  for (const l of lineas) {
    if (l) ops.push(setTextMatrix(1, 0, 0, 1, textoX, y), showText(fuente.encodeText(l)));
    y -= interlineado;
  }
  ops.push(endText(), popGraphicsState());
  const aspecto = docLib.context.formXObject(ops, {
    BBox: docLib.context.obj([0, 0, w, hgt]),
    Matrix: docLib.context.obj(MATRICES[visible.giro] || MATRICES[0]),
    Resources: docLib.context.obj(recursos),
  });
  return docLib.context.register(aspecto);
}

/* ---------------------------------------------------------- PDF */

const ascii = (s) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));
const latin1 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return s; };
const blanco = (b) => b === 0x20 || b === 0x0a || b === 0x0d || b === 0x09 || b === 0x0c || b === 0x00;
const finDeLinea = (b) => b === 0x0a || b === 0x0d;

function coincide(bytes, i, p) {
  for (let j = 0; j < p.length; j += 1) if (bytes[i + j] !== p[j]) return false;
  return true;
}

function buscar(bytes, patron, desde = 0) {
  const p = typeof patron === 'string' ? ascii(patron) : patron;
  for (let i = desde, fin = bytes.length - p.length; i <= fin; i += 1) if (bytes[i] === p[0] && coincide(bytes, i, p)) return i;
  return -1;
}

function buscarAtras(bytes, patron, limite = 0) {
  const p = typeof patron === 'string' ? ascii(patron) : patron;
  for (let i = bytes.length - p.length; i >= limite; i -= 1) if (bytes[i] === p[0] && coincide(bytes, i, p)) return i;
  return -1;
}

/** El diccionario que empieza en «desde», como texto: cuenta los << >> anidados y salta cadenas y comentarios. */
function leerDiccionario(bytes, desde) {
  let i = desde;
  while (i < bytes.length && blanco(bytes[i])) i += 1;
  if (bytes[i] !== 0x3c || bytes[i + 1] !== 0x3c) return null;
  const inicio = i;
  const tope = Math.min(bytes.length, inicio + 65536);
  let nivel = 0;
  while (i < tope) {
    const b = bytes[i];
    if (b === 0x3c && bytes[i + 1] === 0x3c) {
      nivel += 1;
      i += 2;
    } else if (b === 0x3e && bytes[i + 1] === 0x3e) {
      nivel -= 1;
      i += 2;
      if (!nivel) return latin1(bytes.subarray(inicio, i));
    } else if (b === 0x3c) {
      while (i < tope && bytes[i] !== 0x3e) i += 1;
      i += 1;
    } else if (b === 0x28) {
      let prof = 1;
      i += 1;
      while (i < tope && prof > 0) {
        const c = bytes[i];
        if (c === 0x5c) i += 2;
        else {
          if (c === 0x28) prof += 1;
          else if (c === 0x29) prof -= 1;
          i += 1;
        }
      }
    } else if (b === 0x25) {
      while (i < tope && !finDeLinea(bytes[i])) i += 1;
    } else i += 1;
  }
  return null;
}

/** ¿Empieza en «pos» el objeto «num gen obj»? Se toleran unos pocos blancos delante. */
function objetoEn(bytes, pos, num, gen) {
  if (!(pos > 0 && pos < bytes.length)) return false;
  let i = pos;
  while (i < bytes.length && i < pos + 4 && blanco(bytes[i])) i += 1;
  const m = /^(\d+)\s+(\d+)\s+obj/.exec(latin1(bytes.subarray(i, i + 32)));
  return Boolean(m) && Number(m[1]) === num && Number(m[2]) === gen;
}

/** Una tabla clásica es fiable si cada entrada en uso apunta de verdad a su objeto. */
function tablaFiable(bytes, desde, hasta) {
  const t = latin1(bytes.subarray(desde, hasta)).trim().split(/\s+/);
  let i = 0;
  while (i + 1 < t.length) {
    let num = Number(t[i]);
    const cuantos = Number(t[i + 1]);
    i += 2;
    if (!Number.isInteger(num) || !Number.isInteger(cuantos) || i + cuantos * 3 > t.length) return false;
    for (let k = 0; k < cuantos; k += 1, num += 1, i += 3) {
      if (t[i + 2] === 'n' && !objetoEn(bytes, Number(t[i]), num, Number(t[i + 1]))) return false;
    }
  }
  return i === t.length;
}

/**
 * Lo que hace falta para añadir una revisión: dónde empieza la última tabla de referencias, si es una tabla
 * clásica o un flujo, y su tráiler. Si el final del PDF no se deja seguir, null.
 */
function leerFinal(bytes) {
  const pos = buscarAtras(bytes, 'startxref', Math.max(0, bytes.length - 8192));
  if (pos < 0) return null;
  let i = pos + 9;
  while (i < bytes.length && blanco(bytes[i])) i += 1;
  const primeraCifra = i;
  let inicio = 0;
  while (i < bytes.length && bytes[i] >= 0x30 && bytes[i] <= 0x39) { inicio = inicio * 10 + bytes[i] - 0x30; i += 1; }
  if (i === primeraCifra || inicio <= 0 || inicio >= pos) return null;
  let k = inicio;
  while (k < pos && blanco(bytes[k])) k += 1;
  const cabeza = latin1(bytes.subarray(k, Math.min(pos, k + 40)));
  let tipo;
  let dic;
  if (cabeza.startsWith('xref')) {
    const t = buscar(bytes, 'trailer', k);
    if (t < 0 || t > pos || !tablaFiable(bytes, k + 4, t)) return null;
    tipo = 'tabla';
    dic = leerDiccionario(bytes, t + 7);
  } else {
    const m = /^\d+\s+\d+\s+obj/.exec(cabeza);
    if (!m) return null;
    tipo = 'flujo';
    dic = leerDiccionario(bytes, k + m[0].length);
    if (dic && !/\/Type\s*\/XRef(?![A-Za-z0-9])/.test(dic)) return null;
  }
  const size = dic && /\/Size\s+(\d+)/.exec(dic);
  return size ? { inicio, tipo, dic, size: Number(size[1]) } : null;
}

/** Lo que el tráiler nuevo copia del último: el catálogo, la ficha del documento y el primer identificador. */
function datosTrailer(dic, ctx) {
  const ref = (clave, respaldo) => {
    const m = new RegExp(`/${clave}\\s+(\\d+)\\s+(\\d+)\\s+R`).exec(dic);
    if (m) return `${m[1]} ${m[2]} R`;
    return respaldo && respaldo.objectNumber ? `${respaldo.objectNumber} ${respaldo.generationNumber} R` : null;
  };
  return {
    root: ref('Root', ctx.trailerInfo.Root),
    info: ref('Info', ctx.trailerInfo.Info),
    id: /\/ID\s*\[\s*(<[0-9A-Fa-f\s]*>|\((?:\\[\s\S]|[^\\()])*\))/.exec(dic)?.[1] || null,
  };
}

/** Agrupa las entradas [número, generación, posición] en tramos de números seguidos, como piden las tablas. */
function agrupar(entradas) {
  const grupos = [];
  for (const e of entradas) {
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo[ultimo.length - 1][0] + 1 === e[0]) ultimo.push(e);
    else grupos.push([e]);
  }
  return grupos;
}

/** Si quien firmó primero certificó el PDF sin permitir ningún cambio (DocMDP con P = 1), no admite más firmas. */
function comprobarCertificacion(PDFLib, catalogo) {
  const { PDFName, PDFDict, PDFArray, PDFNumber } = PDFLib;
  const permisos = catalogo.lookup(PDFName.of('Perms'));
  const certificacion = permisos instanceof PDFDict ? permisos.lookup(PDFName.of('DocMDP')) : null;
  const referencias = certificacion instanceof PDFDict ? certificacion.lookup(PDFName.of('Reference')) : null;
  if (!(referencias instanceof PDFArray)) return;
  for (let i = 0; i < referencias.size(); i += 1) {
    const r = referencias.lookup(i);
    const parametros = r instanceof PDFDict ? r.lookup(PDFName.of('TransformParams')) : null;
    const p = parametros instanceof PDFDict ? parametros.lookup(PDFName.of('P')) : null;
    if (p instanceof PDFNumber && p.asNumber() === 1) {
      throw new ErrorFirma('pdf', 'Quien firmó primero este PDF lo cerró para que no se le añada nada, ni siquiera otra firma. Si lo firmara, su firma dejaría de valer.');
    }
  }
}

/** Escribe el rango y la firma en el hueco reservado, que está a partir de «desde». */
async function sellar(pdf, desde, rango, reserva, identidad, hash) {
  const textoRango = rango.toString();
  const posRango = buscar(pdf, textoRango, desde);
  const hueco = `<${'0'.repeat(reserva * 2)}>`;
  const posHueco = buscar(pdf, hueco, desde);
  if (posRango < 0 || posHueco < 0 || buscar(pdf, textoRango, posRango + 1) >= 0) {
    throw new ErrorFirma('pdf', 'No he podido preparar el hueco de la firma en este PDF.');
  }
  const finHueco = posHueco + hueco.length;
  const nuevoRango = `[0 ${posHueco} ${finHueco} ${pdf.length - finHueco}]`;
  if (nuevoRango.length > textoRango.length) throw new ErrorFirma('pdf', 'Este PDF es demasiado grande para firmarlo aquí.');
  pdf.set(ascii(nuevoRango.padEnd(textoRango.length, ' ')), posRango);

  const resumenDoc = await resumir(hash, unir([pdf.subarray(0, posHueco), pdf.subarray(finHueco)]));
  const cms = await construirCms(identidad, hash, resumenDoc);
  const hex = aHex(cms);
  if (hex.length > reserva * 2) throw new ErrorFirma('pdf', 'La firma no cabe en el hueco reservado.');
  pdf.set(ascii(hex), posHueco + 1);
  return pdf;
}

/**
 * Firma un PDF (sus bytes). La firma va en una revisión nueva al final del archivo: lo que ya había no cambia,
 * y las firmas que tuviera siguen valiendo. Solo un PDF sin firmas cuyo final no se deja seguir se reescribe entero.
 * opciones: { hash, fecha, motivo, lugar, contacto, nombreCampo, docLib,
 *             visible: null | { pagina, rect: { x1, y1, x2, y2 }, giro, texto, tamano, imagenPng } }
 * docLib es el mismo PDF ya abierto con pdf-lib, si se tiene; si no, se abre aquí.
 * Devuelve los bytes del PDF firmado.
 */
export async function firmarPdf(PDFLib, original, identidad, opciones = {}) {
  const { PDFDocument, PDFName, PDFNumber, PDFArray, PDFDict, PDFRef, PDFHexString, PDFString } = PDFLib;
  const hash = opciones.hash || 'SHA-256';
  const fecha = opciones.fecha || new Date();

  const final = leerFinal(original);
  if (final && /\/Encrypt(?![A-Za-z0-9])/.test(final.dic)) {
    throw new ErrorFirma('pdf', 'Este PDF está protegido. Guarda antes una copia sin protección y firma esa.');
  }
  if (!final && buscar(original, '/ByteRange') >= 0) {
    throw new ErrorFirma('pdf', 'No he podido añadir tu firma sin tocar las que ya tiene este PDF. Fírmalo con AutoFirma en un ordenador.');
  }
  const docLib = opciones.docLib || await PDFDocument.load(original, { updateMetadata: false });
  const ctx = docLib.context;
  const catalogo = docLib.catalog;
  comprobarCertificacion(PDFLib, catalogo);

  // Los objetos nuevos llevan números que el PDF aún no ha usado nunca.
  if (final) ctx.largestObjectNumber = Math.max(ctx.largestObjectNumber, final.size - 1);
  const primerNuevo = ctx.largestObjectNumber + 1;
  const cambiados = new Map(); // objetos que ya existían y cambian en esta revisión
  const marcar = (ref) => { if (ref instanceof PDFRef && ref.objectNumber < primerNuevo) cambiados.set(ref.objectNumber, ref); };

  // El formulario y los nombres de campo que ya usa
  const refCatalogo = ctx.trailerInfo.Root;
  const nAcroForm = PDFName.of('AcroForm');
  const nFields = PDFName.of('Fields');
  const valorForm = catalogo.get(nAcroForm);
  let refForm = valorForm instanceof PDFRef ? valorForm : null;
  let form = refForm ? ctx.lookup(refForm) : valorForm;
  if (!(form instanceof PDFDict)) { form = null; refForm = null; }
  const valorCampos = form ? form.get(nFields) : undefined;
  const campos = valorCampos instanceof PDFRef ? ctx.lookup(valorCampos) : valorCampos;
  const usados = new Set();
  if (campos instanceof PDFArray) {
    for (let i = 0; i < campos.size(); i += 1) {
      const campo = campos.lookup(i);
      const t = campo instanceof PDFDict ? campo.lookup(PDFName.of('T')) : null;
      if (t instanceof PDFString || t instanceof PDFHexString) usados.add(t.decodeText());
    }
  }
  const base = opciones.nombreCampo || `Firma ${formatearFecha(fecha, 'yyyyMMddHHmmss')}`;
  let nombreCampo = base;
  for (let n = 2; usados.has(nombreCampo); n += 1) nombreCampo = `${base} (${n})`;

  // El hueco de la firma: con sitio de sobra para la cadena de certificados.
  const tamCadena = identidad.cadena.reduce((s, c) => s + c.der.length, 0);
  const reserva = 4096 + tamCadena + Math.ceil((identidad.bits || 2048) / 8) * 2;
  const rango = PDFArray.withContext(ctx);
  rango.push(PDFNumber.of(0));
  for (let i = 0; i < 3; i += 1) rango.push(PDFName.of(MARCA));
  const firma = ctx.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'ETSI.CAdES.detached' });
  firma.set(PDFName.of('ByteRange'), rango);
  firma.set(PDFName.of('Contents'), PDFHexString.of('0'.repeat(reserva * 2)));
  firma.set(PDFName.of('M'), PDFString.fromDate(fecha));
  firma.set(PDFName.of('Name'), PDFHexString.fromText(identidad.certificado.nombre));
  if (opciones.motivo) firma.set(PDFName.of('Reason'), PDFHexString.fromText(opciones.motivo));
  if (opciones.lugar) firma.set(PDFName.of('Location'), PDFHexString.fromText(opciones.lugar));
  if (opciones.contacto) firma.set(PDFName.of('ContactInfo'), PDFHexString.fromText(opciones.contacto));
  const refFirma = ctx.register(firma);

  // El campo de firma y su aspecto en la página
  const visible = opciones.visible;
  const pagina = docLib.getPage(Math.max(0, (visible?.pagina || 1) - 1));
  const r = visible ? visible.rect : { x1: 0, y1: 0, x2: 0, y2: 0 };
  const widget = ctx.obj({
    Type: 'Annot', Subtype: 'Widget', FT: 'Sig', F: 132,
    Rect: [r.x1, r.y1, r.x2, r.y2],
  });
  widget.set(PDFName.of('T'), PDFHexString.fromText(nombreCampo));
  widget.set(PDFName.of('V'), refFirma);
  widget.set(PDFName.of('P'), pagina.ref);
  const aspecto = visible
    ? await crearAspecto(PDFLib, docLib, visible, rellenarTexto(visible.texto, identidad.certificado, fecha))
    : ctx.register(ctx.formXObject([], { BBox: ctx.obj([0, 0, 0, 0]) }));
  widget.set(PDFName.of('AP'), ctx.obj({ N: aspecto }));
  const refWidget = ctx.register(widget);

  // La página apunta al campo. Sin pasar por las ayudas de pdf-lib, que retocan el contenido de la página.
  const nAnnots = PDFName.of('Annots');
  const valorAnots = pagina.node.get(nAnnots);
  const anots = valorAnots instanceof PDFRef ? ctx.lookup(valorAnots) : valorAnots;
  if (anots instanceof PDFArray) {
    anots.push(refWidget);
    marcar(valorAnots instanceof PDFRef ? valorAnots : pagina.ref);
  } else {
    pagina.node.set(nAnnots, ctx.obj([refWidget]));
    marcar(pagina.ref);
  }

  // El formulario también, con la marca de que contiene firmas.
  if (!form) {
    form = ctx.obj({});
    refForm = ctx.register(form);
    catalogo.set(nAcroForm, refForm);
    marcar(refCatalogo);
  }
  const marcarForm = () => marcar(refForm || refCatalogo);
  if (campos instanceof PDFArray) {
    campos.push(refWidget);
    if (valorCampos instanceof PDFRef) marcar(valorCampos);
    else marcarForm();
  } else {
    form.set(nFields, ctx.obj([refWidget]));
    marcarForm();
  }
  const nSigFlags = PDFName.of('SigFlags');
  const marcas = form.lookup(nSigFlags);
  const valorMarcas = marcas instanceof PDFNumber ? marcas.asNumber() : 0;
  if ((valorMarcas & 3) !== 3) {
    form.set(nSigFlags, PDFNumber.of(valorMarcas | 3));
    marcarForm();
  }

  if (!final) {
    const pdf = await docLib.save({ useObjectStreams: false, updateFieldAppearances: false, addDefaultPage: false });
    return sellar(pdf, 0, rango, reserva, identidad, hash);
  }

  // La revisión nueva: los objetos que cambian, los nuevos, su tabla de referencias y el tráiler.
  const lista = [...cambiados.values()].map((ref) => [ref, ctx.lookup(ref)]);
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) if (ref.objectNumber >= primerNuevo) lista.push([ref, obj]);
  lista.sort((a, b) => a[0].objectNumber - b[0].objectNumber);

  const partes = [original];
  let posicion = original.length;
  const anadir = (bytes) => { partes.push(bytes); posicion += bytes.length; };
  if (!finDeLinea(original[original.length - 1])) anadir(ascii('\n'));
  const entradas = [];
  for (const [ref, obj] of lista) {
    if (!obj) throw new ErrorFirma('pdf', 'No he podido preparar la firma en este PDF.');
    entradas.push([ref.objectNumber, ref.generationNumber, posicion]);
    const cuerpo = new Uint8Array(obj.sizeInBytes());
    obj.copyBytesInto(cuerpo, 0);
    anadir(ascii(`${ref.objectNumber} ${ref.generationNumber} obj\n`));
    anadir(cuerpo);
    anadir(ascii('\nendobj\n'));
  }

  const { root, info, id } = datosTrailer(final.dic, ctx);
  if (!root) throw new ErrorFirma('pdf', 'No he podido preparar la firma en este PDF.');
  const idNuevo = `<${aHex(globalThis.crypto.getRandomValues(new Uint8Array(16)))}>`;
  const comunes = `/Root ${root}\n${info ? `/Info ${info}\n` : ''}/ID [${id || idNuevo} ${idNuevo}]\n/Prev ${final.inicio}\n`;
  const ultimo = lista[lista.length - 1][0].objectNumber;
  const inicioXref = posicion;
  if (final.tipo === 'tabla') {
    let s = 'xref\n';
    for (const grupo of agrupar(entradas)) {
      s += `${grupo[0][0]} ${grupo.length}\n`;
      for (const [, gen, pos] of grupo) s += `${String(pos).padStart(10, '0')} ${String(gen).padStart(5, '0')} n\r\n`;
    }
    s += `trailer\n<<\n/Size ${ultimo + 1}\n${comunes}>>\nstartxref\n${inicioXref}\n%%EOF\n`;
    anadir(ascii(s));
  } else {
    // El PDF usa flujos de referencias: la revisión nueva también, sin comprimir.
    const numero = ultimo + 1;
    entradas.push([numero, 0, inicioXref]);
    const datos = new Uint8Array(entradas.length * 7);
    entradas.forEach(([, gen, pos], i) => {
      datos.set([1, (pos >>> 24) & 255, (pos >>> 16) & 255, (pos >>> 8) & 255, pos & 255, (gen >> 8) & 255, gen & 255], i * 7);
    });
    const indice = agrupar(entradas).map((g) => `${g[0][0]} ${g.length}`).join(' ');
    anadir(ascii(`${numero} 0 obj\n<<\n/Type /XRef\n/Size ${numero + 1}\n/W [1 4 2]\n/Index [${indice}]\n${comunes}/Length ${datos.length}\n>>\nstream\n`));
    anadir(datos);
    anadir(ascii(`\nendstream\nendobj\nstartxref\n${inicioXref}\n%%EOF\n`));
  }
  return sellar(unir(partes), original.length, rango, reserva, identidad, hash);
}

/**
 * Comprueba por encima la firma recién hecha, que es la última del archivo: el rango cubre todo salvo el hueco
 * y el CMS se lee. Con el PDF de partida, si ya tenía firmas, comprueba también que sigue intacto al principio.
 */
export function revisarFirma(pdf, original = null) {
  const pos = buscarAtras(pdf, '/ByteRange');
  if (pos < 0) return false;
  const m = /\[\s*0\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(latin1(pdf.subarray(pos, pos + 80)));
  if (!m) return false;
  const [a, b, c] = m.slice(1).map(Number);
  if (b + c !== pdf.length || pdf[a] !== 0x3c || pdf[b - 1] !== 0x3e) return false;
  if (original && buscar(original, '/ByteRange') >= 0) {
    if (a < original.length) return false;
    for (let i = 0; i < original.length; i += 1) if (pdf[i] !== original[i]) return false;
  }
  try {
    const hex = pdf.subarray(a + 1, b - 1);
    const der = new Uint8Array(hex.length >> 1);
    for (let i = 0; i < der.length; i += 1) der[i] = parseInt(String.fromCharCode(hex[2 * i], hex[2 * i + 1]), 16);
    const cms = hijos(leer(der));
    return cms.length === 2 && valor(cms[0]).length > 0;
  } catch {
    return false;
  }
}
