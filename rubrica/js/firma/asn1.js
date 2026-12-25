// ASN.1: el formato binario de los certificados, los .p12 y las firmas CMS.
// Lee DER y también BER con longitudes indefinidas (lo usan algunos programas al exportar .p12).

export class ErrorFirma extends Error {
  constructor(tipo, mensaje) {
    super(mensaje);
    this.name = 'ErrorFirma';
    this.tipo = tipo;
  }
}

const malFormado = () => new ErrorFirma('formato', 'El archivo no tiene el formato de un certificado .p12 o .pfx, o está dañado.');

/* ---------------------------------------------------------- utilidades de bytes */

export function unir(partes) {
  let total = 0;
  for (const p of partes) total += p.length;
  const r = new Uint8Array(total);
  let o = 0;
  for (const p of partes) { r.set(p, o); o += p.length; }
  return r;
}

export function compararBytes(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

export const igualesBytes = (a, b) => a.length === b.length && compararBytes(a, b) === 0;

export function aHex(bytes) {
  let s = '';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s;
}

/* ---------------------------------------------------------- lectura */

export function leer(bytes, pos = 0, limite = bytes.length) {
  if (pos + 2 > limite) throw malFormado();
  const inicio = pos;
  let b = bytes[pos++];
  const clase = b >> 6;
  const construido = (b & 0x20) !== 0;
  let etiqueta = b & 0x1f;
  if (etiqueta === 0x1f) {
    etiqueta = 0;
    do {
      if (pos >= limite) throw malFormado();
      b = bytes[pos++];
      etiqueta = etiqueta * 128 + (b & 0x7f);
    } while (b & 0x80);
  }
  if (pos >= limite) throw malFormado();
  let lon = bytes[pos++];
  const contenido = pos;
  if (lon === 0x80) {
    // Longitud indefinida: los hijos terminan en 00 00.
    if (!construido) throw malFormado();
    const hijos = [];
    let p = contenido;
    for (;;) {
      if (p + 2 > limite) throw malFormado();
      if (bytes[p] === 0 && bytes[p + 1] === 0) break;
      const hijo = leer(bytes, p, limite);
      hijos.push(hijo);
      p = hijo.fin;
    }
    return { clase, construido, etiqueta, inicio, contenido, finContenido: p, fin: p + 2, bytes, hijos };
  }
  if (lon & 0x80) {
    const n = lon & 0x7f;
    if (n > 4 || pos + n > limite) throw malFormado();
    lon = 0;
    for (let i = 0; i < n; i += 1) lon = lon * 256 + bytes[pos++];
  }
  const fin = pos + lon;
  if (fin > limite) throw malFormado();
  return { clase, construido, etiqueta, inicio, contenido: pos, finContenido: fin, fin, bytes, hijos: null };
}

export function hijos(nodo) {
  if (!nodo.construido) throw malFormado();
  if (nodo.hijos) return nodo.hijos;
  const lista = [];
  let p = nodo.contenido;
  while (p < nodo.finContenido) {
    const hijo = leer(nodo.bytes, p, nodo.finContenido);
    lista.push(hijo);
    p = hijo.fin;
  }
  nodo.hijos = lista;
  return lista;
}

export const valor = (nodo) => nodo.bytes.subarray(nodo.contenido, nodo.finContenido);
export const codificado = (nodo) => nodo.bytes.subarray(nodo.inicio, nodo.fin);

/** Contenido de un OCTET STRING, también cuando viene troceado (BER construido). */
export function octetos(nodo) {
  if (!nodo.construido) return valor(nodo);
  return unir(hijos(nodo).map(octetos));
}

export function oid(nodo) {
  if (nodo.etiqueta !== 6 || nodo.clase !== 0) throw malFormado();
  const v = valor(nodo);
  const partes = [];
  let x = 0;
  for (const b of v) {
    x = x * 128 + (b & 0x7f);
    if (!(b & 0x80)) { partes.push(x); x = 0; }
  }
  const primero = partes.shift() ?? 0;
  const a = primero < 40 ? 0 : primero < 80 ? 1 : 2;
  return [a, primero - a * 40, ...partes].join('.');
}

export function entero(nodo) {
  const v = valor(nodo);
  let n = 0;
  for (const b of v) n = n * 256 + b;
  return n;
}

/** Texto de un campo de un certificado, sea cual sea su tipo de cadena. */
export function texto(nodo) {
  const v = valor(nodo);
  switch (nodo.etiqueta) {
    case 0x0c: return new TextDecoder('utf-8').decode(v);
    case 0x1e: {
      let s = '';
      for (let i = 0; i + 1 < v.length; i += 2) s += String.fromCharCode((v[i] << 8) | v[i + 1]);
      return s;
    }
    case 0x1c: {
      let s = '';
      for (let i = 0; i + 3 < v.length; i += 4) s += String.fromCodePoint(((v[i] << 24) | (v[i + 1] << 16) | (v[i + 2] << 8) | v[i + 3]) >>> 0);
      return s;
    }
    default: {
      let s = '';
      for (const b of v) s += String.fromCharCode(b);
      return s;
    }
  }
}

export function fecha(nodo) {
  const s = texto(nodo);
  const m = nodo.etiqueta === 0x17
    ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z$/.exec(s)
    : /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\.\d+)?Z$/.exec(s);
  if (!m) return null;
  let anio = Number(m[1]);
  if (nodo.etiqueta === 0x17) anio += anio < 50 ? 2000 : 1900;
  return new Date(Date.UTC(anio, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] || 0)));
}

/* ---------------------------------------------------------- escritura DER */

function longitud(n) {
  if (n < 128) return [n];
  const b = [];
  while (n > 0) { b.unshift(n & 0xff); n = Math.floor(n / 256); }
  return [0x80 | b.length, ...b];
}

export function tlv(etiqueta, contenido) {
  const c = Array.isArray(contenido) ? unir(contenido) : contenido;
  return unir([Uint8Array.from([etiqueta, ...longitud(c.length)]), c]);
}

export const secuencia = (...xs) => tlv(0x30, xs);
export const conjunto = (...xs) => tlv(0x31, xs);
/** SET OF en DER: los elementos van ordenados por sus bytes. */
export const conjuntoOrdenado = (xs) => tlv(0x31, [...xs].sort(compararBytes));
export const cadenaOctetos = (b) => tlv(0x04, b);
export const nulo = () => Uint8Array.of(0x05, 0x00);
export const explicito = (n, ...xs) => tlv(0xa0 + n, xs);

/** INTEGER positivo a partir de sus bytes sin signo. */
export function enteroSinSigno(bytes) {
  let i = 0;
  while (i < bytes.length - 1 && bytes[i] === 0) i += 1;
  const v = bytes.subarray(i);
  return tlv(0x02, v[0] & 0x80 ? unir([Uint8Array.of(0), v]) : v);
}

export function oidDer(s) {
  const p = s.split('.').map(Number);
  const numeros = [p[0] * 40 + p[1], ...p.slice(2)];
  const out = [];
  for (let n of numeros) {
    const trozo = [n & 0x7f];
    n = Math.floor(n / 128);
    while (n > 0) { trozo.unshift(0x80 | (n & 0x7f)); n = Math.floor(n / 128); }
    out.push(...trozo);
  }
  return tlv(0x06, Uint8Array.from(out));
}
