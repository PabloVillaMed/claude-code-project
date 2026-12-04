// Piezas de las fachadas que salen hacia la calle sin colisión (toldos de los
// locales, balcones y aleros de lámina sobre el andén): no estorban al
// jugador, a las balas ni a los carros, pero la cámara no debe atravesarlas.
// CAM-02: pegado a una fachada de la Carrera 49A, la cámara de tercera
// persona se metía en el toldo de «Arepas Doña Gloria» (un plano oscuro con el
// faldón amarillo cruzaba media pantalla). Van en un mundo de colisión aparte
// que solo mira la cámara (game/cameraRig.js), con las medidas de
// render/facadeBuilder.js.

import { CollisionWorld } from './collision.js';
import { facadeLayout } from './facades.js';

/** Holgura (m) alrededor de cada pieza dibujada. */
const HOLGURA = 0.05;
/** Toldo (facadeBuilder _shopFront): desde el borde del vano, sale TOLDO_SALE m con faldón de 0,25 m. */
const TOLDO_SALE = 1.25;
const TOLDO_LADO = 0.15;
const TOLDO_BAJO = 0.7; // de o.v1 + 0,02 a o.v1 − 0,45 − 0,25 (faldón)
/** Balcón: vuelo de siempre y alto de la baranda. */
const BALCON_VUELO = 0.95;
const BALCON_BARANDA = 1.0;

/**
 * Mundo de colisión con las piezas que solo atajan la cámara, o null si no
 * hay ninguna. Cajas giradas con la fachada (kind 'toldo', 'balcon', 'alero').
 */
export function piezasCamara(city) {
  const w = new CollisionWorld();
  city.buildings.forEach((b, i) => {
    const L = facadeLayout(b, i);
    if (!L) return;
    const f = L.face;
    const gy = b.groundY;
    // (u a lo largo de la fachada, v hacia arriba desde el piso de la casa, o hacia la calle.)
    const caja = (u0, u1, v0, v1, o0, o1, kind) => {
      const uc = (u0 + u1) / 2;
      const oc = (o0 + o1) / 2;
      w.add({
        // Eje "derecha" de la caja (cos a, −sen a) = el de la fachada (rx, rz).
        obb: { x: f.x0 + f.rx * uc + f.nx * oc, z: f.z0 + f.rz * uc + f.nz * oc, hx: (u1 - u0) / 2 + HOLGURA, hz: (o1 - o0) / 2 + HOLGURA, angle: Math.atan2(-f.rz, f.rx) },
        minY: gy + v0 - HOLGURA,
        maxY: gy + v1 + HOLGURA,
        kind,
      });
    };
    const shop = L.shop;
    if (shop && shop.awning >= 0 && (!shop.access || shop.access === 'local')) {
      for (const o of L.openings) {
        if (o.kind === 'shop') caja(o.u0 - TOLDO_LADO, o.u1 + TOLDO_LADO, o.v1 - TOLDO_BAJO, o.v1 + 0.02, 0, TOLDO_SALE, 'toldo');
      }
    }
    for (const bal of L.balconies ?? []) caja(bal.u0, bal.u1, bal.v - 0.14, bal.v + BALCON_BARANDA, 0, bal.depth ?? BALCON_VUELO, 'balcon');
    // Alero de lámina sobre el andén: la teja (de v en la pared a v − 0,28 al borde) y la viga.
    if (L.aleroAnden) caja(-0.05, f.len + 0.05, L.aleroAnden.v - 0.42, L.aleroAnden.v + 0.02, 0, L.aleroAnden.depth, 'alero');
  });
  return w.boxes.length ? w : null;
}
