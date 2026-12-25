// Pantallas táctiles: en ellas no se sueltan archivos y sobre la página se toca en lugar de arrastrar.

/** El puntero principal es el dedo: un móvil o una tableta. Un portátil con pantalla táctil y ratón no cuenta. */
export const esTactil = () => window.matchMedia('(hover: none) and (pointer: coarse)').matches;

/** Un móvil: táctil y con la pantalla estrecha, la gire como la gire. */
export const esTelefono = () => esTactil() && Math.min(window.screen.width, window.screen.height) < 600;
