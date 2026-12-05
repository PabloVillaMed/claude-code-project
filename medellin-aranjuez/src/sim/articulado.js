// Remolque de un bus articulado (Metroplús): la parte de atrás no tiene
// física propia; su eje se arrastra detrás de la tornamesa como un tráiler
// (el eje avanza hacia la tornamesa sin derrapar de lado). Sirve para
// dibujarlo (render/vehicleMesh.js lee `rel`) y para que choque (world.js lo
// suma a los obstáculos como una caja más).
//
// Medidas en metros, sobre el eje del bus hacia atrás (+Z local del juego)
// desde el centro del cuerpo de adelante; las del modelo de
// assets-src/vehiculos/buses.py (METRO).

/** Por variante: tornamesa, distancia tornamesa→eje del remolque, caja del remolque (desde/hasta, ancho) y quiebre máximo (rad). */
export const ARTICULADOS = {
  metroplus: { tornamesa: 6.05, eje: 4.2, desde: 0.45, hasta: 6.45, ancho: 2.55, quiebre: 0.95, masa: 6000 },
};

/** Estado nuevo del remolque, en línea con el bus. */
export function crearRemolque(s, cfg) {
  const r = { cfg, ax: 0, az: 0, rel: 0, heading: s.heading, obb: { x: 0, z: 0, hx: cfg.ancho / 2, hz: (cfg.hasta - cfg.desde) / 2, angle: s.heading, mass: cfg.masa } };
  enLinea(s, r);
  return r;
}

function enLinea(s, r) {
  const sn = Math.sin(s.heading);
  const c = Math.cos(s.heading);
  const t = r.cfg.tornamesa + r.cfg.eje;
  r.ax = s.x + t * sn;
  r.az = s.z + t * c;
  r.rel = 0;
}

/** Arrastra el remolque tras el movimiento del bus en este cuadro. */
export function pasoRemolque(s, r) {
  const cfg = r.cfg;
  const sn = Math.sin(s.heading);
  const c = Math.cos(s.heading);
  // Tornamesa en el mundo: atrás del centro (atrás = (sin, cos) del rumbo).
  const hx = s.x + cfg.tornamesa * sn;
  const hz = s.z + cfg.tornamesa * c;
  let dx = r.ax - hx;
  let dz = r.az - hz;
  let d = Math.hypot(dx, dz);
  // Un salto (teletransporte, aparición): se endereza.
  if (d < 1e-3 || Math.abs(d - cfg.eje) > 2.5) {
    enLinea(s, r);
    dx = r.ax - hx;
    dz = r.az - hz;
    d = cfg.eje;
  }
  dx /= d;
  dz /= d;
  // Ángulo relativo al cuerpo de adelante: x local = (cos, -sin), z local = (sin, cos).
  let rel = Math.atan2(dx * c - dz * sn, dx * sn + dz * c);
  if (Math.abs(rel) > cfg.quiebre) {
    rel = Math.sign(rel) * cfg.quiebre;
    const a = s.heading + rel;
    dx = Math.sin(a);
    dz = Math.cos(a);
  }
  r.rel = rel;
  r.ax = hx + dx * cfg.eje;
  r.az = hz + dz * cfg.eje;
  // Rumbo del remolque (misma convención que el del bus) y su caja.
  r.heading = Math.atan2(dx, dz);
  const m = (cfg.desde + cfg.hasta) / 2;
  r.obb.x = hx + dx * m;
  r.obb.z = hz + dz * m;
  r.obb.angle = r.heading;
  return r;
}
