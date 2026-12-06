// Franja sur del mapa (scripts/mapa/extender.mjs): todo el ancho del mapa
// hasta lat 6,2717, con el carril del Metroplús por la Carrera 45 hasta la
// estación Manrique y su retorno en la punta del carril.
import { describe, expect, it } from 'vitest';
import { city } from './helpers.js';
import { FRANJAS, MAPA, MAP_MAX_Z, roadAt, groundHeight } from '../../src/sim/terrain.js';
import { RoadGraph, autopilot, lanePoint } from '../../src/sim/roadNav.js';
import { BUS, RUTA, circuitoRuta, nodoRetorno, paradaAdelante, paradasRuta, retornoRuta } from '../../src/sim/rutasBus.js';
import { createVehicleState, stepVehicle } from '../../src/sim/vehiclePhysics.js';
import { ARTICULADOS, crearRemolque, pasoRemolque } from '../../src/sim/articulado.js';
import { makeRng } from '../../src/sim/rng.js';

const c = city();
const SUR = FRANJAS[1];

describe('franja sur', () => {
  it('el mapa llega a Manrique y lo de la franja va después de lo de antes', () => {
    expect(SUR.nombre).toBe('sur');
    expect(SUR.antes.maxZ).toBe(SUR.borde);
    expect(MAP_MAX_Z).toBeGreaterThan(SUR.borde + 250);
    expect(MAPA.blocks.length).toBeGreaterThan(SUR.manzanas);
    expect(c.bounds.maxZ).toBe(MAP_MAX_Z);
    // Casas reales de la franja, al sur del borde viejo.
    expect(c.buildings.filter((b) => b.franja && b.frame.z > SUR.borde && !b.gone).length).toBeGreaterThan(1000);
  });

  it('la estación Manrique va en el separador, sin pisar los carriles', () => {
    const m = c.props.find((p) => p.type === 'estacionMetroplus' && p.osm === 'w935436218');
    expect(m).toBeTruthy();
    const [x, z, ux, uz, hu, hv] = m.collider.obb;
    for (let s = -hu; s <= hu + 9; s += 1) for (const t of [-hv, 0, hv]) expect(roadAt(x + ux * s - uz * t, z + uz * s + ux * t)).toBeNull();
  });

  it('el articulado da la vuelta entera: parque, Berlín, Manrique, retorno y de vuelta, parando en las estaciones', () => {
    const g = new RoadGraph(c);
    const r = RUTA.metroplus;
    const path = circuitoRuta(g, r);
    expect(nodoRetorno(g, r)).toBeGreaterThanOrEqual(0);
    const paradas = paradasRuta(c, g, r);
    const s = (() => {
      const p = lanePoint(g, path[0], path[1], 0.3);
      const st = createVehicleState('buseta', p.x, p.z, p.yaw, groundHeight, 'metroplus');
      st.remolque = crearRemolque(st, ARTICULADOS.metroplus);
      return st;
    })();
    const agent = { from: path[0], to: path[1], next: null, path, pi: 1, loop: true };
    const env = { groundHeight, collision: c.collision, obstacles: null, breakables: null };
    const rng = makeRng(5);
    const dt = 1 / 30;
    const bus = { espera: 0, ultima: null };
    const paradas_ = [];
    let tramos = 0;
    let ultimo = agent.pi;
    let saltos = 0;
    let quieto = { x: s.x, z: s.z, t: 0, pi: agent.pi };
    for (let k = 0; k < 30 * 900 && tramos <= path.length; k++) {
      let blocked = Infinity;
      if (bus.ultima && Math.hypot(s.x - bus.ultima.x, s.z - bus.ultima.z) > BUS.olvido) bus.ultima = null;
      if (bus.espera > 0) {
        bus.espera -= dt;
        blocked = 0;
      } else {
        const pa = paradaAdelante(s, paradas, bus.ultima, true);
        if (pa && pa.along < 7 && Math.abs(s.forwardSpeed) < 1.2) {
          bus.espera = 4;
          bus.ultima = pa.p;
          blocked = 0;
          paradas_.push(pa.p);
        } else if (pa) blocked = pa.along + 0.5;
      }
      if (retornoRuta(g, r, agent, s, true) === 'salto') saltos++;
      stepVehicle(s, autopilot(g, agent, s, { cruise: BUS.cruceroMetroplus, blockedAhead: blocked, rand: rng.next, dt }), dt, env);
      pasoRemolque(s, s.remolque);
      if (agent.pi !== ultimo) {
        tramos++;
        ultimo = agent.pi;
      }
      if (quieto.pi !== agent.pi || Math.hypot(s.x - quieto.x, s.z - quieto.z) > 15) quieto = { x: s.x, z: s.z, t: 0, pi: agent.pi };
      else quieto.t += dt;
      expect(quieto.t, `trabado en (${s.x.toFixed(0)}, ${s.z.toFixed(0)})`).toBeLessThan(30);
    }
    expect(tramos).toBeGreaterThan(path.length);
    expect(saltos).toBe(1);
    // Para en las tres estaciones, de ida y de vuelta.
    const estaciones = c.props.filter((p) => p.type === 'estacionMetroplus');
    expect(estaciones.length).toBe(3);
    for (const e of estaciones) expect(paradas_.filter((p) => Math.hypot(p.x - e.x, p.z - e.z) < 1).length, `${e.x},${e.z}`).toBeGreaterThanOrEqual(e.osm ? 2 : 1);
    expect(s.health).toBeGreaterThan(7000);
  });
});
