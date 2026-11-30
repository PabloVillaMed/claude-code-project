// Puente de la Madre Laura: el viaducto elevado que cruza el río Medellín
// entre Aranjuez y Castilla (Calle 94 y 95, con sus orejas). En OpenStreetMap
// son vías con `bridge`; el juego las tenía a ras del suelo, sobre un
// terraplén que tapaba el río. Aquí se levantan:
//
//  - Perfil: a ras del suelo en los estribos (el oriente cerca de la Carrera
//    52 y el occidente en Castilla) y bajando cada lado con pendiente
//    PENDIENTE hasta encontrarse sobre el río (unos 20 m sobre el agua, como
//    el real). Las orejas y ramales suben desde la vía a la que llegan con
//    pendiente RAMPA. Nunca queda por debajo del terreno.
//  - Cada vía elevada guarda su altura muestreada cada PASO m (deckOnEdge).
//    Donde queda más de ELEVADO m sobre el suelo es tablero: el terreno de
//    abajo vuelve a ser terreno (el río corre por debajo y la Regional pasa
//    por debajo), y se camina o maneja encima como estructura `over`
//    (terrain.js, addWalkable).
//
// Puro y determinista; no importa terrain.js (lo recibe en buildViaducto).

/** Caja del puente (m del juego): solo las vías con `bridge` de aquí adentro. */
export const CAJA = { minX: -900, maxX: -95, minZ: -880, maxZ: -455 };
/** Estribos reales (extremos de la Calle 94 elevada en OSM): oriente y occidente. */
export const ESTRIBOS = { este: [-108.16, -479.03], oeste: [-850.52, -763.45] };
export const PENDIENTE = 0.065; // tablero principal (6,5 %)
export const RAMPA = 0.07; // orejas y ramales
export const SUAVE = 2; // m: redondeo del punto bajo sobre el río
export const PASO = 2; // m entre muestras del perfil
export const ELEVADO = 0.8; // m sobre el suelo para contar como tablero
export const VIGA = 1.8; // m de canto del tablero (viga cajón)
export const BARRERA = 0.55; // m de ancho de la barrera a cada lado de la calzada
export const LIBRE_CRUCE = 5.2; // m libres sobre una calle que pasa por debajo

/** ¿Esta vía de mapa.json es del viaducto? (la Regional y sus rampas no). */
export function esDelViaducto(e) {
  if (!e.bridge || !e.car) return false;
  if (/Carrera 6[23]/.test(e.name ?? '')) return false;
  return e.pts.every(([x, z]) => x >= CAJA.minX && x <= CAJA.maxX && z >= CAJA.minZ && z <= CAJA.maxZ);
}

function cum(pts) {
  const c = [0];
  for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return c;
}

function along(pts, c, s) {
  let i = 1;
  while (i < pts.length - 1 && c[i] < s) i++;
  const t = Math.max(0, Math.min(1, (s - c[i - 1]) / (c[i] - c[i - 1] || 1)));
  return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
}

/**
 * Arma el viaducto. `mapa`: mapa.json; `suelo(x, z)`: altura del terreno
 * natural (sin cauce). Devuelve {edges: Map(índice en mapa.edges → tramo),
 * porPts: Map(pts → tramo)}; cada tramo: {i, e, pts, cum, len, hw, h: Float32Array
 * (altura cada PASO m), clear: Float32Array (altura sobre el suelo)}.
 */
export function buildViaducto(mapa, suelo) {
  const tramos = [];
  mapa.edges.forEach((e, i) => {
    if (esDelViaducto(e)) tramos.push({ i, e, pts: e.pts, cum: cum(e.pts), hw: e.w / 2 });
  });
  for (const t of tramos) t.len = t.cum[t.cum.length - 1];
  // Nodos: los que tocan una vía de carros que no es del viaducto (o quedan
  // sueltos, al borde del mapa) son anclas a ras del suelo.
  const deg = new Map();
  mapa.edges.forEach((e) => {
    if (!e.car) return;
    for (const n of [e.a, e.b]) deg.set(n, (deg.get(n) ?? 0) + 1);
  });
  const viaDeg = new Map();
  for (const { e } of tramos) for (const n of [e.a, e.b]) viaDeg.set(n, (viaDeg.get(n) ?? 0) + 1);
  const rampa = new Map();
  for (const [n, k] of viaDeg) {
    const nd = mapa.nodes[n];
    if ((deg.get(n) ?? 0) > k || k === 1) rampa.set(n, suelo(nd.x, nd.z));
  }
  // Dijkstra (pocos nodos): la rampa más baja que llega a cada nodo.
  const pend = new Set(viaDeg.keys());
  const dist = new Map([...rampa]);
  while (pend.size) {
    let best = null;
    for (const n of pend) if (dist.has(n) && (best === null || dist.get(n) < dist.get(best))) best = n;
    if (best === null) break;
    pend.delete(best);
    for (const t of tramos) {
      const o = t.e.a === best ? t.e.b : t.e.b === best ? t.e.a : null;
      if (o === null || !pend.has(o)) continue;
      const d = dist.get(best) + RAMPA * t.len;
      if (!dist.has(o) || d < dist.get(o)) dist.set(o, d);
    }
  }
  // Tablero principal: dos rectas desde los estribos que se cruzan sobre el río.
  const [ex, ez] = ESTRIBOS.este;
  const [wx, wz] = ESTRIBOS.oeste;
  const ux = wx - ex;
  const uz = wz - ez;
  const L = Math.hypot(ux, uz);
  const yE = suelo(ex, ez);
  const yW = suelo(wx, wz);
  const s0 = (yE - yW + PENDIENTE * L) / (2 * PENDIENTE);
  const yBajo = yE - PENDIENTE * s0;
  const eje = (x, z) => Math.max(0, Math.min(L, ((x - ex) * ux + (z - ez) * uz) / L));
  // Calles del suelo que pasan por debajo (sin cruce con el viaducto): el
  // tablero les deja LIBRE_CRUCE m, subiendo y bajando con la misma pendiente.
  const cruces = crucesBajo(mapa, tramos, suelo).map((c) => ({ s: eje(c.x, c.z), y: c.y + LIBRE_CRUCE }));
  const principal = (x, z) => {
    const s = eje(x, z);
    let y = yBajo + Math.sqrt((PENDIENTE * (s - s0)) ** 2 + SUAVE * SUAVE);
    for (const c of cruces) y = Math.max(y, c.y - PENDIENTE * Math.abs(s - c.s));
    return y;
  };
  for (const t of tramos) {
    const n = Math.max(1, Math.ceil(t.len / PASO));
    t.h = new Float32Array(n + 1);
    t.clear = new Float32Array(n + 1);
    const ra = dist.get(t.e.a) ?? Infinity;
    const rb = dist.get(t.e.b) ?? Infinity;
    for (let k = 0; k <= n; k++) {
      const s = (k / n) * t.len;
      const [x, z] = along(t.pts, t.cum, s);
      const g = suelo(x, z);
      const r = Math.min(ra + RAMPA * s, rb + RAMPA * (t.len - s));
      const h = Math.max(g, Math.min(principal(x, z), r));
      t.h[k] = h;
      t.clear[k] = h - g;
    }
    t.paso = t.len / n;
  }
  const edges = new Map(tramos.map((t) => [t.i, t]));
  const porPts = new Map(tramos.map((t) => [t.pts, t]));
  return { tramos, edges, porPts, principal: { yBajo: yBajo + SUAVE, s0, L } };
}

/**
 * Puntos donde una vía de carros del suelo pasa bajo un tramo del viaducto
 * sin tocar sus nodos (en OSM, otra capa): {x, z, y (suelo)}.
 */
function crucesBajo(mapa, tramos, suelo) {
  const out = [];
  const nodos = new Set(tramos.flatMap((t) => [t.e.a, t.e.b]));
  const otras = mapa.edges.filter((e) => e.car && !esDelViaducto(e) && !nodos.has(e.a) && !nodos.has(e.b) && e.pts.some(([x, z]) => x >= CAJA.minX - 20 && x <= CAJA.maxX + 20 && z >= CAJA.minZ - 20 && z <= CAJA.maxZ + 20));
  for (const t of tramos) {
    for (let s = 0; s <= t.len; s += 1) {
      const [x, z] = along(t.pts, t.cum, s);
      for (const e of otras) {
        for (let i = 1; i < e.pts.length; i++) {
          const [ax, az] = e.pts[i - 1];
          const dx = e.pts[i][0] - ax;
          const dz = e.pts[i][1] - az;
          const l2 = dx * dx + dz * dz || 1e-9;
          const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
          if (Math.hypot(x - ax - dx * u, z - az - dz * u) < e.w / 2 + 1) {
            if (!out.some((c) => Math.hypot(c.x - x, c.z - z) < 6)) out.push({ x, z, y: suelo(x, z) });
          }
        }
      }
    }
  }
  return out;
}

/** Altura del tablero y sobre el suelo a `s` m del inicio del tramo. */
export function perfil(t, s) {
  const f = Math.max(0, Math.min(t.h.length - 1, s / t.paso));
  const k = Math.min(t.h.length - 2, Math.floor(f));
  const w = f - k;
  if (t.h.length === 1) return { h: t.h[0], clear: t.clear[0] };
  return { h: t.h[k] + (t.h[k + 1] - t.h[k]) * w, clear: t.clear[k] + (t.clear[k + 1] - t.clear[k]) * w };
}

/** Distancia a lo largo del tramo del punto más cercano a (x, z) y distancia lateral. */
export function proyectar(t, x, z) {
  let best = null;
  for (let i = 1; i < t.pts.length; i++) {
    const [ax, az] = t.pts[i - 1];
    const dx = t.pts[i][0] - ax;
    const dz = t.pts[i][1] - az;
    const l2 = dx * dx + dz * dz || 1e-9;
    const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const ox = x - ax - dx * u;
    const oz = z - az - dz * u;
    const d2 = ox * ox + oz * oz;
    if (!best || d2 < best.d2) best = { d2, s: t.cum[i - 1] + u * Math.sqrt(l2) };
  }
  return { s: best.s, off: Math.sqrt(best.d2) };
}
