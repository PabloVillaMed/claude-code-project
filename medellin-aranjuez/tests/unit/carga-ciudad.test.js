// Suma de control de la ciudad generada: la generación se aceleró (rejillas
// para las búsquedas cercanas, geometría 2D sin asignaciones) y debe dar la
// MISMA ciudad, bit a bit, con el mismo orden de llamadas al generador
// aleatorio. Si un cambio a propósito altera la ciudad, la prueba imprime las
// sumas nuevas para actualizarlas aquí.
import { describe, expect, it } from 'vitest';
import { generateCity } from '../../src/sim/cityLayout.js';
import { city } from './helpers.js';

/** Suma de control de un grafo de objetos: claves, textos y los 64 bits de cada número. */
function checksum(root) {
  let h1 = 0x811c9dc5 | 0;
  let h2 = 0x9e3779b9 | 0;
  const f64 = new Float64Array(1);
  const u32 = new Uint32Array(f64.buffer);
  const mix = (v) => {
    h1 = Math.imul(h1 ^ v, 0x01000193);
    h2 = Math.imul(h2 ^ (v >>> 0), 0x85ebca6b) ^ (h2 >>> 13);
  };
  const str = (s) => {
    mix(s.length);
    for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i));
  };
  // Objetos repetidos (o ciclos) se cuentan por su número de aparición.
  const seen = new Map();
  const walk = (v) => {
    const t = typeof v;
    if (t === 'number') {
      f64[0] = v;
      mix(1);
      mix(u32[0]);
      mix(u32[1]);
    } else if (t === 'string') {
      mix(2);
      str(v);
    } else if (t === 'boolean') mix(v ? 3 : 4);
    else if (v === null) mix(5);
    else if (v === undefined) mix(6);
    else if (t === 'function') mix(7);
    else if (t === 'object') {
      if (seen.has(v)) {
        mix(8);
        mix(seen.get(v));
        return;
      }
      seen.set(v, seen.size);
      if (v instanceof Map) {
        mix(9);
        for (const [k, x] of v) {
          walk(k);
          walk(x);
        }
      } else if (v instanceof Set) {
        mix(10);
        for (const x of v) walk(x);
      } else if (Array.isArray(v) || ArrayBuffer.isView(v)) {
        mix(11);
        mix(v.length);
        for (let i = 0; i < v.length; i++) walk(v[i]);
      } else {
        mix(12);
        for (const k of Object.keys(v)) {
          str(k);
          walk(v[k]);
        }
      }
    }
  };
  walk(root);
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

const PARTS = ['buildings', 'props', 'parkedVehicles', 'blocks', 'pois', 'collision', 'metro'];

// Sumas de la ciudad tal como salía antes de acelerar la generación (al
// agregar locales o calles cambian edificios, lugares, utilería y colisión:
// se actualizan aquí después de revisar que lo demás quedó igual).
// 3.6: el asiento en la loma (sim/buildingBases.js) cambia edificios (fachadas
// escalonadas en tramos, pisos al nivel del andén), utilería (escalas) y
// colisión; manzanas, carros parqueados, lugares y metro siguen iguales.
// 3.6: las discotecas, bares y la fonda de la 92 crecen y se puede entrar
// (sim/interiors.js): cambian edificios (huellas nuevas, vecinos tumbados),
// utilería (lo que quedaba debajo y frente a las puertas), lugares (la
// puerta de los que se corrieron) y colisión (el cascarón hueco y lo de
// adentro); manzanas, carros parqueados y metro siguen iguales. Mientras
// INTERIORES_ACTIVOS sea false, las sumas son las del asiento en la loma solo.
// 3.8: los comercios del día a día a los que se entra (sim/interiors.js
// armarLocal, city.locales): cambian edificios (el `local` de los que se
// abren), utilería (las sillas y canastas que estaban frente a su puerta: 19
// menos en la semilla 4, 8 en la 7) y colisión (el cascarón hueco con su
// mostrador y lo de adentro); manzanas, carros parqueados, lugares, metro y
// el número de edificios siguen iguales.
// 3.9: el alumbrado típico de Medellín (sim/alumbrado.js): cada poste de redes
// lleva su luminaria (luzRot, via) y, al final, sobran los faroles sueltos de
// las cuadras que ya alumbran los postes, los pegados a un poste, los que no
// tienen vía al frente y los de la punta de una calle ciega (3333 menos en la
// semilla 4, 3341 en la 7; los que quedan dicen su tipo de vía y apuntan
// perpendiculares al eje). Cambian utilería y colisión (sus cajas); edificios,
// carros parqueados, manzanas, lugares y metro siguen iguales.
// (Zona piloto del catastro, docs/FACHADAS.md: cambian solo los edificios, la
// utilería y las colisiones de esa zona; el resto del mapa es idéntico.)
// El viaducto de la Madre Laura quita los postes de redes, las alcantarillas
// y un paradero de sus vías, tumba las casas que quedaban en el cauce del río
// y suma sus barreras y pilas a las colisiones. La Carrera 49 y la Carabobo
// (tanda 3) cambian sus zonas (con dos filas de árboles en el lote arborizado
// de la Carabobo), ocho edificios del final de la lista (su
// fachada y sus escalones) y seis vendedores ambulantes de la Calle 92.
// La tanda 4 (Carrera 49 de la Calle 90 a la 86 y Carabobo de la 89 a la 82)
// cambia sus zonas (con los árboles del talud de la Carabobo), quince edificios
// del final de la lista (y sus escalones), las casas viejas que pisan los lotes
// del borde de sus cajas y unos quince vendedores ambulantes (su sorteo gasta
// otros intentos); carros, lugares y metro iguales.
// La tanda 5 (Carrera 49 de la Calle 86 a la 81 y Carabobo de la 82 al borde
// del mapa, con los árboles de los lotes sin casas) cambia sus zonas,
// seis predios de la tanda 4 que ya se observaron, unos cuarenta edificios
// del final de la lista (su fachada y sus escalones), cuatro casas viejas que
// pisan los lotes del borde de sus cajas y sus matas; vendedores, carros,
// lugares y metro iguales.
// Las bancas del Parque de Aranjuez (sim/bancasParque.js) reemplazan el anillo
// de diez bancas genéricas: cambian la utilería (33 piezas más en la semilla 4
// y 34 en la 7) y sus colisiones; edificios, carros, manzanas, lugares y metro
// iguales. El lote de la manzana del parque va de losas (block.piso): cambian
// solo las manzanas. Las canecas y las dos casetas del parque (que corren un par
// de sillas) cambian otra vez la utilería y sus colisiones (10 piezas más).
// Sin vegetación dentro de la estación del Metroplús (ni árboles pegados a su
// techo) ni suelta en los senderos y el lote de losas del parque (24 piezas
// menos en la semilla 4 y 14 en la 7), y las jardineras con colisión: cambian la
// utilería y las colisiones.
// Sin parches de pasto suelto en la manzana del parque (se regaban sobre el
// sendero): cambia solo la utilería (7 piezas menos en la semilla 4 y 10 en la 7).
// Los troncos dibujados de los árboles (city.troncos, CAM-01: solo atajan al
// jugador y a la cámara) cambian solo la suma de toda la ciudad; las partes,
// la colisión incluida, siguen iguales.
// VIS-04: los árboles de andén guardan el giro del sardinel (`alcorque`, para
// dibujar su cuadro de concreto): cambia solo la utilería (los mismos árboles en
// el mismo sitio, con un campo más); la colisión y lo demás siguen iguales.
// Estación del Metroplús (5 dic): se asienta en la loma (altura e inclinación)
// y su colisión es por partes (andén caminable, paredes, taquilla y barandas):
// cambian la utilería y la colisión; lo demás sigue igual.
// Publicidad (5 dic, sim/publicidad.js): el tótem del parque, paraderos con
// techo y vallas de azotea se ponen al final y sin azar: 20 piezas más en la
// semilla 4 y 21 en la 7; cambian la utilería y la colisión, lo demás no.
// Franja oriental (5 dic, scripts/mapa/extender.mjs): el mapa llega hasta la
// Carrera 45 (Berlín y Las Esmeraldas). Lo de siempre se genera primero con
// el mapa viejo (sim/terrain.js mapaViejo) y la franja va al final con su
// propio azar: las casas, la utilería y las motos de antes son las mismas
// (salvo las del borde viejo que quedaban sobre una calzada nueva). Cambian
// todas las listas (crecen) y la colisión; lugares y metro siguen iguales.
// Franja sur (6 dic): el mapa llega hasta la estación Manrique. Igual que la
// oriental: crecen edificios, utilería y motos, cambian manzanas (las del
// borde que toman su forma real) y colisión; lugares y metro siguen iguales.
// Las casas viejas que quedaban sobre el andén de una manzana que tomó su
// forma real se tumban (17 en la semilla 4, contando las de la franja oriental).
const EXPECTED = {
  4: {
    all: '7973bdeee01c1b82',
    counts: [20405, 26128, 316],
    buildings: '04b39ca1fb91ed8d',
    props: '4fb04970ae307630',
    parkedVehicles: '20d4ee478c9b0f02',
    blocks: '0253e50735103cd2',
    pois: '9128ba9dab3b48ab',
    collision: '0afbc18b32c7194d',
    metro: '8ef5eeef08119bb0',
  },
  7: {
    all: '6afadbc577a2d68b',
    counts: [20394, 26659, 323],
    buildings: 'ded25c62fa540abd',
    props: '90742a1e99ca5219',
    parkedVehicles: '8e9b7d531c47bcd5',
    blocks: '0253e50735103cd2',
    pois: '8fe2228e1e02b2da',
    collision: 'f36fd6f1ec869261',
    metro: '8ef5eeef08119bb0',
  },
};

function summary(c) {
  const out = { all: checksum(c), counts: [c.buildings.length, c.props.length, c.parkedVehicles.length] };
  for (const k of PARTS) out[k] = checksum(c[k]);
  return out;
}

describe('carga: la ciudad generada no cambia', () => {
  it('la suma de control es estable (misma ciudad en dos corridas)', () => {
    expect(checksum({ a: [1, -0, NaN, 'x'], b: new Map([[1, 2]]) })).toBe(checksum({ a: [1, -0, NaN, 'x'], b: new Map([[1, 2]]) }));
    expect(checksum([0])).not.toBe(checksum([-0]));
    expect(checksum([0.1 + 0.2])).not.toBe(checksum([0.3]));
  });

  it('semilla 4 (la del juego): idéntica, parte por parte', () => {
    const got = summary(city());
    if (got.all !== EXPECTED[4].all) console.log('ciudad semilla 4:', JSON.stringify(got));
    expect(got).toEqual(EXPECTED[4]);
  });

  it('semilla 7: idéntica, parte por parte', () => {
    const got = summary(generateCity(7));
    if (got.all !== EXPECTED[7].all) console.log('ciudad semilla 7:', JSON.stringify(got));
    expect(got).toEqual(EXPECTED[7]);
  }, 120000);
});
