// Basura de las bolsas (render/basura.js): papeles, periódico, vasos y
// envolturas que caen, quedan acostados en el piso y desaparecen.
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BASURA, Basura } from '../../src/render/basura.js';

// Piso plano a 2 m: lo que se mide es la caída, no la loma del sitio.
vi.mock('../../src/sim/terrain.js', () => ({ groundHeight: () => 2 }));
const groundHeight = () => 2;

const DT = 1 / 30;
const correr = (b, s) => {
  for (let t = 0; t < s; t += DT) b.update(DT);
};
const piezas = (b) => Object.entries(b.clases).flatMap(([k, c]) => c.piezas.map((p) => ({ k, p })));

describe('basura de las bolsas', () => {
  const x = 120;
  const z = -80;
  const y = groundHeight(x, z);

  it('salen las cuatro clases y caen al piso, acostadas', () => {
    const b = new Basura(new THREE.Scene());
    b.soltar({ x, y: y + 0.3, z }, 200, 1, 0, 6, y);
    const clases = new Set(piezas(b).map((q) => q.k));
    expect([...clases].sort()).toEqual(['envoltura', 'papel', 'periodico', 'vaso']);
    correr(b, 6);
    for (const { k, p } of piezas(b)) {
      expect(p.suelo).toBe(true);
      expect(Math.abs(p.y - (groundHeight(p.x, p.z) + BASURA.grosor[k]))).toBeLessThan(0.01);
      // Acostada: el papel de plano (su normal hacia arriba), el vaso de lado.
      const eje = new THREE.Vector3(0, 1, 0).applyQuaternion(p.q);
      if (k === 'vaso') expect(Math.abs(eje.y)).toBeLessThan(0.1);
      else expect(Math.abs(eje.y)).toBeGreaterThan(0.95);
    }
  });

  it('el papel planea: tarda más en tocar el piso que el vaso', () => {
    const b = new Basura(new THREE.Scene());
    // Desde 1,5 m (lo que se mide es la caída, no la subida, que es igual para todas).
    b.soltar({ x, y: y + 1.5, z }, 200, 0, 0, 8, y);
    correr(b, 6);
    const toco = (k) => {
      const l = piezas(b).filter((q) => q.k === k).map((q) => q.p.toco);
      return l.reduce((s, v) => s + v, 0) / l.length;
    };
    expect(toco('papel')).toBeGreaterThan(toco('vaso') * 1.3);
  });

  it('se quedan un rato y luego desaparecen', () => {
    const b = new Basura(new THREE.Scene());
    b.soltar({ x, y: y + 0.3, z }, 22, 0.6, 0.6, 7, y);
    correr(b, BASURA.quedan * 0.5);
    expect(b.vivas).toBe(22);
    correr(b, BASURA.quedan * 0.5 + BASURA.desvanece + 6);
    expect(b.vivas).toBe(0);
    for (const c of Object.values(b.clases)) expect(c.mesh.count).toBe(0);
  });

  it('con muchas bolsas reventadas se recicla la basura más vieja (tope por clase)', () => {
    const b = new Basura(new THREE.Scene());
    for (let i = 0; i < 40; i++) b.soltar({ x, y: y + 0.3, z }, 22, 0, 0, 4, y);
    for (const c of Object.values(b.clases)) expect(c.piezas.length).toBeLessThanOrEqual(BASURA.max);
  });
});
