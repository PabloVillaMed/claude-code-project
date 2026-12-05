// Choque del jugador a pie con un peatón (FP-05 y empujones). Antes el
// jugador atravesaba a la gente (en primera persona el brazo y el torso de un
// vecino pasaban por dentro de la cámara) y el peatón solo se quejaba
// (game/dialogue.js 'empujon'). Ahora los dos cuerpos no se traslapan: el
// peatón cede casi todo y, si el jugador venía con impulso, se tambalea un
// paso (render/characterRig.js empujon) y se desliza un poco. Los que están
// quietos en su sitio (sentados, atendiendo un puesto) no se mueven: el
// jugador se detiene contra ellos.

import { PED } from './pedAI.js';
import { PLAYER } from './playerController.js';

export const CHOQUE = {
  /** Fracción del traslape que cede el peatón (el resto, el jugador). */
  cede: 0.65,
  /** Rapidez del jugador hacia el peatón (m/s) desde la que hay empujón con tambaleo. */
  velEmpujon: 1.0,
  /** Lo que conserva el jugador de su rapidez hacia el peatón al chocar. */
  frena: 0.5,
  /** Deslizamiento del empujado: fracción de la rapidez del jugador (m/s), hasta `deslizMax`, y su duración (s). */
  desliz: 0.55,
  deslizMax: 2.2,
  deslizT: 0.35,
  /** Antes de otro empujón al mismo peatón (s). */
  espera: 1.2,
};

/** Distancia mínima entre los centros (m). */
export const DIST_CHOQUE = PED.radius + PLAYER.radius;

/**
 * Separa al jugador (estado de sim/playerController.js: pos, vel, yaw) y al
 * peatón `s` (sim de sim/pedAI.js: x, z, yaw, fixed, sitting). `listo`: si ya
 * pasó la espera desde su último empujón. Devuelve null si no se tocan, o
 * { empujon } con el empujón en el marco del peatón (adelante, derecha, de −1
 * a 1, y fuerza de 0 a 1) o null si fue un roce sin impulso, y el deslizamiento
 * { vx, vz, t } que se le da.
 */
export function choqueJugadorPeaton(ps, s, listo = true) {
  let dx = s.x - ps.pos.x;
  let dz = s.z - ps.pos.z;
  const d2 = dx * dx + dz * dz;
  if (d2 >= DIST_CHOQUE * DIST_CHOQUE) return null;
  let d = Math.sqrt(d2);
  if (d < 1e-4) {
    // Encima: hacia donde mira el jugador.
    dx = -Math.sin(ps.yaw);
    dz = -Math.cos(ps.yaw);
    d = 0;
  } else {
    dx /= d;
    dz /= d;
  }
  const pen = DIST_CHOQUE - d;
  const fijo = !!(s.fixed || s.sitting);
  const cede = fijo ? 0 : CHOQUE.cede;
  s.x += dx * pen * cede;
  s.z += dz * pen * cede;
  ps.pos.x -= dx * pen * (1 - cede);
  ps.pos.z -= dz * pen * (1 - cede);
  // Rapidez del jugador hacia el peatón: se frena (del todo contra uno fijo).
  const vin = ps.vel.x * dx + ps.vel.z * dz;
  if (vin > 0) {
    const k = fijo ? 1 : 1 - CHOQUE.frena;
    ps.vel.x -= dx * vin * k;
    ps.vel.z -= dz * vin * k;
  }
  if (fijo || !listo || vin < CHOQUE.velEmpujon) return { empujon: null, desliz: null };
  const sn = Math.sin(s.yaw);
  const cs = Math.cos(s.yaw);
  const v = Math.min(vin * CHOQUE.desliz, CHOQUE.deslizMax);
  return {
    // Adelante del peatón = (−sen, −cos); su derecha = (cos, −sen) (sim/math.js).
    empujon: { adelante: -dx * sn - dz * cs, derecha: dx * cs - dz * sn, fuerza: Math.min(1, Math.max(0.35, vin / 4.5)) },
    desliz: { vx: dx * v, vz: dz * v, t: CHOQUE.deslizT },
  };
}
