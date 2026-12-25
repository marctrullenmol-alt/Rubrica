// Extraer páginas: un PDF con las elegidas, una por archivo o cortes cada N páginas.

import * as documento from '../documento.js';
import { crearMiniaturas } from '../miniaturas.js';
import { cargarEditable, cargarMotor, guardar, copiarDatos, traducirError } from '../motor.js';
import { leerRangos, escribirRangos } from '../rangos.js';
import { crearZip } from '../zip.js';
import { vacio, avisosDoc, mostrarResultado } from '../mesa.js';
import {
  h, icono, plural, formatoBytes, cabecera, seccion, segmentado, estado, ocupado, rebote, anunciar,
} from '../util.js';

let memoria = null; // { version, seleccion, modo, cada }

export default {
  id: 'extraer',
  titulo: 'Extraer páginas',
  montar({ escenario, inspector }) {
    const d = documento.doc();
    if (!d) {
      vacio(escenario, { titulo: 'Abre el PDF del que quieres sacar páginas' });
      inspector.append(h('div', { class: 'insp' }, cabecera('Extraer páginas', 'Saca unas páginas en un PDF nuevo, o separa el documento en varios archivos.')));
      return {};
    }
    if (memoria?.version !== d.version) memoria = { version: d.version, seleccion: new Set(), modo: 'uno', cada: 2 };
    const st = memoria;
    let ultimoClic = null;

    const minis = crearMiniaturas(d.pdf, { ancho: 150 });
    const rejilla = h('ol', { class: 'miniaturas', 'aria-label': 'Páginas del documento. Marca las que quieres extraer.' });
    const celdas = [];
    for (let i = 0; i < d.paginas; i += 1) {
      const pie = h('div', { class: 'miniatura-pie' }, String(i + 1));
      const celda = h('li', {
        class: 'miniatura', role: 'checkbox', tabindex: '0', 'aria-checked': 'false', 'aria-label': `Página ${i + 1}`,
        onclick: (e) => alternar(i, e.shiftKey),
        onkeydown: (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); alternar(i, e.shiftKey); } },
      },
      h('div', { class: 'miniatura-hoja' }, minis.miniatura(i + 1), h('span', { class: 'marca-check', 'aria-hidden': 'true' }, icono('i-ok'))),
      pie);
      celda.pie = pie;
      celdas.push(celda);
      rejilla.append(celda);
    }
    escenario.append(rejilla);

    const entradaRangos = h('input', {
      class: 'entrada entrada-mono', type: 'text', placeholder: 'Por ejemplo: 1-3, 5, 8-10', spellcheck: false, autocomplete: 'off',
      'aria-describedby': 'rangos-ayuda',
      oninput: rebote(() => desdeTexto(), 260),
      onchange: () => desdeTexto(),
    });
    const errorRangos = h('p', { class: 'error-campo', id: 'rangos-error', hidden: true });
    const cuenta = h('p', { class: 'body-6' });
    const entradaCada = h('input', { class: 'entrada entrada-mono entrada-corta', type: 'number', min: 1, max: d.paginas, value: st.cada, 'aria-label': 'Páginas por archivo', oninput: () => { st.cada = Math.max(1, Math.min(d.paginas, Number(entradaCada.value) || 1)); refrescar(); } });
    const filaCada = h('label', { class: 'campo' }, h('span', {}, 'Páginas por archivo'), entradaCada);
    const estadoEl = h('p', { class: 'estado', role: 'status' });
    const boton = h('button', { class: 'boton boton-primario boton-lg boton-ancho', type: 'button', onclick: () => extraerAhora() }, 'Extraer');

    const seccionSeleccion = seccion('Páginas',
      h('label', { class: 'campo' }, h('span', {}, 'Escribe las páginas'), entradaRangos,
        h('small', { id: 'rangos-ayuda' }, 'Usa guiones para tramos y comas para separar. «7-» va de la 7 al final.')),
      errorRangos,
      h('div', { class: 'fichas' },
        ficha('Todas', () => fijar([...Array(d.paginas).keys()])),
        ficha('Ninguna', () => fijar([])),
        ficha('Impares', () => fijar([...Array(d.paginas).keys()].filter((i) => i % 2 === 0))),
        ficha('Pares', () => fijar([...Array(d.paginas).keys()].filter((i) => i % 2 === 1))),
        ficha('Invertir', () => fijar([...Array(d.paginas).keys()].filter((i) => !st.seleccion.has(i))))),
      cuenta);

    inspector.append(
      h('div', { class: 'insp' },
        cabecera('Extraer páginas', 'Marca páginas en la mesa o escríbelas. Salen en el orden del documento.'),
        ...avisosDoc(d, { modifica: true }),
        seccion('Qué quieres obtener',
          segmentado('modo-extraer', [
            { valor: 'uno', texto: 'Un PDF' },
            { valor: 'cada', texto: 'Una por archivo' },
            { valor: 'trozos', texto: 'Cortar cada N' },
          ], st.modo, (v) => { st.modo = v; refrescar(); }, 'Qué quieres obtener'),
          filaCada),
        seccionSeleccion),
      h('div', { class: 'insp-pie' }, estadoEl, boton));

    function ficha(texto, fn) { return h('button', { class: 'ficha', type: 'button', onclick: fn }, texto); }

    function fijar(indices, { desdeEntrada = false } = {}) {
      st.seleccion = new Set(indices);
      if (!desdeEntrada) {
        entradaRangos.value = escribirRangos(st.seleccion);
        errorRangos.hidden = true;
        entradaRangos.removeAttribute('aria-invalid');
      }
      refrescar();
    }

    function alternar(i, rango) {
      if (st.modo === 'trozos') return;
      if (rango && ultimoClic !== null) {
        const [a, b] = ultimoClic < i ? [ultimoClic, i] : [i, ultimoClic];
        const marcar = !st.seleccion.has(i);
        for (let k = a; k <= b; k += 1) { if (marcar) st.seleccion.add(k); else st.seleccion.delete(k); }
      } else if (st.seleccion.has(i)) st.seleccion.delete(i);
      else st.seleccion.add(i);
      ultimoClic = i;
      fijar([...st.seleccion]);
    }

    function desdeTexto() {
      const { paginas, error } = leerRangos(entradaRangos.value, d.paginas);
      if (error) {
        errorRangos.textContent = error;
        errorRangos.hidden = false;
        entradaRangos.setAttribute('aria-invalid', 'true');
        entradaRangos.setAttribute('aria-errormessage', 'rangos-error');
        return;
      }
      errorRangos.hidden = true;
      entradaRangos.removeAttribute('aria-invalid');
      fijar(paginas, { desdeEntrada: true });
    }

    function partes() {
      const todas = [...Array(d.paginas).keys()];
      const lotes = [];
      for (let i = 0; i < todas.length; i += st.cada) lotes.push(todas.slice(i, i + st.cada));
      return lotes;
    }

    function refrescar() {
      const n = st.seleccion.size;
      const trozos = st.modo === 'trozos';
      filaCada.hidden = !trozos;
      seccionSeleccion.hidden = trozos;
      rejilla.classList.toggle('modo-trozos', trozos);
      const lotes = trozos ? partes() : null;
      celdas.forEach((c, i) => {
        c.setAttribute('aria-checked', String(!trozos && st.seleccion.has(i)));
        c.setAttribute('aria-disabled', String(trozos));
        if (trozos) {
          const parte = Math.floor(i / st.cada) + 1;
          c.pie.textContent = `${i + 1} · parte ${parte}`;
        } else c.pie.textContent = String(i + 1);
      });
      cuenta.textContent = n ? `${plural(n, 'página marcada', 'páginas marcadas')} de ${d.paginas}.` : 'Ninguna página marcada todavía.';
      boton.disabled = d.protegido || (!trozos && n === 0);
      if (st.modo === 'uno') boton.textContent = n ? `Extraer ${plural(n, 'página', 'páginas')}` : 'Extraer';
      else if (st.modo === 'cada') boton.textContent = n ? `Crear ${plural(n, 'archivo', 'archivos')}` : 'Crear archivos';
      else boton.textContent = `Crear ${plural(lotes.length, 'archivo', 'archivos')}`;
    }

    async function nuevoCon(origen, indices) {
      const { PDFLib } = await cargarMotor();
      const nuevo = await PDFLib.PDFDocument.create({ updateMetadata: false });
      const copias = await nuevo.copyPages(origen, indices);
      for (const p of copias) nuevo.addPage(p);
      copiarDatos(origen, nuevo);
      return guardar(nuevo);
    }

    async function extraerAhora() {
      ocupado(boton, true, 'Preparando…');
      try {
        const origen = await cargarEditable(d.bytes);
        const sel = [...st.seleccion].sort((a, b) => a - b);
        if (st.modo === 'uno') {
          const bytes = await nuevoCon(origen, sel);
          await documento.reemplazar(bytes, 'extracto', `extraer las páginas ${escribirRangos(sel)}`);
          const nd = documento.doc();
          mostrarResultado({
            tipo: 'pdf', bytes: nd.bytes, nombre: nd.nombre, desde: 'extraer',
            titulo: 'Páginas extraídas', detalle: `Páginas ${escribirRangos(sel)} · ${formatoBytes(nd.tamano)}`,
          });
          return;
        }
        const lotes = st.modo === 'cada' ? sel.map((i) => [i]) : partes();
        const archivos = [];
        const ancho = String(d.paginas).length;
        for (const [k, lote] of lotes.entries()) {
          estado(estadoEl, `Creando el archivo ${k + 1} de ${lotes.length}…`);
          const bytes = await nuevoCon(origen, lote);
          const etiqueta = st.modo === 'cada'
            ? `pagina-${String(lote[0] + 1).padStart(ancho, '0')}`
            : `parte-${String(k + 1).padStart(String(lotes.length).length, '0')}`;
          archivos.push({ nombre: `${d.raiz}-${etiqueta}.pdf`, bytes });
        }
        const blob = crearZip(archivos);
        estado(estadoEl, '');
        ocupado(boton, false);
        mostrarResultado({
          tipo: 'zip', blob, nombre: `${d.raiz}-${st.modo === 'cada' ? 'paginas' : 'partes'}.zip`, desde: 'extraer',
          titulo: st.modo === 'cada' ? 'Una página por archivo' : 'Documento cortado en partes',
          detalle: `${plural(archivos.length, 'archivo', 'archivos')} en un ZIP · ${formatoBytes(blob.size)}`,
        });
        anunciar(`ZIP listo con ${plural(archivos.length, 'archivo', 'archivos')}.`);
      } catch (e) {
        estado(estadoEl, traducirError(e).message, 'error');
        ocupado(boton, false);
      }
    }

    entradaRangos.value = escribirRangos(st.seleccion);
    refrescar();
    return { desmontar: () => minis.cerrar() };
  },
};
