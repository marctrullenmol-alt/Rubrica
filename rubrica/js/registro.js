// El sello de registro: cuenta en directo las peticiones a servidores ajenos a esta web.
// Lo que sale hacia AutoFirma en tu propio equipo (127.0.0.1) no cuenta, porque no sale de él.

import { $, $$, h, plural } from './util.js';

const envios = [];
const bloqueos = [];

function esLocal(direccion) {
  try {
    const u = new URL(direccion, location.href);
    if (['data:', 'blob:', 'file:', 'about:', 'chrome-extension:', 'moz-extension:'].includes(u.protocol)) return true;
    if (u.origin === location.origin) return true;
    return ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
  } catch {
    return true;
  }
}

function pintar() {
  const n = envios.length;
  for (const el of $$('[data-registro-cifra]')) el.textContent = String(n);
  for (const b of $$('[data-registro]')) {
    b.classList.toggle('hay-envios', n > 0);
    b.setAttribute('aria-label', `${plural(n, 'envío', 'envíos')} a otros servidores desde que abriste la página. Ver el registro.`);
  }
  const estado = $('[data-registro-estado]');
  if (estado) {
    estado.textContent = n === 0
      ? `Desde que abriste la página: ningún envío.${bloqueos.length ? ` La política de seguridad ha bloqueado ${plural(bloqueos.length, 'intento', 'intentos')}.` : ''}`
      : `Desde que abriste la página: ${plural(n, 'envío', 'envíos')}.`;
  }
  const lista = $('[data-registro-lista]');
  if (lista) {
    lista.replaceChildren(
      ...envios.map((u) => h('li', {}, `Enviado: ${u}`)),
      ...bloqueos.map((u) => h('li', {}, `Bloqueado: ${u}`)),
    );
  }
}

export function iniciarRegistro() {
  try {
    const obs = new PerformanceObserver((lista) => {
      let cambio = false;
      for (const e of lista.getEntries()) {
        if (!esLocal(e.name)) { envios.push(e.name); cambio = true; }
      }
      if (cambio) pintar();
    });
    obs.observe({ type: 'resource', buffered: true });
  } catch { /* navegador sin PerformanceObserver: el sello se queda en cero */ }

  document.addEventListener('securitypolicyviolation', (e) => {
    bloqueos.push(e.blockedURI || e.violatedDirective || 'desconocido');
    pintar();
  });

  const dialogo = $('[data-dialogo-registro]');
  for (const b of $$('[data-registro]')) {
    b.addEventListener('click', () => { pintar(); dialogo?.showModal(); });
  }
  dialogo?.querySelector('[data-cerrar-dialogo]')?.addEventListener('click', () => dialogo.close());
  pintar();
}

export const totalEnvios = () => envios.length;
