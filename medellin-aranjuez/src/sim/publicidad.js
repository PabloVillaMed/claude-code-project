// Publicidad de la calle y el tótem del parque (se colocan al final de la
// ciudad, sin gastar su azar: todo sale de la posición):
//  - tótem informativo de la esquina de la Calle 93 con la Carrera 49A, en el
//    borde del Parque de Aranjuez, con su tablero del mapa al lado;
//  - paraderos con techo y panel de publicidad (mupi) en las vías principales,
//    solo donde el andén da el espacio y lejos de los cruces;
//  - vallas en las azoteas planas que dan a las vías principales, pocas y
//    separadas, nunca frente al parque.
// Los afiches de los postes y los avisos de tienda no son utilería: los pone
// el dibujo (render/publicidad.js, render/facadeTextures.js).
//
// Medidas de los modelos (assets-src/utileria/publicidad_calle.py; ejes del
// juego: x a lo ancho, +z hacia la calle, y arriba).

import { GRID, MAPA, insideMap, onRoad, roadAt, terrainHeight } from './terrain.js';
import { distToPolyEdge, pointAlong, pointInPoly, polyCentroid } from './geom2d.js';
import { MUPIS, VALLAS, marcaPorPosicion } from './marcas.js';

/** Tótem: columna de 0,52 x 0,36 m (base de 0,8 x 0,6) y tablero a 1,55 m en +x. */
export const TOTEM = { tablero: 1.55, columna: [0.4, 0.3], tableroCaja: [0.52, 0.16], alto: 5.84, desdeEsquina: 7, adentro: 1.7 };
/** Paradero: ancho de -1,85 a 1,75 (el mupi en +x), fondo de -0,65 (atrás) a 0,62 (el techo sobre la calle). */
export const PARADERO = { x: [-1.85, 1.75], z: [-0.65, 0.62], alto: 2.85, cada: 260, sinCruce: 16, vias: ['trunk', 'primary', 'secondary'] };
/** Valla: tablero de 8 x 3 m sobre patas de 2,4 m; el tablero va 1,2 m adentro de la fachada. */
export const VALLA = { ancho: 8, adentro: 1.2, max: 8, separacion: 420, lejosDelParque: 220, pisos: [3, 6], frenteMin: 10, vias: ['trunk', 'primary', 'secondary'] };

const suelo = (x, z) => terrainHeight(x, z) + GRID.curb;

/** Punto local (x, z) de algo en (px, pz) con giro `rot` → mundo (local +z = (sin, cos)). */
function aMundo(px, pz, rot, x, z) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return [px + x * c + z * s, pz - x * s + z * c];
}

/** Caja orientada del modelo para la colisión: [cx, cz, ux, uz, hu, hv] en el mundo. */
function obbLocal(px, pz, rot, x0, x1, z0, z1) {
  const [cx, cz] = aMundo(px, pz, rot, (x0 + x1) / 2, (z0 + z1) / 2);
  return [cx, cz, Math.cos(rot), -Math.sin(rot), (x1 - x0) / 2, (z1 - z0) / 2];
}

/** Rejilla de la utilería sólida (para no poner nada encima de otra cosa). */
function rejillaSolidos(props) {
  const g = new Map();
  for (const p of props) {
    if (!p.collider || p.x === undefined) continue;
    const k = `${Math.floor(p.x / 16)},${Math.floor(p.z / 16)}`;
    (g.get(k) ?? g.set(k, []).get(k)).push(p);
  }
  return (x, z, r) => {
    for (let i = Math.floor((x - r) / 16) - 1; i <= Math.floor((x + r) / 16) + 1; i++) {
      for (let j = Math.floor((z - r) / 16) - 1; j <= Math.floor((z + r) / 16) + 1; j++) {
        for (const p of g.get(`${i},${j}`) ?? []) {
          const c = p.collider;
          if (Math.abs(p.x - x) < r + (c.hx ?? 0.3) && Math.abs(p.z - z) < r + (c.hz ?? 0.3)) return true;
        }
      }
    }
    return false;
  };
}

/** Cruce de tres vías o más a menos de `r` m. */
function cercaDeCruce(city, x, z, r) {
  for (const n of city.nodes) if (n.links.length >= 3 && Math.abs(n.x - x) < r && Math.abs(n.z - z) < r && Math.hypot(n.x - x, n.z - z) < r) return true;
  return false;
}

// ------------------------------------------------------------------ tótem
/**
 * Tótem informativo del Parque de Aranjuez: en el borde del parque que da a
 * la Carrera 49A, a unos metros de la esquina con la Calle 93, mirando a la
 * calle. Sin el parque o sin esa esquina, no se pone.
 */
export function totemParque(city) {
  const a = city.areas.find((q) => q.kind === 'parque' && /Aranjuez/i.test(q.name ?? ''));
  if (!a?.poly) return null;
  const [cx, cz] = polyCentroid(a.poly);
  // La esquina: el nodo que comparten la Calle 93 y la Carrera 49A, el más cercano al parque.
  const de = (re) => new Set(city.edges.filter((e) => re.test(e.name ?? '')).flatMap((e) => [e.a, e.b]));
  const c93 = de(/^Calle 93$/);
  const c49a = de(/^Carrera 49A$/);
  let esquina = null;
  for (const id of c93) {
    if (!c49a.has(id)) continue;
    const n = city.nodes[id];
    if (!esquina || Math.hypot(n.x - cx, n.z - cz) < Math.hypot(esquina.x - cx, esquina.z - cz)) esquina = n;
  }
  if (!esquina || Math.hypot(esquina.x - cx, esquina.z - cz) > 150) return null;
  // Vértice del parque más cercano a la esquina y el lado que sigue a la Carrera 49A (el más largo de los dos).
  const P = a.poly;
  let k = 0;
  for (let i = 1; i < P.length; i++) if (Math.hypot(P[i][0] - esquina.x, P[i][1] - esquina.z) < Math.hypot(P[k][0] - esquina.x, P[k][1] - esquina.z)) k = i;
  const V = P[k];
  // Avanza por el borde, desde la esquina, hasta `desdeEsquina` m (el polígono trae biseles cortos).
  const largoHacia = (paso) => {
    let d = 0;
    for (let i = k, n = 0; n < P.length - 1; n++) {
      const j = (i + paso + P.length) % P.length;
      d += Math.hypot(P[j][0] - P[i][0], P[j][1] - P[i][1]);
      if (d > 30) return d;
      i = j;
    }
    return d;
  };
  const paso = largoHacia(1) >= largoHacia(-1) ? 1 : -1;
  // Lo más cerca de la esquina que quede libre (bancas, canecas y jardineras del parque).
  for (const desde of [TOTEM.desdeEsquina, 9, 5, 11, 13, 15, 18]) {
    const t = totemEn(city, P, k, paso, desde, cx, cz, esquina, a.name);
    const [hx, hz] = [t.collider.hx, t.collider.hz];
    const libre = !city.props.some((q) => q.collider && q.x !== undefined && !q.collider.obb && !q.collider.cajas && Math.abs(q.x - t.x) < hx + (q.collider.hx ?? 0.3) + 0.3 && Math.abs(q.z - t.z) < hz + (q.collider.hz ?? 0.3) + 0.3);
    const puntos = [[t.x, t.z], aMundo(t.x, t.z, t.rot, TOTEM.tablero, 0), aMundo(t.x, t.z, t.rot, TOTEM.tablero / 2, 0)];
    if (libre && puntos.every(([x, z]) => !city.collision.pointBlocked(x, z) && !onRoad(x, z) && !city.inStation?.(x, z))) return t;
  }
  return null;
}

/** Tótem a `desde` m de la esquina por el borde del parque, `TOTEM.adentro` m hacia adentro. */
function totemEn(city, P, k, paso, desde, cx, cz, esquina, nombre) {
  let [x, z] = P[k];
  let falta = desde;
  let [ex, ez] = [0, 0];
  for (let i = k, n = 0; falta > 0 && n < P.length; n++) {
    const j = (i + paso + P.length) % P.length;
    const l = Math.hypot(P[j][0] - P[i][0], P[j][1] - P[i][1]);
    const t = Math.min(1, falta / Math.max(l, 1e-6));
    x = P[i][0] + (P[j][0] - P[i][0]) * t;
    z = P[i][1] + (P[j][1] - P[i][1]) * t;
    [ex, ez] = [(P[j][0] - P[i][0]) / Math.max(l, 1e-6), (P[j][1] - P[i][1]) / Math.max(l, 1e-6)];
    falta -= l;
    i = j;
  }
  // Hacia adentro: la normal del borde del lado del centro del parque (el
  // tótem mira de frente a la calle y el tablero queda a lo largo del borde,
  // no encima de las jardineras).
  let ix = -ez;
  let iz = ex;
  if (ix * (cx - x) + iz * (cz - z) < 0) [ix, iz] = [-ix, -iz];
  const il = 1;
  let px = x + ix * TOTEM.adentro;
  let pz = z + iz * TOTEM.adentro;
  for (let it = 0; it < 6; it++) {
    const d = distToPolyEdge(px, pz, P);
    if (Math.abs(d - TOTEM.adentro) < 0.05) break;
    px += (ix / il) * (TOTEM.adentro - d);
    pz += (iz / il) * (TOTEM.adentro - d);
  }
  const rot = Math.atan2(-ix, -iz);
  const y = suelo(px, pz);
  const [tx, tz] = aMundo(px, pz, rot, TOTEM.tablero, 0);
  const cajas = [
    { obb: obbLocal(px, pz, rot, -TOTEM.columna[0], TOTEM.columna[0], -TOTEM.columna[1], TOTEM.columna[1]), minY: y - 1, maxY: y + TOTEM.alto },
    { obb: obbLocal(px, pz, rot, TOTEM.tablero - TOTEM.tableroCaja[0], TOTEM.tablero + TOTEM.tableroCaja[0], -TOTEM.tableroCaja[1], TOTEM.tableroCaja[1]), minY: suelo(tx, tz) - 1, maxY: suelo(tx, tz) + 2.05 },
  ];
  // Caja alrededor del centro que cubre las dos piezas (para quien pregunte por hx/hz).
  let hx = 0;
  let hz = 0;
  for (const [lx, lz] of [[-TOTEM.columna[0], -TOTEM.columna[1]], [-TOTEM.columna[0], TOTEM.columna[1]], [TOTEM.tablero + TOTEM.tableroCaja[0], -TOTEM.tableroCaja[1]], [TOTEM.tablero + TOTEM.tableroCaja[0], TOTEM.tableroCaja[1]]]) {
    const [wx, wz] = aMundo(0, 0, rot, lx, lz);
    hx = Math.max(hx, Math.abs(wx));
    hz = Math.max(hz, Math.abs(wz));
  }
  return { type: 'totemParque', x: px, z: pz, rot, esquina: { x: esquina.x, z: esquina.z }, parque: nombre, collider: { cajas, hx, hz } };
}

// ------------------------------------------------------------------ paraderos
/**
 * Paraderos con techo y mupi en las vías principales: cada `PARADERO.cada` m
 * por tramo, del lado donde quepa; el andén tiene que estar libre (ni casa,
 * ni utilería, ni escalas, ni calzada) en toda la huella.
 */
export function paraderos(city) {
  const solido = rejillaSolidos(city.props);
  const escalas = city.props.filter((p) => p.type === 'steps');
  const puestos = city.props.filter((p) => p.type === 'busStop').map((p) => ({ x: p.x, z: p.z }));
  const out = [];
  const enAnden = (x, z) => city.blocks.some((b) => b.curb && b.type !== 'separador' && b.type !== 'rio' && x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && pointInPoly(x, z, b.curb));
  const conCasas = (px, pz) => city.buildings.some((b) => !b.gone && px > b.minX - 14 && px < b.maxX + 14 && pz > b.minZ - 14 && pz < b.maxZ + 14);
  const libre = (px, pz, rot) => {
    for (const lx of [PARADERO.x[0], -1, 0, 1, PARADERO.x[1]]) {
      for (const lz of [PARADERO.z[0], 0, PARADERO.z[1] - 0.05]) {
        const [x, z] = aMundo(px, pz, rot, lx, lz);
        if (!insideMap(x, z) || onRoad(x, z) || city.collision.pointBlocked(x, z) || city.inStation?.(x, z)) return false;
        if (solido(x, z, 0.35)) return false;
        if (escalas.some((s) => Math.abs(s.x - x) < 4 && Math.abs(s.z - z) < 4)) return false;
        // Sobre el andén de una manzana (dentro de su sardinel), no en un separador ni en la calle.
        if (lz <= 0 && !enAnden(x, z)) return false;
      }
    }
    // Sin desnivel: el andén de un lado al otro (la loma) no más de 35 cm.
    const ys = [PARADERO.x[0], PARADERO.x[1]].map((lx) => suelo(...aMundo(px, pz, rot, lx, 0)));
    return Math.abs(ys[0] - ys[1]) < 0.35;
  };
  for (const e of city.edges) {
    if (!e.active || e.viaducto || !PARADERO.vias.includes(e.cls) || e.length < 70) continue;
    for (let s = 35; s < e.length - 35; s += PARADERO.cada) {
      const p = pointAlong(e.pts, e.cum, s);
      if (cercaDeCruce(city, p.x, p.z, PARADERO.sinCruce)) continue;
      if (puestos.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < PARADERO.cada * 0.8)) continue;
      // Primero el lado derecho del sentido del tramo (donde para el bus que va así).
      for (const side of [1, -1]) {
        const off = e.width / 2 + 0.75;
        const x = p.x - p.dz * off * side;
        const z = p.z + p.dx * off * side;
        const rot = Math.atan2(p.dz * side, -p.dx * side);
        if (!libre(x, z, rot)) continue;
        // Con casas detrás: no en zonas verdes ni separadores sin nadie que espere el bus.
        if (!conCasas(x - Math.sin(rot) * 10, z - Math.cos(rot) * 10)) continue;
        const y = suelo(x, z);
        const caja = (x0, x1, z0, z1, alto) => ({ obb: obbLocal(x, z, rot, x0, x1, z0, z1), minY: y - 1, maxY: y + alto });
        out.push({
          type: 'busStop',
          abrigo: true,
          x,
          z,
          rot,
          marca: marcaPorPosicion(MUPIS, x, z),
          collider: {
            // Banca, vidrio de atrás con los postes y el mupi; debajo del techo se camina.
            cajas: [caja(-1.35, 0.8, -0.47, -0.09, 0.5), caja(-1.62, 1.62, -0.62, -0.45, 2.6), caja(1.53, 1.71, -0.78, 0.48, 2.25)],
            hx: 1.8,
            hz: 0.65,
          },
        });
        puestos.push({ x, z });
        break;
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ vallas
/**
 * Vallas de azotea: edificios de 3 a 6 pisos con azotea plana cuyo frente da a
 * una vía principal, con frente de 10 m o más. Pocas, separadas y lejos del
 * parque; la marca sale de la lista en orden.
 */
export function vallas(city) {
  const parque = city.areas.find((q) => q.kind === 'parque' && /Aranjuez/i.test(q.name ?? ''));
  const pc = parque?.poly ? polyCentroid(parque.poly) : null;
  const candidatas = [];
  for (const b of city.buildings) {
    if (b.gone || b.tower || b.local || b.collide === false || (b.front ?? 'S') !== 'S') continue;
    if (b.roof !== 'terraza' && b.roof !== 'plancha') continue;
    if (b.floors < VALLA.pisos[0] || b.floors > VALLA.pisos[1] || b.frame.hu * 2 < VALLA.frenteMin) continue;
    const f = b.frame;
    const fx = f.x + f.nx * f.hv;
    const fz = f.z + f.nz * f.hv;
    if (pc && Math.hypot(fx - pc[0], fz - pc[1]) < VALLA.lejosDelParque) continue;
    // La calle de enfrente: a 3-9 m del frente tiene que haber calzada de una vía principal.
    let via = null;
    for (const d of [3, 5, 7, 9]) {
      via = claseVia(fx + f.nx * d, fz + f.nz * d);
      if (via) break;
    }
    if (!via || !VALLA.vias.includes(via)) continue;
    candidatas.push({ b, fx, fz, peso: (via === 'secondary' ? 1 : 0) + Math.abs(Math.sin(fx * 0.013 + fz * 0.029)) });
  }
  candidatas.sort((p, q) => p.peso - q.peso);
  const out = [];
  for (const c of candidatas) {
    if (out.length >= VALLA.max) break;
    if (out.some((v) => Math.hypot(v.x - c.fx, v.z - c.fz) < VALLA.separacion)) continue;
    const f = c.b.frame;
    out.push({
      type: 'valla',
      x: c.fx - f.nx * VALLA.adentro,
      z: c.fz - f.nz * VALLA.adentro,
      y: c.b.topY,
      rot: Math.atan2(f.nx, f.nz),
      marca: VALLAS[out.length % VALLAS.length],
    });
  }
  return out;
}

/** Clase de la vía (MAPA.edges[i].cls) bajo un punto de calzada, o null. */
function claseVia(x, z) {
  const r = roadAt(x, z);
  return r ? MAPA.edges[r.edge]?.cls ?? null : null;
}

/** Todo lo de este archivo (en este orden), para generateCity. */
export function colocarPublicidad(city) {
  const out = [];
  const t = totemParque(city);
  if (t) out.push(t);
  out.push(...paraderos({ ...city, props: [...city.props, ...out] }));
  out.push(...vallas(city));
  return out;
}
