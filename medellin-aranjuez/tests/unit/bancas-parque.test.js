// Bancas del Parque de Aranjuez (sim/bancasParque.js): bancas largas y sillas
// individuales contra los muretes de las jardineras, mirando al sendero, y
// pares de sillas mirando al monumento. Reemplazan el anillo de bancas
// genéricas del parque.
import { describe, expect, it } from 'vitest';
import { pointInPoly } from '../../src/sim/geom2d.js';
import { RESPALDO } from '../../src/sim/bancasParque.js';
import { city } from './helpers.js';

const c = city();
const parque = c.areas.find((a) => a.name === 'Parque Aranjuez');
const J = c.props.find((p) => p.type === 'jardineras');
const asientos = c.props.filter((p) => p.type === 'bancaParque' || p.type === 'sillaParque');
const isJ = (x, z) => {
  const i = Math.floor(x - J.x0);
  const j = Math.floor(z - J.z0);
  return i >= 0 && j >= 0 && i < J.nx && j < J.nz && J.es[j * J.nx + i] === 1;
};
const plazoleta = (p) => Math.hypot(p.x - J.cx, p.z - J.cz) < 13;

describe('bancas del Parque de Aranjuez', () => {
  it('hay bancas largas y sillas, en cantidad razonable, y ya no el anillo genérico', () => {
    const largas = asientos.filter((p) => p.type === 'bancaParque').length;
    const sillas = asientos.filter((p) => p.type === 'sillaParque').length;
    expect(largas).toBeGreaterThanOrEqual(10);
    expect(sillas).toBeGreaterThanOrEqual(10);
    expect(largas + sillas).toBeLessThan(70);
    expect(c.props.some((p) => p.type === 'bench' && pointInPoly(p.x, p.z, parque.poly))).toBe(false);
  });

  it('todas en el sendero del parque, ninguna sobre una jardinera', () => {
    for (const p of asientos) {
      expect(pointInPoly(p.x, p.z, parque.poly)).toBe(true);
      expect(isJ(p.x, p.z)).toBe(false);
    }
  });

  it('las de los muretes tienen la jardinera detrás y el sendero delante', () => {
    for (const p of asientos.filter((q) => !plazoleta(q))) {
      const fx = Math.sin(p.rot);
      const fz = Math.cos(p.rot);
      expect(isJ(p.x - fx * (RESPALDO + 0.15), p.z - fz * (RESPALDO + 0.15))).toBe(true);
      expect(isJ(p.x + fx * 1.2, p.z + fz * 1.2)).toBe(false);
    }
  });

  it('las de la plazoleta miran al monumento', () => {
    const pl = asientos.filter(plazoleta);
    expect(pl.length).toBe(8);
    for (const p of pl) {
      const a = Math.atan2(J.cx - p.x, J.cz - p.z);
      expect(Math.abs(Math.atan2(Math.sin(a - p.rot), Math.cos(a - p.rot)))).toBeLessThan(0.05);
    }
  });

  it('no se montan entre sí ni sobre otra utilería sólida', () => {
    const r = (p) => (p.type === 'bancaParque' ? 0.9 : 0.35);
    for (let i = 0; i < asientos.length; i++) {
      for (let k = i + 1; k < asientos.length; k++) {
        const a = asientos[i];
        const b = asientos[k];
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(r(a) + r(b) - 0.1);
      }
    }
    const solidos = c.props.filter((p) => p.collider && !asientos.includes(p) && !p.collider.obb && Math.abs(p.x - J.cx) < 90 && Math.abs(p.z - J.cz) < 90);
    for (const a of asientos) {
      for (const s of solidos) expect(Math.abs(a.x - s.x) < s.collider.hx + 0.3 && Math.abs(a.z - s.z) < s.collider.hz + 0.3).toBe(false);
    }
  });

  it('chocan: el jugador no las atraviesa', () => {
    for (const p of asientos) expect(c.collision.pointBlocked(p.x, p.z)).toBe(true);
  });
});

describe('canecas y casetas del Parque de Aranjuez', () => {
  const canecas = c.props.filter((p) => p.type === 'canecaParque');
  const casetas = c.props.filter((p) => p.type === 'casetaParque');

  it('cada caneca está al lado de una banca o de un par de sillas, en el sendero', () => {
    expect(canecas.length).toBeGreaterThanOrEqual(6);
    for (const k of canecas) {
      expect(pointInPoly(k.x, k.z, parque.poly)).toBe(true);
      expect(isJ(k.x, k.z)).toBe(false);
      expect(asientos.some((a) => Math.hypot(a.x - k.x, a.z - k.z) < 1.9)).toBe(true);
      expect(c.collision.pointBlocked(k.x, k.z)).toBe(true);
    }
  });

  it('dos casetas sobre el costado de la Carrera 49, al norte de la entrada, mirando al parque', () => {
    expect(casetas.length).toBe(2);
    for (const k of casetas) {
      expect(k.x).toBeGreaterThan(J.cx + 10);
      expect(k.z).toBeLessThan(J.cz - 3);
      expect(Math.sin(k.rot)).toBeLessThan(-0.99);
      // La huella dentro del parque y sin jardinera.
      for (const [dx, dz] of [[0.55, 0.75], [0.55, -0.75], [-0.55, 0.75], [-0.55, -0.75]]) {
        expect(pointInPoly(k.x + dx, k.z + dz, parque.poly)).toBe(true);
        expect(isJ(k.x + dx, k.z + dz)).toBe(false);
      }
      expect(c.collision.pointBlocked(k.x, k.z)).toBe(true);
    }
  });

  it('delante de cada caseta queda libre el paso', () => {
    for (const k of casetas) {
      const fx = Math.sin(k.rot);
      const fz = Math.cos(k.rot);
      for (const a of [...asientos, ...canecas]) {
        const dx = a.x - k.x;
        const dz = a.z - k.z;
        const v = dx * fx + dz * fz;
        const u = Math.abs(dx * fz - dz * fx);
        expect(v > 0.5 && v < 2.6 && u < 0.75).toBe(false);
      }
    }
  });
});
