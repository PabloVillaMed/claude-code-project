// Franja oriental del mapa: la Carrera 45 (Manrique) con el carril del
// Metroplús, la estación Berlín y Las Esmeraldas. El mapa llegaba hasta
// x = 979 (lon −75,5535) y el carril seguía de largo; aquí se corre el borde
// hasta lon −75,5520 (x ≈ 1145) sin rehacer lo que ya existe.
//
//  1. Descarga (con caché en .cache/mapa-oriente/) OpenStreetMap de la franja,
//     con el mismo descargar.mjs y la misma consulta (MAPA_REGION).
//  2. La construye con el mismo construir.mjs y el mismo origen de
//     coordenadas (scripts/mapa/region.mjs), sin terreno: la rejilla de
//     alturas de src/data/mapa.json ya cubre hasta x ≈ 1380.
//  3. Pega a src/data/mapa.json lo que queda al oriente del borde viejo,
//     sin mover nada de lo que hay: nodos, vías, manzanas y edificios se
//     agregan al final (los índices de siempre no cambian). De una vía que
//     ya estaba recortada en el borde solo se agrega lo que faltaba, unido a
//     su punta vieja.
//
// Datos © colaboradores de OpenStreetMap (ODbL), como el resto del mapa.
// Uso: node scripts/mapa/extender.mjs   (idempotente: si el mapa ya llega al
// nuevo borde, no hace nada). Después de reconstruir el mapa con
// descargar.mjs y construir.mjs, que siguen llegando al borde viejo, se corre otra vez.
//
// En mapa.json queda `franja`: cuánto había de cada lista antes de pegar y
// las manzanas viejas del borde que cambian de forma (`reemplazos`). El juego
// genera primero la ciudad de siempre con eso (sim/terrain.js mapaViejo) y
// después la franja (sim/cityLayout.js agregarFranja).

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '../..');
const MAPA = path.join(ROOT, 'src/data/mapa.json');
const CACHE = path.join(ROOT, '.cache/mapa-oriente');
const FRANJA_JSON = path.join(CACHE, 'mapa.json');

/** La franja que se descarga y construye (WGS84): del parque hacia el oriente, todo el alto del mapa. */
export const FRANJA = { south: 6.2742, north: 6.2882, west: -75.5545, east: -75.552 };
/** Distancia (m) a la que un punto nuevo ya está en una vía vieja del mismo nombre. */
const CUBIERTO = 1.0;
/** Distancia (m) a la que un nodo nuevo es el mismo nodo viejo. */
const MISMO_NODO = 1.5;

function construirFranja() {
  const env = { ...process.env, MAPA_REGION: JSON.stringify(FRANJA), MAPA_CACHE: CACHE, MAPA_SIN_TERRENO: '1', MAPA_OUT: FRANJA_JSON };
  fs.mkdirSync(CACHE, { recursive: true });
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/mapa/descargar.mjs')], { env, stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/mapa/construir.mjs')], { env, stdio: 'inherit' });
  return JSON.parse(fs.readFileSync(FRANJA_JSON, 'utf8'));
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
 * Une la franja `F` al mapa `M` (en sitio). `borde`: x del borde viejo.
 * Devuelve un resumen de lo agregado.
 */
export function pegar(M, F, borde) {
  const res = { nodos: 0, vias: 0, tramos: 0, manzanas: 0, edificios: 0, zonas: 0, senderos: 0, semaforos: 0, paraderos: 0, lugares: 0 };
  // Cuánto había antes: el juego genera primero la ciudad de siempre con esto (sim/cityLayout.js).
  M.franja = {
    borde,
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
  const nuevaZona = (x) => x > borde;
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
    const i = nodoViejo(p[0], p[1]);
    if (i >= 0) return i;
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
    if (!e.pts.some(([x]) => nuevaZona(x))) continue;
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
  const viejasM = M.blocks.map((b) => ({ b, c: b.c, maxX: Math.max(...b.curb.map((p) => p[0])) }));
  const delBorde = (o) => o.maxX > borde + 20;
  const deManzana = new Map(); // id en la franja -> id en el mapa
  const grupos = new Map(); // manzana vieja del borde -> manzanas de la franja
  const nuevasM = [];
  for (const b of F.blocks) {
    if (!b.curb.some(([x]) => nuevaZona(x))) continue;
    const cruza = viejasM.filter((o) => pointInPoly(b.c[0], b.c[1], o.b.curb) || pointInPoly(o.c[0], o.c[1], b.curb) || b.curb.filter(([x, z]) => pointInPoly(x, z, o.b.curb)).length > b.curb.length / 3);
    const borde_ = cruza.find(delBorde);
    if (borde_) (grupos.get(borde_) ?? grupos.set(borde_, []).get(borde_)).push(b);
    else if (cruza.length) {
      const igual = cruza.find((o) => pointInPoly(b.c[0], b.c[1], o.b.curb) || pointInPoly(o.c[0], o.c[1], b.curb));
      if (igual) deManzana.set(b.id, igual.b.id);
    } else nuevasM.push(b);
  }
  M.franja.reemplazos = [];
  for (const [o, bs] of grupos) {
    bs.sort((p, q) => q.area - p.area);
    const [r, ...otras] = bs;
    deManzana.set(r.id, o.b.id);
    M.franja.reemplazos.push({ id: o.b.id, c: r.c, area: r.area, curb: r.curb, ring: r.ring, lot: r.lot });
    nuevasM.push(...otras);
  }
  for (const b of nuevasM) {
    const id = M.blocks.length;
    deManzana.set(b.id, id);
    M.blocks.push({ ...b, id });
    res.manzanas++;
  }
  res.reemplazos = M.franja.reemplazos.length;
  // ----------------------------------------------------------- edificios
  const viejosE = M.buildings.filter((o) => o.r[0][0] > borde - 10);
  for (const o of F.buildings) {
    const [x, z] = [o.r[0][0], o.r[0][1]];
    if (!nuevaZona(x)) continue;
    if (o.r.some(([px, pz]) => pz < F.bounds.minZ || pz > F.bounds.maxZ || px > F.bounds.maxX)) continue; // (se sale del mapa)
    if (viejosE.some((v) => Math.hypot(v.r[0][0] - x, v.r[0][1] - z) < 2)) continue;
    if (!deManzana.has(o.b)) continue; // (su manzana no entró)
    M.buildings.push({ ...o, b: deManzana.get(o.b) });
    res.edificios++;
  }
  // ------------------------------------------------- zonas y puntuales
  for (const a of F.areas) {
    if (!nuevaZona(a.c[0])) continue;
    M.areas.push({ ...a, block: deManzana.get(a.block) ?? -1 });
    res.zonas++;
  }
  for (const f of F.foot) {
    if (!f.pts.some(([x]) => nuevaZona(x))) continue;
    if (M.foot.some((g) => g.pts.length === f.pts.length && g.pts.every((p, k) => Math.hypot(p[0] - f.pts[k][0], p[1] - f.pts[k][1]) < 0.5))) continue;
    M.foot.push(f);
    res.senderos++;
  }
  for (const s of F.signals) if (nuevaZona(s[0])) (M.signals.push(s), res.semaforos++);
  for (const s of F.stops) if (nuevaZona(s.x)) (M.stops.push(s), res.paraderos++);
  for (const p of F.places) if (nuevaZona(p.x) && !M.places.some((q) => q.osm === p.osm)) (M.places.push(p), res.lugares++);
  // -------------------------------------------------------------- borde
  M.bounds = { ...M.bounds, maxX: F.bounds.maxX };
  M.region = { ...M.region, east: FRANJA.east };
  return res;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'))) {
  const M = JSON.parse(fs.readFileSync(MAPA, 'utf8'));
  if (M.region.east >= FRANJA.east) {
    console.log('El mapa ya llega a la franja oriental: nada que hacer.');
  } else {
    const F = fs.existsSync(FRANJA_JSON) ? JSON.parse(fs.readFileSync(FRANJA_JSON, 'utf8')) : construirFranja();
    const borde = M.bounds.maxX;
    const res = pegar(M, F, borde);
    fs.writeFileSync(MAPA, JSON.stringify(M));
    console.log(`borde ${borde} → ${M.bounds.maxX}:`, JSON.stringify(res));
  }
}
