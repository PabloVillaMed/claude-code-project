// Motos parqueadas que se chocan (reporte 5 dic): antes el empujón del choque
// quedaba en vx/vz y lo parqueado no se movía (world.js solo lo movía con
// forwardSpeed); ahora la moto sin piloto se cae hacia donde la empujan y se
// arrastra por el piso (sim/vehiclePhysics.js empujarVehiculo).
import { describe, expect, it } from 'vitest';
import { EMPUJON_TUMBA_MOTO, MOTO_FALL, createVehicleState, emptyDriveInput, empujarVehiculo, stepVehicle } from '../../src/sim/vehiclePhysics.js';
import { flatEnv } from './helpers.js';

const quieto = { ...emptyDriveInput(), handbrake: true };
function rodar(v, env, s = 3) {
  for (let t = 0; t < s; t += 1 / 60) stepVehicle(v, quieto, 1 / 60, env);
}

describe('moto parqueada chocada', () => {
  it('un golpe de carro la tumba, cae hacia donde la empujan y se corre', () => {
    const env = flatEnv();
    // Mirando al norte (heading 0): su derecha es +x.
    const m = createVehicleState('moto', 0, 0, 0, env.groundHeight);
    expect(empujarVehiculo(m, 1, 0, 3, true)).toBe(true);
    expect(m.fallen).toBe(-1); // empujada a su derecha: cae a la derecha (inclinación negativa)
    rodar(m, env);
    expect(Math.abs(m.lean)).toBeGreaterThan(MOTO_FALL.restLean - 0.05);
    expect(m.x).toBeGreaterThan(0.3);
  });

  it('empujada a su izquierda cae a la izquierda', () => {
    const env = flatEnv();
    const m = createVehicleState('moto', 0, 0, 0, env.groundHeight);
    empujarVehiculo(m, -1, 0, 3, true);
    expect(m.fallen).toBe(1);
  });

  it('un roce no la tumba, ni la que lleva piloto, ni a un carro', () => {
    const env = flatEnv();
    const m = createVehicleState('moto', 0, 0, 0, env.groundHeight);
    expect(empujarVehiculo(m, 1, 0, EMPUJON_TUMBA_MOTO * 0.5, true)).toBe(false);
    expect(m.fallen || 0).toBe(0);
    const p = createVehicleState('moto', 0, 0, 0, env.groundHeight);
    expect(empujarVehiculo(p, 1, 0, 4, false)).toBe(false);
    const c = createVehicleState('taxi', 0, 0, 0, env.groundHeight);
    expect(empujarVehiculo(c, 1, 0, 4, true)).toBe(false);
    rodar(c, env, 1);
    expect(c.x).toBeGreaterThan(0.2); // el carro parqueado también se corre
  });
});
