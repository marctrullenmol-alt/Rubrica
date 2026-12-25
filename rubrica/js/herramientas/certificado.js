// Firmar con certificado, de dos maneras (las dos dan una firma PAdES):
// - Con AutoFirma, que firma en tu ordenador con el DNIe o un certificado instalado. Rúbrica le pasa el documento por 127.0.0.1.
// - Con el archivo del certificado (.p12 o .pfx), que se abre y firma aquí, en el navegador. Sirve también en el móvil.

import * as documento from '../documento.js';
import { cargarAutoScript, cargarMotor, cargarEditable, rectAPagina, tipoDeArchivo } from '../motor.js';
import { listarFirmas, firmaAJpegBase64 } from '../firmas.js';
import { crearVisor } from '../visor.js';
import { crearCaja } from '../colocar.js';
import { vacio, mostrarResultado } from '../mesa.js';
import {
  h, icono, plural, formatoBytes, bytesABase64, base64ABytes, dataUrlABytes, cabecera, seccion, segmentado, deslizador, nota, estado, ocupado, campo, anunciar,
} from '../util.js';
import { ErrorFirma } from '../firma/asn1.js';
import { abrirP12 } from '../firma/p12.js';
import { firmarPdf, revisarFirma, rellenarTexto, formatearFecha } from '../firma/pades.js';

export const DESCARGA_AUTOFIRMA = 'https://firmaelectronica.gob.es/descargas';

const ALGORITMOS = [
  ['SHA256withRSA', 'SHA-256 (recomendado)'],
  ['SHA384withRSA', 'SHA-384'],
  ['SHA512withRSA', 'SHA-512, si tu certificado lo admite'],
];
const RESUMEN = { SHA256withRSA: 'SHA-256', SHA384withRSA: 'SHA-384', SHA512withRSA: 'SHA-512' };

const FICHAS = [
  ['$$SUBJECTCN$$', 'Titular'],
  ['$$SIGNDATE=dd/MM/yyyy$$', 'Fecha'],
  ['$$SIGNDATE=dd/MM/yyyy HH:mm$$', 'Fecha y hora'],
  ['$$ISSUERCN$$', 'Emisor'],
  ['$$CERTSERIAL$$', 'N.º de serie'],
];

const TEXTO_INICIAL = 'Firmado por $$SUBJECTCN$$\nel $$SIGNDATE=dd/MM/yyyy$$';

const esMovil = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const ajustes = {
  via: esMovil() ? 'archivo' : 'autofirma',
  modo: 'visible', motivo: '', lugar: '', contacto: '', texto: TEXTO_INICIAL, tamano: 8, algoritmo: 'SHA256withRSA', rubricaId: '',
};
let memoria = null; // { version, rect: { pagina, x, y, ancho, alto, g, ejemplo } | null }
let autoScript = null;
// El certificado abierto vive solo en la memoria de esta pestaña. Su clave no se puede exportar.
let identidad = null;
let nombreArchivoCert = '';

/** AutoFirma lee las opciones como un archivo .properties de Java: escapamos barras, saltos y todo lo que no sea ASCII. */
export function escaparPropiedad(valor) {
  let s = '';
  for (const c of String(valor)) {
    const cp = c.codePointAt(0);
    if (c === '\\') s += '\\\\';
    else if (c === '\n') s += '\\n';
    else if (c === '\r') continue;
    else if (c === '\t') s += '\\t';
    else if (cp < 0x20 || cp > 0x7e) {
      for (let i = 0; i < c.length; i += 1) s += `\\u${c.charCodeAt(i).toString(16).padStart(4, '0')}`;
    } else s += c;
  }
  return s;
}

function vistaTexto(texto) {
  const hoy = new Date();
  if (ajustes.via === 'archivo' && identidad) return rellenarTexto(texto, identidad.certificado, hoy);
  return texto
    .replace(/\$\$SUBJECTCN\$\$/g, '[titular del certificado]')
    .replace(/\$\$ISSUERCN\$\$/g, '[entidad emisora]')
    .replace(/\$\$CERTSERIAL\$\$/g, '[n.º de serie]')
    .replace(/\$\$SIGNDATE=([^$]*)\$\$/g, (_, patron) => formatearFecha(hoy, patron));
}

async function prepararAutoScript() {
  if (autoScript) return autoScript;
  const AS = await cargarAutoScript();
  if (!AS || typeof AS.sign !== 'function') throw { tipo: 'carga' };
  AS.setAppName?.('Rubrica');
  AS.cargarAppAfirma();
  autoScript = AS;
  return AS;
}

function traducirAutoFirma(e) {
  const tipo = String(e?.tipo || '');
  if (tipo.includes('AOCancelledOperationException')) return { texto: 'Has cancelado la firma en AutoFirma. El documento no ha cambiado.', clase: '', cancelado: true };
  if (tipo.includes('ApplicationNotFoundException')) return { texto: 'No encuentro AutoFirma en este equipo. Instálala desde el portal oficial firmaelectronica.gob.es (es gratuita), ábrela una vez y vuelve a intentarlo.', clase: 'error', descarga: true };
  if (tipo.includes('TimeoutException')) return { texto: 'AutoFirma no ha respondido a tiempo. Si se ha abierto, termina allí la firma. Si no, comprueba que está instalada y que tu navegador te ha dejado abrirla.', clase: 'error', descarga: true };
  if (tipo.includes('OutOfMemoryError')) return { texto: 'AutoFirma se ha quedado sin memoria con este archivo. Prueba con un PDF más pequeño: puedes separar las páginas que necesitas con Extraer páginas.', clase: 'error' };
  if (tipo.includes('IOException')) return { texto: 'No he podido hablar con AutoFirma. Comprueba que está instalada y que ningún antivirus bloquea la conexión local.', clase: 'error', descarga: true };
  if (tipo === 'carga' || e?.tipo === 'motor') return { texto: 'No he podido cargar el conector de AutoFirma. Recarga la página y prueba otra vez.', clase: 'error' };
  if (tipo === 'respuesta') return { texto: 'AutoFirma ha devuelto algo que no es un PDF. El documento no ha cambiado.', clase: 'error' };
  const dice = e?.mensaje ? ` AutoFirma dice: «${String(e.mensaje).slice(0, 220)}».` : '';
  return { texto: `La firma no se ha completado.${dice}`, clase: 'error' };
}

/** En el documento de ejemplo, el sello empieza dentro de su recuadro punteado. */
function rectEjemplo(d) {
  if (d.info?.Title !== 'Solicitud de ejemplo' || d.info?.Creator !== 'Rúbrica' || d.paginas !== 3 || documento.hayVersionAnterior()) return null;
  const g = { x0: 0, y0: 0, W: 595.28, H: 841.89, R: 0, Wd: 595.28, Hd: 841.89 };
  return { pagina: 3, x: 64 / g.Wd, y: (g.Hd - 120 - 74) / g.Hd, ancho: 260 / g.Wd, alto: 74 / g.Hd, g, ejemplo: true };
}

function requisitosAutoFirma() {
  return h('ol', { class: 'requisitos' },
    h('li', {}, h('strong', {}, 'AutoFirma instalada. '), 'Es la aplicación gratuita del Gobierno de España. ',
      h('a', { href: DESCARGA_AUTOFIRMA, target: '_blank', rel: 'noopener noreferrer' }, 'Descárgala aquí'), '.'),
    h('li', {}, h('strong', {}, 'Tu certificado. '), 'El DNI electrónico con su lector, o un certificado como el de la FNMT instalado en tu equipo.'),
    h('li', {}, h('strong', {}, 'Un ordenador. '), 'AutoFirma no funciona en el móvil. Allí, firma con el archivo de tu certificado.'));
}

function requisitosArchivo() {
  return h('ol', { class: 'requisitos' },
    h('li', {}, h('strong', {}, 'El archivo de tu certificado. '), 'Un .p12 o .pfx: la copia que se guarda al exportar el certificado desde el navegador o desde el almacén de certificados del equipo.'),
    h('li', {}, h('strong', {}, 'Su contraseña. '), 'La que pusiste al exportarlo. Se escribe aquí, pero no sale de este navegador.'),
    h('li', {}, h('strong', {}, 'Cualquier dispositivo. '), 'Funciona en el móvil, la tableta y el ordenador. El DNI electrónico no sirve así, porque su clave no sale de la tarjeta: para el DNIe usa AutoFirma en un ordenador.'));
}

const fechaLarga = (f) => (f ? f.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) : 'sin fecha');

function certificadoVigente() {
  if (!identidad) return false;
  const { desde, hasta } = identidad.certificado;
  const ahora = Date.now();
  return !(hasta && hasta.getTime() < ahora) && !(desde && desde.getTime() > ahora);
}

export default {
  id: 'certificado',
  titulo: 'Firmar con certificado',
  montar({ escenario, inspector }) {
    const d = documento.doc();
    if (!d) {
      vacio(escenario, { titulo: 'Abre el PDF que vas a firmar', texto: 'Lo firmarás con AutoFirma o con el archivo de tu certificado, aquí mismo.' });
      inspector.append(h('div', { class: 'insp' },
        cabecera('Firmar con certificado', 'Firma con tu certificado digital. Hay dos maneras: con AutoFirma en un ordenador, o con el archivo de tu certificado en cualquier dispositivo.'),
        seccion('Con AutoFirma', requisitosAutoFirma()),
        seccion('Con el archivo de tu certificado', requisitosArchivo())));
      return {};
    }
    if (memoria?.version !== d.version) memoria = { version: d.version, rect: rectEjemplo(d) };
    const st = memoria;
    const movil = esMovil();
    let caja = null;
    let firmando = false;
    let destruido = false;
    let firmasGuardadas = [];
    let dibujo = null;
    let archivoCert = null;

    /* ---------- escenario */
    const visor = crearVisor(escenario, d, {
      pagina: st.rect?.pagina || d.paginas,
      ayuda: 'Arrastra sobre la página para dibujar dónde irá el sello.',
      alPintar: () => { pintarSello(); refrescar(); },
    });
    const capa = visor.capa;

    function fraccion(e) {
      const r = capa.getBoundingClientRect();
      return { fx: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), fy: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
    }

    capa.addEventListener('pointerdown', (e) => {
      if (e.target !== capa || ajustes.modo !== 'visible' || !visor.info || e.button !== 0 || firmando) return;
      e.preventDefault();
      const { fx, fy } = fraccion(e);
      dibujo = { id: e.pointerId, fx, fy, el: h('div', { class: 'rect-temporal', 'aria-hidden': 'true' }) };
      capa.append(dibujo.el);
      capa.setPointerCapture(e.pointerId);
    });
    capa.addEventListener('pointermove', (e) => {
      if (!dibujo || e.pointerId !== dibujo.id) return;
      const { fx, fy } = fraccion(e);
      Object.assign(dibujo.el.style, {
        left: `${Math.min(fx, dibujo.fx) * 100}%`, top: `${Math.min(fy, dibujo.fy) * 100}%`,
        width: `${Math.abs(fx - dibujo.fx) * 100}%`, height: `${Math.abs(fy - dibujo.fy) * 100}%`,
      });
    });
    const terminar = (e) => {
      if (!dibujo || e.pointerId !== dibujo.id) return;
      const { fx, fy } = fraccion(e);
      dibujo.el.remove();
      const { g, numero } = visor.info;
      let ancho = Math.abs(fx - dibujo.fx);
      let alto = Math.abs(fy - dibujo.fy);
      let x = Math.min(fx, dibujo.fx);
      let y = Math.min(fy, dibujo.fy);
      if (ancho < 0.02 && alto < 0.02) {
        // Un clic: sello de tamaño normal centrado ahí.
        ancho = Math.min(220 / g.Wd, 0.7);
        alto = Math.min(64 / g.Hd, 0.3);
        x = dibujo.fx - ancho / 2;
        y = dibujo.fy - alto / 2;
      }
      dibujo = null;
      st.rect = { pagina: numero, x, y, ancho, alto, g };
      pintarSello();
      caja?.el.focus({ preventScroll: true });
      refrescar();
      anunciar(`Sello colocado en la página ${numero}.`);
    };
    capa.addEventListener('pointerup', terminar);
    capa.addEventListener('pointercancel', () => { dibujo?.el.remove(); dibujo = null; });

    function esquina(lado) {
      const info = visor.info;
      if (!info) return;
      const { g, numero } = info;
      const ancho = Math.min(220 / g.Wd, 0.7);
      const alto = Math.min(64 / g.Hd, 0.3);
      const margenX = 40 / g.Wd;
      st.rect = { pagina: numero, x: lado === 'der' ? 1 - ancho - margenX : margenX, y: 1 - alto - 56 / g.Hd, ancho, alto, g };
      pintarSello();
      refrescar();
      caja?.el.focus({ preventScroll: true });
    }

    function pintarSello() {
      caja?.quitar();
      caja = null;
      const info = visor.info;
      if (!info || destruido) return;
      capa.classList.toggle('colocando', ajustes.modo === 'visible');
      if (ajustes.modo !== 'visible' || !st.rect || st.rect.pagina !== info.numero) return;
      const contenido = h('div', { class: 'sello-cert-cuerpo' },
        h('span', { class: 'sello-cert-etiqueta' }, 'Sello de firma'),
        h('img', { class: 'sello-cert-rubrica', alt: '', hidden: true, draggable: 'false' }),
        h('div', { class: 'sello-cert-texto' }));
      caja = crearCaja(capa, st.rect, {
        clase: 'sello-cert', contenido, etiqueta: `Sello de la firma en la página ${info.numero}`,
        minAncho: Math.min(80 / info.g.Wd, 0.5), minAlto: Math.min(26 / info.g.Hd, 0.3),
        alCambiar: (r) => { Object.assign(st.rect, r); st.rect.ejemplo = false; actualizarParametros(); },
        alQuitar: () => { st.rect = null; pintarSello(); refrescar(); anunciar('Sello quitado. Dibuja otro en la página o elige firma invisible.'); },
      });
      st.rect.g = info.g;
      Object.assign(st.rect, caja.rect);
      previsualizarTexto();
    }

    function previsualizarTexto() {
      if (!caja || !visor.info) return;
      const texto = caja.el.querySelector('.sello-cert-texto');
      texto.textContent = vistaTexto(ajustes.texto);
      texto.style.fontSize = `${(ajustes.tamano * visor.info.escala).toFixed(2)}px`;
      const img = caja.el.querySelector('.sello-cert-rubrica');
      const f = firmasGuardadas.find((x) => x.id === ajustes.rubricaId);
      img.hidden = !f;
      if (f) img.src = f.dataUrl;
      caja.el.classList.toggle('con-rubrica', Boolean(f));
    }

    /* ---------- inspector: cómo firmar */
    const ayudaVia = h('p', { class: 'body-6' });
    const selectorVia = segmentado('via-cert', [{ valor: 'autofirma', texto: 'Con AutoFirma' }, { valor: 'archivo', texto: 'Con archivo .p12' }], ajustes.via, (v) => {
      ajustes.via = v;
      estado(estadoEl, '');
      verDescarga(false);
      mostrarVia();
      previsualizarTexto();
      refrescar();
    }, 'Cómo firmar');

    /* ---------- inspector: el archivo del certificado */
    const entradaCert = h('input', {
      type: 'file', accept: '.p12,.pfx,application/x-pkcs12', hidden: true,
      onchange: () => { archivoCert = entradaCert.files[0] || null; entradaCert.value = ''; estado(estadoCert, ''); pintarArchivo(); if (archivoCert) clave.focus(); },
    });
    const botonElegir = h('button', { class: 'boton boton-secundario boton-ancho', type: 'button', onclick: () => entradaCert.click() });
    const nombreElegido = h('p', { class: 'caption-5 archivo-cert-nombre' });
    const clave = h('input', {
      class: 'entrada', type: 'password', autocomplete: 'off', spellcheck: false, name: 'clave-certificado',
      oninput: () => clave.removeAttribute('aria-invalid'),
    });
    const botonAbrir = h('button', { class: 'boton boton-primario boton-ancho', type: 'submit' }, 'Abrir el certificado');
    const estadoCert = h('p', { class: 'estado', role: 'status' });
    const formCert = h('form', { class: 'insp-grupo', onsubmit: (e) => { e.preventDefault(); abrirCertificado(); } },
      h('div', { class: 'campo' }, h('span', { class: 'campo-titulo' }, 'Archivo del certificado'), botonElegir, entradaCert, nombreElegido),
      campo('Contraseña del archivo', clave),
      botonAbrir, estadoCert,
      nota('El archivo y la contraseña no salen de este navegador. El certificado se queda abierto solo mientras no cierres esta pestaña.', { icono: 'i-candado' }));
    const tarjeta = h('div', { class: 'tarjeta-cert' });
    const bloqueArchivo = seccion('Tu certificado', formCert, tarjeta);

    function pintarArchivo() {
      botonElegir.replaceChildren(icono('i-abrir'), archivoCert ? 'Elegir otro archivo' : 'Elegir el archivo .p12 o .pfx');
      nombreElegido.textContent = archivoCert ? `${archivoCert.name} · ${formatoBytes(archivoCert.size)}` : 'Aún no has elegido ningún archivo.';
    }

    function pintarCertificado() {
      formCert.hidden = Boolean(identidad);
      tarjeta.hidden = !identidad;
      if (!identidad) { tarjeta.replaceChildren(); return; }
      const c = identidad.certificado;
      const ahora = Date.now();
      const nif = c.sujeto.serialNumber ? c.sujeto.serialNumber.replace(/^IDC[A-Z]{2}-/, '') : '';
      const avisosCert = [];
      if (c.hasta && c.hasta.getTime() < ahora) {
        avisosCert.push(nota(`Este certificado caducó el ${fechaLarga(c.hasta)}. Una firma con él no sería válida: renuévalo y exporta el nuevo.`, { tipo: 'peligro' }));
      } else if (c.desde && c.desde.getTime() > ahora) {
        avisosCert.push(nota(`Este certificado aún no vale: empieza a valer el ${fechaLarga(c.desde)}.`, { tipo: 'peligro' }));
      } else if (c.hasta && c.hasta.getTime() - ahora < 30 * 864e5) {
        avisosCert.push(nota(`Caduca pronto, el ${fechaLarga(c.hasta)}. Renuévalo a tiempo.`, { tipo: 'aviso' }));
      }
      if (c.usoClave && !c.usoClave.firma && !c.usoClave.noRepudio) {
        avisosCert.push(nota('Este certificado no está pensado para firmar documentos. Puede que no acepten la firma.', { tipo: 'aviso' }));
      }
      tarjeta.replaceChildren(
        h('div', { class: 'tarjeta-cert-cabeza' }, icono('i-certificado'),
          h('div', {}, h('strong', {}, c.nombre), nif && !c.nombre.includes(nif) ? h('span', {}, nif) : null)),
        h('dl', { class: 'tarjeta-cert-datos' },
          h('dt', {}, 'Emitido por'), h('dd', {}, c.nombreEmisor),
          h('dt', {}, 'Válido hasta'), h('dd', {}, fechaLarga(c.hasta)),
          h('dt', {}, 'Archivo'), h('dd', {}, nombreArchivoCert)),
        ...avisosCert,
        h('button', { class: 'boton-enlace', type: 'button', onclick: () => olvidar() }, 'Usar otro certificado'));
    }

    async function abrirCertificado() {
      if (!archivoCert) {
        estado(estadoCert, 'Elige primero el archivo de tu certificado.', 'error');
        botonElegir.focus();
        return;
      }
      if (archivoCert.size > 2 * 1024 * 1024) {
        estado(estadoCert, `«${archivoCert.name}» es demasiado grande para ser un certificado. Elige el archivo .p12 o .pfx.`, 'error');
        return;
      }
      ocupado(botonAbrir, true, 'Abriendo…');
      estado(estadoCert, '');
      try {
        const bytes = new Uint8Array(await archivoCert.arrayBuffer());
        try {
          identidad = await abrirP12(bytes, clave.value);
        } finally {
          bytes.fill(0);
        }
        nombreArchivoCert = archivoCert.name;
        archivoCert = null;
        clave.value = '';
        if (destruido) return;
        pintarArchivo();
        pintarCertificado();
        previsualizarTexto();
        refrescar();
        anunciar(`Certificado abierto: ${identidad.certificado.nombre}.`);
      } catch (e) {
        if (!(e instanceof ErrorFirma)) console.error(e);
        estado(estadoCert, e instanceof ErrorFirma ? e.message : 'No he podido abrir este certificado. Comprueba que es un .p12 o .pfx y prueba otra vez.', 'error');
        if (e?.tipo === 'contrasena') { clave.setAttribute('aria-invalid', 'true'); clave.focus(); clave.select(); }
      } finally {
        ocupado(botonAbrir, false);
      }
    }

    function olvidar() {
      identidad = null;
      nombreArchivoCert = '';
      pintarArchivo();
      pintarCertificado();
      previsualizarTexto();
      refrescar();
      anunciar('Certificado cerrado. Puedes abrir otro.');
      botonElegir.focus();
    }

    /* ---------- inspector: sello y datos */
    const ficha = (texto, fn) => h('button', { class: 'ficha', type: 'button', onclick: fn }, texto);
    const ayudaModo = h('p', { class: 'body-6' });
    const resumenSello = h('p', { class: 'caption-5 resumen-sello' });
    const avisoEjemplo = h('div', { hidden: true }, nota('He puesto el sello en el recuadro punteado del ejemplo. Puedes moverlo o dibujar otro.', { icono: 'i-sello' }));
    const avisoGiro = h('div', { hidden: true }, nota('Esta página está girada. AutoFirma podría dibujar el texto del sello girado con ella: compruébalo en el PDF firmado.', { tipo: 'aviso' }));
    const bloqueVisible = h('div', { class: 'insp-grupo' },
      h('div', { class: 'fichas' }, ficha('Abajo a la derecha', () => esquina('der')), ficha('Abajo a la izquierda', () => esquina('izq'))),
      resumenSello, avisoEjemplo, avisoGiro);

    const entrada = (clave2, props = {}) => {
      const el = h('input', { class: 'entrada', type: 'text', value: ajustes[clave2], maxLength: 120, ...props, oninput: () => { ajustes[clave2] = el.value; actualizarParametros(); } });
      return el;
    };
    const area = h('textarea', { class: 'area', rows: 3, value: ajustes.texto, spellcheck: false, oninput: () => { ajustes.texto = area.value; previsualizarTexto(); actualizarParametros(); } });
    function insertar(token) {
      const a = area.selectionStart ?? area.value.length;
      const b = area.selectionEnd ?? a;
      area.value = area.value.slice(0, a) + token + area.value.slice(b);
      area.focus();
      area.selectionStart = a + token.length;
      area.selectionEnd = a + token.length;
      ajustes.texto = area.value;
      previsualizarTexto();
      actualizarParametros();
    }
    const tamano = deslizador('Tamaño de la letra', { min: 5, max: 16, valor: ajustes.tamano, formato: (v) => `${v} pt` }, (v) => { ajustes.tamano = v; previsualizarTexto(); actualizarParametros(); });
    const selRubrica = h('select', { class: 'selector', onchange: () => { ajustes.rubricaId = selRubrica.value; previsualizarTexto(); actualizarParametros(); } });
    const campoRubricaEl = campo('Tu rúbrica dentro del sello', selRubrica, ' ');
    const ayudaRubrica = campoRubricaEl.querySelector('small');
    const campoRubrica = h('div', { hidden: true }, campoRubricaEl);
    const sinRubrica = h('p', { class: 'caption-5' }, 'Si guardas tu firma manuscrita en ', h('a', { href: '#/mesa/rubricar' }, 'Rubricar'), ', podrás añadirla al sello.');
    const campoTexto = campo('Texto', area, ' ');
    const ayudaTexto = campoTexto.querySelector('small');
    const bloqueTexto = seccion('Texto del sello',
      campoTexto,
      h('div', { class: 'fichas', role: 'group', 'aria-label': 'Insertar un dato del certificado' }, FICHAS.map(([token, texto]) => ficha(`+ ${texto}`, () => insertar(token)))),
      tamano, campoRubrica, sinRubrica);

    const selAlgoritmo = h('select', { class: 'selector', onchange: () => { ajustes.algoritmo = selAlgoritmo.value; actualizarParametros(); } },
      ALGORITMOS.map(([v, t]) => h('option', { value: v, selected: v === ajustes.algoritmo }, t)));
    const preParametros = h('pre', { class: 'coordenadas' });
    const bloqueParametros = h('div', { class: 'insp-grupo' }, h('p', { class: 'caption-3' }, 'Lo que Rúbrica pasa a AutoFirma'), preParametros);
    const detallesRequisitos = h('details', { class: 'insp-detalles' }, h('summary', {}, 'Lo que necesitas para firmar'), h('div'));

    /* ---------- inspector: pie */
    const estadoEl = h('p', { class: 'estado', role: 'status' });
    const pista = h('p', { class: 'caption-5 pista-firma' });
    const boton = h('button', { class: 'boton boton-primario boton-lg boton-ancho', type: 'button', onclick: () => firmar() }, 'Firmar con AutoFirma');
    const estadoProbar = h('p', { class: 'estado', role: 'status' });
    const botonProbar = h('button', { class: 'boton-enlace', type: 'button', onclick: () => comprobar() }, 'Comprobar que AutoFirma responde');
    const filaProbar = h('div', { class: 'insp-fila insp-fila-enlaces' }, botonProbar);
    // Solo aparece cuando AutoFirma no contesta: es justo cuando hace falta.
    const enlaceDescarga = h('a', { class: 'boton boton-secundario boton-ancho', href: DESCARGA_AUTOFIRMA, target: '_blank', rel: 'noopener noreferrer', title: DESCARGA_AUTOFIRMA, hidden: true }, 'Descargar AutoFirma');
    const verDescarga = (si) => { enlaceDescarga.hidden = !si; };

    /* ---------- avisos del documento */
    const avisoMovil = h('div', { hidden: true }, nota('AutoFirma solo funciona en un ordenador con Windows, macOS o Linux. En el móvil, elige «Con archivo .p12» y firma con el archivo de tu certificado.', { tipo: 'aviso' }));
    const avisosDoc = [];
    let avisoFirmasAutoFirma = null;
    let avisoFirmasArchivo = null;
    if (d.protegido) {
      avisosDoc.push(nota([h('strong', {}, 'Este PDF está protegido. '), 'Guarda antes una copia sin protección: ábrelo en tu lector, elige Imprimir y luego Guardar como PDF.'], { tipo: 'peligro', icono: 'i-candado' }));
    } else if (d.firmas) {
      const cuantas = plural(d.firmas, 'firma', 'firmas');
      avisoFirmasAutoFirma = h('div', {}, nota(`Ya lleva ${cuantas} con certificado. Tu firma se añadirá sin invalidar ${d.firmas === 1 ? 'la anterior' : 'las anteriores'}.`, { icono: 'i-certificado' }));
      avisoFirmasArchivo = h('div', {}, nota([h('strong', {}, `Ya lleva ${cuantas} con certificado. `),
        `Con el archivo .p12 no puedo añadir otra sin invalidar ${d.firmas === 1 ? 'la que tiene' : 'las que tiene'}. Fírmalo con AutoFirma en un ordenador: AutoFirma sí añade firmas.`], { tipo: 'peligro' }));
      avisosDoc.push(avisoFirmasAutoFirma, avisoFirmasArchivo);
    }

    inspector.append(
      h('div', { class: 'insp' },
        cabecera('Firmar con certificado', 'Firma el PDF con tu certificado digital, en el formato PAdES que usan AutoFirma y las administraciones.'),
        seccion('Cómo firmar', selectorVia, ayudaVia),
        avisoMovil,
        ...avisosDoc,
        bloqueArchivo,
        seccion('Cómo se verá',
          segmentado('modo-cert', [{ valor: 'visible', texto: 'Visible en la página' }, { valor: 'invisible', texto: 'Invisible' }], ajustes.modo, (v) => {
            ajustes.modo = v;
            mostrarModo();
            pintarSello();
            refrescar();
          }, 'Cómo se verá la firma'),
          ayudaModo, bloqueVisible),
        seccion('Datos de la firma',
          campo('Motivo', entrada('motivo', { placeholder: 'Conformidad con la solicitud' })),
          campo('Lugar', entrada('lugar', { placeholder: 'Madrid' })),
          campo('Contacto', entrada('contacto', { placeholder: 'Opcional' }), 'Quedan guardados dentro de la firma.')),
        bloqueTexto,
        h('details', { class: 'insp-detalles' },
          h('summary', {}, 'Opciones avanzadas'),
          campo('Algoritmo de firma', selAlgoritmo),
          bloqueParametros),
        detallesRequisitos),
      h('div', { class: 'insp-pie' },
        estadoEl, enlaceDescarga, pista, boton,
        filaProbar,
        estadoProbar));

    function mostrarVia() {
      const archivo = ajustes.via === 'archivo';
      ayudaVia.textContent = archivo
        ? 'Abres aquí el archivo de tu certificado y la firma se hace en este navegador. Ni el archivo ni la contraseña salen de él. Sirve también en el móvil.'
        : 'AutoFirma firma con tu DNIe o con el certificado instalado en tu ordenador. Tu PIN se escribe en AutoFirma, nunca en esta página.';
      bloqueArchivo.hidden = !archivo;
      avisoMovil.hidden = !(movil && !archivo);
      if (avisoFirmasAutoFirma) avisoFirmasAutoFirma.hidden = archivo;
      if (avisoFirmasArchivo) avisoFirmasArchivo.hidden = !archivo;
      bloqueParametros.hidden = archivo;
      filaProbar.hidden = archivo;
      estadoProbar.hidden = archivo;
      detallesRequisitos.lastChild.replaceWith(archivo ? requisitosArchivo() : requisitosAutoFirma());
      ayudaTexto.textContent = archivo ? 'Los huecos entre $$ se rellenan con los datos de tu certificado.' : 'Los huecos entre $$ los rellena AutoFirma con los datos de tu certificado.';
      ayudaRubrica.textContent = archivo ? 'Se dibuja a la izquierda del texto.' : 'AutoFirma la dibuja junto al texto. Si tu versión no la admite, el sello saldrá solo con texto.';
      if (!firmando) boton.textContent = archivo ? 'Firmar con tu certificado' : 'Firmar con AutoFirma';
    }

    function mostrarModo() {
      const visible = ajustes.modo === 'visible';
      bloqueVisible.hidden = !visible;
      bloqueTexto.hidden = !visible;
      ayudaModo.textContent = visible
        ? 'Un recuadro en la página con tu nombre y la fecha. Dibújalo arrastrando sobre la página.'
        : 'La firma va dentro del archivo sin ocupar sitio en las páginas. Se ve en el panel de firmas de cualquier lector de PDF.';
    }

    function construirParametros({ rubrica = null, vista = false } = {}) {
      const lineas = ['mode=implicit'];
      const poner = (k, v) => {
        const s = String(v ?? '').trim();
        if (s) lineas.push(`${k}=${escaparPropiedad(s)}`);
      };
      poner('signReason', ajustes.motivo);
      poner('signatureProductionCity', ajustes.lugar);
      poner('signerContact', ajustes.contacto);
      if (ajustes.modo === 'visible' && st.rect?.g) {
        const r = rectAPagina(st.rect.g, st.rect);
        poner('signaturePage', st.rect.pagina);
        poner('signaturePositionOnPageLowerLeftX', Math.round(r.x1));
        poner('signaturePositionOnPageLowerLeftY', Math.round(r.y1));
        poner('signaturePositionOnPageUpperRightX', Math.round(r.x2));
        poner('signaturePositionOnPageUpperRightY', Math.round(r.y2));
        poner('layer2Text', ajustes.texto);
        poner('layer2FontSize', ajustes.tamano);
        if (vista && ajustes.rubricaId && firmasGuardadas.some((f) => f.id === ajustes.rubricaId)) lineas.push('signatureRubricImage=(tu rúbrica, en JPEG)');
        else if (rubrica) lineas.push(`signatureRubricImage=${rubrica}`);
      }
      return lineas.join('\n');
    }

    function actualizarParametros() {
      preParametros.textContent = `${construirParametros({ vista: true })}\n\nDocumento: ${d.nombre} (${formatoBytes(d.tamano)})\nAlgoritmo: ${ajustes.algoritmo} · Formato: PAdES`;
    }

    function refrescar() {
      const visible = ajustes.modo === 'visible';
      const archivo = ajustes.via === 'archivo';
      if (visible) {
        if (st.rect) {
          resumenSello.textContent = st.rect.pagina === visor.pagina
            ? `Sello en esta página (${st.rect.pagina}). Muévelo, cambia su tamaño desde la esquina o arrastra en otro sitio para dibujar uno nuevo.`
            : `Sello en la página ${st.rect.pagina}. Ve a esa página para moverlo.`;
        } else {
          resumenSello.textContent = 'Aún no has dibujado el sello. Arrastra sobre la página o usa uno de los atajos.';
        }
      }
      avisoEjemplo.hidden = !(visible && st.rect?.ejemplo);
      avisoGiro.hidden = !(visible && !archivo && st.rect?.g && st.rect.g.R !== 0);
      let motivo = '';
      if (archivo && !identidad) motivo = 'Abre antes el archivo de tu certificado.';
      else if (archivo && !certificadoVigente()) motivo = 'Este certificado no está vigente: no se puede firmar con él.';
      else if (visible && !st.rect) motivo = 'Dibuja antes dónde irá el sello.';
      pista.textContent = firmando || d.protegido || (archivo && d.firmas) || (!archivo && movil) ? '' : motivo;
      pista.hidden = !pista.textContent;
      boton.disabled = firmando || d.protegido || (visible && !st.rect) || (archivo ? !certificadoVigente() || d.firmas > 0 : movil);
      botonProbar.disabled = firmando || movil;
      actualizarParametros();
    }

    function terminarConError(texto, clase = 'error', descarga = false) {
      firmando = false;
      estado(estadoEl, texto, clase);
      verDescarga(descarga);
      ocupado(boton, false);
      refrescar();
    }

    async function exito(bytes) {
      const pagina = st.rect?.pagina;
      const visible = ajustes.modo === 'visible';
      firmando = false;
      await documento.reemplazar(bytes, 'firmado', 'firmar con certificado');
      const nd = documento.doc();
      mostrarResultado({
        tipo: 'pdf', bytes: nd.bytes, nombre: nd.nombre, desde: 'certificado', firmado: true,
        titulo: 'Documento firmado', detalle: `${visible ? `Firma visible en la página ${pagina}` : 'Firma invisible'} · ${formatoBytes(nd.tamano)}`,
      });
    }

    function firmar() {
      if (firmando) return;
      if (ajustes.via === 'archivo') firmarConArchivo();
      else firmarConAutoFirma();
    }

    async function firmarConArchivo() {
      if (!identidad) return;
      firmando = true;
      ocupado(boton, true, 'Firmando…');
      estado(estadoEl, '');
      refrescar();
      try {
        const { PDFLib } = await cargarMotor();
        const docLib = await cargarEditable(d.bytes);
        let visible = null;
        if (ajustes.modo === 'visible' && st.rect?.g) {
          const f = firmasGuardadas.find((x) => x.id === ajustes.rubricaId);
          visible = {
            pagina: st.rect.pagina,
            rect: rectAPagina(st.rect.g, st.rect),
            giro: st.rect.g.R,
            texto: ajustes.texto,
            tamano: ajustes.tamano,
            imagenPng: f ? dataUrlABytes(f.dataUrl) : null,
          };
        }
        const bytes = await firmarPdf(PDFLib, docLib, identidad, {
          hash: RESUMEN[ajustes.algoritmo] || 'SHA-256',
          motivo: ajustes.motivo.trim(), lugar: ajustes.lugar.trim(), contacto: ajustes.contacto.trim(),
          visible,
        });
        if (!revisarFirma(bytes)) throw new ErrorFirma('pdf', 'La firma no ha salido bien. El documento no ha cambiado.');
        await exito(bytes);
      } catch (e) {
        if (!(e instanceof ErrorFirma) && !e?.tipo) console.error(e);
        const texto = e instanceof ErrorFirma || e?.tipo
          ? `${e.message}${/no ha cambiado/.test(e.message) ? '' : ' El documento no ha cambiado.'}`
          : 'Algo ha fallado al firmar. Recarga la página y prueba otra vez. El documento no ha cambiado.';
        terminarConError(texto);
      }
    }

    async function firmarConAutoFirma() {
      firmando = true;
      verDescarga(false);
      ocupado(boton, true, 'Esperando a AutoFirma…');
      refrescar();
      estado(estadoEl, 'Si tu navegador pregunta si quieres abrir AutoFirma, acepta. Después elige tu certificado y escribe el PIN en la ventana de AutoFirma.', 'aviso');
      try {
        const AS = await prepararAutoScript();
        let rubrica = null;
        const f = firmasGuardadas.find((x) => x.id === ajustes.rubricaId);
        if (ajustes.modo === 'visible' && f) rubrica = await firmaAJpegBase64(f, 160);
        const parametros = construirParametros({ rubrica });
        const datos = bytesABase64(d.bytes);
        const firmaB64 = await new Promise((ok, ko) => {
          AS.sign(datos, ajustes.algoritmo, 'PAdES', parametros, (firma) => ok(firma), (tipo, mensaje) => ko({ tipo, mensaje }));
        });
        const bytes = base64ABytes(String(firmaB64 || ''));
        if (tipoDeArchivo(bytes) !== 'pdf') throw { tipo: 'respuesta' };
        await exito(bytes);
      } catch (e) {
        if (e instanceof Error && e.tipo !== 'motor') {
          console.error(e);
          terminarConError(e.tipo ? e.message : 'Algo ha fallado al preparar la firma. Recarga la página y prueba otra vez. El documento no ha cambiado.');
        } else {
          const m = traducirAutoFirma(e);
          terminarConError(m.texto, m.clase, Boolean(m.descarga));
        }
      }
    }

    async function comprobar() {
      ocupado(botonProbar, true, 'Abriendo AutoFirma…');
      estado(estadoProbar, 'Se abrirá AutoFirma para que elijas un certificado. Es solo una prueba: no se firma nada.');
      try {
        const AS = await prepararAutoScript();
        await new Promise((ok, ko) => AS.selectCertificate(null, ok, (tipo, mensaje) => ko({ tipo, mensaje })));
        estado(estadoProbar, 'AutoFirma responde y ve tu certificado. Ya puedes firmar.', 'exito');
        verDescarga(false);
      } catch (e) {
        const m = traducirAutoFirma(e);
        if (m.cancelado) estado(estadoProbar, 'AutoFirma responde: has cerrado su ventana sin elegir certificado. Ya puedes firmar.', 'exito');
        else estado(estadoProbar, m.texto, m.clase);
        verDescarga(Boolean(m.descarga));
      } finally {
        ocupado(botonProbar, false);
      }
    }

    listarFirmas().then((lista) => {
      if (destruido) return;
      firmasGuardadas = lista;
      selRubrica.replaceChildren(h('option', { value: '' }, 'Sin rúbrica'),
        ...lista.map((f) => h('option', { value: f.id, selected: f.id === ajustes.rubricaId }, f.name)));
      campoRubrica.hidden = lista.length === 0;
      sinRubrica.hidden = lista.length > 0;
      if (!lista.some((f) => f.id === ajustes.rubricaId)) ajustes.rubricaId = '';
      previsualizarTexto();
      actualizarParametros();
    }).catch(() => { /* sin almacén: el sello va solo con texto */ });

    pintarArchivo();
    pintarCertificado();
    mostrarVia();
    mostrarModo();
    refrescar();
    return {
      desmontar() {
        destruido = true;
        visor.destruir();
      },
    };
  },
};
