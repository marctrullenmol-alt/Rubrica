// Firma PAdES (ETSI.CAdES.detached) de un PDF con la identidad de un .p12, aquí en el navegador.
// Se reserva un hueco en el PDF, se calcula el resumen de todo lo demás y se escribe la firma CMS en el hueco.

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
  const juego = new Set(fuente.getCharacterSet());
  const ops = [pushGraphicsState()];
  const recursos = { Font: { F1: fuente.ref } };
  const margen = Math.min(3, w * 0.05, hgt * 0.1);
  let textoX = margen;
  if (visible.imagenPng) {
    const img = await docLib.embedPng(visible.imagenPng);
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

function buscar(bytes, patron, desde = 0) {
  const p = typeof patron === 'string' ? [...patron].map((c) => c.charCodeAt(0)) : patron;
  const fin = bytes.length - p.length;
  for (let i = desde; i <= fin; i += 1) {
    if (bytes[i] !== p[0]) continue;
    let j = 1;
    while (j < p.length && bytes[i + j] === p[j]) j += 1;
    if (j === p.length) return i;
  }
  return -1;
}

const ascii = (s) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));

/**
 * Firma un documento de pdf-lib ya cargado.
 * opciones: { hash, fecha, motivo, lugar, contacto, nombreCampo, visible: null | { pagina, rect: { x1, y1, x2, y2 }, giro, texto, tamano, imagenPng } }
 * Devuelve los bytes del PDF firmado.
 */
export async function firmarPdf(PDFLib, docLib, identidad, opciones = {}) {
  const { PDFName, PDFNumber, PDFArray, PDFHexString, PDFString } = PDFLib;
  const hash = opciones.hash || 'SHA-256';
  const fecha = opciones.fecha || new Date();
  const ctx = docLib.context;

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

  const visible = opciones.visible;
  const pagina = docLib.getPage(Math.max(0, (visible?.pagina || 1) - 1));
  const r = visible ? visible.rect : { x1: 0, y1: 0, x2: 0, y2: 0 };
  const widget = ctx.obj({
    Type: 'Annot', Subtype: 'Widget', FT: 'Sig', F: 132,
    Rect: [r.x1, r.y1, r.x2, r.y2],
  });
  widget.set(PDFName.of('T'), PDFHexString.fromText(opciones.nombreCampo || `Firma ${formatearFecha(fecha, 'yyyyMMddHHmmss')}`));
  widget.set(PDFName.of('V'), refFirma);
  widget.set(PDFName.of('P'), pagina.ref);
  if (visible) {
    const textoSello = rellenarTexto(visible.texto, identidad.certificado, fecha);
    widget.set(PDFName.of('AP'), ctx.obj({ N: await crearAspecto(PDFLib, docLib, visible, textoSello) }));
  } else {
    widget.set(PDFName.of('AP'), ctx.obj({ N: ctx.register(ctx.formXObject([], { BBox: ctx.obj([0, 0, 0, 0]) })) }));
  }
  const refWidget = ctx.register(widget);
  pagina.node.addAnnot(refWidget);

  const formulario = docLib.catalog.getOrCreateAcroForm();
  let campos = formulario.dict.lookup(PDFName.of('Fields'));
  if (!(campos instanceof PDFArray)) {
    campos = ctx.obj([]);
    formulario.dict.set(PDFName.of('Fields'), campos);
  }
  campos.push(refWidget);
  formulario.dict.set(PDFName.of('SigFlags'), PDFNumber.of(3));

  const pdf = await docLib.save({ useObjectStreams: false, updateFieldAppearances: false, addDefaultPage: false });

  // Localizar el hueco y la marca del rango en los bytes guardados.
  const textoRango = rango.toString();
  const posRango = buscar(pdf, textoRango);
  const hueco = `<${'0'.repeat(reserva * 2)}>`;
  const posHueco = buscar(pdf, hueco);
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

/** Comprueba por encima una firma recién hecha: el rango cubre todo el archivo salvo el hueco, y el CMS se lee. */
export function revisarFirma(pdf) {
  const pos = buscar(pdf, '/ByteRange');
  if (pos < 0) return false;
  const trozo = String.fromCharCode(...pdf.subarray(pos, pos + 80));
  const m = /\[\s*0\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(trozo);
  if (!m) return false;
  const [a, b, c] = m.slice(1).map(Number);
  if (b + c !== pdf.length || pdf[a] !== 0x3c || pdf[b - 1] !== 0x3e) return false;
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
