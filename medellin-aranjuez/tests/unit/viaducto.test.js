// Puente de la Madre Laura (sim/viaducto.js): tablero elevado sobre el río,
// rampas que nacen a ras del suelo y dos niveles en el mismo (x, z).
import { beforeAll, describe, expect, it } from 'vitest';
import { generateCity } from '../../src/sim/cityLayout.js';
import { RIVER, deckAt, groundHeight, insideMap, onRoad, riverDistance, roadAt, terrainHeight, viaducto } from '../../src/sim/terrain.js';
import { ELEVADO, perfil } from '../../src/sim/viaducto.js';
import { LIBRE_PILAS, puntoTramo } from '../../src/sim/viaductoLayout.js';
import { createVehicleState } from '../../src/sim/vehiclePhysics.js';

const V = viaducto();

/** Muestras (cada metro) de todos los tramos: {t, s, x, z, h, clear}. */
function muestras() {
  const out = [];
  for (const t of V.tramos) {
    for (let s = 0; s <= t.len; s += 1) {
      const p = puntoTramo(t, s);
      out.push({ t, s, x: p.x, z: p.z, ...perfil(t, s) });
    }
  }
  return out;
}
const M = muestras();

describe('viaducto de la Madre Laura', () => {
  // La ciudad registra el tablero como estructura caminable.
  beforeAll(() => generateCity(4), 120000);

  it('cruza el río por encima: unos 20 m sobre el agua y el cauce abierto debajo', () => {
    const sobreRio = M.filter((m) => riverDistance(m.x, m.z) < RIVER.half - 2);
    expect(sobreRio.length).toBeGreaterThan(20);
    for (const m of sobreRio) {
      expect(m.clear).toBeGreaterThan(15);
      expect(m.clear).toBeLessThan(30);
      // El río corre por debajo: el terreno está excavado, no es calzada.
      expect(terrainHeight(m.x, m.z)).toBeLessThan(m.h - 15);
    }
  });

  it('dos niveles en el mismo punto: el tablero desde arriba, el suelo desde abajo', () => {
    const m = M.find((q) => riverDistance(q.x, q.z) < 5);
    const suelo = terrainHeight(m.x, m.z);
    expect(groundHeight(m.x, m.z, suelo + 0.5)).toBeLessThan(suelo + 1);
    expect(groundHeight(m.x, m.z, m.h + 0.2)).toBeCloseTo(m.h, 3);
    // Sin altura (props, cámara): el suelo.
    expect(groundHeight(m.x, m.z)).toBeLessThan(suelo + 1);
    // El tablero sigue siendo calzada (tráfico, policía, pruebas de vía).
    expect(onRoad(m.x, m.z)).toBe(true);
  });

  it('nace a ras del suelo y, donde va elevado, no pasa del 8 % de pendiente', () => {
    // (A ras del suelo sigue el terreno, que en Castilla y Aranjuez es más empinado.)
    for (const t of V.tramos) {
      for (let k = 1; k < t.h.length; k++) if (t.clear[k] > ELEVADO && t.clear[k - 1] > ELEVADO) expect(Math.abs(t.h[k] - t.h[k - 1]) / t.paso).toBeLessThan(0.08);
    }
    // Las vías del suelo que llegan al viaducto lo encuentran a su altura.
    const anclas = M.filter((m) => m.s === 0 && roadAt(m.x, m.z, 0, (sg) => sg.via < 0));
    expect(anclas.length).toBeGreaterThan(3);
  });

  it('las calles que pasan por debajo caben (dentro del mapa jugable)', () => {
    for (const m of M) {
      if (m.clear <= ELEVADO || m.s < 8 || m.s > m.t.len - 8 || !insideMap(m.x, m.z)) continue;
      const r = roadAt(m.x, m.z, 0, (sg) => sg.via < 0 && sg.l2 > 1e-6);
      if (r) expect(m.clear).toBeGreaterThan(LIBRE_PILAS);
    }
  });

  it('un carro que nace sobre el tablero queda arriba, no debajo', () => {
    const m = M.find((q) => q.clear > 10 && !roadAt(q.x, q.z, 0, (sg) => sg.via < 0));
    expect(deckAt(m.x, m.z, 0)).not.toBeNull();
    const v = createVehicleState('taxi', m.x, m.z, 0, groundHeight);
    expect(v.y).toBeCloseTo(m.h, 2);
  });
});
