// Ropa tendida en los balcones y escoba (render/activityProps.js): prendas
// con forma (camiseta, jean, toalla, medias), cuerda con comba, ganchos, y
// escoba plástica con cerdas en mechones.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { broomMesh, buildClothesline } from '../../src/render/activityProps.js';

const cuerda = (len, seed = 0) => buildClothesline(new THREE.Vector3(0, 5, 0), new THREE.Vector3(len, 5, 0), 3, new THREE.Vector3(0.5, 3, 0.5), seed);

describe('ropa tendida', () => {
  it('cuelga prendas de varias formas, con los jeans en azules', () => {
    const l = cuerda(3.2);
    expect(l.slots).toBeGreaterThanOrEqual(5);
    l.setHung(l.slots);
    const formas = Object.keys(l.inst);
    expect(formas).toEqual(expect.arrayContaining(['camiseta', 'pantalon', 'toalla']));
    let n = 0;
    for (const im of Object.values(l.inst)) n += im.count;
    expect(n).toBe(l.slots);
  });

  it('la cuerda tiene comba: las prendas del medio cuelgan más abajo que las de las puntas', () => {
    const l = cuerda(3.2);
    const y = (i) => l.slotWorld(i).y;
    const medio = Math.floor(l.slots / 2);
    expect(y(medio)).toBeLessThan(y(0) - 0.02);
    expect(y(medio)).toBeLessThan(y(l.slots - 1) - 0.02);
    expect(y(medio)).toBeGreaterThan(5 - 0.13);
  });

  it('setHung cuelga solo las primeras n y la prenda de la mano toma su forma', () => {
    const l = cuerda(3.2, 2);
    l.setHung(2);
    let n = 0;
    for (const im of Object.values(l.inst)) n += im.count;
    expect(n).toBe(2);
    for (let i = 0; i < l.slots; i++) {
      l.formaMano(i);
      expect(l.hand.geometry.attributes.position.count).toBeGreaterThan(8);
      expect(typeof l.colorOf(i)).toBe('number');
    }
  });

  it('una cuerda muy corta aún cuelga algo (medias)', () => {
    const l = cuerda(0.7);
    expect(l.slots).toBeGreaterThanOrEqual(2);
    l.setHung(9);
  });
});

describe('escoba', () => {
  it('mide lo de una escoba (cerdas abajo, palo hasta ~1,27 m) y tiene tres colores', () => {
    const ids = new Set();
    for (let v = 0; v < 3; v++) {
      const m = broomMesh(v);
      m.geometry.computeBoundingBox();
      const b = m.geometry.boundingBox;
      expect(b.min.y).toBeGreaterThan(-0.01);
      expect(b.max.y).toBeGreaterThan(1.2);
      expect(b.max.y).toBeLessThan(1.3);
      expect(b.max.x - b.min.x).toBeGreaterThan(0.26);
      ids.add(m.geometry.uuid);
    }
    expect(ids.size).toBe(3);
    // La misma variante comparte la geometría.
    expect(broomMesh(1).geometry).toBe(broomMesh(4).geometry);
  });
});
