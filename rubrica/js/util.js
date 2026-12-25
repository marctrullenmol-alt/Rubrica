// Utilidades pequeñas que comparten todas las piezas de Rúbrica.

export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

const PROPIEDADES = new Set([
  'value', 'checked', 'disabled', 'hidden', 'selected', 'textContent', 'htmlFor', 'tabIndex', 'type',
  'name', 'id', 'title', 'multiple', 'accept', 'min', 'max', 'step', 'placeholder', 'readOnly',
  'inputMode', 'autocomplete', 'spellcheck', 'maxLength', 'rows', 'href', 'download', 'src', 'alt',
]);

/** Crea un elemento: h('button', { class: 'boton', onclick }, 'Texto', otroNodo) */
export function h(etiqueta, props, ...hijos) {
  const el = document.createElement(etiqueta);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') {
        if (typeof v === 'string') el.setAttribute('style', v);
        else for (const [p, valor] of Object.entries(v)) el.style.setProperty(p, String(valor));
      } else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (PROPIEDADES.has(k)) el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  anadir(el, hijos);
  return el;
}

export function anadir(el, hijos) {
  for (const c of [hijos].flat(Infinity)) {
    if (c === null || c === undefined || c === false || c === true) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

const SVG = 'http://www.w3.org/2000/svg';
export function svg(etiqueta, atributos = {}, ...hijos) {
  const el = document.createElementNS(SVG, etiqueta);
  for (const [k, v] of Object.entries(atributos)) if (v !== undefined && v !== null) el.setAttribute(k, String(v));
  for (const c of hijos.flat(Infinity)) if (c) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

export function icono(id, clase) {
  const s = svg('svg', { 'aria-hidden': 'true', class: clase });
  s.append(svg('use', { href: `#${id}` }));
  return s;
}

export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
export const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
export const siguienteCuadro = () => new Promise((r) => requestAnimationFrame(() => r()));
export const movimientoReducido = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function rebote(fn, ms) {
  let t;
  const envuelta = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  envuelta.cancelar = () => clearTimeout(t);
  return envuelta;
}

export function plural(n, uno, varios) {
  return `${n.toLocaleString('es-ES')} ${n === 1 ? uno : varios}`;
}

export function formatoBytes(b) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.max(1, Math.round(b / 1024)).toLocaleString('es-ES')} KB`;
  return `${(b / 1024 / 1024).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`;
}

export function nombreBase(nombre) {
  const base = String(nombre || 'documento').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, '-').trim();
  return base || 'documento';
}

export function bytesABase64(bytes) {
  let binario = '';
  const trozo = 0x8000;
  for (let i = 0; i < bytes.length; i += trozo) binario += String.fromCharCode(...bytes.subarray(i, i + trozo));
  return btoa(binario);
}

export function base64ABytes(b64) {
  const binario = atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i += 1) bytes[i] = binario.charCodeAt(i);
  return bytes;
}

export const dataUrlABytes = (url) => base64ABytes(url.slice(url.indexOf(',') + 1));

/** Descarga un Blob o unos bytes. La URL temporal se crea al pulsar y se libera después. */
export function descargar(contenido, nombre, tipo = 'application/pdf') {
  const blob = contenido instanceof Blob ? contenido : new Blob([contenido], { type: tipo });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: nombre, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

let temporizadorAnuncio;
export function anunciar(mensaje) {
  const el = $('[data-anuncio]');
  if (!el) return;
  el.textContent = '';
  clearTimeout(temporizadorAnuncio);
  temporizadorAnuncio = setTimeout(() => { el.textContent = mensaje; }, 80);
}

export function estado(el, texto, tipo = '') {
  if (!el) return;
  el.textContent = texto || '';
  el.className = `estado${tipo ? ` ${tipo}` : ''}`;
}

/* ---------------------------------------------------------- piezas de formulario */

export function campo(etiqueta, control, ayuda) {
  return h('label', { class: 'campo' }, h('span', {}, etiqueta), control, ayuda ? h('small', {}, ayuda) : null);
}

export function segmentado(nombre, opciones, valor, alCambiar, etiqueta) {
  const grupo = h('div', { class: 'segmentado', role: 'radiogroup', 'aria-label': etiqueta || nombre });
  for (const op of opciones) {
    grupo.append(h('label', {},
      h('input', { type: 'radio', name: nombre, value: op.valor, checked: op.valor === valor, onchange: () => alCambiar(op.valor) }),
      h('span', {}, op.texto)));
  }
  return grupo;
}

export function deslizador(etiqueta, { min, max, step = 1, valor, formato = (v) => String(v) }, alCambiar) {
  const salida = h('output', {}, formato(valor));
  const entrada = h('input', {
    type: 'range', min, max, step, value: valor, 'aria-label': etiqueta,
    oninput: () => { salida.textContent = formato(Number(entrada.value)); alCambiar(Number(entrada.value)); },
  });
  const el = h('div', { class: 'campo' }, h('span', { class: 'campo-titulo' }, etiqueta), h('div', { class: 'rango' }, entrada, salida));
  el.fijar = (v) => { entrada.value = v; salida.textContent = formato(v); };
  return el;
}

export function nota(contenido, { tipo = '', icono: id = 'i-aviso' } = {}) {
  return h('div', { class: `nota${tipo ? ` nota-${tipo}` : ''}`, role: tipo === 'peligro' ? 'alert' : null },
    icono(id), h('div', {}, contenido));
}

export function cabecera(titulo, descripcion) {
  return h('div', { class: 'insp-cabecera' },
    h('h2', { class: 'heading-6', tabindex: '-1', 'data-titulo-herramienta': '' }, titulo),
    descripcion ? h('p', { class: 'body-6' }, descripcion) : null);
}

export function seccion(titulo, ...hijos) {
  return h('section', { class: 'insp-seccion' }, titulo ? h('h3', { class: 'title-4' }, titulo) : null, ...hijos);
}

export function botonPrimario(texto, alPulsar, extra = {}) {
  return h('button', { class: 'boton boton-primario boton-lg boton-ancho', type: 'button', onclick: alPulsar, ...extra }, texto);
}

/** Pone un botón en estado de carga sin perder su texto. */
export function ocupado(boton, si, texto) {
  if (!boton) return;
  if (si) {
    boton.dataset.texto = boton.textContent;
    boton.disabled = true;
    boton.setAttribute('aria-busy', 'true');
    if (texto) boton.textContent = texto;
  } else {
    boton.disabled = false;
    boton.removeAttribute('aria-busy');
    if (boton.dataset.texto) boton.textContent = boton.dataset.texto;
  }
}
