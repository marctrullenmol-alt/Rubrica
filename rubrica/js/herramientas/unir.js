// Unir: varios PDF en uno, en el orden que elijas.

import * as documento from '../documento.js';
import {
  abrirPdf, cerrarPdf, pintarPagina, tipoDeArchivo, textoNoPdf, cargarEditable, cargarMotor, guardar, copiarDatos, traducirError,
} from '../motor.js';
import { hacerOrdenable } from '../ordenable.js';
import { mostrarResultado } from '../mesa.js';
import {
  h, icono, uid, plural, formatoBytes, nombreBase, cabecera, seccion, nota, estado, ocupado, anunciar,
} from '../util.js';
import { esTactil } from '../tactil.js';

// Archivos añadidos en esta herramienta. Sobreviven si cambias de herramienta y vuelves.
let extras = [];

async function prepararArchivo(archivo) {
  const entrada = { id: uid(), nombre: archivo.name, tamano: archivo.size, bytes: null, paginas: 0, error: null, miniatura: null };
  try {
    const bytes = new Uint8Array(await archivo.arrayBuffer());
    const tipo = tipoDeArchivo(bytes);
    if (tipo !== 'pdf') { entrada.error = textoNoPdf(tipo, archivo.name); return entrada; }
    entrada.bytes = bytes;
    const { pdf } = await abrirPdf(bytes);
    try {
      entrada.paginas = pdf.numPages;
      const meta = await pdf.getMetadata().catch(() => null);
      if (meta?.info?.EncryptFilterName) entrada.error = 'Está protegido con contraseña o permisos: no se puede unir. Guarda antes una copia sin protección (Imprimir, Guardar como PDF).';
      const lienzo = h('canvas', { 'aria-hidden': 'true' });
      await pintarPagina(pdf, 1, lienzo, 50, { maxAlto: 66 });
      entrada.miniatura = lienzo;
    } finally {
      cerrarPdf(pdf);
    }
  } catch (e) {
    const err = traducirError(e);
    entrada.error = err.tipo === 'contrasena' ? 'Pide contraseña para abrirse: no se puede unir.' : err.message;
  }
  return entrada;
}

export default {
  id: 'unir',
  titulo: 'Unir',
  etiquetaEscenario: 'Documentos para unir',
  montar({ escenario, inspector, abrirSelector }) {
    const d = documento.doc();
    const base = d ? [{ id: `doc-${d.version}`, nombre: d.nombre, tamano: d.tamano, bytes: d.bytes, paginas: d.paginas, actual: true, error: d.protegido ? 'Está protegido: no se puede unir. Guarda antes una copia sin protección desde tu lector (Imprimir, Guardar como PDF).' : null }] : [];
    let lista = [...base, ...extras];

    const entradaArchivos = h('input', { type: 'file', accept: 'application/pdf,.pdf', multiple: true, hidden: true, onchange: () => { anadir([...entradaArchivos.files]); entradaArchivos.value = ''; } });
    const contenedor = h('ol', { class: 'archivos', 'aria-label': 'Documentos que se van a unir, en orden' });
    const botonAnadir = h('button', { class: 'archivo-anadir', type: 'button', onclick: () => entradaArchivos.click() }, icono('i-mas'), 'Añadir PDF');
    const zona = h('div', { class: 'archivos-zona' }, contenedor, h('div', { class: 'archivos-pie' }, botonAnadir, h('p', { class: 'caption-5' }, esTactil()
      ? 'Para cambiar el orden, arrastra por el asa o usa las flechas.'
      : 'También puedes soltar los archivos aquí. Arrastra por el asa para cambiar el orden.')), entradaArchivos);
    escenario.append(zona);

    const resumenEl = h('p', { class: 'body-4' });
    const nombreEntrada = h('input', { class: 'entrada', type: 'text', value: d ? `${d.raiz}-unido` : 'documentos-unidos', 'aria-label': 'Nombre del PDF unido', spellcheck: false });
    const estadoEl = h('p', { class: 'estado', role: 'status' });
    const boton = h('button', { class: 'boton boton-primario boton-lg boton-ancho', type: 'button', onclick: () => unirAhora() }, 'Unir');

    inspector.append(
      h('div', { class: 'insp' },
        cabecera('Unir', 'Junta varios PDF en uno, en el orden de la lista.'),
        d?.firmas ? nota('El documento abierto lleva firma con certificado. El PDF unido será un archivo nuevo, sin esa firma válida.', { tipo: 'aviso' }) : null,
        seccion('Resumen', resumenEl),
        seccion('Nombre del resultado', h('label', { class: 'campo' }, h('span', {}, 'Nombre del archivo'), h('div', { class: 'entrada-sufijo' }, nombreEntrada, h('span', { class: 'mono' }, '.pdf'))))),
      h('div', { class: 'insp-pie' }, estadoEl, boton));

    function validos() { return lista.filter((e) => e.bytes && !e.error); }

    function pintar() {
      contenedor.replaceChildren(...lista.map((e, i) => {
        const mini = h('div', { class: 'archivo-mini' }, e.miniatura || h('div', { class: 'miniatura-esqueleto' }));
        if (e.actual && !e.miniatura && d) {
          const lienzo = h('canvas', { 'aria-hidden': 'true' });
          pintarPagina(d.pdf, 1, lienzo, 50, { maxAlto: 66 }).then((r) => { if (r) { e.miniatura = lienzo; mini.replaceChildren(lienzo); } }).catch(() => {});
        }
        return h('li', {
          class: `archivo${e.error ? ' archivo-error' : ''}`, 'data-orden': '', 'data-id': e.id, 'data-nombre': e.nombre, tabindex: '0',
          'aria-label': `${i + 1}. ${e.nombre}${e.error ? '. No se puede unir' : `, ${plural(e.paginas, 'página', 'páginas')}`}`,
        },
        h('span', { class: 'archivo-asa', title: 'Arrastra para cambiar el orden', 'aria-hidden': 'true' }, icono('i-asa')),
        mini,
        h('div', { class: 'archivo-datos' },
          h('span', { class: 'archivo-nombre', title: e.nombre }, e.nombre),
          e.error
            ? h('span', { class: 'archivo-meta error' }, e.error)
            : h('span', { class: 'archivo-meta' }, `${e.actual ? 'abierto en la mesa · ' : ''}${e.paginas ? plural(e.paginas, 'página', 'páginas') : 'leyendo…'} · ${formatoBytes(e.tamano)}`)),
        h('div', { class: 'archivo-botones' },
          h('button', { class: 'miniatura-boton', type: 'button', 'aria-label': `Subir ${e.nombre}`, disabled: i === 0, onclick: () => moverA(i, i - 1) }, icono('i-izq', 'girado-90')),
          h('button', { class: 'miniatura-boton', type: 'button', 'aria-label': `Bajar ${e.nombre}`, disabled: i === lista.length - 1, onclick: () => moverA(i, i + 1) }, icono('i-der', 'girado-90')),
          h('button', { class: 'miniatura-boton peligro', type: 'button', 'aria-label': `Quitar ${e.nombre} de la lista`, onclick: () => quitar(e.id) }, icono('i-papelera'))));
      }));
      const v = validos();
      const paginas = v.reduce((s, e) => s + e.paginas, 0);
      resumenEl.textContent = v.length
        ? `${plural(v.length, 'documento', 'documentos')}, ${plural(paginas, 'página', 'páginas')} en total.`
        : (lista.length ? 'Ninguno de la lista se puede unir todavía.' : 'Sin documentos todavía.');
      boton.textContent = v.length >= 2 ? `Unir ${v.length} documentos` : 'Unir';
      boton.disabled = v.length < 2;
      if (!lista.length) contenedor.append(h('li', { class: 'archivos-vacio body-6' }, 'Todavía no hay documentos en la lista.'));
      estadoLista(v.length);
    }

    /** El pie explica siempre por qué el botón está como está. Mientras se leen archivos, no lo toca. */
    function estadoLista(nValidos) {
      if (lista.some((e) => e.cargando)) return;
      const errores = lista.filter((e) => e.error).length;
      const fallan = errores === 1 ? '1 archivo no se puede unir' : `${errores} archivos no se pueden unir`;
      if (!lista.length) { estado(estadoEl, 'Añade los PDF que quieras unir.'); return; }
      if (nValidos >= 2) {
        estado(estadoEl, errores ? `${fallan} y se ${errores === 1 ? 'quedará' : 'quedarán'} fuera.` : '', errores ? 'aviso' : '');
        return;
      }
      const falta = nValidos === 1 ? 'Añade al menos otro PDF.' : 'Añade al menos dos PDF que se puedan unir.';
      estado(estadoEl, errores ? `${fallan}. ${falta}` : falta, errores ? 'aviso' : '');
    }

    function sincronizarExtras() { extras = lista.filter((e) => !e.actual); }

    function moverA(desde, hasta) {
      if (hasta < 0 || hasta >= lista.length) return;
      const [e] = lista.splice(desde, 1);
      lista.splice(hasta, 0, e);
      sincronizarExtras();
      pintar();
      contenedor.querySelector(`[data-id="${e.id}"]`)?.focus();
      anunciar(`${e.nombre} en la posición ${hasta + 1} de ${lista.length}.`);
    }

    function quitar(id) {
      lista = lista.filter((e) => e.id !== id);
      sincronizarExtras();
      pintar();
    }

    async function anadir(archivos) {
      const pdfs = archivos.filter(Boolean);
      if (!pdfs.length) return;
      estado(estadoEl, `Leyendo ${plural(pdfs.length, 'archivo', 'archivos')}…`);
      const provisionales = pdfs.map((a) => ({ id: uid(), nombre: a.name, tamano: a.size, paginas: 0, cargando: true }));
      lista.push(...provisionales);
      pintar();
      await cargarMotor();
      for (const [i, archivo] of pdfs.entries()) {
        const e = await prepararArchivo(archivo);
        const pos = lista.findIndex((x) => x.id === provisionales[i].id);
        if (pos >= 0) lista[pos] = e;
        sincronizarExtras();
        pintar();
      }
    }

    async function unirAhora() {
      const v = validos();
      if (v.length < 2) return;
      ocupado(boton, true, 'Uniendo…');
      try {
        const { PDFLib } = await cargarMotor();
        const salida = await PDFLib.PDFDocument.create({ updateMetadata: false });
        for (const [i, e] of v.entries()) {
          estado(estadoEl, `Uniendo ${i + 1} de ${v.length}: ${e.nombre}`);
          const origen = await cargarEditable(e.bytes);
          const paginas = await salida.copyPages(origen, origen.getPageIndices());
          for (const p of paginas) salida.addPage(p);
          if (i === 0) copiarDatos(origen, salida);
        }
        estado(estadoEl, 'Guardando el PDF unido…');
        const bytes = await guardar(salida);
        const nombre = `${nombreBase(nombreEntrada.value.trim() || 'documentos-unidos')}.pdf`;
        extras = [];
        await documento.reemplazar(bytes, 'unido', `unir ${v.length} documentos`, nombre);
        const nd = documento.doc();
        mostrarResultado({
          tipo: 'pdf', bytes: nd.bytes, nombre: nd.nombre, desde: 'unir',
          titulo: 'Documentos unidos', detalle: `${plural(v.length, 'documento', 'documentos')} · ${plural(nd.paginas, 'página', 'páginas')} · ${formatoBytes(nd.tamano)}`,
        });
      } catch (e) {
        const err = traducirError(e);
        estado(estadoEl, err.message, 'error');
        ocupado(boton, false);
      }
    }

    const ordenable = hacerOrdenable(contenedor, {
      item: '[data-orden]',
      asa: '.archivo-asa',
      nombre: (el) => el.dataset.nombre,
      alSoltar: (desde, hasta) => {
        const [e] = lista.splice(desde, 1);
        lista.splice(hasta, 0, e);
        sincronizarExtras();
        pintar();
      },
    });

    pintar();

    return {
      alSoltarArchivos(archivos) { anadir(archivos); return true; },
      desmontar() { ordenable.destruir(); },
    };
  },
};
