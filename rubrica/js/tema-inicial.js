// Fija el tema antes de pintar para que no haya parpadeo. Sin dependencias.
(function () {
  var guardado = null;
  try { guardado = localStorage.getItem('rubrica-tema'); } catch (e) { /* modo privado */ }
  var oscuro = guardado ? guardado === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.setAttribute('data-theme', oscuro ? 'dark' : 'light');
}());
