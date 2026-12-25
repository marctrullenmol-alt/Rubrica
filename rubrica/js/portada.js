// La portada: el bucle de Blender, el lema que se escribe solo y las animaciones pequeñas,
// que solo corren mientras se ven. Nada depende del desplazamiento: todo va a su ritmo.

import { $, $$, rebote, movimientoReducido } from './util.js';

let video = null;
let poster = null;
let fuente = '';
let enPantalla = true;
let activa = true;

const tema = () => (document.documentElement.dataset.theme === 'dark' ? 'oscuro' : 'claro');
const ancho = () => (Math.min(window.innerWidth, 2400) * Math.min(window.devicePixelRatio || 1, 2) > 1300 ? 1600 : 960);
const ahorrar = () => movimientoReducido() || Boolean(navigator.connection?.saveData);

function elegirFuente() {
  if (!video) return;
  const base = `assets/portada-${tema()}-${ancho()}`;
  poster.style.backgroundImage = `url("${base}.webp")`;
  if (ahorrar()) {
    // Movimiento reducido o ahorro de datos: se queda la imagen fija.
    video.pause();
    video.removeAttribute('src');
    video.classList.remove('listo');
    fuente = '';
    return;
  }
  const nueva = `${base}.mp4`;
  if (nueva === fuente) { reproducir(); return; }
  const tiempo = fuente ? video.currentTime : 0;
  fuente = nueva;
  video.classList.remove('listo');
  video.preload = 'auto';
  video.src = nueva;
  if (tiempo) {
    // Al cambiar de tema, el bucle sigue por el mismo fotograma.
    video.addEventListener('loadedmetadata', () => {
      try { video.currentTime = tiempo % (video.duration || 9.6); } catch { /* sin salto */ }
    }, { once: true });
  }
  reproducir();
}

function reproducir() {
  if (!video || !fuente) return;
  if (enPantalla && activa && !document.hidden) {
    const p = video.play();
    if (p) p.catch(() => { /* el navegador no deja reproducir: queda el póster */ });
  } else {
    video.pause();
  }
}

/** La mesa tapa la portada: el vídeo se para mientras tanto. */
export function portadaActiva(si) {
  activa = si;
  reproducir();
}

function prepararLema() {
  const p = $('[data-lema]');
  if (!p) return;
  let i = 0;
  for (const nodo of [...p.childNodes]) {
    if (nodo.nodeType !== Node.TEXT_NODE) continue;
    const trozo = document.createDocumentFragment();
    for (const parte of nodo.textContent.split(/(\s+)/)) {
      if (!parte) continue;
      if (/^\s+$/.test(parte)) { trozo.append(parte); continue; }
      const s = document.createElement('span');
      s.className = 'palabra';
      s.style.setProperty('--i', String(i));
      i += 1;
      s.textContent = parte;
      trozo.append(s);
    }
    nodo.replaceWith(trozo);
  }
  const io = new IntersectionObserver((entradas) => {
    if (!entradas.some((e) => e.isIntersecting)) return;
    p.classList.add('visible');
    io.disconnect();
  }, { threshold: 0.6 });
  io.observe(p);
}

function prepararMiniaturas() {
  const io = new IntersectionObserver((entradas) => {
    for (const e of entradas) e.target.classList.toggle('en-vista', e.isIntersecting);
  }, { rootMargin: '0px 0px -8% 0px' });
  for (const el of $$('.indice-fila, .firmar-modo, .por-dentro-diagrama')) io.observe(el);
}

export function iniciarPortada() {
  video = $('[data-video]');
  poster = $('[data-poster]');
  if (video && poster) {
    video.muted = true;
    video.addEventListener('playing', () => video.classList.add('listo'));
    video.addEventListener('error', () => { video.classList.remove('listo'); fuente = ''; });
    const escena = video.closest('.portada-escena');
    new IntersectionObserver((e) => { enPantalla = e.some((x) => x.isIntersecting); reproducir(); }).observe(escena);
    document.addEventListener('visibilitychange', reproducir);
    new MutationObserver(elegirFuente).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    window.addEventListener('resize', rebote(elegirFuente, 250));
    window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', elegirFuente);
    elegirFuente();
  }
  prepararLema();
  prepararMiniaturas();
}
