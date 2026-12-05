// Combate: disparos del jugador y de la IA, golpes cuerpo a cuerpo, daño,
// muertes, delitos (nivel de búsqueda) y explosiones.

import * as THREE from 'three';
import { traceShot, deviate } from '../sim/ballistics.js';
import { computeDamage, WEAPON_BY_ID } from '../sim/weapons.js';
import { ANIMAL_HITBOX } from '../sim/animals.js';
import { groundHeight } from '../sim/terrain.js';
import { dist2D, forwardX, forwardZ, yawFromDir } from '../sim/math.js';
import { newTarget } from './riders.js';
import { OCUPANTES } from './occupants.js';

const v3 = new THREE.Vector3();

/** Juegos de listas reciclados para lo que un tiro puede tocar (Combat._scene); se turnan. */
const ESCENAS_TIRO = 4;

/**
 * Puntería de los NPC contra el jugador (ajustable). La dispersión del tiro
 * (radianes) es base + dist·perMeter + moving·velocidad del jugador (hasta
 * movingMax) + inVehicle si va en un vehículo, todo por el multiplicador de
 * su bando. mounted: multiplicador extra si disparan desde una moto en marcha
 * (el parrillero de la Policía). damage: fracción del daño del arma.
 */
export const NPC_AIM = {
  base: 0.018,
  perMeter: 0.0009,
  moving: 0.006,
  movingMax: 0.06,
  inVehicle: 0.02,
  mounted: 1.6,
  faction: {
    police: { spread: 1.9, damage: 0.45, extraWait: 0.35 }, // v3.5: fallan bastante más
    gang: { spread: 1.3, damage: 0.5, extraWait: 0 },
    banda: { spread: 1.3, damage: 0.5, extraWait: 0 },
    default: { spread: 1.2, damage: 0.5, extraWait: 0 },
  },
};

export class Combat {
  constructor(game) {
    this.game = game;
  }

  /**
   * Lo que un tiro puede tocar (personas, vehículos y animales) en listas y
   * objetos reciclados: antes cada tiro armaba ~400 objetos (uno por peatón y
   * por vehículo, con su caja). Hay ESCENAS_TIRO juegos que se turnan: un tiro
   * puede causar otro (una explosión) mientras el primero se sigue usando.
   */
  _scene(ignore) {
    const g = this.game;
    const ring = (this._scenes ??= []);
    this._sceneIdx = ((this._sceneIdx ?? -1) + 1) % ESCENAS_TIRO;
    const sc = (ring[this._sceneIdx] ??= { collision: null, groundHeight, characters: [], vehicles: [], animals: null, ignore: null, cPool: [], vPool: [] });
    sc.collision = g.city.collision;
    const characters = sc.characters;
    characters.length = 0;
    for (const p of g.world.peds) {
      const c = (sc.cPool[characters.length] ??= newTarget());
      c.ref = p;
      c.x = p.x;
      c.y = p.y;
      c.z = p.z;
      // (El que se cayó de la moto herido está en el piso: game/riders.js.)
      c.dead = !p.alive || p.downT > 0;
      c.rider = false;
      characters.push(c);
    }
    if (!g.player.inVehicle && !g.player.dead) {
      const c = (sc.cPool[characters.length] ??= newTarget());
      c.ref = g.player;
      c.x = g.player.x;
      c.y = g.player.y;
      c.z = g.player.z;
      c.dead = false;
      c.rider = false;
      characters.push(c);
    }
    const vehicles = sc.vehicles;
    vehicles.length = 0;
    for (const v of g.world.vehicles) {
      const o = (sc.vPool[vehicles.length] ??= { ref: null, obb: null, y: 0, height: 0, cab: null, occ: null, nOcc: 0 });
      o.ref = v;
      o.obb = v.obbNow();
      o.y = v.state.y;
      // La caja de una moto llega al asiento: lo de arriba es del que va montado.
      o.height = v.type === 'moto' ? Math.min(v.state.spec.height, v.view.group.userData.ride?.seatY ?? v.state.spec.height) : v.state.spec.height;
      vehicles.push(o);
      // Los que van en moto (piloto y parrillero) también son blancos (game/riders.js);
      // no los de la moto desde la que se dispara.
      if (v.type === 'moto') {
        o.cab = null;
        if (!ignore?.has(v)) g.world.riders.targets(v, characters, sc.cPool);
      } else g.world.occupants.fill(v, o); // carro: lata, vidrios y los de adentro (game/occupants.js)
    }
    // Los animales van tal cual (la lista de sim/animals.js, sin copiar nada).
    sc.animals = g.animals?.list;
    sc.ignore = ignore;
    return sc;
  }

  /**
   * Golpe a un animal (tiro, golpe o atropello): daño en sim/animals.js y un
   * impacto chiquito (sin exagerar). Su chillido sale de los eventos de la
   * simulación; si muere, la gente de cerca se asusta un poco.
   */
  hitAnimal(a, dmg, attacker, from, pos, normal, how = 'gun') {
    const g = this.game;
    if (!g.animals || !a) return null;
    const res = g.animals.damage(a, dmg, from.x, from.z, how, attacker === 'player');
    if (!res) return null;
    g.effects.impact(pos, normal, 'animal');
    if (res === 'dead') g.events?.emit('animalKilled', { animal: a, attacker, how });
    return res;
  }

  lineOfSight(a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 0.01) return true;
    const hit = this.game.city.collision.raycast(a.x, a.y, a.z, dx / d, dy / d, dz / d, d);
    return !hit;
  }

  /** Disparo del jugador. aim = {origin, dir} desde la cámara. */
  playerFire(shot, aim) {
    const g = this.game;
    const p = g.player;
    const w = shot.weapon;
    if (shot.empty) {
      g.audio.click();
      return;
    }
    if (w.kind === 'melee') {
      this.melee(p, w);
      return;
    }
    // 1) Punto al que apunta la mira (desde la cámara).
    const ignore = new Set([p, p.vehicle].filter(Boolean));
    const scene = this._scene(ignore);
    const aimHit = traceShot(aim.origin, aim.dir, w.range, scene);
    const target = { x: aimHit.x, y: aimHit.y, z: aimHit.z };
    // 2) Desde el cañón hacia ese punto, con dispersión.
    const muzzle = p.rig.muzzleWorld(v3).clone();
    if (p.inVehicle) muzzle.set(p.x, p.y + 1.4, p.z);
    let dx = target.x - muzzle.x;
    let dy = target.y - muzzle.y;
    let dz = target.z - muzzle.z;
    const dl = Math.hypot(dx, dy, dz) || 1;
    const base = { x: dx / dl, y: dy / dl, z: dz / dl };
    g.effects.muzzleFlash(muzzle, base);
    g.audio.gunshot(w.id, muzzle);
    g.events?.emit('shot', { x: muzzle.x, z: muzzle.z, by: 'player', weapon: w.id });
    let bolsasTocadas = null;
    for (const pel of shot.pellets) {
      const d = deviate(base, pel.dYaw, pel.dPitch);
      const hit = traceShot(muzzle, d, w.range, scene);
      // Una bolsa de basura en el camino (game/bolsas.js): se abolla o revienta; la bala sigue.
      const bo = g.bolsas?.rayo(muzzle, d, hit.t ?? w.range);
      if (bo && !(bolsasTocadas ??= new Set()).has(bo.b)) {
        bolsasTocadas.add(bo.b);
        g.bolsas.disparo(bo.b, d, w.id === 'shotgun');
      }
      const end = new THREE.Vector3(hit.x, hit.y, hit.z);
      g.effects.tracer(muzzle, end);
      this._applyHit(hit, w, 'player', muzzle);
    }
    // Delito: disparos en público.
    this._reportShots(p.x, p.z);
    g.world.addThreat(p.x, p.z, 38 * (w.loud ?? 1));
    g.camRig.kick(w.id === 'shotgun' ? 0.03 : w.id === 'rifle' ? 0.012 : w.id === 'revolver' ? 0.014 : 0.008);
  }

  _reportShots(x, z) {
    const g = this.game;
    const witness = g.world.peds.some((q) => q.alive && q.faction !== 'gang' && dist2D(q.x, q.z, x, z) < (q.faction === 'police' ? 70 : 30));
    const copCar = g.world.policeUnits.some((u) => dist2D(u.vehicle.state.x, u.vehicle.state.z, x, z) < 70);
    if (witness || copCar) g.wanted.report('shotsFired', g.player);
  }

  _applyHit(hit, w, attacker, from) {
    const g = this.game;
    if (!hit.kind) return;
    const pos = { x: hit.x, y: hit.y, z: hit.z };
    const dist = Math.hypot(hit.x - from.x, hit.y - from.y, hit.z - from.z);
    const dmg = computeDamage(w, dist, hit.headshot);
    g.audio.bulletImpact(hit.kind === 'animal' ? 'character' : hit.kind, pos);
    if (attacker === 'player' && (hit.kind === 'character' || hit.kind === 'vehicle' || hit.kind === 'animal')) g.hud.hitmarker();
    if (hit.kind === 'animal') {
      this.hitAnimal(hit.ref, dmg, attacker, from, pos, hit.normal);
    } else if (hit.kind === 'character') {
      if (hit.ref === g.player) this.damagePlayer(dmg, from);
      else if (hit.ref.rider) g.world.riders.hit(hit.ref, dmg, attacker, from, hit.headshot);
      else if (hit.ref.occupant) g.world.occupants.hit(hit.ref, dmg, attacker, from, hit.headshot); // adentro de un carro
      else this.damagePed(hit.ref, dmg, attacker, from, hit.headshot);
      g.effects.impact(pos, hit.normal, 'blood');
    } else if (hit.kind === 'vehicle') {
      const v = hit.ref;
      // Por un vidrio (sin pegarle a nadie): menos daño al carro que en la lata.
      v.state.health -= dmg * (hit.glass ? OCUPANTES.glassDamage : 0.6);
      v.lastHitBy = attacker;
      if (!hit.glass) {
        g.effects.impact(pos, hit.normal, 'spark');
        g.audio.hit(pos);
      }
      if (attacker === 'player' && v.driver && v.driver !== 'player') {
        v.panic = 15;
        if (v.kind === 'police') g.wanted.report('copAssault', g.player);
      }
    } else {
      g.effects.impact(pos, hit.normal, hit.kind === 'ground' ? 'dust' : 'spark');
    }
    // La bala entró por un vidrio de un carro: se rompe ahí (partículas y sonido).
    if (hit.glass) {
      g.effects.impact(hit.glass, hit.normal, 'glass');
      g.audio.vidrio?.(hit.glass);
    }
  }

  melee(attacker, w) {
    const g = this.game;
    const isPlayer = attacker === g.player;
    const ax = attacker.x;
    const az = attacker.z;
    const yaw = isPlayer ? attacker.state.yaw : attacker.sim.yaw;
    attacker.rig.punch();
    g.audio.swing(w.id, attacker);
    const fx = forwardX(yaw);
    const fz = forwardZ(yaw);
    if (isPlayer) {
      let best = null;
      let bd = w.range + 0.4;
      for (const p of g.world.peds) {
        if (!p.alive) continue;
        const dx = p.x - ax;
        const dz = p.z - az;
        const d = Math.hypot(dx, dz);
        if (d < bd && (dx * fx + dz * fz) / (d || 1) > 0.4) {
          bd = d;
          best = p;
        }
      }
      // Un animal a la mano (patada o machetazo), si está más cerca que la persona.
      const an = g.animals?.meleeTarget(ax, az, fx, fz, w.range);
      // El que va montado en una moto parada al lado (game/riders.js).
      const rd = g.world.riders?.meleeTarget(ax, az, fx, fz, w.range);
      if (rd && (!best || rd.d < bd) && (!an || rd.d < an.d)) {
        const at = { x: ax + fx * rd.d, y: attacker.y + 1.3, z: az + fz * rd.d };
        g.world.riders.hit(rd.h, w.damage, 'player', { x: ax, y: attacker.y + 1.2, z: az }, false, 'melee');
        g.effects.impact(at, { x: fx, y: 0, z: fz }, 'blood');
        g.audio.hit(at, true);
      } else if (an && (!best || an.d < bd)) {
        const a = an.a;
        this.hitAnimal(a, w.damage, 'player', { x: ax, z: az }, { x: a.x, y: a.y + ANIMAL_HITBOX[a.kind].h * 0.6 * a.scale, z: a.z }, { x: -fx, y: 0.3, z: -fz }, 'melee');
        g.audio.hit({ x: a.x, y: a.y, z: a.z }, true);
      } else if (!best && g.bolsas) {
        // Nadie a la mano: una bolsa de basura enfrente (el machete y la navaja la abren; el puño la empuja).
        for (const b of g.bolsas.cerca(ax + fx * 0.9, az + fz * 0.9, w.range)) {
          const dx = b.x - ax;
          const dz = b.z - az;
          const d = Math.hypot(dx, dz);
          if (d > w.range + 0.3 || (dx * fx + dz * fz) / (d || 1) < 0.5) continue;
          if (w.id === 'fists') g.bolsas.empujar(b, fx * 2.2, fz * 2.2);
          else g.bolsas.reventar(b, fx, fz, 3);
          break;
        }
      } else if (best) {
        this.damagePed(best, w.damage, 'player', { x: ax, y: attacker.y + 1.2, z: az }, false, 'melee');
        g.effects.impact({ x: best.x, y: best.y + 1.3, z: best.z }, { x: fx, y: 0, z: fz }, 'blood');
        g.audio.hit({ x: best.x, y: best.y, z: best.z }, true);
      }
    } else if (dist2D(ax, az, g.player.x, g.player.z) < w.range + 0.3 && !g.player.inVehicle) {
      this.damagePlayer(w.damage * 0.6, { x: ax, y: attacker.y + 1.2, z: az });
      g.audio.hit(null, true);
    }
  }

  damagePed(p, dmg, attacker, from, headshot = false, how = 'gun') {
    const g = this.game;
    if (!p.alive) return;
    p.health -= dmg;
    p.sim.health = p.health;
    if (p.health <= 0) {
      p.health = 0;
      p.sim.mode = 'dead';
      p.sim.speed = 0;
      if (attacker === 'player') {
        if (p.faction === 'police') g.wanted.report('copKill', g.player);
        else if (p.faction === 'civil') g.wanted.report(g.wanted.level >= 2 ? 'murderRepeat' : 'murder', g.player);
        g.stats.kills++;
        if (headshot) g.hud.toast('¡Tiro a la cabeza!', 1.2);
        // Botín: plata y munición (las damas de compañía no dejan nada: atacarlas no da bonificación).
        if (!p.dama) g.pickups.drop(p.x, p.z, p.faction);
      }
      if (from) g.world.addThreat(p.x, p.z, 30);
      g.events?.emit('pedKilled', { ped: p, attacker, how });
      return;
    }
    g.events?.emit('pedHurt', { ped: p, attacker, how });
    if (attacker === 'player') {
      if (p.faction === 'civil') {
        p.sim.mode = 'flee';
        p.sim.fleeFrom = { x: from.x, z: from.z };
        p.sim.timer = 12;
        if (how !== 'impact') g.wanted.report('assault', g.player);
      } else {
        p.alerted = true;
        if (p.faction === 'police') g.wanted.report('copAssault', g.player);
      }
    }
  }

  damagePlayer(dmg, from) {
    const g = this.game;
    const p = g.player;
    if (p.dead || g.godMode) return;
    // El chaleco absorbe 2/3 del daño.
    if (p.armor > 0) {
      const absorbed = Math.min(p.armor, dmg * 0.66);
      p.armor -= absorbed;
      dmg -= absorbed;
    }
    p.health -= dmg;
    p.damageFlash = Math.min(1, p.damageFlash + dmg / 40);
    if (from) g.hud.damageFrom(from);
    if (p.health <= 0) g.killPlayer();
  }

  /** Ataque de un NPC hostil (policía / pandilla) contra el jugador. */
  npcAttack(ped, dt, player, dist) {
    ped.fireCooldown -= dt;
    const w = WEAPON_BY_ID[ped.weapon ?? 'fists'];
    if (ped.fireCooldown > 0) return;
    if (w.kind === 'melee') {
      if (dist < w.range + 0.3) {
        ped.fireCooldown = w.interval * 1.8;
        this.melee(ped, w);
      }
      return;
    }
    if (dist > 45) return;
    const eye = { x: ped.x, y: ped.y + 1.45, z: ped.z };
    const tgt = { x: player.x, y: player.y + 1.1, z: player.z };
    if (!this.lineOfSight(eye, tgt)) {
      ped.fireCooldown = 0.5;
      return;
    }
    const aim = NPC_AIM.faction[ped.faction] ?? NPC_AIM.faction.default;
    ped.fireCooldown = (w.auto ? w.interval * 3 : 0.55) + Math.random() * 0.7 + aim.extraWait;
    ped.sim.yaw = yawFromDir(tgt.x - eye.x, tgt.z - eye.z);
    const dx = tgt.x - eye.x;
    const dy = tgt.y - eye.y;
    const dz = tgt.z - eye.z;
    const dl = Math.hypot(dx, dy, dz);
    const base = { x: dx / dl, y: dy / dl, z: dz / dl };
    // Precisión: peor a distancia y si el jugador se mueve rápido.
    const sigma = (NPC_AIM.base + dist * NPC_AIM.perMeter + Math.min(NPC_AIM.movingMax, player.speed * NPC_AIM.moving) + (player.inVehicle ? NPC_AIM.inVehicle : 0)) * aim.spread * (ped.mounted ? NPC_AIM.mounted : 1);
    const d = deviate(base, (Math.random() - 0.5) * 2 * sigma, (Math.random() - 0.5) * 2 * sigma);
    const muzzle = ped.rig.muzzleWorld(v3).clone();
    const g = this.game;
    // (El parrillero no le pega a su propia moto ni a su conductor.)
    const scene = this._scene(ped.mountedOn ? new Set([ped, ped.mountedOn]) : new Set([ped]));
    if (player.inVehicle) {
      // Disparar al vehículo del jugador (y, a veces, al conductor).
      const v = player.vehicle;
      const i = scene.vehicles.findIndex((x) => x.ref === v);
      if (i >= 0) scene.vehicles.splice(i, 1); // (la lista es reciclada: se quita en el sitio)
      scene.characters.push({ ref: player, x: player.x, y: player.y - 0.3, z: player.z });
      g.world.occupants.pushSeated(v, scene.characters); // (y la dama de copiloto: game/occupants.js)
    }
    const hit = traceShot(muzzle, d, w.range, scene);
    g.effects.muzzleFlash(muzzle, d);
    g.effects.tracer(muzzle, new THREE.Vector3(hit.x, hit.y, hit.z));
    g.audio.gunshot(w.id, muzzle);
    g.events?.emit('shot', { x: muzzle.x, z: muzzle.z, by: ped.faction, weapon: w.id });
    if (hit.kind === 'character' && hit.ref === player) {
      this.damagePlayer(computeDamage(w, dist, false) * aim.damage, eye);
      g.effects.impact({ x: hit.x, y: hit.y, z: hit.z }, hit.normal, 'blood');
      if (player.inVehicle) g.audio.hit(hit); else g.audio.bulletImpact('character', hit);
      if (player.inVehicle) player.vehicle.state.health -= 8;
    } else {
      this._applyHit(hit, w, 'npc', muzzle);
    }
  }

  /**
   * Un NPC le dispara a otro (las balaceras entre bandas): la misma balística,
   * fogonazo, trazadora y sonido; si la bala se cruza con el jugador, le pega.
   * `spread`: dispersión (las balaceras de esquina son a lo loco). Devuelve
   * si disparó (sin línea de vista no dispara).
   */
  npcShootAt(ped, target, { spread = 0.06 } = {}) {
    const w = WEAPON_BY_ID[ped.weapon ?? 'pistol'];
    if (!w || w.kind !== 'gun') return false;
    const eye = { x: ped.x, y: ped.y + 1.45, z: ped.z };
    const tgt = { x: target.x, y: (target.y ?? 0) + 1.1, z: target.z };
    if (!this.lineOfSight(eye, tgt)) return false;
    ped.sim.yaw = yawFromDir(tgt.x - eye.x, tgt.z - eye.z);
    const dx = tgt.x - eye.x;
    const dy = tgt.y - eye.y;
    const dz = tgt.z - eye.z;
    const dl = Math.hypot(dx, dy, dz);
    const base = { x: dx / dl, y: dy / dl, z: dz / dl };
    const sigma = spread + dl * 0.0012;
    const d = deviate(base, (Math.random() - 0.5) * 2 * sigma, (Math.random() - 0.5) * 2 * sigma);
    // Lejos (sin dibujar) el esqueleto no se actualiza: el tiro sale de los ojos.
    const muzzle = ped.rig.root.visible ? ped.rig.muzzleWorld(v3).clone() : new THREE.Vector3(eye.x + base.x * 0.5, eye.y - 0.1, eye.z + base.z * 0.5);
    const g = this.game;
    const hit = traceShot(muzzle, d, w.range, this._scene(new Set([ped])));
    g.effects.muzzleFlash(muzzle, d);
    g.effects.tracer(muzzle, new THREE.Vector3(hit.x, hit.y, hit.z));
    g.audio.gunshot(w.id, muzzle);
    g.events?.emit('shot', { x: muzzle.x, z: muzzle.z, by: ped.faction, weapon: w.id });
    if (hit.kind === 'character' && hit.ref === g.player) {
      this.damagePlayer(computeDamage(w, dl, false) * 0.5, eye);
      g.effects.impact({ x: hit.x, y: hit.y, z: hit.z }, hit.normal, 'blood');
      g.audio.bulletImpact('character', hit);
    } else this._applyHit(hit, w, 'npc', muzzle);
    return true;
  }

  explode(pos, source) {
    const g = this.game;
    g.effects.explosion(pos);
    g.audio.explosion(pos);
    g.events?.emit('explosion', { x: pos.x, z: pos.z });
    g.world.addThreat(pos.x, pos.z, 60, 1);
    const R = 9;
    for (const p of g.world.peds) {
      const d = Math.hypot(p.x - pos.x, p.z - pos.z);
      if (d < R) this.damagePed(p, 180 * (1 - d / R), source?.lastHitBy ?? 'vehicle', pos);
    }
    g.animals?.blast(pos.x, pos.z, R, 180, (source?.lastHitBy ?? 'vehicle') === 'player');
    g.world.riders?.blast(pos, R, 180, source?.lastHitBy ?? 'vehicle');
    g.world.occupants?.blast(pos, R, 180, source?.lastHitBy ?? 'vehicle', source); // los de adentro de los carros, con algo de la lata (y los del que explota)
    const pd = Math.hypot(g.player.x - pos.x, g.player.z - pos.z);
    if (pd < R) this.damagePlayer(140 * (1 - pd / R), pos);
    for (const v of g.world.vehicles) {
      if (v === source) continue;
      const d = Math.hypot(v.state.x - pos.x, v.state.z - pos.z);
      if (d < R) {
        v.state.health -= 700 * (1 - d / R);
        const l = d || 1;
        v.state.vx += ((v.state.x - pos.x) / l) * 6 * (1 - d / R);
        v.state.vz += ((v.state.z - pos.z) / l) * 6 * (1 - d / R);
      }
    }
    // Lo liviano de la calle sale volando (los hidrantes revientan: game/destructibles.js).
    g.tumbables?.sim.estallido(pos.x, pos.z, R, 12, (source?.lastHitBy ?? 'vehicle') === 'player');
    const cd = g.camera.position.distanceTo(v3.set(pos.x, pos.y, pos.z));
    g.camRig.shake(Math.max(0, 1 - cd / 60) * 0.6);
  }
}
