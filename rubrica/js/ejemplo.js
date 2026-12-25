// Documento de ejemplo, generado aquí mismo con pdf-lib. Sirve para probar sin usar papeles propios.

import { cargarMotor } from './motor.js';

export async function crearEjemplo() {
  const { PDFLib } = await cargarMotor();
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const doc = await PDFDocument.create();
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold);

  const tinta = rgb(0.106, 0.118, 0.149);
  const gris = rgb(0.384, 0.408, 0.455);
  const linea = rgb(0.80, 0.82, 0.78);
  const azul = rgb(0.129, 0.255, 0.769);
  const fondo = rgb(0.957, 0.961, 0.945);
  const [ANCHO, ALTO] = [595.28, 841.89];
  const M = 64;
  const util = ANCHO - M * 2;
  const total = 3;

  function parrafo(pagina, texto, y, { size = 10.5, font = normal, color = tinta, interlineado = 1.5, ancho = util, x = M } = {}) {
    const palabras = texto.split(/\s+/);
    let lineaActual = '';
    let cy = y;
    for (const p of palabras) {
      const prueba = lineaActual ? `${lineaActual} ${p}` : p;
      if (font.widthOfTextAtSize(prueba, size) > ancho && lineaActual) {
        pagina.drawText(lineaActual, { x, y: cy, size, font, color });
        cy -= size * interlineado;
        lineaActual = p;
      } else {
        lineaActual = prueba;
      }
    }
    if (lineaActual) { pagina.drawText(lineaActual, { x, y: cy, size, font, color }); cy -= size * interlineado; }
    return cy;
  }

  function cabecera(pagina, n, titulo) {
    pagina.drawText('Rúbrica', { x: M, y: ALTO - 52, size: 11, font: negrita, color: azul });
    pagina.drawText('Documento de ejemplo', { x: M + 52, y: ALTO - 52, size: 9, font: normal, color: gris });
    pagina.drawLine({ start: { x: M, y: ALTO - 62 }, end: { x: ANCHO - M, y: ALTO - 62 }, thickness: 0.8, color: linea });
    pagina.drawText(titulo, { x: M, y: ALTO - 112, size: 22, font: negrita, color: tinta });
    // La hoja se identifica arriba; abajo queda sitio libre para probar «Marcar y numerar».
    const t = `Hoja ${n} de ${total}`;
    pagina.drawText(t, { x: ANCHO - M - normal.widthOfTextAtSize(t, 9), y: ALTO - 52, size: 9, font: normal, color: gris });
    pagina.drawLine({ start: { x: M, y: 70 }, end: { x: ANCHO - M, y: 70 }, thickness: 0.6, color: linea });
    pagina.drawText('Documento de ejemplo, sin valor legal. Generado en tu navegador por Rúbrica.', { x: M, y: 56, size: 8.5, font: normal, color: gris });
  }

  // ---------- hoja 1
  const p1 = doc.addPage([ANCHO, ALTO]);
  cabecera(p1, 1, 'Solicitud de ejemplo');
  p1.drawRectangle({ x: M, y: ALTO - 168, width: util, height: 34, color: fondo, borderColor: linea, borderWidth: 0.8 });
  p1.drawText('SIN VALOR LEGAL. ESTE PAPEL SOLO SIRVE PARA PROBAR LA MESA DE TRABAJO.', { x: M + 14, y: ALTO - 155, size: 9, font: negrita, color: azul });

  const campos = [
    ['Nombre y apellidos', 'Lucía Ejemplo Pérez'],
    ['Documento de identidad', '00000000T (ficticio)'],
    ['Domicilio', 'Calle de la Prueba, 1, 28000 Madrid'],
    ['Trámite', 'Solicitud de prueba para conocer Rúbrica'],
  ];
  let y = ALTO - 214;
  for (const [etq, valor] of campos) {
    p1.drawText(etq.toUpperCase(), { x: M, y, size: 7.5, font: negrita, color: gris });
    p1.drawText(valor, { x: M, y: y - 16, size: 11.5, font: normal, color: tinta });
    p1.drawLine({ start: { x: M, y: y - 24 }, end: { x: ANCHO - M, y: y - 24 }, thickness: 0.6, color: linea });
    y -= 50;
  }
  y -= 10;
  y = parrafo(p1, 'Este documento existe para que pruebes Rúbrica sin usar tus papeles. Puedes rubricar cada hoja, numerarlo, girar o quitar páginas, unirlo con otro PDF o firmarlo con tu certificado a través de AutoFirma.', y);
  y -= 8;
  y = parrafo(p1, 'Nada de lo que hagas con él sale de tu navegador. Cuando termines, descárgalo y ábrelo en tu lector habitual para comprobar el resultado.', y);
  y -= 8;
  parrafo(p1, 'En la hoja 3 tienes el espacio para la firma manuscrita y el recuadro reservado para la firma con certificado.', y);

  // ---------- hoja 2
  const p2 = doc.addPage([ANCHO, ALTO]);
  cabecera(p2, 2, 'Documentos aportados');
  y = parrafo(p2, 'Relación de los documentos que acompañan a esta solicitud de ejemplo.', ALTO - 150, { color: gris });
  y -= 14;
  const col = [M, M + 44, ANCHO - M - 70];
  p2.drawRectangle({ x: M, y: y - 8, width: util, height: 26, color: fondo });
  p2.drawText('N.º', { x: col[0] + 10, y, size: 9, font: negrita, color: gris });
  p2.drawText('Documento', { x: col[1], y, size: 9, font: negrita, color: gris });
  p2.drawText('Páginas', { x: col[2], y, size: 9, font: negrita, color: gris });
  y -= 34;
  const filas = [
    ['1', 'Copia del documento de identidad', '1'],
    ['2', 'Justificante de domicilio', '2'],
    ['3', 'Declaración responsable', '1'],
    ['4', 'Autorización para consultar datos', '1'],
  ];
  for (const [n, d, pg] of filas) {
    p2.drawText(n, { x: col[0] + 10, y, size: 10.5, font: normal, color: tinta });
    p2.drawText(d, { x: col[1], y, size: 10.5, font: normal, color: tinta });
    p2.drawText(pg, { x: col[2], y, size: 10.5, font: normal, color: tinta });
    p2.drawLine({ start: { x: M, y: y - 12 }, end: { x: ANCHO - M, y: y - 12 }, thickness: 0.6, color: linea });
    y -= 34;
  }
  y -= 20;
  y = parrafo(p2, 'Prueba la herramienta Revisar datos con este PDF: verás que el autor figura como Lucía Ejemplo Pérez. Muchos documentos reales llevan así el nombre de quien los creó, y conviene mirarlo antes de enviarlos.', y);
  y -= 8;
  parrafo(p2, 'Para proteger una copia de tu documento de identidad, usa Marcar y numerar con la opción para copias del DNI: el texto atraviesa toda la hoja y dice para qué trámite es.', y);

  // ---------- hoja 3
  const p3 = doc.addPage([ANCHO, ALTO]);
  cabecera(p3, 3, 'Firma');
  const hoy = new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
  y = parrafo(p3, `En Madrid, a ${hoy}.`, ALTO - 150);
  y -= 8;
  y = parrafo(p3, 'La persona solicitante declara que los datos de esta solicitud de ejemplo son ficticios.', y, { color: gris });

  const lineaFirma = 330;
  p3.drawText('Firma de la persona solicitante', { x: ANCHO - M - 210, y: lineaFirma + 96, size: 9, font: negrita, color: gris });
  p3.drawLine({ start: { x: ANCHO - M - 210, y: lineaFirma }, end: { x: ANCHO - M, y: lineaFirma }, thickness: 0.8, color: gris });
  p3.drawText('Lucía Ejemplo Pérez', { x: ANCHO - M - 210, y: lineaFirma - 16, size: 9.5, font: normal, color: tinta });

  p3.drawRectangle({
    x: M, y: 120, width: 260, height: 74, borderColor: azul, borderWidth: 1, borderDashArray: [4, 3], opacity: 1, borderOpacity: 0.8,
  });
  // Los rótulos van fuera del recuadro: dentro irá el sello de AutoFirma.
  p3.drawText('Espacio para la firma con certificado', { x: M, y: 204, size: 9, font: negrita, color: azul });
  p3.drawText('El sello de AutoFirma ocupará este recuadro.', { x: M, y: 104, size: 8.5, font: normal, color: gris });

  doc.setTitle('Solicitud de ejemplo', { showInWindowTitleBar: true });
  doc.setAuthor('Lucía Ejemplo Pérez');
  doc.setSubject('Documento para probar Rúbrica');
  doc.setKeywords(['ejemplo', 'prueba', 'Rúbrica']);
  doc.setCreator('Rúbrica');
  doc.setProducer('Rúbrica con pdf-lib');
  doc.setLanguage('es-ES');
  return doc.save();
}
