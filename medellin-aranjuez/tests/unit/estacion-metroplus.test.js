// Estación del Metroplús del Parque de Aranjuez: asentada en la pendiente de
// la calle (sin colgar) y con el andén caminable: se sube por la rampa, se
// camina adentro y desde la calle no se trepa por el costado.
import { describe, expect, it } from 'vitest';
import { city } from './helpers.js';
import { GRID, groundHeight, terrainHeight } from '../../src/sim/terrain.js';
import { createPlayerState, emptyMoveInput, stepPlayer } from '../../src/sim/playerController.js';

const C = city();
const env = { groundHeight, collision: C.collision };
const E = C.props.find((p) => p.type === 'estacionMetroplus');
const v = { x: Math.sin(E.rot), z: Math.cos(E.rot) };
const u = { x: v.z, z: -v.x };
/** Punto del modelo (s a lo largo, t hacia el bus) en el mundo. */
const P = (s, t) => [E.x + u.x * s + v.x * t, E.z + u.z * s + v.z * t];
const local = (x, z) => [(x - E.x) * u.x + (z - E.z) * u.z, (x - E.x) * v.x + (z - E.z) * v.z];

function walkTo(s, [tx, tz], secs = 20) {
  const inp = emptyMoveInput();
  for (let t = 0; t < secs; t += 0.05) {
    const dx = tx - s.pos.x;
    const dz = tz - s.pos.z;
    if (Math.hypot(dx, dz) < 0.25) break;
    inp.forward = 1;
    inp.camYaw = Math.atan2(-dx, -dz);
    stepPlayer(s, inp, 0.05, env);
  }
  return s;
}

function jugadorEn([x, z]) {
  const s = createPlayerState(x, z, (a, b) => groundHeight(a, b, terrainHeight(a, b)));
  return s;
}

describe('estación del Metroplús', () => {
  it('existe, va inclinada con la calle y la rampa llega al suelo', () => {
    expect(E).toBeTruthy();
    expect(Math.abs(E.pitch)).toBeGreaterThan(0.005);
    const [x, z] = P(32.8, -1.1);
    const pie = groundHeight(x, z, 60);
    expect(Math.abs(pie - (terrainHeight(x, z) + GRID.curb))).toBeLessThan(0.25);
  });

  it('se sube por la rampa, se pasa junto a la taquilla y se camina por el andén', () => {
    const s = jugadorEn(P(34.5, -1.1));
    walkTo(s, P(24.6, -1.1));
    walkTo(s, P(23.6, 1.0));
    walkTo(s, P(0, 1.0));
    const [ls, lt] = local(s.pos.x, s.pos.z);
    expect(ls).toBeLessThan(2);
    expect(Math.abs(lt - 1)).toBeLessThan(0.6);
    // Sobre el piso del andén (0,9 m sobre la base), no en la calle.
    expect(s.pos.y).toBeGreaterThan(terrainHeight(s.pos.x, s.pos.z) + 0.5);
  });

  it('desde la calle no se trepa al andén por el costado del bus', () => {
    const s = jugadorEn(P(0, 5));
    walkTo(s, P(0, 0), 6);
    const [, lt] = local(s.pos.x, s.pos.z);
    expect(lt).toBeGreaterThan(2.1);
  });
});
