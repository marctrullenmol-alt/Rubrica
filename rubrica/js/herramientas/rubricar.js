// Rubricar: tu firma manuscrita, dibujada o escaneada, estampada donde la pongas.

import * as documento from '../documento.js';
import {
  cargarMotor, cargarEditable, guardar, geometriaLib, aPagina, traducirError,
} from '../motor.js';
import {
  listarFirmas, guardarFirma, borrarFirma, nuevaFirma, imagenAFirma, exportarFirmas, importarFirmas, crearPad,
} from '../firmas.js';
import { crearVisor } from '../visor.js';
import { crearCaja } from '../colocar.js';
import { vacio, avisosDoc, mostrarResultado } from '../mesa.js';
import {
  h, icono, uid, plural, formatoBytes, dataUrlABytes, descargar, cabecera, seccion, segmentado, nota, estado, ocupado, campo, anunciar,
} from '../util.js';
import { esTactil } from '../tactil.js';

const TINTAS = { azul: '#1f3fb8', negra: '#1b1e26' };

let firmas = null;
let almacenDisponible = true;
let memoria = null; // { version, colocaciones: [{ id, pagina, firmaId, x, y, ancho, alto }], firmaId }
let tinta = 'azul';

async function cargarFirmas() {
  if (firmas) return firmas;
  try {
    firmas = await listarFirmas();
  } catch {
    almacenDisponible = false;
    firmas = [];
  }
  return firmas;
}

export default {
  id: 'rubricar',
  titulo: 'Rubricar',
  montar({ escenario, inspector }) {
    const d = documento.doc();
    if (!memoria || (d && memoria.version !== d.version)) {
      memoria = { version: d?.version ?? null, colocaciones: [], firmaId: memoria?.firmaId ?? null };
    }
    const st = memoria;
    const cajas = new Map();
    let visor = null;
    let pad = null;
    let destruido = false;
    let elegidaId = null;
    let enfocar = null;

    const firmaElegida = () => firmas?.find((f) => f.id === st.firmaId) || null;

    /* ---------- escenario */
    if (d) {
      const ultima = st.colocaciones[st.colocaciones.length - 1];
      visor = crearVisor(escenario, d, {
        pagina: ultima ? ultima.pagina : d.paginas,
        ayuda: 'Elige una firma y pulsa en la página para ponerla.',
        alPintar: () => { pintarColocaciones(); refrescar(); },
      });
      visor.capa.addEventListener('click', clicEnCapa);
    } else {
      vacio(escenario, {
        titulo: 'Abre el PDF que quieres rubricar',
        texto: 'Mientras, puedes preparar tu firma en el panel. Se guarda en este navegador para la próxima vez.',
      });
    }

    /* ---------- inspector */
    const gridFirmas = h('div', { class: 'firmas', role: 'group', 'aria-label': 'Tus firmas guardadas' });
    const sinFirmas = h('p', { class: 'body-6', hidden: true }, 'Todavía no tienes ninguna firma. Dibújala o sube una foto: solo tendrás que hacerlo una vez.');
    const creador = h('div', { class: 'creador', hidden: true });
    const botonNueva = h('button', { class: 'boton boton-secundario boton-sm', type: 'button', 'aria-expanded': 'false', onclick: () => mostrarCreador(creador.hidden) }, icono('i-mas'), 'Nueva firma');
    const avisoAlmacen = h('div', { hidden: true },
      nota('Este navegador no deja guardar datos (quizá estás en modo privado). Puedes crear y usar tu firma ahora, pero no estará la próxima vez.', { tipo: 'aviso' }));

    const listaCol = h('ul', { class: 'colocaciones', 'aria-label': 'Firmas colocadas en este documento' });
    const sinColocar = h('p', { class: 'caption-5' }, 'Aún no has puesto ninguna firma en el documento.');
    const botonPoner = h('button', { class: 'boton boton-secundario boton-sm', type: 'button', onclick: () => ponerAqui() }, icono('i-pluma'), 'Poner en esta página');
    const botonRepetir = h('button', { class: 'boton boton-secundario boton-sm', type: 'button', onclick: () => repetir() }, icono('i-hojas'), 'Repetir en todas las páginas');
    const estadoEl = h('p', { class: 'estado', role: 'status' });
    const boton = h('button', { class: 'boton boton-primario boton-lg boton-ancho', type: 'button', onclick: () => aplicar() }, 'Estampar');

    const entradaCopia = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => importar() });
    const estadoCopia = h('p', { class: 'estado', role: 'status' });
    const copia = h('details', { class: 'insp-detalles' },
      h('summary', {}, 'Copia de seguridad de tus firmas'),
      h('p', { class: 'body-6' }, 'Tus firmas viven solo en este navegador. Guarda una copia para llevarlas a otro equipo. También sirve la copia de firmar-pdf.'),
      h('div', { class: 'insp-fila' },
        h('button', { class: 'boton boton-secundario boton-sm', type: 'button', onclick: () => exportar() }, icono('i-descargar'), 'Guardar copia'),
        h('button', { class: 'boton boton-secundario boton-sm', type: 'button', onclick: () => entradaCopia.click() }, icono('i-abrir'), 'Recuperar copia')),
      entradaCopia, estadoCopia);

    inspector.append(
      h('div', { class: 'insp' },
        cabecera('Rubricar', 'Estampa tu firma manuscrita. La dibujas una vez y la usas en todos tus documentos.'),
        ...avisosDoc(d),
        avisoAlmacen,
        seccion('Tus firmas', gridFirmas, sinFirmas, h('div', { class: 'insp-fila' }, botonNueva), creador),
        d ? seccion('En este documento',
          h('p', { class: 'body-6' }, 'Pulsa en la página para poner la firma elegida. Arrástrala para moverla y tira de la esquina para cambiar su tamaño.'),
          h('div', { class: 'insp-fila' }, botonPoner, botonRepetir),
          listaCol, sinColocar) : null,
        nota('Una rúbrica estampada es una imagen de tu firma. Para trámites que piden firma electrónica, como los de la Administración, usa Firmar con certificado.', { icono: 'i-certificado' }),
        copia),
      d ? h('div', { class: 'insp-pie' }, estadoEl, boton) : null);

    /* ---------- biblioteca de firmas */
    function pintarFirmas() {
      gridFirmas.replaceChildren(...firmas.map((f) => itemFirma(f)));
      sinFirmas.hidden = firmas.length > 0;
      gridFirmas.hidden = firmas.length === 0;
      avisoAlmacen.hidden = almacenDisponible;
    }

    function itemFirma(f) {
      const celda = h('div', { class: 'firma-celda' });
      const elegir = h('button', {
        class: 'firma', type: 'button', 'aria-pressed': String(f.id === st.firmaId),
        onclick: () => elegirFirma(f.id),
      }, h('img', { src: f.dataUrl, alt: '', draggable: 'false' }), h('span', { class: 'firma-nombre' }, f.name));
      const borrar = h('button', {
        class: 'firma-quitar', type: 'button', 'aria-label': `Borrar la firma ${f.name}`,
        onclick: () => confirmarBorrado(f, celda),
      }, icono('i-papelera'));
      celda.append(elegir, borrar);
      return celda;
    }

    function elegirFirma(id) {
      st.firmaId = id;
      pintarFirmas();
      visor?.capa.classList.toggle('colocando', true);
      refrescar();
      if (d) estado(estadoEl, 'Ahora pulsa en la página donde quieres ponerla.');
    }

    function confirmarBorrado(f, celda) {
      const usos = st.colocaciones.filter((c) => c.firmaId === f.id).length;
      const cancelar = h('button', { class: 'boton boton-secundario boton-sm', type: 'button', onclick: () => pintarFirmas() }, 'Cancelar');
      const si = h('button', {
        class: 'boton boton-peligro boton-sm', type: 'button',
        onclick: async () => {
          try {
            if (almacenDisponible) await borrarFirma(f.id);
          } catch { /* si falla el almacén, al menos sale de la lista */ }
          firmas = firmas.filter((x) => x.id !== f.id);
          st.colocaciones = st.colocaciones.filter((c) => c.firmaId !== f.id);
          if (st.firmaId === f.id) st.firmaId = null;
          pintarFirmas();
          pintarColocaciones();
          refrescar();
          if (!firmas.length) mostrarCreador(true);
          anunciar(`Firma ${f.name} borrada.`);
        },
      }, 'Borrar');
      celda.replaceChildren(h('div', { class: 'confirmar', role: 'alertdialog', 'aria-label': `Borrar ${f.name}` },
        h('p', {}, `¿Borrar «${f.name}» de este navegador?`, usos ? ` También se quitará de ${plural(usos, 'sitio', 'sitios')} de este documento.` : ''),
        h('div', { class: 'insp-fila' }, si, cancelar)));
      cancelar.focus();
    }

    /* ---------- crear una firma nueva */
    function mostrarCreador(si) {
      creador.hidden = !si;
      botonNueva.setAttribute('aria-expanded', String(si));
      if (si && !creador.childElementCount) construirCreador();
      if (!si) { pad?.destruir(); pad = null; creador.replaceChildren(); }
    }

    function construirCreador() {
      const nombre = h('input', { class: 'entrada', type: 'text', maxLength: 40, value: `Firma ${(firmas?.length || 0) + 1}`, spellcheck: false });
      const guardarBoton = h('button', { class: 'boton boton-primario boton-sm', type: 'button', disabled: true }, icono('i-ok'), 'Guardar firma');
      const estadoCreador = h('p', { class: 'estado', role: 'status' });
      let imagenSubida = null;
      let archivoSubido = null;

      // Dibujar
      const lienzo = h('canvas', { class: 'lienzo-firma-pad', role: 'img', 'aria-label': 'Zona para dibujar tu firma con el ratón, el dedo o un lápiz' });
      const zona = h('div', { class: 'lienzo-firma' }, lienzo,
        h('span', { class: 'pista', 'aria-hidden': 'true' }, 'Firma sobre la línea'));
      const deshacer = h('button', { class: 'boton boton-secundario boton-sm', type: 'button', disabled: true, onclick: () => pad?.deshacer() }, icono('i-deshacer'), 'Deshacer trazo');
      const borrar = h('button', { class: 'boton-enlace', type: 'button', disabled: true, onclick: () => pad?.borrar() }, 'Empezar de nuevo');
      const panelDibujar = h('div', { class: 'creador-panel' },
        zona,
        h('div', { class: 'insp-fila' },
          segmentado('tinta-firma', [{ valor: 'azul', texto: 'Tinta azul' }, { valor: 'negra', texto: 'Tinta negra' }], tinta, (v) => { tinta = v; pad?.color(TINTAS[v]); }, 'Color de la tinta')),
        h('div', { class: 'insp-fila' }, deshacer, borrar),
        // En una pantalla táctil se firma con el dedo: la pregunta sobra.
        esTactil() ? null : h('p', { class: 'caption-5' }, '¿Sin ratón ni pantalla táctil? Sube una foto de tu firma en «Subir imagen».'));

      // Subir imagen
      const entradaImagen = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true, onchange: () => { archivoSubido = entradaImagen.files[0] || null; entradaImagen.value = ''; procesar(); } });
      const quitarFondo = h('input', { type: 'checkbox', checked: true, onchange: () => procesar() });
      const previa = h('div', { class: 'firma-previa', hidden: true });
      const panelSubir = h('div', { class: 'creador-panel', hidden: true },
        h('button', { class: 'boton boton-secundario', type: 'button', onclick: () => entradaImagen.click() }, icono('i-imagen'), 'Elegir una imagen'),
        entradaImagen,
        h('p', { class: 'caption-5' }, 'Firma en un papel blanco con bolígrafo oscuro y hazle una foto con buena luz, sin sombras.'),
        h('label', { class: 'opcion' }, quitarFondo, h('span', {}, 'Quitar el fondo del papel', h('small', {}, 'Deja solo el trazo, para que no tape lo que hay debajo.'))),
        previa);

      async function procesar() {
        if (!archivoSubido) return;
        estado(estadoCreador, 'Preparando la imagen…');
        try {
          imagenSubida = await imagenAFirma(archivoSubido, { quitarFondo: quitarFondo.checked });
          previa.replaceChildren(h('img', { src: imagenSubida.dataUrl, alt: 'Vista previa de la firma subida' }));
          previa.hidden = false;
          guardarBoton.disabled = false;
          estado(estadoCreador, '');
        } catch {
          imagenSubida = null;
          guardarBoton.disabled = true;
          estado(estadoCreador, 'No he podido leer esa imagen. Prueba con una foto en JPG o PNG.', 'error');
        }
      }

      let modo = 'dibujar';
      const selector = segmentado('modo-firma', [{ valor: 'dibujar', texto: 'Dibujar' }, { valor: 'subir', texto: 'Subir imagen' }], modo, (v) => {
        modo = v;
        panelDibujar.hidden = v !== 'dibujar';
        panelSubir.hidden = v !== 'subir';
        guardarBoton.disabled = v === 'dibujar' ? !pad || pad.vacio() : !imagenSubida;
      }, 'Cómo quieres crear la firma');

      guardarBoton.addEventListener('click', async () => {
        const imagen = modo === 'dibujar' ? pad?.exportar() : imagenSubida;
        if (!imagen) { estado(estadoCreador, 'Primero dibuja o sube tu firma.', 'error'); return; }
        const f = nuevaFirma(nombre.value.trim() || `Firma ${firmas.length + 1}`, imagen);
        try {
          if (almacenDisponible) await guardarFirma(f);
        } catch {
          almacenDisponible = false;
        }
        firmas.push(f);
        mostrarCreador(false);
        elegirFirma(f.id);
        anunciar(`Firma ${f.name} guardada.`);
        gridFirmas.querySelector('[aria-pressed="true"]')?.focus();
      });

      creador.append(
        selector, panelDibujar, panelSubir,
        campo('Nombre de la firma', nombre, 'Para distinguirla si guardas varias, como la completa y la rúbrica corta.'),
        h('div', { class: 'insp-fila' }, guardarBoton, firmas?.length ? h('button', { class: 'boton-enlace', type: 'button', onclick: () => mostrarCreador(false) }, 'Cancelar') : null),
        estadoCreador);

      pad = crearPad(lienzo, { color: TINTAS[tinta] });
      lienzo.addEventListener('trazo', () => {
        const vacia = pad.vacio();
        zona.classList.toggle('con-trazo', !vacia);
        deshacer.disabled = vacia;
        borrar.disabled = vacia;
        if (modo === 'dibujar') guardarBoton.disabled = vacia;
      });
    }

    /* ---------- copia de seguridad */
    function exportar() {
      if (!firmas?.length) { estado(estadoCopia, 'Todavía no hay firmas que guardar.', 'aviso'); return; }
      descargar(exportarFirmas(firmas), 'rubrica-mis-firmas.json', 'application/json');
      estado(estadoCopia, `Copia con ${plural(firmas.length, 'firma', 'firmas')} descargada. Guárdala en un sitio seguro: es tu firma.`, 'exito');
    }

    async function importar() {
      const archivo = entradaCopia.files[0];
      entradaCopia.value = '';
      if (!archivo) return;
      try {
        const nuevas = await importarFirmas(archivo);
        if (!nuevas.length) { estado(estadoCopia, 'Ese archivo no contiene firmas que pueda leer.', 'error'); return; }
        firmas.push(...nuevas);
        pintarFirmas();
        estado(estadoCopia, `${plural(nuevas.length, 'firma recuperada', 'firmas recuperadas')}.`, 'exito');
      } catch (e) {
        estado(estadoCopia, e instanceof SyntaxError
          ? 'Ese archivo no es una copia de firmas de Rúbrica ni de firmar-pdf.'
          : 'No he podido guardarlas en este navegador. Puede que esté en modo privado.', 'error');
      }
    }

    /* ---------- colocar en la página */
    function clicEnCapa(e) {
      if (e.target !== visor.capa || !visor.info) return;
      const f = firmaElegida();
      if (!f) { estado(estadoEl, 'Primero elige una de tus firmas, o crea una nueva.', 'aviso'); return; }
      const r = visor.capa.getBoundingClientRect();
      colocar(f, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    }

    function ponerAqui() {
      const f = firmaElegida();
      if (!f || !visor?.info) return;
      // Por defecto, abajo a la derecha, que es donde se suele firmar.
      colocar(f, 0.7, 0.8);
    }

    function colocar(f, cx, cy) {
      const { g, numero } = visor.info;
      const ancho = Math.min(150 / g.Wd, 0.45);
      const alto = ancho * (g.Wd / g.Hd) * (f.height / f.width);
      const c = { id: uid(), pagina: numero, firmaId: f.id, x: cx - ancho / 2, y: cy - alto / 2, ancho, alto };
      st.colocaciones.push(c);
      elegidaId = c.id;
      enfocar = c.id;
      pintarColocaciones();
      refrescar();
      estado(estadoEl, '');
      anunciar(`Firma colocada en la página ${numero}.`);
    }

    function pintarColocaciones() {
      if (!visor?.info || destruido) return;
      for (const caja of cajas.values()) caja.quitar();
      cajas.clear();
      visor.capa.classList.toggle('colocando', Boolean(firmaElegida()));
      const n = visor.info.numero;
      for (const c of st.colocaciones.filter((x) => x.pagina === n)) {
        const f = firmas?.find((x) => x.id === c.firmaId);
        if (!f) continue;
        const caja = crearCaja(visor.capa, c, {
          clase: 'colocacion-firma',
          contenido: h('img', { src: f.dataUrl, alt: '', draggable: 'false' }),
          etiqueta: `Firma ${f.name} en la página ${n}`,
          proporcion: f.height / f.width,
          minAncho: 0.03,
          alCambiar: (r) => { Object.assign(c, r); },
          alQuitar: () => quitarColocacion(c.id),
          alElegir: () => { elegidaId = c.id; marcarElegida(); },
        });
        Object.assign(c, caja.rect);
        cajas.set(c.id, caja);
      }
      marcarElegida();
      if (enfocar && cajas.has(enfocar)) cajas.get(enfocar).el.focus({ preventScroll: false });
      enfocar = null;
    }

    function marcarElegida() {
      for (const [id, caja] of cajas) caja.elegir(id === elegidaId);
      for (const li of listaCol.children) li.classList.toggle('elegida', li.dataset.id === elegidaId);
    }

    function quitarColocacion(id) {
      const c = st.colocaciones.find((x) => x.id === id);
      st.colocaciones = st.colocaciones.filter((x) => x.id !== id);
      cajas.get(id)?.quitar();
      cajas.delete(id);
      if (elegidaId === id) elegidaId = null;
      refrescar();
      if (!document.activeElement || document.activeElement === document.body) (botonPoner.disabled ? boton : botonPoner).focus();
      if (c) anunciar(`Firma quitada de la página ${c.pagina}.`);
    }

    function repetir() {
      const base = st.colocaciones.find((c) => c.id === elegidaId) || st.colocaciones[st.colocaciones.length - 1];
      if (!base || !d) return;
      let nuevas = 0;
      for (let p = 1; p <= d.paginas; p += 1) {
        if (p === base.pagina) continue;
        const yaEsta = st.colocaciones.some((c) => c.pagina === p && c.firmaId === base.firmaId
          && Math.abs(c.x - base.x) < 0.01 && Math.abs(c.y - base.y) < 0.01);
        if (yaEsta) continue;
        st.colocaciones.push({ ...base, id: uid(), pagina: p });
        nuevas += 1;
      }
      refrescar();
      estado(estadoEl, nuevas ? `Firma repetida en ${plural(nuevas, 'página', 'páginas')} más, en el mismo sitio.` : 'Ya estaba en todas las páginas.');
    }

    function pintarLista() {
      const ordenadas = [...st.colocaciones].sort((a, b) => a.pagina - b.pagina);
      listaCol.replaceChildren(...ordenadas.map((c) => {
        const f = firmas?.find((x) => x.id === c.firmaId);
        if (!f) return null;
        return h('li', { class: `colocacion-item${c.id === elegidaId ? ' elegida' : ''}`, dataset: { id: c.id } },
          h('img', { src: f.dataUrl, alt: '' }),
          h('span', { class: 'colocacion-item-texto' }, `Página ${c.pagina}`, h('small', {}, f.name)),
          h('button', {
            class: 'boton-enlace', type: 'button', 'aria-label': `Ver la firma de la página ${c.pagina}`,
            onclick: () => { elegidaId = c.id; enfocar = c.id; if (visor.pagina === c.pagina) pintarColocaciones(); else visor.irA(c.pagina); },
          }, 'Ver'),
          h('button', { class: 'miniatura-boton peligro', type: 'button', 'aria-label': `Quitar la firma de la página ${c.pagina}`, onclick: () => quitarColocacion(c.id) }, icono('i-papelera')));
      }));
      sinColocar.hidden = st.colocaciones.length > 0;
    }

    function refrescar() {
      if (!d) return;
      const n = st.colocaciones.length;
      const paginas = new Set(st.colocaciones.map((c) => c.pagina)).size;
      boton.textContent = n ? `Estampar ${plural(n, 'firma', 'firmas')}${paginas > 1 ? ` en ${plural(paginas, 'página', 'páginas')}` : ''}` : 'Estampar';
      boton.disabled = d.protegido || n === 0;
      botonPoner.disabled = !firmaElegida() || !visor?.info;
      botonPoner.lastChild.textContent = visor?.info ? `Poner en la página ${visor.info.numero}` : 'Poner en esta página';
      botonRepetir.disabled = n === 0 || d.paginas < 2;
      pintarLista();
    }

    async function aplicar() {
      const usadas = st.colocaciones.filter((c) => firmas.some((f) => f.id === c.firmaId));
      if (!usadas.length) return;
      ocupado(boton, true, 'Estampando…');
      try {
        const { PDFLib } = await cargarMotor();
        const docLib = await cargarEditable(d.bytes);
        const paginas = docLib.getPages();
        const imagenes = new Map();
        for (const c of usadas) {
          const f = firmas.find((x) => x.id === c.firmaId);
          if (!imagenes.has(f.id)) imagenes.set(f.id, await docLib.embedPng(dataUrlABytes(f.dataUrl)));
          const pag = paginas[c.pagina - 1];
          const g = geometriaLib(pag);
          const ancho = Math.min(c.ancho * g.Wd, g.Wd);
          const alto = Math.min(ancho * (f.height / f.width), g.Hd);
          const izq = Math.max(0, Math.min(c.x * g.Wd, g.Wd - ancho));
          const sup = Math.max(0, Math.min(c.y * g.Hd, g.Hd - alto));
          const o = aPagina(g, izq, g.Hd - sup - alto);
          pag.drawImage(imagenes.get(f.id), { x: o.x, y: o.y, width: ancho, height: alto, rotate: PDFLib.degrees(g.R) });
        }
        const bytes = await guardar(docLib);
        const paginasUsadas = new Set(usadas.map((c) => c.pagina)).size;
        await documento.reemplazar(bytes, 'rubricado', 'estampar la firma manuscrita');
        const nd = documento.doc();
        mostrarResultado({
          tipo: 'pdf', bytes: nd.bytes, nombre: nd.nombre, desde: 'rubricar',
          titulo: 'Firma estampada', detalle: `${plural(usadas.length, 'firma', 'firmas')} en ${plural(paginasUsadas, 'página', 'páginas')} · ${formatoBytes(nd.tamano)}`,
        });
      } catch (e) {
        estado(estadoEl, traducirError(e).message, 'error');
        ocupado(boton, false);
      }
    }

    cargarFirmas().then(() => {
      if (destruido) return;
      if (st.firmaId && !firmas.some((f) => f.id === st.firmaId)) st.firmaId = null;
      if (!st.firmaId && firmas.length === 1) st.firmaId = firmas[0].id;
      pintarFirmas();
      if (!firmas.length) mostrarCreador(true);
      pintarColocaciones();
      refrescar();
    });

    return {
      desmontar() {
        destruido = true;
        visor?.destruir();
        pad?.destruir();
      },
    };
  },
};
