// Fondo de guilloche, el dibujo de líneas entrelazadas de los billetes y los certificados.
// Se genera aquí (no se descarga nada) y gira muy despacio detrás de la portada.

import { svg } from './util.js';

const BANDAS = [
  { radio: 440, a: 16, n: 40, b: 9, m: 7, copias: 7, pasos: 640 },
  { radio: 335, a: 22, n: 28, b: 12, m: 5, copias: 7, pasos: 520 },
  { radio: 220, a: 26, n: 18, b: 13, m: 3, copias: 6, pasos: 380 },
];

function curva({ radio, a, n, b, m, fase, pasos }) {
  let d = '';
  for (let i = 0; i < pasos; i += 1) {
    const t = (i / pasos) * Math.PI * 2;
    const r = radio + a * Math.sin(n * t) + b * Math.sin(m * t + fase);
    d += `${i ? 'L' : 'M'}${(r * Math.cos(t)).toFixed(1)} ${(r * Math.sin(t)).toFixed(1)}`;
  }
  return `${d}Z`;
}

export function iniciarFondo() {
  const raiz = document.querySelector('[data-fondo]');
  if (!raiz || raiz.childElementCount) return;
  const dibujo = svg('svg', { class: 'fondo-svg', viewBox: '-500 -500 1000 1000', focusable: 'false' });
  for (const banda of BANDAS) {
    const grupo = svg('g', { class: 'fondo-banda' });
    for (let k = 0; k < banda.copias; k += 1) {
      grupo.append(svg('path', { d: curva({ ...banda, fase: (k / banda.copias) * Math.PI * 2 }) }));
    }
    dibujo.append(grupo);
  }
  raiz.append(dibujo);
}
