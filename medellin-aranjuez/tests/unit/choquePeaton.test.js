// FP-05: el jugador atravesaba a los peatones (en primera persona se metían en
// la cámara) y ellos solo se quejaban. Ahora no se traslapan y, con impulso,
// el peatón se tambalea y se desliza un paso (sim/choquePeaton.js).
import { describe, expect, it } from 'vitest';
import { CHOQUE, DIST_CHOQUE, choqueJugadorPeaton } from '../../src/sim/choquePeaton.js';

const jugador = (x, z, vx = 0, vz = 0, yaw = 0) => ({ pos: { x, y: 0, z }, vel: { x: vx, y: 0, z: vz }, yaw });
const dist = (ps, s) => Math.hypot(s.x - ps.pos.x, s.z - ps.pos.z);

describe('choque del jugador con un peatón', () => {
  it('lejos no pasa nada', () => {
    const ps = jugador(0, 0, 3, 0);
    const s = { x: 1, z: 0, yaw: 0 };
    expect(choqueJugadorPeaton(ps, s)).toBeNull();
    expect(s.x).toBe(1);
  });

  it('caminando contra alguien no se traslapan: el peatón cede casi todo y el jugador se frena', () => {
    const ps = jugador(0, 0, 4, 0);
    const s = { x: 0.3, z: 0, yaw: 0 };
    const r = choqueJugadorPeaton(ps, s);
    expect(r).not.toBeNull();
    expect(dist(ps, s)).toBeCloseTo(DIST_CHOQUE, 6);
    expect(s.x - 0.3).toBeGreaterThan(-ps.pos.x); // cede más el peatón
    expect(ps.vel.x).toBeCloseTo(4 * CHOQUE.frena, 6);
  });

  it('con impulso hay empujón: hacia donde lo empujan, en el marco del peatón', () => {
    // El peatón mira hacia −Z (yaw 0) y el jugador llega por su espalda (+Z) a 4 m/s.
    const ps = jugador(0, 0.5, 0, -4);
    const s = { x: 0, z: 0, yaw: 0 };
    const r = choqueJugadorPeaton(ps, s);
    expect(r.empujon.adelante).toBeCloseTo(1, 6);
    expect(r.empujon.derecha).toBeCloseTo(0, 6);
    expect(r.empujon.fuerza).toBeGreaterThan(0.5);
    expect(r.desliz.vz).toBeLessThan(0);
    // Desde su izquierda (−X): lo empujan hacia su derecha.
    const r2 = choqueJugadorPeaton(jugador(-0.5, 0, 3, 0), { x: 0, z: 0, yaw: 0 });
    expect(r2.empujon.derecha).toBeCloseTo(1, 6);
  });

  it('un roce despacio, o al mismo peatón antes de la espera, no lo tumba', () => {
    expect(choqueJugadorPeaton(jugador(0, 0, 0.5, 0), { x: 0.5, z: 0, yaw: 0 }).empujon).toBeNull();
    expect(choqueJugadorPeaton(jugador(0, 0, 4, 0), { x: 0.5, z: 0, yaw: 0 }, false).empujon).toBeNull();
  });

  it('al que está sentado o atendiendo no se le mueve: el jugador se detiene', () => {
    const ps = jugador(0, 0, 4, 0);
    const s = { x: 0.4, z: 0, yaw: 0, fixed: true };
    const r = choqueJugadorPeaton(ps, s);
    expect(s.x).toBe(0.4);
    expect(dist(ps, s)).toBeCloseTo(DIST_CHOQUE, 6);
    expect(ps.vel.x).toBeCloseTo(0, 6);
    expect(r.empujon).toBeNull();
  });

  it('encima del todo, lo saca hacia donde mira el jugador', () => {
    const ps = jugador(2, 2, 0, 0, 0);
    const s = { x: 2, z: 2, yaw: 0 };
    choqueJugadorPeaton(ps, s);
    expect(s.z).toBeLessThan(2);
    expect(dist(ps, s)).toBeCloseTo(DIST_CHOQUE, 6);
  });
});
