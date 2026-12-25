// Marcar y numerar: marca de agua (también para copias del DNI) y números de página.
// La vista previa usa las mismas medidas de letra que el PDF final.

import * as documento from '../documento.js';
import {
  cargarMotor, cargarEditable, guardar, geometriaLib, aPagina, traducirError,
} from '../motor.js';
import { leerRangos } from '../rangos.js';
import { crearVisor } from '../visor.js';
import { vacio, avisosDoc, mostrarResultado } from '../mesa.js';
import {
  h, svg, plural, formatoBytes, cabecera, seccion, segmentado, deslizador, nota, estado, ocupado, campo,
} from '../util.js';

const COLORES = {
  gris: { texto: 'Gris', css: '#6b7280', rgb: [0.42, 0.45, 0.5] },
  azul: { texto: 'Azul tinta', css: '#2141c4', rgb: [0.13, 0.255, 0.77] },
  rojo: { texto: 'Rojo', css: '#b42318', rgb: [0.706, 0.137, 0.094] },
  negro: { texto: 'Negro', css: '#1b1e26', rgb: [0.106, 0.118, 0.149] },
};

const FORMATOS = [
  'Página {n} de {total}',
  '{n} de {total}',
  '{n}',
  '{n} / {total}',
  '- {n} -',
];

const POSICIONES_NUM = [
  ['sup-izq', 'Arriba a la izquierda'], ['sup-centro', 'Arriba en el centro'], ['sup-der', 'Arriba a la derecha'],
  ['inf-izq', 'Abajo a la izquierda'], ['inf-centro', 'Abajo en el centro'], ['inf-der', 'Abajo a la derecha'],
];

const CAP = 0.718; // altura de mayúscula de Helvetica, en fracción del cuerpo

let metricas = null;
async function obtenerMetricas() {
  if (!metricas) {
    const { PDFLib } = await cargarMotor();
    const doc = await PDFLib.PDFDocument.create();
    const normal = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
    const negrita = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
    metricas = { normal, negrita, juego: new Set(normal.getCharacterSet()) };
  }
  return metricas;
}

function limpiarTexto(texto, juego) {
  const raros = new Set();
  let salida = '';
  for (const c of String(texto)) {
    if (c === '\n' || c === '\r') { salida += ' '; continue; }
    if (juego.has(c.codePointAt(0))) salida += c;
    else { raros.add(c); salida += '?'; }
  }
  return { texto: salida, raros: [...raros] };
}

let opciones = {
  modo: 'marca',
  marca: { preset: 'copia', texto: 'COPIA', tramite: '', tamano: 64, opacidad: 0.18, angulo: 40, color: 'gris', posicion: 'centro', paginas: 'todas', rango: '' },
  numeros: { formato: FORMATOS[0], posicion: 'inf-centro', tamano: 10, inicio: 1, saltarPrimera: false, margen: 32 },
};

function hoy() {
  return new Date().toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function textoMarca(m) {
  if (m.preset === 'dni') {
    const para = m.tramite.trim() || 'este trámite';
    return `Copia para ${para} · ${hoy()}`;
  }
  return m.texto;
}

/* ---------------------------------------------------------- disposición (puntos, origen abajo a la izquierda) */

function huecosMarca(m, g, ancho) {
  const capH = m.tamano * CAP;
  if (m.posicion === 'arriba') return [{ cx: g.Wd / 2, cy: g.Hd - 40 - capH / 2, a: 0 }];
  if (m.posicion === 'abajo') return [{ cx: g.Wd / 2, cy: 40 + capH / 2, a: 0 }];
  if (m.posicion === 'centro') return [{ cx: g.Wd / 2, cy: g.Hd / 2, a: m.angulo }];
  const pasoU = ancho + m.tamano * 2.4;
  const pasoV = m.tamano * 3.8;
  const rad = (m.angulo * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const radio = Math.hypot(g.Wd, g.Hd) / 2 + ancho;
  const huecos = [];
  let fila = 0;
  for (let v = -radio; v <= radio; v += pasoV, fila += 1) {
    const desfase = (fila % 2) * (pasoU / 2);
    for (let u = -radio - desfase; u <= radio; u += pasoU) {
      const cx = g.Wd / 2 + u * cos - v * sin;
      const cy = g.Hd / 2 + u * sin + v * cos;
      if (cx < -ancho / 2 || cx > g.Wd + ancho / 2 || cy < -m.tamano || cy > g.Hd + m.tamano) continue;
      huecos.push({ cx, cy, a: m.angulo });
      if (huecos.length > 400) return huecos;
    }
  }
  return huecos;
}

function origenTexto({ cx, cy, a }, ancho, capH) {
  const rad = (a * Math.PI) / 180;
  return {
    x: cx - ((ancho / 2) * Math.cos(rad) - (capH / 2) * Math.sin(rad)),
    y: cy - ((ancho / 2) * Math.sin(rad) + (capH / 2) * Math.cos(rad)),
  };
}

function posicionNumero(n, g, ancho) {
  const capH = n.tamano * CAP;
  const [vert, horiz] = n.posicion.split('-');
  const x = horiz === 'izq' ? n.margen : horiz === 'der' ? g.Wd - n.margen - ancho : (g.Wd - ancho) / 2;
  const y = vert === 'sup' ? g.Hd - n.margen - capH : n.margen;
  return { x, y };
}

function textoNumero(n, indice, total) {
  const numerados = total - (n.saltarPrimera ? 1 : 0);
  if (n.saltarPrimera && indice === 0) return null;
  const num = n.inicio + indice - (n.saltarPrimera ? 1 : 0);
  const ultimo = n.inicio + numerados - 1;
  return n.formato.replace('{n}', String(num)).replace('{total}', String(ultimo));
}

// Versión del documento que acaba de salir de aquí: su marca ya está dentro, así que no se repite la vista previa encima.
// La mesa vuelve a montar la herramienta dentro de documento.reemplazar(), por eso se avisa antes con una bandera.
let aplicadoEn = null;
let recienAplicado = false;

export default {
  id: 'marcar',
  titulo: 'Marcar y numerar',
  montar({ escenario, inspector }) {
    const d = documento.doc();
    if (!d) {
      vacio(escenario, { titulo: 'Abre el PDF que quieres marcar o numerar' });
      inspector.append(h('div', { class: 'insp' }, cabecera('Marcar y numerar', 'Añade «Copia», protege la fotocopia de tu DNI o numera las páginas.')));
      return {};
    }
    const o = opciones;
    let m = null; // métricas
    let pendiente = false;
    if (recienAplicado) { recienAplicado = false; aplicadoEn = d.version; }
    let enPausa = aplicadoEn === d.version;

    const capaSvg = svg('svg', { class: 'marca-previa', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    const visor = crearVisor(escenario, d, {
      pagina: 1,
      ayuda: 'Vista previa: así quedará la página.',
      alPintar: () => { visor.capa.replaceChildren(capaSvg); previsualizar(); },
    });

    const estadoEl = h('p', { class: 'estado', role: 'status' });
    const boton = h('button', { class: 'boton boton-primario boton-lg boton-ancho', type: 'button', onclick: () => aplicar() }, 'Aplicar');
    const avisoCaracteres = h('div', { hidden: true });

    /* ---------- controles de la marca de agua */
    const entradaTexto = h('input', { class: 'entrada', type: 'text', value: o.marca.texto, maxLength: 80, 'aria-label': 'Texto de la marca', oninput: () => { o.marca.texto = entradaTexto.value; o.marca.preset = 'propio'; marcarPreset(); programar(); } });
    const entradaTramite = h('input', { class: 'entrada', type: 'text', value: o.marca.tramite, maxLength: 60, placeholder: 'el alquiler del piso de la calle Mayor', oninput: () => { o.marca.tramite = entradaTramite.value; programar(); } });
    const filaTramite = h('div', { class: 'insp-seccion-sub' },
      campo('Para qué entregas la copia', entradaTramite, `Saldrá como «Copia para… · ${hoy()}» por toda la hoja.`),
      nota('Si alguien intenta usar la copia para otra cosa, la marca lo delata: dice para quién era y de qué día.', { icono: 'i-candado' }));
    const presets = [
      ['copia', 'Copia', { texto: 'COPIA', tamano: 72, opacidad: 0.16, angulo: 40, posicion: 'centro', color: 'gris' }],
      ['borrador', 'Borrador', { texto: 'BORRADOR', tamano: 64, opacidad: 0.16, angulo: 40, posicion: 'centro', color: 'gris' }],
      ['confidencial', 'Confidencial', { texto: 'CONFIDENCIAL', tamano: 18, opacidad: 0.5, angulo: 0, posicion: 'arriba', color: 'rojo' }],
      ['dni', 'Copia de DNI', { tamano: 20, opacidad: 0.3, angulo: 32, posicion: 'mosaico', color: 'azul' }],
    ];
    const fichasPreset = presets.map(([id, texto, valores]) => h('button', {
      class: 'ficha', type: 'button', 'aria-pressed': String(o.marca.preset === id),
      onclick: () => {
        Object.assign(o.marca, valores, { preset: id });
        if (valores.texto) entradaTexto.value = valores.texto;
        sincronizarControles();
        programar();
      },
    }, texto));
    function marcarPreset() {
      fichasPreset.forEach((f, i) => f.setAttribute('aria-pressed', String(presets[i][0] === o.marca.preset)));
      filaTramite.hidden = o.marca.preset !== 'dni';
      entradaTexto.closest('.campo').hidden = o.marca.preset === 'dni';
    }
    const ctrlTamano = deslizador('Tamaño', { min: 10, max: 120, valor: o.marca.tamano, formato: (v) => `${v} pt` }, (v) => { o.marca.tamano = v; programar(); });
    const ctrlOpacidad = deslizador('Intensidad', { min: 5, max: 80, valor: Math.round(o.marca.opacidad * 100), formato: (v) => `${v} %` }, (v) => { o.marca.opacidad = v / 100; programar(); });
    const ctrlAngulo = deslizador('Inclinación', { min: -90, max: 90, valor: o.marca.angulo, formato: (v) => `${v}°` }, (v) => { o.marca.angulo = v; programar(); });
    const fichasColor = Object.entries(COLORES).map(([id, c]) => h('button', {
      class: 'ficha ficha-color', type: 'button', 'aria-pressed': String(o.marca.color === id), style: { '--muestra': c.css },
      onclick: () => { o.marca.color = id; fichasColor.forEach((f) => f.setAttribute('aria-pressed', String(f.dataset.color === id))); programar(); },
      dataset: { color: id },
    }, c.texto));
    const grupoPosicion = h('div');
    const entradaRango = h('input', { class: 'entrada entrada-mono', type: 'text', value: o.marca.rango, placeholder: '1-3, 5', 'aria-label': 'Páginas que llevan la marca', oninput: () => { o.marca.rango = entradaRango.value; programar(); } });
    const errorRango = h('p', { class: 'error-campo', hidden: true });
    const grupoPaginas = h('div');

    function sincronizarControles() {
      ctrlTamano.fijar(o.marca.tamano);
      ctrlOpacidad.fijar(Math.round(o.marca.opacidad * 100));
      ctrlAngulo.fijar(o.marca.angulo);
      fichasColor.forEach((f) => f.setAttribute('aria-pressed', String(f.dataset.color === o.marca.color)));
      grupoPosicion.replaceChildren(segmentado('posicion-marca', [
        { valor: 'centro', texto: 'Centro' }, { valor: 'mosaico', texto: 'Mosaico' },
        { valor: 'arriba', texto: 'Arriba' }, { valor: 'abajo', texto: 'Abajo' },
      ], o.marca.posicion, (v) => { o.marca.posicion = v; ctrlAngulo.hidden = v === 'arriba' || v === 'abajo'; programar(); }, 'Dónde va la marca'));
      ctrlAngulo.hidden = o.marca.posicion === 'arriba' || o.marca.posicion === 'abajo';
      grupoPaginas.replaceChildren(segmentado('paginas-marca', [
        { valor: 'todas', texto: 'Todas' }, { valor: 'algunas', texto: 'Solo algunas' },
      ], o.marca.paginas, (v) => { o.marca.paginas = v; entradaRango.closest('.campo').hidden = v !== 'algunas'; programar(); }, 'Qué páginas'));
      entradaRango.closest('.campo').hidden = o.marca.paginas !== 'algunas';
      marcarPreset();
    }

    const panelMarca = h('div', { class: 'insp-grupo' },
      seccion('Empieza por un modelo', h('div', { class: 'fichas' }, fichasPreset)),
      seccion('Texto', campo('Texto de la marca', entradaTexto), filaTramite, avisoCaracteres),
      seccion('Aspecto', ctrlTamano, ctrlOpacidad, h('div', { class: 'campo' }, h('span', { class: 'campo-titulo' }, 'Color'), h('div', { class: 'fichas' }, fichasColor))),
      seccion('Colocación', grupoPosicion, ctrlAngulo),
      seccion('Páginas', grupoPaginas, campo('Escribe las páginas', entradaRango), errorRango));

    /* ---------- controles de la numeración */
    const selFormato = h('select', { class: 'selector', 'aria-label': 'Formato', onchange: () => { o.numeros.formato = selFormato.value; programar(); } },
      FORMATOS.map((f) => h('option', { value: f, selected: f === o.numeros.formato }, f.replace('{n}', String(Math.min(2, d.paginas))).replace('{total}', String(d.paginas)))));
    const rejillaPos = h('div', { class: 'rejilla-posicion', role: 'radiogroup', 'aria-label': 'Dónde va el número' },
      POSICIONES_NUM.map(([id, etq]) => h('label', { title: etq },
        h('input', { type: 'radio', name: 'pos-num', value: id, checked: o.numeros.posicion === id, 'aria-label': etq, onchange: () => { o.numeros.posicion = id; programar(); } }),
        h('span', { 'aria-hidden': 'true' }))));
    const ctrlTamNum = deslizador('Tamaño', { min: 7, max: 18, valor: o.numeros.tamano, formato: (v) => `${v} pt` }, (v) => { o.numeros.tamano = v; programar(); });
    const ctrlMargen = deslizador('Distancia al borde', { min: 14, max: 72, valor: o.numeros.margen, formato: (v) => `${Math.round(v * 0.3528)} mm` }, (v) => { o.numeros.margen = v; programar(); });
    const entradaInicio = h('input', { class: 'entrada entrada-mono entrada-corta', type: 'number', min: 0, max: 99999, value: o.numeros.inicio, oninput: () => { o.numeros.inicio = Math.max(0, Number(entradaInicio.value) || 0); programar(); } });
    const casillaPortada = h('input', { type: 'checkbox', checked: o.numeros.saltarPrimera, onchange: () => { o.numeros.saltarPrimera = casillaPortada.checked; programar(); } });

    const panelNumeros = h('div', { class: 'insp-grupo' },
      seccion('Formato', selFormato),
      seccion('Colocación', h('div', { class: 'campo' }, h('span', { class: 'campo-titulo' }, 'Posición en la hoja'), rejillaPos), ctrlMargen),
      seccion('Aspecto', ctrlTamNum),
      seccion('Numeración',
        campo('Empezar en el número', entradaInicio),
        h('label', { class: 'opcion' }, casillaPortada, h('span', {}, 'No numerar la primera página', h('small', {}, 'Para portadas: la numeración empieza en la segunda.')))));

    const conmutador = segmentado('modo-marcar', [
      { valor: 'marca', texto: 'Marca de agua' }, { valor: 'numeros', texto: 'Números de página' },
    ], o.modo, (v) => { o.modo = v; mostrarPanel(); programar(); }, 'Qué quieres añadir');

    inspector.append(
      h('div', { class: 'insp' },
        cabecera('Marcar y numerar', 'La vista previa muestra la página tal como saldrá.'),
        ...avisosDoc(d, { modifica: true }),
        conmutador, panelMarca, panelNumeros),
      h('div', { class: 'insp-pie' }, estadoEl, boton));

    function mostrarPanel() {
      panelMarca.hidden = o.modo !== 'marca';
      panelNumeros.hidden = o.modo !== 'numeros';
    }

    function paginasMarca() {
      if (o.marca.paginas === 'todas') return { lista: [...Array(d.paginas).keys()], error: null };
      const r = leerRangos(o.marca.rango, d.paginas);
      if (!r.error && !r.paginas.length) return { lista: [], error: 'Escribe qué páginas llevan la marca.' };
      return { lista: r.paginas, error: r.error };
    }

    function programar() {
      if (enPausa) { enPausa = false; aplicadoEn = null; estado(estadoEl, ''); }
      if (pendiente) return;
      pendiente = true;
      requestAnimationFrame(() => { pendiente = false; previsualizar(); refrescarBoton(); });
    }

    function refrescarBoton() {
      if (enPausa) {
        boton.textContent = o.modo === 'marca' ? 'Marca ya añadida' : 'Páginas ya numeradas';
        boton.disabled = true;
        errorRango.hidden = true;
        return;
      }
      if (o.modo === 'marca') {
        const { lista, error } = paginasMarca();
        errorRango.hidden = !error;
        errorRango.textContent = error || '';
        boton.textContent = lista.length === d.paginas ? 'Añadir la marca a todas las páginas' : `Añadir la marca a ${plural(lista.length, 'página', 'páginas')}`;
        boton.disabled = d.protegido || Boolean(error) || !lista.length || !textoMarca(o.marca).trim();
      } else {
        const numeradas = d.paginas - (o.numeros.saltarPrimera ? 1 : 0);
        boton.textContent = `Numerar ${plural(numeradas, 'página', 'páginas')}`;
        boton.disabled = d.protegido || numeradas < 1;
        errorRango.hidden = true;
      }
    }

    function previsualizar() {
      const info = visor.info;
      if (!info || !m) return;
      const g = info.g;
      capaSvg.setAttribute('viewBox', `0 0 ${g.Wd} ${g.Hd}`);
      capaSvg.replaceChildren();
      if (enPausa) return;
      const indice = info.numero - 1;
      if (o.modo === 'marca') {
        const { lista } = paginasMarca();
        const { texto, raros } = limpiarTexto(textoMarca(o.marca), m.juego);
        avisoCaracteres.hidden = !raros.length;
        avisoCaracteres.replaceChildren(raros.length ? nota(`La letra estándar del PDF no tiene estos caracteres y saldrán como «?»: ${raros.join(' ')}`, { tipo: 'aviso' }) : '');
        if (!lista.includes(indice) || !texto.trim()) return;
        const ancho = m.negrita.widthOfTextAtSize(texto, o.marca.tamano);
        const capH = o.marca.tamano * CAP;
        for (const hueco of huecosMarca(o.marca, g, ancho)) {
          capaSvg.append(svg('g', { transform: `translate(${hueco.cx.toFixed(2)} ${(g.Hd - hueco.cy).toFixed(2)}) rotate(${-hueco.a})` },
            svg('text', {
              x: (-ancho / 2).toFixed(2), y: (capH / 2).toFixed(2), 'font-family': 'Helvetica, Arial, sans-serif', 'font-weight': '700',
              'font-size': o.marca.tamano, textLength: ancho.toFixed(2), lengthAdjust: 'spacingAndGlyphs',
              fill: COLORES[o.marca.color].css, 'fill-opacity': o.marca.opacidad,
            }, texto)));
        }
      } else {
        avisoCaracteres.hidden = true;
        const t = textoNumero(o.numeros, indice, d.paginas);
        if (!t) return;
        const ancho = m.normal.widthOfTextAtSize(t, o.numeros.tamano);
        const p = posicionNumero(o.numeros, g, ancho);
        capaSvg.append(svg('text', {
          x: p.x.toFixed(2), y: (g.Hd - p.y).toFixed(2), 'font-family': 'Helvetica, Arial, sans-serif', 'font-size': o.numeros.tamano,
          textLength: ancho.toFixed(2), lengthAdjust: 'spacingAndGlyphs', fill: '#33363d',
        }, t));
      }
    }

    async function aplicar() {
      ocupado(boton, true, 'Aplicando…');
      try {
        const { PDFLib } = await cargarMotor();
        const docLib = await cargarEditable(d.bytes);
        const paginas = docLib.getPages();
        let etiqueta;
        let sufijo;
        let detalle;
        if (o.modo === 'marca') {
          const fuente = await docLib.embedFont(PDFLib.StandardFonts.HelveticaBold);
          const { texto } = limpiarTexto(textoMarca(o.marca), new Set(fuente.getCharacterSet()));
          const { lista } = paginasMarca();
          const [r, gg, b] = COLORES[o.marca.color].rgb;
          const ancho = fuente.widthOfTextAtSize(texto, o.marca.tamano);
          const capH = o.marca.tamano * CAP;
          for (const i of lista) {
            const g = geometriaLib(paginas[i]);
            for (const hueco of huecosMarca(o.marca, g, ancho)) {
              const or = origenTexto(hueco, ancho, capH);
              const p = aPagina(g, or.x, or.y);
              paginas[i].drawText(texto, {
                x: p.x, y: p.y, size: o.marca.tamano, font: fuente, color: PDFLib.rgb(r, gg, b),
                opacity: o.marca.opacidad, rotate: PDFLib.degrees(hueco.a + g.R),
              });
            }
          }
          sufijo = o.marca.preset === 'dni' ? 'copia-protegida' : 'marcado';
          etiqueta = 'añadir la marca de agua';
          detalle = `«${texto}» en ${plural(lista.length, 'página', 'páginas')}`;
        } else {
          const fuente = await docLib.embedFont(PDFLib.StandardFonts.Helvetica);
          let cuenta = 0;
          paginas.forEach((pag, i) => {
            const t = textoNumero(o.numeros, i, paginas.length);
            if (!t) return;
            const g = geometriaLib(pag);
            const ancho = fuente.widthOfTextAtSize(t, o.numeros.tamano);
            const pos = posicionNumero(o.numeros, g, ancho);
            const p = aPagina(g, pos.x, pos.y);
            pag.drawText(t, { x: p.x, y: p.y, size: o.numeros.tamano, font: fuente, color: PDFLib.rgb(0.2, 0.21, 0.24), rotate: PDFLib.degrees(g.R) });
            cuenta += 1;
          });
          sufijo = 'numerado';
          etiqueta = 'numerar las páginas';
          detalle = `${plural(cuenta, 'página numerada', 'páginas numeradas')}`;
        }
        const bytes = await guardar(docLib);
        recienAplicado = true;
        await documento.reemplazar(bytes, sufijo, etiqueta);
        recienAplicado = false;
        const nd = documento.doc();
        mostrarResultado({ tipo: 'pdf', bytes: nd.bytes, nombre: nd.nombre, desde: 'marcar', titulo: o.modo === 'marca' ? 'Marca añadida' : 'Páginas numeradas', detalle: `${detalle} · ${formatoBytes(nd.tamano)}` });
      } catch (e) {
        recienAplicado = false;
        estado(estadoEl, traducirError(e).message, 'error');
        ocupado(boton, false);
      }
    }

    sincronizarControles();
    mostrarPanel();
    refrescarBoton();
    if (enPausa) {
      estado(estadoEl, o.modo === 'marca'
        ? 'La marca ya está en el documento. Si cambias algún ajuste, prepararás otra encima.'
        : 'Los números ya están en el documento. Si cambias algún ajuste, prepararás otros encima.');
    }
    obtenerMetricas().then((x) => { m = x; previsualizar(); }).catch(() => estado(estadoEl, 'No he podido preparar la vista previa.', 'error'));

    return { desmontar: () => visor.destruir() };
  },
};
