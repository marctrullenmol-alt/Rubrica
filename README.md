# Rúbrica

Firma y ordena tus PDF sin que salgan de tu ordenador: firma con certificado (con AutoFirma, o con el archivo .p12 en el propio navegador, también en el móvil), rúbrica manuscrita, unir, extraer, organizar, marca de agua y numeración, y revisión de datos. Todo ocurre en el navegador.

**Abrir la web:** https://marctrullenmol-alt.github.io/Rubrica/

## Qué hay aquí

| Carpeta | Contenido |
| --- | --- |
| [`rubrica/`](rubrica/) | La web completa (HTML, CSS y JavaScript, sin compilar). Empieza por [`rubrica/index.html`](rubrica/index.html) y lee [`rubrica/README.md`](rubrica/README.md). |
| [`produccion/`](produccion/) | El script de Blender que genera el vídeo de la portada y las hojas de revisión. |
| `Abrir Rubrica.bat` | En Windows, abre la web en tu equipo con un servidor local (necesita Python). |

## Usarla en tu equipo

Abrir `index.html` con doble clic no basta: el navegador bloquea los módulos de JavaScript en archivos locales. Usa `Abrir Rubrica.bat`, o desde la carpeta `rubrica`:

```
python -m http.server 8080
```

y abre http://localhost:8080.

La web se publica sola en GitHub Pages con [`.github/workflows/pages.yml`](.github/workflows/pages.yml) cada vez que cambia la rama `main`.
