// Rutas de bus y Metroplús (sim/rutasBus.js) y remolque articulado (sim/articulado.js).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { city } from './helpers.js';
import { RoadGraph, linkAllowed } from '../../src/sim/roadNav.js';
import { BUS, EMPRESAS, RUTAS, circuitoRuta, largoCircuito, nodoDeParada, paradaAdelante, paradasDe, paradasRuta } from '../../src/sim/rutasBus.js';
import { ARTICULADOS, crearRemolque, pasoRemolque } from '../../src/sim/articulado.js';
import { VEHICLE_VARIANTS } from '../../src/sim/vehicleVariants.js';
import { vehicleSpec } from '../../src/sim/vehiclePhysics.js';
import { forwardX, forwardZ } from '../../src/sim/math.js';

const c = city();
const g = new RoadGraph(c);

describe('rutas de bus', () => {
  it('cada ruta tiene empresa, variante de bus y un circuito cerrado por vías permitidas', () => {
    for (const r of RUTAS) {
      expect(EMPRESAS[r.empresa]).toBeTruthy();
      expect(VEHICLE_VARIANTS[r.variante]?.type).toBe('buseta');
      const path = circuitoRuta(g, r);
      let contra = 0;
      expect(path, r.id).toBeTruthy();
      expect(path[0]).toBe(path[path.length - 1]);
      for (let i = 1; i < path.length; i++) {
        const l = g.link(path[i - 1], path[i]);
        expect(l, `${r.id} ${i}`).toBeTruthy();
        // (Contravía solo si no hay otra salida: pocas veces.)
        if (!g.nodes[path[i - 1]].links.some((k) => k.node === path[i] && linkAllowed(g, k))) contra++;
      }
      expect(contra, r.id).toBeLessThanOrEqual(3);
      // Ni cortísimo ni absurdo (el mapa tiene ~2 km de lado).
      const L = largoCircuito(g, path);
      expect(L).toBeGreaterThan(400);
      expect(L).toBeLessThan(9000);
    }
  });

  it('el circuito pasa por el nodo de la red de cada punto de su recorrido (o junto a él; a menos de 200 m)', () => {
    for (const r of RUTAS) {
      const path = circuitoRuta(g, r);
      for (const [x, z] of r.via) {
        const n = nodoDeParada(g, x, z, !!r.estaciones);
        // (O muy cerca: una vuelta en U en una calle angosta se recorta.)
        const cerca = Math.min(...path.map((id) => Math.hypot(g.nodes[id].x - g.nodes[n].x, g.nodes[id].z - g.nodes[n].z)));
        expect(cerca, `${r.id} ${x},${z}`).toBeLessThan(60);
        expect(Math.hypot(g.nodes[n].x - x, g.nodes[n].z - z)).toBeLessThan(200);
      }
    }
  });

  it('el Metroplús para en sus estaciones y los buses en los paraderos de la derecha', () => {
    expect(paradasDe(c, true).length).toBeGreaterThanOrEqual(1);
    expect(paradasDe(c, false).length).toBeGreaterThanOrEqual(8);
    // Bus mirando a -Z (rumbo 0): adelante -Z, derecha +X.
    const s = { x: 0, z: 0, heading: 0 };
    expect(forwardX(0)).toBeCloseTo(0);
    expect(forwardZ(0)).toBeCloseTo(-1);
    const derecha = { x: 4, z: -12 };
    const izquierda = { x: -4, z: -10 };
    const atras = { x: 4, z: 8 };
    expect(paradaAdelante(s, [izquierda, atras, derecha])?.p).toBe(derecha);
    expect(paradaAdelante(s, [izquierda])).toBe(null);
    expect(paradaAdelante(s, [izquierda], null, true)?.p).toBe(izquierda);
    expect(paradaAdelante(s, [derecha], derecha)).toBe(null);
    expect(BUS.hasta).toBeGreaterThan(BUS.desde);
    // Cada ruta tiene dónde parar a lo largo de su recorrido (cada ~BUS.cada m).
    for (const r of RUTAS) {
      const ps = paradasRuta(c, g, r);
      const L = largoCircuito(g, circuitoRuta(g, r));
      expect(ps.length, r.id).toBeGreaterThanOrEqual(r.estaciones ? 1 : Math.floor(L / BUS.cada / 2));
    }
  });
});

describe('Metroplús articulado', () => {
  const cfg = ARTICULADOS.metroplus;

  it('el remolque va en línea detrás y se arrastra al girar', () => {
    const s = { x: 0, z: 0, heading: 0 };
    const r = crearRemolque(s, cfg);
    // Detrás = +Z con rumbo 0.
    expect(r.az).toBeCloseTo(cfg.tornamesa + cfg.eje);
    expect(r.rel).toBe(0);
    // Recto: sigue en línea.
    for (let i = 0; i < 50; i++) {
      s.z += forwardZ(s.heading) * 0.3;
      s.x += forwardX(s.heading) * 0.3;
      pasoRemolque(s, r);
    }
    expect(Math.abs(r.rel)).toBeLessThan(1e-6);
    // Curva a la izquierda (rumbo creciente): el remolque queda quebrado y
    // luego se endereza al seguir recto.
    for (let i = 0; i < 40; i++) {
      s.heading += 0.02;
      s.x += forwardX(s.heading) * 0.3;
      s.z += forwardZ(s.heading) * 0.3;
      pasoRemolque(s, r);
    }
    const quiebre = r.rel;
    expect(Math.abs(quiebre)).toBeGreaterThan(0.1);
    expect(Math.abs(quiebre)).toBeLessThanOrEqual(cfg.quiebre + 1e-9);
    for (let i = 0; i < 200; i++) {
      s.x += forwardX(s.heading) * 0.3;
      s.z += forwardZ(s.heading) * 0.3;
      pasoRemolque(s, r);
    }
    expect(Math.abs(r.rel)).toBeLessThan(Math.abs(quiebre) * 0.2);
    // El eje siempre a la distancia de la tornamesa.
    const hx = s.x + cfg.tornamesa * Math.sin(s.heading);
    const hz = s.z + cfg.tornamesa * Math.cos(s.heading);
    expect(Math.hypot(r.ax - hx, r.az - hz)).toBeCloseTo(cfg.eje, 6);
  });

  it('las medidas del juego son las del guion de Blender', () => {
    const py = fs.readFileSync(new URL('../../assets-src/vehiculos/buses.py', import.meta.url), 'utf8');
    const m = py.match(/METRO = \{'L': ([\d.]+), 'W': ([\d.]+), 'ejes': \(([\d.]+), (-[\d.]+)\), 'tornamesa': (-[\d.]+), 'remolque': ([\d.]+), 'eje_remolque': (-[\d.]+)\}/);
    expect(m).toBeTruthy();
    const [, , , , , torna, largo, eje] = m.map(Number);
    expect(cfg.tornamesa).toBeCloseTo(-torna);
    expect(cfg.eje).toBeCloseTo(-eje);
    expect(cfg.hasta).toBeCloseTo(0.45 + largo);
    // Física: el cuerpo de adelante.
    expect(vehicleSpec('buseta', 'metroplus').length).toBeGreaterThan(11);
    expect(vehicleSpec('buseta', 'bus_urbano').wheelBase).toBeCloseTo(5.45);
  });
});
