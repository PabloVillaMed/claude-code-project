// Franjas agregadas al mapa sin rehacer lo que ya existe:
//
//  - oriente: la Carrera 45 (Manrique) con el carril del Metroplús, la
//    estación Berlín y Las Esmeraldas. El mapa llegaba hasta x = 979
//    (lon −75,5535); el borde se corre hasta lon −75,5520 (x ≈ 1145).
//  - sur: todo el ancho del mapa hasta lat 6,2717 (z ≈ 1050): el Metroplús
//    sigue por la 45 hasta la estación Manrique y el barrio de abajo.
//
// Para cada una, en orden:
//  1. Descarga (con caché en .cache/mapa-<nombre>/) OpenStreetMap de la
//     franja, con el mismo descargar.mjs y la misma consulta (MAPA_REGION).
//  2. La construye con el mismo construir.mjs y el mismo origen de
//     coordenadas (scripts/mapa/region.mjs), sin terreno.
//  3. Pega a src/data/mapa.json lo que queda más allá del borde viejo,
//     sin mover nada de lo que hay: nodos, vías, manzanas y edificios se
//     agregan al final (los índices de siempre no cambian). De una vía que
//     ya estaba recortada en el borde solo se agrega lo que faltaba, unido a
//     su punta vieja. En la franja sur (`recortar`), las manzanas nuevas que
//     se meten en el mapa viejo por encima de sus calles se cortan en el borde.
//  Al final, si el mapa creció más allá de la rejilla de alturas (menos su
//  margen de 400 m), la rejilla se amplía con SRTM (ampliarTerreno): el
//  terreno se funde con el valle en sus últimos 180 m y las calles de
//  Manrique quedaban al 60 %. Las celdas viejas lejos de la costura no cambian.
//
// Datos SRTM (NASA/USGS, dominio público) vía OpenTopoData. Datos © colaboradores de OpenStreetMap (ODbL), como el resto del mapa.
// Uso: node scripts/mapa/extender.mjs   (idempotente: la franja que ya está
// en el mapa no se pega otra vez). Después de reconstruir el mapa con
// descargar.mjs y construir.mjs, que siguen llegando al borde viejo, se corre otra vez.
//
// En mapa.json queda `franjas`: por cada una, el rectángulo del mapa antes de
// pegarla (`antes`), cuánto había de cada lista y las manzanas viejas del
// borde que cambian de forma (`reemplazos`). El juego genera primero la
// ciudad de siempre (sim/terrain.js nivelMapa) y después cada franja, en
// orden y con su propio azar (sim/cityLayout.js agregarFranja).

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { project, unproject } from './region.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '../..');
const MAPA = path.join(ROOT, 'src/data/mapa.json');

/**
 * Las franjas, en el orden en que se pegan (WGS84). `lado`: el borde que se
 * corre (este: x; sur: z). Cada una se solapa un poco con el mapa de antes
 * para que sus vías se unan con las viejas.
 */
export const FRANJAS = [
  // Del parque hacia el oriente, todo el alto del mapa.
  { nombre: 'oriente', lado: 'este', region: { south: 6.2742, north: 6.2882, west: -75.5545, east: -75.552 } },
  // Hacia el sur (Manrique), todo el ancho del mapa ya extendido. OSM dibuja
  // los dos sentidos del Metroplús en la estación Manrique a 6 m (de eje a
  // eje): ahí no cabe el andén del modelo (4,2 m) entre dos carriles de 4,5.
  // Se abren a `ancho` en los `largo` m de cada lado de la estación (abrirSeparadores).
  // `recortar`: las manzanas nuevas que se meten en el mapa viejo por encima
  // de sus calles se cortan en el borde, y la vieja del borde se reemplaza con
  // la nueva que más cubre su lado (no con la más grande).
  { nombre: 'sur', lado: 'sur', region: { south: 6.2717, north: 6.2752, west: -75.5712, east: -75.552 }, separadores: [{ osm: 'w935436218', ancho: 9.4, largo: 36, transicion: 12 }], recortar: true },
];

/** Distancia (m) a la que un punto nuevo ya está en una vía vieja del mismo nombre. */
const CUBIERTO = 1.0;
/** Distancia (m) a la que un nodo nuevo es el mismo nodo viejo. */
const MISMO_NODO = 2.0;

/**
 * Descarga y construye una franja. Devuelve {F, hechos}: el mapa de la
 * franja y los separadores abiertos (para abrir igual las vías viejas que
 * pasan por ahí).
 */
function construirFranja(franja) {
  const CACHE = path.join(ROOT, `.cache/mapa-${franja.nombre}`);
  const FRANJA_JSON = path.join(CACHE, 'mapa.json');
  const env = { ...process.env, MAPA_REGION: JSON.stringify(franja.region), MAPA_CACHE: CACHE, MAPA_SIN_TERRENO: '1', MAPA_OUT: FRANJA_JSON };
  fs.mkdirSync(CACHE, { recursive: true });
  if (!fs.existsSync(path.join(CACHE, 'osm.json'))) execFileSync(process.execPath, [path.join(ROOT, 'scripts/mapa/descargar.mjs')], { env, stdio: 'inherit' });
  // Los ajustes van en una copia de lo descargado (la descarga queda como vino).
  let hechos = [];
  if (franja.separadores?.length) {
    const osm = JSON.parse(fs.readFileSync(path.join(CACHE, 'osm.json'), 'utf8'));
    hechos = abrirSeparadores(osm.elements, franja.separadores);
    const AJ = path.join(CACHE, 'ajustado');
    fs.mkdirSync(AJ, { recursive: true });
    fs.writeFileSync(path.join(AJ, 'osm.json'), JSON.stringify(osm));
    if (fs.existsSync(path.join(CACHE, 'osm-extra.json'))) fs.copyFileSync(path.join(CACHE, 'osm-extra.json'), path.join(AJ, 'osm-extra.json'));
    env.MAPA_CACHE = AJ;
  }
  if (!fs.existsSync(FRANJA_JSON) || franja.separadores?.length) execFileSync(process.execPath, [path.join(ROOT, 'scripts/mapa/construir.mjs')], { env, stdio: 'inherit' });
  return { F: JSON.parse(fs.readFileSync(FRANJA_JSON, 'utf8')), hechos };
}

const dist2Seg = (x, z, [ax, az], [bx, bz]) => {
  const vx = bx - ax;
  const vz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1e-9)));
  const ex = x - ax - vx * t;
  const ez = z - az - vz * t;
  return ex * ex + ez * ez;
};

function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

const centro = (pts) => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];

/**
 * Separador abierto junto a una estación: centro (cx, cz), eje u del carril,
 * normal n. Un punto de un carril de un sentido a menos de `ancho`/2 del eje
 * se corre hacia afuera: del todo hasta `largo` m a lo largo y cada vez menos
 * en la `transicion` (curva suave, sin quiebres para el articulado).
 */
function separador(cx, cz, u, sep) {
  const n = [-u[1], u[0]];
  const s0 = sep.largo;
  const s1 = sep.largo + sep.transicion;
  return {
    cerca: (x, z) => Math.abs((x - cx) * u[0] + (z - cz) * u[1]) < s1 + 4 && Math.abs((x - cx) * n[0] + (z - cz) * n[1]) < sep.ancho,
    mover([x, z]) {
      const s = Math.abs((x - cx) * u[0] + (z - cz) * u[1]);
      const t = (x - cx) * n[0] + (z - cz) * n[1];
      if (s >= s1 || Math.abs(t) >= sep.ancho / 2 || Math.abs(t) < 1e-6) return [x, z];
      const k = s <= s0 ? 1 : 1 - (s - s0) / (s1 - s0);
      const w = k * k * (3 - 2 * k);
      const dt = (Math.sign(t) * (sep.ancho / 2) - t) * w;
      return [x + n[0] * dt, z + n[1] * dt];
    },
  };
}

/** ¿Algún punto o medio de tramo de `pts` cae donde se abre `S`? */
const tocaSeparador = (pts, S) => pts.some((p, i) => S.cerca(p[0], p[1]) || (i > 0 && S.cerca((p[0] + pts[i - 1][0]) / 2, (p[1] + pts[i - 1][1]) / 2)));

/** `pts` con puntos cada `paso` m cerca del separador `S`, corridos por él. Las puntas no se mueven. */
function abrir(pts, S, paso = 2) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    if (S.cerca(ax, az) || S.cerca(bx, bz)) {
      const k = Math.ceil(Math.hypot(bx - ax, bz - az) / paso);
      for (let j = 1; j < k; j++) out.push(S.mover([ax + ((bx - ax) * j) / k, az + ((bz - az) * j) / k]));
    }
    out.push(i === pts.length - 1 ? pts[i] : S.mover(pts[i]));
  }
  return out;
}

/**
 * Abre el separador de los carriles del Metroplús junto a cada estación de
 * `separadores` (en sitio, sobre los elementos de Overpass: las vías de un
 * sentido cerca de la estación). Devuelve los separadores abiertos, para
 * abrir igual las vías del mapa de antes que pasan por ahí (abrirViejas).
 */
export function abrirSeparadores(elements, separadores = []) {
  const hechos = [];
  for (const sep of separadores) {
    const est = elements.find((e) => e.type === 'way' && `w${e.id}` === sep.osm && e.geometry);
    if (!est) continue;
    const [cx, cz] = centro(est.geometry.map((p) => project(p.lat, p.lon)));
    const vias = elements.filter((e) => e.type === 'way' && e.tags?.highway === 'busway' && e.tags.oneway === 'yes' && e.geometry);
    // Eje: el del tramo de carril más cercano a la estación.
    let best = { d: Infinity };
    for (const w of vias) {
      const pts = w.geometry.map((p) => project(p.lat, p.lon));
      for (let i = 1; i < pts.length; i++) {
        const d = dist2Seg(cx, cz, pts[i - 1], pts[i]);
        if (d < best.d) best = { d, a: pts[i - 1], b: pts[i] };
      }
    }
    if (!best.a) continue;
    const l = Math.hypot(best.b[0] - best.a[0], best.b[1] - best.a[1]) || 1;
    const S = separador(cx, cz, [(best.b[0] - best.a[0]) / l, (best.b[1] - best.a[1]) / l], sep);
    for (const w of vias) {
      const pts = w.geometry.map((p) => project(p.lat, p.lon));
      if (!tocaSeparador(pts, S)) continue;
      // Las puntas (unidas a otras vías) quedan con sus coordenadas exactas.
      const nuevos = abrir(pts, S).map(([x, z]) => {
        const [lat, lon] = unproject(x, z);
        return { lat, lon };
      });
      nuevos[0] = w.geometry[0];
      nuevos[nuevos.length - 1] = w.geometry.at(-1);
      w.geometry = nuevos;
      delete w.nodes;
    }
    hechos.push(S);
  }
  return hechos;
}

/** Abre en `M` (el mapa de antes) los separadores abiertos en la franja: sus carriles del Metroplús de un sentido. */
function abrirViejas(M, hechos) {
  let n = 0;
  for (const S of hechos) {
    for (const e of M.edges) {
      if (e.name !== 'Metroplús' || !e.oneway || !tocaSeparador(e.pts, S)) continue;
      const pts = abrir(e.pts, S).map(([x, z]) => [Math.round(x * 100) / 100, Math.round(z * 100) / 100]);
      pts[0] = e.pts[0];
      pts[pts.length - 1] = e.pts.at(-1);
      e.pts = pts;
      n++;
    }
  }
  return n;
}

/** Las franjas ya pegadas de `M` (el mapa de antes guardaba una sola, la oriental, en `franja`). */
export function franjasDe(M) {
  if (M.franjas) return M.franjas;
  if (!M.franja) return [];
  const { borde } = M.franja;
  return [{ nombre: 'oriente', lado: 'este', ...M.franja, antes: { minX: M.bounds.minX, maxX: borde, minZ: M.bounds.minZ, maxZ: M.bounds.maxZ } }];
}

/** Polígono recortado al lado `f(x, z) >= 0` (f lineal: Sutherland-Hodgman). */
function recortar(poly, f) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const fa = f(a[0], a[1]);
    const fb = f(b[0], b[1]);
    if (fa >= 0) out.push(a);
    if (fa >= 0 !== fb >= 0) {
      const t = fa / (fa - fb);
      out.push([Math.round((a[0] + (b[0] - a[0]) * t) * 100) / 100, Math.round((a[1] + (b[1] - a[1]) * t) * 100) / 100]);
    }
  }
  return out;
}
function areaPoly(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, z1] = p[i];
    const [x2, z2] = p[(i + 1) % p.length];
    a += x1 * z2 - x2 * z1;
  }
  return a / 2;
}
function centroide(p) {
  let cx = 0;
  let cz = 0;
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, z1] = p[i];
    const [x2, z2] = p[(i + 1) % p.length];
    const k = x1 * z2 - x2 * z1;
    a += k;
    cx += (x1 + x2) * k;
    cz += (z1 + z2) * k;
  }
  return [Math.round((cx / (3 * a)) * 10) / 10, Math.round((cz / (3 * a)) * 10) / 10];
}

/**
 * Une la franja `F`/**
 * Une la franja `F` (construida de `franja`, de FRANJAS) al mapa `M` (en
 * sitio), del lado `franja.lado`. Devuelve un resumen de lo agregado.
 */
export function pegar(M, F, franja) {
  const res = { nodos: 0, vias: 0, tramos: 0, manzanas: 0, edificios: 0, zonas: 0, senderos: 0, semaforos: 0, paraderos: 0, lugares: 0 };
  const este = franja.lado === 'este';
  const borde = este ? M.bounds.maxX : M.bounds.maxZ;
  /** Cuánto pasa (m) un punto del borde viejo hacia la franja. */
  const afuera = (x, z) => (este ? x : z) - borde;
  const franjas = franjasDe(M);
  delete M.franja;
  // Cuánto había antes: el juego genera primero la ciudad de siempre con esto (sim/cityLayout.js).
  const nueva = {
    nombre: franja.nombre,
    lado: franja.lado,
    borde,
    antes: { ...M.bounds },
    nodos: M.nodes.length,
    vias: M.edges.length,
    manzanas: M.blocks.length,
    edificios: M.buildings.length,
    zonas: M.areas.length,
    senderos: M.foot.length,
    semaforos: M.signals.length,
    paraderos: M.stops.length,
    lugares: M.places.length,
  };
  M.franjas = [...franjas, nueva];
  const nuevaZona = (x, z) => afuera(x, z) > 0;
  // ---------------------------------------------------------------- vías
  const viejas = M.edges.map((e) => ({ e, minX: Math.min(...e.pts.map((p) => p[0])) - 2, maxX: Math.max(...e.pts.map((p) => p[0])) + 2, minZ: Math.min(...e.pts.map((p) => p[1])) - 2, maxZ: Math.max(...e.pts.map((p) => p[1])) + 2 }));
  /** Vías viejas del mismo nombre que pasan por (x, z). */
  const cubren = (x, z, name) =>
    viejas.filter(({ e, minX, maxX, minZ, maxZ }) => {
      if (e.name !== name || x < minX || x > maxX || z < minZ || z > maxZ) return false;
      for (let i = 1; i < e.pts.length; i++) if (dist2Seg(x, z, e.pts[i - 1], e.pts[i]) <= CUBIERTO * CUBIERTO) return true;
      return false;
    });
  const cubierto = (x, z, name) => cubren(x, z, name).length > 0;
  const nodoViejo = (x, z) => {
    let best = -1;
    let bd = MISMO_NODO * MISMO_NODO;
    M.nodes.forEach((n, i) => {
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d <= bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  };
  const deNuevo = new Map(); // nodo de la franja -> nodo del mapa
  const nodo = (x, z, idFranja = null) => {
    if (idFranja !== null && deNuevo.has(idFranja)) return deNuevo.get(idFranja);
    let i = nodoViejo(x, z);
    if (i < 0) {
      i = M.nodes.length;
      M.nodes.push({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 });
      res.nodos++;
    }
    if (idFranja !== null) deNuevo.set(idFranja, i);
    return i;
  };
  /**
   * Unión de un tramo nuevo con lo viejo en el punto cubierto `p` (vecino: el
   * primer punto sin cubrir): el nodo viejo que está ahí o, si `p` cae a
   * mitad de una vía vieja, la punta de esa vía más cercana al tramo nuevo.
   */
  const union = (p, vecino, name) => {
    let i = nodoViejo(p[0], p[1]);
    if (i >= 0) {
      // Si desde ese nodo sale un muñón viejo del mismo nombre por donde va el
      // tramo nuevo, la unión es su otra punta (si no, las dos calzadas se pisan).
      for (let paso = 0; paso < 8; paso++) {
        const d0 = Math.hypot(M.nodes[i].x - vecino[0], M.nodes[i].z - vecino[1]);
        const sigue = M.edges.find((e) => {
          if (e.name !== name || (e.a !== i && e.b !== i)) return false;
          const k = e.a === i ? e.b : e.a;
          if (Math.hypot(M.nodes[k].x - vecino[0], M.nodes[k].z - vecino[1]) >= d0) return false;
          return e.pts.every(([x, z]) => dist2Seg(x, z, p, vecino) <= 2 * 2);
        });
        if (!sigue) break;
        i = sigue.a === i ? sigue.b : sigue.a;
      }
      return i;
    }
    let best = -1;
    let bd = Infinity;
    for (const { e } of cubren(p[0], p[1], name)) {
      for (const k of [e.a, e.b]) {
        const d = Math.hypot(M.nodes[k].x - vecino[0], M.nodes[k].z - vecino[1]);
        if (d < bd) {
          bd = d;
          best = k;
        }
      }
    }
    return best >= 0 ? best : nodo(p[0], p[1]);
  };
  for (const e of F.edges) {
    if (!e.pts.some(([x, z]) => nuevaZona(x, z))) continue;
    const cub = e.pts.map(([x, z]) => cubierto(x, z, e.name));
    if (cub.every(Boolean)) continue;
    // Tramos seguidos sin cubrir, con el punto cubierto de cada lado (la unión con lo viejo).
    let i = 0;
    let partes = 0;
    while (i < e.pts.length) {
      if (cub[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < e.pts.length && !cub[j + 1]) j++;
      const i0 = Math.max(0, i - 1);
      const j1 = Math.min(e.pts.length - 1, j + 1);
      const pts = e.pts.slice(i0, j1 + 1);
      if (pts.length >= 2) {
        // Puntas: el nodo de la franja (sin cubrir) o la unión con lo viejo (cubierta), con sus coordenadas.
        const a = cub[i0] ? union(pts[0], pts[1], e.name) : nodo(pts[0][0], pts[0][1], i0 === 0 ? e.a : null);
        const b = cub[j1] ? union(pts.at(-1), pts.at(-2), e.name) : nodo(pts.at(-1)[0], pts.at(-1)[1], j1 === e.pts.length - 1 ? e.b : null);
        pts[0] = [M.nodes[a].x, M.nodes[a].z];
        pts[pts.length - 1] = [M.nodes[b].x, M.nodes[b].z];
        if (a !== b) {
          M.edges.push({ ...e, a, b, pts });
          partes++;
        }
      }
      i = j + 1;
    }
    if (partes) {
      res.vias++;
      res.tramos += partes;
    }
  }
  // ------------------------------------------------------------ manzanas
  // Una manzana de la franja que ya estaba (su centro cae en una vieja o al
  // revés, o más de un tercio de sus esquinas adentro) se deja la vieja. Las
  // viejas del borde, cerradas a la fuerza por el recorte del mapa, toman la
  // forma de la de la franja (franja.reemplazos: el juego la cambia después de
  // generar lo de siempre); si la franja la parte en varias, las demás entran nuevas.
  const viejasM = M.blocks.map((b) => ({ b, c: b.c, max: Math.max(...b.curb.map(([x, z]) => afuera(x, z))) }));
  const delBorde = (o) => o.max > 20;
  const deManzana = new Map(); // id en la franja -> id en el mapa
  const grupos = new Map(); // manzana vieja del borde -> manzanas de la franja
  const nuevasM = [];
  for (const b of F.blocks) {
    if (!b.curb.some(([x, z]) => nuevaZona(x, z))) continue;
    // (También al revés: una manzana vieja con un tercio de su borde dentro de la nueva.)
    const cruza = viejasM.filter(
      (o) =>
        pointInPoly(b.c[0], b.c[1], o.b.curb) ||
        pointInPoly(o.c[0], o.c[1], b.curb) ||
        b.curb.filter(([x, z]) => pointInPoly(x, z, o.b.curb)).length > b.curb.length / 3 ||
        o.b.curb.filter(([x, z]) => pointInPoly(x, z, b.curb)).length > o.b.curb.length / 3,
    );
    const borde_ = cruza.find(delBorde);
    if (borde_) (grupos.get(borde_) ?? grupos.set(borde_, []).get(borde_)).push(b);
    else if (cruza.length) {
      const igual = cruza.find((o) => pointInPoly(b.c[0], b.c[1], o.b.curb) || pointInPoly(o.c[0], o.c[1], b.curb));
      if (igual) deManzana.set(b.id, igual.b.id);
    } else nuevasM.push(b);
  }
  // Manzana nueva que se mete en el mapa viejo por encima de sus calles (la
  // del río en la franja sur: OSM la cierra con vías que el mapa viejo dibuja
  // distinto): se recorta en el borde, o su andén quedaba sobre la calzada.
  const puntosViejos = [];
  for (const [ei, e] of M.edges.slice(0, nueva.vias).entries())
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1];
      const [bx, bz] = e.pts[i];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
      for (let k = 0; k <= n; k++) {
        const x = ax + ((bx - ax) * k) / n;
        const z = az + ((bz - az) * k) / n;
        if (afuera(x, z) < -1) puntosViejos.push([x, z, ei]);
      }
    }
  const viasViejas = M.edges.slice(0, nueva.vias);
  /** ¿La manzana `b` se mete en el mapa viejo (más de 10 m) por encima de alguna de sus calles? */
  const aBorde = (x, z, poly) => {
    let d = Infinity;
    for (let i = 0; i < poly.length; i++) d = Math.min(d, dist2Seg(x, z, poly[i], poly[(i + 1) % poly.length]));
    return Math.sqrt(d);
  };
  // (`propia`: la manzana vieja que `b` reemplaza; sus calles de adentro no cuentan.)
  // (`hasta`: solo cuentan las vías de antes de ese índice; las de las franjas
  // anteriores se pegaron con sus propias manzanas, que ya se solapan.)
  const pisaViejas = (b, propia = null, hasta = nueva.vias) => {
    if (Math.min(...b.curb.map(([x, z]) => afuera(x, z))) > -10) return false;
    let cruza = 0;
    for (const [x, z, ei] of puntosViejos) {
      if (ei >= hasta) continue;
      if (afuera(x, z) >= -10 || !pointInPoly(x, z, b.curb) || aBorde(x, z, b.curb) <= 2) continue;
      if (propia && pointInPoly(x, z, propia.curb) && aBorde(x, z, propia.curb) > 2) continue;
      if (++cruza >= 3) return true;
    }
    return false;
  };
  nueva.reemplazos = [];
  for (const [o, bs] of grupos) {
    // La nueva que más cubre lo que la vieja tiene de este lado del borde.
    const dentro = o.b.curb.filter(([x, z]) => afuera(x, z) < -2);
    const cubre = (b) => dentro.filter(([x, z]) => pointInPoly(x, z, b.curb)).length;
    bs.sort((p, q) => (franja.recortar ? cubre(q) - cubre(p) : 0) || q.area - p.area);
    const [r, ...otras] = bs;
    // (Con la forma que ya tiene: la de una franja anterior, si la reemplazó.)
    const ya = franjas.flatMap((f) => f.reemplazos ?? []).findLast((q) => q.id === o.b.id);
    const forma = ya ? { curb: ya.curb, ring: ya.ring, lot: ya.lot } : o.b;
    if (franja.recortar && !ya && pisaViejas(r, forma, franjas[0]?.vias ?? nueva.vias)) {
      // La que la reemplazaría pasa por encima de calles viejas: la vieja se
      // queda con su lado del borde y las de la franja entran recortadas.
      // (Si ya la reemplazó una franja anterior, no: esa forma ya pasa del borde.)
      const corta = (poly) => recortar(poly, (x, z) => -afuera(x, z));
      const curb = corta(forma.curb);
      nueva.reemplazos.push({ id: o.b.id, c: centroide(curb), area: Math.round(Math.abs(areaPoly(curb))), curb, ring: forma.ring.map(corta).filter((q) => q.length >= 3), lot: forma.lot.map(corta).filter((q) => q.length >= 3) });
      nuevasM.push(...bs);
      res.conservadas = (res.conservadas ?? 0) + 1;
      continue;
    }
    deManzana.set(r.id, o.b.id);
    nueva.reemplazos.push({ id: o.b.id, c: r.c, area: r.area, curb: r.curb, ring: r.ring, lot: r.lot });
    nuevasM.push(...otras);
  }
  for (const b of franja.recortar ? nuevasM : []) {
    if (!pisaViejas(b)) continue;
    const corta = (poly) => recortar(poly, afuera);
    const curb = corta(b.curb);
    b.curb = curb;
    b.ring = b.ring.map(corta).filter((q) => q.length >= 3 && Math.abs(areaPoly(q)) > 12);
    b.lot = b.lot.map(corta).filter((q) => q.length >= 3 && Math.abs(areaPoly(q)) > 20);
    b.area = Math.round(Math.abs(areaPoly(curb)));
    b.c = centroide(curb);
    res.recortadas = (res.recortadas ?? 0) + 1;
  }
  for (const b of nuevasM) {
    if (b.curb.length < 3 || !b.ring.length || !b.lot.length) continue;
    const id = M.blocks.length;
    deManzana.set(b.id, id);
    M.blocks.push({ ...b, id });
    res.manzanas++;
  }
  res.reemplazos = nueva.reemplazos.length;
  // ----------------------------------------------------------- edificios
  const viejosE = M.buildings.filter((o) => afuera(o.r[0][0], o.r[0][1]) > -10);
  const B = { ...M.bounds, [este ? 'maxX' : 'maxZ']: este ? F.bounds.maxX : F.bounds.maxZ };
  for (const o of F.buildings) {
    const [x, z] = [o.r[0][0], o.r[0][1]];
    if (!nuevaZona(x, z)) continue;
    if (o.r.some(([px, pz]) => pz < B.minZ || pz > B.maxZ || px < B.minX || px > B.maxX)) continue; // (se sale del mapa)
    if (viejosE.some((v) => Math.hypot(v.r[0][0] - x, v.r[0][1] - z) < 2)) continue;
    if (!deManzana.has(o.b)) continue; // (su manzana no entró)
    M.buildings.push({ ...o, b: deManzana.get(o.b) });
    res.edificios++;
  }
  // ------------------------------------------------- zonas y puntuales
  for (const a of F.areas) {
    if (!nuevaZona(a.c[0], a.c[1])) continue;
    // (la que ya estaba, recortada en el borde)
    if (M.areas.some((o) => o.kind === a.kind && (o.name ?? '') === (a.name ?? '') && (Math.hypot(o.c[0] - a.c[0], o.c[1] - a.c[1]) < 2 || (a.name && pointInPoly(o.c[0], o.c[1], a.poly ?? a.pts ?? []))))) continue;
    M.areas.push({ ...a, block: deManzana.get(a.block) ?? -1 });
    res.zonas++;
  }
  for (const f of F.foot) {
    if (!f.pts.some(([x, z]) => nuevaZona(x, z))) continue;
    if (M.foot.some((g) => g.pts.length === f.pts.length && g.pts.every((p, k) => Math.hypot(p[0] - f.pts[k][0], p[1] - f.pts[k][1]) < 0.5))) continue;
    M.foot.push(f);
    res.senderos++;
  }
  for (const s of F.signals) if (nuevaZona(s[0], s[1])) (M.signals.push(s), res.semaforos++);
  for (const s of F.stops) if (nuevaZona(s.x, s.z)) (M.stops.push(s), res.paraderos++);
  for (const p of F.places) if (nuevaZona(p.x, p.z) && !M.places.some((q) => q.osm === p.osm)) (M.places.push(p), res.lugares++);
  // -------------------------------------------------------------- borde
  M.bounds = B;
  M.region = este ? { ...M.region, east: franja.region.east } : { ...M.region, south: franja.region.south };
  return res;
}

// ------------------------------------------------------------------ terreno
/** Margen (m) de la rejilla de alturas alrededor del mapa (como construir.mjs). */
const MARGEN_TERRENO = 400;
/** Banda (m) junto al borde viejo de la rejilla donde se pasa de lo viejo a lo nuevo. */
const COSTURA = [50, 150];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Amplía la rejilla de alturas para que cubra el mapa más su margen: el
 * terreno se funde con el valle en los últimos 180 m de la rejilla (terrain.js
 * naturalHeight) y la franja sur caía ahí (calles de Manrique al 60 %).
 * Pide el SRTM de 30 m (OpenTopoData, como descargar.mjs; caché en
 * .cache/mapa-sur/srtm.json), lo muestrea y suaviza igual que construir.mjs y
 * conserva tal cual las celdas viejas que no tocan el borde de antes (el mapa
 * viejo no cambia); en la costura pasa de lo viejo a lo nuevo.
 */
async function ampliarTerreno(M) {
  const T = M.terrain;
  const B = M.bounds;
  const x1 = B.maxX + MARGEN_TERRENO;
  const z1 = B.maxZ + MARGEN_TERRENO;
  const GX1 = T.x0 + (T.nx - 1) * T.step;
  const GZ1 = T.z0 + (T.nz - 1) * T.step;
  if (GX1 >= x1 && GZ1 >= z1) return false;
  const step = T.step;
  const nx = Math.max(T.nx, Math.ceil((x1 - T.x0) / step) + 1);
  const nz = Math.max(T.nz, Math.ceil((z1 - T.z0) / step) + 1);
  // SRTM de 30 m sobre toda la rejilla nueva (con un poco de margen).
  const [north, west] = unproject(T.x0 - 60, T.z0 - 60);
  const [south, east] = unproject(T.x0 + (nx - 1) * step + 60, T.z0 + (nz - 1) * step + 60);
  const paso = 0.00027;
  const lats = [];
  const lons = [];
  for (let la = south; la <= north + 1e-9; la += paso) lats.push(+la.toFixed(6));
  for (let lo = west; lo <= east + 1e-9; lo += paso) lons.push(+lo.toFixed(6));
  const cache = path.join(ROOT, '.cache/mapa-sur/srtm.json');
  fs.mkdirSync(path.dirname(cache), { recursive: true });
  let s = fs.existsSync(cache) ? JSON.parse(fs.readFileSync(cache, 'utf8')) : null;
  if (!s || s.lats.length !== lats.length || s.lons.length !== lons.length) s = { lats, lons, h: new Array(lats.length * lons.length).fill(null) };
  const pts = [];
  for (const la of s.lats) for (const lo of s.lons) pts.push([la, lo]);
  for (let i = 0; i < pts.length; i += 100) {
    if (s.h.slice(i, i + 100).every((v) => v !== null)) continue;
    const locs = pts.slice(i, i + 100).map(([la, lo]) => `${la},${lo}`).join('|');
    for (let intento = 0; intento < 8; intento++) {
      try {
        const r = await fetch(`https://api.opentopodata.org/v1/srtm30m?locations=${locs}`, { headers: { 'User-Agent': 'MedellinAranjuezGame/0.2 (juego de mundo abierto; construccion de mapa)' } });
        if (r.ok) {
          (await r.json()).results.forEach((res, k) => (s.h[i + k] = res.elevation));
          break;
        }
        console.log(`  SRTM ${r.status}, reintento`);
      } catch (e) {
        console.log('  SRTM error', e.message);
      }
      await sleep(3000 * (intento + 1));
    }
    fs.writeFileSync(cache, JSON.stringify(s));
    process.stdout.write(`
SRTM ${Math.min(pts.length, i + 100)}/${pts.length}`);
    await sleep(1100);
  }
  if (s.h.some((v) => v === null)) throw new Error('SRTM incompleto: vuelva a correr extender.mjs');
  // Muestreo bilineal y suavizado gaussiano (lo mismo que construir.mjs buildTerrain).
  const nLat = s.lats.length;
  const nLon = s.lons.length;
  const [a0x, a0z] = project(s.lats[0], s.lons[0]);
  const [a1x, a1z] = project(s.lats[nLat - 1], s.lons[nLon - 1]);
  const muestra = (x, z) => {
    const u = ((x - a0x) / (a1x - a0x)) * (nLon - 1);
    const v = ((z - a0z) / (a1z - a0z)) * (nLat - 1);
    const i = Math.max(0, Math.min(nLon - 2, Math.floor(u)));
    const j = Math.max(0, Math.min(nLat - 2, Math.floor(v)));
    const fu = Math.max(0, Math.min(1, u - i));
    const fv = Math.max(0, Math.min(1, v - j));
    const h = (jj, ii) => s.h[jj * nLon + ii];
    return (h(j, i) * (1 - fu) + h(j, i + 1) * fu) * (1 - fv) + (h(j + 1, i) * (1 - fu) + h(j + 1, i + 1) * fu) * fv;
  };
  let hs = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) hs[j * nx + i] = muestra(T.x0 + i * step, T.z0 + j * step);
  const sigma = 2.4;
  const rad = Math.ceil(sigma * 3);
  const ker = [];
  for (let k = -rad; k <= rad; k++) ker.push(Math.exp(-(k * k) / (2 * sigma * sigma)));
  const ks = ker.reduce((a, b) => a + b, 0);
  const blur = (src, horiz) => {
    const dst = new Float32Array(src.length);
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        let acc = 0;
        for (let k = -rad; k <= rad; k++) {
          const ii = horiz ? Math.max(0, Math.min(nx - 1, i + k)) : i;
          const jj = horiz ? j : Math.max(0, Math.min(nz - 1, j + k));
          acc += src[jj * nx + ii] * ker[k + rad];
        }
        dst[j * nx + i] = acc / ks;
      }
    return dst;
  };
  hs = blur(blur(hs, true), false);
  // Desfase entre lo viejo y lo nuevo (otra rejilla de SRTM): se mide adentro y se corrige.
  let dif = 0;
  let n = 0;
  for (let j = 0; j < T.nz; j++)
    for (let i = 0; i < T.nx; i++) {
      const d = Math.min(GX1 - (T.x0 + i * step), GZ1 - (T.z0 + j * step), T.x0 + i * step - T.x0, T.z0 + j * step - T.z0);
      if (d < COSTURA[1]) continue;
      dif += T.dm[j * T.nx + i] / 10 - hs[j * nx + i];
      n++;
    }
  dif /= n;
  let err = 0;
  const dm = new Array(nx * nz);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = T.x0 + i * step;
      const z = T.z0 + j * step;
      const nuevo = hs[j * nx + i] + dif;
      let h = nuevo;
      if (i < T.nx && j < T.nz) {
        const viejo = T.dm[j * T.nx + i] / 10;
        const d = Math.min(GX1 - x, GZ1 - z);
        const t = Math.max(0, Math.min(1, (d - COSTURA[0]) / (COSTURA[1] - COSTURA[0])));
        const w = t * t * (3 - 2 * t);
        h = viejo * w + nuevo * (1 - w);
        if (w === 1) err = Math.max(err, Math.abs(viejo - nuevo));
      }
      dm[j * nx + i] = Math.round(h * 10);
    }
  // (Las celdas viejas lejos de la costura quedan con su valor exacto.)
  for (let j = 0; j < T.nz; j++)
    for (let i = 0; i < T.nx; i++) {
      const d = Math.min(GX1 - (T.x0 + i * step), GZ1 - (T.z0 + j * step));
      if (d >= COSTURA[1]) dm[j * nx + i] = T.dm[j * T.nx + i];
    }
  console.log(`
terreno: ${T.nx}×${T.nz} → ${nx}×${nz} (desfase ${dif.toFixed(2)} m, diferencia máx. adentro ${err.toFixed(1)} m)`);
  M.terrain = { x0: T.x0, z0: T.z0, step, nx, nz, dm };
  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'))) {
  const M = JSON.parse(fs.readFileSync(MAPA, 'utf8'));
  let cambio = false;
  for (const franja of FRANJAS) {
    if (franjasDe(M).some((f) => f.nombre === franja.nombre)) {
      console.log(`El mapa ya tiene la franja ${franja.nombre}.`);
      continue;
    }
    const antes = { ...M.bounds };
    const { F, hechos } = construirFranja(franja);
    if (hechos.length) console.log(`separadores: ${hechos.length} abiertos, ${abrirViejas(M, hechos)} vías del mapa de antes`);
    const res = pegar(M, F, franja);
    console.log(`franja ${franja.nombre}: ${JSON.stringify(antes)} → ${JSON.stringify(M.bounds)}:`, JSON.stringify(res));
    cambio = true;
  }
  if (await ampliarTerreno(M)) cambio = true;
  if (cambio) fs.writeFileSync(MAPA, JSON.stringify(M));
}
