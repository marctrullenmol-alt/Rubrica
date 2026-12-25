# Rúbrica

Firma y ordena tus PDF sin que salgan de tu ordenador.

Rúbrica es una web estática, en español, que reúne en una sola mesa de trabajo:

| Herramienta | Qué hace |
| --- | --- |
| Firmar con certificado | Firma PAdES de dos maneras: con tu DNIe o tu certificado mediante AutoFirma, o con el archivo .p12 / .pfx del certificado directamente en el navegador (también en el móvil). Firma visible (dibujas el recuadro sobre la página) o invisible, con motivo, lugar, contacto, texto del sello y algoritmo. |
| Rubricar | Estampa tu firma manuscrita, dibujada o subida como foto, en una página o repetida en todas. Las firmas se guardan en este navegador y se pueden exportar. |
| Unir | Junta varios PDF; se reordenan arrastrando o con el teclado. |
| Extraer páginas | Un PDF con las páginas elegidas (`1-3, 5, 8-10`), una página por archivo o cortes cada N páginas, en ZIP. |
| Organizar | Gira 90, 180 o 270 grados, quita y reordena páginas. |
| Marcar y numerar | Marca de agua (con modelo para copias del DNI) o «Página X de Y», con vista previa exacta. |
| Revisar datos | Lee y edita título, autor, asunto, palabras clave, programas, idioma y fechas; borra los datos personales. |

Cada herramienta entrega su resultado a la siguiente («Seguir con este resultado»): puedes unir, numerar y firmar con certificado sin descargar nada entre medias. La mesa guarda hasta cinco versiones anteriores para deshacer.

## Estructura

```
rubrica/
├── index.html            portada y mesa de trabajo (una sola página)
├── 404.html              página de error para el alojamiento
├── styles.css            todos los estilos, temas claro y oscuro
├── app.js                arranque, rutas (#/ y #/mesa/herramienta), archivos, contraseñas
├── js/
│   ├── tema-inicial.js   fija el tema antes de pintar
│   ├── util.js           utilidades de DOM y formularios
│   ├── motor.js          carga PDF.js, pdf-lib y AutoScript; geometría de página
│   ├── documento.js      el documento abierto y sus versiones
│   ├── mesa.js           carril, inspector y bandeja de resultados
│   ├── visor.js          visor de una página con capa para colocar
│   ├── miniaturas.js     miniaturas perezosas
│   ├── ordenable.js      reordenar con puntero y teclado
│   ├── colocar.js        cajas que se mueven y cambian de tamaño
│   ├── firmas.js         firmas manuscritas (IndexedDB) y lienzo de dibujo
│   ├── rangos.js         lee y escribe rangos de páginas
│   ├── zip.js            ZIP sin compresión, para «una página por archivo»
│   ├── ejemplo.js        documento de ejemplo generado en el navegador
│   ├── registro.js       sello que cuenta envíos a otros servidores
│   ├── portada.js        bucle de vídeo, lema y animaciones de la portada
│   ├── fondo.js          fondo de guilloche
│   ├── firma/            firma con archivo .p12: ASN.1, cifrados antiguos, PKCS #12 y PAdES
│   └── herramientas/     resumen, unir, extraer, organizar, marcar, datos, rubricar, certificado
├── assets/               bucle de portada (MP4 y WebP), favicon, imagen para redes, fuentes
└── vendor/               autoscript.js, pdf.min.mjs, pdf.worker.min.mjs, pdf-lib.min.js y licencias
```

Sin frameworks, sin compilación y sin CDN: todo se carga desde esta carpeta.

## Probar en local

Abrir `index.html` con doble clic no basta: los navegadores bloquean los módulos de JavaScript y el trabajador de PDF.js en direcciones `file://`. Sirve la carpeta con cualquier servidor estático.

Con Python 3:

```
cd rubrica
python -m http.server 8080
```

Con Node.js:

```
cd rubrica
npx http-server -p 8080 -c-1
```

Después abre <http://localhost:8080>.

Para probar todo sin papeles propios, pulsa «Probar con un documento de ejemplo»: genera una solicitud ficticia de tres páginas.

### Firmar con certificado

Hay dos maneras, y las dos dan una firma PAdES (`ETSI.CAdES.detached`):

- **Con AutoFirma.** Necesitas [AutoFirma](https://firmaelectronica.gob.es/descargas) instalada y tu certificado (DNIe con lector, o certificado instalado en el sistema). La página habla con AutoFirma por `127.0.0.1` o por el protocolo `afirma://`; el PIN se escribe en la ventana de AutoFirma, nunca en la web. Solo funciona en un ordenador.
- **Con el archivo del certificado (.p12 / .pfx).** Funciona en cualquier navegador actual, también en el móvil. El archivo se abre con su contraseña en la propia página (`js/firma/p12.js`), la clave privada se importa en WebCrypto como no exportable y la firma CMS se construye en `js/firma/pades.js`. Nada sale de la pestaña. Admite los formatos que exportan Windows, Firefox, macOS y OpenSSL: AES con PBKDF2, 3DES, RC2 y RC4, claves RSA y de curva elíptica. La firma se añade como una actualización incremental, igual que hace AutoFirma: los bytes que ya tenía el PDF no cambian, así que un PDF ya firmado admite más firmas sin que las anteriores dejen de valer. Solo se niega con un PDF certificado sin permitir cambios (DocMDP con P = 1). Necesita una dirección segura (https o localhost), porque WebCrypto solo existe ahí.

## Privacidad

- Los PDF se leen y se modifican en la memoria de la pestaña. No hay servidor de documentos.
- `index.html` declara una política de seguridad (CSP) que solo permite conexiones a la propia web y a AutoFirma en `127.0.0.1`.
- El sello «envíos a otros servidores» cuenta en directo cualquier petición a otro dominio y cualquier intento bloqueado por la CSP.
- Sin cookies ni analítica. El tema elegido se guarda en `localStorage` y las firmas manuscritas en IndexedDB, compatibles con firmar-pdf.

## Publicar

Sube el contenido de esta carpeta a cualquier alojamiento estático (Hostinger, GitHub Pages, Netlify, Cloudflare Pages…). Antes:

1. Cambia en `index.html` las etiquetas `og:url` y `og:image` por la dirección pública definitiva (ahora apuntan a GitHub Pages).
2. Ajusta los enlaces de `404.html` a la carpeta donde publiques (ahora apuntan a `/Rubrica/`).
3. Mantén la cabecera CSP. Si tu alojamiento añade la suya, que permita lo mismo: `connect-src 'self' ws://127.0.0.1:* wss://127.0.0.1:* http://127.0.0.1:* https://127.0.0.1:*` y `frame-src afirma:`.

## Créditos y licencias

Código propio con licencia EUPL 1.2 (`LICENSE`), basado en [firmar-pdf](https://ltrullen.github.io/firmar-pdf/). Componentes de terceros y sus licencias en `THIRD_PARTY.md`. El bucle de la portada se renderizó con Blender a partir de un guion propio.
