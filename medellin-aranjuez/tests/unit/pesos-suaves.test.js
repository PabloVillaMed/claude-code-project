// Pesos de piel más suaves en los brazos (render/pesosSuaves.js): la
// transición entre huesos se ensancha, los pesos siguen sumando 1 y lo que no
// es del brazo (dedos, piernas) queda igual.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { suavizarPesos } from '../../src/render/pesosSuaves.js';

/**
 * Tubo a lo largo de X (anillos de 4 vértices cada 2 cm) con un cambio seco
 * de peso en x = 0: antes hueso A, después hueso B. Las costuras duplican el
 * primer vértice de cada anillo (como las de la UV).
 */
function tubo(huesoA, huesoB, anillos = 40) {
  const pos = [];
  const si = [];
  const sw = [];
  const idx = [];
  const lados = 5; // 4 + la costura
  for (let r = 0; r < anillos; r++) {
    const x = (r - anillos / 2) * 0.02;
    for (let k = 0; k < lados; k++) {
      const a = ((k % 4) / 4) * Math.PI * 2;
      pos.push(x, Math.cos(a) * 0.04, Math.sin(a) * 0.04);
      si.push(x < 0 ? huesoA : huesoB, 0, 0, 0);
      sw.push(1, 0, 0, 0);
    }
  }
  for (let r = 0; r < anillos - 1; r++) {
    for (let k = 0; k < lados - 1; k++) {
      const a = r * lados + k;
      const b = (r + 1) * lados + k;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx);
  return g;
}

const huesos = ['Bip01_L_UpperArm', 'Bip01_L_Forearm', 'Bip01_L_Finger0', 'Bip01_L_Thigh'].map((name) => ({ name }));

describe('pesos suaves en los brazos', () => {
  it('el codo pasa de un hueso al otro en varios anillos, no de golpe', () => {
    const g = tubo(0, 1);
    expect(suavizarPesos(g, huesos)).toBeGreaterThan(0);
    const si = g.attributes.skinIndex;
    const sw = g.attributes.skinWeight;
    const pos = g.attributes.position;
    const mezclados = new Set();
    for (let i = 0; i < pos.count; i++) {
      let s = 0;
      let deB = 0;
      for (let k = 0; k < 4; k++) {
        s += sw.getComponent(i, k);
        if (si.getComponent(i, k) === 1) deB += sw.getComponent(i, k);
      }
      expect(Math.abs(s - 1)).toBeLessThan(1e-5);
      if (deB > 0.02 && deB < 0.98) mezclados.add(pos.getX(i).toFixed(3));
    }
    // Antes solo el anillo de la frontera; ahora varios a cada lado.
    expect(mezclados.size).toBeGreaterThanOrEqual(4);
  });

  it('los vértices duplicados por las costuras quedan con los mismos pesos', () => {
    const g = tubo(0, 1);
    suavizarPesos(g, huesos);
    const sw = g.attributes.skinWeight;
    const si = g.attributes.skinIndex;
    for (let r = 0; r < 40; r++) {
      const a = r * 5;
      const b = r * 5 + 4;
      for (let k = 0; k < 4; k++) {
        expect(si.getComponent(a, k)).toBe(si.getComponent(b, k));
        expect(sw.getComponent(a, k)).toBeCloseTo(sw.getComponent(b, k), 6);
      }
    }
  });

  it('lo que mezcla un hueso que no es del brazo (dedos, piernas) no se toca', () => {
    for (const [a, b] of [[1, 2], [3, 3]]) {
      const g = tubo(a, b);
      const antes = Array.from(g.attributes.skinWeight.array);
      const ia = Array.from(g.attributes.skinIndex.array);
      expect(suavizarPesos(g, huesos)).toBe(0);
      expect(Array.from(g.attributes.skinWeight.array)).toEqual(antes);
      expect(Array.from(g.attributes.skinIndex.array)).toEqual(ia);
    }
  });
});
