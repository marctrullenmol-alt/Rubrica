// Abre un certificado .p12 / .pfx (PKCS #12) con su contraseña, aquí en el navegador.
// La clave privada se importa en WebCrypto como no exportable: se puede usar para firmar, pero nadie puede leerla.

import {
  ErrorFirma, leer, hijos, valor, codificado, octetos, oid, entero, texto, fecha, unir, igualesBytes, aHex,
} from './asn1.js';
import { sha1, sha256, descifrar3des, descifrarRc2, rc4 } from './cifrados.js';

const sutil = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new ErrorFirma('navegador', 'Este navegador no permite firmar aquí: hace falta abrir Rúbrica desde una dirección segura (https) y un navegador actualizado.');
  return s;
};

export const OID = {
  data: '1.2.840.113549.1.7.1',
  signedData: '1.2.840.113549.1.7.2',
  encryptedData: '1.2.840.113549.1.7.6',
  keyBag: '1.2.840.113549.1.12.10.1.1',
  shroudedKeyBag: '1.2.840.113549.1.12.10.1.2',
  certBag: '1.2.840.113549.1.12.10.1.3',
  safeContentsBag: '1.2.840.113549.1.12.10.1.6',
  x509: '1.2.840.113549.1.9.22.1',
  localKeyId: '1.2.840.113549.1.9.21',
  pbes2: '1.2.840.113549.1.5.13',
  pbkdf2: '1.2.840.113549.1.5.12',
  rsa: '1.2.840.113549.1.1.1',
  ec: '1.2.840.10045.2.1',
  sha1: '1.3.14.3.2.26',
  sha224: '2.16.840.1.101.3.4.2.4',
  sha256: '2.16.840.1.101.3.4.2.1',
  sha384: '2.16.840.1.101.3.4.2.2',
  sha512: '2.16.840.1.101.3.4.2.3',
};

const RESUMENES = {
  [OID.sha1]: { nombre: 'SHA-1', u: 20, v: 64, sincrono: sha1 },
  [OID.sha224]: { nombre: 'SHA-224', u: 28, v: 64 },
  [OID.sha256]: { nombre: 'SHA-256', u: 32, v: 64, sincrono: sha256 },
  [OID.sha384]: { nombre: 'SHA-384', u: 48, v: 128 },
  [OID.sha512]: { nombre: 'SHA-512', u: 64, v: 128 },
};

const PRF = {
  '1.2.840.113549.2.7': 'SHA-1', '1.2.840.113549.2.9': 'SHA-256', '1.2.840.113549.2.10': 'SHA-384', '1.2.840.113549.2.11': 'SHA-512',
};

// Cifrados de PKCS #12 con su derivación de clave propia (siempre con SHA-1).
const PBE12 = {
  '1.2.840.113549.1.12.1.1': { cifrado: 'rc4', clave: 16 },
  '1.2.840.113549.1.12.1.2': { cifrado: 'rc4', clave: 5 },
  '1.2.840.113549.1.12.1.3': { cifrado: '3des', clave: 24 },
  '1.2.840.113549.1.12.1.4': { cifrado: '3des', clave: 16 },
  '1.2.840.113549.1.12.1.5': { cifrado: 'rc2', clave: 16, bits: 128 },
  '1.2.840.113549.1.12.1.6': { cifrado: 'rc2', clave: 5, bits: 40 },
};

const CIFRADOS_PBES2 = {
  '2.16.840.1.101.3.4.1.2': { cifrado: 'aes', clave: 16 },
  '2.16.840.1.101.3.4.1.22': { cifrado: 'aes', clave: 24 },
  '2.16.840.1.101.3.4.1.42': { cifrado: 'aes', clave: 32 },
  '1.2.840.113549.3.7': { cifrado: '3des', clave: 24 },
};

export const CURVAS = {
  '1.2.840.10045.3.1.7': 'P-256', '1.3.132.0.34': 'P-384', '1.3.132.0.35': 'P-521',
};

const errorContrasena = () => new ErrorFirma('contrasena', 'La contraseña no es la de este certificado. Revisa mayúsculas y minúsculas, y prueba otra vez.');

/* ---------------------------------------------------------- derivación de claves de PKCS #12 (RFC 7292, apéndice B) */

async function resumen(r, datos) {
  if (r.sincrono) return r.sincrono(datos);
  return new Uint8Array(await sutil().digest(r.nombre, datos));
}

async function derivar12(r, contrasena, sal, iteraciones, id, n) {
  if (iteraciones > 10_000_000) throw new ErrorFirma('no-admitido', 'Este certificado usa una protección que no puedo abrir aquí.');
  const { u, v } = r;
  const repetir = (x) => {
    if (!x.length) return new Uint8Array(0);
    const largo = v * Math.ceil(x.length / v);
    const y = new Uint8Array(largo);
    for (let i = 0; i < largo; i += 1) y[i] = x[i % x.length];
    return y;
  };
  const d = new Uint8Array(v).fill(id);
  const i = unir([repetir(sal), repetir(contrasena)]);
  const salida = new Uint8Array(n);
  let hecho = 0;
  for (;;) {
    let a = await resumen(r, unir([d, i]));
    for (let k = 1; k < iteraciones; k += 1) a = await resumen(r, a);
    const toma = Math.min(n - hecho, u);
    salida.set(a.subarray(0, toma), hecho);
    hecho += toma;
    if (hecho >= n) return salida;
    const b = new Uint8Array(v);
    for (let k = 0; k < v; k += 1) b[k] = a[k % u];
    for (let j = 0; j < i.length; j += v) {
      let acarreo = 1;
      for (let k = v - 1; k >= 0; k -= 1) {
        const s = i[j + k] + b[k] + acarreo;
        i[j + k] = s & 0xff;
        acarreo = s >> 8;
      }
    }
  }
}

/** Formas de escribir la contraseña: PKCS #12 la quiere en UTF-16 con dos ceros al final; PBES2, en UTF-8. */
function formasContrasena(c) {
  const utf8 = new TextEncoder().encode(c);
  const bmp = new Uint8Array(c.length * 2 + 2);
  for (let i = 0; i < c.length; i += 1) { const x = c.charCodeAt(i); bmp[2 * i] = x >> 8; bmp[2 * i + 1] = x & 0xff; }
  const formas = [{ bmp, utf8 }];
  if (/[^\x00-\x7f]/.test(c)) {
    // Programas antiguos convierten cada byte UTF-8 por separado.
    const raro = new Uint8Array(utf8.length * 2 + 2);
    utf8.forEach((b, i) => { raro[2 * i + 1] = b; });
    formas.push({ bmp: raro, utf8 });
  }
  if (c === '') formas.push({ bmp: new Uint8Array(0), utf8 });
  return formas;
}

/* ---------------------------------------------------------- descifrado */

function quitarRelleno(datos, bloque) {
  const n = datos[datos.length - 1];
  if (!datos.length || n < 1 || n > bloque || n > datos.length) throw errorContrasena();
  for (let i = datos.length - n; i < datos.length; i += 1) if (datos[i] !== n) throw errorContrasena();
  return datos.subarray(0, datos.length - n);
}

async function descifrar(algoritmo, datos, forma) {
  const [nodoOid, parametros] = hijos(algoritmo);
  const id = oid(nodoOid);
  const pbe = PBE12[id];
  if (pbe) {
    const [sal, iter] = hijos(parametros);
    const r = RESUMENES[OID.sha1];
    const it = entero(iter);
    const clave = await derivar12(r, forma.bmp, octetos(sal), it, 1, pbe.clave);
    if (pbe.cifrado === 'rc4') return rc4(clave, datos);
    const iv = await derivar12(r, forma.bmp, octetos(sal), it, 2, 8);
    if (datos.length % 8) throw errorContrasena();
    const plano = pbe.cifrado === '3des' ? descifrar3des(clave, iv, datos) : descifrarRc2(clave, pbe.bits, iv, datos);
    return quitarRelleno(plano, 8);
  }
  if (id === OID.pbes2) {
    const [kdf, esquema] = hijos(parametros);
    const [kdfOid, kdfParam] = hijos(kdf);
    if (oid(kdfOid) !== OID.pbkdf2) throw new ErrorFirma('no-admitido', 'Este certificado usa una protección que no puedo abrir aquí.');
    const p = hijos(kdfParam);
    const sal = octetos(p[0]);
    const iteraciones = entero(p[1]);
    let prf = 'SHA-1';
    for (const extra of p.slice(2)) if (extra.etiqueta === 0x10) prf = PRF[oid(hijos(extra)[0])] || '';
    const [cifOid, iv] = hijos(esquema);
    const cif = CIFRADOS_PBES2[oid(cifOid)];
    if (!cif || !prf) throw new ErrorFirma('no-admitido', 'Este certificado usa un cifrado que no puedo abrir aquí.');
    const base = await sutil().importKey('raw', forma.utf8, 'PBKDF2', false, ['deriveBits']);
    const clave = new Uint8Array(await sutil().deriveBits({ name: 'PBKDF2', salt: sal, iterations: iteraciones, hash: prf }, base, cif.clave * 8));
    if (cif.cifrado === '3des') return quitarRelleno(descifrar3des(clave, octetos(iv), datos), 8);
    try {
      const k = await sutil().importKey('raw', clave, 'AES-CBC', false, ['decrypt']);
      return new Uint8Array(await sutil().decrypt({ name: 'AES-CBC', iv: octetos(iv) }, k, datos));
    } catch {
      throw errorContrasena();
    }
  }
  throw new ErrorFirma('no-admitido', 'Este certificado usa un cifrado que no puedo abrir aquí.');
}

/* ---------------------------------------------------------- certificados X.509 */

const NOMBRES = {
  '2.5.4.3': 'CN', '2.5.4.5': 'serialNumber', '2.5.4.42': 'G', '2.5.4.4': 'SN', '2.5.4.10': 'O', '2.5.4.11': 'OU', '2.5.4.6': 'C',
  '2.5.4.97': 'organizationIdentifier', '1.2.840.113549.1.9.1': 'E',
};

function leerNombre(nodo) {
  const campos = {};
  for (const rdn of hijos(nodo)) {
    for (const atv of hijos(rdn)) {
      const [tipo, val] = hijos(atv);
      const clave = NOMBRES[oid(tipo)];
      if (clave && !(clave in campos)) { try { campos[clave] = texto(val); } catch { /* campo raro */ } }
    }
  }
  return campos;
}

export function leerCertificado(der) {
  const raiz = leer(der);
  const [tbs] = hijos(raiz);
  const t = hijos(tbs);
  let i = 0;
  if (t[0].clase === 2 && t[0].etiqueta === 0) i = 1;
  const serie = t[i];
  const emisor = t[i + 2];
  const [desde, hasta] = hijos(t[i + 3]);
  const sujeto = t[i + 4];
  const spki = t[i + 5];
  const [algSpki, bitsClave] = hijos(spki);
  const algHijos = hijos(algSpki);
  let esCA = false;
  let usoClave = null;
  const ext = t.slice(i + 6).find((n) => n.clase === 2 && n.etiqueta === 3);
  if (ext) {
    for (const e of hijos(hijos(ext)[0])) {
      const partes = hijos(e);
      const id = oid(partes[0]);
      const contenido = leer(octetos(partes[partes.length - 1]));
      if (id === '2.5.29.19') {
        const bc = hijos(contenido);
        esCA = Boolean(bc[0] && bc[0].etiqueta === 1 && valor(bc[0])[0]);
      } else if (id === '2.5.29.15') {
        const v = valor(contenido);
        usoClave = { firma: Boolean(v[1] & 0x80), noRepudio: Boolean(v[1] & 0x40) };
      }
    }
  }
  const datosSujeto = leerNombre(sujeto);
  const datosEmisor = leerNombre(emisor);
  const nombre = datosSujeto.CN || [datosSujeto.G, datosSujeto.SN].filter(Boolean).join(' ') || datosSujeto.O || 'Titular sin nombre';
  return {
    der: codificado(raiz).slice(),
    serieDer: codificado(serie).slice(),
    serieHex: aHex(valor(serie)).replace(/^00(?=.)/, '').toUpperCase(),
    emisorDer: codificado(emisor).slice(),
    sujetoDer: codificado(sujeto).slice(),
    sujeto: datosSujeto,
    emisor: datosEmisor,
    nombre,
    nombreEmisor: datosEmisor.CN || datosEmisor.O || 'Emisor desconocido',
    desde: fecha(desde),
    hasta: fecha(hasta),
    algoritmoClave: oid(algHijos[0]),
    curva: algHijos[1]?.etiqueta === 6 ? CURVAS[oid(algHijos[1])] : null,
    clavePublica: valor(bitsClave).slice(1),
    esCA,
    usoClave,
  };
}

/** Módulo RSA o punto EC de la clave pública de un certificado, para emparejarlo con su clave privada. */
function huellaPublica(cert) {
  if (cert.algoritmoClave === OID.rsa) {
    const [n] = hijos(leer(cert.clavePublica));
    return sinCeros(valor(n));
  }
  return cert.clavePublica;
}

const sinCeros = (b) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i += 1; return b.subarray(i); };

/* ---------------------------------------------------------- claves privadas */

async function importarClave(pkcs8) {
  const [, alg, clave] = hijos(leer(pkcs8));
  const [algOid, algParam] = hijos(alg);
  const id = oid(algOid);
  const interior = leer(octetos(clave));
  if (id === OID.rsa) {
    const [, n] = hijos(interior);
    const claves = {};
    for (const hash of ['SHA-256', 'SHA-384', 'SHA-512']) {
      claves[hash] = await sutil().importKey('pkcs8', pkcs8, { name: 'RSASSA-PKCS1-v1_5', hash }, false, ['sign']);
    }
    return { tipo: 'RSA', claves, huella: sinCeros(valor(n)).slice(), bits: sinCeros(valor(n)).length * 8 };
  }
  if (id === OID.ec) {
    const curva = algParam?.etiqueta === 6 ? CURVAS[oid(algParam)] : null;
    if (!curva) throw new ErrorFirma('clave', 'La clave de este certificado usa una curva que no puedo usar para firmar aquí.');
    const partes = hijos(interior);
    const pub = partes.find((p) => p.clase === 2 && p.etiqueta === 1);
    const clave1 = await sutil().importKey('pkcs8', pkcs8, { name: 'ECDSA', namedCurve: curva }, false, ['sign']);
    return { tipo: 'EC', curva, clave: clave1, huella: pub ? valor(hijos(pub)[0]).slice(1) : null, bits: Number(curva.slice(2)) };
  }
  throw new ErrorFirma('clave', 'La clave de este certificado no es RSA ni de curva elíptica: no puedo firmar con ella.');
}

/* ---------------------------------------------------------- el archivo .p12 */

function atributos(bolsa) {
  const r = {};
  const lista = hijos(bolsa)[2];
  if (!lista) return r;
  for (const a of hijos(lista)) {
    const [tipo, valores] = hijos(a);
    if (oid(tipo) === OID.localKeyId) r.idLocal = octetos(hijos(valores)[0]);
  }
  return r;
}

async function leerBolsas(contenido, forma, salida) {
  for (const bolsa of hijos(leer(contenido))) {
    const [tipo, envoltorio] = hijos(bolsa);
    const id = oid(tipo);
    const cuerpo = hijos(envoltorio)[0];
    const attr = atributos(bolsa);
    if (id === OID.certBag) {
      const [certTipo, certValor] = hijos(cuerpo);
      if (oid(certTipo) === OID.x509) salida.certificados.push({ der: octetos(hijos(certValor)[0]), idLocal: attr.idLocal });
    } else if (id === OID.keyBag) {
      salida.claves.push({ pkcs8: codificado(cuerpo).slice(), idLocal: attr.idLocal });
    } else if (id === OID.shroudedKeyBag) {
      const [alg, cifrado] = hijos(cuerpo);
      salida.claves.push({ pkcs8: await descifrar(alg, octetos(cifrado), forma), idLocal: attr.idLocal });
    } else if (id === OID.safeContentsBag) {
      await leerBolsas(codificado(cuerpo), forma, salida);
    }
  }
}

async function comprobarMac(pfx, autenticado, formas) {
  const mac = pfx[2];
  if (!mac || mac.etiqueta !== 0x10) return null;
  const [digestInfo, sal, iter] = hijos(mac);
  const [alg, esperado] = hijos(digestInfo);
  const r = RESUMENES[oid(hijos(alg)[0])];
  if (!r) return null;
  const iteraciones = iter ? entero(iter) : 1;
  for (const forma of formas) {
    const clave = await derivar12(r, forma.bmp, octetos(sal), iteraciones, 3, r.u);
    const k = await sutil().importKey('raw', clave, { name: 'HMAC', hash: r.nombre }, false, ['sign']);
    const calculado = new Uint8Array(await sutil().sign('HMAC', k, autenticado));
    if (igualesBytes(calculado, octetos(esperado))) return forma;
  }
  throw errorContrasena();
}

/** Ordena la cadena: el certificado del titular primero y después quien lo emitió, hasta la raíz si está. */
function cadenaDe(titular, todos) {
  const cadena = [titular];
  let actual = titular;
  for (let n = 0; n < 8; n += 1) {
    if (igualesBytes(actual.emisorDer, actual.sujetoDer)) break;
    const siguiente = todos.find((c) => !cadena.includes(c) && igualesBytes(c.sujetoDer, actual.emisorDer));
    if (!siguiente) break;
    cadena.push(siguiente);
    actual = siguiente;
  }
  return cadena;
}

/**
 * Abre un .p12 / .pfx. Devuelve la identidad para firmar:
 * { tipo, claves | clave, curva, bits, certificado, cadena }
 */
export async function abrirP12(bytes, contrasena) {
  let pfx;
  let autenticado;
  try {
    pfx = hijos(leer(bytes));
    const [tipo, contenido] = hijos(pfx[1]);
    if (oid(tipo) !== OID.data) throw new ErrorFirma('no-admitido', 'Este certificado está protegido con un método que no puedo abrir aquí.');
    autenticado = octetos(hijos(contenido)[0]);
  } catch (e) {
    if (e instanceof ErrorFirma) throw e;
    throw new ErrorFirma('formato', 'El archivo no tiene el formato de un certificado .p12 o .pfx, o está dañado.');
  }
  const formas = formasContrasena(String(contrasena ?? ''));
  const buena = await comprobarMac(pfx, autenticado, formas);
  const probar = buena ? [buena] : formas;

  let datos = null;
  let ultimoError = null;
  for (const forma of probar) {
    const salida = { certificados: [], claves: [] };
    try {
      for (const info of hijos(leer(autenticado))) {
        const [tipo, cuerpo] = hijos(info);
        const id = oid(tipo);
        if (id === OID.data) {
          await leerBolsas(octetos(hijos(cuerpo)[0]), forma, salida);
        } else if (id === OID.encryptedData) {
          const [, eci] = hijos(hijos(cuerpo)[0]);
          const partes = hijos(eci);
          const cifrado = partes.find((p) => p.clase === 2 && p.etiqueta === 0);
          if (!cifrado) continue;
          await leerBolsas(await descifrar(partes[1], octetos(cifrado), forma), forma, salida);
        }
      }
      datos = salida;
      break;
    } catch (e) {
      ultimoError = e;
    }
  }
  if (!datos) {
    // Con la contraseña comprobada, el fallo es del archivo. Sin comprobación, lo más probable es la contraseña.
    if (ultimoError instanceof ErrorFirma && (buena || ultimoError.tipo === 'no-admitido')) throw ultimoError;
    if (buena) throw new ErrorFirma('formato', 'El archivo del certificado está dañado y no puedo leerlo.');
    throw errorContrasena();
  }
  if (!datos.claves.length) throw new ErrorFirma('sin-clave', 'Este archivo trae certificados pero no la clave privada. Vuelve a exportarlo marcando «Exportar la clave privada».');

  const certificados = [];
  for (const c of datos.certificados) {
    try { certificados.push({ ...leerCertificado(c.der), idLocal: c.idLocal }); } catch { /* un certificado ilegible no impide los demás */ }
  }
  if (!certificados.length) throw new ErrorFirma('sin-certificado', 'Este archivo trae la clave pero no el certificado. Vuelve a exportarlo desde tu navegador o desde el almacén de certificados.');

  for (const k of datos.claves) {
    let clave;
    try {
      clave = await importarClave(k.pkcs8);
    } catch (e) {
      if (e instanceof ErrorFirma) throw e;
      throw new ErrorFirma('clave', 'No he podido preparar la clave de este certificado para firmar. Prueba a exportarlo de nuevo.');
    } finally {
      if (k.pkcs8 instanceof Uint8Array) k.pkcs8.fill(0);
    }
    const titular = (k.idLocal && certificados.find((c) => c.idLocal && igualesBytes(c.idLocal, k.idLocal)))
      || (clave.huella && certificados.find((c) => igualesBytes(huellaPublica(c), clave.huella)))
      || (certificados.filter((c) => !c.esCA).length === 1 ? certificados.find((c) => !c.esCA) : null);
    if (!titular) continue;
    delete clave.huella;
    return { ...clave, certificado: titular, cadena: cadenaDe(titular, certificados) };
  }
  throw new ErrorFirma('sin-certificado', 'No encuentro el certificado que corresponde a la clave de este archivo.');
}
