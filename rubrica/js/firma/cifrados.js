// Cifrados antiguos que los .p12 aún usan y WebCrypto no trae: 3DES, RC2 y RC4.
// Solo hacen falta para DESCIFRAR el archivo del certificado; la firma usa WebCrypto.
// También SHA-1 y SHA-256 síncronos, para la derivación de claves de PKCS #12, que repite el resumen miles de veces.

/* ---------------------------------------------------------- SHA-1 y SHA-256 */

function rellenar(m) {
  const total = ((m.length + 9 + 63) >> 6) << 6;
  const p = new Uint8Array(total);
  p.set(m);
  p[m.length] = 0x80;
  const dv = new DataView(p.buffer);
  const bits = m.length * 8;
  dv.setUint32(total - 4, bits >>> 0);
  dv.setUint32(total - 8, Math.floor(bits / 2 ** 32));
  return dv;
}

function salida(palabras) {
  const r = new Uint8Array(palabras.length * 4);
  const dv = new DataView(r.buffer);
  palabras.forEach((w, i) => dv.setUint32(i * 4, w >>> 0));
  return r;
}

export function sha1(m) {
  const dv = rellenar(m);
  const hh = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const w = new Uint32Array(80);
  for (let o = 0; o < dv.byteLength; o += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 80; i += 1) { const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]; w[i] = (x << 1) | (x >>> 31); }
    let [a, b, c, d, e] = hh;
    for (let i = 0; i < 80; i += 1) {
      let f;
      let k;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; } else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; } else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; } else { f = b ^ c ^ d; k = 0xca62c1d6; }
      const t = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) >>> 0;
      e = d; d = c; c = ((b << 30) | (b >>> 2)) >>> 0; b = a; a = t;
    }
    hh[0] = (hh[0] + a) >>> 0; hh[1] = (hh[1] + b) >>> 0; hh[2] = (hh[2] + c) >>> 0; hh[3] = (hh[3] + d) >>> 0; hh[4] = (hh[4] + e) >>> 0;
  }
  return salida(hh);
}

// Constantes de SHA-256: partes fraccionarias de raíces de los primeros primos.
const PRIMOS = [];
for (let n = 2; PRIMOS.length < 64; n += 1) if (PRIMOS.every((p) => n % p)) PRIMOS.push(n);
const frac = (x) => Math.floor((x - Math.floor(x)) * 2 ** 32) >>> 0;
const K256 = Uint32Array.from(PRIMOS.map((p) => frac(Math.cbrt(p))));
const H256 = PRIMOS.slice(0, 8).map((p) => frac(Math.sqrt(p)));

export function sha256(m) {
  const dv = rellenar(m);
  const hh = H256.slice();
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < dv.byteLength; o += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = hh;
    for (let i = 0; i < 64; i += 1) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    [a, b, c, d, e, f, g, h].forEach((v, i) => { hh[i] = (hh[i] + v) >>> 0; });
  }
  return salida(hh);
}

/* ---------------------------------------------------------- DES y 3DES */

const IP = [58, 50, 42, 34, 26, 18, 10, 2, 60, 52, 44, 36, 28, 20, 12, 4, 62, 54, 46, 38, 30, 22, 14, 6, 64, 56, 48, 40, 32, 24, 16, 8,
  57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3, 61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7];
const FP = new Array(64);
IP.forEach((p, i) => { FP[p - 1] = i + 1; });
const EXP = [];
for (let i = 0; i < 8; i += 1) for (let j = 0; j < 6; j += 1) EXP.push(((4 * i + j + 31) % 32) + 1);
const PERM = [16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10, 2, 8, 24, 14, 32, 27, 3, 9, 19, 13, 30, 6, 22, 11, 4, 25];
const PC1 = [57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18, 10, 2, 59, 51, 43, 35, 27, 19, 11, 3, 60, 52, 44, 36,
  63, 55, 47, 39, 31, 23, 15, 7, 62, 54, 46, 38, 30, 22, 14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 28, 20, 12, 4];
const PC2 = [14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10, 23, 19, 12, 4, 26, 8, 16, 7, 27, 20, 13, 2,
  41, 52, 31, 37, 47, 55, 30, 40, 51, 45, 33, 48, 44, 49, 39, 56, 34, 53, 46, 42, 50, 36, 29, 32];
const GIROS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];
const CAJAS = [
  [14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7, 0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12, 11, 9, 5, 3, 8,
    4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0, 15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13],
  [15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10, 3, 13, 4, 7, 15, 2, 8, 14, 12, 0, 1, 10, 6, 9, 11, 5,
    0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15, 13, 8, 10, 1, 3, 15, 4, 2, 11, 6, 7, 12, 0, 5, 14, 9],
  [10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8, 13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5, 14, 12, 11, 15, 1,
    13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7, 1, 10, 13, 0, 6, 9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12],
  [7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15, 13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2, 12, 1, 10, 14, 9,
    10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4, 3, 15, 0, 6, 10, 1, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14],
  [2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9, 14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15, 10, 3, 9, 8, 6,
    4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14, 11, 8, 12, 7, 1, 14, 2, 13, 6, 15, 0, 9, 10, 4, 5, 3],
  [12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11, 10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13, 14, 0, 11, 3, 8,
    9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6, 4, 3, 2, 12, 9, 5, 15, 10, 11, 14, 1, 7, 6, 0, 8, 13],
  [4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1, 13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5, 12, 2, 15, 8, 6,
    1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2, 6, 11, 13, 8, 1, 4, 10, 7, 9, 5, 0, 15, 14, 2, 3, 12],
  [13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7, 1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6, 11, 0, 14, 9, 2,
    7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8, 2, 1, 14, 7, 4, 10, 8, 13, 15, 12, 9, 0, 3, 5, 6, 11],
];

const aBits = (bytes, o) => {
  const b = new Array(64);
  for (let i = 0; i < 64; i += 1) b[i] = (bytes[o + (i >> 3)] >> (7 - (i & 7))) & 1;
  return b;
};
const permutar = (bits, tabla) => tabla.map((p) => bits[p - 1]);

function subclavesDes(clave8) {
  const cd = permutar(aBits(clave8, 0), PC1);
  let c = cd.slice(0, 28);
  let d = cd.slice(28);
  return GIROS.map((s) => {
    c = c.slice(s).concat(c.slice(0, s));
    d = d.slice(s).concat(d.slice(0, s));
    return permutar(c.concat(d), PC2);
  });
}

function bloqueDes(bits, subclaves, descifrar) {
  const ip = permutar(bits, IP);
  let l = ip.slice(0, 32);
  let r = ip.slice(32);
  for (let ronda = 0; ronda < 16; ronda += 1) {
    const k = subclaves[descifrar ? 15 - ronda : ronda];
    const x = permutar(r, EXP).map((v, i) => v ^ k[i]);
    const s = [];
    for (let j = 0; j < 8; j += 1) {
      const o = j * 6;
      const v = CAJAS[j][(x[o] * 2 + x[o + 5]) * 16 + x[o + 1] * 8 + x[o + 2] * 4 + x[o + 3] * 2 + x[o + 4]];
      s.push((v >> 3) & 1, (v >> 2) & 1, (v >> 1) & 1, v & 1);
    }
    const f = permutar(s, PERM);
    const nueva = l.map((v, i) => v ^ f[i]);
    l = r;
    r = nueva;
  }
  return permutar(r.concat(l), FP);
}

const bitsABytes = (bits, destino, o) => {
  for (let i = 0; i < 8; i += 1) {
    let v = 0;
    for (let j = 0; j < 8; j += 1) v = (v << 1) | bits[i * 8 + j];
    destino[o + i] = v;
  }
};

/** Un bloque de DES, cifrar o descifrar (para las pruebas con vectores conocidos). */
export function desBloque(clave8, bloque8, descifrar = false) {
  const r = new Uint8Array(8);
  bitsABytes(bloqueDes(aBits(bloque8, 0), subclavesDes(clave8), descifrar), r, 0);
  return r;
}

/** 3DES-EDE en modo CBC, descifrado. Admite clave de 16 bytes (K1 K2 K1) o de 24. */
export function descifrar3des(clave, iv, datos) {
  if (datos.length % 8) throw new Error('3DES: longitud no válida');
  const k1 = subclavesDes(clave.subarray(0, 8));
  const k2 = subclavesDes(clave.subarray(8, 16));
  const k3 = clave.length >= 24 ? subclavesDes(clave.subarray(16, 24)) : k1;
  const salidaBytes = new Uint8Array(datos.length);
  let previo = iv;
  for (let o = 0; o < datos.length; o += 8) {
    let b = bloqueDes(aBits(datos, o), k3, true);
    b = bloqueDes(b, k2, false);
    b = bloqueDes(b, k1, true);
    bitsABytes(b, salidaBytes, o);
    for (let i = 0; i < 8; i += 1) salidaBytes[o + i] ^= previo[i];
    previo = datos.subarray(o, o + 8);
  }
  return salidaBytes;
}

/* ---------------------------------------------------------- RC2 (RFC 2268) */

const PITABLE = Uint8Array.from([
  0xd9, 0x78, 0xf9, 0xc4, 0x19, 0xdd, 0xb5, 0xed, 0x28, 0xe9, 0xfd, 0x79, 0x4a, 0xa0, 0xd8, 0x9d,
  0xc6, 0x7e, 0x37, 0x83, 0x2b, 0x76, 0x53, 0x8e, 0x62, 0x4c, 0x64, 0x88, 0x44, 0x8b, 0xfb, 0xa2,
  0x17, 0x9a, 0x59, 0xf5, 0x87, 0xb3, 0x4f, 0x13, 0x61, 0x45, 0x6d, 0x8d, 0x09, 0x81, 0x7d, 0x32,
  0xbd, 0x8f, 0x40, 0xeb, 0x86, 0xb7, 0x7b, 0x0b, 0xf0, 0x95, 0x21, 0x22, 0x5c, 0x6b, 0x4e, 0x82,
  0x54, 0xd6, 0x65, 0x93, 0xce, 0x60, 0xb2, 0x1c, 0x73, 0x56, 0xc0, 0x14, 0xa7, 0x8c, 0xf1, 0xdc,
  0x12, 0x75, 0xca, 0x1f, 0x3b, 0xbe, 0xe4, 0xd1, 0x42, 0x3d, 0xd4, 0x30, 0xa3, 0x3c, 0xb6, 0x26,
  0x6f, 0xbf, 0x0e, 0xda, 0x46, 0x69, 0x07, 0x57, 0x27, 0xf2, 0x1d, 0x9b, 0xbc, 0x94, 0x43, 0x03,
  0xf8, 0x11, 0xc7, 0xf6, 0x90, 0xef, 0x3e, 0xe7, 0x06, 0xc3, 0xd5, 0x2f, 0xc8, 0x66, 0x1e, 0xd7,
  0x08, 0xe8, 0xea, 0xde, 0x80, 0x52, 0xee, 0xf7, 0x84, 0xaa, 0x72, 0xac, 0x35, 0x4d, 0x6a, 0x2a,
  0x96, 0x1a, 0xd2, 0x71, 0x5a, 0x15, 0x49, 0x74, 0x4b, 0x9f, 0xd0, 0x5e, 0x04, 0x18, 0xa4, 0xec,
  0xc2, 0xe0, 0x41, 0x6e, 0x0f, 0x51, 0xcb, 0xcc, 0x24, 0x91, 0xaf, 0x50, 0xa1, 0xf4, 0x70, 0x39,
  0x99, 0x7c, 0x3a, 0x85, 0x23, 0xb8, 0xb4, 0x7a, 0xfc, 0x02, 0x36, 0x5b, 0x25, 0x55, 0x97, 0x31,
  0x2d, 0x5d, 0xfa, 0x98, 0xe3, 0x8a, 0x92, 0xae, 0x05, 0xdf, 0x29, 0x10, 0x67, 0x6c, 0xba, 0xc9,
  0xd3, 0x00, 0xe6, 0xcf, 0xe1, 0x9e, 0xa8, 0x2c, 0x63, 0x16, 0x01, 0x3f, 0x58, 0xe2, 0x89, 0xa9,
  0x0d, 0x38, 0x34, 0x1b, 0xab, 0x33, 0xff, 0xb0, 0xbb, 0x48, 0x0c, 0x5f, 0xb9, 0xb1, 0xcd, 0x2e,
  0xc5, 0xf3, 0xdb, 0x47, 0xe5, 0xa5, 0x9c, 0x77, 0x0a, 0xa6, 0x20, 0x68, 0xfe, 0x7f, 0xc1, 0xad,
]);

function claveRc2(clave, bitsEfectivos) {
  const l = new Uint8Array(128);
  const t = clave.length;
  l.set(clave);
  for (let i = t; i < 128; i += 1) l[i] = PITABLE[(l[i - 1] + l[i - t]) & 0xff];
  const t8 = Math.ceil(bitsEfectivos / 8);
  const tm = 0xff >> (8 * t8 - bitsEfectivos);
  l[128 - t8] = PITABLE[l[128 - t8] & tm];
  for (let i = 127 - t8; i >= 0; i -= 1) l[i] = PITABLE[l[i + 1] ^ l[i + t8]];
  const k = new Uint16Array(64);
  for (let i = 0; i < 64; i += 1) k[i] = l[2 * i] | (l[2 * i + 1] << 8);
  return k;
}

const S_RC2 = [1, 2, 3, 5];

function rc2Bloque(k, datos, o, cifrar) {
  const r = [0, 1, 2, 3].map((i) => datos[o + 2 * i] | (datos[o + 2 * i + 1] << 8));
  if (cifrar) {
    let j = 0;
    const mezcla = () => {
      for (let i = 0; i < 4; i += 1) {
        r[i] = (r[i] + k[j] + (r[(i + 3) & 3] & r[(i + 2) & 3]) + (~r[(i + 3) & 3] & r[(i + 1) & 3])) & 0xffff;
        j += 1;
        r[i] = ((r[i] << S_RC2[i]) | (r[i] >> (16 - S_RC2[i]))) & 0xffff;
      }
    };
    const machaca = () => { for (let i = 0; i < 4; i += 1) r[i] = (r[i] + k[r[(i + 3) & 3] & 63]) & 0xffff; };
    for (let n = 0; n < 5; n += 1) mezcla();
    machaca();
    for (let n = 0; n < 6; n += 1) mezcla();
    machaca();
    for (let n = 0; n < 5; n += 1) mezcla();
  } else {
    let j = 63;
    const mezcla = () => {
      for (let i = 3; i >= 0; i -= 1) {
        r[i] = ((r[i] >> S_RC2[i]) | (r[i] << (16 - S_RC2[i]))) & 0xffff;
        r[i] = (r[i] - k[j] - (r[(i + 3) & 3] & r[(i + 2) & 3]) - (~r[(i + 3) & 3] & r[(i + 1) & 3])) & 0xffff;
        j -= 1;
      }
    };
    const machaca = () => { for (let i = 3; i >= 0; i -= 1) r[i] = (r[i] - k[r[(i + 3) & 3] & 63]) & 0xffff; };
    for (let n = 0; n < 5; n += 1) mezcla();
    machaca();
    for (let n = 0; n < 6; n += 1) mezcla();
    machaca();
    for (let n = 0; n < 5; n += 1) mezcla();
  }
  const b = new Uint8Array(8);
  r.forEach((v, i) => { b[2 * i] = v & 0xff; b[2 * i + 1] = v >> 8; });
  return b;
}

/** Un bloque de RC2 (para las pruebas con los vectores del RFC 2268). */
export const rc2BloqueSuelto = (clave, bitsEfectivos, bloque, cifrar = true) => rc2Bloque(claveRc2(clave, bitsEfectivos), bloque, 0, cifrar);

export function descifrarRc2(clave, bitsEfectivos, iv, datos) {
  if (datos.length % 8) throw new Error('RC2: longitud no válida');
  const k = claveRc2(clave, bitsEfectivos);
  const r = new Uint8Array(datos.length);
  let previo = iv;
  for (let o = 0; o < datos.length; o += 8) {
    const b = rc2Bloque(k, datos, o, false);
    for (let i = 0; i < 8; i += 1) r[o + i] = b[i] ^ previo[i];
    previo = datos.subarray(o, o + 8);
  }
  return r;
}

/* ---------------------------------------------------------- RC4 */

export function rc4(clave, datos) {
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) s[i] = i;
  for (let i = 0, j = 0; i < 256; i += 1) {
    j = (j + s[i] + clave[i % clave.length]) & 0xff;
    [s[i], s[j]] = [s[j], s[i]];
  }
  const r = new Uint8Array(datos.length);
  for (let n = 0, i = 0, j = 0; n < datos.length; n += 1) {
    i = (i + 1) & 0xff;
    j = (j + s[i]) & 0xff;
    [s[i], s[j]] = [s[j], s[i]];
    r[n] = datos[n] ^ s[(s[i] + s[j]) & 0xff];
  }
  return r;
}
