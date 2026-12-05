// Forma y colisión de los árboles de city.props ({ type: 'tree', kind, x, z,
// scale?, collider?, onBlock? }). La forma (giro y escala de cada eje) la
// decide la posición, sin azar de por medio: el dibujo (render/vegetation.js)
// y la colisión ven el mismo árbol. La colisión sale de los cortes del tronco
// de cada modelo (src/sim/troncos.js, de scripts/assets/troncos.mjs): crece con
// la escala y sigue al tronco cuando se inclina (CAM-01: en primera persona la
// cámara se metía en los mangos inclinados del Parque de Aranjuez).

import { GRID, onRoad, terrainHeight } from './terrain.js';
import { TRONCOS } from './troncos.js';
import { CollisionWorld } from './collision.js';
import { ARBOL_BASE, ARBOL_HUNDIDO, ARBOL_LADERA_MAX, ARBOL_LADERA_R, ARBOL_TRONCO, ESPECIES_ARBOL } from './especiesArbol.js';

export { ARBOL_BASE, ARBOL_ESCALA_MIN, ARBOL_HUNDIDO, ARBOL_LADERA_MAX, ARBOL_LADERA_R, ARBOL_TRONCO, ESPECIES_ARBOL } from './especiesArbol.js';

/** La caja del tronco va de piso + esto (m) hasta piso + ARBOL_TRONCO_TOPE. */
const TRONCO_DESDE = 0.85;
const ARBOL_TRONCO_TOPE = 2.3;

/** Número de 0 a 1 que depende solo de la posición y de la semilla s. */
function azar(x, z, s) {
  const v = Math.sin(x * (12.9898 + s * 1.731) + z * (78.233 - s * 0.917) + s * 3.17) * 43758.5453;
  return v - Math.floor(v);
}

/** Caja de colisión de un árbol sin collider (los mangos del parque que eran matas de plátano). */
const COLISION_DE_SIEMPRE = { hx: 0.35, hz: 0.35 };

/** Árbol de andén (la colisión delgada de siempre): copa algo más angosta. */
const esDeAnden = (t) => !!t.collider && t.collider.hx <= 0.25;

/**
 * Forma de un árbol: { model, rot, sx, sy, sz } (giro en Y y escala de cada
 * eje del modelo), o null si la especie no tiene modelo. altoModelo: alto del
 * modelo si no está en TRONCOS (el que mide el dibujo).
 */
export function formaArbol(t, altoModelo = null, out = {}) {
  const sp = ESPECIES_ARBOL[t.kind];
  if (!sp) return null;
  const alto = TRONCOS[sp.model]?.alto ?? altoModelo;
  if (!alto) return null;
  const k = (sp.h * (t.scale ?? 1)) / alto;
  // Copa con ancho distinto en cada eje y algo más o menos alta: ni dos iguales.
  const w = sp.w * (esDeAnden(t) ? 0.78 : 1) * (0.9 + 0.2 * azar(t.x, t.z, 1));
  const wz = w * (0.9 + 0.2 * azar(t.x, t.z, 2));
  out.model = sp.model;
  out.rot = azar(t.x, t.z, 3) * Math.PI * 2;
  out.sx = k * w;
  out.sy = k * (0.94 + 0.12 * azar(t.x, t.z, 4));
  out.sz = k * wz;
  return out;
}

/** Piso del árbol (m): donde pisa quien está a su lado. */
export const pisoArbol = (t) => terrainHeight(t.x, t.z) + (t.onBlock === false ? 0 : GRID.curb);

/**
 * Caja del tronco entre las alturas a y b sobre el piso, en el marco del
 * modelo ya escalado (m, sin girar): { x0, x1, z0, z1 }, o null si el modelo
 * no tiene cortes ahí. Une los cortes que caen en el tramo y los dos de las
 * orillas (entre corte y corte el tronco va casi recto).
 */
export function cajaTronco(t, a, b, forma = formaArbol(t)) {
  const T = forma && TRONCOS[forma.model];
  if (!T) return null;
  const n = T.s.length;
  const i0 = Math.max(0, Math.floor(((a + ARBOL_HUNDIDO) / forma.sy - T.minY) / T.paso));
  const i1 = Math.min(n - 1, Math.ceil(((b + ARBOL_HUNDIDO) / forma.sy - T.minY) / T.paso));
  let px = -Infinity;
  let pz = -Infinity;
  let nx = -Infinity;
  let nz = -Infinity;
  for (let i = i0; i <= i1; i++) {
    const s = T.s[i];
    if (!s) continue;
    px = Math.max(px, s[0]);
    pz = Math.max(pz, s[1]);
    nx = Math.max(nx, s[2]);
    nz = Math.max(nz, s[3]);
  }
  if (px === -Infinity) return null;
  return { x0: (-nx / 1000) * forma.sx, x1: (px / 1000) * forma.sx, z0: (-nz / 1000) * forma.sz, z1: (pz / 1000) * forma.sz };
}

/**
 * Cuánto sube el piso (m) alrededor del árbol, hasta ARBOL_LADERA_R: lo más
 * alto de 16 direcciones a 1, 2 y 3,3 m (0 en plano). El piso es el de la
 * calle o el andén, sin puentes ni escaleras.
 */
export function subidaLadera(t) {
  const h0 = pisoArbol(t);
  let sube = 0;
  for (const r of [1, 2, ARBOL_LADERA_R]) {
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const x = t.x + Math.cos(a) * r;
      const z = t.z + Math.sin(a) * r;
      sube = Math.max(sube, terrainHeight(x, z) + (onRoad(x, z) ? 0 : GRID.curb) - h0);
    }
  }
  return Math.min(ARBOL_LADERA_MAX, sube);
}

/**
 * Colisión de un árbol a partir de su tronco dibujado, en cajas giradas con
 * el árbol ({ x, z, hx, hz, angle } de sim/collision.js): `base`, centrada en
 * el árbol (para tumbarlo: sim/destructibles.js; nunca menor que la de antes)
 * y, si el tronco se sale de ella a la altura de la cabeza (inclinado o
 * abierto en ramas), `tronco`: { obb, minY, maxY } de ese tramo (más alto en
 * ladera: subidaLadera). Sin cortes
 * (el plátano): base null, la caja de siempre.
 */
export function colisionArbol(t) {
  const c = t.collider ?? COLISION_DE_SIEMPRE;
  const forma = formaArbol(t);
  const b = forma && cajaTronco(t, ARBOL_BASE[0], ARBOL_BASE[1], forma);
  if (!b) return { base: null, tronco: null };
  // (La caja de antes iba alineada a los ejes del mundo: girada, su círculo inscrito.)
  const hx = Math.max(Math.min(c.hx, c.hz), -b.x0, b.x1);
  const hz = Math.max(Math.min(c.hx, c.hz), -b.z0, b.z1);
  const angle = forma.rot;
  const base = { x: t.x, z: t.z, hx, hz, angle };
  const sube = subidaLadera(t);
  const r = cajaTronco(t, ARBOL_TRONCO[0], ARBOL_TRONCO[1] + sube, forma);
  if (!r || (r.x0 >= -hx && r.x1 <= hx && r.z0 >= -hz && r.z1 <= hz)) return { base, tronco: null };
  // Centro del tramo, girado como el modelo (x' = x cos + z sen, z' = −x sen + z cos).
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const co = Math.cos(angle);
  const si = Math.sin(angle);
  const piso = pisoArbol(t);
  return {
    base,
    tronco: {
      obb: { x: t.x + cx * co + cz * si, z: t.z - cx * si + cz * co, hx: (r.x1 - r.x0) / 2, hz: (r.z1 - r.z0) / 2, angle },
      minY: piso + TRONCO_DESDE,
      maxY: piso + ARBOL_TRONCO_TOPE + sube,
    },
  };
}

/**
 * Mundo de colisión con los troncos dibujados (colisionArbol de cada árbol),
 * que solo atajan al jugador y a la cámara: peatones, carros y policía siguen
 * con la caja delgada de siempre (city.collision), con la que se hicieron sus
 * rutas; con troncos anchos cerraban andenes y esquinas. `porArbol` da las
 * cajas de cada árbol, para quitarlas cuando lo tumban (sim/destructibles.js).
 */
export function troncosJugador(city) {
  const w = new CollisionWorld();
  w.porArbol = new Map();
  for (const t of city.props) {
    if (t.type !== 'tree' || t.kind === 'platano') continue;
    const a = colisionArbol(t);
    if (!a.base) continue;
    const cajas = [w.add({ obb: a.base, minY: -1000, maxY: 1000, kind: 'tree' })];
    if (a.tronco) cajas.push(w.add({ ...a.tronco, kind: 'tree', anexa: cajas[0] }));
    w.porArbol.set(t, cajas);
  }
  return w;
}
