// Utilería que se tumba en el juego: postes, faroles, placas y árboles.
// Arma el registro (sim/destructibles.js, lo consulta la física de los
// vehículos) y su dibujo (render/destructibles.js), avanza las caídas y
// convierte sus eventos en sonido (game/audio.js tumbe), chispas u hojas
// (render/effects.js) y una sacudida corta de la cámara.

import * as THREE from 'three';
import { Destructibles } from '../sim/destructibles.js';
import { groundHeight } from '../sim/terrain.js';
import { DestructiblesView } from '../render/destructibles.js';

// Columna de agua del hidrante: un cono abierto con rayas blancas que suben (compartido).
let _colGeo = null;
let _colMat = null;
function columnaGeo() {
  if (!_colGeo) {
    _colGeo = new THREE.CylinderGeometry(0.2, 0.07, 1, 12, 1, true);
    _colGeo.translate(0, 0.5, 0); // base en el piso, alto 1 (se escala)
  }
  return _colGeo;
}
function columnaMat() {
  if (_colMat) return _colMat;
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 128;
  const x = cv.getContext('2d');
  x.fillStyle = 'rgba(225,236,255,0.38)';
  x.fillRect(0, 0, 64, 128);
  for (let i = 0; i < 70; i++) {
    const a = 0.3 + Math.random() * 0.6;
    x.fillStyle = `rgba(255,255,255,${a})`;
    x.fillRect(Math.random() * 64, Math.random() * 128, 1 + Math.random() * 3, 10 + Math.random() * 40);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 1.5);
  t.colorSpace = THREE.SRGBColorSpace;
  // Se desvanece arriba (donde el chorro se abre en gotas y niebla): alphaMap fijo, de abajo a arriba.
  const ca = document.createElement('canvas');
  ca.width = 4;
  ca.height = 64;
  const y = ca.getContext('2d');
  const gr = y.createLinearGradient(0, 64, 0, 0);
  gr.addColorStop(0, '#fff');
  gr.addColorStop(0.55, '#ddd');
  gr.addColorStop(1, '#000');
  y.fillStyle = gr;
  y.fillRect(0, 0, 4, 64);
  const am = new THREE.CanvasTexture(ca);
  _colMat = new THREE.MeshBasicMaterial({ map: t, alphaMap: am, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, fog: true });
  return _colMat;
}

// ------------------------------------------------------------------ ajustes
/** Sacudida de cámara al tumbar algo: por m/s del vehículo y tope (poca: no es un choque). */
export const SACUDIDA_POR_VEL = 0.006;
export const SACUDIDA_MAX = 0.12;
/** Sacudida cuando lo tumbado cae al piso a menos de DIST_SACUDIDA_SUELO m del jugador. */
export const SACUDIDA_SUELO = 0.05;
export const DIST_SACUDIDA_SUELO = 15;
/** Ráfagas de chispas (effects.impact, 10 chispas cada una) al golpear algo metálico y al caer. */
export const CHISPAS_GOLPE = 2;
export const CHISPAS_SUELO = 1;
/** Hojas (effects.puff) que suelta un árbol al golpearlo y al caer al piso. */
export const HOJAS_GOLPE = 10;
export const HOJAS_SUELO = 16;
/** Color, tamaño (m) y vida (s) de las hojas que caen. */
export const COLOR_HOJAS = [0.28, 0.42, 0.16];
export const TAMANO_HOJA = 0.22;
export const VIDA_HOJA = 1.8;
/** Tierra de una jardinera volteada. */
export const COLOR_TIERRA = [0.3, 0.22, 0.15];
/**
 * Hidrante reventado: el chorro dura `dura` s (los últimos `apaga` s va
 * bajando), sube a `vel` m/s (~3,7 m de alto), con `gotas` por segundo en la
 * columna, `niebla` arriba y `charco` salpicando abajo. Empuja a quien se le
 * pare encima (radio `radio` m, `empuje` m/s). A lo sumo `max` a la vez.
 */
export const CHORRO = { dura: 35, apaga: 6, vel: 8.5, alto: 3.4, gotas: 80, niebla: 12, charco: 16, radio: 0.75, empuje: 3.2, max: 2, color: [0.86, 0.92, 1] };
/** Más lejos que esto (m) de la cámara, lo tumbado ya no se distingue: se puede reponer aunque quede dentro del cuadro. */
export const DIST_VISTA = 220;

export class Tumbables {
  constructor(game) {
    this.game = game;
    this.sim = new Destructibles(game.city, { groundHeight });
    this.view = new DestructiblesView(game.cityRenderer, this.sim);
    // ¿Lo ve la cámara? (para no reponer algo frente al jugador). El frustum
    // se arma una sola vez por paso y solo si hay algo que revisar.
    this._frustum = new THREE.Frustum();
    this._pv = new THREE.Matrix4();
    this._sph = new THREE.Sphere();
    this._listo = false;
    this._visto = (x, y, z, r) => {
      const cam = game.camera;
      const cp = cam.position;
      if ((x - cp.x) ** 2 + (z - cp.z) ** 2 > (DIST_VISTA + r) ** 2) return false;
      if (!this._listo) {
        this._frustum.setFromProjectionMatrix(this._pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
        this._listo = true;
      }
      this._sph.center.set(x, y, z);
      this._sph.radius = r;
      return this._frustum.intersectsSphere(this._sph);
    };
    this._p = { x: 0, y: 0, z: 0 };
    this._n = { x: 0, y: 0, z: 0 };
    this.ms = 0; // tiempo del último paso (pruebas)
    this.chorros = []; // hidrantes reventados: { e, x, y, z, t, acc: [columna, niebla, charco] }
  }

  update(dt) {
    const s = this.sim;
    const t0 = performance.now();
    if (dt > 0) {
      const p = this.game.player;
      const at = p.inVehicle ? p.vehicle.state : p;
      this._listo = false;
      s.update(dt, at.x, at.z, this._visto);
    }
    this.view.update();
    for (let j = 0; j < s.nEventos; j++) this._efecto(s.eventos[j]);
    s.limpiarEventos();
    if (dt > 0) this._chorros(dt);
    else if (!this.chorros.length) this.game.audio.chorro?.(null);
    this.ms = performance.now() - t0;
  }

  _efecto(ev) {
    const g = this.game;
    const e = ev.e;
    const cfg = e.cfg;
    const madera = cfg.material === 'madera';
    g.audio.tumbe(ev, cfg.material, ev.fuerza, ev.tipo);
    if (cfg.material === 'concreto') {
      this._tierra(ev, ev.tipo === 'golpe' ? 1 : 0.6);
      if (ev.tipo === 'golpe' && e.porJugador) g.camRig.shake(Math.min(SACUDIDA_MAX, ev.fuerza * SACUDIDA_POR_VEL * 0.6));
      return;
    }
    if (ev.tipo === 'golpe' && cfg.agua) this._abrirChorro(e);
    if (ev.tipo === 'golpe') {
      // Hacia el vehículo y un poco arriba.
      this._n.x = -e.dirX;
      this._n.y = 0.4;
      this._n.z = -e.dirZ;
      if (madera) {
        this._hojas(e, HOJAS_GOLPE, 0.8);
        g.effects.impact(ev, this._n, 'dust');
      } else {
        for (let k = 0; k < CHISPAS_GOLPE; k++) g.effects.impact(ev, this._n, 'spark');
        // El farol revienta: chispazo en el bombillo.
        if (cfg.luz) g.effects.impact(this.sim.punta(e, this._p, 0.95), null, 'spark');
      }
      if (e.porJugador) g.camRig.shake(Math.min(SACUDIDA_MAX, ev.fuerza * SACUDIDA_POR_VEL));
      return;
    }
    // 'suelo': la punta da contra el piso.
    if (madera) this._hojas(e, HOJAS_SUELO, 0.75);
    else for (let k = 0; k < CHISPAS_SUELO; k++) g.effects.impact(ev, null, 'spark');
    g.effects.impact(ev, null, 'dust');
    const p = g.player;
    if (Math.hypot(ev.x - p.x, ev.z - p.z) < DIST_SACUDIDA_SUELO) g.camRig.shake(SACUDIDA_SUELO);
  }

  /** El hidrante se reventó: el agua sale por la base, donde estaba parado. */
  _abrirChorro(e) {
    if (this.chorros.some((c) => c.e === e)) return;
    if (this.chorros.length >= CHORRO.max) this._cerrarChorro(this.chorros.shift());
    const x = e.prop.x;
    const z = e.prop.z;
    const y = groundHeight(x, z);
    const col = new THREE.Mesh(columnaGeo(), columnaMat());
    col.position.set(x, y, z);
    col.scale.set(1, 0.01, 1);
    col.frustumCulled = false;
    col.renderOrder = 2;
    this.game.scene.add(col);
    this.chorros.push({ e, x, y, z, t: 0, acc: [0, 0, 0], col });
  }

  _cerrarChorro(c) {
    c.col?.removeFromParent();
  }

  /** Agua de los hidrantes reventados: gotas, niebla, salpicadura, empujón y siseo. */
  _chorros(dt) {
    const g = this.game;
    const C = CHORRO;
    let cerca = null;
    let dCerca = Infinity;
    const lp = g.player;
    for (let i = this.chorros.length - 1; i >= 0; i--) {
      const c = this.chorros[i];
      c.t += dt;
      // Se acabó, o ya lo repusieron (sim/destructibles.js reponer).
      if (c.t > C.dura || c.e.estado === 0) {
        this._cerrarChorro(c);
        this.chorros.splice(i, 1);
        continue;
      }
      const k = Math.min(1, (C.dura - c.t) / C.apaga) * Math.min(1, c.t / 0.25);
      // Columna: crece al abrirse, tiembla un poco y baja al final.
      c.col.scale.set(0.9 + 0.2 * Math.random(), Math.max(0.01, C.alto * k * (0.94 + 0.08 * Math.random())), 0.9 + 0.2 * Math.random());
      const d = Math.hypot(lp.x - c.x, lp.z - c.z);
      if (d < dCerca) {
        dCerca = d;
        cerca = c;
      }
      if (d > 140) continue; // lejos: ni se ve
      const P = this._p;
      // Columna: gotas que suben y caen.
      c.acc[0] += C.gotas * k * dt;
      for (; c.acc[0] >= 1; c.acc[0]--) {
        P.x = c.x + (Math.random() - 0.5) * 0.08;
        P.y = c.y + 0.3;
        P.z = c.z + (Math.random() - 0.5) * 0.08;
        g.effects.puff(P, 0.14 + Math.random() * 0.1, C.color, 0.7, C.vel * k * (0.85 + Math.random() * 0.3), 1.7, { liso: true, grav: 9.8, grow: 0.22, drag: 0.04, vx: (Math.random() - 0.5) * 0.9, vz: (Math.random() - 0.5) * 0.9, piso: c.y });
      }
      // Niebla arriba, donde el chorro se abre.
      c.acc[1] += C.niebla * k * dt;
      for (; c.acc[1] >= 1; c.acc[1]--) {
        P.x = c.x + (Math.random() - 0.5) * 0.6;
        P.y = c.y + 2.2 + Math.random() * 1.4 * k;
        P.z = c.z + (Math.random() - 0.5) * 0.6;
        g.effects.puff(P, 0.4, [0.92, 0.95, 1], 0.14, 0.3, 1.1, { grow: 1.3, vx: (Math.random() - 0.5) * 1.2, vz: (Math.random() - 0.5) * 1.2 });
      }
      // Salpicadura en el piso.
      c.acc[2] += C.charco * k * dt;
      for (; c.acc[2] >= 1; c.acc[2]--) {
        const a = Math.random() * Math.PI * 2;
        const r = 0.4 + Math.random() * 1.1;
        P.x = c.x + Math.cos(a) * r;
        P.y = c.y + 0.05;
        P.z = c.z + Math.sin(a) * r;
        g.effects.puff(P, 0.16, C.color, 0.6, 1.6 + Math.random(), 0.5, { liso: true, grav: 9.8, grow: 0.3, vx: Math.cos(a) * 1.2, vz: Math.sin(a) * 1.2, piso: c.y });
      }
      // Empuja a quien se le pare encima (el jugador a pie y la gente).
      if (k > 0.2) {
        if (!lp.inVehicle && !lp.dead && d < C.radio) {
          // Lo levanta y lo bota de lado (en el aire la aceleración es poca: el empujón dura).
          const ps = lp.state;
          const ux = d > 1e-3 ? (lp.x - c.x) / d : 1;
          const uz = d > 1e-3 ? (lp.z - c.z) / d : 0;
          if (ps.onGround) {
            ps.vel.x = ux * C.empuje * k;
            ps.vel.z = uz * C.empuje * k;
            ps.vel.y = 3.2 * k;
            ps.onGround = false;
          }
        }
        for (const p of g.world.peds) {
          if (!p.alive || Math.abs(p.x - c.x) > C.radio || Math.abs(p.z - c.z) > C.radio) continue;
          const s = p.sim;
          const dp = Math.hypot(s.x - c.x, s.z - c.z);
          if (dp >= C.radio) continue;
          const ux = dp > 1e-3 ? (s.x - c.x) / dp : 1;
          const uz = dp > 1e-3 ? (s.z - c.z) / dp : 0;
          s.x = c.x + ux * C.radio;
          s.z = c.z + uz * C.radio;
          if (!(p.empujeT > 0)) {
            p.empujeT = 1.2;
            const sn = Math.sin(s.yaw);
            const cs = Math.cos(s.yaw);
            p.rig?.empujon(-ux * sn - uz * cs, ux * cs - uz * sn, 0.8);
          }
        }
      }
    }
    if (_colMat) _colMat.map.offset.y -= dt * 2.6;
    g.audio.chorro?.(cerca, cerca ? Math.min(1, (CHORRO.dura - cerca.t) / CHORRO.apaga) : 0);
  }

  /** Jardinera volteada: polvo de concreto, tierra que se riega y hojas de la mata. */
  _tierra(ev, k) {
    const g = this.game;
    g.effects.impact(ev, null, 'dust');
    for (let i = 0; i < Math.round(8 * k); i++) {
      this._n.x = ev.x + (Math.random() - 0.5) * 1.2;
      this._n.y = ev.y - 0.5 + Math.random() * 0.3;
      this._n.z = ev.z + (Math.random() - 0.5) * 1.2;
      g.effects.puff(this._n, 0.25 + Math.random() * 0.2, COLOR_TIERRA, 0.8, 0.3 + Math.random() * 0.5, 1.4, { grow: 0.4 });
    }
    for (let i = 0; i < Math.round(6 * k); i++) {
      this._n.x = ev.x + (Math.random() - 0.5) * 0.8;
      this._n.y = ev.y - 0.3;
      this._n.z = ev.z + (Math.random() - 0.5) * 0.8;
      g.effects.puff(this._n, TAMANO_HOJA, COLOR_HOJAS, 0.95, -0.4 - Math.random() * 0.6, VIDA_HOJA, { liso: true, grow: TAMANO_HOJA });
    }
  }

  /** Hojas sueltas alrededor de la copa (a la fracción `f` de la altura). */
  _hojas(e, n, f) {
    const c = this.sim.punta(e, this._p, f);
    const r = Math.min(3, e.h * 0.25);
    for (let k = 0; k < n; k++) {
      this._n.x = c.x + (Math.random() - 0.5) * 2 * r;
      this._n.y = c.y + (Math.random() - 0.5) * r;
      this._n.z = c.z + (Math.random() - 0.5) * 2 * r;
      this.game.effects.puff(this._n, TAMANO_HOJA, COLOR_HOJAS, 0.95, -0.6 - Math.random() * 0.8, VIDA_HOJA, { liso: true, grow: TAMANO_HOJA * 1.5 });
    }
  }

  /** Resumen para las pruebas (window.__game.destructibles). */
  stats() {
    return { ...this.sim.stats(), enlazados: this.view.enlazados, firmes: this.view.firmes, ms: this.ms };
  }
}
