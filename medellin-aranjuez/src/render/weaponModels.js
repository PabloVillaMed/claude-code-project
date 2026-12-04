// Modelos 3D de las armas (ver scripts/assets/armas.mjs y ASSETS-CREDITS.md).
// Los GLB vienen normalizados: metros a escala real, cañón hacia -Z, arriba
// +Y, origen en la empuñadura (donde la mano derecha agarra), un nodo vacío
// "boca" en la boca del cañón y "mano_izq" donde apoya la mano izquierda.
//
// `weaponModel(id)` devuelve un clon listo para colgar del soporte del arma
// (mismo marco: cañón -Z, origen en la empuñadura) con
//   userData.muzzle   → Object3D en la boca del cañón (fogonazo y disparos);
//   userData.leftHand → Vector3 local de la mano izquierda (o null);
//   userData.sightY   → altura (m) de la mira sobre la empuñadura (primera persona).
// Si el GLB no está (o falló), usa el arma procedural de siempre.

import * as THREE from 'three';
import { assets } from './assets.js';
import { registerAssets } from './assetManifest.js';
import { buildWeaponMesh } from './proceduralRig.js';

export const WEAPON_MODELS = ['machete', 'pistol', 'smg', 'shotgun', 'rifle', 'navaja', 'revolver'];

/** Íconos laterales del HUD (silueta clara sobre transparente, 256×96). */
export const WEAPON_ICONS = Object.fromEntries(['fists', ...WEAPON_MODELS].map((id) => [id, `models/armas/iconos/${id}.png`]));

registerAssets(WEAPON_MODELS.map((id) => ({ key: `armas/${id}`, type: 'gltf', url: `models/armas/${id}.glb` })));

/**
 * Tope del factor metálico de los materiales de las armas (los GLB traen 1).
 * Un metal puro no recibe luz difusa: solo refleja el entorno, y de noche el
 * entorno es casi negro (environmentIntensity 0,2), así que las armas salían
 * como siluetas negras planas, sobre todo en calidad Baja (sin el brillo de
 * los faroles). Con el tope la luz del cielo y de los faroles las sombrea y
 * de día conservan el reflejo. 1 = como venían.
 */
export const WEAPON_METALNESS_MAX = 0.45;

/**
 * Relleno de noche: el color de la textura de cada arma se suma como emisión,
 * escalado para que de noche del todo agregue en promedio este brillo (lineal;
 * escala con env.night, de día nada). Las armas son casi negras y de noche,
 * sin el brillo de los faroles (calidad Baja: sin luces de farol), no tenían
 * ni forma. Cada material se escala con el promedio de su textura (la de la
 * subametralladora es diez veces más oscura que la de la pistola), hasta
 * WEAPON_NIGHT_FILL_MAX veces. Solo cambia un uniforme: no recompila nada.
 */
export const WEAPON_NIGHT_GLOW = 0.0175;
export const WEAPON_NIGHT_FILL_MAX = 3;

const prepared = new Set();
/** Materiales con relleno de noche (compartidos por todos los clones): material → factor. */
const fillMats = new Map();
let nightNow = 0;

/** Relleno de noche de las armas según `night` (0 de día … 1 de noche: Environment.night). */
export function setWeaponNightFill(night) {
  const n = Math.min(1, Math.max(0, night || 0));
  if (Math.abs(n - nightNow) < 0.01) return;
  nightNow = n;
  for (const [m, k] of fillMats) m.emissiveIntensity = k * n;
}

/** Brillo promedio (luminancia lineal) de una textura, o null si no se puede leer. */
function meanLuminance(tex) {
  const img = tex?.image;
  if (!img || typeof OffscreenCanvas === 'undefined') return null;
  try {
    const c = new OffscreenCanvas(16, 16).getContext('2d');
    c.drawImage(img, 0, 0, 16, 16);
    const d = c.getImageData(0, 0, 16, 16).data;
    const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]);
    return s / 256;
  } catch {
    return null;
  }
}

/** Ajustes de una sola vez sobre la escena cargada (compartida por los clones). */
function prepare(id, scene) {
  if (prepared.has(id)) return;
  prepared.add(id);
  scene.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = false;
    const m = o.material;
    if (!m) return;
    m.envMapIntensity = 0.9;
    if (m.metalness > WEAPON_METALNESS_MAX) m.metalness = WEAPON_METALNESS_MAX;
    // Relleno de noche (setWeaponNightFill): la textura de color como emisión.
    if (m.map && !m.emissiveMap && m.emissive && !fillMats.has(m)) {
      const k = Math.min(WEAPON_NIGHT_FILL_MAX, WEAPON_NIGHT_GLOW / Math.max(1e-3, meanLuminance(m.map) ?? 0.05));
      m.emissiveMap = m.map;
      m.emissive.setRGB(1, 1, 1);
      m.emissiveIntensity = k * nightNow;
      fillMats.set(m, k);
    }
  });
}

/** ¿Está cargado el modelo real de esta arma? */
export function hasWeaponModel(id) {
  return assets.has(`armas/${id}`);
}

/** Clon del modelo real del arma, o el procedural si no hay GLB. Null para puños. */
export function weaponModel(id) {
  if (!id || id === 'fists') return null;
  const gltf = assets.gltf(`armas/${id}`);
  if (!gltf) return proceduralWeapon(id);
  prepare(id, gltf.scene);
  const g = gltf.scene.clone(true);
  g.name = `arma_${id}`;
  const boca = g.getObjectByName('boca');
  const izq = g.getObjectByName('mano_izq');
  g.userData.muzzle = boca ?? g;
  g.userData.leftHand = izq ? izq.getWorldPosition(new THREE.Vector3()) : null; // g está en el origen
  g.userData.real = true;
  g.userData.sightY = sightHeight(g);
  return g;
}

/** Arma procedural en el marco del soporte (cañón -Z, origen en la empuñadura). */
function proceduralWeapon(id) {
  const m = buildWeaponMesh(id);
  m.rotation.set(0, 0, 0);
  m.position.set(0, -0.04, 0.02);
  const g = new THREE.Group();
  g.add(m);
  g.userData.muzzle = m.userData.muzzle;
  g.userData.leftHand = null;
  g.userData.real = false;
  g.userData.sightY = sightHeight(g);
  return g;
}

/**
 * Altura de la línea de mira sobre la empuñadura (origen), en el marco del
 * arma: lo más alto del modelo, un poco por debajo (el alza no es el borde).
 * Apuntando en primera persona el arma sube hasta que esa línea pasa por los ojos.
 */
function sightHeight(g) {
  const b = new THREE.Box3().setFromObject(g);
  return b.isEmpty() ? 0.1 : Math.max(0.03, b.max.y - 0.012);
}
