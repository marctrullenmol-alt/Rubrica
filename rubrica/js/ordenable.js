// Reordenar arrastrando (ratón, dedo o lápiz) y con teclado: Espacio para coger, flechas para mover, Espacio para soltar.

import { anunciar, movimientoReducido } from './util.js';

export function hacerOrdenable(lista, {
  item = '[data-orden]', asa = null, asaTactil = null, alSoltar, nombre = (el) => el.dataset.nombre || 'Elemento', umbral = 6,
} = {}) {
  let arrastre = null;
  let teclado = null;
  const duracion = () => (movimientoReducido() ? 0 : 260);

  const items = () => [...lista.querySelectorAll(item)];
  const indice = (el) => items().indexOf(el);

  function rects(excluir) {
    const m = new Map();
    for (const el of items()) if (el !== excluir) m.set(el, el.getBoundingClientRect());
    return m;
  }

  function animarDesde(previos) {
    const d = duracion();
    if (!d) return;
    for (const [el, r] of previos) {
      const n = el.getBoundingClientRect();
      const dx = r.left - n.left;
      const dy = r.top - n.top;
      if (dx || dy) {
        el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
          { duration: d, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      }
    }
  }

  function mover(el, destino) {
    const lista2 = items();
    const desde = lista2.indexOf(el);
    if (destino === desde || destino < 0 || destino >= lista2.length) return false;
    const previos = rects(arrastre?.el);
    if (destino > desde) lista2[destino].after(el);
    else lista2[destino].before(el);
    animarDesde(previos);
    return true;
  }

  /* ---------- puntero */
  function abajo(e) {
    if (e.button !== 0) return;
    const el = e.target.closest(item);
    if (!el || !lista.contains(el)) return;
    // Con el dedo hace falta el asa: así deslizar sobre las miniaturas sigue moviendo la página.
    const necesitaAsa = asa || (e.pointerType !== 'mouse' ? asaTactil : null);
    if (necesitaAsa ? !e.target.closest(necesitaAsa) : e.target.closest('button, input, a, select, textarea, [data-no-arrastrar]')) return;
    arrastre = { el, x0: e.clientX, y0: e.clientY, id: e.pointerId, activo: false, inicio: indice(el), tx: 0, ty: 0 };
  }

  function posicionHueco(el) {
    const r = el.getBoundingClientRect();
    return { left: r.left - arrastre.tx, top: r.top - arrastre.ty };
  }

  function movimiento(e) {
    if (!arrastre || e.pointerId !== arrastre.id) return;
    const { el } = arrastre;
    if (!arrastre.activo) {
      if (Math.hypot(e.clientX - arrastre.x0, e.clientY - arrastre.y0) < umbral) return;
      arrastre.activo = true;
      const r = el.getBoundingClientRect();
      arrastre.agarre = { x: arrastre.x0 - r.left, y: arrastre.y0 - r.top };
      el.classList.add('arrastrando');
      try { el.setPointerCapture(e.pointerId); } catch { /* sin captura */ }
      document.body.classList.add('arrastrando-algo');
    }
    e.preventDefault();
    // ¿Sobre qué hueco está el puntero?
    for (const otro of items()) {
      if (otro === el) continue;
      const r = otro.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        const destino = indice(otro);
        const actual = indice(el);
        // Solo cruzar la mitad del vecino, para que no tiemble.
        const pasado = destino > actual
          ? (e.clientX > r.left + r.width / 2 || e.clientY > r.top + r.height / 2)
          : (e.clientX < r.left + r.width / 2 || e.clientY < r.top + r.height / 2);
        if (pasado) mover(el, destino);
        break;
      }
    }
    const hueco = posicionHueco(el);
    arrastre.tx = e.clientX - arrastre.agarre.x - hueco.left;
    arrastre.ty = e.clientY - arrastre.agarre.y - hueco.top;
    el.style.transform = `translate(${arrastre.tx}px, ${arrastre.ty}px)`;
  }

  function arriba(e) {
    if (!arrastre || e.pointerId !== arrastre.id) return;
    const { el, activo, inicio, tx, ty } = arrastre;
    arrastre = null;
    document.body.classList.remove('arrastrando-algo');
    if (!activo) return;
    el.classList.remove('arrastrando');
    el.style.transform = '';
    if (duracion()) {
      el.animate([{ transform: `translate(${tx}px, ${ty}px)` }, { transform: 'translate(0, 0)' }],
        { duration: duracion(), easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    }
    const final = indice(el);
    if (final !== inicio) {
      alSoltar?.(inicio, final);
      anunciar(`${nombre(el)} movida a la posición ${final + 1} de ${items().length}.`);
    }
    // Evita que el clic que sigue al arrastre active nada.
    const bloquear = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    el.addEventListener('click', bloquear, { capture: true, once: true });
    setTimeout(() => el.removeEventListener('click', bloquear, { capture: true }), 0);
  }

  /* ---------- teclado */
  function tecla(e) {
    const el = e.target.closest(item);
    if (!el || e.target !== el) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!teclado) {
        teclado = { el, inicio: indice(el) };
        el.classList.add('levantada');
        el.setAttribute('aria-pressed', 'true');
        anunciar(`${nombre(el)} cogida. Muévela con las flechas y suéltala con Espacio. Escape para cancelar.`);
      } else {
        const fin = indice(teclado.el);
        teclado.el.classList.remove('levantada');
        teclado.el.removeAttribute('aria-pressed');
        if (fin !== teclado.inicio) alSoltar?.(teclado.inicio, fin);
        anunciar(`${nombre(teclado.el)} soltada en la posición ${fin + 1} de ${items().length}.`);
        teclado = null;
      }
      return;
    }
    if (!teclado) return;
    const paso = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (paso) {
      e.preventDefault();
      const destino = indice(teclado.el) + paso;
      if (mover(teclado.el, destino)) {
        teclado.el.focus();
        anunciar(`Posición ${destino + 1} de ${items().length}.`);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      mover(teclado.el, teclado.inicio);
      teclado.el.classList.remove('levantada');
      teclado.el.removeAttribute('aria-pressed');
      teclado.el.focus();
      anunciar('Movimiento cancelado.');
      teclado = null;
    }
  }

  lista.addEventListener('pointerdown', abajo);
  window.addEventListener('pointermove', movimiento, { passive: false });
  window.addEventListener('pointerup', arriba);
  window.addEventListener('pointercancel', arriba);
  lista.addEventListener('keydown', tecla);

  return {
    mover,
    destruir() {
      lista.removeEventListener('pointerdown', abajo);
      window.removeEventListener('pointermove', movimiento);
      window.removeEventListener('pointerup', arriba);
      window.removeEventListener('pointercancel', arriba);
      lista.removeEventListener('keydown', tecla);
      document.body.classList.remove('arrastrando-algo');
    },
  };
}
