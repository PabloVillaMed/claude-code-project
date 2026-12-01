// Levantamiento de la Carrera 49 y la Carabobo (src/data/levantamiento,
// tanda 3 de zonas.json): los predios observados existen en el catastro del
// juego y la ciudad los arma con su fachada.
import { beforeAll, describe, expect, it } from 'vitest';
import CATASTRO from '../../src/data/catastro.json';
import ZONAS from '../../src/data/levantamiento/zonas.json';
import CARRERA_49 from '../../src/data/levantamiento/carrera-49.json';
import CARRERA_52 from '../../src/data/levantamiento/carrera-52.json';
import { generateCity } from '../../src/sim/cityLayout.js';

const observados = (z) => z.fachadas.flatMap((f) => f.predios.filter((p) => p.confianza !== 'pendiente'));

describe('levantamiento de la Carrera 49 y la Carabobo', () => {
  let city;
  beforeAll(() => {
    city = generateCity(4);
  }, 120000);

  it('los predios observados están en el catastro del juego, dentro de una zona de la tanda 3', () => {
    const lotes = new Map(CATASTRO.lotes.map((l) => [l[0], l]));
    const tanda3 = ZONAS.filter((q) => q.tanda === 3);
    for (const z of [CARRERA_49, CARRERA_52]) {
      for (const p of observados(z)) {
        const l = lotes.get(p.cbml);
        expect(l, p.cbml).toBeTruthy();
        expect(l[2].some(([, , , x, zz]) => tanda3.some((q) => x >= q.minX && x <= q.maxX && zz >= q.minZ && zz <= q.maxZ)), p.cbml).toBe(true);
      }
    }
  });

  it('casi todos los predios observados salen con su fachada del levantamiento', () => {
    const conFachada = new Set(city.buildings.filter((b) => b.survey && b.cbml).map((b) => b.cbml));
    for (const z of [CARRERA_49, CARRERA_52]) {
      const obs = observados(z);
      const n = obs.filter((p) => conFachada.has(p.cbml)).length;
      expect(n / obs.length).toBeGreaterThan(0.85);
    }
  });

  it('los árboles del lote arborizado de la Carabobo quedan en su sitio', () => {
    const arboles = CARRERA_52.calle.elementos.filter((e) => e.tipo === 'arbol');
    const puestos = arboles.filter((e) => city.props.some((p) => p.survey && p.type === 'tree' && p.x === e.x && p.z === e.z));
    expect(puestos.length).toBeGreaterThan(arboles.length * 0.8);
  });
});
