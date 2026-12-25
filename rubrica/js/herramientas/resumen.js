// Documento: vista de todas las páginas y qué se puede hacer con ellas.

import * as documento from '../documento.js';
import { crearMiniaturas } from '../miniaturas.js';
import { vacio, avisosDoc } from '../mesa.js';
import {
  h, icono, plural, formatoBytes, descargar, cabecera, seccion,
} from '../util.js';
import { esTactil } from '../tactil.js';

const ACCIONES = [
  { id: 'certificado', icono: 'i-certificado', titulo: 'Firmar con certificado', texto: 'Con AutoFirma o con el archivo de tu certificado' },
  { id: 'rubricar', icono: 'i-pluma', titulo: 'Rubricar', texto: 'Estampa tu firma manuscrita en una o en todas las hojas' },
  { id: 'unir', icono: 'i-unir', titulo: 'Unir', texto: 'Júntalo con otros PDF en el orden que quieras' },
  { id: 'extraer', icono: 'i-extraer', titulo: 'Extraer páginas', texto: 'Saca unas páginas, o una por archivo' },
  { id: 'organizar', icono: 'i-organizar', titulo: 'Organizar', texto: 'Gira, quita o reordena páginas' },
  { id: 'marcar', icono: 'i-marcar', titulo: 'Marcar y numerar', texto: 'Marca de agua, copias del DNI y números de página' },
  { id: 'datos', icono: 'i-datos', titulo: 'Revisar datos', texto: 'Autor, programa y fechas que lleva dentro' },
];

function listaAcciones() {
  return h('nav', { class: 'acciones-doc', 'aria-label': 'Qué quieres hacer' },
    ACCIONES.map((a) => h('a', { class: 'accion-doc', href: `#/mesa/${a.id}` },
      icono(a.icono),
      h('span', {}, h('strong', {}, a.titulo), h('span', {}, a.texto)),
      icono('i-der'))));
}

export default {
  id: 'resumen',
  titulo: 'Documento',
  montar({ escenario, inspector }) {
    const d = documento.doc();
    if (!d) {
      vacio(escenario, {
        titulo: 'Abre un PDF para empezar',
        texto: esTactil()
          ? 'Elígelo entre tus archivos. Se queda en este navegador: no se sube a ningún sitio.'
          : 'Arrástralo aquí o elígelo de tu equipo. Se queda en este navegador: no se sube a ningún sitio.',
      });
      inspector.append(h('div', { class: 'insp' },
        cabecera('Mesa de trabajo', 'Cada herramienta entrega su resultado a la siguiente, sin descargar nada entre medias.'),
        seccion('Herramientas', listaAcciones())));
      return {};
    }

    const minis = crearMiniaturas(d.pdf, { ancho: 150 });
    const rejilla = h('ol', { class: 'miniaturas', 'aria-label': `Páginas de ${d.nombre}` });
    for (let n = 1; n <= d.paginas; n += 1) {
      rejilla.append(h('li', { class: 'miniatura' },
        h('div', { class: 'miniatura-hoja' }, minis.miniatura(n)),
        h('div', { class: 'miniatura-pie' }, String(n))));
    }
    escenario.append(rejilla);

    const datos = [
      ['Páginas', plural(d.paginas, 'página', 'páginas')],
      ['Tamaño', formatoBytes(d.tamano)],
      ['Firmas con certificado', d.firmas ? String(d.firmas) : 'Ninguna'],
      ['Protección', d.protegido ? 'Con contraseña o permisos' : 'Sin protección'],
    ];
    inspector.append(
      h('div', { class: 'insp' },
        cabecera(d.nombre, d.info?.Title && d.info.Title !== d.nombre ? `Título interno: ${d.info.Title}` : null),
        ...avisosDoc(d, { modifica: true }),
        h('dl', { class: 'ficha-tabla resumen-hojas' }, datos.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
        seccion('Qué quieres hacer', listaAcciones())),
      h('div', { class: 'insp-pie' },
        h('button', { class: 'boton boton-secundario boton-ancho', type: 'button', onclick: () => descargar(d.bytes, d.nombre) }, icono('i-descargar'), 'Descargar esta versión'),
        h('button', { class: 'boton-enlace', type: 'button', onclick: () => documento.cerrar() }, 'Cerrar el documento')));

    return { desmontar: () => minis.cerrar() };
  },
};
