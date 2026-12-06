// Bolsas de basura que reaccionan (antes eran de adorno: carros y balas las
// atravesaban). Cada bolsa de la ciudad (city.props, type 'trashbag') queda
// enlazada a su instancia del dibujo (render/props.js refs) y solo se toca
// esa instancia cuando algo le pasa:
//  - un vehículo despacio o el jugador a pie la empujan: rueda, se ladea y se
//    asienta;
//  - un vehículo rápido la revienta: queda aplastada y abierta en el piso, con
//    basura que sale volando (papel, plástico, cáscaras);
//  - un tiro la abolla (se hunde un poco, suelta pedacitos); con el segundo
//    tiro, o uno de escopeta, revienta; un machetazo o una navaja la abren.
// Un rato después, lejos del jugador y fuera de su vista, vuelve a estar como
// estaba (igual que lo que se tumba: game/destructibles.js).
// Sin asignaciones por cuadro: vectores y matrices de trabajo fijos.

import * as THREE from 'three';
import { forwardX, forwardZ } from '../sim/math.js';
import { instanceMatrix, setInstanceMatrix } from '../render/props.js';
import { GRID, groundHeight, terrainHeight } from '../sim/terrain.js';

// ------------------------------------------------------------------ ajustes
export const BOLSA = {
  /** Radio (m) de una bolsa para los choques y los tiros (se multiplica por su escala). */
  radio: 0.3,
  /** Un vehículo desde esta rapidez (m/s, ~23 km/h) la revienta; por debajo de velEmpuja ni la mueve. */
  velRevienta: 6.5,
  velEmpuja: 0.8,
  /** Empujada: fracción de la velocidad del que la toca que se lleva, y frenado contra el piso (m/s²). */
  empuje: 0.75,
  freno: 3.2,
  /** En una loma rueda cuesta abajo: fracción de la gravedad a lo largo de la pendiente (el freno, que en la loma es menor, la sostiene si es poca). */
  cuesta: 1,
  /** Rodando sola cuesta abajo no pasa de esto (m/s). */
  velMax: 3,
  /** Escalón (m) que alcanza a subir rodando (un sardinel lo frena); de ahí para abajo, cae. */
  escalon: 0.08,
  /** Giro (rad/s por m/s) y ladeo máximo (rad) al rodar. */
  giroPorVel: 1.6,
  ladeoMax: 0.5,
  /** Tiros que aguanta antes de reventar (la escopeta revienta de una). */
  tirosRevienta: 2,
  /** Reventada: alto (fracción) y ancho (fracción) de la bolsa aplastada. */
  aplastadaAlto: 0.32,
  aplastadaAncho: 1.35,
  /** Abollada por un tiro: alto y ancho. */
  abolladaAlto: 0.82,
  abolladaAncho: 1.08,
  /** Pedazos de basura que salen al reventar y al recibir un tiro. */
  pedazosRevienta: 22,
  pedazosTiro: 6,
  /** Reposición: segundos mínimos, distancia mínima al jugador (m) y que no se vea. */
  reponerTras: 60,
  distReponer: 60,
  /** Vehículos que se revisan: a menos de esta distancia (m) del jugador. */
  distVehiculos: 70,
  /** Celda (m) de la rejilla de búsqueda. */
  celda: 6,
};

// Colores de la basura: papel, cartón, plástico (verde, azul, blanco), cáscaras y la bolsa negra.
const PEDAZOS = [
  [0.86, 0.84, 0.78],
  [0.62, 0.48, 0.3],
  [0.22, 0.5, 0.28],
  [0.2, 0.32, 0.6],
  [0.9, 0.9, 0.88],
  [0.55, 0.42, 0.12],
  [0.08, 0.08, 0.08],
];

const ENTERA = 0;
const ABOLLADA = 1;
const REVENTADA = 2;

const _m = new THREE.Matrix4();
const _l = new THREE.Matrix4();
const _r = new THREE.Matrix4();
const _t = new THREE.Matrix4();
const _s = new THREE.Matrix4();
const _arr = new Array(16);
const _ax = new THREE.Vector3();

export class Bolsas {
  /**
   * game: necesita city.props, cityRenderer.propInstances (refs de las
   * instancias), world.vehicles, player, effects y audio (los dos últimos son
   * opcionales: en las pruebas no hay).
   */
  constructor(game) {
    this.game = game;
    const refs = game.cityRenderer?.propInstances ?? null;
    this.lista = [];
    this.grid = new Map();
    for (const p of game.city?.props ?? []) {
      if (p.type !== 'trashbag') continue;
      const h = refs?.get(p) ?? null;
      const y = p.y ?? terrainHeight(p.x, p.z) + GRID.curb;
      const b = { p, h, m0: null, x: p.x, z: p.z, x0: p.x, z0: p.z, y, y0: y, vy: 0, suelta: p.y === undefined, r: BOLSA.radio * (p.s ?? 1), estado: ENTERA, tiros: 0, vx: 0, vz: 0, rot: 0, giro: 0, ladeo: 0, alto: 1, ancho: 1, quieta: true, t: 0, tocada: false };
      this.lista.push(b);
      const k = this._key(p.x, p.z);
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k).push(b);
    }
    this.moviendo = new Set();
    this.tocadas = new Set();
    this.reventadas = 0;
    this.empujadas = 0;
    this._tRevisar = 0;
    this._rootY = game.cityRenderer?.root?.position.y ?? 0;
    this._px = null;
    this._pz = null;
  }

  _key(x, z) {
    return `${Math.floor(x / BOLSA.celda)},${Math.floor(z / BOLSA.celda)}`;
  }

  /** Bolsas cerca de (x, z) dentro de un radio r (m) (las de las celdas que toca). */
  *cerca(x, z, r) {
    const c = BOLSA.celda;
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++) {
      for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) {
        const l = this.grid.get(`${i},${j}`);
        if (l) for (const b of l) yield b;
      }
    }
  }

  // -------------------------------------------------------------- pose
  /** Reescribe la matriz de su instancia: corrida, girada, ladeada y aplastada sobre su base. */
  _pose(b) {
    if (!b.h) return;
    if (!b.m0) b.m0 = instanceMatrix(b.h, new Array(16));
    _m.fromArray(b.m0);
    const tx = _m.elements[12];
    const ty = _m.elements[13];
    const tz = _m.elements[14];
    _l.copy(_m).setPosition(0, 0, 0);
    // Ladeo hacia donde rueda, giro sobre su eje y aplastado en el alto del mundo.
    const mv = Math.hypot(b.vx, b.vz);
    if (mv > 1e-3) _ax.set(b.vz / mv, 0, -b.vx / mv);
    else _ax.set(1, 0, 0);
    _r.makeRotationAxis(_ax, b.ladeo).multiply(_t.makeRotationY(b.rot));
    _s.makeScale(b.ancho, b.alto, b.ancho);
    _m.multiplyMatrices(_s, _r).multiply(_l);
    _m.setPosition(tx + (b.x - b.x0), ty + (b.y - b.y0), tz + (b.z - b.z0));
    _m.toArray(_arr);
    setInstanceMatrix(b.h, _arr);
  }

  _tocar(b) {
    b.tocada = true;
    b.t = 0;
    this.tocadas.add(b);
  }

  // -------------------------------------------------------------- acciones
  /** Empuja la bolsa con la velocidad (vx, vz) del que la toca. */
  empujar(b, vx, vz) {
    if (b.estado === REVENTADA) {
      // Reventada: los restos se arrastran un poco, sin rodar.
      b.vx += vx * BOLSA.empuje * 0.35;
      b.vz += vz * BOLSA.empuje * 0.35;
    } else {
      b.vx += vx * BOLSA.empuje;
      b.vz += vz * BOLSA.empuje;
      b.giro += (Math.random() - 0.5) * Math.hypot(vx, vz) * BOLSA.giroPorVel;
    }
    b.quieta = false;
    this.moviendo.add(b);
    this._tocar(b);
    this.empujadas++;
  }

  /** La revienta: aplastada y abierta, con basura que sale hacia (dirX, dirZ) a `vel` m/s. */
  reventar(b, dirX = 0, dirZ = 0, vel = 4) {
    if (b.estado === REVENTADA) return false;
    b.estado = REVENTADA;
    b.alto = BOLSA.aplastadaAlto;
    b.ancho = BOLSA.aplastadaAncho;
    b.ladeo = 0;
    b.vx += dirX * Math.min(vel, 12) * 0.25;
    b.vz += dirZ * Math.min(vel, 12) * 0.25;
    b.quieta = false;
    this.moviendo.add(b);
    this._tocar(b);
    this._pose(b);
    this.reventadas++;
    this._basura(b, BOLSA.pedazosRevienta, dirX, dirZ, vel);
    this.game.audio?.bolsa?.({ x: b.x, y: this._y(b) + 0.3, z: b.z }, true);
    return true;
  }

  /** Un tiro: la abolla y suelta pedacitos; con el segundo (o con escopeta) revienta. */
  disparo(b, dir, escopeta = false) {
    b.tiros++;
    if (escopeta || b.tiros >= BOLSA.tirosRevienta) return this.reventar(b, dir.x, dir.z, 6);
    b.estado = ABOLLADA;
    b.alto = BOLSA.abolladaAlto;
    b.ancho = BOLSA.abolladaAncho;
    b.vx += dir.x * 0.8;
    b.vz += dir.z * 0.8;
    b.giro += (Math.random() - 0.5) * 3;
    b.quieta = false;
    this.moviendo.add(b);
    this._tocar(b);
    this._basura(b, BOLSA.pedazosTiro, dir.x, dir.z, 2.5);
    this.game.audio?.bolsa?.({ x: b.x, y: this._y(b) + 0.3, z: b.z }, false);
    return false;
  }

  _y(b) {
    return b.y + this._rootY;
  }

  _basura(b, n, dx, dz, vel) {
    const fx = this.game.effects;
    if (!fx?.basura) return;
    fx.basura({ x: b.x, y: this._y(b) + 0.25 * (b.p.s ?? 1), z: b.z }, n, dx, dz, vel, PEDAZOS);
  }

  /** La bolsa más cercana que cruza el rayo (o, d) antes de `maxT` m, o null. {b, t}. */
  rayo(o, d, maxT) {
    // Se recorre en pasos de una celda a lo largo del rayo (los tiros son cortos).
    let best = null;
    const paso = BOLSA.celda;
    const vistas = new Set();
    for (let s = 0; s <= maxT + paso; s += paso) {
      const cx = o.x + d.x * Math.min(s, maxT);
      const cz = o.z + d.z * Math.min(s, maxT);
      for (const b of this.cerca(cx, cz, paso)) {
        if (vistas.has(b)) continue;
        vistas.add(b);
        const by = this._y(b) + 0.25 * (b.p.s ?? 1) * b.alto;
        const lx = b.x - o.x;
        const ly = by - o.y;
        const lz = b.z - o.z;
        const t = lx * d.x + ly * d.y + lz * d.z;
        if (t < 0 || t > maxT) continue;
        const px = o.x + d.x * t - b.x;
        const py = o.y + d.y * t - by;
        const pz = o.z + d.z * t - b.z;
        const r = b.r * (b.estado === REVENTADA ? 0.6 : 1);
        if (px * px + py * py + pz * pz <= r * r && (!best || t < best.t)) best = { b, t };
      }
      if (best && best.t < s) break;
    }
    return best;
  }

  // -------------------------------------------------------------- cada cuadro
  update(dt, visto = null) {
    if (dt <= 0 || !this.lista.length) return;
    const g = this.game;
    const p = g.player;
    // 1) Vehículos que se mueven cerca del jugador.
    const D = BOLSA.distVehiculos;
    for (const v of g.world?.vehicles ?? []) {
      const s = v.state;
      if (!s) continue;
      const sp = Math.abs(s.forwardSpeed ?? 0);
      if (sp < BOLSA.velEmpuja || Math.abs(s.x - p.x) > D || Math.abs(s.z - p.z) > D) continue;
      const fx = forwardX(s.heading);
      const fz = forwardZ(s.heading);
      const L = (s.spec?.length ?? 4.4) / 2;
      const W = (s.spec?.width ?? 1.8) / 2;
      for (const b of this.cerca(s.x, s.z, L + 1)) {
        const dx = b.x - s.x;
        const dz = b.z - s.z;
        const lf = dx * fx + dz * fz;
        const lr = dx * fz - dz * fx;
        if (Math.abs(lf) > L + b.r || Math.abs(lr) > W + b.r) continue;
        const vx = s.vx ?? fx * s.forwardSpeed;
        const vz = s.vz ?? fz * s.forwardSpeed;
        if (sp >= BOLSA.velRevienta && b.estado !== REVENTADA) this.reventar(b, vx / sp, vz / sp, sp);
        else {
          // Fuera del carro por delante (o por detrás en reversa) y con su velocidad.
          const lado = Math.sign(s.forwardSpeed || 1);
          const sal = (L + b.r + 0.05) * lado - lf;
          b.x += fx * sal;
          b.z += fz * sal;
          this.empujar(b, vx * 0.6, vz * 0.6);
        }
      }
    }
    // 2) El jugador a pie las patea al pasar (su velocidad, de lo que se movió en el cuadro).
    const pvx = this._px === null ? 0 : (p.x - this._px) / dt;
    const pvz = this._pz === null ? 0 : (p.z - this._pz) / dt;
    this._px = p.x;
    this._pz = p.z;
    if (!p.inVehicle && p.alive !== false) {
      const vx = Math.abs(pvx) < 12 ? pvx : 0;
      const vz = Math.abs(pvz) < 12 ? pvz : 0;
      const ps = Math.hypot(vx, vz);
      if (ps > 1) {
        for (const b of this.cerca(p.x, p.z, 1)) {
          const dx = b.x - p.x;
          const dz = b.z - p.z;
          const d = Math.hypot(dx, dz);
          if (d > b.r + 0.32 || (dx * vx + dz * vz) <= 0) continue;
          b.x = p.x + (dx / (d || 1)) * (b.r + 0.33);
          b.z = p.z + (dz / (d || 1)) * (b.r + 0.33);
          this.empujar(b, vx * 0.7, vz * 0.7);
        }
      }
    }
    // 3) Las que se mueven: frenan contra el piso, ruedan y se asientan.
    for (const b of this.moviendo) {
      // Pendiente del piso bajo la bolsa (la del suelo de verdad: andén, calzada, escalas).
      let gx = 0;
      let gz = 0;
      if (b.suelta) {
        const e = 0.35;
        gx = (groundHeight(b.x + e, b.z, b.y + 0.3) - groundHeight(b.x - e, b.z, b.y + 0.3)) / (2 * e);
        gz = (groundHeight(b.x, b.z + e, b.y + 0.3) - groundHeight(b.x, b.z - e, b.y + 0.3)) / (2 * e);
        // (Un sardinel no es una loma.)
        if (Math.abs(gx) > 0.6) gx = 0;
        if (Math.abs(gz) > 0.6) gz = 0;
      }
      const enElAire = b.suelta && b.y > groundHeight(b.x, b.z, b.y + 0.3) + 0.02;
      // En la loma rueda más fácil (el freno es contra el piso plano).
      const pend = Math.hypot(gx, gz);
      const freno = BOLSA.freno / (1 + 4 * pend);
      if (!enElAire) {
        // Cuesta abajo empuja; el freno contra el piso la para.
        const k = b.estado === REVENTADA ? 0 : 9.8 * BOLSA.cuesta;
        b.vx -= gx * k * dt;
        b.vz -= gz * k * dt;
        const v = Math.hypot(b.vx, b.vz);
        if (v > 1e-3) {
          const nv = Math.min(BOLSA.velMax, Math.max(0, v - freno * dt));
          b.vx *= nv / v;
          b.vz *= nv / v;
        }
      }
      const v = Math.hypot(b.vx, b.vz);
      const nx = b.x + b.vx * dt;
      const nz = b.z + b.vz * dt;
      if (b.suelta) {
        const g = groundHeight(nx, nz, b.y + 0.3);
        if (g > b.y + BOLSA.escalon) {
          // Contra un sardinel o una escala: rebota un poco y no se sube.
          b.vx *= -0.25;
          b.vz *= -0.25;
        } else {
          b.x = nx;
          b.z = nz;
          if (g >= b.y - 0.06 && b.vy === 0) {
            // Sigue el piso (también loma abajo); solo de un escalón cae.
            b.y = g;
          } else {
            // Se baja del andén (o del escalón): cae hasta el piso.
            b.vy -= 9.8 * dt;
            b.y = Math.max(g, b.y + b.vy * dt);
            if (b.y === g) b.vy = 0;
          }
        }
      } else {
        b.x = nx;
        b.z = nz;
      }
      if (b.estado !== REVENTADA) {
        b.rot += b.giro * dt;
        b.giro *= Math.exp(-2.5 * dt);
        b.ladeo += (Math.min(BOLSA.ladeoMax, v * 0.18) - b.ladeo) * Math.min(1, 6 * dt);
      }
      this._pose(b);
      if (v < 0.03 && Math.abs(b.giro) < 0.05 && b.ladeo < 0.02 && !enElAire && (b.estado === REVENTADA || pend * 9.8 * BOLSA.cuesta < freno * 0.9)) {
        b.vx = 0;
        b.vz = 0;
        b.quieta = true;
        this.moviendo.delete(b);
      }
    }
    // 4) Reposición (se revisa cada 0,5 s): lejos, fuera de la vista y pasado el tiempo.
    for (const b of this.tocadas) b.t += dt;
    if ((this._tRevisar -= dt) > 0) return;
    this._tRevisar = 0.5;
    for (const b of [...this.tocadas]) {
      if (b.t < BOLSA.reponerTras || !b.quieta) continue;
      if (Math.hypot(b.x - p.x, b.z - p.z) < BOLSA.distReponer) continue;
      if (visto && (visto(b.x, this._y(b), b.z, 1) || visto(b.x0, this._y(b), b.z0, 1))) continue;
      this.reponer(b);
    }
  }

  /** Vuelve a dejarla como estaba. */
  reponer(b) {
    b.x = b.x0;
    b.z = b.z0;
    b.y = b.y0;
    b.vy = 0;
    b.vx = b.vz = b.giro = b.rot = b.ladeo = 0;
    b.alto = b.ancho = 1;
    b.estado = ENTERA;
    b.tiros = 0;
    b.quieta = true;
    b.tocada = false;
    this.moviendo.delete(b);
    this.tocadas.delete(b);
    if (b.h && b.m0) setInstanceMatrix(b.h, b.m0);
  }

  /** Resumen (pruebas y window.__game). */
  stats() {
    return { bolsas: this.lista.length, enlazadas: this.lista.filter((b) => b.h).length, reventadas: this.reventadas, empujadas: this.empujadas, moviendo: this.moviendo.size, tocadas: this.tocadas.size };
  }
}
