// Bolsas de basura que reaccionan (game/bolsas.js): un carro despacio las
// empuja, uno rápido las revienta, los tiros las abollan y revientan, el
// jugador a pie las patea y, más tarde, lejos y sin verlas, se reponen.
import { describe, expect, it } from 'vitest';
import { BOLSA, Bolsas } from '../../src/game/bolsas.js';

function mundo(bolsas, vehicles = []) {
  const player = { x: 0, z: -40, inVehicle: false };
  const game = { city: { props: bolsas.map(([x, z]) => ({ type: 'trashbag', x, z, y: 0, s: 1 })) }, world: { vehicles }, player };
  return { game, b: new Bolsas(game) };
}

/** Un carro en (x, z) mirando a +Z (heading π: forwardZ = +1) a `v` m/s. */
function carro(x, z, v) {
  return { state: { x, z, heading: Math.PI, forwardSpeed: v, vx: 0, vz: v, spec: { length: 4.4, width: 1.8 } } };
}

describe('bolsas de basura', () => {
  it('un carro rápido la revienta y queda aplastada', () => {
    const { game, b } = mundo([[0, 0]]);
    game.world.vehicles.push(carro(0, 0, 12));
    b.update(1 / 60);
    const bolsa = b.lista[0];
    expect(bolsa.estado).toBe(2);
    expect(bolsa.alto).toBeLessThan(0.5);
    expect(b.stats().reventadas).toBe(1);
  });

  it('un carro despacio la empuja hacia adelante sin reventarla, y se asienta', () => {
    const { game, b } = mundo([[0, 2.3]]);
    game.world.vehicles.push(carro(0, 0, 3));
    for (let i = 0; i < 4 * 60; i++) b.update(1 / 60);
    const bolsa = b.lista[0];
    expect(bolsa.estado).toBe(0);
    expect(bolsa.z).toBeGreaterThan(2.4);
    expect(b.moviendo.size).toBe(0); // ya quieta
  });

  it('un tiro la abolla; el segundo la revienta; la escopeta, de una', () => {
    const { b } = mundo([[0, 5], [3, 5]]);
    const [a, c] = b.lista;
    const o = { x: 0, y: 0.25, z: 0 };
    const d = { x: 0, y: 0, z: 1 };
    const hit = b.rayo(o, d, 30);
    expect(hit?.b).toBe(a);
    expect(hit.t).toBeGreaterThan(4.5);
    b.disparo(a, d);
    expect(a.estado).toBe(1);
    b.disparo(a, d);
    expect(a.estado).toBe(2);
    b.disparo(c, d, true);
    expect(c.estado).toBe(2);
    // Un rayo que pasa lejos no la toca.
    expect(b.rayo({ x: 1.5, y: 0.25, z: 0 }, d, 30)).toBeNull();
  });

  it('el jugador a pie la patea al pasar', () => {
    const { game, b } = mundo([[0, 0.5]]);
    const p = game.player;
    p.x = 0;
    p.z = -1;
    b.update(1 / 60);
    for (let i = 0; i < 40; i++) {
      p.z += 3 / 60;
      b.update(1 / 60);
    }
    expect(b.lista[0].z).toBeGreaterThan(0.9);
    expect(b.stats().empujadas).toBeGreaterThan(0);
  });

  it('se repone pasado el tiempo, lejos del jugador y sin que la vea', () => {
    const { game, b } = mundo([[0, 0]]);
    game.world.vehicles.push(carro(0, 0, 12));
    b.update(1 / 60);
    game.world.vehicles.length = 0;
    game.player.z = -500;
    // Visible: no se repone.
    for (let t = 0; t < BOLSA.reponerTras + 2; t += 0.5) b.update(0.5, () => true);
    expect(b.lista[0].estado).toBe(2);
    for (let t = 0; t < 2; t += 0.5) b.update(0.5, () => false);
    expect(b.lista[0].estado).toBe(0);
    expect(b.lista[0].alto).toBe(1);
    expect(b.tocadas.size).toBe(0);
  });
});
