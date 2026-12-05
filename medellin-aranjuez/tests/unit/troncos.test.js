// CAM-01: en primera persona la cámara y las manos se metían en los troncos
// (un mango inclinado del Parque de Aranjuez llenaba la pantalla). La
// colisión de cada árbol sale ahora del tronco dibujado (sim/arboles.js, con
// los cortes de src/sim/troncos.js). Aquí se corta el modelo de verdad (el
// .glb) en cada árbol de la ciudad, girado y escalado como lo dibuja
// render/vegetation.js, y se mide contra las cajas de colisión.
import { beforeAll, describe, expect, it } from 'vitest';
import { cortar, leerTronco, trozoTronco } from '../../scripts/assets/cortes-tronco.mjs';
import { ARBOL_HUNDIDO, ESPECIES_ARBOL, formaArbol, pisoArbol } from '../../src/sim/arboles.js';
import { TRONCOS } from '../../src/sim/troncos.js';
import { PLAYER } from '../../src/sim/playerController.js';
import { groundHeight } from '../../src/sim/terrain.js';
import { Destructibles } from '../../src/sim/destructibles.js';
import { city } from './helpers.js';

/** Altura de los ojos sobre el piso (m) y lo mínimo que puede quedar el jugador del tronco. */
const OJOS = 1.6;
const HOLGURA = 0.2;

const modelos = new Map();
const rutaModelo = (m) => (m.includes('/') ? m : `utileria/${m}`);

beforeAll(async () => {
  for (const sp of Object.values(ESPECIES_ARBOL)) if (!modelos.has(sp.model)) modelos.set(sp.model, await leerTronco(rutaModelo(sp.model)));
}, 60000);

/**
 * Puntos del tronco dibujado del árbol t a la altura y sobre su piso, en el
 * mundo [x, z, ...]: el trozo de corteza que sigue el tronco desde la base
 * (el de src/sim/troncos.js en el corte más cercano), sin las ramas ni la copa.
 */
function corteDibujado(t, y) {
  const f = formaArbol(t);
  const M = modelos.get(f.model);
  const T = TRONCOS[f.model];
  const ym = (y + ARBOL_HUNDIDO) / f.sy;
  const i = Math.round((ym - T.minY) / T.paso);
  // Centro del tronco en el corte más cercano que lo tenga.
  let k = null;
  for (let d = 0; !k && d < T.s.length; d++) k = T.s[i - d] ?? T.s[i + d] ?? null;
  if (!k) return [];
  const g = trozoTronco(cortar(M.tris, ym), (k[0] - k[2]) / 2000, (k[1] - k[3]) / 2000);
  if (!g) return [];
  const p = g.p;
  const c = Math.cos(f.rot);
  const s = Math.sin(f.rot);
  const out = [];
  for (let i = 0; i < p.length; i += 2) {
    const x = p[i] * f.sx;
    const z = p[i + 1] * f.sz;
    out.push(t.x + x * c + z * s, t.z - x * s + z * c);
  }
  return out;
}

/** Distancia (m) del punto (x, z) a la caja más cercana que ataja a esa altura (o, con pies, al cuerpo entero). */
function aCaja(c, x, z, y, pies = null) {
  let d = Infinity;
  // Las del jugador: las de la ciudad y los troncos dibujados (sim/arboles.js troncosJugador).
  for (const b of [...c.collision.query(x - 1, z - 1, x + 1, z + 1), ...c.troncos.query(x - 1, z - 1, x + 1, z + 1)]) {
    // Como resolveCircle (sim/collision.js) con los pies y la cabeza del jugador.
    if (pies !== null ? pies + PLAYER.stepHeight >= b.maxY - 0.01 || pies + PLAYER.height <= b.minY : y < b.minY || y > b.maxY) continue;
    let lx = x;
    let lz = z;
    let { minX, maxX, minZ, maxZ } = b;
    if (b.obb) {
      // Al marco de la caja girada (derecha = (cos a, −sen a), como sim/collision.js).
      const o = b.obb;
      const c = Math.cos(o.angle);
      const s = Math.sin(o.angle);
      lx = (x - o.x) * c - (z - o.z) * s;
      lz = (x - o.x) * s + (z - o.z) * c;
      [minX, maxX, minZ, maxZ] = [-o.hx, o.hx, -o.hz, o.hz];
    }
    const dx = Math.max(minX - lx, 0, lx - maxX);
    const dz = Math.max(minZ - lz, 0, lz - maxZ);
    d = Math.min(d, Math.hypot(dx, dz));
  }
  return d;
}

describe('troncos: la colisión cubre el tronco dibujado (CAM-01)', () => {
  it('los cortes de src/sim/troncos.js son de los modelos de hoy', () => {
    for (const [m, T] of Object.entries(TRONCOS)) expect(T.alto, m).toBeCloseTo(modelos.get(m).alto, 4);
  });

  it(`en todos los árboles, el jugador no queda a menos de ${HOLGURA} m del tronco a ${OJOS} m de altura`, () => {
    const c = city();
    const arboles = c.props.filter((p) => p.type === 'tree');
    expect(arboles.length).toBeGreaterThan(500);
    // Sin tronco que atajar solo quedan los plátanos (su "tronco" es de hojas:
    // se atraviesa). Los mangos del parque que eran matas de plátano no tienen
    // caja en city.collision, pero su tronco sí ataja al jugador.
    expect([...new Set(arboles.filter((t) => !c.troncos.porArbol.has(t)).map((t) => t.kind))]).toEqual(['platano']);
    // El centro del jugador queda a PLAYER.radius de cualquier caja: basta que
    // cada punto del tronco esté a menos de PLAYER.radius − HOLGURA de una.
    const tope = PLAYER.radius - HOLGURA;
    let peor = { d: -Infinity };
    let medidos = 0;
    for (const t of arboles) {
      if (!c.troncos.porArbol.has(t)) continue;
      const piso = pisoArbol(t);
      const p = corteDibujado(t, OJOS);
      if (p.length) medidos++;
      for (let i = 0; i < p.length; i += 2) {
        const d = aCaja(c, p[i], p[i + 1], piso + OJOS);
        if (d > peor.d) peor = { d, kind: t.kind, scale: t.scale, x: t.x, z: t.z };
      }
    }
    expect(medidos).toBeGreaterThan(500);
    expect(peor.d, JSON.stringify(peor)).toBeLessThanOrEqual(tope);
  });

  it(`parado donde lo deja el choque (también en ladera), con los ojos a ${OJOS} m no queda a menos de ${HOLGURA} m del tronco`, () => {
    const c = city();
    let peor = { d: Infinity };
    let puntos = 0;
    for (const t of c.props) {
      if (t.type !== 'tree' || !c.troncos.porArbol.has(t)) continue;
      const piso = pisoArbol(t);
      const cortes = new Map();
      for (let r = 0.3; r < 3.25; r += 0.1) {
        for (let k = 0; k < 36; k++) {
          const a = (k / 36) * Math.PI * 2;
          const x = t.x + Math.cos(a) * r;
          const z = t.z + Math.sin(a) * r;
          const pies = groundHeight(x, z);
          if (aCaja(c, x, z, 0, pies) < PLAYER.radius) continue; // ahí no cabe
          puntos++;
          // Altura de los ojos sobre el pie del árbol (en cortes de 2 cm).
          const h = Math.round((pies + OJOS - piso) * 50) / 50;
          let p = cortes.get(h);
          if (!p) cortes.set(h, (p = corteDibujado(t, h)));
          for (let i = 0; i < p.length; i += 2) {
            const d = Math.hypot(p[i] - x, p[i + 1] - z);
            if (d < peor.d) peor = { d, kind: t.kind, scale: t.scale, x: t.x, z: t.z, en: [x, z], h };
          }
        }
      }
    }
    expect(puntos).toBeGreaterThan(100000);
    expect(peor.d, JSON.stringify(peor)).toBeGreaterThanOrEqual(HOLGURA);
  }, 120000);

  it('los mangos inclinados del Parque de Aranjuez llevan caja de tronco, y crece con la escala', () => {
    const c = city();
    const P = c.pois.find((p) => p.id === 'parque');
    const parque = c.props.filter((p) => p.type === 'tree' && p.kind === 'mango' && (p.scale ?? 1) >= 1.15 && Math.hypot(p.x - P.x, p.z - P.z) < 60);
    expect(parque.length).toBeGreaterThan(0);
    const cajas = parque.map((t) => c.troncos.porArbol.get(t));
    expect(cajas.every((k) => k?.length)).toBe(true);
    // La base de antes medía 0,35 m del centro al borde; la de un mango de escala ≥ 1,15, más.
    for (const [b] of cajas) expect(Math.min(b.obb.hx, b.obb.hz)).toBeGreaterThan(0.35);
  });

  it('peatones, carros y policía siguen con la caja delgada de siempre', () => {
    const c = city();
    for (const b of c.collision.boxes) if (b.kind === 'tree') expect(Math.max(b.maxX - b.minX, b.maxZ - b.minZ)).toBeLessThanOrEqual(0.71);
  });

  it('la caja del tronco cae con el árbol y vuelve con él', () => {
    const c = city();
    const D = new Destructibles(c);
    const e = D.entries.find((x) => x.tipo === 'tree' && c.troncos.porArbol.get(x.prop)?.length === 2);
    expect(e).toBeTruthy();
    const troncos = c.troncos.porArbol.get(e.prop);
    const enRejilla = (w, b) => w.query(b.minX, b.minZ, b.maxX, b.maxZ).includes(b);
    for (const b of troncos) expect(enRejilla(c.troncos, b)).toBe(true);
    D.tumbar(e, 1, 0, 20);
    expect(enRejilla(c.collision, e.box)).toBe(false);
    for (const b of troncos) expect(enRejilla(c.troncos, b)).toBe(false);
    D.reponer(e);
    expect(enRejilla(c.collision, e.box)).toBe(true);
    for (const b of troncos) expect(enRejilla(c.troncos, b)).toBe(true);
  });
});
