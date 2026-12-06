// Manzana de la iglesia San Nicolás (sim/manzanaSanNicolas.js): los tres
// modelos están en su sitio y sus escalas se suben caminando, sin que las
// cajas de colisión de los escalones estorben al que va encima.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { city } from './helpers.js';
import { groundHeight } from '../../src/sim/terrain.js';
import { ANDEN, PIEZAS, SAN_NICOLAS } from '../../src/sim/manzanaSanNicolas.js';
import { PLAYER } from '../../src/sim/playerController.js';

const c = city();

/** Camina como el jugador (que sube de a PLAYER.stepHeight) de (x0, z) a (x1, z): mayor escalón y si algo lo frenó. */
function caminar(x0, x1, z) {
  let y = groundHeight(x0, z);
  let subida = 0;
  let choques = 0;
  for (let x = x0; x <= x1; x += 0.1) {
    const h = groundHeight(x, z, y);
    subida = Math.max(subida, h - y);
    y = h;
    if (c.collision.resolveCircle(x, z, PLAYER.radius, y + PLAYER.stepHeight, y + 1.7).hit) choques++;
  }
  return { subida, choques, y };
}

describe('manzana San Nicolás', () => {
  it('los tres modelos quedan en la manzana con su colisión', () => {
    for (const P of PIEZAS) {
      const p = c.props.find((q) => q.type === P.type);
      expect(p, P.type).toBeTruthy();
      expect(p.x).toBe(P.x0);
      expect(p.z).toBe(P.z0);
      expect(p.collider.cajas.length).toBeGreaterThan(3);
    }
  });

  it('las escalas del atrio, del andén de los locales y de la plazoleta se suben a pie', () => {
    const { iglesia: I, fila: F, colegio: C } = SAN_NICOLAS;
    const [fila, igl, col] = ['filaCra49', 'iglesiaSanNicolas', 'colegioAgustiniano'].map((t) => PIEZAS.find((p) => p.type === t));
    // Atrio: del carril a la puerta (centro de la fachada).
    const a = caminar(igl.x0 - I.atrio - 1.5, igl.x0 - 1, igl.z0);
    expect(a.choques).toBe(0);
    expect(a.subida).toBeLessThan(0.45);
    expect(a.y - groundHeight(igl.x0 - I.atrio - 1.5, igl.z0)).toBeGreaterThan(I.escalas * I.contra - 0.3);
    // Andén alto frente al supermercado.
    const f = caminar(fila.x0 - F.anden - F.huella * F.escalas - 1.5, fila.x0 - 0.3, fila.z0 - 10);
    expect(f.choques).toBe(0);
    expect(f.subida).toBeLessThan(0.45);
    // Plazoleta del colegio, entrando por la puerta de la reja.
    const zp = col.z0 + (C.puerta[0] + C.puerta[1]) / 2;
    const k = caminar(col.x0 - C.plazoleta - 1.5, col.x0 - 0.4, zp);
    expect(k.choques).toBe(0);
    expect(k.subida).toBeLessThan(0.45);
  });

  it('el andén lleva sus faroles y árboles sin meterse al carril del Metroplús, y la isla entre las dos vías', () => {
    const carril = c.edges.filter((e) => e.name === 'Metroplús').flatMap((e) => e.pts.slice(1).map((b, i) => [e.pts[i], b, e.width / 2]));
    const dist = (x, z) =>
      Math.min(
        ...carril.map(([[ax, az], [bx, bz]]) => {
          const vx = bx - ax;
          const vz = bz - az;
          const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
          return Math.hypot(x - ax - vx * t, z - az - vz * t);
        }),
      );
    const enAnden = (p) => p.x > 686 && p.x < 702 && p.z > -500 && p.z < -375;
    const faroles = c.props.filter((p) => p.type === 'lamp' && enAnden(p));
    const arboles = c.props.filter((p) => p.type === 'tree' && enAnden(p));
    expect(faroles.length).toBe(ANDEN.faroles.z.length);
    expect(arboles.length).toBe(ANDEN.arboles.z.length);
    for (const p of [...faroles, ...arboles]) {
      expect(dist(p.x, p.z), `${p.type} ${p.x},${p.z}`).toBeGreaterThan(2.25 + 0.4);
      // Al oriente del carril (lado de la manzana).
      expect(p.x).toBeGreaterThan(684);
    }
    // La isla de concreto entre el carril y la peatonal.
    const isla = c.props.find((p) => p.type === 'plazaPoly' && p.piso === 'via');
    expect(isla?.poly.length).toBeGreaterThan(10);
  });

  it('las medidas son las del guion de Blender', () => {
    const py = fs.readFileSync(new URL('../../assets-src/manzana/manzana_san_nicolas.py', import.meta.url), 'utf8');
    const I = py.match(/IGLESIA = \{'atrio': ([\d.]+), 'escalas': (\d+), 'huella': ([\d.]+), 'contra': ([\d.]+), 'ancho_atrio': ([\d.]+)/);
    expect(I).toBeTruthy();
    expect(SAN_NICOLAS.iglesia.atrio).toBe(Number(I[1]));
    expect(SAN_NICOLAS.iglesia.escalas).toBe(Number(I[2]));
    expect(SAN_NICOLAS.iglesia.ancho).toBe(Number(I[5]));
    const F = py.match(/FILA = \{'largo': ([\d.]+), 'anden': ([\d.]+), 'escalas': (\d+)/);
    expect(F).toBeTruthy();
    expect(SAN_NICOLAS.fila.largo).toBe(Number(F[1]));
    expect(SAN_NICOLAS.fila.anden).toBe(Number(F[2]));
  });
});
