// Organizar: girar, quitar y reordenar páginas.

import * as documento from '../documento.js';
import { crearMiniaturas } from '../miniaturas.js';
import { cargarEditable, cargarMotor, guardar, normRot, traducirError } from '../motor.js';
import { hacerOrdenable } from '../ordenable.js';
import { vacio, avisosDoc, mostrarResultado } from '../mesa.js';
import {
  h, icono, plural, formatoBytes, cabecera, seccion, estado, ocupado, anunciar,
} from '../util.js';
import { esTactil } from '../tactil.js';

let memoria = null; // { version, items: [{ orig, giro, quitada }] }

const CAJA = 150;

export default {
  id: 'organizar',
  titulo: 'Organizar',
  montar({ escenario, inspector }) {
    const d = documento.doc();
    if (!d) {
      vacio(escenario, { titulo: 'Abre el PDF que quieres ordenar' });
      inspector.append(h('div', { class: 'insp' }, cabecera('Organizar', 'Endereza páginas, quita las que sobran y cambia el orden.')));
      return {};
    }
    if (memoria?.version !== d.version) {
      memoria = { version: d.version, items: [...Array(d.paginas).keys()].map((i) => ({ orig: i, giro: 0, quitada: false })) };
    }
    const st = memoria;
    const minis = crearMiniaturas(d.pdf, { ancho: CAJA });
    const proporciones = new Map(); // orig → ancho/alto de la página tal como se ve

    const rejilla = h('ol', { class: 'miniaturas miniaturas-ordenables', 'aria-label': 'Páginas en su orden nuevo. Selecciona una y pulsa Espacio para moverla con las flechas.' });
    const elementos = new Map();

    function nombre(it) { return `Página ${it.orig + 1}`; }

    function ajustarPapel(it) {
      const el = elementos.get(it);
      if (!el) return;
      const papel = el.papel;
      const prop = proporciones.get(it.orig) || 0.707;
      const tumbada = Math.abs(normRot(it.giro)) % 180 === 90;
      const visible = tumbada ? 1 / prop : prop;
      const altoCaja = CAJA * 1.25;
      let w = CAJA;
      let hgt = w / visible;
      if (hgt > altoCaja) { hgt = altoCaja; w = hgt * visible; }
      const [ancho, alto] = tumbada ? [hgt, w] : [w, hgt];
      papel.style.width = `${Math.round(ancho)}px`;
      papel.style.height = `${Math.round(alto)}px`;
      papel.style.transform = `rotate(${it.giro}deg)`;
    }

    function crearElemento(it) {
      const papel = minis.miniatura(it.orig + 1, {
        alPintar: ({ ancho, alto }) => { proporciones.set(it.orig, ancho / alto); ajustarPapel(it); },
      });
      const etiqueta = h('span', { class: 'miniatura-num' }, String(it.orig + 1));
      const botonQuitar = h('button', { class: 'miniatura-boton peligro', type: 'button', onclick: () => alternarQuitar(it) }, icono('i-papelera'));
      const el = h('li', { class: 'miniatura', 'data-orden': '', tabindex: '0', 'data-nombre': nombre(it), 'aria-roledescription': 'página ordenable' },
        h('div', { class: 'miniatura-hoja' }, papel),
        h('div', { class: 'miniatura-pie' },
          h('span', { class: 'asa-tactil', 'aria-hidden': 'true', title: 'Arrastra para mover' }, icono('i-asa')),
          h('button', { class: 'miniatura-boton', type: 'button', 'aria-label': `Girar la página ${it.orig + 1} a la izquierda`, onclick: () => girar(it, -90) }, icono('i-girar-izq')),
          etiqueta,
          h('button', { class: 'miniatura-boton', type: 'button', 'aria-label': `Girar la página ${it.orig + 1} a la derecha`, onclick: () => girar(it, 90) }, icono('i-girar-der')),
          botonQuitar));
      el.papel = papel;
      el.botonQuitar = botonQuitar;
      el.item = it;
      elementos.set(it, el);
      return el;
    }

    function actualizarElemento(it) {
      const el = elementos.get(it);
      el.classList.toggle('quitada', it.quitada);
      const g = normRot(it.giro);
      el.botonQuitar.setAttribute('aria-label', it.quitada ? `Recuperar la página ${it.orig + 1}` : `Quitar la página ${it.orig + 1}`);
      el.botonQuitar.replaceChildren(icono(it.quitada ? 'i-deshacer' : 'i-papelera'));
      el.setAttribute('aria-label', `${nombre(it)}${g ? `, girada ${g} grados` : ''}${it.quitada ? ', se quitará' : ''}`);
      ajustarPapel(it);
    }

    for (const it of st.items) rejilla.append(crearElemento(it));
    escenario.append(
      h('p', { class: 'caption-5 organizar-ayuda' }, esTactil()
        ? 'Para cambiar el orden, arrastra cada página por su asa, el botón de los puntos.'
        : 'Arrastra las páginas para cambiar el orden. Con el teclado: selecciona una, pulsa Espacio, muévela con las flechas y vuelve a pulsar Espacio.'),
      rejilla);

    const resumenEl = h('p', { class: 'body-6' });
    const estadoEl = h('p', { class: 'estado', role: 'status' });
    const boton = h('button', { class: 'boton boton-primario boton-lg boton-ancho', type: 'button', onclick: () => aplicar() }, 'Aplicar cambios');
    const restaurar = h('button', { class: 'boton boton-secundario boton-sm', type: 'button', onclick: () => deshacerTodo() }, icono('i-deshacer'), 'Volver al original');

    inspector.append(
      h('div', { class: 'insp' },
        cabecera('Organizar', 'Gira, quita y reordena. Nada cambia hasta que pulses Aplicar.'),
        ...avisosDoc(d, { modifica: true }),
        seccion('Todas las páginas',
          h('div', { class: 'insp-fila' },
            h('button', { class: 'boton boton-secundario boton-sm', type: 'button', onclick: () => girarTodas(-90) }, icono('i-girar-izq'), 'Girar a la izquierda'),
            h('button', { class: 'boton boton-secundario boton-sm', type: 'button', onclick: () => girarTodas(90) }, icono('i-girar-der'), 'Girar a la derecha'))),
        seccion('Cambios pendientes', resumenEl, restaurar)),
      h('div', { class: 'insp-pie' }, estadoEl, boton));

    function cambios() {
      const giradas = st.items.filter((i) => normRot(i.giro) !== 0 && !i.quitada).length;
      const quitadas = st.items.filter((i) => i.quitada).length;
      const reordenado = st.items.some((it, idx) => it.orig !== idx);
      return { giradas, quitadas, reordenado, alguno: giradas > 0 || quitadas > 0 || reordenado };
    }

    function refrescar() {
      const c = cambios();
      const partes = [];
      if (c.reordenado) partes.push('orden cambiado');
      if (c.giradas) partes.push(plural(c.giradas, 'página girada', 'páginas giradas'));
      if (c.quitadas) partes.push(plural(c.quitadas, 'página quitada', 'páginas quitadas'));
      const texto = partes.join(', ');
      resumenEl.textContent = partes.length ? `${texto.charAt(0).toUpperCase()}${texto.slice(1)}.` : 'Ninguno todavía.';
      restaurar.disabled = !c.alguno;
      const quedan = st.items.filter((i) => !i.quitada).length;
      boton.disabled = d.protegido || !c.alguno || quedan === 0;
      estado(estadoEl, quedan === 0 ? 'No puedes quitar todas las páginas: deja al menos una.' : '', quedan === 0 ? 'error' : '');
    }

    function girar(it, grados) {
      it.giro += grados;
      actualizarElemento(it);
      refrescar();
      anunciar(`Página ${it.orig + 1} girada ${normRot(it.giro)} grados.`);
    }
    function girarTodas(grados) {
      for (const it of st.items) { it.giro += grados; actualizarElemento(it); }
      refrescar();
    }
    function alternarQuitar(it) {
      it.quitada = !it.quitada;
      actualizarElemento(it);
      refrescar();
      anunciar(it.quitada ? `La página ${it.orig + 1} se quitará.` : `La página ${it.orig + 1} vuelve al documento.`);
    }
    function deshacerTodo() {
      st.items.sort((a, b) => a.orig - b.orig);
      for (const it of st.items) { it.giro = 0; it.quitada = false; }
      rejilla.replaceChildren(...st.items.map((it) => elementos.get(it)));
      st.items.forEach(actualizarElemento);
      refrescar();
    }

    const ordenable = hacerOrdenable(rejilla, {
      item: '[data-orden]',
      asaTactil: '.asa-tactil',
      nombre: (el) => el.dataset.nombre,
      alSoltar: () => {
        st.items = [...rejilla.querySelectorAll('[data-orden]')].map((el) => el.item);
        refrescar();
      },
    });

    async function aplicar() {
      const orden = st.items.filter((i) => !i.quitada);
      if (!orden.length) return;
      ocupado(boton, true, 'Aplicando…');
      try {
        const { PDFLib } = await cargarMotor();
        const docLib = await cargarEditable(d.bytes);
        const paginas = docLib.getPages();
        for (let i = paginas.length - 1; i >= 0; i -= 1) docLib.removePage(i);
        orden.forEach((it, idx) => {
          const p = paginas[it.orig];
          docLib.insertPage(idx, p);
          p.setRotation(PDFLib.degrees(normRot(p.getRotation().angle + it.giro)));
        });
        const bytes = await guardar(docLib);
        const c = cambios();
        await documento.reemplazar(bytes, 'organizado', 'organizar las páginas');
        const nd = documento.doc();
        const detalle = [c.reordenado ? 'Orden nuevo' : null, c.giradas ? plural(c.giradas, 'girada', 'giradas') : null, c.quitadas ? plural(c.quitadas, 'quitada', 'quitadas') : null].filter(Boolean).join(' · ');
        mostrarResultado({
          tipo: 'pdf', bytes: nd.bytes, nombre: nd.nombre, desde: 'organizar',
          titulo: 'Páginas organizadas', detalle: `${detalle} · ${plural(nd.paginas, 'página', 'páginas')} · ${formatoBytes(nd.tamano)}`,
        });
      } catch (e) {
        estado(estadoEl, traducirError(e).message, 'error');
        ocupado(boton, false);
      }
    }

    st.items.forEach(actualizarElemento);
    refrescar();
    return { desmontar() { ordenable.destruir(); minis.cerrar(); } };
  },
};
