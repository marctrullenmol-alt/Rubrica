// Miniaturas perezosas: se dibujan cuando entran en pantalla, de dos en dos, y se cancelan al salir de la herramienta.

import { pintarPagina } from './motor.js';
import { h } from './util.js';

export function crearMiniaturas(pdf, { ancho = 160, raizVista = null } = {}) {
  const cola = [];
  let activas = 0;
  let cerrado = false;
  const controles = new Set();
  const pendientes = new Map();

  function siguiente() {
    while (!cerrado && activas < 2 && cola.length) {
      const tarea = cola.shift();
      if (!tarea.vigente()) continue;
      activas += 1;
      const ctrl = new AbortController();
      controles.add(ctrl);
      tarea.ejecutar(ctrl.signal)
        .catch((e) => { if (!ctrl.signal.aborted) console.warn('Miniatura sin dibujar', e); })
        .finally(() => { activas -= 1; controles.delete(ctrl); siguiente(); });
    }
  }

  const io = new IntersectionObserver((entradas) => {
    for (const e of entradas) {
      if (!e.isIntersecting) continue;
      const tarea = pendientes.get(e.target);
      if (!tarea) continue;
      pendientes.delete(e.target);
      io.unobserve(e.target);
      cola.push(tarea);
    }
    siguiente();
  }, { root: raizVista, rootMargin: '320px 0px' });

  /** Prepara el hueco de una página y la dibuja cuando sea visible. */
  function miniatura(numero, { alPintar } = {}) {
    const papel = h('div', { class: 'miniatura-papel miniatura-esqueleto', style: { width: `${Math.round(ancho * 0.72)}px`, height: `${Math.round(ancho * 1.02)}px` } });
    const tarea = {
      vigente: () => papel.isConnected && !cerrado,
      ejecutar: async (senal) => {
        const lienzo = h('canvas', { 'aria-hidden': 'true' });
        const pag = await pdf.getPage(numero);
        const vp = pag.getViewport({ scale: 1 });
        const ajuste = Math.min(ancho / vp.width, (ancho * 1.25) / vp.height);
        const r = await pintarPagina(pdf, numero, lienzo, vp.width * ajuste, { senal });
        if (!r) return;
        papel.classList.remove('miniatura-esqueleto');
        papel.style.width = lienzo.style.width;
        papel.style.height = lienzo.style.height;
        // El lienzo ocupa todo el papel, así puede girarse o encogerse sin volver a dibujarse.
        lienzo.style.width = '100%';
        lienzo.style.height = '100%';
        papel.replaceChildren(lienzo);
        alPintar?.({ ancho: r.vp.width, alto: r.vp.height, pagina: r.pagina });
      },
    };
    pendientes.set(papel, tarea);
    io.observe(papel);
    return papel;
  }

  return {
    miniatura,
    cerrar() {
      cerrado = true;
      io.disconnect();
      for (const c of controles) c.abort();
      cola.length = 0;
      pendientes.clear();
    },
  };
}
