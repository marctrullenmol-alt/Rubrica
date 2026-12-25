// Abierto con doble clic (file://): el navegador no carga los módulos de la app,
// así que este script clásico pone en marcha el bucle de la portada y explica cómo abrir la mesa.
(function () {
  if (location.protocol !== 'file:') return;
  function iniciar() {
    var video = document.querySelector('[data-video]');
    var poster = document.querySelector('[data-poster]');
    var tema = document.documentElement.dataset.theme === 'dark' ? 'oscuro' : 'claro';
    var ancho = Math.min(window.innerWidth, 2400) * Math.min(window.devicePixelRatio || 1, 2) > 1300 ? 1600 : 960;
    var base = 'assets/portada-' + tema + '-' + ancho;
    if (poster) poster.style.backgroundImage = 'url("' + base + '.webp")';
    var reducido = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (video && !reducido) {
      video.muted = true;
      video.addEventListener('playing', function () { video.classList.add('listo'); });
      video.src = base + '.mp4';
      var p = video.play();
      if (p && p.catch) p.catch(function () {});
    }
    var aviso = document.createElement('p');
    aviso.className = 'aviso-sin-servidor';
    aviso.setAttribute('role', 'status');
    aviso.textContent = 'Estás viendo la portada abierta como archivo. Para usar las herramientas, abre «Abrir Rubrica.bat», en la carpeta de arriba.';
    document.body.appendChild(aviso);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
