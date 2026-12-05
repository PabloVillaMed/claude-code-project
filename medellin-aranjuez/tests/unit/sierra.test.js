// Bordes en diente de sierra: anillos cerrados sin muesca, lotes compartidos
// entre el andén y el patio, y jardineras del parque sin la escalera de 1 m.
import { describe, expect, it } from 'vitest';
import { simplifyClosed } from '../../src/render/drape.js';
import { anillosJardinera, bordeManzana, loteDibujo } from '../../src/render/cityRenderer.js';
import { roomCuts } from '../../src/render/baseBuilder.js';
import { distToPolyEdge, pointInPoly, polyArea } from '../../src/sim/geom2d.js';
import { city } from './helpers.js';

/** Cuadrado de 20 m con el lado de abajo en escalera; el anillo empieza a mitad de la escalera. */
function cuadradoEscalonado() {
  const abajo = [];
  for (let x = 0; x < 20; x += 2) abajo.push([x, (x / 2) % 2 ? 0.4 : 0], [x + 2, (x / 2) % 2 ? 0.4 : 0]);
  const r = [...abajo, [20, 20], [0, 20]];
  // Rotado: el vértice 0 queda en medio del lado de abajo.
  return [...r.slice(5), ...r.slice(0, 5)];
}

describe('simplifyClosed', () => {
  it('no deja muesca donde empieza el anillo y conserva las esquinas', () => {
    const r = cuadradoEscalonado();
    const s = simplifyClosed(r, 0.55);
    expect(s.length).toBeLessThanOrEqual(5);
    for (const c of [[20, 20], [0, 20]]) expect(s.some(([x, z]) => x === c[0] && z === c[1])).toBe(true);
    for (const [x, z] of r) expect(distToPolyEdge(x, z, s)).toBeLessThanOrEqual(0.55 + 1e-9);
  });

  it('respeta los vértices fijos', () => {
    const r = cuadradoEscalonado();
    const s = simplifyClosed(r, 0.55, (_, i) => i === 3);
    expect(s).toContain(r[3]);
  });
});

describe('lotes para dibujar', () => {
  it('los huecos de los cuartos quedan adentro y el lote no se sale del borde', () => {
    const c = city();
    const cuts = roomCuts(c, 4);
    let simpl = 0;
    let total = 0;
    for (const b of c.blocks) {
      if (b.type !== 'residencial') continue;
      const borde = bordeManzana(b);
      b.lots.forEach((l, li) => {
        const h = cuts.holes.get(`${b.id}:${li}`) ?? [];
        const r = loteDibujo(l, h, borde);
        total++;
        if (r !== l) simpl++;
        for (const hh of h) for (const [x, z] of hh) expect(pointInPoly(x, z, r)).toBe(true);
        for (const [x, z] of r) expect(pointInPoly(x, z, borde) || distToPolyEdge(x, z, borde) < 1e-6).toBe(true);
        expect(Math.abs(Math.abs(polyArea(r)) - Math.abs(polyArea(l)))).toBeLessThanOrEqual(0.03 * Math.abs(polyArea(l)) + 1e-9);
      });
    }
    expect(simpl / total).toBeGreaterThan(0.8);
  });
});

describe('jardineras del parque', () => {
  it('el contorno suavizado encierra casi la misma área que las celdas', () => {
    const J = city().props.find((p) => p.type === 'jardineras');
    expect(J).toBeTruthy();
    const A = anillosJardinera(J);
    expect(A?.length).toBeGreaterThan(0);
    const area = A.reduce((acc, a) => acc + (a.hueco ? -1 : 1) * Math.abs(a.area), 0);
    expect(Math.abs(area - J.celdas.length) / J.celdas.length).toBeLessThan(0.02);
    // Cada anillo tiene muchos menos vértices que lados de 1 m.
    for (const a of A) expect(a.r.length).toBeLessThan(80);
  });
});
