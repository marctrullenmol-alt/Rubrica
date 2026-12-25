// Firmas manuscritas guardadas en este navegador (IndexedDB), compatibles con firmar-pdf.

import { uid, clamp } from './util.js';

const BD = 'firmar-pdf';
const ALMACEN = 'signatures';

function abrirBd() {
  return new Promise((resolver, rechazar) => {
    const pet = indexedDB.open(BD, 1);
    pet.onupgradeneeded = () => {
      if (!pet.result.objectStoreNames.contains(ALMACEN)) pet.result.createObjectStore(ALMACEN, { keyPath: 'id' });
    };
    pet.onsuccess = () => resolver(pet.result);
    pet.onerror = () => rechazar(pet.error);
    pet.onblocked = () => rechazar(new Error('Base de datos bloqueada'));
  });
}

async function transaccion(modo, fn) {
  const bd = await abrirBd();
  return new Promise((resolver, rechazar) => {
    const tx = bd.transaction(ALMACEN, modo);
    const resultado = fn(tx.objectStore(ALMACEN));
    tx.oncomplete = () => { bd.close(); resolver(resultado?.result ?? resultado); };
    tx.onerror = () => { bd.close(); rechazar(tx.error); };
    tx.onabort = () => { bd.close(); rechazar(tx.error); };
  });
}

export async function listarFirmas() {
  const todas = await transaccion('readonly', (s) => s.getAll());
  return (todas || []).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

export const guardarFirma = (f) => transaccion('readwrite', (s) => s.put(f));
export const borrarFirma = (id) => transaccion('readwrite', (s) => s.delete(id));

export function nuevaFirma(nombre, imagen) {
  return {
    id: uid(),
    name: nombre,
    dataUrl: imagen.dataUrl,
    width: imagen.width,
    height: imagen.height,
    createdAt: Date.now(),
  };
}

/* ---------------------------------------------------------- imágenes */

function cargarImagen(url) {
  return new Promise((resolver, rechazar) => {
    const img = new Image();
    img.onload = () => resolver(img);
    img.onerror = () => rechazar(new Error('imagen'));
    img.src = url;
  });
}

/** Recorta al contenido con un pequeño margen. */
function recortar(lienzo, margen = 8) {
  const ctx = lienzo.getContext('2d');
  const { width: w, height: hgt } = lienzo;
  const datos = ctx.getImageData(0, 0, w, hgt).data;
  let x1 = w; let y1 = hgt; let x2 = -1; let y2 = -1;
  for (let y = 0; y < hgt; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (datos[(y * w + x) * 4 + 3] > 12) {
        if (x < x1) x1 = x;
        if (x > x2) x2 = x;
        if (y < y1) y1 = y;
        if (y > y2) y2 = y;
      }
    }
  }
  if (x2 < 0) return null;
  x1 = Math.max(0, x1 - margen); y1 = Math.max(0, y1 - margen);
  x2 = Math.min(w - 1, x2 + margen); y2 = Math.min(hgt - 1, y2 + margen);
  const salida = document.createElement('canvas');
  salida.width = x2 - x1 + 1;
  salida.height = y2 - y1 + 1;
  salida.getContext('2d').drawImage(lienzo, x1, y1, salida.width, salida.height, 0, 0, salida.width, salida.height);
  return salida;
}

/** Convierte una imagen subida en PNG; si se pide, vuelve transparente el papel blanco. */
export async function imagenAFirma(archivo, { quitarFondo = true } = {}) {
  const url = URL.createObjectURL(archivo);
  try {
    const img = await cargarImagen(url);
    const lado = 1600;
    const escala = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight));
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.max(1, Math.round(img.naturalWidth * escala));
    lienzo.height = Math.max(1, Math.round(img.naturalHeight * escala));
    const ctx = lienzo.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, lienzo.width, lienzo.height);
    if (quitarFondo) {
      const datos = ctx.getImageData(0, 0, lienzo.width, lienzo.height);
      const p = datos.data;
      // Estima el tono del papel con las esquinas, para fotos con luz amarillenta.
      const muestras = [0, lienzo.width - 1, (lienzo.height - 1) * lienzo.width, lienzo.height * lienzo.width - 1];
      let papel = 0;
      for (const i of muestras) papel += 0.299 * p[i * 4] + 0.587 * p[i * 4 + 1] + 0.114 * p[i * 4 + 2];
      papel = clamp(papel / muestras.length, 170, 255);
      const alto = papel - 18;
      const bajo = papel - 95;
      for (let i = 0; i < p.length; i += 4) {
        const lum = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
        const a = clamp((alto - lum) / (alto - bajo), 0, 1);
        p[i + 3] = Math.round(p[i + 3] * a);
      }
      ctx.putImageData(datos, 0, 0);
    }
    const final = recortar(lienzo, 6) || lienzo;
    return { dataUrl: final.toDataURL('image/png'), width: final.width, height: final.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Para incrustar la rúbrica dentro del sello de AutoFirma hace falta JPEG con fondo blanco. */
export async function firmaAJpegBase64(firma, alto = 160) {
  const img = await cargarImagen(firma.dataUrl);
  const escala = alto / img.naturalHeight;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * escala));
  c.height = alto;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.92).split(',')[1];
}

/* ---------------------------------------------------------- copia de seguridad */

export function exportarFirmas(firmas) {
  const datos = { app: 'rubrica', compat: 'firmar-pdf', version: 1, signatures: firmas };
  return new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' });
}

export async function importarFirmas(archivo) {
  const datos = JSON.parse(await archivo.text());
  const lista = Array.isArray(datos?.signatures) ? datos.signatures : [];
  const validas = [];
  for (const [i, f] of lista.entries()) {
    if (!f || typeof f.dataUrl !== 'string' || !/^data:image\/png;base64,/.test(f.dataUrl)) continue;
    validas.push({
      id: uid(),
      name: String(f.name || 'Firma importada').slice(0, 60),
      dataUrl: f.dataUrl,
      width: Number(f.width) || 600,
      height: Number(f.height) || 200,
      createdAt: Date.now() + i,
    });
  }
  for (const f of validas) await guardarFirma(f);
  return validas;
}

/* ---------------------------------------------------------- lienzo para dibujar la firma */

export function crearPad(lienzo, { color = '#1f3fb8' } = {}) {
  const ctx = lienzo.getContext('2d');
  let trazos = [];
  let actual = null;
  let tinta = color;
  let dpr = 1;
  let ultimo = 0;

  function ajustar() {
    const r = lienzo.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    lienzo.width = Math.max(1, Math.round(r.width * dpr));
    lienzo.height = Math.max(1, Math.round(r.height * dpr));
    repintar();
  }

  function tramo(c, a, b, d) {
    // Curva suave entre los puntos medios, con el grosor medio del tramo.
    const m1 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const m2 = { x: (b.x + d.x) / 2, y: (b.y + d.y) / 2 };
    c.beginPath();
    c.lineWidth = (a.w + b.w + d.w) / 3;
    c.moveTo(m1.x, m1.y);
    c.quadraticCurveTo(b.x, b.y, m2.x, m2.y);
    c.stroke();
  }

  function dibujar(c, trazo, escala) {
    c.save();
    c.scale(escala, escala);
    c.strokeStyle = trazo.color;
    c.fillStyle = trazo.color;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const p = trazo.puntos;
    if (p.length === 1) {
      c.beginPath();
      c.arc(p[0].x, p[0].y, p[0].w / 2, 0, Math.PI * 2);
      c.fill();
    } else {
      for (let i = 1; i < p.length - 1; i += 1) tramo(c, p[i - 1], p[i], p[i + 1]);
      const a = p[p.length - 2];
      const b = p[p.length - 1];
      c.beginPath();
      c.lineWidth = b.w;
      c.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2);
      c.lineTo(b.x, b.y);
      c.stroke();
    }
    c.restore();
  }

  function repintar() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, lienzo.width, lienzo.height);
    for (const t of trazos) dibujar(ctx, t, dpr);
    if (actual) dibujar(ctx, actual, dpr);
  }

  function punto(e, previo) {
    const r = lienzo.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const base = 2.6;
    let w;
    if (e.pointerType === 'pen' && e.pressure > 0) {
      w = base * (0.35 + e.pressure * 1.3);
    } else if (previo) {
      const dt = Math.max(1, e.timeStamp - ultimo);
      const v = Math.hypot(x - previo.x, y - previo.y) / dt;
      const objetivo = clamp(base * (1.55 - v * 0.55), base * 0.55, base * 1.55);
      w = previo.w * 0.7 + objetivo * 0.3;
    } else {
      w = base * 1.2;
    }
    ultimo = e.timeStamp;
    return { x, y, w };
  }

  function bajar(e) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    lienzo.setPointerCapture(e.pointerId);
    actual = { color: tinta, puntos: [punto(e)] };
    repintar();
  }
  function mover(e) {
    if (!actual) return;
    const eventos = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of eventos) {
      const previo = actual.puntos[actual.puntos.length - 1];
      const p = punto(ev, previo);
      if (Math.hypot(p.x - previo.x, p.y - previo.y) >= 1.2) actual.puntos.push(p);
    }
    repintar();
  }
  function subir() {
    if (!actual) return;
    trazos.push(actual);
    actual = null;
    repintar();
    lienzo.dispatchEvent(new CustomEvent('trazo'));
  }

  lienzo.addEventListener('pointerdown', bajar);
  lienzo.addEventListener('pointermove', mover);
  lienzo.addEventListener('pointerup', subir);
  lienzo.addEventListener('pointercancel', subir);
  const ro = new ResizeObserver(() => ajustar());
  ro.observe(lienzo);
  ajustar();

  return {
    vacio: () => trazos.length === 0,
    borrar() { trazos = []; actual = null; repintar(); lienzo.dispatchEvent(new CustomEvent('trazo')); },
    deshacer() { trazos.pop(); repintar(); lienzo.dispatchEvent(new CustomEvent('trazo')); },
    color(c) { tinta = c; for (const t of trazos) t.color = c; repintar(); },
    exportar() {
      const r = lienzo.getBoundingClientRect();
      const escala = 3;
      const c = document.createElement('canvas');
      c.width = Math.round(r.width * escala);
      c.height = Math.round(r.height * escala);
      const cx = c.getContext('2d');
      for (const t of trazos) dibujar(cx, t, escala);
      const final = recortar(c, 10);
      if (!final) return null;
      return { dataUrl: final.toDataURL('image/png'), width: final.width, height: final.height };
    },
    destruir() { ro.disconnect(); },
  };
}
