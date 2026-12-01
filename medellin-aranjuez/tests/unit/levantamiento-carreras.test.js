// Levantamiento de la Carrera 49 y la Carabobo (src/data/levantamiento,
// tandas 3, 4 y 5 de zonas.json): los predios observados existen en el
// catastro del juego y la ciudad los arma con su fachada.
import { beforeAll, describe, expect, it } from 'vitest';
import CATASTRO from '../../src/data/catastro.json';
import ZONAS from '../../src/data/levantamiento/zonas.json';
import CARRERA_49 from '../../src/data/levantamiento/carrera-49.json';
import CARRERA_52 from '../../src/data/levantamiento/carrera-52.json';
import CARRERA_49_SUR from '../../src/data/levantamiento/carrera-49-sur.json';
import CARRERA_52_SUR from '../../src/data/levantamiento/carrera-52-sur.json';
import CARRERA_49_SUR_T5 from '../../src/data/levantamiento/carrera-49-sur-t5.json';
import CARRERA_52_SUR_T5 from '../../src/data/levantamiento/carrera-52-sur-t5.json';
import { ZONAS as LEVANTAMIENTOS } from '../../src/sim/levantamiento.js';
import { generateCity } from '../../src/sim/cityLayout.js';

// Cada archivo con la tanda de las zonas que cubre.
const ARCHIVOS = [
  [CARRERA_49, 3],
  [CARRERA_52, 3],
  [CARRERA_49_SUR, 4],
  [CARRERA_52_SUR, 4],
  [CARRERA_49_SUR_T5, 5],
  [CARRERA_52_SUR_T5, 5],
];
const observados = (z) => z.fachadas.flatMap((f) => f.predios.filter((p) => p.confianza !== 'pendiente'));

describe('levantamiento de la Carrera 49 y la Carabobo', () => {
  let city;
  beforeAll(() => {
    city = generateCity(4);
  }, 120000);

  it('los predios observados están en el catastro del juego, dentro de una zona de su tanda', () => {
    const lotes = new Map(CATASTRO.lotes.map((l) => [l[0], l]));
    for (const [z, t] of ARCHIVOS) {
      const tanda = ZONAS.filter((q) => q.tanda === t);
      for (const p of observados(z)) {
        const l = lotes.get(p.cbml);
        expect(l, p.cbml).toBeTruthy();
        expect(l[2].some(([, , , x, zz]) => tanda.some((q) => x >= q.minX && x <= q.maxX && zz >= q.minZ && zz <= q.maxZ)), p.cbml).toBe(true);
      }
    }
  });

  it('ningún predio observado está en dos archivos, ni uno de las tandas 4 y 5 en otro archivo', () => {
    const nuevos = [CARRERA_49_SUR, CARRERA_52_SUR, CARRERA_49_SUR_T5, CARRERA_52_SUR_T5];
    const de = (z, todos) => z.fachadas.flatMap((f) => f.predios.filter((p) => todos || p.confianza !== 'pendiente').map((p) => [p.cbml, z.zona]));
    // Observados: uno por archivo (el viejo de la esquina de la 92 queda pendiente en la 49).
    const visto = new Map();
    for (const z of LEVANTAMIENTOS) for (const [c, zona] of de(z, false)) {
      expect(visto.get(c), `${c} en ${zona} y en ${visto.get(c)}`).toBeUndefined();
      visto.set(c, zona);
    }
    // Los de las tandas 4 y 5, observados o no, no están en ningún otro archivo.
    const viejos = new Map(LEVANTAMIENTOS.filter((z) => !nuevos.includes(z)).flatMap((z) => de(z, true)));
    const t4 = new Set();
    for (const z of nuevos) for (const [c, zona] of de(z, true)) {
      expect(viejos.get(c) ?? (t4.has(c) ? zona : undefined), `${c} repetido`).toBeUndefined();
      t4.add(c);
    }
    expect(LEVANTAMIENTOS).toContain(CARRERA_49_SUR);
    for (const z of nuevos) expect(LEVANTAMIENTOS).toContain(z);
  });

  it('las tandas 4 y 5 tienen sus zonas y no tocan las cajas de las tandas anteriores', () => {
    for (const [t, n] of [[4, 9], [5, 8]]) {
      const nuevas = ZONAS.filter((q) => q.tanda === t);
      expect(nuevas.length, `tanda ${t}`).toBeGreaterThanOrEqual(n);
      for (const q of nuevas) for (const v of ZONAS.filter((o) => (o.tanda ?? 1) < t)) {
        const cruza = q.minX < v.maxX && q.maxX > v.minX && q.minZ < v.maxZ && q.maxZ > v.minZ;
        expect(cruza, `${q.id} cruza ${v.id}`).toBe(false);
      }
    }
  });

  it('casi todos los predios observados salen con su fachada del levantamiento', () => {
    const conFachada = new Set(city.buildings.filter((b) => b.survey && b.cbml).map((b) => b.cbml));
    // Lotes que el juego levanta: algunos lotes angostos de la Carabobo (tanda 5)
    // meten su frente del catastro en el andén y no se levantan; esos no cuentan.
    const enJuego = new Set(city.buildings.filter((b) => b.cbml && !b.gone).map((b) => b.cbml));
    for (const [z] of ARCHIVOS) {
      const todos = observados(z);
      if (!todos.length) continue;
      const obs = todos.filter((p) => enJuego.has(p.cbml));
      expect(obs.length / todos.length, z.zona).toBeGreaterThan(0.8);
      const n = obs.filter((p) => conFachada.has(p.cbml)).length;
      expect(n / obs.length, z.zona).toBeGreaterThan(0.85);
    }
  });

  it('los árboles observados (lote arborizado y talud de la Carabobo, parques y taludes de la 49) quedan en su sitio', () => {
    for (const z of [CARRERA_52, CARRERA_52_SUR, CARRERA_49_SUR, CARRERA_49_SUR_T5, CARRERA_52_SUR_T5]) {
      const arboles = z.calle.elementos.filter((e) => e.tipo === 'arbol');
      const puestos = arboles.filter((e) => city.props.some((p) => p.survey && p.type === 'tree' && p.x === e.x && p.z === e.z));
      expect(puestos.length, z.zona).toBeGreaterThan(arboles.length * 0.8);
    }
  });
});
