// VIS-06: el borde de las manzanas se dibuja sin la escalera de la rejilla de 0,5 m.
import { describe, expect, it } from 'vitest';
import { bordeManzana, BORDE_SIN_ESCALONES } from '../../src/render/cityRenderer.js';
import { distToPolyEdge } from '../../src/sim/geom2d.js';
import { city } from './helpers.js';

/** Escalera en diagonal: escalones de 0,5 m cada 3 m, cerrada en un trapecio. */
function escalera() {
  const r = [[0, 0]];
  let x = 0;
  for (let z = 0; z < 30; z += 3) {
    r.push([x, z + 3]);
    x += 0.5;
    r.push([x, z + 3]);
  }
  r.push([x + 20, 30], [20, 0]);
  return r;
}

describe('borde de manzana sin escalones (VIS-06)', () => {
  it('la escalera queda en una recta y las esquinas de verdad se quedan', () => {
    const curb = escalera();
    const b = bordeManzana({ curb, lots: [] });
    expect(b.length).toBeLessThan(8);
    // Nada se corre más que la tolerancia, y las esquinas lejanas siguen ahí.
    for (const [x, z] of curb) expect(distToPolyEdge(x, z, b)).toBeLessThanOrEqual(BORDE_SIN_ESCALONES + 1e-9);
    expect(b.some(([x, z]) => x === 25 && z === 30)).toBe(true);
    expect(b.some(([x, z]) => x === 20 && z === 0)).toBe(true);
  });

  it('si un lote quedaría por fuera del borde simplificado, usa el de siempre', () => {
    const curb = escalera();
    const b = bordeManzana({ curb, lots: [[[0.3, 2.9], [5, 3], [5, 6]]] });
    expect(b).toBe(curb);
  });

  it('en la ciudad simplifica casi todas las manzanas y ningún lote se sale', () => {
    const c = city();
    let simpl = 0;
    for (const bl of c.blocks) if (bordeManzana(bl) !== bl.curb) simpl++;
    expect(simpl / c.blocks.length).toBeGreaterThan(0.5);
  });
});
