# Componentes de terceros

Rúbrica se sirve como archivos estáticos. Todo lo que usa viaja dentro de esta carpeta: no carga nada de otros servidores.

## AutoScript

- Fichero: `vendor/autoscript.js`
- Versión declarada por el propio fichero: 1.9.0
- Origen: Cliente @firma / AutoFirma, de la Administración pública española
- Repositorio oficial: <https://github.com/ctt-gob-es/clienteafirma>
- Licencia: GNU General Public License 2 o posterior, o European Union Public Licence 1.1 o posterior, a elección de quien lo usa
- SHA-256: `567998128f1cd8017c304a8c187f6912a0c56b0feebb02fffa2aa33732e40439`

Copia sin modificar. Sirve para que la página pueda pedir a la aplicación AutoFirma, instalada en el ordenador de la persona usuaria, que firme el documento. AutoFirma y AutoScript conservan sus propias licencias, avisos y marcas.

## PDF.js

- Ficheros: `vendor/pdf.min.mjs` y `vendor/pdf.worker.min.mjs`
- Versión: 6.5.438 (`pdfjs-dist`)
- Proyecto: Mozilla PDF.js
- Licencia: Apache License 2.0, en `vendor/licenses/pdfjs-LICENSE.txt`
- SHA-256 de `pdf.min.mjs`: `3a88402882cfa3e7e72c2c9b5149f52f0f88baf1c5b62aa11a41abdbc2072440`
- SHA-256 de `pdf.worker.min.mjs`: `1e64c8240e54735ec5913b37acd5134747799cb8c6bb3777c70adbc01232d2aa`

Copias sin modificar de la distribución oficial en npm. Leen y dibujan las páginas en el navegador.

## pdf-lib

- Fichero: `vendor/pdf-lib.min.js`
- Versión: 1.17.1
- Proyecto: pdf-lib, de Andrew Dillon y colaboradores
- Licencia: MIT, en `vendor/licenses/pdf-lib-LICENSE.md`
- SHA-256: `0f9a5cad07941f0826586c94e089d89b918c46e5c17cf2d5a3c6f666e3bc694f`

Copia sin modificar de la distribución oficial en npm. Une, separa, gira, marca y estampa firmas en los PDF.

## Tipografías

| Fichero | Familia | Autoría | Licencia |
| --- | --- | --- | --- |
| `assets/fonts/bricolage-grotesque-latin.woff2` | Bricolage Grotesque | Mathieu Triay | SIL Open Font License 1.1, en `vendor/licenses/Bricolage-Grotesque-OFL.txt` |
| `assets/fonts/atkinson-hyperlegible-next-latin.woff2` | Atkinson Hyperlegible Next | Braille Institute of America | SIL Open Font License 1.1, en `vendor/licenses/Atkinson-Hyperlegible-Next-OFL.txt` |
| `assets/fonts/atkinson-hyperlegible-mono-latin.woff2` | Atkinson Hyperlegible Mono | Braille Institute of America | SIL Open Font License 1.1, en `vendor/licenses/Atkinson-Hyperlegible-Mono-OFL.txt` |

Subconjuntos latinos en formato WOFF2, sin modificar, alojados en la propia web.

## Imágenes y vídeo propios

El bucle de la portada (`assets/portada-*.mp4` y sus pósteres `.webp`) y la imagen para redes (`assets/og-rubrica.jpg`) se renderizaron con Blender para este proyecto y se publican con la misma licencia que el código (EUPL 1.2).

## Proyecto de origen

Rúbrica parte de [firmar-pdf](https://ltrullen.github.io/firmar-pdf/), publicado con licencia EUPL 1.2. Mantiene su almacén de firmas (`firmar-pdf` en IndexedDB) y su formato de copia de seguridad, para que las firmas guardadas sigan funcionando.
