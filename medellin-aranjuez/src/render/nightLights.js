// Iluminación nocturna dinámica con presupuesto fijo:
//  - Un grupo de N luces puntuales que se asignan a los faroles más cercanos
//    a la cámara (N según la calidad). El número de luces nunca cambia
//    durante el juego: three cuenta las luces VISIBLES en la clave de cada
//    programa, así que de día no se ocultan sino que quedan con intensidad 0
//    (una sola variante de shaders: nada que recompilar al anochecer).
//  - Un foco real con los faros del vehículo del jugador.
//  - La luz de todos los faroles cercanos y de los faros del tráfico sobre el
//    piso y los muros se calcula en los shaders (render/groundLights.js).

import * as THREE from 'three';
import { groundHeight } from '../sim/terrain.js';
import { groundLights, lampColor } from './groundLights.js';
import { FOLLAJE_NOCHE } from './vegetation.js';

export class NightLights {
  constructor(scene, quality, lampHeads = []) {
    this.scene = scene;
    this.heads = lampHeads;
    this.count = Math.min(quality.lampLights ?? 0, lampHeads.length);
    this.lights = [];
    this.assign = new Array(this.count).fill(-1);
    this.timer = 0;
    this.on = true;
    for (let i = 0; i < this.count; i++) {
      const l = new THREE.PointLight(0xffc68a, 0, 24, 1.7);
      l.userData.level = 0;
      scene.add(l);
      this.lights.push(l);
    }
    // Faros del jugador.
    this.spot = null;
    if (quality.headlight) {
      this.spot = new THREE.SpotLight(0xfff1dc, 0, 55, 0.48, 0.55, 1.4);
      // castShadow también entra en la clave del programa: queda fijo. Lo que
      // se apaga es el dibujo del mapa de sombra mientras el foco no alumbra.
      this.spot.castShadow = !!quality.headlightShadow;
      if (this.spot.castShadow) {
        this.spot.shadow.mapSize.set(1024, 1024);
        this.spot.shadow.needsUpdate = true; // el primer cuadro crea el mapa
      }
      scene.add(this.spot, this.spot.target);
    }
    // Número de haces de faros activos en groundLights (pruebas: __game.lights().pools).
    this.pools = { count: 0 };
    this._lampScale = (i) => {
      // Un farol que ya tiene PointLight real ilumina el piso con ella: la luz
      // del shader se reduce para no sumarlas (con transición suave).
      const k = this.assign.indexOf(i);
      return k < 0 ? 1 : 1 - 0.65 * this.lights[k].userData.level;
    };
  }

  /**
   * Presta las últimas `n` luces del grupo (game/interiors.js las pone dentro
   * de un local mientras el jugador está adentro: el número de luces no
   * cambia, nada que recompilar). Devuelve las luces prestadas; n = 0 las
   * devuelve (quedan apagadas y los faroles las vuelven a tomar).
   */
  lend(n) {
    n = Math.max(0, Math.min(n, this.count));
    if (n === (this.lent ?? 0)) return this.lights.slice(this.count - n);
    this.lent = n;
    for (let k = 0; k < this.count; k++) {
      if (k < this.count - n) continue;
      this.assign[k] = -1;
      this.lights[k].userData.level = 0;
      this.lights[k].intensity = 0;
    }
    if (!n) for (const l of this.lights) l.color.set(0xffc68a);
    this.timer = 0;
    return this.lights.slice(this.count - n);
  }

  /**
   * Enciende/apaga el grupo. Las luces siguen visibles (los mismos programas
   * de día y de noche): apagadas solo quedan con intensidad 0.
   */
  setEnabled(on) {
    if (this.on === on) return;
    this.on = on;
    if (on) return; // update() les sube la intensidad
    for (const l of this.lights) l.intensity = 0;
    if (this.spot) this._spotIntensity(0);
  }

  /** Intensidad del foco; su mapa de sombra (Ultra) solo se dibuja mientras alumbra. */
  _spotIntensity(v) {
    this.spot.intensity = v;
    this.spot.shadow.autoUpdate = v > 0;
  }

  update(dt, camPos, night, vehicles, playerVehicle) {
    FOLLAJE_NOCHE.value = night; // copa de los árboles bajo los faroles (render/vegetation.js)
    this.setEnabled(night > 0.04);
    groundLights.update(camPos, this.heads, vehicles, night, { lampScale: this._lampScale });
    // (Contados sin filter: nada nuevo por cuadro.)
    const beams = groundLights.uniforms.uGLBeamPos.value;
    let nBeams = 0;
    for (let i = 0; i < beams.length; i++) if (beams[i].w > 0) nBeams++;
    this.pools.count = nBeams;
    if (!this.on) return;
    // Reasignar los faroles más cercanos cada 0.3 s (conservando los que siguen cerca).
    this.timer -= dt;
    const own = this.count - (this.lent ?? 0); // (las prestadas no se reasignan)
    if (this.timer <= 0 && own > 0) {
      this.timer = 0.3;
      const heads = this.heads;
      // (Los faroles tumbados, `off`, quedan al final: no se eligen.)
      const d2 = heads.map((h, i) => [h.off ? Infinity : (h.x - camPos.x) ** 2 + (h.z - camPos.z) ** 2, i]);
      d2.sort((a, b) => a[0] - b[0]);
      const want = new Set(d2.slice(0, own).map((e) => e[1]));
      const keep = new Set();
      for (let k = 0; k < own; k++) if (want.has(this.assign[k])) keep.add(this.assign[k]);
      const free = [...want].filter((i) => !keep.has(i));
      for (let k = 0; k < own; k++) {
        if (keep.has(this.assign[k])) continue;
        const idx = free.pop();
        this.assign[k] = idx ?? -1;
        this.lights[k].userData.level = 0; // entra desde apagada: sin saltos
        if (idx !== undefined) {
          this.lights[k].position.set(heads[idx].x, heads[idx].y, heads[idx].z);
          lampColor(heads[idx], this.lights[k].color); // sodio o LED, como su luz en el piso
        }
      }
    }
    for (let k = 0; k < own; k++) {
      const l = this.lights[k];
      const target = this.assign[k] >= 0 ? 1 : 0;
      // Farol tumbado: se apaga de una (sin desvanecerse).
      if (target && this.heads[this.assign[k]].off) l.userData.level = 0;
      else l.userData.level += (target - l.userData.level) * Math.min(1, dt * 3);
      const h = this.assign[k] >= 0 ? this.heads[this.assign[k]] : null;
      // (pot: luz relativa de la luminaria, como en groundLights.)
      l.intensity = night * l.userData.level * (h?.park ? 12 : 24 * (h?.pot ?? 1));
    }
    // Foco de los faros del jugador.
    if (this.spot) {
      if (playerVehicle && night > 0.2) {
        const s = playerVehicle.state;
        const fx = -Math.sin(s.heading);
        const fz = -Math.cos(s.heading);
        const half = s.spec.length / 2;
        this.spot.position.set(s.x + fx * half, s.y + 0.8, s.z + fz * half);
        this.spot.target.position.set(s.x + fx * (half + 18), groundHeight(s.x + fx * 18, s.z + fz * 18), s.z + fz * (half + 18));
        this.spot.target.updateMatrixWorld();
        this._spotIntensity(14 * night); // el piso lo iluminan los haces de groundLights; esto es para personas y carros
      } else this._spotIntensity(0);
    }
  }
}
