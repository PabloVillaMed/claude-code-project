// Lo sólido del puente de la Madre Laura (sim/viaducto.js): barreras con malla
// a los lados del tablero, pilas donde va alto y el relleno de las rampas
// bajas. Todo entra en city.collision con su rango de alturas, así lo que pasa
// por debajo (la Regional, el río, la gente) no choca con lo de arriba.
// Deja en city.viaducto lo que dibuja render/viaducto.js. Puro y determinista
// (no gasta el azar de la ciudad).

import { BARRERA, CAJA, ELEVADO, VIGA, perfil, proyectar } from './viaducto.js';
import { RIVER, groundRoadAt, riverDistance, roadAt, terrainHeight, viaducto } from './terrain.js';

export const PASO_BARRERA = 1.5; // m entre muestras de la barrera
export const ALTO_BARRERA = 0.9; // m (perfil New Jersey)
export const ALTO_MALLA = 2.2; // m de malla verde sobre la barrera
export const PASO_PILAS = 30; // m entre pilas
export const RADIO_PILA = 0.85; // m
export const LIBRE_PILAS = VIGA + 2.5; // m: con menos altura libre, relleno (rampa) en vez de pilas
export const PASO_FAROLES = 36; // m entre faroles (alternando lado)

/** Punto, rumbo y normal a la izquierda del tramo a `s` m. */
export function puntoTramo(t, s) {
  const c = t.cum;
  let i = 1;
  while (i < t.pts.length - 1 && c[i] < s) i++;
  const [ax, az] = t.pts[i - 1];
  const [bx, bz] = t.pts[i];
  const l = c[i] - c[i - 1] || 1;
  const u = Math.max(0, Math.min(1, (s - c[i - 1]) / l));
  const dx = (bx - ax) / l;
  const dz = (bz - az) / l;
  return { x: ax + (bx - ax) * u, z: az + (bz - az) * u, dx, dz, nx: -dz, nz: dx };
}

const ang = (dx, dz) => Math.atan2(-dx, -dz);

/**
 * Arma lo sólido del viaducto en `city` (collision) y deja city.viaducto =
 * {barreras: [{tramo, lado, tramos: [[s0, s1], …]}], pilas: [{x, z, y0, y1}],
 * faroles: [{x, z, y, rot}]}.
 */
export function addViaducto(city) {
  const V = viaducto();
  const out = { barreras: [], pilas: [], faroles: [] };
  const col = city.collision;
  for (const [ti, t] of V.tramos.entries()) {
    const n = Math.max(1, Math.ceil(t.len / PASO_BARRERA));
    const paso = t.len / n;
    for (const lado of [1, -1]) {
      const runs = [];
      let run = null;
      for (let k = 0; k <= n; k++) {
        const s = k * paso;
        const p = puntoTramo(t, s);
        const q = perfil(t, s);
        const o = t.hw + BARRERA / 2;
        const x = p.x + p.nx * o * lado;
        const z = p.z + p.nz * o * lado;
        // Sin barrera donde la calzada sigue por otro tramo (cruces y orejas) o a ras del suelo.
        let libre = q.clear > 0.3;
        if (libre) {
          for (const u of V.tramos) {
            if (u !== t && proyectar(u, x, z).off < u.hw + 0.2) {
              libre = false;
              break;
            }
          }
        }
        if (libre) {
          if (!run) runs.push((run = [s, s]));
          run[1] = s;
        } else run = null;
      }
      const kept = runs.filter(([a, b]) => b - a >= 2);
      if (!kept.length) continue;
      out.barreras.push({ tramo: ti, lado, tramos: kept });
      // Colisión: cajas de 3 m a lo largo (barrera + malla).
      for (const [a, b] of kept) {
        for (let s = a; s < b; s += 3) {
          const s1 = Math.min(b, s + 3);
          const m = (s + s1) / 2;
          const p = puntoTramo(t, m);
          const h = perfil(t, m).h;
          const o = t.hw + BARRERA / 2;
          col.add({ obb: { x: p.x + p.nx * o * lado, z: p.z + p.nz * o * lado, hx: BARRERA / 2, hz: (s1 - s) / 2 + 0.15, angle: ang(p.dx, p.dz) }, minY: h - 0.5, maxY: h + ALTO_BARRERA + ALTO_MALLA, kind: 'viaducto' });
        }
      }
    }
    // Pilas donde va alto; relleno sólido donde la rampa va baja.
    for (let s = 0; s <= t.len; s += 3) {
      const q = perfil(t, s);
      if (q.clear <= ELEVADO || q.clear >= LIBRE_PILAS) continue;
      const p = puntoTramo(t, s);
      // Una calle del suelo que pasa por debajo (fuera del mapa, donde la rampa no alcanza a subir) no se tapa.
      if (roadAt(p.x, p.z, 0, (sg) => sg.via < 0 && sg.l2 > 1e-6)) continue;
      const g = terrainHeight(p.x, p.z);
      col.add({ obb: { x: p.x, z: p.z, hx: t.hw + BARRERA, hz: 1.7, angle: ang(p.dx, p.dz) }, minY: g - 1, maxY: q.h - 0.25, kind: 'viaducto' });
    }
    for (let s = PASO_PILAS / 2; s < t.len - 4; s += PASO_PILAS) {
      const q = perfil(t, s);
      if (q.clear < LIBRE_PILAS) continue;
      const p = puntoTramo(t, s);
      if (groundRoadAt(p.x, p.z, 1.5) || riverDistance(p.x, p.z) < RIVER.half + 1) continue;
      if (out.pilas.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 6)) continue;
      const y0 = terrainHeight(p.x, p.z) - 0.4;
      const y1 = q.h - VIGA;
      out.pilas.push({ x: p.x, z: p.z, y0, y1, rot: ang(p.dx, p.dz), w: t.hw });
      col.add({ obb: { x: p.x, z: p.z, hx: RADIO_PILA, hz: RADIO_PILA, angle: 0 }, minY: y0, maxY: y1, kind: 'viaducto' });
    }
    // Faroles: postes galvanizados sobre la barrera, alternando lado.
    let k = ti;
    for (let s = 12; s < t.len - 6; s += PASO_FAROLES, k++) {
      const q = perfil(t, s);
      if (q.clear < 2) continue;
      const lado = k % 2 ? 1 : -1;
      const p = puntoTramo(t, s);
      const o = t.hw + BARRERA - 0.2;
      out.faroles.push({ x: p.x + p.nx * o * lado, z: p.z + p.nz * o * lado, y: q.h + ALTO_BARRERA, rot: Math.atan2(-p.nz * lado, p.nx * lado), dx: -p.nx * lado, dz: -p.nz * lado });
    }
  }
  city.viaducto = out;
  return out;
}

/**
 * Bajo el viaducto el río vuelve a tener su cauce (antes lo tapaba la vía a
 * nivel): las casas que quedaban dentro del cauce se tumban (`gone`), antes
 * de asentarlas y de ponerles colisión.
 */
export function quitarDelCauce(city) {
  let n = 0;
  for (const b of city.buildings) {
    const f = b.frame;
    if (b.gone || f.x < CAJA.minX || f.x > CAJA.maxX || f.z < CAJA.minZ || f.z > CAJA.maxZ) continue;
    if (riverDistance(f.x, f.z) < RIVER.half + Math.min(f.hu, f.hv)) {
      b.gone = true;
      n++;
    }
  }
  return n;
}
