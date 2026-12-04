// Especies de árbol y medidas de su colisión (sin dependencias: también las
// lee scripts/assets/troncos.mjs en Node). Ver sim/arboles.js.

// Especies de árbol: modelo, altura base (m, se multiplica por prop.scale) y
// factor de ancho de copa. (El color del follaje está en render/vegetation.js.)
export const ESPECIES_ARBOL = {
  guayacan: { model: 'arbol_copa_ancha', h: 8.5, w: 0.85 },
  guayacanRosado: { model: 'arbol_copa_ancha', h: 8.5, w: 0.85 },
  ceiba: { model: 'arbol_copa_ancha', h: 13, w: 1.05 },
  carbonero: { model: 'arbol_copa_ancha', h: 9, w: 1.15 },
  ficus: { model: 'arbol_copa_redonda', h: 6.2, w: 1.0 },
  mango: { model: 'vegetacion/arbol_mango', h: 9, w: 1.0 },
  aguacate: { model: 'vegetacion/arbol_aguacate', h: 10, w: 1.0 },
  saman: { model: 'vegetacion/arbol_saman', h: 14, w: 1.0 },
  guayabo: { model: 'vegetacion/arbol_guayabo', h: 5, w: 1.05 },
  almendro: { model: 'vegetacion/arbol_guayabo', h: 8, w: 1.35 },
  palma: { model: 'vegetacion/palma_coco', h: 9, w: 1.0 },
  // Araucaria (el "pino" de los parques de Medellín): pisos de ramas horizontales.
  araucaria: { model: 'vegetacion/araucaria', h: 14, w: 1.0 },
  palmaReal: { model: 'vegetacion/palma_real', h: 16, w: 0.9 },
  palmaAreca: { model: 'vegetacion/palma_areca', h: 3.5, w: 1.0 },
  platano: { model: 'vegetacion/platano', h: 4.5, w: 1.0 },
  guadua: { model: 'vegetacion/guadua', h: 13, w: 1.2 },
};

/** La base del modelo va hundida esto (m) bajo el piso del árbol (render/vegetation.js). */
export const ARBOL_HUNDIDO = 0.08;
/** Escala mínima de un árbol con la que se cortan los troncos (scripts/assets/troncos.mjs). */
export const ARBOL_ESCALA_MIN = 0.7;
/** Tramos de altura sobre el piso (m) de la caja de la base y la del tronco. */
export const ARBOL_BASE = [0.25, 0.9];
export const ARBOL_TRONCO = [0.9, 1.95];
/**
 * En ladera (o junto a un desnivel), quien está cuesta arriba tiene los ojos
 * más alto sobre el pie del árbol: el tramo del tronco sube lo que sube el
 * piso hasta ARBOL_LADERA_R m alrededor (hasta ARBOL_LADERA_MAX m).
 */
export const ARBOL_LADERA_R = 3.3;
export const ARBOL_LADERA_MAX = 4.5;
