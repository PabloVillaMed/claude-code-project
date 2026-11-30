// Puente de la Madre Laura (sim/viaducto.js, sim/viaductoLayout.js): viga
// cajón de concreto gris claro, barreras New Jersey con murales pintados
// (como las del puente real), malla verde encima, faroles galvanizados y
// pilas redondas. La calzada la dibuja cityRenderer._roads a la altura del
// tablero. Todo sale de los mismos tramos que usa la física.

import * as THREE from 'three';
import { GeoBuilder } from './geoBuilder.js';
import { BARRERA, VIGA, perfil } from '../sim/viaducto.js';
import { ALTO_BARRERA, ALTO_MALLA, RADIO_PILA, puntoTramo } from '../sim/viaductoLayout.js';
import { terrainHeight, viaducto } from '../sim/terrain.js';
import { makeRng } from '../sim/rng.js';

const PASO = 2; // m entre secciones
const LOSA = 0.35; // m de losa en el borde (voladizo)
const CONCRETO = '#DCD9D1';
const MURALES = ['#2E4FA8', '#EDEDED', '#C8302C', '#E8C21E', '#3C8C6E', '#E8602C', '#6B3FA0', '#1F8FC0'];
const VERDE_MALLA = 0x2f6b4f;

const rgb = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

/** Normal de un cuadrilátero (a, b, c). */
function normal(a, b, c) {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

/** Cara entre dos secciones consecutivas: puntos (off, y) de cada una, del lado `lado`. */
function cara(g, A, B, oa0, ya0, oa1, ya1, ob0, yb0, ob1, yb1, lado, color, uvScale = 3) {
  const P = (S, o, y) => [S.x + S.nx * o * lado, y, S.z + S.nz * o * lado];
  const a = P(A, oa0, ya0);
  const b = P(B, ob0, yb0);
  const c = P(B, ob1, yb1);
  const d = P(A, oa1, ya1);
  // Antihorario visto desde afuera. Con el lado +1, la cara mira a la derecha
  // del perfil (del punto 0 al 1, con la normal del tramo a la derecha y y arriba):
  // un perfil que sube mira hacia afuera; uno que va hacia afuera mira abajo.
  const q = lado > 0 ? [a, b, c, d] : [a, d, c, b];
  const n = normal(q[0], q[1], q[2]);
  const len = Math.hypot(B.x - A.x, B.z - A.z);
  const uv = [
    [A.s / uvScale, ya0 / uvScale],
    [B.s / uvScale, yb0 / uvScale],
    [B.s / uvScale, yb1 / uvScale],
    [A.s / uvScale, ya1 / uvScale],
  ];
  if (len < 1e-3) return;
  g.quad(q[0], q[1], q[2], q[3], n, lado > 0 ? [uv[0], uv[1], uv[2], uv[3]] : [uv[0], uv[3], uv[2], uv[1]], color);
}

/** Textura de malla eslabonada (rombos verdes sobre transparente). */
function mallaTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  x.clearRect(0, 0, 64, 64);
  x.strokeStyle = '#ffffff';
  x.lineWidth = 3;
  for (let k = -64; k <= 64; k += 16) {
    x.beginPath();
    x.moveTo(k, 0);
    x.lineTo(k + 64, 64);
    x.stroke();
    x.beginPath();
    x.moveTo(k + 64, 0);
    x.lineTo(k, 64);
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Caja orientada: centro, medio ancho a lo ancho (hx), medio largo (hz), rumbo (dx, dz), alturas. */
function cajaOrientada(g, x, z, dx, dz, hx, hz, y0, y1, color) {
  const nx = -dz;
  const nz = dx;
  const P = (a, b, y) => [x + nx * a + dx * b, y, z + nz * a + dz * b];
  const c = [P(-hx, -hz, 0), P(hx, -hz, 0), P(hx, hz, 0), P(-hx, hz, 0)];
  const at = (p, y) => [p[0], y, p[2]];
  for (let i = 0; i < 4; i++) {
    const p = c[i];
    const q = c[(i + 1) % 4];
    const quad = [at(p, y0), at(q, y0), at(q, y1), at(p, y1)];
    const n = normal(quad[0], quad[1], quad[2]);
    // Que mire hacia afuera del centro.
    const mx = (p[0] + q[0]) / 2 - x;
    const mz = (p[2] + q[2]) / 2 - z;
    if (n[0] * mx + n[2] * mz < 0) g.quad(quad[3], quad[2], quad[1], quad[0], [-n[0], -n[1], -n[2]], [[0, 1], [1, 1], [1, 0], [0, 0]], color);
    else g.quad(quad[0], quad[1], quad[2], quad[3], n, [[0, 0], [1, 0], [1, 1], [0, 1]], color);
  }
  g.quad(at(c[3], y1), at(c[2], y1), at(c[1], y1), at(c[0], y1), [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], color);
  g.quad(at(c[0], y0), at(c[1], y0), at(c[2], y0), at(c[3], y0), [0, -1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], color);
}

/** Cilindro vertical (prisma de `seg` lados). */
function cilindro(g, x, z, r, y0, y1, seg, color) {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    const p0 = [x + Math.cos(a0) * r, z + Math.sin(a0) * r];
    const p1 = [x + Math.cos(a1) * r, z + Math.sin(a1) * r];
    g.quad([p1[0], y0, p1[1]], [p0[0], y0, p0[1]], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]], [Math.cos(am), 0, Math.sin(am)], [[(i + 1) / seg, 0], [i / seg, 0], [i / seg, (y1 - y0) / 3], [(i + 1) / seg, (y1 - y0) / 3]], color);
  }
}

export function buildViaductoMesh(r) {
  const lay = r.city.viaducto;
  if (!lay) return null;
  const V = viaducto();
  const conc = new GeoBuilder(); // viga, losa, pilas
  const barr = new GeoBuilder(); // barreras pintadas
  const malla = new GeoBuilder(); // malla eslabonada
  const metal = new GeoBuilder(); // marcos de la malla y postes
  const postes = new GeoBuilder(); // postes de luz galvanizados
  const lamp = new GeoBuilder(); // luminarias
  const gris = rgb(CONCRETO);
  const rng = makeRng(9401);

  // Secciones de cada tramo.
  const secciones = (t) => {
    const n = Math.max(1, Math.ceil(t.len / PASO));
    const S = [];
    for (let k = 0; k <= n; k++) {
      const s = (k / n) * t.len;
      const p = puntoTramo(t, s);
      const q = perfil(t, s);
      S.push({ ...p, s, h: q.h, clear: q.clear, g: terrainHeight(p.x, p.z) });
    }
    return S;
  };

  for (const t of V.tramos) {
    const S = secciones(t);
    const W = t.hw + BARRERA;
    const Wb = Math.max(1.4, t.hw * 0.55);
    for (let k = 0; k < S.length - 1; k++) {
      const A = S[k];
      const B = S[k + 1];
      if (A.clear <= 0.3 && B.clear <= 0.3) continue;
      const bajo = Math.min(A.clear, B.clear) < VIGA + 0.6;
      for (const lado of [1, -1]) {
        // Cara exterior (fascia) y, en rampas bajas, muro hasta el suelo.
        const ya = bajo ? A.g - 0.3 : A.h - LOSA;
        const yb = bajo ? B.g - 0.3 : B.h - LOSA;
        cara(conc, A, B, W, ya, W, A.h + ALTO_BARRERA, W, yb, W, B.h + ALTO_BARRERA, lado, gris);
        if (!bajo) {
          // Voladizo de la losa y alma inclinada de la viga cajón.
          cara(conc, A, B, Wb, A.h - VIGA, W, A.h - LOSA, Wb, B.h - VIGA, W, B.h - LOSA, lado, gris);
        }
      }
      if (!bajo) {
        // Fondo de la viga.
        cara(conc, A, B, -Wb, A.h - VIGA, Wb, A.h - VIGA, -Wb, B.h - VIGA, Wb, B.h - VIGA, 1, gris);
      }
    }
  }

  // Barreras New Jersey (cara interior pintada) y malla verde encima.
  for (const b of lay.barreras) {
    const t = V.tramos[b.tramo];
    const S = secciones(t);
    const lado = b.lado;
    for (const [s0, s1] of b.tramos) {
      // Murales: tramos de 4 a 14 m, la mitad pintados.
      let corte = s0;
      let color = gris;
      let poste = s0;
      for (let k = 0; k < S.length - 1; k++) {
        const A = S[k];
        const B = S[k + 1];
        if (B.s <= s0 || A.s >= s1) continue;
        if (A.s >= corte) {
          corte = A.s + rng.range(4, 14);
          color = rng.chance(0.5) ? rgb(MURALES[rng.int(0, MURALES.length - 1)]) : gris;
        }
        const hw = t.hw;
        const perfilNJ = [
          [hw, 0],
          [hw + 0.06, 0.08],
          [hw + 0.2, 0.34],
          [hw + 0.33, ALTO_BARRERA],
          [hw + BARRERA, ALTO_BARRERA],
        ];
        for (let i = 0; i < perfilNJ.length - 1; i++) {
          const [o0, y0] = perfilNJ[i];
          const [o1, y1] = perfilNJ[i + 1];
          cara(barr, A, B, o1, A.h + y1, o0, A.h + y0, o1, B.h + y1, o0, B.h + y0, lado, i < 3 ? color : gris);
        }
        // Malla: panel vertical sobre la barrera.
        const om = hw + BARRERA - 0.12;
        const yA = A.h + ALTO_BARRERA;
        const yB = B.h + ALTO_BARRERA;
        cara(malla, A, B, om, yA, om, yA + ALTO_MALLA, om, yB, om, yB + ALTO_MALLA, lado, [1, 1, 1], 0.8);
        // Pasamanos arriba.
        cara(metal, A, B, om + 0.04, yA + ALTO_MALLA, om - 0.04, yA + ALTO_MALLA, om + 0.04, yB + ALTO_MALLA, om - 0.04, yB + ALTO_MALLA, lado, [1, 1, 1]);
        if (A.s >= poste) {
          poste = A.s + 2.5;
          const px = A.x + A.nx * om * lado;
          const pz = A.z + A.nz * om * lado;
          cajaOrientada(metal, px, pz, A.dx, A.dz, 0.04, 0.04, yA, yA + ALTO_MALLA + 0.05, [1, 1, 1]);
        }
      }
    }
  }

  // Pilas redondas con su cabezal.
  for (const p of lay.pilas) {
    cilindro(conc, p.x, p.z, RADIO_PILA, p.y0, p.y1 - 0.8, 14, gris);
    const dx = -Math.sin(p.rot);
    const dz = -Math.cos(p.rot);
    cajaOrientada(conc, p.x, p.z, dx, dz, Math.max(1.6, p.w * 0.6), 0.7, p.y1 - 0.85, p.y1 + 0.02, gris);
  }

  // Faroles: poste galvanizado de 10 m, brazo hacia la vía y luminaria.
  for (const f of lay.faroles) {
    cilindro(postes, f.x, f.z, 0.11, f.y, f.y + 10, 8, [1, 1, 1]);
    const ax = f.x + f.dx * 1.6;
    const az = f.z + f.dz * 1.6;
    cajaOrientada(postes, (f.x + ax) / 2, (f.z + az) / 2, f.dx, f.dz, 0.05, 0.85, f.y + 9.85, f.y + 9.95, [1, 1, 1]);
    cajaOrientada(lamp, ax, az, f.dx, f.dz, 0.18, 0.35, f.y + 9.72, f.y + 9.86, [1, 1, 1]);
  }

  const root = new THREE.Group();
  root.name = 'viaducto';
  r.root.add(root);
  const add = (g, mat, name, cast = true) => {
    if (!g.vertexCount) return null;
    const m = new THREE.Mesh(g.build(), mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    m.name = name;
    root.add(m);
    return m;
  };
  const tex = r.tex?.concrete;
  const mConc = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: true, map: tex?.map ?? null, normalMap: tex?.normalMap ?? null });
  const mBarr = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, vertexColors: true, map: tex?.map ?? null });
  const mMalla = new THREE.MeshStandardMaterial({ color: VERDE_MALLA, roughness: 0.6, metalness: 0.3, map: mallaTexture(), alphaTest: 0.45, transparent: false, side: THREE.DoubleSide });
  const mMetal = new THREE.MeshStandardMaterial({ color: 0x9ea3a6, roughness: 0.45, metalness: 0.7 });
  const mVerde = new THREE.MeshStandardMaterial({ color: VERDE_MALLA, roughness: 0.55, metalness: 0.4 });
  const mLamp = new THREE.MeshStandardMaterial({ color: 0xdedcd4, roughness: 0.4, emissive: new THREE.Color(0xffd9a0), emissiveIntensity: 0 });
  r.nightMaterials?.push({ m: mLamp, max: 2.2 });
  add(conc, mConc, 'viaducto-concreto');
  add(barr, mBarr, 'viaducto-barreras');
  add(malla, mMalla, 'viaducto-malla', false);
  add(metal, mVerde, 'viaducto-marcos', false);
  add(postes, mMetal, 'viaducto-postes');
  add(lamp, mLamp, 'viaducto-luminarias', false);
  return root;
}
