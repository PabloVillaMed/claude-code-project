// Personajes humanos con esqueleto y animaciones reales (Microsoft Rocketbox,
// MIT). Cada instancia clona el avatar con SkeletonUtils (geometría y
// materiales compartidos) y tiene su propio AnimationMixer. Por capas:
//  1. Base (mezclador): reposo / caminar / trotar / correr (timeScale ajustado
//     a la velocidad real para que los pies no patinen), agachado, sentado
//     (conducir o silla) y salto. Cada ranura cambia de clip según el estilo
//     (`st.style`: cojeando, borracho, paseando, sobrado) o el asiento.
//  2. Brazos continuos (`st.upper`: celular, hablar, escuchar...), solo del
//     torso para arriba, encima de lo que hagan las piernas.
//  3. Gestos de una vez (`play(nombre)`: saludar, recibir, beber, abrir la
//     puerta, sentarse, levantarse...) y gestos de relleno cuando el
//     personaje lleva un rato quieto (`st.fidget`).
//  4. Por código: apuntar (IK de dos huesos en ambos brazos), golpe /
//     machetazo, manos al volante / manubrio y muerte.
// Los clips se escalan por avatar la primera vez que se usan y las capas 2 y
// 3 se evalúan a mano (sin acciones del mezclador): un peatón que solo camina
// no paga por el resto del catálogo.
//
// Si los GLB no están (o fallan), `new CharacterRig(look)` devuelve el muñeco
// procedural de siempre (ProceduralRig), con la misma API:
//   .root, .setWeapon(id), .muzzleWorld(v), .punch(), .animate(dt, st),
//   .play(nombre, opciones), .stopGesture(), .gesture, .hasClip(n),
//   .clipInfo(n), .dispose(), .deadBlend
//
// Además, para las actividades del barrio (game/activities.js): `st.lookAt`
// (la cabeza sigue un punto), `st.idle` (qué reposo usa), `st.seat`
// ('table': sentado a la mesa), `.post(rig, dt)` (pose por código al final
// de cada actualización: colgar ropa, patear, barrer...) y `.forceProp`
// (utilería fija en la mano derecha: cigarrillo).

import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { damp, lerp, clamp, angleDiff } from '../sim/math.js';
import { FIDGETS, pickFidget, fidgetDelay } from '../sim/animSelect.js';
import { CHAIR, solveSeat } from '../sim/seatFit.js';
import { MOUNT_LEG, mountLegPath, mountStep } from '../sim/boarding.js';
import { assets } from './assets.js';
import { registerAssets } from './assetManifest.js';
import { ProceduralRig, randomLook as proceduralLook, PLAYER_LOOK as PROCEDURAL_PLAYER, buildWeaponMesh } from './proceduralRig.js';
import { weaponModel } from './weaponModels.js';
import { holdAs } from '../sim/weapons.js';
import { skipWhenStill } from './staticScene.js';
import { applyOutfit } from './outfit.js';
import { pintaDiaria } from '../sim/ropa.js';
import { makeRng } from '../sim/rng.js';
import { suavizarPesos } from './pesosSuaves.js';
import { groundHeight } from '../sim/terrain.js';

export { ProceduralRig, buildWeaponMesh };
// Utilidades de pose para las actividades (render/activityPoses.js).
export { ik2, pointBone, setWorldQuat };

// ------------------------------------------- primera persona (ajustables)
/**
 * Dónde van las manos frente a la cámara (m: x a la derecha, y arriba, z
 * adelante), a la cadera (`hip`) y apuntando (`ads`). Con arma es el punto de
 * la empuñadura (origen del modelo); con `ads.y` null el arma sube hasta que
 * el alza queda en la línea de los ojos (la mira del centro de la pantalla).
 * Puños y machete: la mano derecha (la izquierda va en espejo, `left`).
 *
 * Armas largas: los hombros quedan ~14 cm detrás de la cámara y el brazo
 * mide ~0,54 m, así que la mano izquierda llega a unos 0,4 m adelante. Con la
 * empuñadura más lejos el guardamanos quedaba fuera de alcance (la mano
 * flotaba) y la culata, ~0,3 m detrás de la empuñadura, llegaba a la cámara:
 * en perspectiva cruzaba media pantalla, negra y "girada". Van cerca y bajas,
 * con la culata al hombro: la parte de atrás sale por debajo del cuadro y se
 * ve del cajón hacia adelante (FP_TWIST adelanta además el hombro izquierdo).
 */
export const FP_POSES = {
  pistol: { hip: [0.13, -0.15, 0.42], ads: [0, null, 0.4] },
  smg: { hip: [0.11, -0.22, 0.22], ads: [0, null, 0.2] },
  shotgun: { hip: [0.12, -0.21, 0.08], ads: [0, null, 0.22] },
  rifle: { hip: [0.12, -0.21, 0.17], ads: [0, null, 0.19] },
  machete: { hip: [0.2, -0.2, 0.32], ads: [0.16, -0.17, 0.37], left: [-0.17, -0.24, 0.3] },
  fists: { hip: [0.16, -0.15, 0.34], ads: [0.11, -0.08, 0.32], left: [-0.16, -0.13, 0.38] },
};
/** Armas largas: cuánto gira el torso a la derecha (rad) para que la mano izquierda alcance el guardamanos (como en tercera persona). */
export const FP_TWIST = { smg: 0.3, shotgun: 0.45, rifle: 0.4 };
/**
 * Armas largas: si el guardamanos queda fuera del alcance del brazo, la mano
 * izquierda se corre hacia atrás por el arma hasta esto (m). Sin el tope el
 * brazo estirado cruzaba la parte de abajo de la pantalla.
 */
export const FP_LEFT_SLIDE = 0.12;
/**
 * Machete en reposo: inclinación de la hoja (rad; negativo = la punta hacia
 * adelante) a la cadera y en guardia, y giro (rad; negativo = la punta hacia
 * afuera, a la derecha). Con más inclinación (antes −1,3) la muñeca quedaba
 * doblada hacia abajo: la hoja ahora sale casi derecha del puño.
 */
export const FP_MACHETE = { tilt: { hip: -0.8, ads: -0.6 }, turn: { hip: -0.25, ads: -0.15 } };
/**
 * Pistola: la mano izquierda respecto a la derecha (m: a la derecha, arriba y
 * adelante del arma) y hacia dónde apuntan sus dedos (mismos ejes).
 */
export const FP_PISTOL_LEFT = { at: [-0.05, -0.045, 0.03], point: [0.8, -0.15, 0.55] };
/**
 * Pistola y revólver apuntando: cuánto baja la mira de la línea de los ojos y
 * cuánto se adelanta el arma (m). Con la mira justo en los ojos el dorso de la
 * mano, más alto que la corredera, tapaba el arma (y el revólver entero).
 */
export const FP_ADS_PISTOLA = { baja: 0.06, adelante: 0.1 };
/**
 * Primera persona: el arma corrida dentro de la mano (m, en el marco del arma:
 * x al lado de la palma, y arriba, z atrás). El agarre de tercera persona,
 * visto a un palmo de la cámara, dejaba el mango del machete y de la navaja
 * por fuera de los dedos y el revólver, que es bajo, escondido tras la mano.
 */
export const FP_GRIP = { machete: [0.025, 0, 0], navaja: [0.015, 0, 0], revolver: [0, 0.035, 0] };
/**
 * Pantallas más angostas que esta proporción (ancho / alto; celular en
 * vertical): el corrimiento lateral de las manos y el arma se encoge en la
 * misma medida. Si no, la pistola quedaba cortada en el borde derecho (a 0,5
 * de proporción, al 97 % del medio ancho visible) y las armas largas se
 * salían del cuadro. De 4:3 para arriba no cambia nada.
 */
export const FP_ASPECTO_REF = 1.25;
/** Pared delante: cuánto se recoge el arma (m) y cuánto sube la punta (rad) con la retracción completa. */
export const FP_RETRACT_BACK = 0.16;
export const FP_RETRACT_TILT = 0.95;
/** Puños: cuánto se cierran los dedos (rad por falange) en primera persona. */
export const FP_FIST_CURL = 1.25;
/** Doblez de cada falange (rad) antes de cerrar la mano: la del clip de reposo (_curl). */
export const FP_DEDO_BASE = 0.3;
/**
 * Primera persona: ranuras de la ropa (sim/ropa.js) que, además de la cabeza
 * y lo que va en ella, no se dibujan para la cámara (sí dan sombra). Vacía:
 * con la cámara delante de la cabeza la cadena y la capota del buso ya no
 * estorban y mirando abajo se ven en el pecho; 'cuello' / 'torso' las ocultan.
 */
export const FP_HIDE_SLOTS = [];
// Temporales de fpArms (sin asignar memoria por cuadro).
const FPT = Object.fromEntries(['r', 'u', 'f', 'g', 'd', 'w', 'p', 'h', 't', 'l', 's', 'e'].map((k) => [k, new THREE.Vector3()]));
for (const k of ['q1', 'q2', 'wq', 'hq', 'qi']) FPT[k] = new THREE.Quaternion();

// ------------------------------------- nivel de detalle de la animación (ajustables)
/**
 * Cada cuántos cuadros se recalcula la pose según la distancia a la cámara:
 * [hasta estos metros, cada N cuadros], el primero que aplique. `mueve` para
 * quien camina, corre o va en un vehículo; `quieto` para quien está de pie o
 * sentado (la respiración y los gestos se notan menos de lejos). `oculto`:
 * fuera de la vista solo se lleva el reloj. Entre cuadros la pose se queda
 * quieta (y si la raíz tampoco se movió, three no le recalcula las matrices
 * ni vuelve a subir la textura de huesos: ver CONGELAR_QUIETOS).
 */
export const ANIM_LOD = {
  mueve: [[35, 1], [70, 2], [Infinity, 3]],
  quieto: [[16, 1], [32, 2], [60, 3], [Infinity, 4]],
  // Conductores de carro y moto (las manos al timón y el cuerpo con la moto
  // llevan IK: cuestan más que caminar; el vehículo los mueve igual cada cuadro).
  conduce: [[18, 1], [45, 2], [Infinity, 3]],
  oculto: 8,
};
/** Por debajo de esta rapidez (m/s) cuenta como quieto para ANIM_LOD. */
export const ANIM_LOD_QUIETO = 0.1;
/**
 * Personajes de a pie que no cambiaron de pose ni de lugar desde el último
 * cuadro: three no recorre sus ~90 nodos ni recalcula su esqueleto (la gente
 * de la 92, los de las mesas, los que esperan). false = como antes.
 */
export const CONGELAR_QUIETOS = true;

// --------------------------------------------- manejando (ajustables)
// Moto (_rideMoto): la moto ya se inclina en las curvas (sim/vehiclePhysics.js
// MOTO) y el piloto va con ella; además mete el cuerpo hacia adentro, mira
// hacia la salida de la curva y se agacha a alta velocidad.
export const RIDE = {
  /** Torso hacia adentro de la curva: fracción de la inclinación de la moto. */
  bodyLean: 0.35,
  /** Cadera corrida hacia adentro (m por rad de inclinación, con tope 5 cm). */
  hipShift: 0.09,
  /** La cabeza gira hacia la curva (rad por rad de inclinación, tope headLookMax) y se endereza contra la inclinación (fracción). */
  headLook: 0.9,
  headLookMax: 0.45,
  headLevel: 0.45,
  /** Agachado (tuck): empieza a tuckFrom m/s, completo en tuckFull; el torso baja tuckBend rad y la cabeza sube tuckHead rad. */
  tuckFrom: 16,
  tuckFull: 30,
  tuckBend: 0.42,
  tuckHead: 0.32,
  /** En caballito el torso se va hacia el manubrio (rad por rad de caballito) para no quedar acostado. */
  wheelieBend: 0.45,
  /** Por debajo de esta rapidez (m/s) el pie izquierdo baja al piso. */
  footDownSpeed: 1.2,
};
// Carro (_driveArms): las manos giran con el volante y el cuerpo se va con la curva.
export const DRIVE = {
  /** Vueltas del volante: rad del timón por rad de giro de las ruedas (0,6 rad en las ruedas → ~100°). */
  wheelTurn: 2.9,
  /** El conductor se mece hacia afuera de la curva (rad por rad de balanceo de la carrocería, tope 0,08). */
  sway: 1.4,
};
const _rv = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const _rq = [new THREE.Quaternion(), new THREE.Quaternion()];

// ------------------------------------------------------------------ catálogo
// Ver scripts/assets/rocketbox.mjs (fuente de cada avatar y conversión).
export const AVATARS = {
  player: [{ id: 'jugador', gender: 'm' }],
  civil: [
    { id: 'civil-m1', gender: 'm' },
    { id: 'civil-m2', gender: 'm' },
    { id: 'civil-m3', gender: 'm' },
    { id: 'civil-m4', gender: 'm' },
    { id: 'civil-f1', gender: 'f' },
    { id: 'civil-f2', gender: 'f' },
    { id: 'civil-f3', gender: 'f' },
    { id: 'civil-f4', gender: 'f' },
    { id: 'civil-m5', gender: 'm' },
    { id: 'civil-m6', gender: 'm' },
    { id: 'civil-m7', gender: 'm' },
    { id: 'civil-m8', gender: 'm' },
    { id: 'civil-f5', gender: 'f' },
    { id: 'civil-f6', gender: 'f' },
    { id: 'civil-f7', gender: 'f' },
    { id: 'civil-f8', gender: 'f' },
  ],
  police: [
    { id: 'policia-1', gender: 'm' },
    { id: 'policia-2', gender: 'm' },
  ],
  gang: [
    { id: 'pandilla-1', gender: 'm' },
    { id: 'pandilla-2', gender: 'm' },
  ],
};
const ANIM_KEY = 'personajes/animaciones';

registerAssets([
  ...Object.values(AVATARS)
    .flat()
    .map((a) => ({ key: `personajes/${a.id}`, type: 'gltf', url: `models/personajes/${a.id}.glb` })),
  { key: ANIM_KEY, type: 'gltf', url: 'models/personajes/animaciones.glb', post: unpackClips },
]);

/**
 * El GLB de animaciones trae todos los clips empacados en una animación glTF
 * "empaque" de dos pistas (ver scripts/assets/rocketbox.mjs, packAnimations):
 * aquí se rearma un AnimationClip por clip. Sin empaque (formato anterior) se
 * deja tal cual.
 */
export function unpackClips(gltf) {
  const pk = gltf.scene?.userData?.packed;
  const pack = gltf.animations?.find((a) => a.name === 'empaque');
  if (!pk || !pack) return gltf;
  const lines = [pack.tracks.find((t) => t.name.endsWith('.quaternion')), pack.tracks.find((t) => t.name.endsWith('.position'))];
  gltf.animations = pk.clips.map((c) => {
    const tracks = [];
    for (const [bone, kind, first, n, base] of c.tracks) {
      const L = lines[kind];
      if (!L) continue;
      const size = kind ? 3 : 4;
      const times = new Float32Array(n);
      for (let i = 0; i < n; i++) times[i] = (L.times[first + i] - base) / pk.fps;
      const values = L.values.slice(first * size, (first + n) * size);
      const name = pk.bones[bone];
      tracks.push(kind ? new THREE.VectorKeyframeTrack(`${name}.position`, times, values) : new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, times, values));
    }
    return new THREE.AnimationClip(c.name, c.duration, tracks);
  });
  return gltf;
}

/** Aspecto aleatorio: el de siempre + qué avatar usar. */
export function randomLook(rng, outfit = 'civil') {
  const look = proceduralLook(rng, outfit);
  const list = AVATARS[outfit] ?? AVATARS.civil;
  const pool = list.filter((a) => a.gender === (look.female ? 'f' : 'm'));
  const pickFrom = pool.length ? pool : list;
  const a = pickFrom[Math.floor(rng.next() * pickFrom.length) % pickFrom.length];
  look.avatar = a.id;
  look.female = a.gender === 'f';
  // Ropa de diario (sim/ropa.js pintaDiaria): con un azar sacado del propio
  // aspecto (estatura y contextura), sin gastar el del mundo.
  if (outfit === 'civil') look.pinta = pintaDiaria(makeRng(Math.floor(look.height * 7919 * 1e4 + look.build * 104729 * 1e3) >>> 0), look.female);
  return look;
}

export const PLAYER_LOOK = { ...PROCEDURAL_PLAYER, avatar: 'jugador' };

// ------------------------------------------------------------------ plantillas
const templates = new Map();
const _v = new THREE.Vector3();
const _qt = new THREE.Quaternion();
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _m = new THREE.Matrix4();
// (Braceo de carrera: _runArms.)
const _qa = new THREE.Quaternion();
const _qL = new THREE.Quaternion();
const _vf = new THREE.Vector3();
const _vr = new THREE.Vector3();
const _vu = new THREE.Vector3();
const _vd = new THREE.Vector3();
const _qb = new THREE.Quaternion();
const _qc = new THREE.Quaternion();
const _va = new THREE.Vector3();
const X_AXIS = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);

/** Prepara (una vez por avatar) la escena fuente, los clips disponibles y el agarre del arma. */
/** Avatares a los que se les suavizan los pesos de los brazos al cargar. */
const SUAVIZAR = new Set(['jugador']);

function getTemplate(id) {
  if (templates.has(id)) return templates.get(id);
  const gltf = assets.gltf(`personajes/${id}`);
  const anim = assets.gltf(ANIM_KEY);
  let t = null;
  if (gltf && anim) {
    const info = gltf.scene.userData ?? {};
    const hip = info.hipHeight ?? 0.9;
    const g = info.gender === 'f' ? 'f' : 'm';
    const meta = anim.scene.userData?.clips ?? {};
    // Clips de su género; los que no tienen versión femenina usan la masculina.
    const src = new Map();
    for (const c of anim.animations) {
      const pre = c.name.slice(0, 2);
      const name = c.name.slice(2);
      if (pre === `${g}_` || (pre === 'm_' && !src.has(name))) src.set(name, { raw: c, meta: meta[c.name] ?? {} });
    }
    gltf.scene.traverse((o) => {
      // Hombros, codos y muñecas sin pliegues ni torceduras (render/pesosSuaves.js).
      if (o.isSkinnedMesh && SUAVIZAR.has(id) && !o.geometry.userData.pesosSuaves) {
        o.geometry.userData.pesosSuaves = suavizarPesos(o.geometry, o.skeleton?.bones);
      }
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = false;
        const m = o.material;
        if (m && !m.userData.rbFixed) {
          m.userData.rbFixed = true;
          m.envMapIntensity = 0.8;
          if (m.name === 'chaleco') m.emissive?.setHex(0x3a4a00);
        }
      }
    });
    // Agarre del arma: en la pose de reposo (brazos en T, pulgar hacia
    // delante) el cañón sigue al eje X de la mano y la parte de arriba del
    // arma apunta hacia delante (+Z del modelo).
    gltf.scene.updateMatrixWorld(true);
    const hand = gltf.scene.getObjectByName('Bip01_R_Hand');
    let grip = null;
    let props = null;
    if (hand) {
      const hq = hand.getWorldQuaternion(new THREE.Quaternion());
      const hqi = hq.clone().invert();
      const along = X_AXIS.clone().applyQuaternion(hq).normalize();
      const up = new THREE.Vector3(0, 0, 1);
      up.sub(_v.copy(along).multiplyScalar(up.dot(along))).normalize();
      const wq = weaponQuat(along, up, new THREE.Quaternion());
      const q = hqi.clone().multiply(wq);
      // Centro de la palma: un poco hacia los dedos y hacia la palma (abajo en T).
      const palmW = along.clone().multiplyScalar(0.075).add(new THREE.Vector3(0, -0.035, 0));
      const p = palmW.clone().applyQuaternion(hqi);
      grip = { q, p };
      // Utilería en la mano derecha (vaso, celular): marco de la palma en T
      // (dedos, normal de la palma hacia abajo, pulgar hacia delante).
      const palmN = new THREE.Vector3(0, -1, 0);
      const thumb = new THREE.Vector3().crossVectors(palmN, along).normalize();
      if (thumb.z < 0) thumb.negate();
      const frame = (x, y, z, off) => ({
        q: hqi.clone().multiply(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z))),
        p: off.applyQuaternion(hqi),
      });
      props = {
        // Vaso: eje a lo largo del pulgar, por fuera de la palma.
        cup: frame(new THREE.Vector3().crossVectors(thumb, palmN), thumb, palmN, palmW.clone().addScaledVector(palmN, 0.03).addScaledVector(along, -0.01)),
        // Celular: a lo largo de los dedos, pegado a la palma.
        phone: frame(new THREE.Vector3().crossVectors(along, palmN), along, palmN, palmW.clone().addScaledVector(palmN, 0.012)),
      };
    }
    t = { scene: gltf.scene, src, clips: new Map(), hip, gender: g, grip, props, height: info.height ?? 1.75 };
  }
  templates.set(id, t);
  return t;
}

/**
 * Clip `name` escalado a la cadera del avatar (perezoso, compartido por todas
 * sus instancias): {clip, speed, duration, loop, kind, end} o null.
 */
function tplClip(tpl, name) {
  let c = tpl.clips.get(name);
  if (c !== undefined) return c;
  const s = tpl.src.get(name);
  c = null;
  if (s) {
    // La posición de la cadera viene normalizada (1.0 = altura de cadera); las
    // rotaciones se comparten tal cual.
    const tracks = s.raw.tracks.map((tr) => {
      if (tr.name !== 'Bip01.position') return tr;
      const tt = tr.clone();
      for (let i = 0; i < tt.values.length; i++) tt.values[i] *= tpl.hip;
      return tt;
    });
    const m = s.meta;
    const clip = new THREE.AnimationClip(name, s.raw.duration, tracks);
    c = { clip, name, speed: m.speed || 1, duration: clip.duration, loop: m.loop ?? m.kind !== 'once', kind: m.kind ?? 'loop', end: m.end ?? null };
  }
  tpl.clips.set(name, c);
  return c;
}

/** Cuaternión de un arma cuyo cañón (-Z) apunta a `dir` y su parte de arriba (+Y) a `up`. */
function weaponQuat(dir, up, out) {
  _m.lookAt(_v3.set(0, 0, 0), dir, up);
  return out.setFromRotationMatrix(_m);
}

/** Orienta un hueso (en mundo) para que su eje X apunte en `dir` (vector unitario del mundo). */
function pointBone(bone, dir, weight = 1) {
  bone.getWorldQuaternion(_q);
  const cur = _v.copy(X_AXIS).applyQuaternion(_q);
  _q2.setFromUnitVectors(cur, dir).multiply(_q); // nueva orientación en mundo
  setWorldQuat(bone, _q2, weight);
}

/** Pone la orientación de mundo de un hueso (mezclada con `weight`). */
const _qs = new THREE.Quaternion();
function setWorldQuat(bone, worldQ, weight = 1) {
  bone.parent.getWorldQuaternion(_qs).invert();
  _qs.multiply(worldQ);
  if (weight >= 1) bone.quaternion.copy(_qs);
  else bone.quaternion.slerp(_qs, weight);
  bone.updateMatrixWorld(true);
}

/** IK analítica de dos huesos: lleva la mano a `target` doblando el codo hacia `pole`. */
function ik2(upper, fore, hand, target, pole, weight) {
  const S = upper.getWorldPosition(new THREE.Vector3());
  const E = fore.getWorldPosition(new THREE.Vector3());
  const H = hand.getWorldPosition(new THREE.Vector3());
  const a = S.distanceTo(E);
  const b = E.distanceTo(H);
  const toT = new THREE.Vector3().subVectors(target, S);
  const d = clamp(toT.length(), 0.05, a + b - 0.002);
  const dir = toT.normalize();
  const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const n = pole.clone().sub(_v2.copy(dir).multiplyScalar(pole.dot(dir)));
  if (n.lengthSq() < 1e-6) n.set(0, -1, 0);
  n.normalize();
  const elbow = S.clone().addScaledVector(dir, a * cosA).addScaledVector(n, a * sinA);
  pointBone(upper, elbow.clone().sub(S).normalize(), weight);
  const E2 = fore.getWorldPosition(new THREE.Vector3());
  const T2 = S.clone().addScaledVector(dir, d);
  pointBone(fore, T2.sub(E2).normalize(), weight);
}

/**
 * IK de la pierna con la bisagra de la rodilla: como ik2, pero en vez de
 * girar lo mínimo desde la pose animada (que con la pierna muy levantada se
 * acerca a media vuelta y el muslo daba vueltas), pone la orientación entera
 * del muslo y de la pantorrilla: eje X a lo largo del hueso y eje Z local
 * sobre la bisagra (en Bip01, -(muslo × pantorrilla)), con la rodilla hacia
 * `pole`. Sin estado: el mismo objetivo da siempre la misma pierna.
 */
const _lk = Array.from({ length: 8 }, () => new THREE.Vector3());
const _lq = new THREE.Quaternion();
const _lm = new THREE.Matrix4();
function ikLeg(thigh, calf, foot, target, pole, weight) {
  const [S, E, H, dir, n, X, Y, Z] = _lk;
  thigh.getWorldPosition(S);
  calf.getWorldPosition(E);
  foot.getWorldPosition(H);
  const a = S.distanceTo(E);
  const b = E.distanceTo(H);
  dir.subVectors(target, S);
  const d = clamp(dir.length(), 0.05, a + b - 0.002);
  dir.normalize();
  const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  n.copy(pole).addScaledVector(dir, -pole.dot(dir));
  if (n.lengthSq() < 1e-6) n.set(0, 0, 1).addScaledVector(dir, -dir.z);
  n.normalize();
  // Bisagra (eje Z local de los dos huesos): normal del plano cadera-rodilla-tobillo.
  Z.crossVectors(dir, n).normalize();
  // Muslo: de la cadera a la rodilla.
  X.copy(dir).multiplyScalar(cosA).addScaledVector(n, sinA);
  Y.crossVectors(Z, X);
  setWorldQuat(thigh, _lq.setFromRotationMatrix(_lm.makeBasis(X, Y, Z)), weight);
  // Pantorrilla: de donde quedó la rodilla al tobillo (con peso < 1 la
  // rodilla no queda justo en el plano: se reortogonaliza la bisagra).
  calf.getWorldPosition(E);
  X.copy(S).addScaledVector(dir, d).sub(E).normalize();
  Z.addScaledVector(X, -Z.dot(X)).normalize();
  Y.crossVectors(Z, X);
  setWorldQuat(calf, _lq.setFromRotationMatrix(_lm.makeBasis(X, Y, Z)), weight);
}

/**
 * Piel del avatar sentado con el clip ya aplicado, en el marco de la silla
 * (adelante = +Z) y dividida por la escala: puntos útiles para acomodarlo y
 * la altura de la rodilla y la cadera. Cuesta unos milisegundos, así que se
 * mide una vez por avatar y clip (rig.tpl.seatFits).
 */
function measureSeat(rig) {
  const s = rig.scale;
  rig.model.position.set(0, 0, 0);
  rig.root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(rig.root.matrixWorld).invert();
  const v = new THREE.Vector3();
  const local = (o) => o.getWorldPosition(v).applyMatrix4(inv);
  const pelvisY = local(rig.bones.Bip01_Pelvis).y / s;
  const knees = ['L', 'R'].map((k) => rig.bones[`Bip01_${k}_Calf`]).filter(Boolean);
  const kneeY = knees.length ? Math.min(...knees.map((b) => local(b).y)) / s : pelvisY * 0.8;
  const pts = [];
  rig.model.traverse((o) => {
    if (!o.isSkinnedMesh || !o.visible) return;
    const n = o.geometry.attributes.position.count;
    for (let i = 0; i < n; i += 2) {
      o.getVertexPosition(i, v);
      v.applyMatrix4(o.matrixWorld).applyMatrix4(inv);
      const x = -v.x / s;
      if (Math.abs(x) > 0.26 || v.y / s > pelvisY + 0.6) continue;
      pts.push(x, v.y / s, -v.z / s);
    }
  });
  return { pts: Float32Array.from(pts), pelvisY, kneeY };
}

// Huesos de la capa de brazos (celular, hablar, beber...): brazos, cuello y
// cabeza. La columna se queda con la base: sentado, el torso se sostiene con
// la columna inclinada hacia delante y una columna de pie lo echaba para atrás.
const UPPER = /^Bip01_(Neck|Head|[LR]_(Clavicle|UpperArm|Forearm|Hand|Finger\d+))$/;

/**
 * Inclinación del cuerpo al correr (ajustables): desde `from` m/s crece `perMs`
 * rad por m/s hasta `max`; la aceleración suma `perAccel` rad por m/s², con
 * topes `fwd` (arrancando) y `back` (frenando); rapidez de la mezcla `rate`.
 */
// (El clip de carrera rápida de Rocketbox ya trae el torso inclinado: con 0,13
// rad encima, más el braceo corrido hacia atrás, parecía la carrera de Naruto.)
export const RUN_LEAN = { from: 2.4, perMs: 0.02, max: 0.07, perAccel: 0.01, fwd: 0.05, back: 0.05, rate: 6 };

/**
 * Braceo al trotar y correr: en jog y sprint de Rocketbox el codo nunca pasa
 * por delante del hombro (el braceo va corrido hacia atrás). Se gira el brazo
 * hacia adelante sobre el eje de los hombros, en proporción al peso de esos
 * clips; los codos se cierran un poco hacia el cuerpo.
 */
export const RUN_ARMS = { adelante: 0.3, cerrar: 0.08 };
/**
 * Empujón (no hay clip: por código, empujon()): el cuerpo se va hacia donde lo
 * empujan (`inclina` rad), llega en `sube` s y vuelve oscilando (`frec` rad/s,
 * `amort` 1/s); los brazos se abren para no caerse (`brazos` rad) y la
 * cabeza se va un poco para atrás. Dura `dur` s.
 */
/**
 * Caídas del que muere (_limp), en el marco del cuerpo en el piso: cada
 * dirección es [hacia la cabeza, hacia afuera (su lado), hacia el cielo].
 * Brazo: [brazo, antebrazo]; pierna: [muslo, pantorrilla]; cabeza: giro (rad).
 */
export const CAIDAS = [
  // Brazos al costado con los codos doblados, una rodilla doblada.
  { brazoR: [[-0.8, 0.5, -0.1], [-0.2, 0.8, 0.2]], brazoL: [[-0.85, 0.45, -0.1], [-0.6, 0.1, 0.5]], piernaR: [[-1, 0.12, 0], [-1, 0.05, -0.05]], piernaL: [[-0.75, 0.15, 0.55], [-0.85, -0.05, -0.5]], cabeza: 0.45 },
  // Una mano sobre el pecho, la otra abierta; piernas abiertas.
  { brazoR: [[-0.3, 0.9, -0.15], [0.4, 0.75, 0.1]], brazoL: [[-0.75, 0.3, 0.35], [0.15, 0.95, 0.25]], piernaR: [[-1, 0.25, 0], [-1, 0.2, -0.05]], piernaL: [[-1, 0.18, 0], [-0.9, 0.3, -0.05]], cabeza: -0.4 },
  // Un brazo sobre la cabeza, el otro al costado; rodilla caída hacia afuera.
  { brazoR: [[0.75, 0.6, -0.1], [0.95, 0.1, -0.05]], brazoL: [[-0.9, 0.35, -0.05], [-0.7, 0.05, 0.3]], piernaR: [[-0.85, 0.5, 0.1], [-0.6, -0.75, -0.1]], piernaL: [[-1, 0.1, 0], [-1, 0.08, -0.05]], cabeza: 0.3 },
];

/**
 * Pies sobre el piso: el clip pisa un plano a la altura de la raíz (el piso
 * bajo el centro del cuerpo); en una loma el pie de arriba se metía en el
 * concreto (hasta 10 cm corriendo) y el de abajo flotaba. Cada pierna sube o
 * baja lo que cambia el piso bajo su tobillo y su punta (IK de la pierna, el
 * pie conserva su orientación) y la cadera baja lo que necesite la pierna de
 * abajo para alcanzar. Solo cerca de la cámara (`dist`), y si el piso cambia
 * menos de `max` (un sardinel alto o un borde: el clip tal cual).
 */
export const PIES = { dist: 28, max: 0.35, cadera: 0.22, minimo: 0.004 };

/**
 * Puntos de la suela de cada pie (punta, talón y los dos lados, en el marco del
 * hueso que los mueve: el pie o los dedos), sacados de la piel en la pose de
 * amarre: los vértices más bajos del zapato. Se guardan en `l.suela` de cada
 * lado; devuelve si encontró alguno.
 */
const _suelas = new WeakMap();
function suelaDe(model, lados) {
  let malla = null;
  model.traverse((o) => {
    if (!malla && o.isSkinnedMesh && o.skeleton?.bones.includes(lados[0].foot)) malla = o;
  });
  if (!malla?.geometry.attributes.skinIndex) return false;
  const bones = malla.skeleton.bones;
  let porMalla = _suelas.get(malla.geometry);
  if (!porMalla) {
    const geo = malla.geometry;
    const pos = geo.attributes.position;
    const si = geo.attributes.skinIndex;
    const sw = geo.attributes.skinWeight;
    const v = new THREE.Vector3();
    porMalla = lados.map((l) => {
      const mios = [bones.indexOf(l.foot), l.toe ? bones.indexOf(l.toe) : -2];
      const pts = [];
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        let j = -1;
        let wmax = 0;
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k);
          if (w > wmax) {
            wmax = w;
            j = si.getComponent(i, k);
          }
        }
        if (!mios.includes(j)) continue;
        v.fromBufferAttribute(pos, i).applyMatrix4(malla.bindMatrix);
        pts.push([i, j, v.x, v.y, v.z]);
        if (v.y < minY) minY = v.y;
        if (v.y > maxY) maxY = v.y;
      }
      // La suela: lo que está en el 12 % más bajo del pie (en las unidades de la malla); de ahí, los extremos.
      const suela = pts.filter((p) => p[3] < minY + (maxY - minY) * 0.12);
      if (suela.length < 4) return [];
      const ext = [
        suela.reduce((a, p) => (p[4] > a[4] ? p : a)),
        suela.reduce((a, p) => (p[4] < a[4] ? p : a)),
        suela.reduce((a, p) => (p[2] > a[2] ? p : a)),
        suela.reduce((a, p) => (p[2] < a[2] ? p : a)),
      ];
      return [...new Set(ext)].map(([i, j]) => ({ j, local: v.fromBufferAttribute(pos, i).applyMatrix4(malla.bindMatrix).applyMatrix4(malla.skeleton.boneInverses[j]).clone() }));
    });
    _suelas.set(malla.geometry, porMalla);
  }
  lados.forEach((l, k) => (l.suela = porMalla[k].map((p) => ({ bone: bones[p.j], local: p.local }))));
  return true;
}

export const EMPUJON = { dur: 0.95, inclina: 0.26, sube: 0.09, frec: 10, amort: 4.2, brazos: 0.85, cabeza: 0.25 };

// Nodos de la mezcla de locomoción: [ranura, velocidad en el juego (m/s)].
const LOCO = [
  ['walk', 1.35],
  ['jog', 3.0],
  ['sprint', 5.2],
];

// Clip de caminar de cada estilo.
const STYLE_WALK = { injured: 'walk_injured', drunk: 'walk_drunk', stroll: 'walk_stroll', cool: 'walk_cool' };

// Utilería que aparece en la mano derecha con ciertos clips.
const PROP_OF = { phone: 'phone', text: 'phone', drink: 'cup', smoke_idle: 'cup' };
const PROP_KINDS = ['cup', 'phone', 'cig'];
const propMeshes = {};
function propMesh(kind) {
  if (kind === 'cig') return cigaretteMesh();
  const shared = (propMeshes[kind] ??=
    kind === 'cup'
      ? // Vaso desechable de gaseosa / tinto.
        { g: new THREE.CylinderGeometry(0.037, 0.029, 0.105, 14), m: new THREE.MeshStandardMaterial({ color: 0xf1ede4, roughness: 0.55 }) }
      : // Celular.
        { g: new THREE.BoxGeometry(0.07, 0.148, 0.009), m: new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.35, metalness: 0.2 }) });
  const mesh = new THREE.Mesh(shared.g, shared.m);
  mesh.name = kind === 'cup' ? 'vaso' : 'celular';
  mesh.castShadow = false;
  return mesh;
}

/**
 * Cigarrillo entre los dedos: papel blanco, filtro y la brasa (sin luz: un
 * material básico naranja que de noche se ve encendido). Geometría y
 * materiales compartidos por todos los fumadores.
 */
const cigShared = {};
function cigaretteMesh() {
  if (!cigShared.g) {
    cigShared.g = new THREE.CylinderGeometry(0.0045, 0.0045, 0.07, 6);
    cigShared.g.rotateZ(Math.PI / 2);
    cigShared.paper = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.8 });
    cigShared.fg = new THREE.CylinderGeometry(0.0047, 0.0047, 0.02, 6);
    cigShared.fg.rotateZ(Math.PI / 2);
    cigShared.filter = new THREE.MeshStandardMaterial({ color: 0xc98a45, roughness: 0.8 });
    cigShared.eg = new THREE.SphereGeometry(0.0052, 6, 4);
    cigShared.ember = new THREE.MeshBasicMaterial({ color: 0xff5a14 });
  }
  const g = new THREE.Group();
  g.name = 'cigarrillo';
  const paper = new THREE.Mesh(cigShared.g, cigShared.paper);
  const filter = new THREE.Mesh(cigShared.fg, cigShared.filter);
  filter.position.x = -0.045;
  const ember = new THREE.Mesh(cigShared.eg, cigShared.ember);
  ember.position.x = 0.036;
  ember.name = 'brasa';
  g.add(paper, filter, ember);
  for (const m of [paper, filter, ember]) m.castShadow = false;
  // El marco del vaso tiene X hacia afuera de la palma: el cigarrillo sale
  // entre los dedos índice y medio, un poco hacia la punta.
  g.userData.ember = ember;
  return g;
}

const smoothstep = (x) => x * x * (3 - 2 * x);

// ------------------------------------------------------------------ rig con piel
export class SkinnedRig {
  constructor(look, tpl) {
    this.look = look;
    this.tpl = tpl;
    this.root = new THREE.Group();
    this.body = new THREE.Group(); // se inclina / cae
    this.root.add(this.body);
    this.model = SkeletonUtils.clone(tpl.scene);
    this.model.rotation.y = Math.PI; // el avatar mira a +Z; el juego a -Z
    // Estatura: ~1.76 m hombres y ~1.64 m mujeres, con algo de variación.
    const target = tpl.gender === 'f' ? 1.64 : 1.76;
    // `look.scale`: muchachos (el picadito) un poco más bajitos.
    const s = (target / tpl.height) * clamp(look.height ?? 1, 0.96, 1.04) * (look.scale ?? 1);
    this.model.scale.setScalar(s);
    this.scale = s;
    this.body.add(this.model);
    this.bones = {};
    this.model.traverse((o) => {
      // Bip01 (la raíz del esqueleto, que lleva la cadera) no es articulación
      // de la piel en los GLB optimizados: three lo carga como Object3D. Sin
      // él, los gestos con desplazamiento (sentarse, levantarse, abrir la
      // puerta) no bajaban ni giraban la cadera y el cuerpo saltaba al final.
      if (o.isBone || o.name === 'Bip01') {
        this.bones[o.name] = o;
        // Los huesos solo se mueven con cuaterniones (mezclador, capas, IK):
        // sin esto cada escritura recalculaba también los ángulos de Euler
        // (onQuaternionChange -> setFromRotationMatrix), ~80 por personaje.
        o.quaternion._onChange(sinEuler);
      }
      if (o.isSkinnedMesh) {
        o.castShadow = true;
        // Solo se anima lo que se dibuja (y más lento lo lejano).
        o.onBeforeRender = (r, sc, cam) => {
          // Una vez por cámara y cuadro (cuerpo, cabeza y pelo llaman cada uno).
          if (this._vdFrame === this.frame && this._vdCam === cam) return;
          this._vdFrame = this.frame;
          this._vdCam = cam;
          this.rendered = this.frame;
          this.viewDist = cam.position.distanceTo(this.root.getWorldPosition(_v3));
        };
      }
    });
    // Un solo esqueleto por personaje: SkeletonUtils.clone le da uno propio a
    // cada malla (cuerpo, cabeza, pelo) aunque usan los mismos huesos con las
    // mismas inversas; three recalculaba y subía la textura de huesos 2-3
    // veces por personaje y cuadro.
    shareSkeleton(this.model);
    if (CONGELAR_QUIETOS) freezeWhenStill(this);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {}; // acciones del mezclador, creadas al primer uso
    this.w = { idle: 1 }; // peso actual de cada clip de la base
    this._tw = {};
    this.slots = { idle: 'idle', walk: 'walk', jog: 'jog', sprint: 'sprint', crouch: 'crouch', sit: 'sit' };
    this.clock = Math.random() * 20;
    this.tCrouch = Math.random() * 3;
    this.airW = 0;
    this.phase = Math.random();
    this.frame = 0;
    this.rendered = 0;
    this.viewDist = 0;
    this.accum = 0;
    this.weaponMount = new THREE.Group();
    const hand = this.bones.Bip01_R_Hand;
    if (hand && tpl.grip) {
      this.weaponMount.quaternion.copy(tpl.grip.q);
      this.weaponMount.position.copy(tpl.grip.p);
      hand.add(this.weaponMount);
    }
    this.weaponMesh = null;
    this.weaponId = null;
    this.holdId = null;
    this.aimBlend = 0;
    this.punchTimer = 0;
    this.deadBlend = 0;
    this.driveBlend = 0;
    this.lean = 0;
    this.sitHip = (tplClip(tpl, 'sit')?.clip.tracks.find((t) => t.name === 'Bip01.position')?.values[1] ?? 0.53) * s;
    // Capas encima del mezclador (brazos continuos y gestos).
    this.layers = [];
    this.upperName = null;
    this.still = 0;
    this.nextFidget = fidgetDelay(true, Math.random());
    this.lastFidget = null;
    this._binds = new Map();
    this.props = {};
    // Pose que dejó el mezclador: se repone antes de cada actualización (ver animate).
    this.poseBones = Object.values(this.bones).filter((b) => b.name.startsWith('Bip01'));
    this.animPose = this.poseBones.map((b) => b.quaternion.clone());
    this.hipBone = this.bones.Bip01 ?? null;
    this.animHip = this.hipBone ? this.hipBone.position.clone() : null;
    this.footDown = 0;
    // Giro: velocidad angular (para dar pasos al girar en el sitio e
    // inclinarse en las curvas).
    this.yawPrev = null;
    this.yawRate = 0;
    this.bank = 0;
    // Mirar a un punto (cabeza y cuello).
    this.lookW = 0;
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.post = null;
    this.postLocal = false;
    this.forceProp = null;
  }

  setWeapon(id) {
    if (id === this.weaponId) return;
    this.weaponId = id;
    // Agarre: el revólver como la pistola, la navaja como el machete.
    this.holdId = holdAs(id);
    this._poseDirty = true; // (personaje congelado: el arma nueva necesita sus matrices)
    if (this.weaponMesh) this.weaponMount.remove(this.weaponMesh);
    // Modelo real (o procedural de respaldo) con el cañón en -Z y la
    // empuñadura en el origen: el mismo marco del soporte de la mano.
    this.weaponMesh = weaponModel(id);
    this._shadowMeshes = null; // la lista de mallas con sombra cambió
    this._shadowOn = undefined;
    if (this.weaponMesh) this.weaponMount.add(this.weaponMesh);
  }

  muzzleWorld(out) {
    if (this.weaponMesh?.userData.muzzle) return this.weaponMesh.userData.muzzle.getWorldPosition(out);
    return (this.bones.Bip01_R_Hand ?? this.root).getWorldPosition(out);
  }

  punch() {
    this.punchTimer = 0.35;
  }

  // ------------------------------------------------------------ gestos
  hasClip(name) {
    return !!name && !!tplClip(this.tpl, name);
  }

  /** {duration, loop, end: {dx, dz, dyaw} en el marco de la raíz} o null. */
  clipInfo(name) {
    const c = tplClip(this.tpl, name);
    return c ? { duration: c.duration, loop: c.loop, end: c.end ? this._endDelta(c.end) : null } : null;
  }

  /**
   * Gesto de una vez (o en bucle con loop: true) encima de la base. Opciones:
   * speed, from / to (s del clip), fadeIn / fadeOut (s), hold (se queda en el
   * último cuadro hasta stopGesture o commitRootMotion), mask: 'auto' (todo
   * el cuerpo si está de pie y quieto; del torso para arriba caminando o
   * sentado) | 'full' | 'upper'. Devuelve la capa ({t, dur, w, ended...}).
   */
  play(name, opts = {}) {
    const c = tplClip(this.tpl, name);
    if (!c) return null;
    // Un gesto a la vez: el anterior se desvanece.
    for (const L of this.layers) {
      if (L.slot === 'gesture' && L.target > 0) {
        L.target = 0;
        L.fadeOut = Math.min(L.fadeOut, opts.fadeIn ?? 0.25);
      }
    }
    return this._layer(c, { slot: 'gesture', ...opts });
  }

  /** Desvanece el gesto en curso. */
  stopGesture(fade = 0.25) {
    for (const L of this.layers) {
      if (L.slot !== 'gesture') continue;
      L.target = 0;
      L.fadeOut = Math.max(0.01, fade);
    }
  }

  /** Nombre del gesto en curso (o null). */
  get gesture() {
    return this.gestureLayer?.name ?? null;
  }

  get gestureLayer() {
    for (let i = this.layers.length - 1; i >= 0; i--) if (this.layers[i].slot === 'gesture' && this.layers[i].target > 0) return this.layers[i];
    return null;
  }

  /**
   * Aplica el desplazamiento de cadera del gesto en curso que lo tenga
   * (sentarse, levantarse): devuelve {dx, dz, dyaw} en el marco de la raíz
   * para que quien la mueve la lleve allá. Desde ese momento el gesto se
   * dibuja relativo a la nueva raíz y se desvanece sin que la cadera salte.
   */
  commitRootMotion(fade = 0.2) {
    const L = this.layers.find((l) => l.slot === 'gesture' && l.c.end && !l.corr);
    if (!L) return null;
    const e = L.c.end;
    L.corr = { x: e.x * this.tpl.hip, z: e.z * this.tpl.hip, q: new THREE.Quaternion().setFromAxisAngle(Y_AXIS, -e.yaw) };
    L.target = 0;
    L.fadeOut = Math.max(0.01, fade);
    return this._endDelta(e);
  }

  _endDelta(e) {
    // Espacio del clip (mira a +Z) -> raíz (mira a -Z): giro de 180° y escala.
    const k = this.tpl.hip * this.scale;
    return { dx: -e.x * k, dz: -e.z * k, dyaw: e.yaw };
  }

  _layer(c, o) {
    const L = {
      name: c.name,
      c,
      slot: o.slot,
      t: o.from ?? 0,
      dur: Math.min(c.duration, o.to ?? c.duration),
      speed: o.speed ?? 1,
      loop: o.loop ?? o.slot === 'upper',
      mask: o.mask ?? 'auto',
      w: o.instant ? 1 : 0,
      target: 1,
      fadeIn: Math.max(0.01, o.fadeIn ?? 0.25),
      fadeOut: Math.max(0.01, o.fadeOut ?? 0.3),
      hold: !!o.hold,
      fidget: !!o.fidget,
      corr: null,
      ended: false,
      binds: this._bind(c),
    };
    this.layers.push(L);
    return L;
  }

  /** Interpoladores de las pistas de un clip sobre los huesos de esta instancia (caché corta). */
  _bind(c) {
    let b = this._binds.get(c.name);
    if (b) {
      this._binds.delete(c.name);
      this._binds.set(c.name, b);
      return b;
    }
    b = [];
    for (const tr of c.clip.tracks) {
      const [node, prop] = tr.name.split('.');
      const bone = this.bones[node];
      if (!bone) continue;
      b.push({ bone, interp: tr.createInterpolant(), pos: prop === 'position', upper: UPPER.test(node), root: node === 'Bip01' });
    }
    this._binds.set(c.name, b);
    if (this._binds.size > 8) this._binds.delete(this._binds.keys().next().value);
    return b;
  }

  /** Lógica de las capas (cada cuadro, aunque no se dibuje): qué suena, tiempos y fundidos. */
  _updateLayers(dt, st, moving, blocked, dead) {
    const driving = st.driving ?? null;
    // Brazos continuos.
    const want = !blocked && st.upper && this.hasClip(st.upper) ? st.upper : null;
    if (want !== this.upperName) {
      for (const L of this.layers) if (L.slot === 'upper') L.target = 0;
      this.upperName = want;
      if (want) this._layer(tplClip(this.tpl, want), { slot: 'upper', mask: 'upper', fadeIn: 0.4, fadeOut: 0.4, from: Math.random() * 3 });
    }
    // Gestos de relleno: de pie o en la silla, quieto y sin nada en las manos.
    const idle = st.fidget && !blocked && !moving && !want && (!driving || driving === 'chair') && !this.gestureLayer;
    if (idle) {
      this.still += dt;
      if (this.still >= this.nextFidget) {
        const name = pickFidget(st.fidgets ?? (driving ? FIDGETS.sit : FIDGETS.stand), this.lastFidget, Math.random(), (n) => this.hasClip(n));
        if (name) this.play(name, { fidget: true, fadeIn: 0.45, fadeOut: 0.55 });
        this.lastFidget = name;
        this.nextFidget = this.still + fidgetDelay(false, Math.random());
      }
    } else if (moving || blocked || !st.fidget) {
      this.still = 0;
      this.nextFidget = Math.max(this.nextFidget, 4);
    }
    // Tiempos y fundidos.
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const L = this.layers[i];
      if (dead || (L.fidget && moving) || (blocked && (L.slot !== 'gesture' || L.fidget))) {
        L.target = 0;
        L.fadeOut = Math.min(L.fadeOut, 0.2);
      }
      L.t += dt * L.speed;
      if (!L.loop) {
        if (L.t >= L.dur) {
          L.t = L.dur;
          L.ended = true;
          if (!L.hold) L.target = 0;
        } else if (!L.hold && (L.dur - L.t) / L.speed < L.fadeOut) L.target = 0;
      }
      if (L.target > L.w) L.w = Math.min(L.target, L.w + dt / L.fadeIn);
      else L.w = Math.max(L.target, L.w - dt / L.fadeOut);
      if (L.target === 0 && L.w <= 0) {
        L.ended = true;
        this.layers.splice(i, 1);
      }
    }
  }

  /** Mezcla las capas sobre la pose del mezclador. */
  _applyLayers(moving, seated) {
    for (const L of this.layers) {
      if (L.w <= 0.001) continue;
      const w = smoothstep(Math.min(1, L.w));
      const seatedClip = L.name.startsWith('sit_') && !L.c.end;
      const upperOnly = L.mask === 'upper' || (L.mask === 'auto' && (moving || seated !== seatedClip));
      const t = L.loop ? L.t % L.c.duration : Math.min(L.t, L.dur);
      for (const b of L.binds) {
        if (upperOnly && !b.upper) continue;
        const v = b.interp.evaluate(t);
        if (b.pos) {
          _v4.set(v[0], v[1], v[2]);
          if (L.corr) {
            _v4.x -= L.corr.x;
            _v4.z -= L.corr.z;
            _v4.applyQuaternion(L.corr.q);
          }
          b.bone.position.lerp(_v4, w);
        } else {
          _q.set(v[0], v[1], v[2], v[3]);
          if (L.corr && b.root) _q.premultiply(L.corr.q);
          if (w >= 0.999) b.bone.quaternion.copy(_q);
          else b.bone.quaternion.slerp(_q, w);
        }
      }
    }
  }

  /** Vaso o celular en la mano derecha mientras algún clip lo pide. */
  _updateProps() {
    const hand = this.bones.Bip01_R_Hand;
    if (!hand || !this.tpl.props) return;
    let want = null;
    let best = 0.35;
    for (const L of this.layers) {
      const p = PROP_OF[L.name];
      if (p && L.w > best) {
        want = p;
        best = L.w;
      }
    }
    if (this.forceProp && (!want || want === 'cup')) want = this.forceProp;
    if (this.aimBlend > 0.3 || (this.weaponId && this.weaponId !== 'fists')) want = null;
    for (const kind of PROP_KINDS) {
      let m = this.props[kind];
      if (!m && want === kind) {
        m = this.props[kind] = propMesh(kind);
        const fr = this.tpl.props[kind === 'cig' ? 'cup' : kind];
        m.quaternion.copy(fr.q);
        m.position.copy(fr.p);
        hand.add(m);
      }
      if (m) m.visible = want === kind;
    }
    // Con las manos ocupadas (recibir, beber, saludar...) el arma no se ve.
    const busy = this.layers.some((L) => L.slot === 'gesture' && !L.fidget && L.w > 0.35 && !L.c.end);
    this.weaponMount.visible = !busy || this.aimBlend > 0.3;
  }

  /** Acción del mezclador para un clip de la base (creada al primer uso). */
  _action(name) {
    let a = this.actions[name];
    if (a === undefined) {
      const c = tplClip(this.tpl, name);
      a = this.actions[name] = c ? this.mixer.clipAction(c.clip) : null;
      if (a) {
        a.play();
        a.setEffectiveWeight(0);
        a.setEffectiveTimeScale(0); // el tiempo lo lleva este rig
      }
    }
    return a;
  }

  // ------------------------------------------------------------ animación
  /**
   * st = {speed, onGround, aiming, crouching, driving ('car'|'moto'|'chair'|null),
   *       dead, aimPitch, style, upper, fidget, handsFree, mountLift,
   *       mountSide, seatW, idle, seat, lookAt: {x, y, z} | null}
   * seatW (0..1, al subir / bajar: game/boarding.js): peso de la postura
   * sentada que lleva el plan en vez de mezclarla sola (en moto también el
   * paso de reposo a sentado); mountSide: lado (-1 / 1) por el que se monta.
   */
  animate(dt, st) {
    this.frame++;
    // Primera persona corre el arma en la mano (FP_MELEE_GRIP); fuera de ella, el agarre de siempre.
    if (this._fpGrip) {
      this.weaponMount.position.copy(this.tpl.grip.p);
      this._fpGrip = false;
    }
    const realSpeed = st.speed ?? 0;
    const driving = st.driving ?? null;
    const dead = !!st.dead;
    const crouch = !!st.crouching && !driving;
    const air = !st.onGround && !driving && !dead;
    const moving = realSpeed > 0.3;

    // Velocidad de giro (rad/s, + = a la izquierda) medida en la raíz, en el
    // mundo (al subir / bajar la raíz pasa del grupo del vehículo a la escena:
    // su yaw local salta en el rumbo del vehículo y parecía un giro brusco).
    const yaw = this.root.rotation.y + (this.root.parent?.rotation.y ?? 0);
    const turn = this.yawPrev == null || dt <= 0 ? 0 : angleDiff(this.yawPrev, yaw) / dt;
    this.yawPrev = yaw;
    this.yawRate = damp(this.yawRate, clamp(turn, -8, 8), 12, dt);
    // Girar en el sitio: los pies dan pasos cortos en vez de patinar (un poco
    // del ciclo de caminar, proporcional a lo rápido que gira).
    const onFoot = !driving && !air && !dead && !crouch && !st.aiming;
    const turnStep = onFoot && realSpeed < 0.6 ? clamp((Math.abs(this.yawRate) - 0.7) * 0.4, 0, 0.75) : 0;
    const speed = Math.max(realSpeed, turnStep);
    // Inclinación hacia adentro de la curva (más al correr).
    // En carro: el cuerpo se mece hacia afuera con el balanceo de la carrocería (st.sway).
    const bankT = onFoot && realSpeed > 1 ? clamp(this.yawRate * realSpeed * 0.018, -0.16, 0.16) : driving === 'car' && st.sway ? clamp(st.sway * DRIVE.sway, -0.08, 0.08) : 0;
    this.bank = damp(this.bank, bankT, 6, dt);

    this.aimBlend = damp(this.aimBlend, st.aiming ? 1 : 0, 14, dt);
    this.deadBlend = damp(this.deadBlend, dead ? 1 : 0, 6, dt);
    const seatW = st.seatW;
    this.driveBlend = seatW ?? damp(this.driveBlend, driving ? 1 : 0, 10, dt);
    // Inclinación al correr: crece con la rapidez (antes saltaba de 0 a 0,12 rad
    // a 5,5 m/s) y con la aceleración: adelante al arrancar, atrás al frenar.
    const acel = dt > 1e-4 ? (realSpeed - (this._prevSpeed ?? realSpeed)) / dt : 0;
    this._prevSpeed = realSpeed;
    this.acel = damp(this.acel ?? 0, clamp(acel, -12, 12), 6, dt);
    const leanT = onFoot ? clamp((speed - RUN_LEAN.from) * RUN_LEAN.perMs, 0, RUN_LEAN.max) + clamp(this.acel * RUN_LEAN.perAccel, -RUN_LEAN.back, RUN_LEAN.fwd) : 0;
    this.lean = damp(this.lean, leanT, RUN_LEAN.rate, dt);
    if (this.punchTimer > 0) this.punchTimer -= dt;
    this._updateLayers(dt, st, moving, dead || air || !!st.aiming || crouch, dead);

    // Ranuras de la base: qué clip hace de reposo, caminar, trotar...
    const style = st.style ?? null;
    const S = this.slots;
    const pick = (name, fallback) => (this.hasClip(name) ? name : fallback);
    S.idle = style === 'drunk' ? pick('idle_drunk', 'idle') : st.idle ? pick(st.idle, 'idle') : 'idle';
    S.walk = style ? pick(STYLE_WALK[style], 'walk') : 'walk';
    S.jog = style === 'injured' ? pick('run_injured', 'jog') : 'jog';
    S.sit = driving === 'chair' ? pick(st.seat === 'table' ? 'sit_table' : 'sit_idle', 'sit') : 'sit';

    // Pesos objetivo de cada ranura.
    const tw = this._tw;
    for (const k in tw) tw[k] = 0;
    const add = (slot, x) => {
      if (x > 0) tw[S[slot]] = (tw[S[slot]] ?? 0) + x;
    };
    if (driving) {
      // Montándose en la moto: de pie a sentado a la par del plan (en el carro
      // el gesto de sentarse ya tapa la base).
      const sw = driving === 'moto' && seatW != null ? seatW : 1;
      add('sit', sw);
      add('idle', 1 - sw);
    } else if (air) {
      // Solo airW (cuadro congelado del sprint, abajo).
    } else if (crouch) add('crouch', 1);
    else if (speed < 0.12) add('idle', 1);
    else if (speed < LOCO[0][1]) {
      const k = (speed - 0.12) / (LOCO[0][1] - 0.12);
      const idle = 1 - Math.min(1, k * 2.5);
      add('idle', idle);
      add('walk', 1 - idle);
    } else {
      let i = 0;
      while (i < LOCO.length - 1 && speed > LOCO[i + 1][1]) i++;
      if (i >= LOCO.length - 1) add('sprint', 1);
      else {
        const k = (speed - LOCO[i][1]) / (LOCO[i + 1][1] - LOCO[i][1]);
        add(LOCO[i][0], 1 - k);
        add(LOCO[i + 1][0], k);
      }
    }
    const rate = driving || dead ? 8 : 10;
    for (const k in tw) if (!(k in this.w)) this.w[k] = 0;
    for (const k in this.w) {
      // (Con seatW los pesos los lleva el plan: sin el atraso de la mezcla.)
      this.w[k] = seatW != null ? (tw[k] ?? 0) : damp(this.w[k], tw[k] ?? 0, rate, dt);
      if (this.w[k] < 1e-4 && !tw[k]) this.w[k] = 0;
    }
    this.airW = damp(this.airW, air ? 1 : 0, rate, dt);

    // Lo que no se dibuja no se anima (y lo lejano, a menor frecuencia).
    this.accum += dt;
    const visible = this.frame - this.rendered <= 2 || this.frame < 3;
    // (`st.lod`: tabla propia de quien lo anima; la gente que baila adentro de las discotecas: game/clubLife.js.)
    const tabla = st.lod ?? (driving === 'car' || driving === 'moto' ? ANIM_LOD.conduce : speed < ANIM_LOD_QUIETO && !driving ? ANIM_LOD.quieto : ANIM_LOD.mueve);
    const every = !visible ? ANIM_LOD.oculto : lodEvery(tabla, this.viewDist);
    if (this.frame % every !== 0 && this.punchTimer <= 0 && this.deadBlend < 0.01) return;
    const step = this.accum;
    this.accum = 0;
    if (!visible) return;
    this._poseDirty = true; // la pose cambia: three debe recalcular sus matrices (freezeWhenStill)

    // Fase compartida de locomoción (los ciclos quedan sincronizados).
    let cyc = 0;
    let wsum = 0;
    for (const [slot] of LOCO) {
      const c = tplClip(this.tpl, S[slot]);
      const w = this.w[S[slot]] ?? 0;
      if (!c || w < 1e-3 || (slot === 'sprint' && air)) continue;
      const ts = clamp(speed / c.speed, 0.55, 1.6);
      cyc += (w * ts) / c.duration;
      wsum += w;
    }
    if (wsum > 0) this.phase = (this.phase + (step * cyc) / wsum) % 1;
    this.clock += step * (st.rate ?? 1); // (`st.rate`: el clip de reposo a otro ritmo: el de baile al tempo del local)
    this.tCrouch += step * (crouch && speed > 0.3 ? 1.6 : 1);

    // El mezclador de three.js solo escribe un hueso si su valor cambió desde
    // la actualización anterior. Con una pose quieta (sentado en la moto o el
    // carro, con la cadera en el cuadro 0 de "sit") deja de escribirlos, y las
    // rotaciones que ponen encima las capas (gestos, inclinar el torso, abrir
    // las piernas) se acumulaban cuadro a cuadro: tras unos segundos el
    // motociclista quedaba acostado hacia atrás o retorcido. Por eso se
    // devuelve cada hueso a la pose animada antes de mezclar.
    const pb = this.poseBones;
    for (let i = 0; i < pb.length; i++) pb[i].quaternion.copy(this.animPose[i]);
    if (this.hipBone) this.hipBone.position.copy(this.animHip);

    for (const name in this.w) {
      const w = this.w[name] + (name === S.sprint ? this.airW : 0);
      if (w < 1e-3) {
        this.actions[name]?.setEffectiveWeight(0);
        continue;
      }
      const a = this._action(name);
      if (!a) continue;
      a.setEffectiveWeight(w);
      const c = tplClip(this.tpl, name);
      const d = c.duration;
      // En el aire: cuadro de zancada del sprint (piernas abiertas), congelado.
      if (name === S.sprint && this.airW > 0.05) a.time = 0.25 * d;
      else if (c.kind === 'locomotion') a.time = this.phase * d;
      else if (c.kind === 'pose') a.time = 0;
      else a.time = (name === 'crouch' ? this.tCrouch : this.clock) % d;
    }
    // Agachado caminando: un poco del ciclo de caminar sobre el agachado.
    const walkA = crouch && speed > 0.3 ? this._action(S.walk) : null;
    if (crouch && speed > 0.3 && walkA) {
      walkA.setEffectiveWeight(0.35);
      walkA.time = this.phase * walkA.getClip().duration;
      this.phase = (this.phase + (step * speed) / 1.2) % 1;
    }
    this.mixer.update(0);
    for (let i = 0; i < pb.length; i++) this.animPose[i].copy(pb[i].quaternion);
    if (this.hipBone) this.animHip.copy(this.hipBone.position);
    // Braceo de carrera hacia adelante (después de guardar la pose del clip: al
    // cuadro siguiente se restaura y no se acumula; antes de las capas, que lo tapan).
    const runW = air || driving || dead ? 0 : ((this.w[S.jog] ?? 0) + (this.w[S.sprint] ?? 0)) * (1 - this.aimBlend);
    if (runW > 0.01) this._runArms(runW);

    // Capas: brazos continuos y gestos; utilería en la mano.
    if (this.layers.length) this._applyLayers(moving, !!driving);
    this._updateProps();

    // Sentado: cadera sobre el asiento. world.js/Game ponen la raíz en
    // asiento - 0.5 (+0.35 en moto); en carro se sube un poco para que se
    // vean hombros y brazos por la ventana.
    const db = this.driveBlend;
    // Sentado: en moto, en carro o en una silla plástica frente a la tienda.
    // Al pararse se sigue usando el asiento de antes mientras se desvanece.
    if (driving) this.seatKind = driving;
    if (this.seatKind === 'chair') {
      const fit = this._chairFit(driving === 'chair' ? S.sit : (this._seatSol?.name ?? S.sit));
      this.model.position.set(0, fit.dy * db, -fit.dz * db); // adelante = -Z
      if (db > 0.01) this._chairLegs(db);
    } else this.model.position.set(0, ((this.seatKind === 'moto' ? 0.55 : 0.64) - this.sitHip) * db, 0);

    // Inclinación al correr / muerte (cae de espaldas).
    const d = this.deadBlend;
    this.body.rotation.x = d > 0.001 ? d * (Math.PI / 2) * 0.97 : -this.lean * (1 - this.aimBlend) + (st.bodyPitch ?? 0);
    this.body.rotation.z = d > 0.001 ? 0 : this.bank;
    this.body.position.y = d > 0.001 ? d * 0.13 : 0;
    if (st.bodyShift) this.body.position.z = st.bodyShift;
    else if (this.body.position.z) this.body.position.z = 0;
    if (this.tamb) this._tambaleo(step, d);
    if (!driving && db < 0.01 && d < 0.01 && !air && this.viewDist < PIES.dist) this._piesAlPiso();

    // ---------------------------------------------- capas por código
    const a = this.aimBlend;
    const wheel = db > 0.01 && driving !== 'chair' && !st.handsFree;
    const needArms = a > 0.01 || this.punchTimer > 0 || wheel || (driving === 'moto' && (db > 0.01 || st.mountSide != null)) || d > 0.01;
    // Moto: puntos del modelo (asiento, puños, estriberas) y velocidad (vehicleMesh).
    const ride = driving === 'moto' ? this.root.parent?.userData.ride : null;
    this.footDown = damp(this.footDown, ride && Math.abs(ride.speed) < RIDE.footDownSpeed ? 1 : 0, 5, step);
    // Agachado sobre el tanque a alta velocidad (no en caballito).
    const tuckT = ride && !(ride.wheelie > 0.05) ? smoothstep(clamp((Math.abs(ride.speed) - RIDE.tuckFrom) / (RIDE.tuckFull - RIDE.tuckFrom), 0, 1)) : 0;
    this.tuck = damp(this.tuck ?? 0, tuckT, 3, step);
    if (needArms) {
      this.root.updateMatrixWorld(true);
      if (ride && db > 0.01) this._rideMoto(ride, db, a, st.mountLift ?? 0, st.mountSide ?? null, st.mountPlant);
      else if (ride && st.mountSide != null && (st.mountLift ?? 0) > 0.01) this._rideMoto(ride, 0, a, st.mountLift, st.mountSide, st.mountPlant);
      else if (wheel) this._driveArms(driving === 'moto', db * (1 - a), driving === 'car' ? (st.steer ?? 0) : 0);
      if (a > 0.01 && d < 0.5) this._aimArms(st.aimPitch ?? 0, a);
      if (this.punchTimer > 0) this._punchArm();
      if (d > 0.01) this._limp(d);
    }
    // Mirar a alguien (cabeza y cuello), encima de todo lo anterior.
    this._look(st.lookAt ?? null, step, dead || a > 0.3 || db > 0.5);
    // Pose por código de la actividad en curso (colgar ropa, patear, barrer...).
    if (this.post) {
      // (`postLocal`: la pose no usa matrices de mundo; se ahorra recalcular los ~90 nodos: render/dancePoses.js.)
      if (!this.postLocal) this.root.updateMatrixWorld(true);
      this.post(this, step);
    }
  }

  /**
   * Empujón: `adelante` y `derecha` (de −1 a 1) dicen hacia dónde lo empujan,
   * en el marco del personaje; `fuerza` de 0 a 1 (EMPUJON).
   */
  empujon(adelante, derecha, fuerza = 1) {
    const l = Math.hypot(adelante, derecha) || 1;
    this.tamb = { t: 0, a: adelante / l, r: derecha / l, k: clamp(fuerza, 0, 1) };
  }

  /** ¿Se está tambaleando por un empujón? */
  get tambaleando() {
    return !!this.tamb;
  }

  _tambaleo(step, muerto) {
    const T = this.tamb;
    T.t += step;
    if (T.t >= EMPUJON.dur || muerto > 0.01) {
      this.tamb = null;
      return;
    }
    const E = EMPUJON;
    const t = T.t;
    // Ida rápida y vuelta con un rebote que se apaga.
    const s = t < E.sube ? Math.sin((t / E.sube) * (Math.PI / 2)) : Math.exp(-(t - E.sube) * E.amort) * Math.cos((t - E.sube) * E.frec);
    const ang = E.inclina * T.k * s;
    // Empujado por detrás (a > 0): se va adelante (x negativo); hacia su derecha: z negativo.
    this.body.rotation.x -= T.a * ang;
    this.body.rotation.z -= T.r * ang;
    // Brazos abiertos para el equilibrio: suben rápido y bajan despacio.
    const env = (t < 0.12 ? t / 0.12 : Math.exp(-(t - 0.12) * 3.2)) * T.k;
    for (const side of ['L', 'R']) {
      const b = this.bones[`Bip01_${side}_UpperArm`];
      if (!b) continue;
      const qp = _qa.identity();
      for (let o = b.parent; o && o !== this.model; o = o.parent) qp.premultiply(o.quaternion);
      const inv = _qb.copy(qp).invert();
      // En el modelo la izquierda es +X: girando sobre +Z la mano izquierda sube hacia +X.
      const lado = side === 'L' ? 1 : -1;
      b.quaternion.premultiply(_qc.setFromAxisAngle(_va.set(0, 0, 1).applyQuaternion(inv), E.brazos * env * lado));
    }
    // La cabeza, al revés del cuerpo (latigazo).
    const h = this.bones.Bip01_Head;
    if (h) {
      const qp = _qa.identity();
      for (let o = h.parent; o && o !== this.model; o = o.parent) qp.premultiply(o.quaternion);
      const inv = _qb.copy(qp).invert();
      h.quaternion.premultiply(_qc.setFromAxisAngle(_va.set(1, 0, 0).applyQuaternion(inv), -T.a * E.cabeza * T.k * s));
    }
    this._poseDirty = true;
  }

  /** PIES: cada pierna sigue el piso bajo su pie (en loma, en el andén). */
  _piesAlPiso() {
    const B = this.bones;
    const lados = (this._ladosPies ??= ['L', 'R']
      .map((k) => ({ thigh: B[`Bip01_${k}_Thigh`], calf: B[`Bip01_${k}_Calf`], foot: B[`Bip01_${k}_Foot`], toe: B[`Bip01_${k}_Toe0`], F: new THREE.Vector3(), dy: 0, q: new THREE.Quaternion() }))
      .filter((l) => l.thigh && l.calf && l.foot));
    if (lados.length < 2) return;
    if (this._suela === undefined) this._suela = suelaDe(this.model, lados);
    this.root.updateMatrixWorld(true);
    const y0 = this.root.getWorldPosition(_v4).y;
    let bajar = 0;
    let algo = false;
    for (const l of lados) {
      l.foot.getWorldPosition(l.F);
      // Lo que cambia el piso bajo el pie respecto al de la raíz (el clip pisa
      // ese plano) y lo que le falta a la suela para no quedar bajo el piso (en
      // la pisada el clip la mete unos centímetros); manda lo mayor.
      let dy = l.suela?.length ? -Infinity : groundHeight(l.F.x, l.F.z, y0 + 0.5) - y0;
      for (const p of l.suela ?? []) {
        const w = _vu.copy(p.local).applyMatrix4(p.bone.matrixWorld);
        const g = groundHeight(w.x, w.z, y0 + 0.5);
        dy = Math.max(dy, g - y0, g - w.y);
      }
      l.dy = Math.abs(dy) > PIES.max ? 0 : dy;
      if (Math.abs(l.dy) > PIES.minimo) algo = true;
      bajar = Math.min(bajar, l.dy);
    }
    if (!algo) return;
    // La cadera baja lo de la pierna de abajo (que ya estaba casi estirada).
    bajar = Math.max(bajar, -PIES.cadera);
    if (bajar < 0) {
      this.model.position.y += bajar;
      this.root.updateMatrixWorld(true);
    }
    const fwd = _vf.set(0, 0, -1).applyQuaternion(this.root.getWorldQuaternion(_qL));
    for (const l of lados) {
      l.foot.getWorldQuaternion(l.q);
      // Objetivo: el tobillo del clip corrido lo que cambió el piso (en el mundo; la cadera ya bajó).
      const meta = _vd.copy(l.F).setY(l.F.y + l.dy);
      // Rodilla hacia donde la tenía el clip (y algo adelante).
      const pole = l.calf.getWorldPosition(_va).sub(l.thigh.getWorldPosition(_vr)).addScaledVector(fwd, 0.3);
      ikLeg(l.thigh, l.calf, l.foot, meta, pole, 1);
      setWorldQuat(l.foot, l.q, 1);
    }
  }

  /** Gira los brazos hacia adelante (eje de los hombros) y los cierra un poco: RUN_ARMS. */
  _runArms(w) {
    for (const side of ['L', 'R']) {
      const b = this.bones[`Bip01_${side}_UpperArm`];
      if (!b) continue;
      // Rotación del padre respecto al modelo, solo con cuaterniones locales (sin matrices de mundo).
      const qp = _qa.identity();
      for (let o = b.parent; o && o !== this.model; o = o.parent) qp.premultiply(o.quaternion);
      const inv = _qb.copy(qp).invert();
      // En el modelo, adelante es +Z y la izquierda +X (la raíz lo gira media
      // vuelta): girar sobre +X en sentido negativo lleva la mano hacia +Z.
      b.quaternion.premultiply(_qc.setFromAxisAngle(_va.set(1, 0, 0).applyQuaternion(inv), -RUN_ARMS.adelante * w));
      // Cerrar: sobre el eje adelante-atrás, la mano izquierda hacia -X y la derecha hacia +X.
      const lado = side === 'L' ? -1 : 1;
      b.quaternion.premultiply(_qc.setFromAxisAngle(_va.set(0, 0, 1).applyQuaternion(inv), RUN_ARMS.cerrar * w * lado));
    }
  }

  /**
   * Acomodo en la silla plástica para el clip `name`: se mide la piel una vez
   * por avatar y clip, cuando la postura ya está completa; mientras tanto, una
   * estimación con la cadera del clip.
   */
  _chairFit(name) {
    const sol = this._seatSol;
    if (sol?.name === name && sol.measured) return sol;
    const fits = (this.tpl.seatFits ??= {});
    if (!fits[name] && this.driveBlend > 0.98 && (this.w[name] ?? 0) > 0.98 && this.bones.Bip01_Pelvis) fits[name] = measureSeat(this);
    if (fits[name]) this._seatSol = { name, measured: true, ...solveSeat(fits[name], this.scale) };
    else if (sol?.name !== name) this._seatSol = { name, measured: false, dy: CHAIR.seat - 0.012 - (this.sitHip - 0.19 * this.scale), dz: 0 };
    return this._seatSol;
  }

  /**
   * Con el cuerpo subido al asiento, los pies vuelven a donde los pone el clip
   * (en el piso): IK de dos huesos en cada pierna, rodilla hacia delante, y el
   * pie conserva su orientación.
   */
  _chairLegs(w) {
    const B = this.bones;
    this.root.updateMatrixWorld(true);
    // Desplazamiento del modelo en el mundo (lo que hay que deshacer en los pies).
    const off = this.model.getWorldPosition(new THREE.Vector3()).sub(this.body.getWorldPosition(_v3));
    const q = this.root.getWorldQuaternion(new THREE.Quaternion());
    const pole = new THREE.Vector3(0, 0.35, -1).applyQuaternion(q);
    for (const side of ['L', 'R']) {
      const thigh = B[`Bip01_${side}_Thigh`];
      const calf = B[`Bip01_${side}_Calf`];
      const foot = B[`Bip01_${side}_Foot`];
      if (!thigh || !calf || !foot) continue;
      const target = foot.getWorldPosition(new THREE.Vector3()).sub(off);
      const fq = foot.getWorldQuaternion(new THREE.Quaternion());
      ik2(thigh, calf, foot, target, pole, w);
      setWorldQuat(foot, fq, w);
    }
  }

  /**
   * La cabeza (60 %) y el cuello (40 %) giran hacia `target` (mundo), con
   * límites de un cuello real y suavizado; sin objetivo vuelven al frente.
   */
  _look(target, dt, blocked) {
    const B = this.bones;
    const head = B.Bip01_Head;
    const neck = B.Bip01_Neck;
    if (!head || !neck) return;
    let wantW = 0;
    let wy = this.lookYaw;
    let wp = this.lookPitch;
    if (target && !blocked) {
      this.root.updateMatrixWorld(true);
      head.getWorldPosition(_v);
      const dx = target.x - _v.x;
      const dy = target.y - _v.y;
      const dz = target.z - _v.z;
      const h = Math.hypot(dx, dz);
      // Ángulo respecto al frente del cuerpo (la raíz mira a -Z).
      const face = Math.atan2(-dx, -dz);
      const rel = angleDiff(this.root.rotation.y, face);
      if (Math.abs(rel) < 1.9 && h > 0.2) {
        wantW = 1;
        wy = clamp(rel, -1.15, 1.15);
        wp = clamp(Math.atan2(dy, h), -0.45, 0.35);
      }
    }
    this.lookW = damp(this.lookW, wantW, 4, dt);
    this.lookYaw = damp(this.lookYaw, wy, 5, dt);
    this.lookPitch = damp(this.lookPitch, wp, 5, dt);
    if (this.lookW < 0.01) return;
    const w = smoothstep(Math.min(1, this.lookW));
    const right = _v2.set(1, 0, 0).applyQuaternion(this.root.getWorldQuaternion(_qt));
    for (const [bone, k] of [
      [neck, 0.4],
      [head, 0.6],
    ]) {
      _q.setFromAxisAngle(Y_AXIS, this.lookYaw * k * w);
      _q2.setFromAxisAngle(right, this.lookPitch * k * w);
      _q.multiply(_q2);
      bone.getWorldQuaternion(_q2);
      setWorldQuat(bone, _q.multiply(_q2), 1);
    }
  }

  /** Marco del personaje en el mundo: adelante, derecha, arriba. */
  _frame(pitch = 0) {
    const q = this.root.getWorldQuaternion(new THREE.Quaternion());
    const fwd = new THREE.Vector3(0, Math.sin(pitch), -Math.cos(pitch)).applyQuaternion(q);
    const flat = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    return { fwd, flat, right, q };
  }

  _aimArms(pitch, w) {
    const B = this.bones;
    if (!B.Bip01_R_UpperArm) return;
    const { fwd, right } = this._frame(pitch);
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
    const twoHanded = this.holdId && !['pistol', 'machete', 'fists'].includes(this.holdId);
    // Torso y cabeza acompañan la mira arriba/abajo. Con arma larga el torso
    // además gira a la derecha (hombro izquierdo adelante) para que la mano
    // izquierda alcance el guardamanos; la cabeza compensa el giro.
    const twist = twoHanded ? (this.holdId === 'smg' ? 0.3 : 0.45) * w : 0;
    if (B.Bip01_Spine1) {
      _q.setFromAxisAngle(right, pitch * 0.35 * w);
      if (twist) _q.premultiply(_qt.setFromAxisAngle(Y_AXIS, -twist));
      B.Bip01_Spine1.getWorldQuaternion(_q2);
      setWorldQuat(B.Bip01_Spine1, _q.multiply(_q2), 1);
      if (twist && B.Bip01_Head) {
        B.Bip01_Head.getWorldQuaternion(_q2);
        setWorldQuat(B.Bip01_Head, _qt.setFromAxisAngle(Y_AXIS, twist * 0.7).multiply(_q2), 1);
      }
    }
    const shR = B.Bip01_R_UpperArm.getWorldPosition(new THREE.Vector3());
    const shL = B.Bip01_L_UpperArm.getWorldPosition(new THREE.Vector3());
    const mid = shR.clone().add(shL).multiplyScalar(0.5);
    let gripR;
    let gripL;
    if (twoHanded) {
      // Culata al hombro derecho, mano izquierda en el guardamanos.
      gripR = shR.clone().addScaledVector(fwd, this.holdId === 'smg' ? 0.26 : 0.21).addScaledVector(up, -0.01).addScaledVector(right, 0.01);
      const lh = this.weaponMesh?.userData.leftHand;
      if (lh && this.tpl.grip) {
        // Mano izquierda donde la pide el modelo ("mano_izq"): origen del arma
        // (palma derecha) + el punto en el marco del arma; la muñeca queda un
        // poco por debajo y a la izquierda de la palma.
        const wq = weaponQuat(fwd, up, new THREE.Quaternion());
        const hq = wq.clone().multiply(this.tpl.grip.q.clone().invert());
        gripL = gripR.clone().add(_v.copy(this.tpl.grip.p).applyQuaternion(hq)).add(_v.copy(lh).applyQuaternion(wq));
        gripL.addScaledVector(up, -0.03).addScaledVector(right, -0.03);
      } else {
        gripL = gripR.clone().addScaledVector(fwd, this.holdId === 'smg' ? 0.2 : 0.32).addScaledVector(up, 0.02).addScaledVector(right, -0.02);
      }
    } else {
      // Pistola a dos manos, brazos extendidos al frente.
      gripR = mid.clone().addScaledVector(fwd, 0.48).addScaledVector(up, -0.03).addScaledVector(right, 0.03);
      gripL = gripR.clone().addScaledVector(right, -0.05).addScaledVector(up, -0.03).addScaledVector(fwd, -0.02);
    }
    const poleR = right.clone().multiplyScalar(0.6).addScaledVector(up, -1);
    const poleL = right.clone().multiplyScalar(-0.6).addScaledVector(up, -1);
    ik2(B.Bip01_R_UpperArm, B.Bip01_R_Forearm, B.Bip01_R_Hand, gripR, poleR, w);
    // Mano derecha: el arma apunta en `fwd` con la parte de arriba hacia `up`.
    if (this.tpl.grip) {
      const wq = weaponQuat(fwd, up, new THREE.Quaternion());
      const hq = wq.multiply(this.tpl.grip.q.clone().invert());
      setWorldQuat(B.Bip01_R_Hand, hq, w);
    }
    if (this.holdId && this.holdId !== 'machete') {
      ik2(B.Bip01_L_UpperArm, B.Bip01_L_Forearm, B.Bip01_L_Hand, gripL, poleL, w);
    }
  }

  _punchArm() {
    const B = this.bones;
    if (!B.Bip01_R_UpperArm) return;
    const t = 1 - this.punchTimer / 0.35;
    const hit = Math.sin(t * Math.PI);
    const { flat, right } = this._frame();
    const sh = B.Bip01_R_UpperArm.getWorldPosition(new THREE.Vector3());
    let target;
    if (this.holdId === 'machete') {
      // Machetazo: de arriba-atrás a adelante-abajo.
      const ang = lerp(2.3, -0.5, t);
      target = sh.clone().addScaledVector(flat, Math.cos(ang) * 0.5).add(new THREE.Vector3(0, Math.sin(ang) * 0.5, 0));
    } else {
      target = sh.clone().addScaledVector(flat, 0.6).addScaledVector(right, -0.12).add(new THREE.Vector3(0, -0.05, 0));
    }
    ik2(B.Bip01_R_UpperArm, B.Bip01_R_Forearm, B.Bip01_R_Hand, target, right.clone().add(new THREE.Vector3(0, -1, 0)), hit);
  }

  /** Manos al volante (o al manubrio de la moto sin puntos del modelo); `steer` (rad en las ruedas) gira el volante con las manos. */
  _driveArms(moto, w, steer = 0) {
    const B = this.bones;
    if (!B.Bip01_R_UpperArm) return;
    const { flat, right } = this._frame();
    const hips = (B.Bip01_Pelvis ?? this.root).getWorldPosition(new THREE.Vector3());
    const up = new THREE.Vector3(0, 1, 0);
    if (moto) {
      // Moto tipo cruiser: espalda casi recta, apenas inclinada al manubrio.
      if (B.Bip01_Spine1) {
        _q.setFromAxisAngle(right, -0.18 * w);
        B.Bip01_Spine1.getWorldQuaternion(_q2);
        setWorldQuat(B.Bip01_Spine1, _q.multiply(_q2), 1);
      }
    }
    // Manubrio de cruiser: alto, cerca del pecho y ancho.
    const reach = moto ? 0.5 : 0.42;
    const height = moto ? 0.42 : 0.32;
    const spread = moto ? 0.36 : 0.19;
    const c = hips.clone().addScaledVector(flat, reach).addScaledVector(up, height);
    // Volante: girar a la derecha sube la mano izquierda y baja la derecha
    // (en el plano del timón, casi vertical frente al pecho).
    const ang = moto ? 0 : clamp(steer * DRIVE.wheelTurn, -1.9, 1.9);
    const cs = Math.cos(ang) * spread;
    const sn = Math.sin(ang) * spread;
    const hr = _rv[0].copy(c).addScaledVector(right, cs).addScaledVector(up, -sn);
    const hl = _rv[1].copy(c).addScaledVector(right, -cs).addScaledVector(up, sn);
    ik2(B.Bip01_R_UpperArm, B.Bip01_R_Forearm, B.Bip01_R_Hand, hr, right.clone().addScaledVector(up, -1), w);
    ik2(B.Bip01_L_UpperArm, B.Bip01_L_Forearm, B.Bip01_L_Hand, hl, right.clone().negate().addScaledVector(up, -1), w);
    if (moto) {
      // Piernas abiertas a los lados del tanque.
      for (const [name, s] of [
        ['Bip01_L_Thigh', -1],
        ['Bip01_R_Thigh', 1],
      ]) {
        const b = B[name];
        if (!b) continue;
        _q.setFromAxisAngle(flat, s * 0.25 * w);
        b.getWorldQuaternion(_q2);
        setWorldQuat(b, _q.multiply(_q2), 1);
      }
    }
  }

  /**
   * Postura de moto de calle (Pulsar 135): sentado sobre el asiento, torso
   * algo inclinado hacia adelante, manos en los puños, rodillas contra el
   * tanque y pies en las estriberas; detenido, el pie izquierdo al piso.
   * `ride` (espacio del vehículo, frente en -Z): seatY, seatZ, grips[izq, der],
   * pegs[izq, der], speed. `w`: peso de la postura; `aim`: el brazo derecho
   * lo lleva la mira (disparo desde la moto); `lift` (0..1): al montarse o
   * bajarse, la pierna de afuera pasa por encima del asiento (arriba en 0,5).
   * `mside` (-1 / 1, solo montándose o bajándose): lado del que está el
   * personaje; el pie de ese lado queda apoyado en el piso y las manos toman
   * los puños antes de que la cadera pase al asiento; `plantX`: x de ese pie.
   */
  _rideMoto(ride, w, aim, lift = 0, mside = null, plantX = null) {
    const B = this.bones;
    if (!B.Bip01_Pelvis || !B.Bip01_L_Thigh) return;
    const veh = this.root.parent;
    const toW = (p, out = new THREE.Vector3()) => veh.localToWorld(out.set(p.x, p.y, p.z));
    const { flat: fwd, right, q } = this._frame();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);

    // 1. Cadera sobre el asiento (la articulación queda ~9 cm sobre el cojín).
    // En las curvas la cadera se corre un poco hacia adentro (RIDE.hipShift).
    const lean = (ride.lean ?? 0) * (1 - aim * 0.5);
    const pel = veh.worldToLocal(B.Bip01_Pelvis.getWorldPosition(new THREE.Vector3()));
    const tgt = new THREE.Vector3(clamp(-lean * RIDE.hipShift, -0.05, 0.05), ride.seatY + 0.09 * (this.scale / 0.97), ride.seatZ - 0.02);
    this.model.position.add(tgt.sub(pel).multiplyScalar(w));
    // Montándose (o bajándose), el pie de apoyo se sube a su estribera y la cadera con él.
    const mounting = mside != null;
    const bell = mounting ? Math.sin(Math.PI * clamp(lift, 0, 1)) : 0;
    const onPeg = mounting ? mountStep(lift) : 0;
    this.model.position.y += MOUNT_LEG.hipRise * onPeg * (1 - w);
    this.model.updateMatrixWorld(true);

    // 2. Torso inclinado hacia el manubrio (~29° de la cadera al cuello; más
    // agachado a alta velocidad y en caballito) y metido hacia adentro de la
    // curva; la cabeza mira al frente, hacia la salida de la curva, y se
    // endereza un poco contra la inclinación de la moto.
    const spine = B.Bip01_Spine ?? B.Bip01_Spine1;
    const neck = B.Bip01_Neck ?? B.Bip01_Head;
    if (spine && neck) {
      const tuck = this.tuck ?? 0;
      const bend = 0.5 + RIDE.tuckBend * tuck + RIDE.wheelieBend * Math.max(0, ride.wheelie ?? 0) + MOUNT_LEG.extraBend * bell;
      const s0 = spine.getWorldPosition(new THREE.Vector3());
      const cur = neck.getWorldPosition(new THREE.Vector3()).sub(s0).normalize();
      const want = up.clone().multiplyScalar(Math.cos(bend)).addScaledVector(fwd, Math.sin(bend)).addScaledVector(right, -lean * RIDE.bodyLean).normalize();
      spine.getWorldQuaternion(_q2);
      // Montándose (o bajándose), el torso va hacia el manubrio mientras pasa la pierna.
      const sw = Math.max(w, MOUNT_LEG.bodyLean * bell);
      setWorldQuat(spine, _q.setFromUnitVectors(cur, want).multiply(_q2), sw);
      if (B.Bip01_Head) {
        B.Bip01_Head.getWorldQuaternion(_q2);
        const look = clamp(lean * RIDE.headLook, -RIDE.headLookMax, RIDE.headLookMax) * w;
        _q.setFromAxisAngle(up, look).multiply(_rq[0].setFromAxisAngle(fwd, lean * RIDE.headLevel * w)).multiply(_rq[1].setFromAxisAngle(right, (0.3 + RIDE.tuckHead * tuck) * w));
        setWorldQuat(B.Bip01_Head, _q.multiply(_q2), 1);
      }
    }

    // 3. Manos en los puños: la muñeca un poco detrás y encima del centro del puño.
    // Montándose, las manos toman los puños primero (en el primer 40 %).
    const hw = mounting ? Math.max(w, Math.min(1, lift * 2.5)) : w;
    for (const [side, s, wt] of [
      ['L', -1, hw],
      ['R', 1, hw * (1 - aim)],
    ]) {
      if (wt < 0.01) continue;
      const g = ride.grips[s < 0 ? 0 : 1];
      const wrist = toW(g).addScaledVector(fwd, -0.06).addScaledVector(up, 0.03).addScaledVector(right, -s * 0.01);
      const pole = right.clone().multiplyScalar(s * 0.8).addScaledVector(up, -0.5).addScaledVector(fwd, -0.4);
      ik2(B[`Bip01_${side}_UpperArm`], B[`Bip01_${side}_Forearm`], B[`Bip01_${side}_Hand`], wrist, pole, wt);
      // Dedos hacia adelante y abajo, envolviendo el puño.
      pointBone(B[`Bip01_${side}_Hand`], fwd.clone().addScaledVector(up, -0.55).addScaledVector(right, s * 0.15).normalize(), wt);
    }

    // 4. Piernas: pies en las estriberas, rodillas contra el tanque. Detenido,
    // el pie izquierdo baja al piso junto a la moto.
    for (const [side, s] of [
      ['L', -1],
      ['R', 1],
    ]) {
      const thigh = B[`Bip01_${side}_Thigh`];
      const calf = B[`Bip01_${side}_Calf`];
      const foot = B[`Bip01_${side}_Foot`];
      if (!thigh || !calf || !foot) continue;
      const peg = ride.pegs[s < 0 ? 0 : 1];
      // Tobillo sobre la estribera (el metatarso apoya en ella).
      const ankle = toW(peg).addScaledVector(up, 0.07).addScaledVector(fwd, -0.06);
      const onPegAnkle = mounting && s === mside ? ankle.clone() : null;
      let pole = fwd.clone().addScaledVector(right, -s * 0.12).addScaledVector(up, 0.2);
      const down = s < 0 ? this.footDown : 0;
      if (down > 0.01) {
        const ground = toW({ x: peg.x - 0.2, y: 0.08, z: peg.z - 0.12 });
        ankle.lerp(ground, down);
        pole = pole.lerp(right.clone().multiplyScalar(s * 0.6).add(fwd), down);
      }
      let lw = w;
      let planted = down > 0.5;
      let swing = 0;
      if (mounting && s === mside) {
        // Pie de apoyo (del lado del personaje): del piso junto a la moto se
        // sube a su estribera mientras la otra pierna pasa, y queda en la postura de manejo.
        const plant = toW({ x: plantX ?? mside * 0.72, y: 0.08, z: ride.seatZ + 0.05 }).lerp(onPegAnkle, onPeg);
        ankle.copy(plant.lerp(ankle, w));
        pole = pole.lerp(fwd.clone().addScaledVector(right, s * 0.3), 1 - w);
        lw = Math.max(w, Math.min(1, lift * 4));
        planted = true;
      } else if (mounting) {
        // Pierna que pasa por encima (sim/boarding.js MOUNT_LEG): sale del pie
        // animado, sube de lado con la rodilla doblada hacia adelante, pasa
        // justo detrás de la nalga sobre ride.pass (la parte de atrás del sillín, delante del baúl o de
        // la caja) y baja al otro lado a la estribera; al bajarse, al revés.
        const rest = veh.worldToLocal(foot.getWorldPosition(new THREE.Vector3()));
        const fin = veh.worldToLocal(ankle.clone());
        const hip = veh.worldToLocal(thigh.getWorldPosition(new THREE.Vector3()));
        const P = mountLegPath(rest, fin, ride.pass ?? { z: ride.seatZ + 0.25, y: ride.seatY + 0.05 }, mside, lift, (this._legPath ??= {}), hip);
        ankle.copy(toW(P));
        // Rodilla: al frente al subir, al frente y arriba (algo abierta) sobre el
        // tanque al cruzar y al frente al bajar (MOUNT_LEG; de pie y al final, la de siempre).
        pole = new THREE.Vector3(P.px, P.py, P.pz).transformDirection(veh.matrixWorld);
        lw = Math.max(w, P.w);
        swing = P.knee;
      }
      if (lw < 0.01) continue;
      // (Con la bisagra de la rodilla: la pierna no da vueltas aunque suba mucho.)
      ikLeg(thigh, calf, foot, ankle, pole, lw);
      const toes = fwd.clone().addScaledVector(up, planted ? -0.15 : -0.35).normalize();
      // Pasando por encima, el pie suelto: la punta hacia atrás y un poco abajo (no clavada en el sillín).
      if (swing > 0) toes.lerp(fwd.clone().negate().addScaledVector(up, -0.3).normalize(), swing).normalize();
      pointBone(foot, toes, lw);
    }
  }

  /** Cuerpo sin fuerza al morir: brazos abiertos y rodillas algo dobladas. */
  _limp(d) {
    const B = this.bones;
    // Marco del cuerpo ya caído: `up` hacia la cabeza (por el piso), `right`
    // a su derecha (por el piso) y `flat` hacia el cielo (el pecho).
    const q = this.body.getWorldQuaternion(_qL);
    const flat = _vf.set(0, 0, -1).applyQuaternion(q);
    const right = _vr.set(1, 0, 0).applyQuaternion(q);
    const up = _vu.set(0, 1, 0).applyQuaternion(q);
    // Una de las CAIDAS, al azar en cada muerte (COMB-01: antes todos quedaban
    // con los brazos rectos en cruz y las piernas juntas).
    if (d < 0.02 || this._caida == null) this._caida = Math.floor(Math.random() * CAIDAS.length);
    const C = CAIDAS[this._caida];
    // Dirección en el marco caído: [hacia la cabeza, a la derecha, al cielo].
    const dir = (v, lado = 1) => _vd.set(0, 0, 0).addScaledVector(up, v[0]).addScaledVector(right, v[1] * lado).addScaledVector(flat, v[2]).normalize();
    for (const [side, lado] of [
      ['R', 1],
      ['L', -1],
    ]) {
      const A = side === 'R' ? C.brazoR : C.brazoL;
      if (B[`Bip01_${side}_UpperArm`]) pointBone(B[`Bip01_${side}_UpperArm`], dir(A[0], lado), d);
      if (B[`Bip01_${side}_Forearm`]) pointBone(B[`Bip01_${side}_Forearm`], dir(A[1], lado), d);
      const P = side === 'R' ? C.piernaR : C.piernaL;
      if (B[`Bip01_${side}_Thigh`]) pointBone(B[`Bip01_${side}_Thigh`], dir(P[0], lado), d);
      if (B[`Bip01_${side}_Calf`]) pointBone(B[`Bip01_${side}_Calf`], dir(P[1], lado), d);
    }
    if (B.Bip01_Head) {
      // Cabeza ladeada hacia un lado.
      _q.setFromAxisAngle(up, C.cabeza * d);
      B.Bip01_Head.getWorldQuaternion(_q2);
      setWorldQuat(B.Bip01_Head, _q.multiply(_q2), 1);
    }
  }

  /** Sombra solo de cerca: cada personaje con sombra repite su malla con esqueleto en el mapa de sombras. */
  // ------------------------------------------------------ primera persona
  /**
   * Primera persona: la cabeza (con el pelo) y lo que lleva en ella
   * (sombrero, gorra, gafas; y la ropa de FP_HIDE_SLOTS) no se dibujan para la
   * cámara, que va en los ojos, pero siguen dando sombra (con visible = false
   * la sombra quedaba sin cabeza): ver fpHide. Solo actúa al alternar o con
   * `force` (render/outfit.js, al cambiar la ropa puesta: el sombrero comprado
   * en primera persona se veía).
   */
  setFirstPerson(on, force = false) {
    on = !!on;
    if (!!this.fpOn === on && !force) return;
    this.fpOn = on;
    for (const o of this._fpHidden ?? []) fpShow(o);
    this._fpHidden = null;
    if (on) {
      const hide = [];
      this.model.traverse((o) => o.isSkinnedMesh && /head|hair/i.test(o.material?.name ?? '') && hide.push(o));
      this.bones.Bip01_Head?.traverse((o) => o.isMesh && hide.push(o));
      // (Ropa de render/outfit.js colgada de otros huesos: ver FP_HIDE_SLOTS.)
      for (const m of this._outfit?.meshes ?? []) if (FP_HIDE_SLOTS.includes(m.userData.slot)) hide.push(m);
      for (const o of hide) fpHide(o);
      this._fpHidden = hide;
    }
    // La esfera de la piel (de la pose de reposo) no alcanza a los brazos
    // estirados frente a la cámara: sin esto, mirando al frente se descartaba
    // el cuerpo entero y no se veían las manos.
    this.model.traverse((o) => o.isSkinnedMesh && (o.frustumCulled = !on));
  }

  /** Posición del hueso de la cabeza en el mundo (los ojos de la primera persona: game/cameraRig.js), o null sin esqueleto. */
  headWorld(out) {
    const h = this.bones?.Bip01_Head;
    if (!h) return null;
    h.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(h.matrixWorld);
  }

  /**
   * Primera persona: los brazos sostienen el arma (o los puños) frente a la
   * cámara, encima de lo que dejó animate (se llama después de mover la
   * cámara). `fp` es cameraRig.fp: ads 0…1, bobX/bobY y swayX/swayY (m),
   * kickBack (m), kickPitch (rad) y retract 0…1. Va en el marco de la cámara:
   * el arma no tiembla con el paso del cuerpo y, apuntando, el alza queda en
   * la línea de los ojos (la mira del centro de la pantalla).
   */
  fpArms(camera, fp) {
    const B = this.bones;
    const hand = B.Bip01_R_Hand;
    if (!B.Bip01_R_UpperArm || !B.Bip01_L_UpperArm || !hand) return;
    // Es la cámara: siempre "se ve" (animate no se salta cuadros y repone la pose base).
    this.rendered = this.frame;
    this.root.updateMatrixWorld(true);
    const armed = this.weaponMesh && this.tpl.grip;
    const id = armed ? this.holdId : 'fists';
    const P = FP_POSES[id] ?? FP_POSES.pistol;
    const q = camera.quaternion;
    const right = FPT.r.set(1, 0, 0).applyQuaternion(q);
    const up = FPT.u.set(0, 1, 0).applyQuaternion(q);
    const fwd = FPT.f.set(0, 0, -1).applyQuaternion(q);
    const r = fp.retract;
    // Suave al salir y al llegar; contra una pared no se puede apuntar.
    const a = fp.ads * fp.ads * (3 - 2 * fp.ads) * (1 - r);
    // Arma larga: el torso gira a la derecha (hombro izquierdo adelante) para
    // que la mano izquierda alcance el guardamanos (FP_TWIST).
    const twist = armed ? (FP_TWIST[id] ?? 0) : 0;
    if (twist && B.Bip01_Spine1) {
      B.Bip01_Spine1.getWorldQuaternion(FPT.q2);
      setWorldQuat(B.Bip01_Spine1, FPT.q1.setFromAxisAngle(Y_AXIS, -twist).multiply(FPT.q2), 1);
    }
    // Golpe (puño adelante) o machetazo (de arriba a abajo, cruzando).
    const t = this.punchTimer > 0 ? 1 - this.punchTimer / 0.35 : 0;
    const hit = t > 0 ? Math.sin(t * Math.PI) : 0;
    const sightY = this.weaponMesh?.userData.sightY ?? 0.1;
    let x = lerp(P.hip[0], P.ads[0], a) + fp.bobX + fp.swayX;
    // Pistola y revólver (sin ads[1]): la mira un poco bajo los ojos y el arma más adelante (FP_ADS_PISTOLA).
    const corta = P.ads[1] == null && id === 'pistol';
    let y = lerp(P.hip[1], P.ads[1] ?? -sightY - (corta ? FP_ADS_PISTOLA.baja : 0), a) + fp.bobY + fp.swayY - r * 0.05;
    let z = lerp(P.hip[2], P.ads[2] + (corta ? FP_ADS_PISTOLA.adelante : 0), a) - fp.kickBack - r * FP_RETRACT_BACK;
    // El retroceso y la pared levantan la punta; el vaivén la gira un poco.
    let tilt = fp.kickPitch + r * FP_RETRACT_TILT;
    let turn = -fp.swayX * 2.5;
    // Corriendo sin apuntar: el arma baja, se recoge y se ladea hacia adentro (los puños no).
    const run = armed && id !== 'fists' ? (fp.run ?? 0) * (1 - a) : 0;
    if (run > 0.001) {
      const larga = !['pistol', 'machete'].includes(id);
      x -= run * (larga ? 0.04 : 0.02);
      y -= run * (larga ? 0.06 : 0.045);
      z -= run * 0.04;
      tilt -= run * (larga ? 0.55 : 0.38);
      turn += run * (larga ? 0.5 : 0.3);
    }
    if (id === 'machete') {
      // La hoja va en +Y del modelo: inclinada hacia adelante, abajo a la
      // derecha. Antes subía casi vertical y cruzaba el centro de la pantalla.
      tilt += t > 0 ? lerp(1.3, -1.2, t) : lerp(FP_MACHETE.tilt.hip, FP_MACHETE.tilt.ads, a);
      turn += t > 0 ? 0 : lerp(FP_MACHETE.turn.hip, FP_MACHETE.turn.ads, a);
      x += t > 0 ? lerp(0.06, -0.16, t) : 0;
      y += t > 0 ? lerp(0.1, -0.08, t) : 0;
      z += hit * 0.12;
    } else if (id === 'fists') {
      x -= hit * 0.12;
      y += hit * 0.05;
      z += hit * 0.3;
      tilt += 0.25;
    }
    // Pantalla angosta: las manos y el arma más hacia el centro (FP_ASPECTO_REF).
    const angosta = Math.min(1, (camera.aspect || FP_ASPECTO_REF) / FP_ASPECTO_REF);
    x *= angosta;
    const cam = camera.position;
    const G = FPT.g.copy(cam).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(fwd, z);
    FPT.q1.setFromAxisAngle(right, tilt);
    FPT.q2.setFromAxisAngle(up, turn).multiply(FPT.q1);
    const dir = FPT.d.copy(fwd).applyQuaternion(FPT.q2);
    const wup = FPT.w.copy(up).applyQuaternion(FPT.q2);
    const poleR = FPT.p.copy(right).multiplyScalar(0.7).addScaledVector(up, -1);
    // Mano derecha como si empuñara (con los puños también: puño vertical, nudillos adelante).
    const wq = weaponQuat(dir, wup, FPT.wq);
    // El arma corrida dentro de la mano (FP_GRIP); animate la devuelve al salir de primera persona.
    const mg = FP_GRIP[this.weaponId];
    if (armed && mg) {
      this.weaponMount.position.copy(FPT.t.fromArray(mg).applyQuaternion(this.tpl.grip.q).add(this.tpl.grip.p));
      this._fpGrip = true;
    }
    const hq = FPT.hq.copy(wq).multiply(FPT.qi.copy(this.tpl.grip?.q ?? FPT.qi.identity()).invert());
    const H = FPT.h.copy(G);
    if (armed) H.sub(FPT.t.copy(this.tpl.grip.p).applyQuaternion(hq));
    // Dos pasadas: la segunda corrige lo que falte (escala del hueso, alcance del brazo).
    for (let i = 0; i < 2; i++) {
      ik2(B.Bip01_R_UpperArm, B.Bip01_R_Forearm, hand, H, poleR, 1);
      setWorldQuat(hand, hq, 1);
      if (i === 0) H.add(G).sub(armed ? this.weaponMount.getWorldPosition(FPT.t) : hand.getWorldPosition(FPT.t));
    }
    // Mano izquierda: en el guardamanos, apoyando la pistola o en guardia.
    const L = FPT.l;
    const lh = this.weaponMesh?.userData.leftHand;
    if (armed && id !== 'machete' && id !== 'pistol') {
      if (lh) L.copy(this.weaponMount.getWorldPosition(FPT.t)).add(FPT.t.copy(lh).applyQuaternion(wq));
      else L.copy(G).addScaledVector(dir, id === 'smg' ? 0.2 : 0.32);
      L.addScaledVector(wup, -0.03).addScaledVector(right, -0.03);
      // Fuera de alcance: más atrás por el guardamanos (FP_LEFT_SLIDE).
      const S = B.Bip01_L_UpperArm.getWorldPosition(FPT.s);
      this._fpReachL ??= 0.98 * (S.distanceTo(B.Bip01_L_Forearm.getWorldPosition(FPT.t)) + FPT.t.distanceTo(B.Bip01_L_Hand.getWorldPosition(FPT.e)));
      for (let k = 0; k < FP_LEFT_SLIDE / 0.01 && L.distanceTo(S) > this._fpReachL; k++) L.addScaledVector(dir, -0.01);
    } else if (id === 'pistol') {
      // Debajo y a la izquierda de la mano derecha (abajo apoya, arriba quedan la corredera y la mira).
      const o = FP_PISTOL_LEFT.at;
      L.copy(hand.getWorldPosition(FPT.t)).addScaledVector(right, o[0]).addScaledVector(wup, o[1]).addScaledVector(dir, o[2]);
    } else {
      const lx = (lerp(P.left[0], -P.ads[0], a) + fp.bobX + fp.swayX) * angosta;
      const ly = lerp(P.left[1], P.ads[1], a) - fp.bobY + fp.swayY;
      const lz = lerp(P.left[2], P.ads[2] + 0.04, a) - r * FP_RETRACT_BACK;
      L.copy(cam).addScaledVector(right, lx).addScaledVector(up, ly).addScaledVector(fwd, lz);
    }
    const poleL = FPT.p.copy(right).multiplyScalar(-0.7).addScaledVector(up, -1);
    ik2(B.Bip01_L_UpperArm, B.Bip01_L_Forearm, B.Bip01_L_Hand, L, poleL, 1);
    if (!armed || id === 'machete') pointBone(B.Bip01_L_Hand, FPT.t.copy(dir).addScaledVector(right, 0.25).normalize(), 1);
    // Pistola: los dedos de la izquierda envuelven la derecha por debajo, hacia
    // adelante y a la derecha (antes seguían el antebrazo hacia arriba y la
    // palma tapaba la corredera y la mira).
    else if (id === 'pistol') {
      const k = FP_PISTOL_LEFT.point;
      pointBone(B.Bip01_L_Hand, FPT.t.copy(right).multiplyScalar(k[0]).addScaledVector(wup, k[1]).addScaledVector(dir, k[2]).normalize(), 1);
    }
    // Dedos cerrados: puños, empuñadura y guardamanos.
    this._curl('R', armed ? 0.85 : FP_FIST_CURL);
    this._curl('L', !armed || id === 'machete' ? FP_FIST_CURL : 0.7);
  }

  /**
   * Cierra los dedos de una mano (`side` 'R' o 'L'): cada falange queda
   * doblada FP_DEDO_BASE + `amt` rad (× 0,8 la de la base), sin importar cómo
   * los traiga el clip (FP-03: trotando, el clip ya los doblaba y, sumando
   * encima, cada dedo pasaba del puño y quedaba abierto, como señalando). El
   * pulgar, desde la pose del clip (animPose): llamado dos veces sin animar
   * en medio, no se suma.
   */
  _curl(side, amt) {
    const B = this.bones;
    this._poseIdx ??= new Map(this.poseBones.map((b, i) => [b, i]));
    const e = (this._curlE ??= new THREE.Euler());
    for (let f = 1; f <= 4; f++) {
      for (const k of ['', '1', '2']) {
        const b = B[`Bip01_${side}_Finger${f}${k}`];
        if (!b) continue;
        // (Se conserva cuánto se abren los dedos hacia los lados: x e y.)
        e.setFromQuaternion(b.quaternion, 'XYZ');
        e.z = FP_DEDO_BASE + amt * (k === '' ? 0.8 : 1);
        b.quaternion.setFromEuler(e);
      }
    }
    const th = B[`Bip01_${side}_Finger01`];
    if (th) {
      const i = this._poseIdx.get(th);
      if (i !== undefined) th.quaternion.copy(this.animPose[i]);
      th.rotateZ(amt * 0.3);
    }
    this.bones[`Bip01_${side}_Hand`]?.updateMatrixWorld(true);
  }

  setShadow(on) {
    setRigShadow(this, on);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    this.root.removeFromParent();
    // Cada esqueleto clonado tiene su textura de huesos en la GPU: sin esto
    // cada peatón que entra y sale del barrio dejaba una textura viva.
    const skeletons = new Set();
    this.model.traverse((o) => o.isSkinnedMesh && o.skeleton && skeletons.add(o.skeleton));
    for (const s of skeletons) s.dispose();
  }
}

// ------------------------------------------------- primera persona: solo sombra
// Lo que la cámara de primera persona no debe ver sigue en el mapa de sombras:
// el pase de sombras no llama a onBeforeRender (dibuja con su propio material
// de profundidad), así que basta con que la malla, al dibujarse para la
// cámara, no escriba color ni profundidad. El material puede ser compartido
// con otra gente: se repone apenas termina (onAfterRender). Sin programas
// nuevos (colorWrite y depthWrite son estado, no cambian el shader) ni
// memoria por cuadro; las capas (layers) no sirven: la sombra mira las de la cámara.
function fpBefore(renderer, scene, camera, geometry, material, group) {
  const u = this.userData;
  u.fpPrev[0].call(this, renderer, scene, camera, geometry, material, group);
  u.fpCW = material.colorWrite;
  u.fpDW = material.depthWrite;
  material.colorWrite = false;
  material.depthWrite = false;
}
function fpAfter(renderer, scene, camera, geometry, material, group) {
  const u = this.userData;
  material.colorWrite = u.fpCW;
  material.depthWrite = u.fpDW;
  u.fpPrev[1].call(this, renderer, scene, camera, geometry, material, group);
}
/** La malla `o` deja de verse para la cámara (sigue dando sombra). */
export function fpHide(o) {
  if (o.onBeforeRender === fpBefore) return;
  o.userData.fpPrev = [o.onBeforeRender, o.onAfterRender];
  o.onBeforeRender = fpBefore;
  o.onAfterRender = fpAfter;
}
/** La malla `o` vuelve a verse. */
export function fpShow(o) {
  if (o.onBeforeRender !== fpBefore) return;
  o.onBeforeRender = o.userData.fpPrev[0];
  o.onAfterRender = o.userData.fpPrev[1];
  o.userData.fpPrev = null;
}
/** ¿La malla `o` está oculta para la cámara de primera persona? */
export function fpHidden(o) {
  return o.onBeforeRender === fpBefore;
}

// ------------------------------------------------------------------ costo por personaje
/** Callback vacío de los cuaterniones de los huesos (sin sincronizar Euler). */
function sinEuler() {}

/** Cada cuántos cuadros se anima a `dist` metros según una tabla de ANIM_LOD. */
function lodEvery(tabla, dist) {
  for (let i = 0; i < tabla.length; i++) if (dist <= tabla[i][0]) return tabla[i][1];
  return tabla[tabla.length - 1][1];
}

/** ¿Mismos huesos y mismas inversas? (entonces dos mallas pueden compartir esqueleto). */
function sameSkeleton(a, b) {
  if (a.bones.length !== b.bones.length) return false;
  for (let i = 0; i < a.bones.length; i++) if (a.bones[i] !== b.bones[i] || !a.boneInverses[i].equals(b.boneInverses[i])) return false;
  return true;
}

/** Las mallas con piel de `model` que usan los mismos huesos quedan con un solo esqueleto. */
export function shareSkeleton(model) {
  const kept = [];
  model.traverse((o) => {
    if (!o.isSkinnedMesh || !o.skeleton) return;
    const same = kept.find((s) => s === o.skeleton || sameSkeleton(s, o.skeleton));
    if (!same) kept.push(o.skeleton);
    else if (same !== o.skeleton) {
      o.skeleton.dispose(); // (aún sin textura en la GPU: no se ha dibujado)
      o.skeleton = same;
    }
  });
  return kept.length;
}

/** Nodos cuyo hijo nuevo obliga a recalcular las matrices del personaje congelado. */
function markOnChild(rig, node) {
  node.addEventListener('childadded', rig._onChild);
}

/**
 * Personaje quieto: si desde el último cuadro no cambió la pose (animate no
 * la recalculó, ver ANIM_LOD) ni se movió la raíz (de a pie, en la escena),
 * three no recorre su subárbol al dibujar (render/staticScene.js
 * skipWhenStill) y su esqueleto no recalcula ni sube la textura de huesos:
 * las matrices del cuadro anterior siguen siendo las correctas. Un hijo nuevo
 * (accesorio, arma, escoba) o un cambio de pose lo descongelan.
 */
function freezeWhenStill(rig) {
  const root = rig.root;
  const last = { x: NaN, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 0, s: 0, parent: null };
  rig._poseDirty = true;
  rig._frozen = false;
  rig._onChild = () => (rig._poseDirty = true);
  markOnChild(rig, root);
  markOnChild(rig, rig.body);
  rig.model.traverse((o) => markOnChild(rig, o));
  skipWhenStill(root, () => {
    const p = root.position;
    const q = root.quaternion;
    const still = !rig._poseDirty && root.parent !== null && root.parent.isScene === true && root.parent === last.parent && p.x === last.x && p.y === last.y && p.z === last.z && q.x === last.qx && q.y === last.qy && q.z === last.qz && q.w === last.qw && root.scale.x === last.s;
    if (!still) {
      rig._poseDirty = false;
      last.x = p.x;
      last.y = p.y;
      last.z = p.z;
      last.qx = q.x;
      last.qy = q.y;
      last.qz = q.z;
      last.qw = q.w;
      last.s = root.scale.x;
      last.parent = root.parent;
    }
    rig._frozen = still;
    return still;
  });
  const skeletons = new Set();
  rig.model.traverse((o) => o.isSkinnedMesh && o.skeleton && skeletons.add(o.skeleton));
  for (const s of skeletons) {
    const base = s.update;
    s.update = function () {
      if (!rig._frozen) base.call(this);
    };
  }
}

/** Activa/desactiva castShadow de todas las mallas del personaje (solo si cambia). */
export function setRigShadow(rig, on) {
  if (rig._shadowOn === on) return;
  rig._shadowOn = on;
  rig._shadowMeshes ??= [];
  if (!rig._shadowMeshes.length) rig.root.traverse((o) => o.isMesh && rig._shadowMeshes.push(o));
  for (const m of rig._shadowMeshes) m.castShadow = on;
}

// ------------------------------------------------------------------ fábrica
/**
 * `new CharacterRig(look)` devuelve un SkinnedRig (Rocketbox) si el avatar y
 * las animaciones están cargados; si no, el ProceduralRig de respaldo.
 */
export class CharacterRig {
  constructor(look) {
    const id = look.avatar ?? (look.outfit === 'player' ? 'jugador' : null);
    const tpl = id ? getTemplate(id) : null;
    if (tpl && tplClip(tpl, 'idle') && tplClip(tpl, 'walk')) {
      const rig = new SkinnedRig(look, tpl);
      if (look.pinta) applyOutfit(rig, look.pinta);
      return rig;
    }
    return new ProceduralRig(look);
  }
}
