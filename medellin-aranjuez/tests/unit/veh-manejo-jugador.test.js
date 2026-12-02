// Sensación de manejo del carro del jugador (sim/vehiclePhysics.js CAR_FEEL):
// volante progresivo, curva de par, frenos que cargan, transferencia de peso,
// inercia según la masa y agarre que cede al deslizar. El tráfico (sin
// isPlayer) no cambia: lo cubren vehicle.test.js y veh-conduccion.test.js.
import { describe, expect, it } from 'vitest';
import { CAR_FEEL, VEHICLE_TYPES, createVehicleState, emptyDriveInput, speedKmh, stepVehicle } from '../../src/sim/vehiclePhysics.js';
import { flatEnv } from './helpers.js';

const DT = 1 / 60;
const drive = (o = {}) => ({ ...emptyDriveInput(), ...o });
const jugador = () => ({ ...flatEnv(), isPlayer: true });

function run(v, inp, seconds, env) {
  const out = [];
  for (let t = 0; t < seconds; t += DT) {
    stepVehicle(v, typeof inp === 'function' ? inp(t) : inp, DT, env);
    out.push({ t, vf: v.forwardSpeed, vr: v.lateralSpeed, yaw: v.yawRate, steer: v.steer, h: v.heading });
  }
  return out;
}

/** Carro rodando derecho a V m/s. */
function rolling(type, V, env) {
  const v = createVehicleState(type, 0, 0, 0, env.groundHeight);
  run(v, (t) => drive({ throttle: v.forwardSpeed < V ? 1 : 0 }), 30, env);
  for (let i = 0; i < 300 && Math.abs(v.forwardSpeed - V) > 0.3; i++) stepVehicle(v, drive({ throttle: v.forwardSpeed < V ? 1 : 0, brake: v.forwardSpeed > V + 0.5 ? 0.3 : 0 }), DT, env);
  return v;
}

describe('manejo del jugador: lo de siempre sigue funcionando', () => {
  for (const type of ['taxi', 'sedan', 'camioneta', 'policia']) {
    it(`${type}: llega cerca de su velocidad máxima sin pasarla`, () => {
      const env = jugador();
      const v = createVehicleState(type, 0, 0, 0, env.groundHeight);
      run(v, drive({ throttle: 1 }), 40, env);
      expect(v.forwardSpeed).toBeGreaterThan(VEHICLE_TYPES[type].maxSpeed * 0.8);
      expect(v.forwardSpeed).toBeLessThanOrEqual(VEHICLE_TYPES[type].maxSpeed);
    });
  }

  it('0 a 100 km/h del taxi: más brioso que el tráfico, sin exagerar', () => {
    const t100 = (env) => {
      const v = createVehicleState('taxi', 0, 0, 0, env.groundHeight);
      let t = 0;
      while (speedKmh(v) < 100 && t < 30) {
        stepVehicle(v, drive({ throttle: 1 }), DT, env);
        t += DT;
      }
      return t;
    };
    const jug = t100(jugador());
    const ai = t100(flatEnv());
    expect(jug).toBeLessThan(ai);
    expect(jug).toBeGreaterThan(ai * 0.6);
    expect(jug).toBeLessThan(12);
  });

  it('frena hasta detenerse y después va en reversa', () => {
    const env = jugador();
    const v = rolling('sedan', 20, env);
    run(v, drive({ brake: 1 }), 4, env);
    expect(v.forwardSpeed).toBeLessThan(0);
    expect(v.forwardSpeed).toBeGreaterThanOrEqual(-VEHICLE_TYPES.sedan.reverseMax);
  });

  it('describe un círculo completo sin derivar', () => {
    const env = jugador();
    const v = rolling('taxi', 8, env);
    const x0 = v.x;
    const z0 = v.z;
    let turned = 0;
    let prev = v.heading;
    for (let i = 0; i < 60 * 30 && Math.abs(turned) < Math.PI * 2; i++) {
      stepVehicle(v, drive({ throttle: v.forwardSpeed < 8 ? 0.6 : 0, steer: 1 }), DT, env);
      let d = v.heading - prev;
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      turned += d;
      prev = v.heading;
    }
    expect(Math.abs(turned)).toBeGreaterThanOrEqual(Math.PI * 2 - 0.05);
    expect(Math.hypot(v.x - x0, v.z - z0)).toBeLessThan(4);
  });

  it('con freno de mano la cola se suelta y con contravolante se recupera', () => {
    const env = jugador();
    const v = rolling('sedan', 18, env);
    run(v, drive({ steer: 1, handbrake: true }), 0.8, env);
    expect(Math.abs(v.lateralSpeed)).toBeGreaterThan(2);
    run(v, drive({ steer: -0.6, throttle: 0.3 }), 2.5, env);
    expect(Math.abs(v.lateralSpeed)).toBeLessThan(1);
    expect(v.forwardSpeed).toBeGreaterThan(5);
  });
});

describe('manejo del jugador: sensación nueva', () => {
  it('el volante entra más despacio a alta rapidez y vuelve al centro más rápido de lo que entra', () => {
    const tiempoA = (V) => {
      const env = jugador();
      const v = rolling('sedan', V, env);
      let t = 0;
      const lim = VEHICLE_TYPES.sedan.steerMax / (1 + V / 22);
      while (Math.abs(v.steer) < 0.63 * lim && t < 3) {
        stepVehicle(v, drive({ throttle: v.forwardSpeed < V ? 1 : 0, steer: 1 }), DT, env);
        t += DT;
      }
      return { t, v, env };
    };
    const lento = tiempoA(5);
    const rapido = tiempoA(30);
    expect(rapido.t).toBeGreaterThan(lento.t * 1.4);
    // Soltar: vuelve al 37 % en menos tiempo del que tardó en entrar.
    const v = rapido.v;
    const s0 = Math.abs(v.steer);
    let t = 0;
    while (Math.abs(v.steer) > 0.37 * s0 && t < 3) {
      stepVehicle(v, drive({ throttle: 0.3 }), DT, rapido.env);
      t += DT;
    }
    expect(t).toBeLessThan(rapido.t);
  });

  it('los frenos cargan: la primera décima frena menos que a fondo, y aun así para en una distancia corta', () => {
    const env = jugador();
    const v = rolling('sedan', 20, env);
    const r = run(v, drive({ brake: 1 }), 0.1, env);
    const decelInicio = (20 - r.at(-1).vf) / 0.1;
    expect(decelInicio).toBeLessThan(VEHICLE_TYPES.sedan.brake * 0.85);
    const v2 = rolling('sedan', 20, env);
    const z0 = v2.z;
    let t = 0;
    while (v2.forwardSpeed > 0.5 && t < 5) {
      stepVehicle(v2, drive({ brake: 1 }), DT, env);
      t += DT;
    }
    const dist = Math.abs(v2.z - z0);
    // Sin carga, 20²/(2·17) ≈ 11,8 m; con la carga y el arrastre, apenas más.
    expect(dist).toBeLessThan(14.5);
    expect(dist).toBeGreaterThan(9);
  });

  it('frenando en una curva rápida gira más que acelerando (transferencia de peso)', () => {
    const yawCon = (inp) => {
      const env = jugador();
      const v = rolling('sedan', 26, env);
      run(v, inp, 0.6, env);
      return Math.abs(v.yawRate);
    };
    const frenando = yawCon(drive({ steer: 1, brake: 0.5 }));
    const acelerando = yawCon(drive({ steer: 1, throttle: 1 }));
    expect(frenando).toBeGreaterThan(acelerando * 1.05);
  });

  it('más masa, más inercia: la camioneta tarda más en tomar el giro que el taxi', () => {
    const t63 = (type) => {
      const env = jugador();
      const v = rolling(type, 10, env);
      const r = run(v, drive({ steer: 1, throttle: v.forwardSpeed < 10 ? 0.5 : 0 }), 2, env);
      const fin = Math.abs(r.at(-1).yaw);
      return r.findIndex((q) => Math.abs(q.yaw) >= 0.63 * fin) * DT;
    };
    expect(t63('camioneta')).toBeGreaterThan(t63('taxi'));
  });

  it('al deslizar, el agarre cede: el derrape dura un poco más que en el tráfico, pero se recupera solo', () => {
    const lateralTras = (env) => {
      const v = rolling('sedan', 20, env);
      run(v, drive({ steer: 1, handbrake: true }), 0.7, env);
      const r = run(v, drive({ steer: 0 }), 0.5, env);
      return { mitad: Math.abs(r.at(-1).vr), v, env };
    };
    const jug = lateralTras(jugador());
    const ai = lateralTras(flatEnv());
    expect(jug.mitad).toBeGreaterThan(ai.mitad);
    run(jug.v, drive({}), 3, jug.env);
    expect(Math.abs(jug.v.lateralSpeed)).toBeLessThan(0.5);
  });

  it('los ajustes están en su rango', () => {
    expect(CAR_FEEL.steerInHigh).toBeLessThan(CAR_FEEL.steerInLow);
    expect(CAR_FEEL.steerOut).toBeGreaterThan(CAR_FEEL.steerInLow);
    expect(CAR_FEEL.slideGrip).toBeGreaterThan(0.6);
    expect(CAR_FEEL.slideGrip).toBeLessThan(1);
  });
});
