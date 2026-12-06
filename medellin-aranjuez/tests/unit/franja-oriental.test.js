// Franja oriental del mapa (scripts/mapa/extender.mjs y sim/cityLayout.js
// agregarFranja): el mapa llega a la Carrera 45 con el carril del Metroplús,
// la estación Berlín y Las Esmeraldas, sin cambiar la ciudad de siempre.
import { describe, expect, it } from 'vitest';
import { city } from './helpers.js';
import { FRANJAS, MAPA, MAP_MAX_X, roadAt } from '../../src/sim/terrain.js';
import { RoadGraph } from '../../src/sim/roadNav.js';
import { RUTA, circuitoRuta, paradasRuta } from '../../src/sim/rutasBus.js';

const c = city();
const FRANJA = FRANJAS[0];
const SUR = FRANJAS[1];
const lugar = (osm) => MAPA.places.find((p) => p.osm === osm);

describe('franja oriental', () => {
  it('el mapa guarda cuánto había antes y lo nuevo va al final', () => {
    expect(FRANJA).toBeTruthy();
    expect(MAP_MAX_X).toBeGreaterThan(FRANJA.borde + 150);
    expect(FRANJA.nombre).toBe('oriente');
    for (const [k, n] of [['nodes', 'nodos'], ['edges', 'vias'], ['blocks', 'manzanas'], ['buildings', 'edificios']]) expect(SUR[n], k).toBeGreaterThan(FRANJA[n]);
    // Las vías nuevas cuelgan de la red: el carril del Metroplús sigue de largo hasta Berlín.
    expect(MAPA.edges.slice(FRANJA.vias, SUR.vias).some((e) => e.name === 'Metroplús')).toBe(true);
  });

  it('la franja tiene casas y calles, todas después de las de siempre', () => {
    const k = c.buildings.findIndex((b) => b.franja);
    expect(k).toBeGreaterThan(0);
    expect(c.buildings.slice(k).every((b) => b.franja)).toBe(true);
    expect(c.buildings.length - k).toBeGreaterThan(500);
    // (Las de la oriental antes que las del sur: al oriente del borde viejo o al sur del otro.)
    expect(c.buildings.slice(k).every((b) => b.frame.x > FRANJA.borde - 80 || b.frame.z > SUR.borde - 80)).toBe(true);
    expect(c.bounds.maxX).toBe(MAP_MAX_X);
  });

  it('el Metroplús va del parque a Berlín y Las Esmeraldas y para en la estación Berlín', () => {
    const berlin = c.props.find((p) => p.type === 'estacionMetroplus' && p.osm === 'w935815213');
    expect(berlin).toBeTruthy();
    // En el separador: ni la estación ni su rampa sobre el carril.
    const [x, z, ux, uz, hu, hv] = berlin.collider.obb;
    for (let s = -hu; s <= hu + 9; s += 1) for (const t of [-hv, 0, hv]) expect(roadAt(x + ux * s - uz * t, z + uz * s + ux * t)).toBeNull();
    const g = new RoadGraph(c);
    const path = circuitoRuta(g, RUTA.metroplus);
    expect(path).toBeTruthy();
    const pasa = (q, r) => path.some((n) => Math.hypot(g.nodes[n].x - q.x, g.nodes[n].z - q.z) < r);
    expect(pasa(lugar('w935436231'), 60)).toBe(true); // Las Esmeraldas
    // Por el carril junto a Berlín en los dos sentidos.
    const cerca = path.filter((n) => Math.abs(g.nodes[n].z - berlin.z) < 80 && Math.abs(g.nodes[n].x - berlin.x) < 15);
    expect(cerca.length).toBeGreaterThanOrEqual(2);
    expect(paradasRuta(c, g, RUTA.metroplus).some((p) => Math.hypot(p.x - berlin.x, p.z - berlin.z) < 1)).toBe(true);
  });
});
