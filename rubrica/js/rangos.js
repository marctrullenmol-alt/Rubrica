// Rangos de páginas escritos a mano: «1-3, 5, 8-10», «7-» (de la 7 al final), «-4».

export function leerRangos(texto, total) {
  const limpio = String(texto || '').trim();
  if (!limpio) return { paginas: [], error: null };
  const paginas = new Set();
  const trozos = limpio.split(/[,;\s]+/).filter(Boolean);
  for (const trozo of trozos) {
    const m = trozo.match(/^(\d*)\s*[-–]\s*(\d*)$/);
    let desde;
    let hasta;
    if (m && (m[1] || m[2])) {
      desde = m[1] ? Number(m[1]) : 1;
      hasta = m[2] ? Number(m[2]) : total;
    } else if (/^\d+$/.test(trozo)) {
      desde = Number(trozo);
      hasta = desde;
    } else {
      return { paginas: [], error: `No entiendo «${trozo}». Escribe números y guiones, por ejemplo 1-3, 5, 8-10.` };
    }
    if (desde > hasta) [desde, hasta] = [hasta, desde];
    if (desde < 1) return { paginas: [], error: 'Las páginas empiezan en el 1.' };
    if (hasta > total) {
      return { paginas: [], error: `La página ${hasta} no existe: el documento tiene ${total === 1 ? 'una sola página' : `${total} páginas`}.` };
    }
    for (let p = desde; p <= hasta; p += 1) paginas.add(p - 1);
  }
  return { paginas: [...paginas].sort((a, b) => a - b), error: null };
}

/** Indices (base 0) a texto compacto: [0,1,2,4] → «1-3, 5» */
export function escribirRangos(indices) {
  const orden = [...indices].sort((a, b) => a - b);
  const partes = [];
  for (let i = 0; i < orden.length; i += 1) {
    const ini = orden[i];
    let fin = ini;
    while (i + 1 < orden.length && orden[i + 1] === fin + 1) { i += 1; fin = orden[i]; }
    partes.push(ini === fin ? `${ini + 1}` : `${ini + 1}-${fin + 1}`);
  }
  return partes.join(', ');
}
