// CAM-03: hueco en las copas sobre la línea de vista (render/vegetation.js
// HUECO_COPA). El shader se arma reemplazando trozos del de three.js: si una
// versión nueva de three los cambia, el reemplazo no haría nada y la copa
// volvería a tapar la cámara sin que nada fallara. Esto lo vigila.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HUECO_COPA, HUECO_RADIO } from '../../src/render/vegetation.js';

describe('hueco en las copas', () => {
  it('los trozos del shader estándar que se reemplazan siguen ahí', () => {
    const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
    expect(vertexShader).toContain('#include <project_vertex>');
    expect(fragmentShader).toContain('void main() {');
    expect(fragmentShader).toContain('#include <opaque_fragment>');
  });

  it('uniformes compartidos y radios con sentido', () => {
    expect(HUECO_COPA.cam.value).toBeInstanceOf(THREE.Vector3);
    expect(HUECO_COPA.foco.value).toBeInstanceOf(THREE.Vector3);
    expect(HUECO_COPA.radio.value).toBe(0); // apagado hasta que el juego lo pone
    expect(HUECO_RADIO.vehiculo).toBeGreaterThan(HUECO_RADIO.pie);
    expect(HUECO_RADIO.cono).toBeGreaterThan(0);
    expect(HUECO_RADIO.cono).toBeLessThan(1);
  });
});
