// CAM-01: en primera persona la cámara y las manos se metían en los troncos
// (un mango inclinado del Parque de Aranjuez llenaba la pantalla). La
// colisión de cada árbol sale ahora del tronco dibujado (sim/arboles.js, con
// los cortes de src/sim/troncos.js). Aquí se corta el modelo de verdad (el
// .glb) en cada árbol de la ciudad, girado y escalado como lo dibuja
// render/vegetation.js, y se mide contra las cajas de colisión.
import { beforeAll, describe, expect, it } from 'vitest';
import { cortar, leerTronco } from '../../scripts/assets/cortes-tronco.mjs';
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

/** Puntos del tronco dibujado del árbol t a la altura y sobre su piso, en el mundo [x, z, ...]. */
function corteDibujado(t, y) {
  const f = formaArbol(t);
  const M = modelos.get(f.model);
  const p = cortar(M.tris, (y + ARBOL_HUNDIDO) / f.sy);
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
function aCaja(collision, x, z, y, pies = null) {
  let d = Infinity;
  for (const b of collision.query(x - 1, z - 1, x + 1, z + 1)) {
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
    // Sin colisión, o sin corteza que cortar, solo quedan los plátanos (su
    // "tronco" es de hojas: se atraviesa).
    expect([...new Set(arboles.filter((t) => !t.collider || !formaArbol(t)).map((t) => t.kind))]).toEqual(['platano']);
    // El centro del jugador queda a PLAYER.radius de cualquier caja: basta que
    // cada punto del tronco esté a menos de PLAYER.radius − HOLGURA de una.
    const tope = PLAYER.radius - HOLGURA;
    let peor = { d: -Infinity };
    let medidos = 0;
    for (const t of arboles) {
      if (!t.collider || t.kind === 'platano') continue;
      const piso = pisoArbol(t);
      const p = corteDibujado(t, OJOS);
      if (p.length) medidos++;
      for (let i = 0; i < p.length; i += 2) {
        const d = aCaja(c.collision, p[i], p[i + 1], piso + OJOS);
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
      if (t.type !== 'tree' || !t.collider || t.kind === 'platano') continue;
      const piso = pisoArbol(t);
      const cortes = new Map();
      for (let r = 0.3; r < 3.25; r += 0.1) {
        for (let k = 0; k < 36; k++) {
          const a = (k / 36) * Math.PI * 2;
          const x = t.x + Math.cos(a) * r;
          const z = t.z + Math.sin(a) * r;
          const pies = groundHeight(x, z);
          if (aCaja(c.collision, x, z, 0, pies) < PLAYER.radius) continue; // ahí no cabe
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
    expect(parque.every((t) => t.collider)).toBe(true);
    expect(parque.length).toBeGreaterThan(0);
    const bases = parque.map((t) => c.collision.query(t.x, t.z, t.x, t.z).find((b) => b.kind === 'tree' && !b.anexa && b.obb?.x === t.x && b.obb.z === t.z));
    // La base de antes medía 0,35 m del centro al borde; la de un mango de escala ≥ 1,15, más.
    for (const b of bases) expect(Math.min(b.obb.hx, b.obb.hz)).toBeGreaterThan(0.35);
    // Y los que se inclinan o se abren a la altura de la cabeza llevan caja de tronco.
    expect(bases.filter((b) => b.anexas?.length).length).toBeGreaterThan(5);
  });

  it('la caja del tronco cae con el árbol y vuelve con él', () => {
    const c = city();
    const D = new Destructibles(c);
    const e = D.entries.find((x) => x.tipo === 'tree' && x.box.anexas?.length);
    expect(e).toBeTruthy();
    const a = e.box.anexas[0];
    const enRejilla = (b) => c.collision.query(b.minX, b.minZ, b.maxX, b.maxZ).includes(b);
    expect(D.entryOf(a)).toBe(e);
    expect(enRejilla(a)).toBe(true);
    D.tumbar(e, 1, 0, 20);
    expect(enRejilla(e.box)).toBe(false);
    expect(enRejilla(a)).toBe(false);
    D.reponer(e);
    expect(enRejilla(e.box)).toBe(true);
    expect(enRejilla(a)).toBe(true);
  });
});
