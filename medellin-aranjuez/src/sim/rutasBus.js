// Rutas de bus del barrio y el Metroplús: cada ruta es un circuito por la red
// vial (ida y vuelta por puntos del mapa) que sus buses recorren sin fin,
// con el letrero de la ruta adelante y los colores de la empresa. Paran en
// los paraderos que les quedan a la derecha (el Metroplús, en sus estaciones).
//
// Las empresas son inventadas; los destinos del letrero son barrios y lugares
// reales del sector (como se leen en los buses de Medellín).

import { crearRemolque } from './articulado.js';
import { edgeProgress, lanePoint, linkAllowed } from './roadNav.js';
import { dist2D, forwardX, forwardZ } from './math.js';

/** Empresas (inventadas): nombre del costado y [color de la pintura, color de la franja]. */
export const EMPRESAS = {
  flotaAranjuez: { nombre: 'Flota Aranjuez', colores: [0x1d4e89, 0xf7c600] },
  laLadera: { nombre: 'Transportes La Ladera', colores: [0xb3201f, 0xf2f2ee] },
  nororiental: { nombre: 'Expreso Nororiental', colores: [0xe07b10, 0x1b1b1b] },
  carabobo: { nombre: 'Rápido Carabobo', colores: [0x5b2a86, 0xf7c600] },
  metroplus: { nombre: 'Metroplús', colores: [0x5da832, 0xf2f2ee] },
};

/**
 * Rutas: `via` son puntos del mapa (x, z) que el circuito toca en orden y
 * cierra volviendo al primero; `variante` el bus (sim/vehicleVariants.js);
 * `peso` cuánto sale en el tráfico frente a las demás.
 */
export const RUTAS = [
  { id: 'aranjuez-caribe', numero: '072', empresa: 'flotaAranjuez', variante: 'bus_urbano', letrero: 'ARANJUEZ - CARIBE', via: [[662, -434], [400, -245], [-91, -195], [-717, 310]], peso: 3 },
  { id: 'campovaldes-centro', numero: '041', empresa: 'laLadera', variante: 'buseta', letrero: 'CAMPO VALDÉS - CENTRO', via: [[704, 651], [416, 696], [198, 102], [-127, 155]], peso: 2 },
  { id: 'moravia-palermo', numero: '058', empresa: 'nororiental', variante: 'bus_urbano', letrero: 'MORAVIA - PALERMO', via: [[-573, 409], [-246, 559], [-322, 706], [-666, 210]], peso: 2 },
  { id: 'berlin-cayetano', numero: '063', empresa: 'carabobo', variante: 'buseta', letrero: 'BERLÍN - SAN CAYETANO', via: [[52, -115], [-53, -255], [6, -339], [-86, -554]], peso: 2 },
  // El Metroplús: por su carril exclusivo (la vía "Metroplús" de OSM), del
  // lazo de la estación del parque al oriente por la Calle 93 y por la
  // Carrera 45 hacia el sur: Berlín, Las Esmeraldas y Manrique. El carril
  // sigue de largo fuera del mapa: en su punta (`retorno`) el articulado sale
  // de la ciudad y vuelve a entrar subiendo (retornoRuta), sin vueltas por
  // las esquinas del barrio, que no da.
  { id: 'metroplus', numero: 'L1', empresa: 'metroplus', variante: 'metroplus', letrero: 'METROPLÚS · PARQUE ARANJUEZ', via: [[630, -443], [892, 1023]], retorno: [892, 1023], peso: 0, estaciones: true },
];
export const RUTA = Object.fromEntries(RUTAS.map((r) => [r.id, r]));

/** Ajustables del recorrido y de las paradas. */
export const BUS = {
  /** Velocidad de crucero (m/s) del bus y del Metroplús. */
  crucero: 9,
  cruceroMetroplus: 10,
  /** Ancho mínimo (m) de una vía para entrar sin castigo; las más angostas cuestan `angosta` veces su largo. */
  anchoBueno: 7.5,
  angosta: 2.5,
  muyAngosta: 6,
  /** Con el Metroplús, cuántas veces cuesta más una calle de barrio que una troncal. */
  barrio: 4,
  /** Castigo (m de vía) de una esquina de 35° a 70° (las de 70° a 140° cuestan el triple; una vuelta en U, 12 veces). */
  giro: 30,
  /** Ventana donde se busca la siguiente parada: de `desde` a `hasta` m adelante, hasta `lado` m a la derecha. */
  desde: 3,
  hasta: 30,
  lado: 9,
  /** Segundos parado en cada paradero (mínimo y de más al azar). */
  espera: [6, 6],
  /** Cada cuántos m de recorrido hay una parada a mano alzada (en mitad de una cuadra de al menos `cuadra` m). */
  cada: 280,
  cuadra: 50,
  /** Metros que tiene que alejarse de un paradero antes de volver a parar en él. */
  olvido: 40,
};

/** Clases de vía troncales (por donde prefiere ir el Metroplús). */
/** Nombre de las vías del carril exclusivo del Metroplús (OSM). */
export const CARRIL = 'Metroplús';
const TRONCAL = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);

/**
 * Costo de pasar por una arista (vías angostas, calles ciegas y servicio
 * castigados; con `troncal`, también las calles de barrio).
 */
function costo(graph, e, core, a, b, troncal = false) {
  // El carril exclusivo: el Metroplús lo prefiere y los demás buses no lo usan.
  if (e.name === CARRIL) return e.length * (troncal ? 0.4 : 50) * (core.has(a) && core.has(b) ? 1 : 20);
  const w = e.width ?? 6;
  let k = w >= BUS.anchoBueno ? 1 : w >= 6 ? BUS.angosta : BUS.muyAngosta;
  if (e.cls === 'service') k *= 8;
  if (troncal && !TRONCAL.has(e.cls)) k *= BUS.barrio;
  if (!core.has(a) || !core.has(b)) k *= 20;
  return e.length * k;
}

/**
 * Castigo (m) por el giro de a→b→c: los buses evitan las esquinas cerradas
 * y las vueltas en U (el articulado no las da nunca: `troncal`).
 */
function costoGiro(graph, a, b, c, troncal = false) {
  if (a < 0) return 0;
  const A = graph.nodes[a];
  const B = graph.nodes[b];
  const C = graph.nodes[c];
  let d = Math.atan2(C.x - B.x, C.z - B.z) - Math.atan2(B.x - A.x, B.z - A.z);
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  const g = Math.abs(d);
  if (g >= 2.4 && troncal) return 1e6;
  return g < 0.6 ? 0 : g < 1.2 ? BUS.giro : g < 2.4 ? BUS.giro * 3 : BUS.giro * 12;
}

/**
 * Nodo del núcleo de la red más cercano a (x, z), mejor si toca una vía
 * ancha (o, con `carril`, el carril del Metroplús).
 */
export function nodoDeParada(graph, x, z, carril = false) {
  let best = null;
  let bd = Infinity;
  for (const n of graph.active) {
    if (!graph.core.has(n.id)) continue;
    const ancho = Math.max(...n.links.map((l) => graph.edges[l.edge].width ?? 0));
    const enCarril = carril && n.links.some((l) => graph.edges[l.edge].name === CARRIL);
    const d = Math.hypot(n.x - x, n.z - z) + (enCarril || ancho >= BUS.anchoBueno ? 0 : ancho >= 6 ? 25 : 80);
    if (d < bd) {
      bd = d;
      best = n.id;
    }
  }
  return best;
}

/**
 * Dijkstra con montículo binario y el costo de los buses, sobre los pares
 * (nodo anterior, nodo) para poder cobrar los giros. Respeta el sentido de
 * las vías; si así no hay camino, permite la contravía con castigo (como
 * RoadGraph.route), para no dejar una ruta sin circuito. `antes` es el nodo
 * de donde viene el bus al llegar a `from` (para el primer giro).
 */
export function caminoBus(graph, from, to, estricto = true, usadas = null, troncal = false, antes = -1, retornos = null) {
  const dist = new Map();
  const prev = new Map();
  const n = graph.nodes.length;
  const key = (p, id) => (p + 1) * n + id;
  const heap = [];
  const push = (d, k) => {
    heap.push([d, k]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  const k0 = key(antes, from);
  dist.set(k0, 0);
  push(0, k0);
  let fin = -1;
  while (heap.length) {
    const [d, k] = pop();
    if (d > dist.get(k)) continue;
    const id = k % n;
    const p = Math.floor(k / n) - 1;
    if (id === to) {
      fin = k;
      break;
    }
    for (const l of graph.nodes[id].links) {
      const e = graph.edges[l.edge];
      if (e.active === false) continue;
      const ok = linkAllowed(graph, l);
      if (estricto && !ok) continue;
      // (En un retorno, la vuelta en U no cuesta: ahí el bus sale del mapa y vuelve.)
      const giro = retornos?.has(id) && l.node === p ? 0 : costoGiro(graph, p, id, l.node, troncal);
      const nd = d + costo(graph, e, graph.core, id, l.node, troncal) * (ok ? 1 : 8) * (usadas?.has(l.edge) ? 3 : 1) + giro;
      const nk = key(id, l.node);
      if (nd < (dist.get(nk) ?? Infinity)) {
        dist.set(nk, nd);
        prev.set(nk, k);
        push(nd, nk);
      }
    }
  }
  if (fin < 0) return estricto ? caminoBus(graph, from, to, false, usadas, troncal, antes, retornos) : null;
  const path = [];
  for (let k = fin; k !== k0; k = prev.get(k)) path.unshift(k % n);
  path.unshift(from);
  return path;
}

/**
 * Circuito de nodos de una ruta (cerrado: el último es el primero) o null si
 * algún tramo no tiene camino. Se calcula una vez por ruta y se guarda.
 */
export function circuitoRuta(graph, ruta) {
  graph._rutas ??= new Map();
  if (graph._rutas.has(ruta.id)) return graph._rutas.get(ruta.id);
  const puntos = ruta.via.map(([x, z]) => nodoDeParada(graph, x, z, !!ruta.estaciones));
  const retornos = ruta.retorno ? new Set([nodoRetorno(graph, ruta)]) : null;
  let path = [puntos[0]];
  const usadas = new Set();
  for (let i = 0; i < puntos.length; i++) {
    const a = puntos[i];
    const b = puntos[(i + 1) % puntos.length];
    if (a === b) continue;
    // Las calles ya recorridas cuestan más: de vuelta por otra calle, como las rutas de verdad.
    const tramo = caminoBus(graph, a, b, true, usadas, !!ruta.estaciones, path.length > 1 ? path[path.length - 2] : -1, retornos);
    if (!tramo) {
      path = null;
      break;
    }
    for (let k = 1; k < tramo.length; k++) usadas.add(graph.link(tramo[k - 1], tramo[k]).edge);
    path.push(...tramo.slice(1));
  }
  // Sin vueltas en U al fondo de una calle angosta (ir y volver por el mismo
  // tramo): se recorta ese pico. En las avenidas sí se da la vuelta (el
  // Metroplús va y vuelve por su corredor).
  if (path) {
    for (let i = 2; i < path.length - 2; i++) {
      if (path[i - 1] !== path[i + 1] || retornos?.has(path[i])) continue;
      const l = graph.link(path[i - 1], path[i]);
      if ((graph.edges[l.edge].width ?? 0) >= BUS.anchoBueno) continue;
      path.splice(i, 2);
    }
  }
  graph._rutas.set(ruta.id, path);
  return path;
}

/**
 * Nodo del retorno de una ruta (`ruta.retorno`): la punta ciega del carril
 * más cercana a ese punto, o -1.
 */
export function nodoRetorno(graph, ruta) {
  if (!ruta.retorno) return -1;
  const [x, z] = ruta.retorno;
  let best = -1;
  let bd = 30;
  for (const n of graph.active) {
    if (n.links.length !== 1) continue;
    const d = Math.hypot(n.x - x, n.z - z);
    if (d < bd) {
      bd = d;
      best = n.id;
    }
  }
  return best;
}

/** Metros antes de la punta del carril donde el articulado espera para dar el retorno, y a cuántos de ella reaparece. */
export const RETORNO_ANTES = 9;
const RETORNO_DENTRO = 14;

/**
 * El retorno al final del carril (la ruta sigue fuera del mapa): si el bus
 * `s` (con `agent` sobre el circuito) llegó a la punta, con `puede` lo pasa
 * al carril de vuelta, en la misma punta y mirando hacia adentro (true); sin
 * `puede` (alguien lo está viendo) se queda esperando ahí. Devuelve 'salto',
 * 'espera' o null (no está en el retorno).
 */
export function retornoRuta(graph, ruta, agent, s, puede) {
  if (!ruta?.retorno || !agent?.path) return null;
  const R = nodoRetorno(graph, ruta);
  if (R < 0 || agent.to !== R) return null;
  const { s: prog, len } = edgeProgress(graph, agent.from, agent.to, s.x, s.z);
  if (len - prog > RETORNO_ANTES + 1) return null;
  if (!puede) return 'espera';
  // agent.pi: índice de `to` o, si ya eligió, del siguiente (roadNav.js chooseNext).
  const path = agent.path;
  const i = path[agent.pi] === R ? agent.pi : path[agent.pi - 1] === R ? agent.pi - 1 : path.indexOf(R);
  const pi = i + 1 < path.length ? i + 1 : 1;
  const sig = path[pi];
  if (i < 0 || !graph.link(R, sig)) return null;
  // (Con el remolque detrás dentro de la calzada: la trompa a ~14 m de la punta.)
  const p = lanePoint(graph, R, sig, Math.min(0.5, RETORNO_DENTRO / Math.max(1, lanePoint(graph, R, sig, 0).len)));
  s.x = p.x;
  s.z = p.z;
  s.heading = p.yaw;
  s.vx = 0;
  s.vz = 0;
  s.forwardSpeed = 0;
  s.lateralSpeed = 0;
  s.yawRate = 0;
  if (s.remolque) s.remolque = crearRemolque(s, s.remolque.cfg);
  Object.assign(agent, { from: R, to: sig, next: null, pi, reverseTimer: 0, stuckCount: 0, uTurned: false });
  return 'salto';
}

/** Largo (m) de un circuito. */
export function largoCircuito(graph, path) {
  let l = 0;
  for (let i = 1; i < path.length; i++) l += dist2D(graph.nodes[path[i - 1]].x, graph.nodes[path[i - 1]].z, graph.nodes[path[i]].x, graph.nodes[path[i]].z);
  return l;
}

/** Ruta al azar según los pesos (`rand` en [0, 1)). */
export function rutaAlAzar(rand) {
  const total = RUTAS.reduce((a, r) => a + r.peso, 0);
  let t = rand() * total;
  for (const r of RUTAS) if ((t -= r.peso) < 0) return r;
  return RUTAS[0];
}

/** Paradas de cada clase de bus: los paraderos de la ciudad (los buses) o las estaciones del Metroplús. */
export function paradasDe(city, metroplus) {
  const tipo = metroplus ? 'estacionMetroplus' : 'busStop';
  return city.props.filter((p) => p.type === tipo).map((p) => ({ x: p.x, z: p.z }));
}

/**
 * Paradas de una ruta (se calculan una vez): el Metroplús, en sus
 * estaciones; los buses, en los paraderos junto a su recorrido y, como en
 * Medellín, donde les hagan la parada: a mitad de cuadra cada ~`BUS.cada` m,
 * a la orilla derecha.
 */
export function paradasRuta(city, graph, ruta) {
  graph._paradas ??= new Map();
  if (graph._paradas.has(ruta.id)) return graph._paradas.get(ruta.id);
  const path = circuitoRuta(graph, ruta);
  let out = [];
  if (ruta.estaciones) out = paradasDe(city, true);
  else if (path) {
    const fijas = paradasDe(city, false);
    let falta = BUS.cada / 2;
    for (let i = 1; i < path.length; i++) {
      const p = lanePoint(graph, path[i - 1], path[i], 0.5);
      const len = p.len;
      for (const f of fijas) if (!out.includes(f) && Math.hypot(f.x - p.x, f.z - p.z) < len / 2 + 6 && cercaDeTramo(graph, path[i - 1], path[i], f)) out.push(f);
      falta -= len;
      if (falta > 0 || len < BUS.cuadra) continue;
      // A la derecha del carril (derecha = (cos yaw, -sin yaw)), junto al sardinel.
      out.push({ x: p.x + Math.cos(p.yaw) * 1.6, z: p.z - Math.sin(p.yaw) * 1.6, manoAlzada: true });
      falta = BUS.cada;
    }
  }
  graph._paradas.set(ruta.id, out);
  return out;
}

/** ¿La parada `f` queda a menos de 9 m del tramo a→b? */
function cercaDeTramo(graph, a, b, f) {
  for (let t = 0; t <= 1; t += 0.1) {
    const p = lanePoint(graph, a, b, t);
    if (Math.hypot(f.x - p.x, f.z - p.z) < 9) return true;
  }
  return false;
}

/**
 * Siguiente parada por delante del bus `s` (estado del vehículo): a la
 * derecha (el Metroplús, a cualquier lado) entre `BUS.desde` y `BUS.hasta`
 * m adelante. Devuelve {p, along} o null; `salvo` es la última donde paró.
 */
export function paradaAdelante(s, paradas, salvo = null, cualquierLado = false) {
  const fx = forwardX(s.heading);
  const fz = forwardZ(s.heading);
  let best = null;
  for (const p of paradas) {
    if (p === salvo) continue;
    const dx = p.x - s.x;
    const dz = p.z - s.z;
    const along = dx * fx + dz * fz;
    // (El Metroplús, que llega más rápido a su estación, la sigue viendo hasta 1 m antes: si no, se le pasaba.)
    if (along < (cualquierLado ? 1 : BUS.desde) || along > BUS.hasta) continue;
    // Derecha = (-fz, fx).
    const lat = dx * -fz + dz * fx;
    if (cualquierLado ? Math.abs(lat) > BUS.lado + 4 : lat < -1.5 || lat > BUS.lado) continue;
    if (!best || along < best.along) best = { p, along };
  }
  return best;
}
