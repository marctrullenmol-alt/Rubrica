// Rúbrica: arranque, rutas (#/ portada, #/mesa/herramienta), tema, archivos y contraseñas.

import * as documento from './js/documento.js';
import { cargarMotor, traducirError } from './js/motor.js';
import {
  iniciarMesa, mostrar as mostrarHerramienta, soltarArchivos, remontar, ocultar as ocultarMesa, cargando, herramientaActual,
} from './js/mesa.js';
import { iniciarPortada, portadaActiva } from './js/portada.js';
import { iniciarFondo } from './js/fondo.js';
import { iniciarRegistro } from './js/registro.js';
import { crearEjemplo } from './js/ejemplo.js';
import {
  $, $$, h, icono, anunciar, movimientoReducido,
} from './js/util.js';
import { esTactil, esTelefono } from './js/tactil.js';

const TITULO = document.title;
const portadaEl = $('#portada-app');
const mesaEl = $('#mesa');
const fondoEl = $('[data-fondo]');
const entradaPdf = $('#entrada-pdf');

/* ---------------------------------------------------------- avisos */

let avisoEl = null;
function mostrarAviso(texto, tipo = 'error') {
  avisoEl?.remove();
  const cerrar = h('button', { class: 'boton-icono', type: 'button', 'aria-label': 'Cerrar el aviso', onclick: () => avisoEl?.remove() }, icono('i-cerrar'));
  avisoEl = h('div', { class: `aviso-global aviso-${tipo}`, role: tipo === 'error' ? 'alert' : 'status' },
    icono(tipo === 'error' ? 'i-aviso' : 'i-ok'), h('p', {}, texto), cerrar);
  document.body.append(avisoEl);
  if (tipo !== 'error') {
    const este = avisoEl;
    setTimeout(() => este.remove(), 6000);
  }
}

function avisarError(e) {
  const err = traducirError(e);
  if (err.tipo === 'cancelado') {
    mostrarAviso('No se ha abierto: hace falta la contraseña del PDF.', 'info');
    return;
  }
  if (!['danado', 'contrasena', 'protegido', 'memoria', 'no-pdf', 'estructura', 'motor'].includes(err.tipo)) console.error(err.causa || e);
  mostrarAviso(err.message, 'error');
}

/* ---------------------------------------------------------- tema */

function aplicarTema(t) {
  document.documentElement.dataset.theme = t;
  for (const b of $$('[data-tema]')) {
    b.setAttribute('aria-label', t === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro');
    b.querySelector('use')?.setAttribute('href', t === 'dark' ? '#i-sol' : '#i-luna');
  }
  for (const m of $$('meta[name="theme-color"]')) m.setAttribute('content', t === 'dark' ? '#151823' : '#eff0ec');
}

function iniciarTema() {
  aplicarTema(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  for (const b of $$('[data-tema]')) {
    b.addEventListener('click', () => {
      const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('rubrica-tema', t); } catch { /* modo privado */ }
      aplicarTema(t);
    });
  }
}

/* ---------------------------------------------------------- textos para pantallas táctiles */

// En el móvil no se sueltan archivos sobre la página, y el equipo no es un ordenador.
function adaptarTextos() {
  if (esTactil()) for (const el of $$('[data-texto-tactil]')) el.textContent = el.dataset.textoTactil;
  if (esTelefono()) for (const el of $$('[data-texto-movil]')) el.textContent = el.dataset.textoMovil;
}

/* ---------------------------------------------------------- rutas */

function ruta() {
  const hash = decodeURIComponent(location.hash || '');
  if (hash === '#/mesa' || hash.startsWith('#/mesa/')) return { vista: 'mesa', herramienta: hash.slice(7) || 'resumen' };
  return { vista: 'portada', ancla: hash && !hash.startsWith('#/') ? hash : null };
}

const enMesa = () => !mesaEl.hidden;

function enrutar() {
  const r = ruta();
  if (r.vista === 'mesa') {
    if (!enMesa()) {
      portadaEl.hidden = true;
      mesaEl.hidden = false;
      fondoEl.hidden = true;
      document.body.classList.add('en-mesa');
      portadaActiva(false);
      window.scrollTo(0, 0);
    }
    mostrarHerramienta(r.herramienta);
    return;
  }
  if (enMesa()) {
    ocultarMesa();
    mesaEl.hidden = true;
    portadaEl.hidden = false;
    fondoEl.hidden = false;
    document.body.classList.remove('en-mesa');
    portadaActiva(true);
    document.title = TITULO;
  }
  if (r.ancla) {
    const destino = document.getElementById(r.ancla.slice(1));
    destino?.scrollIntoView({ behavior: 'auto' });
  } else if (location.hash === '#/') {
    window.scrollTo(0, 0);
  }
}

function irA(destino) {
  if (location.hash !== destino) location.hash = destino;
  enrutar();
}

/* ---------------------------------------------------------- abrir documentos */

async function abrirUno(archivo) {
  if (!enMesa()) irA('#/mesa');
  const carga = cargando($('#escenario'), `Abriendo ${archivo.name}…`);
  try {
    await cargarMotor();
    carga.texto(`Leyendo ${archivo.name}…`);
    await documento.abrirArchivo(archivo);
    anunciar(`${archivo.name} abierto. ${documento.doc().paginas} páginas.`);
  } catch (e) {
    remontar();
    avisarError(e);
  }
}

async function abrirArchivos(lista, { herramientaPrimero = true } = {}) {
  const archivos = [...lista].filter(Boolean);
  if (!archivos.length) return;
  // Lo que se suelta encima de la mesa puede quererlo la herramienta abierta (Unir lo añade a su lista).
  // El botón «Abrir PDF» siempre abre en la mesa.
  if (herramientaPrimero && enMesa() && soltarArchivos(archivos)) return;
  if (archivos.length > 1) {
    irA('#/mesa/unir');
    soltarArchivos(archivos);
    return;
  }
  await abrirUno(archivos[0]);
}

async function abrirEjemplo() {
  if (!enMesa()) irA('#/mesa');
  const carga = cargando($('#escenario'), 'Preparando el documento de ejemplo…');
  try {
    const bytes = await crearEjemplo();
    carga.texto('Abriendo el ejemplo…');
    await documento.abrirBytes(bytes, 'solicitud-de-ejemplo.pdf');
    anunciar('Documento de ejemplo abierto. Tiene 3 páginas.');
  } catch (e) {
    remontar();
    avisarError(e);
  }
}

const abrirSelector = () => entradaPdf.click();

/* ---------------------------------------------------------- contraseña */

function pedirContrasena(incorrecta) {
  return new Promise((resolver) => {
    const dialogo = $('[data-dialogo-clave]');
    const entrada = $('[data-clave-entrada]');
    const error = $('[data-clave-error]');
    const abrir = $('[data-clave-abrir]');
    const cancelar = $('[data-clave-cancelar]');
    error.hidden = !incorrecta;
    entrada.value = '';
    if (incorrecta) entrada.setAttribute('aria-invalid', 'true');
    else entrada.removeAttribute('aria-invalid');

    function terminar(valor) {
      abrir.removeEventListener('click', alAbrir);
      cancelar.removeEventListener('click', alCancelar);
      entrada.removeEventListener('keydown', alTeclear);
      dialogo.removeEventListener('cancel', alEscape);
      if (dialogo.open) dialogo.close();
      resolver(valor);
    }
    function alAbrir() { if (entrada.value) terminar(entrada.value); else entrada.focus(); }
    function alCancelar() { terminar(null); }
    function alTeclear(e) { if (e.key === 'Enter') { e.preventDefault(); alAbrir(); } }
    function alEscape(e) { e.preventDefault(); terminar(null); }

    abrir.addEventListener('click', alAbrir);
    cancelar.addEventListener('click', alCancelar);
    entrada.addEventListener('keydown', alTeclear);
    dialogo.addEventListener('cancel', alEscape);
    dialogo.showModal();
    entrada.focus();
  });
}

/* ---------------------------------------------------------- arrastrar y soltar */

function iniciarSoltar() {
  const capa = $('[data-soltar]');
  let profundidad = 0;
  const conArchivos = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  window.addEventListener('dragenter', (e) => {
    if (!conArchivos(e)) return;
    e.preventDefault();
    profundidad += 1;
    capa.hidden = false;
  });
  window.addEventListener('dragover', (e) => {
    if (!conArchivos(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', (e) => {
    if (!conArchivos(e)) return;
    profundidad = Math.max(0, profundidad - 1);
    if (!profundidad) capa.hidden = true;
  });
  window.addEventListener('drop', (e) => {
    if (!conArchivos(e)) return;
    e.preventDefault();
    profundidad = 0;
    capa.hidden = true;
    abrirArchivos(e.dataTransfer.files);
  });
}

/* ---------------------------------------------------------- enlaces de la portada */

function iniciarEnlaces() {
  for (const b of $$('[data-abrir]')) b.addEventListener('click', abrirSelector);
  for (const b of $$('[data-ejemplo]')) b.addEventListener('click', abrirEjemplo);
  entradaPdf.addEventListener('change', () => {
    const archivos = [...entradaPdf.files];
    entradaPdf.value = '';
    abrirArchivos(archivos, { herramientaPrimero: false });
  });

  for (const a of $$('[data-desplazar]')) {
    a.addEventListener('click', (e) => {
      const destino = document.getElementById(a.getAttribute('href').slice(1));
      if (!destino) return;
      e.preventDefault();
      destino.scrollIntoView({ behavior: movimientoReducido() ? 'auto' : 'smooth', block: 'start' });
      const titulo = destino.querySelector('h2') || destino;
      if (!titulo.hasAttribute('tabindex')) titulo.setAttribute('tabindex', '-1');
      titulo.focus({ preventScroll: true });
      history.pushState(null, '', a.getAttribute('href'));
    });
  }

  // El enlace para saltar al contenido no cambia la ruta: solo mueve el foco.
  $('[data-saltar]')?.addEventListener('click', (e) => {
    e.preventDefault();
    const destino = enMesa() ? $('#escenario') : $('#principal');
    destino.focus();
    destino.scrollIntoView({ block: 'start' });
  });
}

/* ---------------------------------------------------------- arranque */

function arrancar() {
  adaptarTextos();
  iniciarTema();
  iniciarRegistro();
  iniciarFondo();
  iniciarPortada();
  documento.configurar({ pedirContrasena });
  iniciarMesa({ abrirSelector, abrirEjemplo, avisarError });
  iniciarEnlaces();
  iniciarSoltar();

  document.addEventListener('visibilitychange', () => document.body.classList.toggle('pausado', document.hidden));
  window.addEventListener('hashchange', enrutar);
  enrutar();

  // El motor de PDF se carga cuando la página está tranquila: así todo funciona sin conexión.
  const precargar = () => cargarMotor().catch(() => { /* se reintenta al usarlo */ });
  if ('requestIdleCallback' in window) requestIdleCallback(precargar, { timeout: 4000 });
  else setTimeout(precargar, 1500);

  // Por si una herramienta queda montada sin documento al volver atrás.
  window.addEventListener('pageshow', (e) => { if (e.persisted && enMesa() && !herramientaActual()) enrutar(); });
}

arrancar();
