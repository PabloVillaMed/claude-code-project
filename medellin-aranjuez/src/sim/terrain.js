// Terreno y calzadas del mapa real (de Moravia a Aranjuez): la elevación sale
// del SRTM (rejilla de 10 m suavizada, ver scripts/mapa/construir.mjs) y las
// calzadas de las vías de OpenStreetMap con su ancho. Todo es analítico y
// determinista, así la física y el render coinciden exactamente.
// Coordenadas: 1 unidad = 1 m, x = oriente, z = sur; y = altura − GEO_REF.

import MAPA from '../data/mapa.json';
import { GEO_REF, valleyHeight } from './geography.js';
import { BARRERA, ELEVADO, buildViaducto, esDelViaducto, perfil, proyectar } from './viaducto.js';

export { MAPA };

export const GRID = {
  curb: 0.15, // altura del sardinel/andén (m)
  sidewalk: MAPA.sidewalk, // del sardinel a la línea de paramento (m)
  ring: MAPA.ring, // centro del andén, por donde caminan los peatones (m)
  laneWidth: 3.1, // ancho de referencia de un carril
};

export const MAP_MIN_X = MAPA.bounds.minX;
export const MAP_MAX_X = MAPA.bounds.maxX;
export const MAP_MIN_Z = MAPA.bounds.minZ;
export const MAP_MAX_Z = MAPA.bounds.maxZ;

/** Límite jugable: la región descargada. */
export const PLAY_BOUNDS = { minX: MAP_MIN_X, maxX: MAP_MAX_X, minZ: MAP_MIN_Z, maxZ: MAP_MAX_Z };

// ------------------------------------------------------------------ franjas
// El mapa creció por franjas (scripts/mapa/extender.mjs: al oriente hasta
// Berlín, al sur hasta Manrique): lo nuevo va al final de cada lista y
// MAPA.franjas dice, por cada una, cuánto había antes y el rectángulo de
// antes. La ciudad se genera por niveles (sim/cityLayout.js): en el nivel 0
// el mapa se ve como era al principio —sus bordes, sin las vías nuevas—, así
// el azar de la ciudad de siempre no cambia; cada franja se agrega después.
export const FRANJAS = MAPA.franjas ?? (MAPA.franja ? [{ nombre: 'oriente', lado: 'este', ...MAPA.franja, antes: { ...MAPA.bounds, maxX: MAPA.franja.borde } }] : []);
/** Nivel del mapa completo. */
export const NIVEL_COMPLETO = FRANJAS.length;
let nivel = NIVEL_COMPLETO;
const LISTAS = { nodes: 'nodos', edges: 'vias', blocks: 'manzanas', buildings: 'edificios', areas: 'zonas', foot: 'senderos', signals: 'semaforos', stops: 'paraderos', places: 'lugares' };
const COMPLETO = Object.fromEntries(Object.keys(LISTAS).map((k) => [k, MAPA[k]]));
/** Nivel en el que entra la vía `ei` de MAPA.edges. */
const nivelDeVia = (ei) => FRANJAS.filter((f) => f.vias <= ei).length;
/**
 * El mapa como era en el nivel `k` (0: el de siempre; k: con las primeras k
 * franjas; NIVEL_COMPLETO: todo): las listas de MAPA llegan hasta donde
 * llegaban, los bordes son los de entonces y las calzadas que aún no
 * estaban no cuentan.
 */
export function nivelMapa(k) {
  k = Math.max(0, Math.min(NIVEL_COMPLETO, k));
  if (k === nivel) return;
  nivel = k;
  for (const [lista, n] of Object.entries(LISTAS)) MAPA[lista] = k < NIVEL_COMPLETO ? COMPLETO[lista].slice(0, FRANJAS[k][n]) : COMPLETO[lista];
}

/** Rectángulo del mapa en el nivel `k`. */
export function bordesNivel(k = nivel) {
  return k < NIVEL_COMPLETO ? { ...FRANJAS[k].antes } : { ...MAPA.bounds };
}

export function insideMap(x, z, margin = 0) {
  const b = nivel < NIVEL_COMPLETO ? FRANJAS[nivel].antes : MAPA.bounds;
  return x >= b.minX - margin && x <= b.maxX + margin && z >= b.minZ - margin && z <= b.maxZ + margin;
}

// ------------------------------------------------------------------ terreno
const T = MAPA.terrain;
const HGT = Float32Array.from(T.dm, (v) => v / 10 - GEO_REF);
const EDGE_BLEND = 180; // m: en el borde de la rejilla se funde con el valle

const NX = T.nx;
const NZ = T.nz;
const TX0 = T.x0;
const TZ0 = T.z0;
const TSTEP = T.step;

function cell(i, j) {
  i = i < 0 ? 0 : i >= NX ? NX - 1 : i;
  j = j < 0 ? 0 : j >= NZ ? NZ - 1 : j;
  return HGT[j * NX + i];
}

// Catmull-Rom: continuo en pendiente (sin quiebres en los bordes de celda).
function cr(p0, p1, p2, p3, t) {
  return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
}

// Es lo que más se llama al construir el mundo (cada vértice colgado del
// terreno y sus normales): adentro de la rejilla lee las 16 alturas seguidas,
// sin recortar índices ni crear funciones; las mismas cuentas en el mismo
// orden, así que da exactamente lo mismo que el camino general del borde.
function gridHeight(x, z) {
  const u = (x - TX0) / TSTEP;
  const v = (z - TZ0) / TSTEP;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const fu = u - i;
  const fv = v - j;
  if (i >= 1 && i + 2 < NX && j >= 1 && j + 2 < NZ) {
    let k = (j - 1) * NX + i - 1;
    const r0 = cr(HGT[k], HGT[k + 1], HGT[k + 2], HGT[k + 3], fu);
    k += NX;
    const r1 = cr(HGT[k], HGT[k + 1], HGT[k + 2], HGT[k + 3], fu);
    k += NX;
    const r2 = cr(HGT[k], HGT[k + 1], HGT[k + 2], HGT[k + 3], fu);
    k += NX;
    const r3 = cr(HGT[k], HGT[k + 1], HGT[k + 2], HGT[k + 3], fu);
    return cr(r0, r1, r2, r3, fv);
  }
  const row = (jj) => cr(cell(i - 1, jj), cell(i, jj), cell(i + 1, jj), cell(i + 2, jj), fu);
  return cr(row(j - 1), row(j), row(j + 1), row(j + 2), fv);
}

const GX0 = T.x0;
const GZ0 = T.z0;
const GX1 = T.x0 + (T.nx - 1) * T.step;
const GZ1 = T.z0 + (T.nz - 1) * T.step;

// ------------------------------------------------------------------ río
// El río Medellín va canalizado: cauce de ~36 m con taludes de concreto.
export const RIVER = { half: 18, bank: 6, depth: 4.2, pts: MAPA.water.find((w) => /Medell/i.test(w.name))?.pts ?? [] };
const RIVER_SEGS = [];
for (let k = 1; k < RIVER.pts.length; k++) {
  const [ax, az] = RIVER.pts[k - 1];
  const [bx, bz] = RIVER.pts[k];
  RIVER_SEGS.push({ ax, az, dx: bx - ax, dz: bz - az, l2: (bx - ax) ** 2 + (bz - az) ** 2 || 1e-9, minX: Math.min(ax, bx), maxX: Math.max(ax, bx), minZ: Math.min(az, bz), maxZ: Math.max(az, bz) });
}
const RIVER_R = RIVER.half + RIVER.bank;

// Índice espacial del río: celdas de RIVER_CS m con los tramos cuya caja
// (ampliada en RIVER_R) las toca, en su orden original. Un tramo que no está en
// la celda del punto tampoco pasaría la prueba de caja, así que el mínimo sale
// exactamente igual que recorriéndolos todos (y se hace la misma prueba).
const RIVER_CS = 32;
const RS = 9; // por tramo: ax, az, dx, dz, l2, minX−R, maxX+R, minZ−R, maxZ+R
const RIVER_F = new Float64Array(RIVER_SEGS.length * RS);
let RX0 = Infinity;
let RX1 = -Infinity;
let RZ0 = Infinity;
let RZ1 = -Infinity;
for (const [n, s] of RIVER_SEGS.entries()) {
  const o = n * RS;
  RIVER_F[o] = s.ax;
  RIVER_F[o + 1] = s.az;
  RIVER_F[o + 2] = s.dx;
  RIVER_F[o + 3] = s.dz;
  RIVER_F[o + 4] = s.l2;
  RIVER_F[o + 5] = s.minX - RIVER_R;
  RIVER_F[o + 6] = s.maxX + RIVER_R;
  RIVER_F[o + 7] = s.minZ - RIVER_R;
  RIVER_F[o + 8] = s.maxZ + RIVER_R;
  RX0 = Math.min(RX0, RIVER_F[o + 5]);
  RX1 = Math.max(RX1, RIVER_F[o + 6]);
  RZ0 = Math.min(RZ0, RIVER_F[o + 7]);
  RZ1 = Math.max(RZ1, RIVER_F[o + 8]);
}
const RNI = RIVER_SEGS.length ? Math.floor((RX1 - RX0) / RIVER_CS) + 1 : 0;
const RNJ = RIVER_SEGS.length ? Math.floor((RZ1 - RZ0) / RIVER_CS) + 1 : 0;
const RIVER_START = new Int32Array(RNI * RNJ + 1);
let RIVER_LIST = new Int32Array(0);
{
  // Dos pasadas (contar y llenar) para dejar las listas seguidas en un solo arreglo.
  const span = (o) => [Math.floor((RIVER_F[o + 5] - RX0) / RIVER_CS), Math.floor((RIVER_F[o + 6] - RX0) / RIVER_CS), Math.floor((RIVER_F[o + 7] - RZ0) / RIVER_CS), Math.floor((RIVER_F[o + 8] - RZ0) / RIVER_CS)];
  const count = new Int32Array(RNI * RNJ);
  for (let n = 0; n < RIVER_SEGS.length; n++) {
    const [i0, i1, j0, j1] = span(n * RS);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) count[j * RNI + i]++;
  }
  for (let c = 0; c < count.length; c++) RIVER_START[c + 1] = RIVER_START[c] + count[c];
  RIVER_LIST = new Int32Array(RIVER_START[count.length]);
  const fill = RIVER_START.slice(0, count.length);
  for (let n = 0; n < RIVER_SEGS.length; n++) {
    const [i0, i1, j0, j1] = span(n * RS);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) RIVER_LIST[fill[j * RNI + i]++] = n;
  }
}

/** Distancia al eje del río (Infinity si está lejos). */
export function riverDistance(x, z) {
  // Fuera de la caja de todos los tramos (o NaN): ninguno pasaría la prueba.
  if (!(x >= RX0 && x <= RX1 && z >= RZ0 && z <= RZ1)) return Infinity;
  let i = Math.floor((x - RX0) / RIVER_CS);
  let j = Math.floor((z - RZ0) / RIVER_CS);
  if (i >= RNI) i = RNI - 1;
  if (j >= RNJ) j = RNJ - 1;
  const c = j * RNI + i;
  let best = Infinity;
  for (let q = RIVER_START[c], q1 = RIVER_START[c + 1]; q < q1; q++) {
    const o = RIVER_LIST[q] * RS;
    if (x < RIVER_F[o + 5] || x > RIVER_F[o + 6] || z < RIVER_F[o + 7] || z > RIVER_F[o + 8]) continue;
    const ax = RIVER_F[o];
    const az = RIVER_F[o + 1];
    const dx = RIVER_F[o + 2];
    const dz = RIVER_F[o + 3];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / RIVER_F[o + 4]));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) best = d;
  }
  return best;
}

function riverCarve(x, z) {
  const d = riverDistance(x, z);
  if (d >= RIVER_R) return 0;
  if (d <= RIVER.half) return RIVER.depth;
  const t = (RIVER_R - d) / RIVER.bank;
  return RIVER.depth * t;
}

function naturalHeight(x, z) {
  // Distancia al borde de la rejilla medida hacia adentro.
  const inside = Math.min(x - GX0, GX1 - x, z - GZ0, GZ1 - z);
  if (inside >= EDGE_BLEND) return gridHeight(x, z);
  if (inside <= 0) return valleyHeight(x, z);
  const t = inside / EDGE_BLEND;
  const w = t * t * (3 - 2 * t);
  return gridHeight(x, z) * w + valleyHeight(x, z) * (1 - w);
}

/**
 * Altura del terreno en (x, z) (con el cauce del río; los puentes lo cruzan a
 * nivel, menos el viaducto de la Madre Laura, que pasa por encima).
 */
export function terrainHeight(x, z) {
  const h = naturalHeight(x, z);
  const c = riverCarve(x, z);
  if (c <= 0 || groundRoadAt(x, z, 1.5)) return h;
  return h - c;
}

/** Terreno de fondo (solo render): el mismo del mapa, que ya se funde con el valle. */
export function backdropHeight(x, z) {
  return naturalHeight(x, z);
}

// ------------------------------------------------------------------ calzadas
// Índice espacial de tramos de calzada (cápsulas con el medio ancho de la vía).
const CS = 24;
/** Radio del disco de asfalto de un cruce, relativo al medio ancho de la vía más ancha. */
export const NODE_DISC = 1.08;
const roadCells = new Map();
const ROAD_SEGS = [];
const key = (i, j) => i * 73856093 + j * 19349663;
for (const [ei, e] of MAPA.edges.entries()) {
  const hw = e.w / 2;
  for (let k = 1; k < e.pts.length; k++) {
    const [ax, az] = e.pts[k - 1];
    const [bx, bz] = e.pts[k];
    const seg = { ax, az, bx, bz, hw, edge: ei, dx: bx - ax, dz: bz - az, via: esDelViaducto(e) ? ei : -1 };
    seg.l2 = seg.dx * seg.dx + seg.dz * seg.dz || 1e-9;
    const nv = nivelDeVia(ei);
    if (nv) seg.desde = nv;
    ROAD_SEGS.push(seg);
    const i0 = Math.floor((Math.min(ax, bx) - hw) / CS);
    const i1 = Math.floor((Math.max(ax, bx) + hw) / CS);
    const j0 = Math.floor((Math.min(az, bz) - hw) / CS);
    const j1 = Math.floor((Math.max(az, bz) + hw) / CS);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const k2 = key(i, j);
        let c = roadCells.get(k2);
        if (!c) roadCells.set(k2, (c = []));
        c.push(seg);
      }
    }
  }
}

// Intersecciones: disco de asfalto (el mismo que dibuja el render) con el
// medio ancho de la vía más ancha que llega, para que las esquinas sean calzada.
{
  const grados = (hasta) => {
    const deg = new Map();
    for (const [ei, e] of MAPA.edges.entries()) {
      if (!e.car || ei >= hasta) continue;
      for (const n of [e.a, e.b]) {
        const d = deg.get(n) ?? { k: 0, hw: 0, edge: ei, via: true };
        d.k++;
        d.via &&= esDelViaducto(e);
        d.hw = Math.max(d.hw, e.w / 2);
        deg.set(n, d);
      }
    }
    return deg;
  };
  // Con franjas, los cruces de cada nivel: un cruce que cambia (le llega una
  // vía nueva) tiene un disco por cada tramo de niveles en que es igual.
  const igual = (a, b) => a && b && a.k >= 2 && b.k >= 2 && a.hw === b.hw && a.edge === b.edge && a.via === b.via;
  const porNivel = [];
  for (let k = 0; k <= NIVEL_COMPLETO; k++) porNivel.push(grados(k < NIVEL_COMPLETO ? FRANJAS[k].vias : MAPA.edges.length));
  const discos = [];
  for (let k = NIVEL_COMPLETO; k >= 0; k--) {
    for (const [n, d] of porNivel[k]) {
      if (k < NIVEL_COMPLETO && igual(d, porNivel[k + 1].get(n))) continue; // (ya va en el disco del nivel de arriba)
      let desde = k;
      while (desde > 0 && igual(d, porNivel[desde - 1].get(n))) desde--;
      const r = {};
      if (desde > 0) r.desde = desde;
      if (k < NIVEL_COMPLETO) r.hasta = k;
      discos.push([n, d, r]);
    }
  }
  for (const [n, d, r] of discos) {
    if (d.k < 2) continue;
    const { x, z } = MAPA.nodes[n];
    const hw = d.hw * NODE_DISC;
    // Cruce sobre el tablero del viaducto (todas sus vías son del viaducto).
    const seg = { ax: x, az: z, bx: x, bz: z, hw, edge: d.edge, dx: 0, dz: 0, l2: 1e-9, via: d.via ? d.edge : -1 };
    Object.assign(seg, r);
    ROAD_SEGS.push(seg);
    for (let i = Math.floor((x - hw) / CS); i <= Math.floor((x + hw) / CS); i++) {
      for (let j = Math.floor((z - hw) / CS); j <= Math.floor((z + hw) / CS); j++) {
        const k2 = key(i, j);
        let c = roadCells.get(k2);
        if (!c) roadCells.set(k2, (c = []));
        c.push(seg);
      }
    }
  }
}

/**
 * Tramo de calzada bajo (x, z): {edge, t (0..1 del tramo), off (distancia al
 * eje), seg} o null. `margin` amplía el ancho (p. ej. para el sardinel).
 * `keep(seg)`: solo los tramos que cumplan (seg.edge: índice en MAPA.edges;
 * los discos de los cruces tienen seg.l2 ≈ 0).
 */
export function roadAt(x, z, margin = 0, keep = null) {
  const c = roadCells.get(key(Math.floor(x / CS), Math.floor(z / CS)));
  if (!c) return null;
  let best = null;
  for (const s of c) {
    if ((s.desde ?? 0) > nivel || (s.hasta ?? nivel) < nivel) continue;
    if (keep && !keep(s)) continue;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.l2));
    const ex = x - s.ax - s.dx * t;
    const ez = z - s.az - s.dz * t;
    const d2 = ex * ex + ez * ez;
    const r = s.hw + margin;
    if (d2 <= r * r && (!best || d2 - s.hw * s.hw < best.m)) best = { edge: s.edge, seg: s, t, off: Math.sqrt(d2), m: d2 - s.hw * s.hw };
  }
  return best;
}

/**
 * ¿(x, z) está sobre una calzada que llega con la franja del nivel actual y
 * antes no estaba? (sim/cityLayout.js: agregarFranja). `margin` amplía solo
 * la calzada nueva: lo pegado a un muñón viejo que la vía nueva continúa
 * también estorba.
 */
export function calzadaNueva(x, z, margin = 0) {
  return nivel > 0 && !!roadAt(x, z, margin, (s) => (s.desde ?? 0) === nivel) && !roadAt(x, z, 0, (s) => (s.desde ?? 0) < nivel);
}

/** ¿El punto está sobre la calzada (asfalto) de alguna vía? (también el tablero del viaducto) */
export function onRoad(x, z) {
  return roadAt(x, z) !== null;
}

// ------------------------------------------------------------------ viaducto de la Madre Laura
// (sim/viaducto.js) Se arma la primera vez que se pide: necesita el terreno natural.
let VIA = null;
/** El viaducto: {tramos, edges (índice de mapa.edges → tramo), porPts (pts → tramo)}. */
export function viaducto() {
  return (VIA ??= buildViaducto(MAPA, naturalHeight));
}

/** ¿El tramo de calzada `seg` (de roadAt) va elevado en (x, z)? */
function segElevado(seg, x, z) {
  if (seg.via < 0) return false;
  const t = viaducto().edges.get(seg.via);
  return !!t && perfil(t, proyectar(t, x, z).s).clear > ELEVADO;
}

/** Como roadAt, pero el tablero elevado del viaducto no es calzada del suelo (lo de abajo sí). */
export function groundRoadAt(x, z, margin = 0) {
  const r = roadAt(x, z, margin);
  if (!r || r.seg.via < 0 || !segElevado(r.seg, x, z)) return r;
  return roadAt(x, z, margin, (s) => !segElevado(s, x, z));
}

function bboxTramo(t, m) {
  const r = t.hw + m;
  const xs = t.pts.map((p) => p[0]);
  const zs = t.pts.map((p) => p[1]);
  return [Math.min(...xs) - r, Math.max(...xs) + r, Math.min(...zs) - r, Math.max(...zs) + r];
}

/**
 * Tablero del viaducto en (x, z): {h (altura de la calzada), clear (sobre el
 * suelo), tramo, s, off} del tramo más cercano cuya calzada más `margin`
 * (la barrera) cubre el punto, o null.
 */
export function deckAt(x, z, margin = BARRERA) {
  let best = null;
  for (const t of viaducto().tramos) {
    const bb = (t.bb ??= bboxTramo(t, BARRERA));
    if (x < bb[0] || x > bb[1] || z < bb[2] || z > bb[3]) continue;
    const p = proyectar(t, x, z);
    if (p.off > t.hw + margin || (best && p.off >= best.off)) continue;
    const q = perfil(t, p.s);
    best = { h: q.h, clear: q.clear, tramo: t, s: p.s, off: p.off };
  }
  return best;
}

/** Altura de la calzada de la vía con estos `pts` (de mapa.json): la del tablero en el viaducto. */
export function alturaVia(pts) {
  const t = viaducto().porPts.get(pts);
  if (!t) return terrainHeight;
  return (x, z) => perfil(t, proyectar(t, x, z).s).h;
}

/** Estructura caminable (addWalkable) del tablero elevado: se sube por las rampas y se pasa por debajo. */
export function viaductoCaminable() {
  const bb = [Infinity, -Infinity, Infinity, -Infinity];
  for (const t of viaducto().tramos) {
    const b = bboxTramo(t, BARRERA);
    bb[0] = Math.min(bb[0], b[0]);
    bb[1] = Math.max(bb[1], b[1]);
    bb[2] = Math.min(bb[2], b[2]);
    bb[3] = Math.max(bb[3], b[3]);
  }
  return {
    minX: bb[0],
    maxX: bb[1],
    minZ: bb[2],
    maxZ: bb[3],
    over: true,
    height(x, z) {
      const d = deckAt(x, z);
      return d && d.clear > 0.3 ? d.h : null;
    },
  };
}

/** ¿El punto está sobre andén, lote o zona verde (todo lo que no es calzada) dentro del mapa? */
export function onBlock(x, z) {
  return insideMap(x, z) && !onRoad(x, z);
}

// ------------------------------------------------------------------ estructuras caminables
// Plataformas, escaleras, rampas y puentes peatonales (p. ej. la estación del
// metro). Cada una: {minX, maxX, minZ, maxZ, over, height(x, z) → y | null}.
// `over` = se puede pasar por debajo (puentes): solo cuenta si se viene de arriba.
// `room` = un interior (sim/interiors.js): donde responde, manda sobre el
// terreno aunque quede más abajo (sótanos, la loma bajo el piso del local);
// su height(x, z, y) recibe la altura de los pies para escoger el nivel.
const WALKABLES = [];
let roomHit = false;

export function addWalkable(w) {
  WALKABLES.push(w);
  return w;
}

export function clearWalkables() {
  WALKABLES.length = 0;
}

/** Altura de la estructura caminable más alta bajo (x, z) alcanzable desde `y`. */
export function walkableHeight(x, z, y = null) {
  let best = null;
  for (const w of WALKABLES) {
    if (x < w.minX || x > w.maxX || z < w.minZ || z > w.maxZ) continue;
    if (w.over && y === null) continue;
    const h = w.height(x, z, y);
    if (h === null) continue;
    if (w.room) {
      roomHit = true;
      return h;
    }
    if (y !== null && h > y + 0.7) continue; // no se sube de un salto a un puente
    if (best === null || h > best) best = h;
  }
  return best;
}

/**
 * Altura del suelo caminable: terreno + andén si no es calzada, o la
 * estructura sobre la que se está parado (y = altura actual de los pies).
 */
export function groundHeight(x, z, y = null) {
  const g = terrainHeight(x, z) + (onRoad(x, z) ? 0 : GRID.curb);
  if (!WALKABLES.length) return g;
  roomHit = false;
  const w = walkableHeight(x, z, y);
  return w !== null && (w > g || roomHit) ? w : g;
}
