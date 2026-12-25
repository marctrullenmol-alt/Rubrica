// La mesa de trabajo: carril de herramientas, escenario, inspector y bandeja de resultados.

import * as documento from './documento.js';
import { pintarPagina } from './motor.js';
import {
  $, $$, h, svg, icono, plural, formatoBytes, descargar, anunciar, nota, movimientoReducido,
} from './util.js';
import { esTactil } from './tactil.js';

import resumen from './herramientas/resumen.js';
import unir from './herramientas/unir.js';
import extraer from './herramientas/extraer.js';
import organizar from './herramientas/organizar.js';
import marcar from './herramientas/marcar.js';
import datos from './herramientas/datos.js';
import rubricar from './herramientas/rubricar.js';
import certificado from './herramientas/certificado.js';

export const HERRAMIENTAS = { resumen, unir, extraer, organizar, marcar, datos, rubricar, certificado };

const SIGUIENTES = [
  { id: 'certificado', texto: 'Firmar con certificado', destacado: true },
  { id: 'rubricar', texto: 'Rubricar' },
  { id: 'marcar', texto: 'Marcar y numerar' },
  { id: 'organizar', texto: 'Organizar' },
  { id: 'extraer', texto: 'Extraer páginas' },
  { id: 'unir', texto: 'Unir con otro PDF' },
  { id: 'datos', texto: 'Revisar datos' },
];

let ctxApp = null;
let activa = null;
let instancia = null;
let resultado = null;

const escenario = () => $('#escenario');
const inspector = () => $('[data-inspector]');
const bandeja = () => $('[data-resultado]');

// En pantallas estrechas la mesa va en una sola columna y se desplaza la página entera.
const apilada = () => window.matchMedia('(max-width: 860px)').matches;

/** Salta sin animación: la página tiene desplazamiento suave en el CSS y aquí el contenido acaba de cambiar. */
function saltarA(y) {
  const raiz = document.documentElement;
  const previo = raiz.style.scrollBehavior;
  raiz.style.scrollBehavior = 'auto';
  window.scrollTo(0, Math.max(0, y));
  raiz.style.scrollBehavior = previo;
}

/** Lleva la página a `el`, dejándolo justo debajo de la cabecera fija de la mesa. */
function irDebajoDeLaCabecera(el) {
  const alto = $('.mesa-barra')?.getBoundingClientRect().height || 0;
  saltarA(el.getBoundingClientRect().top + window.scrollY - alto - 8);
}

/** En el móvil, el carril es una fila que se desliza: la herramienta activa tiene que verse. */
function mostrarEnCarril(item) {
  const carril = $('[data-carril]');
  if (!item || !carril || carril.scrollWidth <= carril.clientWidth + 1) return;
  const c = carril.getBoundingClientRect();
  const a = item.getBoundingClientRect();
  if (a.left >= c.left && a.right <= c.right) return;
  carril.scrollTo({
    left: carril.scrollLeft + (a.left + a.width / 2) - (c.left + c.width / 2),
    behavior: movimientoReducido() ? 'auto' : 'smooth',
  });
}

export function iniciarMesa(opciones) {
  ctxApp = opciones;
  documento.escuchar(({ motivo }) => {
    pintarExpediente();
    if (motivo !== 'resultado') limpiarResultado();
    if (activa) montar(activa.id, { conservarFoco: true });
  });
  $('[data-deshacer]')?.addEventListener('click', async () => {
    const previa = documento.ultimaVersion();
    try {
      await documento.deshacer();
      anunciar(previa?.etiqueta ? `Has vuelto a la versión anterior a: ${previa.etiqueta}.` : 'Has vuelto a la versión anterior.');
    } catch (e) {
      ctxApp.avisarError?.(e);
    }
  });
  pintarExpediente();
}

export const herramientaActual = () => activa?.id || null;

export function mostrar(id) {
  const herramienta = HERRAMIENTAS[id] ? id : 'resumen';
  if (activa?.id === herramienta && instancia) return;
  const cambio = Boolean(activa);
  if (activa && activa.id !== herramienta) limpiarResultado();
  montar(herramienta);
  // Desde el resultado, al final de la página, la herramienta nueva se ve desde el principio.
  if (cambio && apilada() && window.scrollY > 0) saltarA(0);
}

/** Vuelve a montar la herramienta activa (por ejemplo, tras un error al abrir un archivo). */
export function remontar() {
  if (activa) montar(activa.id, { conservarFoco: true });
}

/** Al volver a la portada se desmonta todo, para que nada siga trabajando escondido. */
export function ocultar() {
  try { instancia?.desmontar?.(); } catch (e) { console.warn(e); }
  instancia = null;
  activa = null;
  limpiarResultado();
  escenario()?.replaceChildren();
  inspector()?.replaceChildren();
}

function montar(id, { conservarFoco = false } = {}) {
  try { instancia?.desmontar?.(); } catch (e) { console.warn(e); }
  instancia = null;
  activa = HERRAMIENTAS[id];
  for (const a of $$('[data-herramienta]')) {
    if (a.dataset.herramienta === id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  mostrarEnCarril($(`[data-herramienta="${id}"]`));
  escenario().replaceChildren();
  escenario().scrollTop = 0;
  escenario().setAttribute('aria-label', activa.etiquetaEscenario || 'Documento');
  inspector().replaceChildren();
  document.title = `${activa.titulo} · Rúbrica`;
  instancia = activa.montar({
    escenario: escenario(),
    inspector: inspector(),
    irA: (destino) => { location.hash = destino === 'resumen' ? '#/mesa' : `#/mesa/${destino}`; },
    abrirSelector: ctxApp.abrirSelector,
    abrirEjemplo: ctxApp.abrirEjemplo,
    avisarError: ctxApp.avisarError,
  }) || {};
  if (!conservarFoco) {
    const titulo = inspector().querySelector('[data-titulo-herramienta]');
    if (titulo && document.activeElement && document.activeElement !== document.body) titulo.focus({ preventScroll: true });
  }
}

/** Archivos soltados con la mesa abierta: la herramienta activa decide si los quiere. */
export function soltarArchivos(archivos) {
  return Boolean(instancia?.alSoltarArchivos?.(archivos));
}

/* ---------------------------------------------------------- expediente (cabecera de la mesa) */

function pintarExpediente() {
  const el = $('[data-expediente]');
  const d = documento.doc();
  const deshacer = $('[data-deshacer]');
  if (deshacer) {
    deshacer.hidden = !documento.hayVersionAnterior();
    const previa = documento.ultimaVersion();
    deshacer.title = previa?.etiqueta ? `Deshacer: ${previa.etiqueta}` : 'Volver a la versión anterior';
  }
  if (!el) return;
  if (!d) {
    el.replaceChildren(h('span', { class: 'expediente-vacio' }, 'Ningún documento abierto'));
    return;
  }
  el.replaceChildren(...[
    h('span', { class: 'expediente-nombre', title: d.nombre }, d.nombre),
    h('span', { class: 'expediente-meta' }, `${plural(d.paginas, 'página', 'páginas')} · ${formatoBytes(d.tamano)}`),
    d.firmas ? h('span', { class: 'expediente-sello' }, d.firmas === 1 ? 'firmado' : `${d.firmas} firmas`) : null,
    d.protegido ? h('span', { class: 'expediente-sello aviso' }, 'protegido') : null,
  ].filter(Boolean));
}

/* ---------------------------------------------------------- bandeja de resultados */

export function limpiarResultado() {
  resultado = null;
  const b = bandeja();
  if (b) { b.hidden = true; b.replaceChildren(); }
}

/**
 * r: { tipo: 'pdf' | 'zip', nombre, bytes?, blob?, titulo, detalle, firmado?, desde }
 * Un resultado PDF ya es el documento de la mesa: los botones de «Seguir» solo cambian de herramienta.
 */
export function mostrarResultado(r) {
  resultado = r;
  const b = bandeja();
  const mini = h('div', { class: 'resultado-mini' });
  const cabeza = h('div', { class: 'resultado-cabecera' },
    mini,
    h('div', {},
      h('p', { class: 'title-3', tabindex: '-1', 'data-resultado-titulo': '' }, r.titulo || 'Listo'),
      h('p', { class: 'resultado-nombre caption-2' }, r.nombre),
      r.detalle ? h('p', { class: 'caption-5' }, r.detalle) : null));
  const descargarBoton = h('button', {
    class: 'boton boton-primario boton-ancho', type: 'button',
    onclick: () => descargar(r.blob || r.bytes, r.nombre, r.tipo === 'zip' ? 'application/zip' : 'application/pdf'),
  }, icono('i-descargar'), r.tipo === 'zip' ? 'Descargar ZIP' : 'Descargar PDF');
  const cerrar = h('button', { class: 'boton-icono resultado-cerrar', type: 'button', 'aria-label': 'Cerrar este aviso', onclick: limpiarResultado }, icono('i-cerrar'));
  const arriba = h('div', { class: 'resultado-arriba' },
    r.firmado
      ? svg('svg', { class: 'resultado-trazo', viewBox: '0 0 300 120', 'aria-hidden': 'true' }, svg('use', { href: '#i-rubrica' }))
      : h('p', { class: 'caption-3' }, r.tipo === 'zip' ? 'Archivos listos' : 'Resultado'),
    cerrar);

  const partes = [arriba, cabeza, descargarBoton];
  if (r.tipo === 'pdf' && !r.firmado) {
    const opciones = SIGUIENTES.filter((s) => s.id !== r.desde);
    const destacada = opciones.find((s) => s.destacado);
    const resto = opciones.filter((s) => !s.destacado).map((s) => h('a', { class: 'ficha', href: `#/mesa/${s.id}` }, s.texto));
    partes.push(h('nav', { class: 'siguiente', 'aria-label': 'Seguir con este resultado' },
      h('p', {}, 'Seguir con este resultado, sin descargarlo'),
      destacada ? h('a', { class: 'boton boton-secundario boton-ancho siguiente-destacado', href: `#/mesa/${destacada.id}` }, icono('i-certificado'), destacada.texto) : null,
      h('div', { class: 'fichas' }, resto)));
  }
  if (r.firmado) {
    partes.push(nota('No cambies este PDF con otras herramientas: cualquier cambio invalidaría la firma. Otra firma con certificado sí puedes añadirla. Si necesitas otro cambio, hazlo sobre la versión anterior y vuelve a firmar.', { tipo: 'aviso' }));
  }
  if (r.tipo === 'zip') {
    partes.push(h('p', { class: 'caption-5' }, 'El documento de la mesa no cambia. Para seguir con uno de estos archivos, descomprímelo y ábrelo aquí.'));
  }
  b.replaceChildren(h('div', { class: 'resultado' }, ...partes));
  b.hidden = false;
  $('#inspector').scrollTop = 0;
  b.querySelector('[data-resultado-titulo]')?.focus({ preventScroll: true });
  if (apilada()) irDebajoDeLaCabecera(b);
  anunciar(`${r.titulo || 'Listo'}: ${r.nombre}.`);

  const d = documento.doc();
  if (r.tipo === 'pdf' && d) {
    const lienzo = h('canvas', { 'aria-hidden': 'true' });
    pintarPagina(d.pdf, 1, lienzo, 60, { maxAlto: 80 })
      .then((x) => { if (x) mini.replaceChildren(lienzo); })
      .catch(() => {});
  } else {
    mini.append(icono('i-zip', 'resultado-icono'));
  }
}

/* ---------------------------------------------------------- piezas comunes para herramientas */

export function vacio(raiz, { titulo = 'Abre un PDF para empezar', texto = null, extra = null, sinEjemplo = false } = {}) {
  texto ??= esTactil()
    ? 'Elígelo entre tus archivos. No se sube a ningún sitio.'
    : 'Arrástralo aquí o elígelo de tu equipo. No se sube a ningún sitio.';
  const hoja = h('div', { class: 'vacio-hoja' },
    icono('i-abrir'),
    h('h2', { class: 'heading-6' }, titulo),
    h('p', { class: 'body-6' }, texto),
    h('div', { class: 'vacio-acciones' },
      h('button', { class: 'boton boton-primario', type: 'button', onclick: () => ctxApp.abrirSelector() }, icono('i-abrir'), 'Abrir un PDF'),
      sinEjemplo ? null : h('button', { class: 'boton-enlace', type: 'button', onclick: () => ctxApp.abrirEjemplo() }, 'Usar el documento de ejemplo')),
    extra);
  raiz.replaceChildren(h('div', { class: 'vacio' }, hoja));
  return hoja;
}

export function cargando(raiz, texto = 'Preparando…') {
  const etiqueta = h('p', { class: 'body-6' }, texto);
  const barra = h('i');
  const progreso = h('div', { class: 'progreso', hidden: true }, barra);
  raiz.replaceChildren(h('div', { class: 'cargando', role: 'status' },
    svg('svg', { class: 'trazo-carga', viewBox: '0 0 300 120', 'aria-hidden': 'true' }, svg('use', { href: '#i-rubrica' })),
    etiqueta, progreso));
  return {
    texto: (t) => { etiqueta.textContent = t; },
    progreso: (p) => { progreso.hidden = false; barra.style.setProperty('--p', String(Math.max(0, Math.min(1, p)))); },
  };
}

/** Avisos del documento que conviene ver antes de usar una herramienta. */
export function avisosDoc(d, { modifica = true } = {}) {
  const avisos = [];
  if (!d) return avisos;
  if (d.protegido && modifica) {
    avisos.push(nota([
      h('strong', {}, 'Este PDF está protegido. '),
      'Rúbrica puede mostrarlo, pero no modificarlo. Ábrelo en tu lector habitual, elige Imprimir y luego Guardar como PDF: tendrás una copia sin protección.',
    ], { tipo: 'peligro', icono: 'i-candado' }));
  }
  if (d.firmas && modifica) {
    avisos.push(nota([
      h('strong', {}, d.firmas === 1 ? 'Ya está firmado con certificado. ' : `Ya tiene ${d.firmas} firmas con certificado. `),
      'Si lo modificas, esa firma dejará de ser válida. Haz los cambios antes de firmar, sobre una copia sin firmar.',
    ], { tipo: 'aviso' }));
  }
  return avisos;
}
