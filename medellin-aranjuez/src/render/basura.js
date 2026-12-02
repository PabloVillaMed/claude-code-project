// Basura que sale de una bolsa al reventar o con un tiro (game/bolsas.js):
// piezas de verdad en vez de puntos de luz (se veían como chispas).
// - papel: hoja arrugada blanca o crema;
// - periódico: hoja doblada con columnas impresas (canvas);
// - vaso: vaso desechable, blanco o de plástico rojo;
// - envoltura: papelito de colores (paquetes, dulces).
// Saltan, giran y caen (el papel frena en el aire y se mece), quedan
// acostados en el piso un rato y se encogen hasta desaparecer. Una malla
// instanciada por clase: cuatro llamadas de dibujo para toda la basura.

import * as THREE from 'three';
import { groundHeight } from '../sim/terrain.js';

export const BASURA = {
  /** Piezas vivas como máximo (por clase); al pasar se recicla la más vieja. */
  max: 120,
  /** Segundos en el piso antes de encogerse, y cuánto tarda en desaparecer. */
  quedan: 40,
  desvanece: 1.5,
  /** Proporción de cada clase. */
  mezcla: [
    ['papel', 0.38],
    ['periodico', 0.22],
    ['vaso', 0.2],
    ['envoltura', 0.2],
  ],
  /** Arrastre del aire de lado (1/s) y velocidad límite al caer (m/s): el papel planea, el vaso no. */
  arrastre: { papel: 1.8, periodico: 1.6, envoltura: 2.0, vaso: 0.5 },
  caida: { papel: 1.4, periodico: 1.6, envoltura: 1.2, vaso: 7 },
  /** Altura del centro sobre el piso cuando quedan quietas (m). */
  grosor: { papel: 0.012, periodico: 0.01, envoltura: 0.008, vaso: 0.036 },
  gravedad: 9.8,
};

const PAPEL = ['#f3f1ea', '#ebe6d8', '#dfd8c6', '#f2e7b8', '#e6eef2'];
const VASO = ['#f5f5f2', '#f5f5f2', '#c8302b', '#2f6fb5'];
const ENVOLTURA = ['#d8322c', '#e8b21f', '#2f7fc1', '#3e9e57', '#e3e3e3', '#7a3fa0'];

/** Hoja de periódico: titular, columnas de renglones y una foto gris. */
function texturaPeriodico() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 96;
  const g = cv.getContext('2d');
  g.fillStyle = '#e9e5da';
  g.fillRect(0, 0, 128, 96);
  g.fillStyle = '#2b2b2b';
  g.fillRect(8, 6, 112, 9);
  g.fillStyle = '#8d8b86';
  g.fillRect(70, 22, 50, 30);
  g.fillStyle = '#5a5955';
  for (let col = 0; col < 3; col++) {
    const x0 = 8 + col * 38;
    for (let y = 22; y < 90; y += 4) {
      if (col === 2 && y < 54) continue;
      g.fillRect(x0, y, 32 - ((y * 7 + col * 5) % 9), 1.6);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Plano en el piso (XZ) con un arrugado suave hecho al azar fijo. */
function hojaArrugada(w, d, seg, arruga, semilla) {
  const geo = new THREE.PlaneGeometry(w, d, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  let s = semilla;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) - 0.5;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + rnd() * arruga);
  geo.computeVertexNormals();
  return geo;
}

/** Hoja de periódico doblada a la mitad (en V muy abierta). */
function hojaDoblada(w, d) {
  const geo = new THREE.PlaneGeometry(w, d, 2, 1);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) < 1e-6) p.setY(i, 0.025);
  geo.computeVertexNormals();
  return geo;
}

/** Vaso desechable abierto, parado sobre su base (eje Y). */
function vaso() {
  const pared = new THREE.CylinderGeometry(0.037, 0.027, 0.095, 10, 1, true);
  const fondo = new THREE.CircleGeometry(0.027, 10);
  fondo.rotateX(Math.PI / 2);
  fondo.translate(0, -0.0475, 0);
  const geo = new THREE.BufferGeometry();
  const pos = [];
  const nor = [];
  for (const g of [pared, fondo]) {
    const gi = g.index ? g.toNonIndexed() : g;
    pos.push(...gi.attributes.position.array);
    nor.push(...gi.attributes.normal.array);
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return geo;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _x = new THREE.Vector3(1, 0, 0);
const _y = new THREE.Vector3(0, 1, 0);

export class Basura {
  constructor(scene) {
    const papel = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.92 });
    const periodico = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.95, map: texturaPeriodico() });
    const plastico = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.45 });
    const brillo = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.35, metalness: 0.15 });
    const defs = {
      papel: [hojaArrugada(0.12, 0.09, 3, 0.03, 7), papel],
      periodico: [hojaDoblada(0.24, 0.17), periodico],
      vaso: [vaso(), plastico],
      envoltura: [hojaArrugada(0.07, 0.05, 2, 0.02, 3), brillo],
    };
    this.clases = {};
    for (const [k, [geo, mat]] of Object.entries(defs)) {
      const mesh = new THREE.InstancedMesh(geo, mat, BASURA.max);
      mesh.count = 0;
      mesh.frustumCulled = false; // pocas piezas y repartidas: más barato que medirlas
      mesh.receiveShadow = true;
      mesh.name = `basura-${k}`;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, _c.set(0xffffff));
      scene.add(mesh);
      this.clases[k] = { mesh, piezas: [] };
    }
  }

  /** Piezas vivas (para las pruebas y la depuración). */
  get vivas() {
    let n = 0;
    for (const c of Object.values(this.clases)) n += c.piezas.length;
    return n;
  }

  _clase(r) {
    let acc = 0;
    for (const [k, p] of BASURA.mezcla) if (r < (acc += p)) return k;
    return BASURA.mezcla[0][0];
  }

  /**
   * Suelta `n` piezas desde `pos` hacia (dx, dz) con fuerza `vel` (m/s).
   * `piso`: altura del piso bajo la bolsa (respaldo si groundHeight no da número).
   */
  soltar(pos, n, dx, dz, vel, piso) {
    const k = Math.min(1, 0.35 + vel / 12);
    for (let i = 0; i < n; i++) {
      const clase = this._clase(Math.random());
      const C = this.clases[clase];
      if (C.piezas.length >= BASURA.max) C.piezas.shift();
      const a = Math.random() * Math.PI * 2;
      const h = (0.5 + Math.random() * 1.8) * k;
      const lista = clase === 'vaso' ? VASO : clase === 'envoltura' ? ENVOLTURA : clase === 'periodico' ? ['#ffffff', '#f4f1e8'] : PAPEL;
      C.piezas.push({
        x: pos.x + (Math.random() - 0.5) * 0.25,
        y: pos.y + Math.random() * 0.15,
        z: pos.z + (Math.random() - 0.5) * 0.25,
        vx: Math.cos(a) * h + dx * vel * 0.22,
        vy: 1 + Math.random() * 2.4 * k,
        vz: Math.sin(a) * h + dz * vel * 0.22,
        q: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6.3, Math.random() * 6.3, Math.random() * 6.3)),
        w: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(14),
        s: 0.8 + Math.random() * 0.45,
        color: lista[Math.floor(Math.random() * lista.length)],
        fase: Math.random() * 6.3,
        vida: 0,
        toco: null, // segundos hasta tocar el piso por primera vez
        piso,
        suelo: false,
        quieta: null, // orientación en el piso
        t: 0,
      });
    }
  }

  update(dt) {
    const g = BASURA.gravedad;
    for (const [clase, C] of Object.entries(this.clases)) {
      const arr = BASURA.arrastre[clase];
      const limite = BASURA.caida[clase];
      const gr = BASURA.grosor[clase];
      const papel = clase !== 'vaso';
      for (let i = C.piezas.length - 1; i >= 0; i--) {
        const p = C.piezas[i];
        p.t += dt;
        p.vida += dt;
        if (!p.suelo) {
          p.vy -= g * dt;
          const f = Math.exp(-arr * dt);
          p.vx *= f;
          p.vz *= f;
          // Al bajar, el aire la lleva a su velocidad límite (la hoja planea).
          if (p.vy < -limite) p.vy += (-limite - p.vy) * (1 - Math.exp(-10 * dt));
          if (papel) {
            // La hoja se mece de lado a lado mientras cae.
            p.vx += Math.cos(p.t * 7 + p.fase) * 2.2 * dt;
            p.vz += Math.sin(p.t * 6 + p.fase) * 2.2 * dt;
          }
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          _v.copy(p.w).multiplyScalar(dt);
          const ang = _v.length();
          if (ang > 1e-6) p.q.premultiply(_q.setFromAxisAngle(_v.divideScalar(ang), ang));
          const h = groundHeight(p.x, p.z);
          const suelo = Number.isFinite(h) ? h : p.piso;
          if (p.y <= suelo + gr) {
            p.y = suelo + gr;
            p.toco ??= p.vida;
            if (!papel && p.vy < -2) {
              // El vaso rebota un poco y sigue rodando.
              p.vy *= -0.3;
              p.w.multiplyScalar(0.6);
            } else {
              p.suelo = true;
              p.vy = 0;
              p.t = 0;
              // Acostada: de plano (el vaso, de lado), con un giro cualquiera.
              const yaw = _q2.setFromAxisAngle(_y, Math.random() * Math.PI * 2);
              p.quieta = new THREE.Quaternion().copy(yaw);
              if (!papel) p.quieta.multiply(_q.setFromAxisAngle(_x, Math.PI / 2));
              else p.quieta.multiply(_q.setFromAxisAngle(_x, (Math.random() - 0.5) * 0.25));
            }
          }
        } else {
          // Se arrastra un poco y se acomoda.
          const f = Math.exp(-7 * dt);
          p.vx *= f;
          p.vz *= f;
          if (Math.abs(p.vx) + Math.abs(p.vz) > 1e-3) {
            p.x += p.vx * dt;
            p.z += p.vz * dt;
            // Sigue el piso mientras se arrastra (en la loma no flota ni se hunde).
            const h = groundHeight(p.x, p.z);
            if (Number.isFinite(h)) p.y = h + gr;
          }
          p.q.slerp(p.quieta, 1 - Math.exp(-10 * dt));
          if (p.t > BASURA.quedan + BASURA.desvanece) {
            C.piezas.splice(i, 1);
            continue;
          }
        }
      }
      // Matrices e instancias (de la más vieja a la más nueva).
      const mesh = C.mesh;
      for (let i = 0; i < C.piezas.length; i++) {
        const p = C.piezas[i];
        const fin = p.suelo ? Math.max(0, Math.min(1, (BASURA.quedan + BASURA.desvanece - p.t) / BASURA.desvanece)) : 1;
        const s = p.s * fin;
        _m.compose(_v.set(p.x, p.y, p.z), p.q, _s.set(s, s, s));
        mesh.setMatrixAt(i, _m);
        mesh.setColorAt(i, _c.set(p.color));
      }
      mesh.count = C.piezas.length;
      if (C.piezas.length) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
  }
}
