// Visor de una página con su capa encima, donde las herramientas colocan firmas, sellos y marcas.

import { pintarPagina, geometriaVista } from './motor.js';
import { h, icono, clamp, rebote, plural } from './util.js';

export function crearVisor(raiz, d, { pagina = 1, alPintar, ayuda } = {}) {
  let actual = clamp(pagina, 1, d.paginas);
  let control = null;
  let info = null;
  let ultimoAncho = 0;
  let destruido = false;

  const anterior = h('button', { class: 'boton-icono', type: 'button', 'aria-label': 'Página anterior', onclick: () => irA(actual - 1) }, icono('i-izq'));
  const siguiente = h('button', { class: 'boton-icono', type: 'button', 'aria-label': 'Página siguiente', onclick: () => irA(actual + 1) }, icono('i-der'));
  const entrada = h('input', {
    class: 'entrada entrada-mono', type: 'text', inputMode: 'numeric', value: String(actual), 'aria-label': 'Número de página',
    onchange: () => irA(Number(entrada.value) || actual),
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); irA(Number(entrada.value) || actual); } },
  });
  const barra = h('div', { class: 'visor-barra' },
    anterior,
    h('label', { class: 'visor-pagina' }, 'Página', entrada, h('span', {}, `de ${d.paginas}`)),
    siguiente,
    ayuda ? h('span', { class: 'caption-5 visor-ayuda' }, ayuda) : null);
  const lienzo = h('canvas', { 'aria-hidden': 'true' });
  const capa = h('div', { class: 'hoja-capa' });
  const hoja = h('div', { class: 'hoja', role: 'img', 'aria-label': `Página ${actual} de ${d.paginas}` }, lienzo, capa);
  const zona = h('div', { class: 'visor-lienzo' }, hoja);
  const visor = h('div', { class: 'visor' }, barra, zona);
  raiz.replaceChildren(visor);

  function actualizarBarra() {
    entrada.value = String(actual);
    anterior.disabled = actual <= 1;
    siguiente.disabled = actual >= d.paginas;
    hoja.setAttribute('aria-label', `Página ${actual} de ${d.paginas}`);
  }

  async function pintar() {
    if (destruido) return;
    control?.abort();
    control = new AbortController();
    const senal = control.signal;
    const disponible = Math.min(920, Math.max(240, zona.clientWidth - 48));
    ultimoAncho = zona.clientWidth;
    // Tamaño provisional para que la capa no salte mientras se dibuja.
    const pag = await d.pdf.getPage(actual);
    if (senal.aborted) return;
    const base = pag.getViewport({ scale: 1 });
    const escala = disponible / base.width;
    hoja.style.width = `${Math.floor(base.width * escala)}px`;
    hoja.style.height = `${Math.floor(base.height * escala)}px`;
    hoja.classList.add('pintando');
    try {
      const r = await pintarPagina(d.pdf, actual, lienzo, disponible, { senal });
      if (!r || senal.aborted) return;
      info = {
        numero: actual,
        ancho: Math.floor(r.vp.width),
        alto: Math.floor(r.vp.height),
        escala: r.vp.width / r.base.width,
        g: geometriaVista(r.pagina),
        pagina: r.pagina,
      };
      hoja.style.width = `${info.ancho}px`;
      hoja.style.height = `${info.alto}px`;
      hoja.classList.remove('pintando');
      actualizarBarra();
      alPintar?.(info);
    } catch (e) {
      if (!senal.aborted) {
        console.error(e);
        hoja.classList.remove('pintando');
        capa.replaceChildren(h('p', { class: 'estado error hoja-error' }, 'No he podido dibujar esta página. El resto del documento puede estar bien: prueba con otra página.'));
      }
    }
  }

  function irA(n) {
    const destino = clamp(Math.round(n) || 1, 1, d.paginas);
    if (destino === actual && info) { actualizarBarra(); return; }
    actual = destino;
    actualizarBarra();
    pintar();
  }

  const ro = new ResizeObserver(rebote(() => {
    if (Math.abs(zona.clientWidth - ultimoAncho) > 6) pintar();
  }, 140));
  ro.observe(zona);

  const teclas = (e) => {
    if (e.target.closest('input, textarea, select, [contenteditable]')) return;
    if (e.key === 'PageDown') { e.preventDefault(); irA(actual + 1); }
    if (e.key === 'PageUp') { e.preventDefault(); irA(actual - 1); }
  };
  raiz.addEventListener('keydown', teclas);

  actualizarBarra();
  pintar();

  return {
    capa,
    hoja,
    get info() { return info; },
    get pagina() { return actual; },
    irA,
    repintar: pintar,
    destruir() {
      destruido = true;
      control?.abort();
      ro.disconnect();
      raiz.removeEventListener('keydown', teclas);
    },
    descripcion: () => plural(d.paginas, 'página', 'páginas'),
  };
}
