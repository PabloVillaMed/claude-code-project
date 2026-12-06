// Vegetación y jardineras del Parque de Aranjuez (sim/cityLayout.js):
// nada sembrado dentro de la estación del Metroplús ni con la copa en su
// techo, nada suelto en los senderos ni en el lote de losas del parque, y las
// jardineras con colisión (más altas que el escalón que sube el jugador).
import { describe, expect, it } from 'vitest';
import { distToPolyEdge, pointInPoly } from '../../src/sim/geom2d.js';
import { PLAYER } from '../../src/sim/playerController.js';
import { GRID, terrainHeight } from '../../src/sim/terrain.js';
import { city } from './helpers.js';

const c = city();
const parque = c.areas.find((a) => a.name === 'Parque Aranjuez');
const J = c.props.find((p) => p.type === 'jardineras');
const isJ = (x, z) => {
  const i = Math.floor(x - J.x0);
  const j = Math.floor(z - J.z0);
  return i >= 0 && j >= 0 && i < J.nx && j < J.nz && J.es[j * J.nx + i] === 1;
};
const VEG = new Set(['tree', 'shrub', 'grass', 'climber']);
const veg = c.props.filter((p) => VEG.has(p.type));

describe('vegetación del parque y de la estación', () => {
  it('nada dentro de la estación del Metroplús, y ningún árbol a menos de 2,5 m', () => {
    // La del Parque de Aranjuez, la de Berlín (franja oriental) y la de Manrique (franja sur).
    const est = c.props.filter((p) => p.type === 'estacionMetroplus');
    expect(est.length).toBe(3);
    for (const e of est) {
      const [ox, oz, ux, uz, hu, hv] = e.collider.obb;
      for (const p of veg) {
        const m = p.type === 'tree' ? 2.4 : 0.2;
        const dx = p.x - ox;
        const dz = p.z - oz;
        const dentro = Math.abs(dx * ux + dz * uz) < hu + m && Math.abs(dz * ux - dx * uz) < hv + m;
        expect(dentro, `${p.type} ${p.kind} en (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`).toBe(false);
      }
    }
  });

  it('en el parque solo hay plantas dentro de las jardineras', () => {
    for (const p of veg.filter((q) => pointInPoly(q.x, q.z, parque.poly))) expect(isJ(p.x, p.z), `${p.type} ${p.kind} en (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`).toBe(true);
  });

  it('en el lote de losas y el andén de la manzana solo quedan árboles de calle junto al sardinel', () => {
    const blk = parque.block;
    for (const p of veg) {
      if (pointInPoly(p.x, p.z, parque.poly) || !pointInPoly(p.x, p.z, blk.curb)) continue;
      expect(p.type).toBe('tree');
      expect(distToPolyEdge(p.x, p.z, blk.curb)).toBeLessThan(1.0);
      expect(distToPolyEdge(p.x, p.z, parque.poly)).toBeGreaterThan(1.8);
    }
  });

  it('no hay parches de pasto suelto en la manzana del parque (se regaban sobre el sendero)', () => {
    const blk = parque.block;
    const pasto = veg.filter((p) => p.type === 'grass' && !p.survey && (pointInPoly(p.x, p.z, parque.poly) || pointInPoly(p.x, p.z, blk.curb)));
    expect(pasto.map((p) => `${p.kind} (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`)).toEqual([]);
  });

  it('el parque conserva sus mangos', () => {
    const mangos = veg.filter((p) => p.type === 'tree' && pointInPoly(p.x, p.z, parque.poly));
    expect(mangos.length).toBeGreaterThan(30);
    for (const m of mangos) expect(m.kind).toBe('mango');
  });
});

describe('jardineras del parque con colisión', () => {
  it('cada celda de jardinera bloquea el paso', () => {
    for (const [i, j] of J.celdas) expect(c.collision.pointBlocked(J.x0 + i + 0.5, J.z0 + j + 0.5)).toBe(true);
  });

  it('las cajas cubren solo jardineras (no los senderos) y son pocas', () => {
    const cajas = J.collider.boxes;
    expect(cajas.length).toBeLessThan(J.celdas.length / 3);
    let area = 0;
    for (const b of cajas) {
      area += (b.maxX - b.minX) * (b.maxZ - b.minZ);
      for (const [x, z] of [[b.minX + 0.5, b.minZ + 0.5], [b.maxX - 0.5, b.maxZ - 0.5]]) expect(isJ(x, z)).toBe(true);
    }
    expect(area).toBe(J.celdas.length);
  });

  it('son más altas que el escalón que sube el jugador: no se trepan caminando', () => {
    for (const b of J.collider.boxes) {
      const piso = terrainHeight((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2) + GRID.curb;
      expect(b.maxY).toBeGreaterThan(piso + PLAYER.stepHeight + 0.2);
    }
  });

  it('el jugador que camina contra una jardinera se queda en el sendero', () => {
    // Una celda de jardinera con sendero al oriente: se empuja hacia el occidente.
    const [i, j] = J.celdas.find(([a, b]) => !isJ(J.x0 + a + 1.5, J.z0 + b + 0.5) && !isJ(J.x0 + a + 2.5, J.z0 + b + 0.5) && pointInPoly(J.x0 + a + 2.5, J.z0 + b + 0.5, parque.poly));
    const borde = J.x0 + i + 1;
    const z = J.z0 + j + 0.5;
    const piso = terrainHeight(borde + 1, z) + GRID.curb;
    const r = c.collision.resolveCircle(borde + 0.1, z, PLAYER.radius, piso + PLAYER.stepHeight, piso + PLAYER.height);
    expect(r.x).toBeGreaterThanOrEqual(borde + PLAYER.radius - 0.02);
  });
});
