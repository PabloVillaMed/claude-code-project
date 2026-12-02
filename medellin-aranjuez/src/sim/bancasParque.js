// Bancas del Parque de Aranjuez (observadas en Street View, sep. 2025; ver
// docs/FACHADAS.md y src/data/levantamiento/parque-aranjuez.json):
// - bancas largas de tablillas contra los muretes de las jardineras, mirando
//   al sendero;
// - sillas metálicas individuales de a dos, en las esquinas y alrededor de la
//   plazoleta del monumento;
// - canecas rojas en poste al lado de algunas bancas, y dos casetas de venta
//   de acero sobre el costado de la Carrera 49, al norte de la entrada.
// Todo sale de la rejilla de jardineras de cityLayout (celdas de 1 m): sin
// azar, para no mover nada del resto del mapa.

import { pointInPoly } from './geom2d.js';

/** Medidas de los modelos (assets-src/utileria/banca_parque_aranjuez.py). */
export const BANCA = { largo: 1.8, fondo: 0.58, alto: 0.88 };
export const SILLA = { ancho: 0.72, fondo: 0.53, alto: 0.88 };
/** Distancia del centro del asiento a la cara del murete que tiene detrás. */
export const RESPALDO = 0.36;
/** Separación entre puestos a lo largo de un murete (m). */
export const ESPACIO = 15;
/** Distancia mínima entre dos puestos cualesquiera (de tramos distintos, o a los dos lados de un sendero). */
export const ENTRE = 7;
/** Separación entre las dos sillas de un par (centro a centro). */
const PAR = 0.8;

/**
 * Puestos a lo largo de los muretes: tramos rectos de jardinera con sendero
 * de al menos 2 m delante. Devuelve [{x, z, rot, largo}] con el frente hacia
 * el sendero (rot: el frente es (sin rot, cos rot)).
 */
function tramos(g) {
  const { x0, z0, nx, nz, es, poly, fuera } = g;
  const isJ = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && es[j * nx + i] === 1;
  const libre = (i, j) => !isJ(i, j) && pointInPoly(x0 + i + 0.5, z0 + j + 0.5, poly);
  const out = [];
  // Cuatro lados: (di, dj) apunta del murete al sendero.
  for (const [di, dj] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    const horizontal = dj !== 0;
    const nA = horizontal ? nz : nx;
    const nB = horizontal ? nx : nz;
    for (let a = 0; a < nA; a++) {
      let b0 = -1;
      for (let b = 0; b <= nB; b++) {
        const i = horizontal ? b : a;
        const j = horizontal ? a : b;
        const ok = b < nB && isJ(i, j) && libre(i + di, j + dj) && libre(i + 2 * di, j + 2 * dj) && !fuera(x0 + i + 0.5 + di, z0 + j + 0.5 + dj);
        if (ok && b0 < 0) b0 = b;
        if (!ok && b0 >= 0) {
          out.push({ a, b0, b1: b, di, dj });
          b0 = -1;
        }
      }
    }
  }
  return out.map(({ a, b0, b1, di, dj }) => {
    const horizontal = dj !== 0;
    // Cara del murete del lado del sendero, en coordenadas del mundo.
    const cara = horizontal ? z0 + a + (dj > 0 ? 1 : 0) : x0 + a + (di > 0 ? 1 : 0);
    const s0 = (horizontal ? x0 : z0) + b0;
    const s1 = (horizontal ? x0 : z0) + b1;
    return { horizontal, cara, s0, s1, di, dj, rot: Math.atan2(di, dj) };
  });
}

/** Caseta de venta (assets-src/utileria/caseta_parque_aranjuez.py): ancho, fondo y alto. */
export const CASETA = { ancho: 1.5, fondo: 1.1, alto: 2.1 };

/**
 * Casetas de venta: en el sendero del costado de la Carrera 49 (oriente),
 * al norte de la entrada, de espaldas a la calle y mirando al parque, como
 * se ven desde la entrada en Street View. Hasta `cuantas`, a 5 m una de otra.
 */
function casetas(g, isJ, poner, cuantas = 2) {
  const { poly, cz } = g;
  // Borde oriente del polígono a la altura z (el cruce más al oriente).
  const borde = (z) => {
    let xm = -Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [x1, z1] = poly[j];
      const [x2, z2] = poly[i];
      if (z1 <= z !== z2 <= z) xm = Math.max(xm, x1 + ((z - z1) * (x2 - x1)) / (z2 - z1));
    }
    return xm;
  };
  let n = 0;
  for (let dz = -8; dz >= -30 && n < cuantas; dz -= 5) {
    const z = cz + dz;
    const xe = borde(z);
    if (!Number.isFinite(xe)) continue;
    const x = xe - CASETA.fondo / 2 - 0.25;
    // La huella y 1,2 m de sendero al frente: dentro del parque y sin jardinera.
    const libre = [-CASETA.ancho / 2, 0, CASETA.ancho / 2].every((o) => [x + CASETA.fondo / 2, x, x - CASETA.fondo / 2, x - CASETA.fondo / 2 - 1.2].every((px) => pointInPoly(px, z + o, poly) && !isJ(px, z + o)));
    if (libre && poner('casetaParque', x, z, -Math.PI / 2, 1.0)) n++;
  }
}

/**
 * Utilería del parque. `g`: la rejilla (x0, z0, nx, nz, es), el polígono, el
 * centro y el radio de la plazoleta, y `ocupado(x, z, r)` para no caer sobre
 * otra utilería. Devuelve [{type, x, z, rot}] con type 'bancaParque',
 * 'sillaParque', 'canecaParque' o 'casetaParque'.
 */
export function bancasParque(g) {
  const { cx, cz, plazoleta, ocupado = () => false } = g;
  const enPlazoleta = (x, z) => Math.hypot(x - cx, z - cz) < plazoleta + 1.5;
  const tr = tramos({ ...g, fuera: enPlazoleta });
  const isJ = (x, z) => {
    const i = Math.floor(x - g.x0);
    const j = Math.floor(z - g.z0);
    return i >= 0 && j >= 0 && i < g.nx && j < g.nz && g.es[j * g.nx + i] === 1;
  };
  const out = [];
  // Delante de una caseta queda libre el paso de los que compran (2,6 m).
  const frenteCaseta = (x, z, r) =>
    out.some((q) => {
      if (q.type !== 'casetaParque') return false;
      const dx = x - q.x;
      const dz = z - q.z;
      const u = dx * Math.cos(q.rot) - dz * Math.sin(q.rot);
      const v = dx * Math.sin(q.rot) + dz * Math.cos(q.rot);
      return Math.abs(u) < CASETA.ancho / 2 + r + 0.3 && v > 0 && v < CASETA.fondo / 2 + 2.6 + r;
    });
  // Cada pieza ocupa un círculo de radio r (banca 0,95 m, silla 0,4 m, caneca 0,25 m).
  const poner = (type, x, z, rot, r) => {
    if (ocupado(x, z, r) || frenteCaseta(x, z, r) || out.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + r - 0.05)) return false;
    out.push({ type, x, z, rot, r });
    return true;
  };
  casetas(g, isJ, poner);
  // Caneca al lado de una banca: a lo largo de ella, con el tubo contra el murete.
  const caneca = (x, z, rot, lado) => {
    const ux = Math.cos(rot);
    const uz = -Math.sin(rot);
    const fx = Math.sin(rot);
    const fz = Math.cos(rot);
    const d = BANCA.largo / 2 + 0.45;
    poner('canecaParque', x + ux * d * lado - fx * 0.06, z + uz * d * lado - fz * 0.06, rot, 0.25);
  };
  let largas = 0;
  // A lo largo de los muretes: dos bancas largas y luego un par de sillas.
  // Los tramos que miran al norte o al occidente van corridos medio espacio,
  // para que a los dos lados de un sendero queden alternadas.
  const puestos = [];
  let k = 0;
  for (const t of tr) {
    const n = t.s1 - t.s0;
    if (n < BANCA.largo + 0.4) continue;
    const util = n - BANCA.largo - 0.4;
    const corrido = (t.horizontal ? t.dj : t.di) < 0 && util >= ESPACIO / 2;
    for (let s = t.s0 + 0.2 + BANCA.largo / 2 + (corrido ? ESPACIO / 2 : (util % ESPACIO) / 2); s <= t.s1 - 0.2 - BANCA.largo / 2 + 1e-6; s += ESPACIO) {
      const d = t.cara + (t.horizontal ? t.dj : t.di) * RESPALDO;
      const [x, z] = t.horizontal ? [s, d] : [d, s];
      if (puestos.some(([px, pz]) => Math.hypot(px - x, pz - z) < ENTRE)) continue;
      puestos.push([x, z]);
      const par = k % 3 === 2;
      k++;
      if (!par) {
        // Una de cada dos bancas largas con su caneca al lado.
        if (poner('bancaParque', x, z, t.rot, 0.95) && largas++ % 2 === 0) caneca(x, z, t.rot, 1);
        continue;
      }
      // Par de sillas, una al lado de la otra.
      const [ux, uz] = t.horizontal ? [1, 0] : [0, 1];
      for (const sg of [-1, 1]) poner('sillaParque', x + (ux * sg * PAR) / 2, z + (uz * sg * PAR) / 2, t.rot, 0.4);
    }
  }
  // Plazoleta: cuatro pares de sillas en las diagonales (entre los faroles y
  // lejos de los ejes), de espaldas a la jardinera, mirando al monumento.
  for (let q = 0; q < 4; q++) {
    const ang = Math.PI / 4 + (q * Math.PI) / 2;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    // Primer borde de jardinera en esa dirección.
    let r = plazoleta - 2;
    while (r < plazoleta + 4 && !isJ(cx + ca * r, cz + sa * r)) r += 0.1;
    if (r >= plazoleta + 4) continue;
    const rc = r - RESPALDO - 0.1;
    for (const sg of [-1, 1]) {
      // Desplazamiento tangencial: cada silla también mira al centro.
      const t = (sg * PAR) / 2 / rc;
      const x = cx + Math.cos(ang + t) * rc;
      const z = cz + Math.sin(ang + t) * rc;
      poner('sillaParque', x, z, Math.atan2(cx - x, cz - z), 0.4);
    }
    // En dos de las diagonales, una caneca al lado del par.
    if (q % 2 === 0) {
      const t = 1.25 / rc;
      const x = cx + Math.cos(ang + t) * (rc + 0.06);
      const z = cz + Math.sin(ang + t) * (rc + 0.06);
      poner('canecaParque', x, z, Math.atan2(cx - x, cz - z), 0.25);
    }
  }
  return out.map(({ type, x, z, rot }) => ({ type, x, z, rot }));
}
