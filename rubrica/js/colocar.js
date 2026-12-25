// Cajas que se mueven y cambian de tamaño sobre una página: firmas manuscritas y el sello del certificado.
// Las medidas se guardan en fracciones de la página tal como se ve (x e y desde arriba a la izquierda).

import { h, icono, clamp } from './util.js';

export function crearCaja(capa, rect, {
  clase = '', contenido = null, etiqueta = 'Elemento', proporcion = null,
  minAncho = 0.04, minAlto = 0.02, alCambiar, alQuitar, alElegir,
} = {}) {
  const r = { ...rect };
  const tirador = h('span', { class: 'tirador', 'aria-hidden': 'true' });
  const quitar = alQuitar
    ? h('button', {
      class: 'colocacion-quitar', type: 'button', 'aria-label': `Quitar: ${etiqueta}`, tabindex: '-1',
      onclick: (e) => { e.stopPropagation(); alQuitar(); },
    }, icono('i-cerrar'))
    : null;
  const el = h('div', {
    class: `colocacion ${clase}`.trim(), tabindex: '0', role: 'group',
    'aria-label': `${etiqueta}. Muévela con las flechas, cambia el tamaño con más y menos${alQuitar ? ' y quítala con Suprimir' : ''}.`,
  }, contenido, tirador, quitar);
  capa.append(el);

  const medidas = () => ({ w: capa.clientWidth || 1, hh: capa.clientHeight || 1 });

  function limitar() {
    const { w, hh } = medidas();
    r.ancho = clamp(r.ancho, minAncho, 1);
    if (proporcion) {
      r.alto = (r.ancho * w * proporcion) / hh;
      if (r.alto > 1) { r.alto = 1; r.ancho = hh / (w * proporcion); }
    } else {
      r.alto = clamp(r.alto, minAlto, 1);
    }
    r.x = clamp(r.x, 0, 1 - r.ancho);
    r.y = clamp(r.y, 0, 1 - r.alto);
  }

  function pintar() {
    el.style.left = `${(r.x * 100).toFixed(3)}%`;
    el.style.top = `${(r.y * 100).toFixed(3)}%`;
    el.style.width = `${(r.ancho * 100).toFixed(3)}%`;
    el.style.height = `${(r.alto * 100).toFixed(3)}%`;
  }

  let gesto = null;
  function abajo(e) {
    if (e.button !== 0 || e.target.closest('.colocacion-quitar')) return;
    e.preventDefault();
    e.stopPropagation();
    el.focus({ preventScroll: true });
    alElegir?.();
    gesto = {
      id: e.pointerId, x0: e.clientX, y0: e.clientY, inicio: { ...r },
      modo: e.target === tirador ? 'tamano' : 'mover', movido: false,
    };
    el.setPointerCapture(e.pointerId);
    el.classList.add('moviendo');
  }
  function movimiento(e) {
    if (!gesto || e.pointerId !== gesto.id) return;
    const { w, hh } = medidas();
    const dx = (e.clientX - gesto.x0) / w;
    const dy = (e.clientY - gesto.y0) / hh;
    if (Math.abs(dx) + Math.abs(dy) > 0.002) gesto.movido = true;
    if (gesto.modo === 'mover') {
      r.x = gesto.inicio.x + dx;
      r.y = gesto.inicio.y + dy;
    } else {
      r.ancho = gesto.inicio.ancho + dx;
      if (!proporcion) r.alto = gesto.inicio.alto + dy;
      r.x = gesto.inicio.x;
      r.y = gesto.inicio.y;
    }
    limitar();
    pintar();
  }
  function arriba(e) {
    if (!gesto || e.pointerId !== gesto.id) return;
    const movido = gesto.movido;
    gesto = null;
    el.classList.remove('moviendo');
    if (movido) alCambiar?.({ ...r });
  }

  function tecla(e) {
    if (e.target !== el) return;
    const paso = e.shiftKey ? 0.05 : 0.01;
    const flechas = { ArrowLeft: [-paso, 0], ArrowRight: [paso, 0], ArrowUp: [0, -paso], ArrowDown: [0, paso] };
    if (flechas[e.key]) {
      e.preventDefault();
      r.x += flechas[e.key][0];
      r.y += flechas[e.key][1];
    } else if (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_') {
      e.preventDefault();
      const factor = e.key === '-' || e.key === '_' ? 0.92 : 1.08;
      const cx = r.x + r.ancho / 2;
      const cy = r.y + r.alto / 2;
      r.ancho *= factor;
      if (!proporcion) r.alto *= factor;
      limitar();
      r.x = cx - r.ancho / 2;
      r.y = cy - r.alto / 2;
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && alQuitar) {
      e.preventDefault();
      alQuitar();
      return;
    } else {
      return;
    }
    limitar();
    pintar();
    alCambiar?.({ ...r });
  }

  el.addEventListener('pointerdown', abajo);
  el.addEventListener('pointermove', movimiento);
  el.addEventListener('pointerup', arriba);
  el.addEventListener('pointercancel', arriba);
  el.addEventListener('keydown', tecla);
  el.addEventListener('focus', () => alElegir?.());

  limitar();
  pintar();

  return {
    el,
    get rect() { return { ...r }; },
    fijar(nuevo) { Object.assign(r, nuevo); limitar(); pintar(); },
    elegir(si) { el.classList.toggle('elegida', Boolean(si)); },
    quitar() { el.remove(); },
  };
}
