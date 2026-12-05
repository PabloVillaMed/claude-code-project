// Manzana de la iglesia San Nicolás: el costado oriental de la Carrera 49
// frente al Parque de Aranjuez, de la Calle 94 a la Calle 93 (OSM no trae sus
// edificios y quedaba de tierra). Tres modelos de Blender
// (assets-src/manzana/manzana_san_nicolas.py): la fila de locales con el
// supermercado sobre su andén alto con escalas, la iglesia con su atrio de
// escalas y el Colegio Agustiniano con su plazoleta, reja y garita.
//
// Las medidas repiten las del guion (IGLESIA, COLEGIO, FILA). Los modelos
// miran a la carrera (al occidente, -X del mundo) y su largo va de norte a
// sur: un punto (bx, by) de Blender (X a lo largo, -Y al frente) queda en el
// mundo en (x0 + by, z0 + bx).

import { addWalkable, terrainHeight } from './terrain.js';

/** Medidas de assets-src/manzana/manzana_san_nicolas.py. */
export const SAN_NICOLAS = {
  iglesia: { atrio: 11, escalas: 8, huella: 0.35, contra: 0.175, ancho: 27, alas: 13.5, nave: [11, 50] },
  colegio: { ancho: 34, fondo: 36, plazoleta: 5, alto: 0.45, escalas: 3, huella: 0.3, reja: -4, puerta: [5, 8] },
  fila: { largo: 57, anden: 2.6, escalas: 4, huella: 0.35, alto: 0.6 },
};

/**
 * Dónde va cada modelo: (x0, z0) es el pie de su fachada (o del andén alto)
 * en el centro; `frente` es dónde empiezan sus escalas (x).
 */
export const PIEZAS = [
  { type: 'filaCra49', x0: 703, z0: -475.5 },
  { type: 'iglesiaSanNicolas', x0: 711, z0: -433.5 },
  { type: 'colegioAgustiniano', x0: 706, z0: -401.75 },
];

/** Manzana (block.id 86 en la semilla del juego): la que contiene este punto. */
const PUNTO_MANZANA = [730, -440];

/** Rectángulo del mundo (minX..maxX, minZ..maxZ) de un rango de Blender. */
function rect(x0, z0, bx0, bx1, by0, by1) {
  return { minX: x0 + by0, maxX: x0 + by1, minZ: z0 + bx0, maxZ: z0 + bx1 };
}

/** Caja de colisión (formato de addPropCollider: obb alineada a los ejes) de un rango de Blender. */
function caja(x0, z0, bx0, bx1, by0, by1, minY, maxY) {
  const r = rect(x0, z0, bx0, bx1, by0, by1);
  return { obb: [(r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2, 1, 0, (r.maxX - r.minX) / 2, (r.maxZ - r.minZ) / 2], minY, maxY };
}

/**
 * Escalas a todo lo ancho (`bx` de -w a w) que suben de `y` a `y + alto`
 * entre `by0` y `by1`, y después el descanso hasta `byFin` a esa altura.
 * Devuelve las cajas (cada escala corta 3 cm bajo su huella: parado encima no
 * estorba y desde abajo se sube de a una) y la altura caminable.
 */
function escalas(x0, z0, w, by0, by1, byFin, y, alto, n, pend = 0) {
  const cajas = [];
  const paso = (by1 - by0) / n;
  // (Con pendiente, las cajas van en tramos de 4 m con la altura del punto más bajo.)
  const tramos = [];
  for (let b = -w; b < w - 1e-6; b += pend ? 4 : 2 * w) tramos.push([b, Math.min(w, b + (pend ? 4 : 2 * w))]);
  for (const [b0, b1] of tramos) {
    const dy = Math.min(b0 * pend, b1 * pend);
    for (let i = 0; i < n; i++) cajas.push(caja(x0, z0, b0, b1, by0 + paso * i, byFin, y + dy - 2, y + dy + (alto / n) * (i + 1) - 0.03));
  }
  const r = rect(x0, z0, -w, w, by0, byFin);
  const altura = (x, z) => {
    const bx = z - z0;
    const by = x - x0;
    if (bx < -w || bx > w || by < by0 || by > byFin) return null;
    const base = y + bx * pend;
    if (by >= by1) return base + alto;
    // Sobre las escalas: la huella de cada una (escalón a escalón).
    const i = Math.min(n - 1, Math.floor((by - by0) / paso));
    return base + (alto / n) * (i + 1);
  };
  return { cajas, rect: r, altura };
}

/**
 * Coloca la manzana: quita las cajas de OSM y la utilería que quedaba dentro,
 * agrega los tres modelos con su colisión y las escalas caminables, y le pone
 * piso de losas a la manzana. Va después de las estaciones y antes de las
 * colisiones de los edificios; no gasta azar.
 */
export function placeManzanaSanNicolas(city, { pointInPoly, quitarProps }) {
  const block = city.blocks.find((b) => b.curb && pointInPoly(PUNTO_MANZANA[0], PUNTO_MANZANA[1], b.curb));
  if (!block) return null;
  const S = SAN_NICOLAS;
  const caminos = [];
  const huellas = [];
  const props = [];
  for (const P of PIEZAS) {
    const { x0, z0 } = P;
    const cajas = [];
    let y = 0;
    let pitch = 0;
    if (P.type === 'filaCra49') {
      const F = S.fila;
      const L2 = F.largo / 2;
      const by0 = -F.anden - F.huella * F.escalas;
      // Sigue la pendiente de la carrera a lo largo (como la estación del Metroplús).
      const yN = terrainHeight(x0 + by0, z0 - L2);
      const yS = terrainHeight(x0 + by0, z0 + L2);
      y = (yN + yS) / 2;
      const pend = (yS - yN) / F.largo;
      pitch = Math.atan(pend);
      const e = escalas(x0, z0, L2, by0, -F.anden, 0.1, y, F.alto, F.escalas, pend);
      cajas.push(...e.cajas);
      caminos.push(e);
      // Los edificios (fondos del guion: LOCALES) por tramos.
      for (const [b0, b1, fondo, alto] of [[-L2, -16, 18, 6.8], [-16, -4.5, 30, 8.6], [-4.5, 4.5, 20, 8], [4.5, 21.5, 18, 13], [21.5, L2, 16, 10.5]]) {
        const dy = Math.min(b0 * pend, b1 * pend);
        cajas.push(caja(x0, z0, b0, b1, 0, fondo, y + dy - 1.5, y + Math.max(b0 * pend, b1 * pend) + F.alto + alto + 0.4));
        huellas.push(rect(x0, z0, b0, b1, -0.2, fondo));
      }
    } else if (P.type === 'iglesiaSanNicolas') {
      const I = S.iglesia;
      const W2 = I.ancho / 2;
      y = terrainHeight(x0 - I.atrio, z0);
      const H = I.escalas * I.contra;
      const e = escalas(x0, z0, W2, -I.atrio, -I.atrio + I.huella * I.escalas, -0.6, y, H, I.escalas);
      cajas.push(...e.cajas);
      caminos.push(e);
      // Fachada con alas, cuerpo central y espadaña; nave hasta la Carrera 48.
      cajas.push(caja(x0, z0, -I.alas, I.alas, -0.6, 10, y - 3, y + H + 23));
      const [nw, nl] = I.nave;
      cajas.push(caja(x0, z0, -nw, nw, 9.5, nl, y - 3, y + H + 17.4));
      huellas.push(rect(x0, z0, -I.alas, I.alas, -1.2, 10), rect(x0, z0, -nw - 0.6, nw + 0.6, 9.5, nl + 0.5));
    } else {
      const C = S.colegio;
      const W2 = C.ancho / 2;
      y = terrainHeight(x0 - C.plazoleta, z0);
      const e = escalas(x0, z0, W2, -C.plazoleta, -C.plazoleta + C.huella * C.escalas, 0, y, C.alto, C.escalas);
      cajas.push(...e.cajas);
      caminos.push(e);
      cajas.push(caja(x0, z0, -W2, W2, 0, C.fondo, y - 4, y + 13.3));
      // Muro con reja (con la entrada abierta) y garita.
      const [g0, g1] = C.puerta;
      const yr = C.reja;
      for (const [b0, b1] of [[-W2, g0], [g1, W2]]) cajas.push(caja(x0, z0, b0, b1, yr - 0.15, yr + 0.15, y + C.alto - 0.05, y + C.alto + 2.3));
      cajas.push(caja(x0, z0, 8.8, 11.8, yr + 0.1, yr + 2.6, y + C.alto - 0.05, y + C.alto + 2.6));
      huellas.push(rect(x0, z0, -W2, W2, -0.3, C.fondo));
    }
    const x = x0;
    const z = z0;
    // El modelo mira a +Z del juego; aquí, al occidente (rot -π/2).
    props.push({ type: P.type, x, z, y, pitch, rot: -Math.PI / 2, collider: { cajas }, survey: true });
  }
  // Fuera las cajas de OSM (la iglesia era una caja de techo naranja) y lo
  // que quedaba dentro de la manzana: la utilería sólida y la vegetación bajo
  // los edificios, las escalas y el andén alto.
  const zonas = [...huellas, ...caminos.map((c) => c.rect)];
  const dentro = (x, z, m = 0) => zonas.some((r) => x > r.minX - m && x < r.maxX + m && z > r.minZ - m && z < r.maxZ + m);
  for (const b of city.buildings) if (!b.gone && dentro(b.frame.x, b.frame.z, 2)) b.gone = true;
  quitarProps(city, (p) => p.type !== 'cable' && p.type !== 'pole' && p.type !== 'manhole' && dentro(p.x, p.z, p.type === 'tree' ? 2.5 : 0.6));
  city.parkedVehicles = city.parkedVehicles.filter((v) => !dentro(v.x, v.z, 1));
  city.props.push(...props);
  for (const c of caminos) {
    addWalkable({ ...c.rect, over: false, manzana: 'sanNicolas', height: (x, z) => c.altura(x, z) });
  }
  // Andenes y atrio de concreto: la manzana entera de losas (la tierra se veía entre el carril y las fachadas).
  block.piso = 'losas';
  return props;
}
