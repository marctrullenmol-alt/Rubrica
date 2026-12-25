// Revisar datos: lo que el PDF cuenta de sí mismo (autor, programa, fechas) y cómo cambiarlo o borrarlo.

import * as documento from '../documento.js';
import { cargarMotor, cargarEditable, guardar, pintarPagina, traducirError } from '../motor.js';
import { vacio, avisosDoc, mostrarResultado } from '../mesa.js';
import {
  h, plural, formatoBytes, cabecera, seccion, nota, estado, ocupado, campo,
} from '../util.js';

const CAMPOS = [
  { clave: 'Title', etiqueta: 'Título', ayuda: 'Algunos lectores lo muestran en lugar del nombre del archivo.' },
  { clave: 'Author', etiqueta: 'Autor', revela: 'Suele ser tu nombre o el usuario de tu ordenador.' },
  { clave: 'Subject', etiqueta: 'Asunto' },
  { clave: 'Keywords', etiqueta: 'Palabras clave' },
  { clave: 'Creator', etiqueta: 'Creado con', revela: 'Dice qué programa usaste para escribirlo.' },
  { clave: 'Producer', etiqueta: 'Convertido a PDF con', revela: 'Dice qué programa lo convirtió a PDF.' },
];

const IDIOMAS = [
  ['', 'Sin indicar'], ['es-ES', 'Español'], ['ca-ES', 'Català'], ['eu-ES', 'Euskara'], ['gl-ES', 'Galego'],
  ['en-GB', 'English (UK)'], ['en-US', 'English (US)'], ['fr-FR', 'Français'], ['pt-PT', 'Português'], ['de-DE', 'Deutsch'], ['it-IT', 'Italiano'],
];

const PERSONALES = ['Author', 'Creator', 'Producer', 'Keywords'];

function leerFechaPdf(s) {
  if (!s || typeof s !== 'string') return null;
  const m = /^(?:D:)?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([Zz+-])?(\d{2})?'?(\d{2})?/.exec(s.trim());
  if (!m) return null;
  const [, a, mes = '01', dia = '01', hh = '00', mm = '00', ss = '00', signo, oh = '00', om = '00'] = m;
  if (!signo) return new Date(+a, +mes - 1, +dia, +hh, +mm, +ss);
  let t = Date.UTC(+a, +mes - 1, +dia, +hh, +mm, +ss);
  const desfase = (+oh * 60 + +om) * 60000;
  if (signo === '+') t -= desfase;
  if (signo === '-') t += desfase;
  const f = new Date(t);
  return Number.isNaN(f.getTime()) ? null : f;
}

function textoFecha(s) {
  const f = leerFechaPdf(s);
  if (!f) return s ? String(s) : null;
  return f.toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short' });
}

export default {
  id: 'datos',
  titulo: 'Revisar datos',
  montar({ escenario, inspector }) {
    const d = documento.doc();
    if (!d) {
      vacio(escenario, { titulo: 'Abre el PDF que vas a enviar', texto: 'Verás qué dice de ti antes de que lo vea nadie más: autor, programa y fechas.' });
      inspector.append(h('div', { class: 'insp' }, cabecera('Revisar datos', 'Todo PDF lleva datos escondidos que cualquiera puede leer en Propiedades.')));
      return {};
    }

    const info = d.info || {};
    const original = Object.fromEntries(CAMPOS.map((c) => [c.clave, String(info[c.clave] ?? '').trim()]));
    original.Language = String(info.Language || '').trim();
    const propios = info.Custom && typeof info.Custom === 'object' ? Object.keys(info.Custom) : [];
    const firmado = d.firmas > 0;
    const bloqueado = d.protegido;

    const valores = { ...original };
    const opciones = { fechas: false, xmp: false, propios: false };
    let xmpTocado = false; // si la persona toca la casilla XMP, ya no la marcamos solos
    let desbloqueado = !firmado;

    /* ---------- la ficha del escenario */
    const tabla = h('dl', { class: 'ficha-tabla' });
    const mini = h('div', { class: 'ficha-doc-mini' });
    escenario.append(h('article', { class: 'ficha-doc' },
      h('header', { class: 'ficha-doc-cabecera' },
        mini,
        h('div', {},
          h('p', { class: 'caption-3' }, 'Lo que este PDF cuenta de sí mismo'),
          h('h2', { class: 'heading-5' }, d.nombre),
          h('p', { class: 'body-6' }, 'Lo ve cualquiera que lo reciba: basta con abrir Propiedades en su lector.'))),
      tabla));
    const lienzo = h('canvas', { 'aria-hidden': 'true' });
    pintarPagina(d.pdf, 1, lienzo, 88, { maxAlto: 120 }).then((r) => { if (r) mini.replaceChildren(lienzo); }).catch(() => {});

    function fila(etiqueta, valor, { antes, revela, vacioTexto = 'Sin datos' } = {}) {
      const cambiado = antes !== undefined && antes !== valor;
      return [
        h('dt', {}, etiqueta),
        h('dd', { class: [valor && revela ? 'revela' : '', cambiado ? 'cambiada' : ''].filter(Boolean).join(' ') || null },
          valor ? h('span', { class: 'ficha-valor' }, valor) : h('span', { class: 'ficha-vacia' }, vacioTexto),
          cambiado ? h('small', { class: 'ficha-antes' }, antes ? `Antes: ${antes}` : 'Antes: sin datos') : null,
          valor && revela && !cambiado ? h('small', {}, revela) : null),
      ];
    }

    function pintarTabla() {
      const filas = [];
      for (const c of CAMPOS) filas.push(...fila(c.etiqueta, valores[c.clave], { antes: original[c.clave], revela: c.revela }));
      const fechaC = opciones.fechas ? null : textoFecha(info.CreationDate);
      const fechaM = opciones.fechas ? null : textoFecha(info.ModDate);
      filas.push(...fila('Creado el', fechaC, { antes: textoFecha(info.CreationDate), revela: 'Fecha y hora exactas.' }));
      filas.push(...fila('Modificado el', fechaM, { antes: textoFecha(info.ModDate) }));
      const idioma = IDIOMAS.find(([v]) => v === valores.Language)?.[1] || valores.Language;
      const idiomaAntes = IDIOMAS.find(([v]) => v === original.Language)?.[1] || original.Language;
      filas.push(...fila('Idioma', valores.Language ? idioma : null, { antes: original.Language ? idiomaAntes : null, vacioTexto: 'Sin indicar' }));
      filas.push(...fila('Versión de PDF', info.PDFFormatVersion ? `PDF ${info.PDFFormatVersion}` : null));
      filas.push(...fila('Páginas', `${plural(d.paginas, 'página', 'páginas')} · ${formatoBytes(d.tamano)}`));
      filas.push(...fila('Formulario rellenable', info.IsAcroFormPresent ? 'Sí' : 'No'));
      filas.push(...fila('Firmas con certificado', firmado ? String(d.firmas) : 'Ninguna'));
      filas.push(...fila('Protección', d.protegido ? 'Con contraseña o permisos' : 'Sin protección'));
      if (d.tieneXmp) filas.push(...fila('Copia XMP de estos datos', opciones.xmp ? null : 'Sí', { antes: 'Sí', vacioTexto: 'Se quitará' }));
      if (propios.length) filas.push(...fila('Campos propios', opciones.propios ? null : propios.join(', '), { antes: propios.join(', '), revela: 'Los añaden algunos programas de empresa.', vacioTexto: 'Se quitarán' }));
      tabla.replaceChildren(...filas);
    }

    /* ---------- el formulario del inspector */
    const entradas = {};
    const camposForm = CAMPOS.map((c) => {
      const entrada = h('input', {
        class: 'entrada', type: 'text', value: valores[c.clave], maxLength: 500, spellcheck: c.clave === 'Title' || c.clave === 'Subject',
        oninput: () => { valores[c.clave] = entrada.value.trim(); refrescar(); },
      });
      entradas[c.clave] = entrada;
      return campo(c.etiqueta, entrada, c.ayuda);
    });
    const selIdioma = h('select', { class: 'selector', onchange: () => { valores.Language = selIdioma.value; refrescar(); } },
      IDIOMAS.map(([v, t]) => h('option', { value: v, selected: v === valores.Language }, t)),
      valores.Language && !IDIOMAS.some(([v]) => v === valores.Language) ? h('option', { value: valores.Language, selected: true }, valores.Language) : null);

    const casilla = (texto, ayuda, clave) => {
      const input = h('input', {
        type: 'checkbox', checked: opciones[clave],
        onchange: () => { opciones[clave] = input.checked; if (clave === 'xmp') xmpTocado = true; refrescar(); },
      });
      const el = h('label', { class: 'opcion' }, input, h('span', {}, texto, ayuda ? h('small', {}, ayuda) : null));
      el.input = input;
      return el;
    };
    const casFechas = casilla('Quitar las fechas de creación y modificación', 'Dicen el día y la hora exactos en que lo hiciste.', 'fechas');
    const casXmp = d.tieneXmp ? casilla('Quitar la copia XMP de estos datos', 'Algunos lectores la prefieren: si la dejas, pueden seguir mostrando los valores antiguos.', 'xmp') : null;
    const casPropios = propios.length ? casilla(`Quitar ${plural(propios.length, 'campo propio', 'campos propios')}`, propios.join(', '), 'propios') : null;

    const limpiar = h('button', {
      class: 'boton boton-secundario boton-sm', type: 'button',
      onclick: () => {
        for (const k of PERSONALES) { valores[k] = ''; entradas[k].value = ''; }
        opciones.fechas = true; casFechas.input.checked = true;
        if (casXmp) { opciones.xmp = true; casXmp.input.checked = true; xmpTocado = true; }
        if (casPropios) { opciones.propios = true; casPropios.input.checked = true; }
        refrescar();
        estado(estadoEl, 'Datos personales vaciados. Revisa el resultado en la ficha y guarda.');
      },
    }, 'Borrar los datos personales');

    const formulario = h('fieldset', { class: 'insp-grupo datos-form' },
      h('legend', { class: 'sr-only' }, 'Datos del documento'),
      seccion('Limpieza rápida', h('p', { class: 'body-6' }, 'Vacía autor, programas y palabras clave, y quita las fechas.'), limpiar),
      seccion('Datos', ...camposForm, campo('Idioma del documento', selIdioma, 'Ayuda a los lectores de pantalla a pronunciarlo bien.')),
      seccion('Más limpieza', casFechas, casXmp, casPropios));

    const estadoEl = h('p', { class: 'estado', role: 'status' });
    const boton = h('button', { class: 'boton boton-primario boton-lg boton-ancho', type: 'button', onclick: () => aplicar() }, 'Guardar los datos');

    let aviso = null;
    if (firmado && !bloqueado) {
      const permiso = h('input', { type: 'checkbox', onchange: () => { desbloqueado = permiso.checked; refrescar(); } });
      aviso = h('div', {},
        nota([h('strong', {}, 'Este PDF lleva firma con certificado. '), 'Cambiar sus datos invalida esa firma. Si solo querías comprobarlos, no hace falta guardar nada.'], { tipo: 'aviso' }),
        h('label', { class: 'opcion' }, permiso, h('span', {}, 'Quiero cambiarlos aunque la firma deje de ser válida')));
    }

    inspector.append(
      h('div', { class: 'insp' },
        cabecera('Revisar datos', 'Cambia o borra lo que el PDF dice de sí mismo antes de enviarlo.'),
        ...avisosDoc({ ...d, firmas: 0 }),
        aviso,
        formulario),
      h('div', { class: 'insp-pie' }, estadoEl, boton));

    function cambios() {
      const lista = [];
      for (const c of CAMPOS) if (valores[c.clave] !== original[c.clave]) lista.push(c.etiqueta.toLowerCase().replace(/\bpdf\b/g, 'PDF'));
      if (valores.Language !== original.Language) lista.push('idioma');
      if (opciones.fechas && (info.CreationDate || info.ModDate)) lista.push('fechas');
      if (opciones.xmp && d.tieneXmp) lista.push('copia XMP');
      if (opciones.propios && propios.length) lista.push('campos propios');
      return lista;
    }

    function refrescar() {
      formulario.disabled = bloqueado || !desbloqueado;
      // Si cambias los datos y hay copia XMP, conviene quitarla para que ningún lector enseñe los antiguos.
      if (casXmp && !xmpTocado) {
        const tocaInfo = CAMPOS.some((c) => valores[c.clave] !== original[c.clave]);
        opciones.xmp = tocaInfo;
        casXmp.input.checked = tocaInfo;
      }
      pintarTabla();
      const lista = cambios();
      boton.disabled = bloqueado || !desbloqueado || lista.length === 0;
      boton.textContent = lista.length ? `Guardar ${plural(lista.length, 'cambio', 'cambios')}` : 'Guardar los datos';
    }

    async function aplicar() {
      ocupado(boton, true, 'Guardando…');
      try {
        const { PDFLib } = await cargarMotor();
        const { PDFName, PDFHexString } = PDFLib;
        const docLib = await cargarEditable(d.bytes);
        const dict = docLib.getInfoDict();
        for (const c of CAMPOS) {
          const nombre = PDFName.of(c.clave);
          if (valores[c.clave]) dict.set(nombre, PDFHexString.fromText(valores[c.clave]));
          else dict.delete(nombre);
        }
        if (opciones.fechas) { dict.delete(PDFName.of('CreationDate')); dict.delete(PDFName.of('ModDate')); }
        if (opciones.propios) {
          const estandar = new Set(['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate', 'Trapped'].map((k) => PDFName.of(k)));
          for (const k of dict.keys()) if (!estandar.has(k)) dict.delete(k);
        }
        if (opciones.xmp) docLib.catalog.delete(PDFName.of('Metadata'));
        if (valores.Language) docLib.setLanguage(valores.Language);
        else docLib.catalog.delete(PDFName.of('Lang'));
        const lista = cambios();
        const bytes = await guardar(docLib);
        await documento.reemplazar(bytes, 'datos', 'cambiar los datos del documento');
        const nd = documento.doc();
        mostrarResultado({ tipo: 'pdf', bytes: nd.bytes, nombre: nd.nombre, desde: 'datos', titulo: 'Datos actualizados', detalle: `Cambiado: ${lista.join(', ')} · ${formatoBytes(nd.tamano)}` });
      } catch (e) {
        estado(estadoEl, traducirError(e).message, 'error');
        ocupado(boton, false);
      }
    }

    refrescar();
    return {};
  },
};
