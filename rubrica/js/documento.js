// El expediente: el documento abierto en la mesa y sus versiones anteriores.
// Los bytes viven solo en la memoria de esta pestaña.

import {
  abrirPdf, cerrarPdf, tipoDeArchivo, textoNoPdf, contarFirmasCert, ErrorRubrica, traducirError,
} from './motor.js';
import { nombreBase } from './util.js';

const bus = new EventTarget();
const historial = [];
const HISTORIAL_MAX = 5;
const HISTORIAL_BYTES_MAX = 220 * 1024 * 1024;

let actual = null;
let contador = 0;
let pedirContrasena = null;

export function configurar(opciones) {
  pedirContrasena = opciones.pedirContrasena || null;
}

export const doc = () => actual;
export const hayVersionAnterior = () => historial.length > 0;
export const ultimaVersion = () => historial[historial.length - 1] || null;

export function escuchar(fn) {
  const manejador = (e) => fn(e.detail);
  bus.addEventListener('cambio', manejador);
  return () => bus.removeEventListener('cambio', manejador);
}

function avisar(motivo) {
  bus.dispatchEvent(new CustomEvent('cambio', { detail: { doc: actual, motivo } }));
}

async function construir(bytes, nombre, raiz) {
  const tipo = tipoDeArchivo(bytes);
  if (tipo !== 'pdf') throw new ErrorRubrica('no-pdf', textoNoPdf(tipo, nombre));
  const { pdf, contrasena } = await abrirPdf(bytes, { pedirContrasena });
  let info = {};
  let tieneXmp = false;
  try {
    const meta = await pdf.getMetadata();
    info = meta?.info || {};
    tieneXmp = Boolean(meta?.metadata);
  } catch { /* sin metadatos legibles */ }
  contador += 1;
  return {
    nombre,
    raiz: raiz || nombreBase(nombre),
    bytes,
    pdf,
    paginas: pdf.numPages,
    tamano: bytes.length,
    firmas: contarFirmasCert(bytes),
    protegido: Boolean(info.EncryptFilterName) || Boolean(contrasena),
    contrasena,
    info,
    tieneXmp,
    version: contador,
  };
}

function soltar(d) {
  if (d?.pdf) cerrarPdf(d.pdf);
}

/** Abre un documento nuevo en la mesa. Borra las versiones anteriores del documento previo. */
export async function abrirBytes(bytes, nombre) {
  let nuevo;
  try {
    nuevo = await construir(bytes, nombre);
  } catch (e) {
    throw traducirError(e);
  }
  soltar(actual);
  historial.length = 0;
  actual = nuevo;
  avisar('abierto');
  return actual;
}

export async function abrirArchivo(archivo) {
  let bytes;
  try {
    bytes = new Uint8Array(await archivo.arrayBuffer());
  } catch (e) {
    throw traducirError(e);
  }
  return abrirBytes(bytes, archivo.name);
}

/** Sustituye el documento por el resultado de una herramienta y guarda la versión anterior. */
export async function reemplazar(bytes, sufijo, etiqueta, nombreCompleto) {
  const raiz = actual?.raiz || (nombreCompleto ? nombreBase(nombreCompleto) : 'documento');
  const nombre = nombreCompleto || `${raiz}-${sufijo}.pdf`;
  const nuevo = await construir(bytes, nombre, raiz);
  if (actual) {
    historial.push({ nombre: actual.nombre, raiz: actual.raiz, bytes: actual.bytes, etiqueta });
    while (historial.length > HISTORIAL_MAX
      || historial.reduce((s, v) => s + v.bytes.length, 0) > HISTORIAL_BYTES_MAX) {
      historial.shift();
    }
    soltar(actual);
  }
  actual = nuevo;
  avisar('resultado');
  return actual;
}

export async function deshacer() {
  const previa = historial.pop();
  if (!previa) return null;
  try {
    const d = await construir(previa.bytes, previa.nombre, previa.raiz);
    soltar(actual);
    actual = d;
    avisar('deshecho');
    return previa;
  } catch (e) {
    historial.push(previa);
    throw traducirError(e);
  }
}

export function cerrar() {
  soltar(actual);
  actual = null;
  historial.length = 0;
  avisar('cerrado');
}

/* ---------------------------------------------------------- tamaños de página */

const cacheTamanos = new WeakMap();

/** Tamaño visible (ya girado) de una página, en puntos. Se guarda para no preguntar dos veces. */
export async function tamanoPagina(d, numero) {
  let mapa = cacheTamanos.get(d.pdf);
  if (!mapa) { mapa = new Map(); cacheTamanos.set(d.pdf, mapa); }
  if (!mapa.has(numero)) {
    mapa.set(numero, d.pdf.getPage(numero).then((p) => {
      const vp = p.getViewport({ scale: 1 });
      return { ancho: vp.width, alto: vp.height, giro: p.rotate };
    }));
  }
  return mapa.get(numero);
}
