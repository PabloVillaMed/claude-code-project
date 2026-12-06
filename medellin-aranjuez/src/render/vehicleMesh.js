// Vehículos: taxi amarillo, sedán, camioneta, patrulla de la Policía, buseta
// de barrio y moto. Usa modelos glTF externos (CC BY 4.0, ver
// ASSETS-CREDITS.md y scripts/assets/vehiculos.mjs) con materiales PBR
// propios (conservando las texturas del autor); si un modelo no cargó,
// construye la versión procedural (perfiles extruidos).

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { textTexture } from './textures.js';
import { registerAssets } from './assetManifest.js';
import { assets } from './assets.js';
import { vehicleSpec } from '../sim/vehiclePhysics.js';
import { VEHICLE_VARIANTS, BOX_COLORS } from '../sim/vehicleVariants.js';
import { EMPRESAS } from '../sim/rutasBus.js';
import { deckAt, groundHeight, terrainHeight } from '../sim/terrain.js';
import { DoorRig, PUERTA, doorKit, doorMaterials } from './carDoors.js';

// ------------------------------------------- moto de la Policía (ajustables)
// Como las Honda XRE 300 de la Policía Metropolitana del Valle de Aburrá:
// blanca, con paneles verde fluorescente y verde oscuro, letrero POLICÍA en
// las maletas y el baúl, y luces roja y azul que destellan con la sirena.
/** Blanco de la carrocería (lo que en la moto civil es la pintura). */
export const POLICE_MOTO_WHITE = 0xf4f4f4;
/** Verde fluorescente (reflectivo) de los paneles. */
export const POLICE_MOTO_LIME = 0xb6f000;
/** Verde oscuro institucional (letras y franjas). */
export const POLICE_MOTO_GREEN = 0x0b5a33;
/** Lado (m) de cada luz de la sirena: un par junto a la farola y otro sobre el baúl. */
export const POLICE_MOTO_LENS = 0.075;
/** Brillo de una luz de la sirena encendida (la patrulla usa 6). */
export const POLICE_MOTO_FLASH = 7;

// Las vías se dibujan un poco por encima del terreno (cityRenderer: `lift` de
// _roads) y los andenes justo a la altura del sardinel (groundHeight). Las
// llantas se apoyan en lo que se ve: debe coincidir con ese `lift`.
export const ROAD_LIFT = 0.03;

/**
 * Altura de la superficie dibujada (asfalto o andén) en (x, z); con `y` (la
 * altura del vehículo) también el tablero del viaducto, que es asfalto.
 */
export function surfaceHeight(x, z, y = null) {
  const g = groundHeight(x, z, y);
  const sobre = g - terrainHeight(x, z);
  if (sobre > 0.3 && y !== null && deckAt(x, z, 0)) return g + ROAD_LIFT;
  return sobre > 0.05 ? g : g + ROAD_LIFT;
}

const PAINTS = [0xc0c4c8, 0xf2f2f2, 0x9b1c1c, 0x111316, 0x1e3a6b, 0x4a4f55, 0x6b8f71, 0xb87333];

const cache = new Map();
const sharedSet = new Set(); // lo compartido entre vehículos: nunca se libera
function shared(key, make) {
  if (!cache.has(key)) {
    const v = make();
    cache.set(key, v);
    registerShared(v); // también lo que traiga adentro (listas de {geometry, material})
    sharedSet.add(v);
  }
  return cache.get(key);
}

/**
 * Libera un material propio de un vehículo (pintura con faros, calcomanías,
 * letreros…). Sin esto cada carro que sale del barrio dejaba sus materiales
 * vivos en el renderizador: con el tráfico entrando y saliendo se acumulaban
 * por miles y el juego se ponía a tironear a los pocos minutos.
 */
function releaseMaterial(m) {
  for (const mm of Array.isArray(m) ? m : [m]) {
    if (!mm || sharedSet.has(mm)) continue;
    // Texturas propias (letreros pintados para este carro) también.
    for (const k of ['map', 'emissiveMap']) {
      const t = mm[k];
      if (t && !sharedSet.has(t)) t.dispose();
    }
    mm.dispose();
  }
}

/** Marca como compartido todo lo de una plantilla (geometrías, materiales y texturas del modelo). */
function registerShared(obj, depth = 0) {
  if (!obj || depth > 4 || typeof obj !== 'object' || sharedSet.has(obj)) return;
  if (obj.isBufferGeometry || obj.isTexture) {
    sharedSet.add(obj);
    return;
  }
  if (obj.isMaterial) {
    sharedSet.add(obj);
    for (const k of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap']) if (obj[k]) sharedSet.add(obj[k]);
    return;
  }
  if (obj.isObject3D) {
    obj.traverse((o) => {
      if (o.geometry) registerShared(o.geometry, depth + 1);
      if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) registerShared(m, depth + 1);
    });
    return;
  }
  for (const v of Array.isArray(obj) ? obj : Object.values(obj)) if (v && typeof v === 'object') registerShared(v, depth + 1);
}

const paint = (color) =>
  shared(`paint${color}`, () => new THREE.MeshPhysicalMaterial({ color, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 }));
const glassMat = () => shared('glass', () => new THREE.MeshPhysicalMaterial({ color: 0x0e1418, metalness: 0.1, roughness: 0.04, clearcoat: 1, transparent: true, opacity: 0.88 }));
const tireMat = () => shared('tire', () => new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 }));
const rimMat = () => shared('rim', () => new THREE.MeshStandardMaterial({ color: 0xb8bcc0, metalness: 0.9, roughness: 0.25 }));
const blackMat = () => shared('trim', () => new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.6 }));
const chromeMat = () => shared('chrome', () => new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 1, roughness: 0.12 }));

// ======================================================= modelos glTF externos
registerAssets(
  [...new Set(Object.values(VEHICLE_VARIANTS).map((v) => v.model))].map((m) => ({ key: `vehiculos/${m}`, type: 'gltf', url: `models/vehiculos/${m}.glb` })),
);

/**
 * Modelo de cada tipo. `hBlend` mezcla (en escala logarítmica) la altura que
 * resulta de conservar las proporciones del modelo (0) con la altura física
 * de VEHICLE_TYPES (1). `uniform` escala igual en los tres ejes (moto).
 * `seat`: puesto del conductor relativo al modelo ya escalado (x en fracción
 * del ancho, z en fracción del largo desde el centro, y = techo - drop).
 */
const MODEL_CFG = {
  taxi: { model: 'hatchback', hBlend: 0.3, seat: { x: -0.2, z: 0.02, drop: 1.1 } },
  sedan: { model: 'sedan', hBlend: 0.3, seat: { x: -0.21, z: 0.03, drop: 1.12 } },
  // Patrulla: camioneta tipo Renault Duster, como las de la Policía Nacional.
  policia: { model: 'suv', hBlend: 0.3, seat: { x: -0.21, z: 0.0, drop: 1.18 } },
  camioneta: { model: 'suv', hBlend: 0.3, seat: { x: -0.21, z: 0.0, drop: 1.18 } },
  buseta: { model: 'buseta', hBlend: 0.5, seat: { x: -0.24, z: -0.39, drop: 1.75 } },
  // Buses de ruta (assets-src/vehiculos/buses.py): `letrero` = altura (m) del
  // centro de la caja del letrero de ruta y `rotulo` = dónde va el nombre de la
  // empresa en la franja blanca sobre las ventanas ({y, z, largo, alto}; en el
  // remolque, zRemolque desde la tornamesa); el Metroplús trae su remolque.
  bus_urbano: { model: 'bus_urbano', hBlend: 0.5, seat: { x: -0.3, z: -0.385, drop: 1.69 }, letrero: 2.765, rotulo: { y: 2.73, z: 0.6, largo: 2.6, alto: 0.34 } },
  metroplus: { model: 'metroplus', hBlend: 0.5, seat: { x: -0.3, z: -0.394, drop: 2.04 }, letrero: 2.84, rotulo: { y: 2.875, z: 0.3, zRemolque: 3.4, largo: 2.6, alto: 0.3 }, remolque: true },
  // Moto: el faro y el stop se añaden como mallas (medidas ya escaladas).
  moto: { model: 'moto', uniform: true, seatAbs: { x: 0, y: 0.26, z: 0.2 }, headY: 0.9, headZ: 0.24, tailY: 0.72, tailZ: 0.08 },
  // Variantes (ver sim/vehicleVariants.js).
  taxi_pequeno: { model: 'hatch_pequeno', hBlend: 0.3, seat: { x: -0.2, z: 0.02, drop: 1.05 } },
  taxi_sedan: { model: 'sedan_compacto', hBlend: 0.3, seat: { x: -0.21, z: 0.04, drop: 1.24 } },
  sedan_compacto: { model: 'sedan_compacto', hBlend: 0.3, seat: { x: -0.21, z: 0.04, drop: 1.24 } },
  hatch_pequeno: { model: 'hatch_pequeno', hBlend: 0.3, seat: { x: -0.2, z: 0.02, drop: 1.05 } },
  hatch_compacto: { model: 'hatch_compacto', hBlend: 0.3, seat: { x: -0.2, z: 0.04, drop: 1.05 } },
  clasico: { model: 'clasico', hBlend: 0.4, seat: { x: -0.2, z: -0.08, drop: 1.32 } },
  suv_compacta: { model: 'suv_compacta', hBlend: 0.3, seat: { x: -0.21, z: 0.02, drop: 0.98 } },
  suv_mediana: { model: 'suv_mediana', hBlend: 0.3, seat: { x: -0.21, z: 0.0, drop: 1.08 } },
  // De trabajo: el platón, la minivan (se va sentado sobre el eje de adelante)
  // y el camión (cabina alta adelante; el techo del modelo es el del furgón).
  platon: { model: 'platon', hBlend: 0.3, seat: { x: -0.21, z: -0.1, drop: 1.12 } },
  van: { model: 'van', hBlend: 0.3, seat: { x: -0.24, z: -0.28, drop: 0.98 } },
  camion: { model: 'camion', hBlend: 0.3, seat: { x: -0.22, z: -0.33, drop: 1.25 } },
  hatch_moderno: { model: 'hatch_moderno', hBlend: 0.3, seat: { x: -0.2, z: 0.03, drop: 1.08 } },
  sedan_moderno: { model: 'sedan_moderno', hBlend: 0.3, seat: { x: -0.21, z: 0.03, drop: 1.06 } },
  // Motos nuevas: puesto (z), faro y stop medidos en el modelo ya escalado.
  moto_urbana: { model: 'moto_urbana', uniform: true, seatAbs: { x: 0, y: 0.26, z: 0.18 }, headY: 0.86, headZ: 0.4, tailY: 0.82, tailZ: 0.07 },
  moto_xr: { model: 'moto_xr', uniform: true, seatAbs: { x: 0, y: 0.3, z: 0.1 }, headY: 0.98, headZ: 0.16, tailY: 0.92, tailZ: 0.04 },
  domicilio: { model: 'moto', uniform: true, seatAbs: { x: 0, y: 0.26, z: 0.2 }, headY: 0.9, headZ: 0.24, tailY: 0.72, tailZ: 0.08 },
  moto_2t: { model: 'moto_2t', uniform: true, seatAbs: { x: 0, y: 0.26, z: 0.16 }, headY: 0.92, headZ: 0.22, tailY: 0.74, tailZ: 0.1 },
  moto_enduro: { model: 'moto_enduro', uniform: true, seatAbs: { x: 0, y: 0.3, z: 0.12 }, headY: 1.0, headZ: 0.2, tailY: 0.8, tailZ: 0.1 },
  // `flip`: el GLB quedó con el frente en +Z (parabrisas, manubrio y la rueda
  // de 21" atrás; maletas adelante): scripts/assets/vehiculos.mjs convirtió
  // 'akttt' sin rotY y nombró las ruedas por posición. La plantilla lo gira
  // 180° y toma como delantera la rueda que queda en -Z. Si se regenera el GLB
  // con rotY: Math.PI, quitar `flip` (la prueba veh-frente lo avisa).
  moto_tt: { model: 'moto_tt', uniform: true, flip: true, seatAbs: { x: 0, y: 0.3, z: 0.1 }, headY: 0.98, headZ: 0.2, tailY: 0.82, tailZ: 0.04 },
  // Scooter: también quedó al revés (escudo, manubrio y espejos en +Z, el
  // sillín y la cola en -Z): `flip` como la TT. El puño está un poco más alto
  // que el sillín (gripTop) y los pies van en el piso (feet), no en estriberas.
  scooter: { model: 'scooter', uniform: true, flip: true, seatAbs: { x: 0, y: 0.24, z: 0.22 }, gripTop: 0.26, feet: { x: 0.14, y: 0.31, z: -0.1 }, headY: 0.7, headZ: 0.19, tailY: 0.74, tailZ: 0.06 },
};
// Moto de la Policía: la doble propósito (como la Honda XRE 300 de la
// Policía Metropolitana) con la pintura y las luces institucionales.
MODEL_CFG.policia_moto = { ...MODEL_CFG.moto_tt, police: true };

/** Configuración del modelo de una variante (o la del tipo). */
const cfgOf = (type, variant) => (variant && MODEL_CFG[variant]) || MODEL_CFG[type];

// Materiales PBR compartidos por clave de material del modelo normalizado.
const MODEL_MATS = {
  vidrio: () => shared('m-vidrio', () => new THREE.MeshPhysicalMaterial({ color: 0x0b1115, metalness: 0.2, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03, transparent: true, opacity: 0.82, envMapIntensity: 1.4 })),
  negro: () => shared('m-negro', () => new THREE.MeshStandardMaterial({ color: 0x111213, roughness: 0.55, metalness: 0.1 })),
  plastico: () => shared('m-plastico', () => new THREE.MeshStandardMaterial({ color: 0x232426, roughness: 0.75 })),
  gris: () => shared('m-gris', () => new THREE.MeshStandardMaterial({ color: 0x3b3e42, roughness: 0.45, metalness: 0.5 })),
  cromo: () => chromeMat(),
  placa: () => shared('m-placa', () => new THREE.MeshStandardMaterial({ color: 0xe8d44a, roughness: 0.5 })),
  direccional: () => shared('m-direccional', () => new THREE.MeshStandardMaterial({ color: 0xd07010, emissive: 0xff8a1a, emissiveIntensity: 0.15, roughness: 0.25 })),
  caucho: () => shared('m-caucho', () => new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.92 })),
  rin: () => shared('m-rin', () => new THREE.MeshStandardMaterial({ color: 0xaeb2b6, metalness: 0.95, roughness: 0.22 })),
};

/**
 * Material compartido de una clave con la textura del modelo (si la trae):
 * mismo acabado PBR, color base blanco para que se vea la textura.
 */
function withMaps(base, src, key) {
  if (!src?.map) return base;
  return shared(`${key}-${src.map.uuid}`, () => {
    const m = base.clone();
    m.color.set(0xffffff);
    m.map = src.map;
    m.normalMap = src.normalMap ?? null;
    return m;
  });
}

/** Pintura con la textura del modelo (líneas de latas, sombreado). */
function paintFor(color, src) {
  if (!src?.map) return paint(color);
  return shared(`paint${color}-${src.map.uuid}`, () => {
    const m = paint(color).clone();
    m.map = src.map;
    m.normalMap = src.normalMap ?? null;
    return m;
  });
}

/** Faros/stops de una instancia: toman la textura del modelo (también como brillo). */
function lampMaps(lamp, src) {
  if (!src?.map || lamp.map) return;
  lamp.map = src.map;
  lamp.emissiveMap = src.map;
  lamp.color.set(0xffffff);
}

const headMat = () => new THREE.MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xfff1d0, emissiveIntensity: 0.2, roughness: 0.1, metalness: 0.2 });
const tailMat = () => new THREE.MeshStandardMaterial({ color: 0x6a0000, emissive: 0xff1a1a, emissiveIntensity: 0.3, roughness: 0.3 });

/** Material de calcomanía (se pinta encima de la carrocería sin z-fighting). */
function decalMat(opts) {
  return new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, ...opts });
}

/** Nombre de la empresa en el costado del bus: cursiva gruesa con contorno (como se pintan en Medellín). */
function rotuloTexture(text, color, borde) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 160;
  const ctx = c.getContext('2d');
  let size = 110;
  ctx.font = `italic bold ${size}px Georgia, "Times New Roman", serif`;
  while (ctx.measureText(text).width > 960 && size > 40) {
    size -= 4;
    ctx.font = `italic bold ${size}px Georgia, "Times New Roman", serif`;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 12;
  ctx.strokeStyle = borde;
  ctx.strokeText(text, 512, 84);
  ctx.fillStyle = color;
  ctx.fillText(text, 512, 84);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Texto sobre fondo transparente para calcomanías (POLICÍA, etc.). */
function labelTexture(text, color, { w = 512, h = 128, font = 'bold 92px Arial, sans-serif' } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font;
  ctx.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Franja de cuadros negros y blancos del taxi. */
function checkerTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 16;
  const ctx = c.getContext('2d');
  for (let i = 0; i < 32; i++) {
    ctx.fillStyle = i % 2 ? '#111' : '#f4f4f4';
    ctx.fillRect(i * 8, 0, 8, 8);
    ctx.fillStyle = i % 2 ? '#f4f4f4' : '#111';
    ctx.fillRect(i * 8, 8, 8, 8);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  return t;
}

const _ray = new THREE.Raycaster();
const _v = new THREE.Vector3();
/** Primer impacto de un rayo contra las mallas de `root` (espacio mundo). */
export function hit(root, origin, dir) {
  _ray.set(origin, dir);
  _ray.far = 50;
  const h = _ray.intersectObject(root, true);
  return h.length ? h[0] : null;
}

/** Rayo contra la carrocería de una plantilla, para medir su puerta (render/carDoors.js): {point, glass}. */
const doorRay = (tpl) => (origin, dir) => {
  const h = hit(tpl.body, origin, dir);
  if (!h) return null;
  const m = h.object.material;
  return { point: h.point, glass: m === MODEL_MATS.vidrio() || (m.transparent && m.opacity < 0.9) };
};
/** Lo de la puerta (geometrías y materiales) es de la plantilla: nunca se libera con el carro. */
function registerDoorKit(kit) {
  registerShared(kit);
  for (const m of doorMaterials()) registerShared(m);
}

/**
 * Copia liviana de `root` para una tanda de rayos que viven en el plano
 * x = 0 del mundo (el barrido del techo de cada plantilla, cientos de rayos):
 * las mismas mallas en el mismo orden, con sus matrices, materiales, capas y
 * volúmenes envolventes, pero solo con los triángulos que tocan ese plano (con
 * holgura) y en su orden. three hace las mismas cuentas sobre los mismos
 * triángulos y da el mismo primer impacto que contra el modelo entero; los que
 * se dejan por fuera no los puede tocar ningún rayo del plano. Si algo no se
 * puede copiar así (huesos, morphs, líneas…), devuelve `root` tal cual.
 */
export function midPlaneProxy(root, margin = 1e-3) {
  const proxy = new THREE.Group();
  const p = new THREE.Vector3();
  let ok = true;
  root.traverse((o) => {
    if (!ok || o.raycast === THREE.Object3D.prototype.raycast) return;
    const g = o.geometry;
    const det = o.matrixWorld.determinant();
    if (o.constructor !== THREE.Mesh || !g?.attributes.position || g.morphAttributes.position || !Number.isFinite(det) || det === 0) {
      ok = false;
      return;
    }
    if (o.material === undefined) return; // three tampoco la prueba
    const pos = g.attributes.position;
    const idx = g.index;
    const n = idx ? idx.count : pos.count;
    // x de mundo de cada vértice, una vez.
    const wx = new Float64Array(pos.count);
    for (let i = 0; i < pos.count; i++) wx[i] = p.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).x;
    const xOf = (v) => (v >= 0 && v < pos.count ? wx[v] : NaN);
    const keep = [];
    const groups = [];
    // Mismos rangos que Mesh._computeIntersections (por grupo si hay varios materiales).
    const range = (start, end, materialIndex) => {
      if ((end - start) % 3 !== 0 && end > start) ok = false;
      const k0 = keep.length;
      for (let j = start; j < end; j += 3) {
        const a = idx ? idx.getX(j) : j;
        const b = idx ? idx.getX(j + 1) : j + 1;
        const c = idx ? idx.getX(j + 2) : j + 2;
        const xa = xOf(a);
        const xb = xOf(b);
        const xc = xOf(c);
        // Con NaN se conserva (que decida three).
        if (!(Math.min(xa, xb, xc) > margin || Math.max(xa, xb, xc) < -margin)) keep.push(a, b, c);
      }
      if (materialIndex !== undefined) groups.push([k0, keep.length - k0, materialIndex]);
    };
    const dr = g.drawRange;
    if (Array.isArray(o.material)) for (const gr of g.groups) range(Math.max(gr.start, dr.start), Math.min(n, Math.min(gr.start + gr.count, dr.start + dr.count)), gr.materialIndex);
    else range(Math.max(0, dr.start), Math.min(n, dr.start + dr.count));
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', pos);
    pg.setIndex(new THREE.BufferAttribute(Uint32Array.from(keep), 1));
    for (const [s, c, mi] of groups) pg.addGroup(s, c, mi);
    if (g.boundingSphere === null) g.computeBoundingSphere();
    pg.boundingSphere = g.boundingSphere;
    pg.boundingBox = g.boundingBox;
    const m = new THREE.Mesh(pg, o.material);
    m.matrixAutoUpdate = false;
    m.matrixWorldAutoUpdate = false;
    m.matrixWorld.copy(o.matrixWorld);
    m.layers.mask = o.layers.mask;
    proxy.add(m);
  });
  return ok ? proxy : root;
}

/**
 * Por dónde pasa la pierna al montarse en la moto (ajustable): sobre la parte
 * de atrás del sillín, por detrás de la nalga: `back` m detrás del punto del asiento, pero `wallGap`
 * m delante de lo primero que sobresalga más de `wallH` m del sillín (baúl,
 * parrilla alta, caja de domicilios) y nunca a menos de `min` m. Se mide lo
 * más alto de la moto en una franja de ±halfW m del eje alrededor de ese z
 * (de `before` m antes a `after` m después: el largo del pie).
 */
export const MOTO_PASS = { back: 0.25, min: 0.12, wallH: 0.12, wallGap: 0.14, halfW: 0.2, before: 0.12, after: 0.1 };

/** Paso de la pierna (MOTO_PASS) con el perfil `top(z)` (lo más alto de la moto en el eje, o -Infinity) y el inicio del obstáculo `wallZ`. */
function motoPass(seatZ, seatY, top, wallZ = Infinity) {
  const P = MOTO_PASS;
  const z = Math.max(seatZ + P.min, Math.min(seatZ + P.back, wallZ - P.wallGap));
  let y = seatY;
  for (let q = z - P.before; q <= z + P.after + 1e-6; q += 0.02) y = Math.max(y, top(q));
  return { z, y };
}

/**
 * Puntos de manejo de la moto medidos en el modelo ya escalado (espacio del
 * vehículo, frente en -Z): superficie del asiento, puños del manubrio (los
 * extremos del manubrio, por debajo de los espejos), estriberas del piloto y
 * por dónde pasa la pierna al montarse (`pass`: {z, y} del punto más alto de
 * la moto que debe librar el pie). El personaje (characterRig) pone ahí
 * cadera, manos y pies.
 */
function motoRidePoints(body, seat, box, cfg = {}) {
  const h = hit(body, _v.set(0, box.max.y + 1, seat.z), new THREE.Vector3(0, -1, 0));
  const seatY = h ? h.point.y : 0.93;
  const p = new THREE.Vector3();
  const grip = [null, null];
  const peg = [null, null];
  // Perfil del eje (lo más alto por franjas de 2 cm) detrás del asiento.
  const prof = new Float32Array(50).fill(-Infinity);
  const bin = (z) => Math.floor((z - seat.z + 0.2) / 0.02);
  body.updateMatrixWorld(true);
  body.traverse((o) => {
    if (!o.isMesh) return;
    const a = o.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) {
      p.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld);
      const s = p.x < 0 ? 0 : 1;
      // Manubrio: delante del asiento, a la altura del tanque/tablero, sin los espejos (más altos).
      if (p.z < seat.z - 0.3 && p.z > seat.z - 0.9 && p.y > seatY && p.y < seatY + (cfg.gripTop ?? 0.22) && (!grip[s] || Math.abs(p.x) > Math.abs(grip[s].x))) grip[s] = p.clone();
      // Estriberas: lo más ancho a baja altura, cerca de la vertical del asiento.
      if (Math.abs(p.z - seat.z) < 0.3 && p.y > 0.2 && p.y < 0.42 && (!peg[s] || Math.abs(p.x) > Math.abs(peg[s].x))) peg[s] = p.clone();
      if (Math.abs(p.x) < MOTO_PASS.halfW) {
        const b = bin(p.z);
        if (b >= 0 && b < prof.length && p.y > prof[b]) prof[b] = p.y;
      }
    }
  });
  const inset = (v, d, fallback) => (v ? { x: v.x - Math.sign(v.x) * d, y: v.y, z: v.z } : fallback);
  const top = (z) => {
    const b = bin(z);
    return b >= 0 && b < prof.length ? prof[b] : -Infinity;
  };
  // Lo primero que sobresale del sillín hacia atrás (baúl, parrilla alta).
  let wallZ = Infinity;
  for (let z = seat.z + 0.1; z < seat.z + 0.78; z += 0.02) {
    if (top(z) > seatY + MOTO_PASS.wallH) {
      wallZ = z;
      break;
    }
  }
  return {
    seatY,
    seatZ: seat.z,
    pass: motoPass(seat.z, seatY, top, wallZ),
    // (Para recalcular el paso con algo agregado después, como la caja de domicilios.)
    profile: top,
    // El puño ocupa los últimos ~12 cm del manubrio: la mano va en su centro.
    grips: [inset(grip[0], 0.07, { x: -0.34, y: 1.07, z: -0.32 }), inset(grip[1], 0.07, { x: 0.34, y: 1.07, z: -0.32 })],
    // Scooter: los pies van en el piso (cfg.feet), no en estriberas.
    pegs: cfg.feet ? [{ ...cfg.feet, x: -cfg.feet.x }, { ...cfg.feet }] : [inset(peg[0], 0.05, { x: -0.19, y: 0.32, z: 0.1 }), inset(peg[1], 0.05, { x: 0.19, y: 0.32, z: 0.1 })],
  };
}

/**
 * Dónde van los paneles y las luces de la moto de la Policía, medido una vez
 * en el modelo ya escalado: lo que queda detrás del puesto, más ancho que las
 * estriberas y por debajo del sillín son las maletas; lo que queda detrás y por
 * encima del sillín, el baúl. Devuelve sus cajas (x de las maletas en valor absoluto).
 */
function policeMotoLayout(body, tpl) {
  const seatZ = tpl.seat.z;
  const seatY = tpl.ride.seatY;
  const side = new THREE.Box3();
  const top = new THREE.Box3();
  const p = new THREE.Vector3();
  body.updateMatrixWorld(true);
  body.traverse((o) => {
    if (!o.isMesh) return;
    const a = o.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) {
      p.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld);
      if (p.z < seatZ + 0.15) continue;
      if (Math.abs(p.x) > 0.28 && p.y < seatY + 0.05) side.expandByPoint(p.set(Math.abs(p.x), p.y, p.z));
      else if (p.y > seatY + 0.14) top.expandByPoint(p);
    }
  });
  return { side: side.isEmpty() ? null : side, top: top.isEmpty() ? null : top };
}

/** Panel blanco con franjas verdes y letrero POLICÍA (canvas; sin DOM, solo color). */
function policePanelMat(key, text, { w = 512, h = 256, font = 'bold 104px Arial, sans-serif' } = {}) {
  return shared(key, () => {
    if (typeof document === 'undefined') return new THREE.MeshStandardMaterial({ color: POLICE_MOTO_LIME, roughness: 0.4 });
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
    ctx.fillStyle = hex(POLICE_MOTO_WHITE);
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = hex(POLICE_MOTO_LIME);
    ctx.fillRect(0, 0, w, h * 0.3);
    ctx.fillStyle = hex(POLICE_MOTO_GREEN);
    ctx.fillRect(0, h * 0.3, w, h * 0.06);
    ctx.fillRect(0, h * 0.88, w, h * 0.12);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font;
    ctx.fillText(text, w / 2, h * 0.63);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    // Reflectivo: un poco de brillo propio para que se lea de noche con los faros.
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.45, metalness: 0.05, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.08, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  });
}

const templates = new Map();

/**
 * Plantilla por tipo: carrocería escalada con materiales compartidos, ruedas,
 * calcomanías, techo y puesto. Se crea una vez; cada instancia la clona
 * (comparte geometrías y materiales, salvo pintura y luces).
 */
function modelTemplate(type, variant = null) {
  const key = variant && MODEL_CFG[variant] ? variant : type;
  if (templates.has(key)) return templates.get(key);
  const cfg = cfgOf(type, variant);
  const gltf = cfg && assets.gltf(`vehiculos/${cfg.model}`);
  const src = gltf?.scene?.getObjectByName('carroceria');
  // Sin modelo (no cargó o aún no se cargan los assets): respaldo procedural.
  if (!src) return null;
  const spec = vehicleSpec(type, variant);
  const root = src.parent;
  root.updateMatrixWorld(true);
  const bodyBox = new THREE.Box3().setFromObject(src);
  const size = bodyBox.getSize(new THREE.Vector3());
  const wheelSrc = root.children.filter((o) => o.name.startsWith('rueda'));
  const wheelBox = new THREE.Box3();
  for (const w of wheelSrc) wheelBox.expandByObject(w);
  // Ancho sin retrovisores: el de las ruedas con un pequeño margen.
  const modelW = cfg.uniform || wheelBox.isEmpty() ? size.x : Math.min(size.x, (wheelBox.max.x - wheelBox.min.x) * 1.06);
  const sL = spec.length / size.z;
  const sW = cfg.uniform ? sL : spec.width / modelW;
  const sH = cfg.uniform ? sL : Math.exp((1 - cfg.hBlend) * Math.log((sL + sW) / 2) + cfg.hBlend * Math.log(spec.height / bodyBox.max.y));
  const ws = cfg.uniform ? sL : (sL + sH) / 2;

  // Modelo con el frente en +Z: todo se gira 180° (x y z cambian de signo).
  const flip = cfg.flip ? -1 : 1;
  const body = new THREE.Group();
  body.name = 'carroceria';
  const bodySrc = src.clone(true);
  if (cfg.flip) {
    const turned = new THREE.Group();
    turned.rotation.y = Math.PI;
    turned.add(bodySrc);
    body.add(turned);
  } else body.add(bodySrc);
  body.scale.set(sW, sH, sL);
  body.traverse((o) => {
    if (!o.isMesh) return;
    const key = o.material.name;
    if (MODEL_MATS[key]) o.material = withMaps(MODEL_MATS[key](), o.material, key);
    // "textura" (detalles con la textura del autor) y "detalle" (colores de
    // vértice) se usan tal como vienen del modelo.
    o.castShadow = true;
    o.receiveShadow = true;
  });
  body.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(body);
  const L = box.max.z - box.min.z;
  const W = box.max.x - box.min.x;

  const wheels = wheelSrc.map((w) => {
    const wb = new THREE.Box3().setFromObject(w);
    const r = (wb.max.y - wb.min.y) / 2;
    const content = new THREE.Group();
    for (const c of w.children) content.add(c.clone(true));
    content.traverse((o) => {
      if (o.isMesh) {
        const key = o.material.name;
        if (MODEL_MATS[key]) o.material = withMaps(MODEL_MATS[key](), o.material, key);
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    content.scale.set(cfg.uniform ? sL : sW, ws, ws);
    if (cfg.flip) content.rotation.y = Math.PI;
    const pos = new THREE.Vector3(flip * w.position.x * sW, r * ws, flip * w.position.z * sL);
    // Piezas que viran con esta rueda pero no giran (guardabarros y mordaza
    // de la moto): nodo "horquilla_*" con el origen en el mismo eje.
    const st = root.getObjectByName(w.name.replace('rueda_', 'horquilla_'));
    let steer = null;
    if (st) {
      steer = new THREE.Group();
      for (const c of st.children) steer.add(c.clone(true));
      steer.traverse((o) => {
        if (!o.isMesh) return;
        const key = o.material.name;
        if (MODEL_MATS[key]) o.material = withMaps(MODEL_MATS[key](), o.material, key);
        o.castShadow = true;
        o.receiveShadow = true;
      });
      steer.scale.set(sW, sH, sL);
      if (cfg.flip) steer.rotation.y = Math.PI;
      // Mismo punto del modelo que el eje de la rueda (con la escala de la carrocería).
      steer.position.set(flip * st.position.x * sW - pos.x, st.position.y * sH - pos.y, flip * st.position.z * sL - pos.z);
    }
    // Delantera: la que queda en -Z (en un modelo girado, la que se llamaba "tras").
    return { content, steer, pos, front: w.name.startsWith(cfg.flip ? 'rueda_tras' : 'rueda_del') };
  });

  // Techo: barrido de rayos hacia abajo por el eje central (contra una copia
  // con solo los triángulos que cruzan ese eje: mismo resultado, mucho menos trabajo).
  let roofY = 0;
  const roofZ = [];
  const samples = [];
  const axis = midPlaneProxy(body);
  for (let z = box.min.z; z <= box.max.z; z += 0.05) {
    const h = hit(axis, _v.set(0, box.max.y + 1, z), new THREE.Vector3(0, -1, 0));
    if (h) samples.push([z, h.point.y]);
  }
  for (const [, y] of samples) roofY = Math.max(roofY, y);
  for (const [z, y] of samples) if (y > roofY - 0.05) roofZ.push(z);
  const roofCenterZ = roofZ.length ? (roofZ[0] + roofZ[roofZ.length - 1]) / 2 : 0;

  // Línea de cintura: parte baja de las ventanas laterales.
  let beltY = roofY * 0.62;
  body.traverse((o) => {
    if (o.isMesh && o.material === MODEL_MATS.vidrio()) {
      const b = new THREE.Box3().setFromObject(o);
      beltY = b.min.y;
    }
  });

  // Remolque del articulado (nodo "remolque" con origen en la tornamesa): su
  // carrocería y sus ruedas, con la misma escala; el juego lo gira (sync).
  let remolque = null;
  const remSrc = cfg.remolque ? root.getObjectByName('remolque') : null;
  if (remSrc) {
    const rb = new THREE.Group();
    const rWheels = [];
    for (const ch of remSrc.children) {
      if (ch.name.startsWith('remolque_rueda')) {
        const wb = new THREE.Box3().setFromObject(ch);
        const r = (wb.max.y - wb.min.y) / 2;
        const content = new THREE.Group();
        for (const c of ch.children) content.add(c.clone(true));
        content.scale.set(sW, ws, ws);
        rWheels.push({ content, pos: new THREE.Vector3(ch.position.x * sW, r * ws, ch.position.z * sL) });
      } else rb.add(ch.clone(true));
    }
    rb.scale.set(sW, sH, sL);
    for (const g of [rb, ...rWheels.map((w) => w.content)]) {
      g.traverse((o) => {
        if (!o.isMesh) return;
        const key = o.material.name;
        if (MODEL_MATS[key]) o.material = withMaps(MODEL_MATS[key](), o.material, key);
        o.castShadow = true;
        o.receiveShadow = true;
      });
    }
    remolque = { body: rb, wheels: rWheels, pos: new THREE.Vector3(0, 0, remSrc.position.z * sL) };
  }

  const tpl = { type, key, cfg, body, wheels, L, W, box, roofY, roofCenterZ, beltY, decals: [], sL, remolque };
  const paintMeshes = [];
  body.traverse((o) => o.isMesh && o.material.name === 'pintura' && paintMeshes.push(o));
  // Calcomanía lateral (ambos costados) proyectada sobre la pintura.
  const sideDecal = (material, y, z, len, hgt) => {
    for (const side of [-1, 1]) {
      const surf = hit(body, _v.set(side * (W + 1), y, z), new THREE.Vector3(-side, 0, 0));
      const x = surf ? surf.point.x : (side * W) / 2;
      for (const m of paintMeshes) {
        const g = new DecalGeometry(m, new THREE.Vector3(x, y, z), new THREE.Euler(0, (side * Math.PI) / 2, 0), new THREE.Vector3(len, hgt, 0.6));
        if (g.attributes.position.count) tpl.decals.push({ geometry: g, material });
      }
    }
  };
  tpl.sideDecal = sideDecal;
  if (type === 'taxi') {
    sideDecal(decalMat({ map: checkerTexture() }), beltY - 0.07, 0.1, L * 0.62, 0.075);
  } else if (type === 'policia') {
    sideDecal(decalMat({ color: 0x0b6b3a, roughness: 0.4 }), beltY - 0.3, 0, L * 0.94, 0.13);
    sideDecal(decalMat({ color: 0x0b6b3a, roughness: 0.4 }), beltY - 0.12, 0, L * 0.94, 0.035);
    sideDecal(decalMat({ map: labelTexture('POLICÍA', '#0b5a33') }), beltY - 0.21, 0.05, 1.25, 0.26);
  } else if (type === 'buseta') {
    // Las franjas de color varían por bus: se generan en la instancia.
    tpl.stripeY = [beltY - 0.3, beltY - 0.55];
  }
  // Puesto del conductor (lado izquierdo).
  if (cfg.seat) tpl.seat = { x: cfg.seat.x * W, y: roofY - cfg.seat.drop, z: cfg.seat.z * L };
  else tpl.seat = { ...(cfg.seatAbs ?? { x: 0, y: 0.34, z: 0.12 }) };
  if (type === 'moto') tpl.ride = motoRidePoints(body, tpl.seat, box, cfg);
  if (cfg.police && tpl.ride) tpl.police = policeMotoLayout(body, tpl);
  templates.set(key, tpl);
  registerShared(root);
  registerShared(tpl);
  return tpl;
}

/** Franjas de color de una buseta (compartidas por color). */
function busStripes(tpl, color) {
  return shared(`bus-stripes-${color}`, () => {
    const out = [];
    const saved = tpl.decals;
    tpl.decals = out;
    tpl.sideDecal(decalMat({ color, roughness: 0.3 }), tpl.stripeY[0], 0.2, tpl.L * 0.96, 0.2);
    tpl.sideDecal(decalMat({ color: 0xf7c600, roughness: 0.3 }), tpl.stripeY[1], 0.2, tpl.L * 0.96, 0.12);
    tpl.decals = saved;
    return out;
  });
}

/** Calcomanía a los dos costados sobre las mallas `meshes` (de `raiz`), a la altura y y a lo largo z. */
function decalCostados(raiz, meshes, material, y, z, len, hgt, out) {
  for (const side of [-1, 1]) {
    const surf = hit(raiz, _v.set(side * 4, y, z), new THREE.Vector3(-side, 0, 0));
    if (!surf) continue;
    for (const m of meshes) {
      const g = new DecalGeometry(m, new THREE.Vector3(surf.point.x, y, z), new THREE.Euler(0, (side * Math.PI) / 2, 0), new THREE.Vector3(len, hgt, 0.4));
      if (g.attributes.position.count) out.push({ geometry: g, material });
    }
  }
}

/**
 * Rótulos del costado de un bus de ruta (compartidos por modelo, ruta y
 * pieza): el nombre de la empresa en la franja blanca sobre las ventanas,
 * del color de la empresa, y el número de la ruta adelante; en el remolque
 * del Metroplús (`remolque`), el nombre otra vez.
 */
function busRotulos(tpl, ruta, emp, remolque = false) {
  const r = tpl.cfg.rotulo;
  if (!r || !emp) return [];
  return shared(`bus-rotulos-${tpl.key}-${ruta?.id}-${remolque ? 'r' : 'c'}`, () => {
    const out = [];
    const hex = (c) => '#' + c.toString(16).padStart(6, '0');
    const nombre = decalMat({ map: rotuloTexture(emp.nombre, hex(emp.colores[0]), '#111111') });
    const raiz = remolque ? tpl.remolque.body : tpl.body;
    raiz.updateMatrixWorld(true);
    const blancas = [];
    raiz.traverse((o) => o.isMesh && o.material.name === 'detalle' && blancas.push(o));
    decalCostados(raiz, blancas, nombre, r.y, remolque ? r.zRemolque * tpl.sL : r.z, r.largo, r.alto, out);
    if (!remolque && ruta?.numero && ruta.empresa !== 'metroplus') {
      const num = decalMat({ map: labelTexture(`RUTA ${ruta.numero}`, '#111111') });
      decalCostados(raiz, blancas, num, r.y, tpl.box.min.z + 1.3, 1.2, 0.3, out);
    }
    return out;
  });
}

function profileGeo(points, width, bevel = 0.06) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 4 });
  // Forma: X = largo (+X frente), Y = alto, Z = ancho -> vehículo: frente hacia -Z.
  g.rotateY(Math.PI / 2);
  g.translate(-(width - bevel * 2) / 2, 0, 0);
  g.computeVertexNormals();
  return g;
}

// Perfiles laterales [largo, alto] con el frente en +X.
function bodyProfile(type, L) {
  const h = L / 2;
  switch (type) {
    case 'taxi':
      return {
        body: [[-h, 0.32], [-h, 0.95], [-h + 0.15, 1.0], [h - 0.75, 0.95], [h - 0.1, 0.8], [h, 0.55], [h - 0.05, 0.32]],
        cabin: [[-h + 0.12, 0.98], [-h + 0.3, 1.46], [h - 1.4, 1.48], [h - 0.78, 0.96]],
      };
    case 'camioneta':
    case 'policia':
      return {
        body: [[-h, 0.42], [-h, 1.08], [-h + 0.1, 1.12], [h - 0.95, 1.12], [h - 0.12, 1.02], [h, 0.7], [h - 0.05, 0.42]],
        cabin: [[-h + 0.12, 1.1], [-h + 0.25, 1.72], [h - 1.55, 1.74], [h - 1.0, 1.1]],
      };
    default:
      return {
        body: [[-h, 0.34], [-h, 0.86], [-h + 0.25, 0.94], [-h + 0.9, 0.95], [h - 1.1, 0.92], [h - 0.15, 0.78], [h, 0.52], [h - 0.05, 0.34]],
        cabin: [[-h + 0.85, 0.93], [-h + 1.35, 1.38], [h - 1.75, 1.4], [h - 1.12, 0.92]],
      };
  }
}

export class VehicleView {
  constructor(type, opts = {}) {
    this.type = type;
    this.group = new THREE.Group();
    this.group.rotation.order = 'YXZ';
    this.chassis = new THREE.Group();
    this.group.add(this.chassis);
    this.wheels = [];
    this.frontPivots = [];
    this.lights = { head: null, tail: null, bar: [] };
    this.color = opts.color ?? PAINTS[Math.floor(Math.random() * PAINTS.length)];
    this.lights.sign = null;
    this.variant = opts.variant ?? null;
    // Inclinación (rad, + hunde el lado izquierdo) con el peso del que se sube o
    // se baja (game/boarding.js): en moto se inclina toda; en carro, la carrocería.
    this.boardTilt = 0;
    const tpl = opts.procedural ? null : modelTemplate(type, this.variant);
    this.fromModel = !!tpl;
    if (tpl) this._buildFromModel(tpl, opts);
    else if (type === 'moto') this._buildMoto(opts);
    else if (type === 'buseta') this._buildBus(opts);
    else this._buildCar(type, opts);
    if (!tpl) {
      this.group.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
    }
    this.sirenPhase = 0;
    this.burnt = false;
  }

  /** Letrero TAXI iluminado sobre el techo (y = base del letrero). */
  _taxiSign(y, z) {
    const signMat = shared('taxi-sign', () => {
      const signTex = textTexture('TAXI', { w: 256, h: 96, bg: '#ffffff', fg: '#111111', font: 'bold 70px Arial', border: '#111111' });
      return new THREE.MeshStandardMaterial({ map: signTex, emissive: 0xffffff, emissiveMap: signTex, emissiveIntensity: 0.3 });
    }).clone();
    const geo = shared('taxi-sign-geo', () => new RoundedBoxGeometry(0.55, 0.2, 0.25, 2, 0.03));
    const sign = new THREE.Mesh(geo, [blackMat(), blackMat(), blackMat(), blackMat(), signMat, signMat]);
    sign.position.set(0, y + 0.1, z);
    sign.castShadow = true;
    this.chassis.add(sign);
    this.lights.sign = signMat;
  }

  /** Barra de luces roja/azul de la patrulla (y = base de la barra). */
  _sirenBar(y, z, width = 1.2) {
    const bar = new THREE.Group();
    const base = new THREE.Mesh(shared(`bar-base${width}`, () => new RoundedBoxGeometry(width, 0.08, 0.3, 2, 0.03)), blackMat());
    base.position.y = 0.04;
    bar.add(base);
    const lensGeo = shared(`bar-lens${width}`, () => new RoundedBoxGeometry(width * 0.4, 0.12, 0.26, 2, 0.04));
    for (const [x, c] of [[-width * 0.26, 0xff0000], [width * 0.26, 0x0044ff]]) {
      const m = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.1, transparent: true, opacity: 0.9, roughness: 0.2 });
      const l = new THREE.Mesh(lensGeo, m);
      l.position.set(x, 0.13, 0);
      bar.add(l);
      this.lights.bar.push(m);
    }
    bar.position.set(0, y, z);
    bar.traverse((o) => o.isMesh && (o.castShadow = true));
    this.chassis.add(bar);
  }

  /**
   * Caja térmica de domicilios en la parrilla, detrás del conductor: un color
   * de plataforma, tapa y franja reflectiva, sin logos. Devuelve el z de su frente.
   */
  _deliveryBox(tpl, opts) {
    const color = opts.boxColor ?? BOX_COLORS[Math.floor(Math.random() * BOX_COLORS.length)];
    const shell = shared(`box-${color}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.55 }));
    const dark = shared('box-lid', () => new THREE.MeshStandardMaterial({ color: 0x1d1e20, roughness: 0.7 }));
    const band = shared('box-band', () => new THREE.MeshStandardMaterial({ color: 0xd8dadc, roughness: 0.25, metalness: 0.6 }));
    const g = new THREE.Group();
    const body = new THREE.Mesh(shared('box-geo', () => new RoundedBoxGeometry(0.44, 0.4, 0.42, 2, 0.04)), shell);
    body.position.y = 0.2;
    const lid = new THREE.Mesh(shared('box-lid-geo', () => new RoundedBoxGeometry(0.46, 0.05, 0.44, 2, 0.02)), dark);
    lid.position.y = 0.41;
    const strip = new THREE.Mesh(shared('box-band-geo', () => new THREE.BoxGeometry(0.445, 0.035, 0.425)), band);
    strip.position.y = 0.12;
    g.add(body, lid, strip);
    // Sobre la parrilla: un poco más atrás del sillín, apoyada a su altura.
    g.position.set(0, tpl.ride.seatY - 0.02, Math.min(tpl.box.max.z - 0.24, tpl.seat.z + 0.5));
    g.traverse((o) => o.isMesh && ((o.castShadow = true), (o.receiveShadow = true)));
    this.chassis.add(g);
    return g.position.z - 0.22; // z del frente de la caja (para el paso de la pierna)
  }

  /**
   * Moto de la Policía: paneles con POLICÍA en las maletas y el baúl, y las
   * luces de la sirena (roja a la izquierda, azul a la derecha) junto a la
   * farola y sobre el baúl. Usan lights.bar como la barra de la patrulla: sync
   * las hace destellar cuando el vehículo trae la sirena prendida.
   */
  _policeMoto(tpl) {
    const L = tpl.police;
    const plane = shared('poli-panel-geo', () => new THREE.PlaneGeometry(1, 1));
    if (L.side) {
      const s = L.side;
      const mat = policePanelMat('poli-panel-maleta', 'POLICÍA');
      for (const side of [-1, 1]) {
        const m = new THREE.Mesh(plane, mat);
        m.scale.set((s.max.z - s.min.z) * 0.86, (s.max.y - s.min.y) * 0.62, 1);
        m.position.set(side * (s.max.x + 0.004), (s.min.y + s.max.y) / 2 + (s.max.y - s.min.y) * 0.05, (s.min.z + s.max.z) / 2);
        m.rotation.y = (side * Math.PI) / 2;
        this.chassis.add(m);
      }
    }
    const red = new THREE.MeshStandardMaterial({ color: 0xff1010, emissive: 0xff0000, emissiveIntensity: 0.1, roughness: 0.2 });
    const blue = new THREE.MeshStandardMaterial({ color: 0x1040ff, emissive: 0x0044ff, emissiveIntensity: 0.1, roughness: 0.2 });
    this.lights.bar.push(red, blue);
    this.barFlash = POLICE_MOTO_FLASH;
    const S = POLICE_MOTO_LENS;
    const lens = shared(`poli-lens-${S}`, () => new RoundedBoxGeometry(S, S * 0.7, S * 0.6, 2, S * 0.15));
    const addLens = (mat, x, y, z) => {
      const m = new THREE.Mesh(lens, mat);
      m.position.set(x, y, z);
      this.chassis.add(m);
    };
    // Adelante: a lado y lado de la farola.
    const hy = (tpl.cfg.headY ?? 0.9) - 0.02;
    const hz = tpl.box.min.z + (tpl.cfg.headZ ?? 0.3) + 0.02;
    addLens(red, -0.11, hy, hz);
    addLens(blue, 0.11, hy, hz);
    if (L.top) {
      const t = L.top;
      // Atrás: sobre la tapa del baúl, y el letrero en su espalda.
      addLens(red, -0.09, t.max.y + S * 0.3, (t.min.z + t.max.z) / 2 + 0.04);
      addLens(blue, 0.09, t.max.y + S * 0.3, (t.min.z + t.max.z) / 2 + 0.04);
      const back = new THREE.Mesh(plane, policePanelMat('poli-panel-baul', 'POLICÍA'));
      back.scale.set((t.max.x - t.min.x) * 0.8, (t.max.y - t.min.y) * 0.55, 1);
      back.position.set((t.min.x + t.max.x) / 2, (t.min.y + t.max.y) / 2, t.max.z + 0.004);
      this.chassis.add(back);
    }
  }

  /** Vehículo a partir del modelo glTF normalizado (ver modelTemplate). */
  _buildFromModel(tpl, opts) {
    const type = this.type;
    let color = this.color;
    if (type === 'taxi') color = 0xf7c600;
    else if (type === 'policia') color = 0xf4f4f4;
    else if (type === 'buseta') {
      // Bus de ruta: la pintura es el color de la empresa; la buseta es blanca con franjas.
      const emp = EMPRESAS[opts.ruta?.empresa];
      color = VEHICLE_VARIANTS[this.variant]?.ruta ? (emp?.colores[0] ?? 0x1d4e89) : 0xf2f2f2;
    } else if (tpl.police) color = POLICE_MOTO_WHITE;
    else if (type === 'moto') color = opts.color ?? [0xd62828, 0x111111, 0x1d3557, 0xf2f2f2, 0x2a9d8f][Math.floor(Math.random() * 5)];
    this.color = color;
    const head = headMat();
    const tail = tailMat();
    this.lights.head = head;
    this.lights.tail = tail;
    const body = tpl.body.clone(true);
    let hasHead = false;
    let hasTail = false;
    body.traverse((o) => {
      if (!o.isMesh) return;
      const key = o.material.name;
      if (key === 'pintura') o.material = this.paint ??= paintFor(color, o.material);
      else if (key === 'faro') {
        lampMaps(head, o.material);
        o.material = head;
        hasHead = true;
      } else if (key === 'stop') {
        lampMaps(tail, o.material);
        o.material = tail;
        hasTail = true;
      }
    });
    this.paint ??= paint(color);
    this.chassis.add(body);
    // (Para la puerta que abre: render/carDoors.js.)
    this.tpl = tpl;
    this.bodyMesh = body;
    this.decalMeshes = [];
    let decals = tpl.decals;
    if (type === 'buseta') {
      const emp = EMPRESAS[opts.ruta?.empresa];
      if (VEHICLE_VARIANTS[this.variant]?.ruta) decals = [...decals, ...busRotulos(tpl, opts.ruta, emp)];
      else decals = [...decals, ...busStripes(tpl, emp?.colores[0] ?? opts.color ?? [0x1d4e89, 0xd62828, 0x2a9d8f, 0xf4a261][Math.floor(Math.random() * 4)])];
    }
    for (const d of decals) {
      const m = new THREE.Mesh(d.geometry, d.material);
      m.receiveShadow = true;
      this.chassis.add(m);
      this.decalMeshes.push(m);
    }
    for (const w of tpl.wheels) {
      const pivot = new THREE.Group();
      pivot.position.copy(w.pos);
      const spin = new THREE.Group();
      spin.add(w.content.clone(true));
      pivot.add(spin);
      if (w.steer) pivot.add(w.steer.clone(true));
      this.group.add(pivot);
      this.wheels.push(spin);
      if (w.front) this.frontPivots.push(pivot);
    }
    if (tpl.remolque) {
      // Remolque del articulado: gira sobre la tornamesa (sync lee v.remolque.rel).
      const g = new THREE.Group();
      g.position.copy(tpl.remolque.pos);
      const rb = tpl.remolque.body.clone(true);
      rb.traverse((o) => {
        if (!o.isMesh) return;
        if (o.material.name === 'pintura') o.material = this.paint;
        else if (o.material.name === 'stop') o.material = tail;
      });
      g.add(rb);
      this.remWheels = [];
      for (const w of tpl.remolque.wheels) {
        const spin = new THREE.Group();
        spin.position.copy(w.pos);
        spin.add(w.content.clone(true));
        g.add(spin);
        this.remWheels.push(spin);
      }
      for (const d of busRotulos(tpl, opts.ruta, EMPRESAS[opts.ruta?.empresa], true)) {
        const m = new THREE.Mesh(d.geometry, d.material);
        m.receiveShadow = true;
        g.add(m);
      }
      this.group.add(g);
      this.remolque = g;
    }
    if (type === 'taxi') this._taxiSign(tpl.roofY - 0.01, tpl.roofCenterZ);
    if (type === 'policia') this._sirenBar(tpl.roofY - 0.01, tpl.roofCenterZ, Math.min(1.2, tpl.W * 0.62));
    if (type === 'buseta') {
      // Letrero de ruta sobre el parabrisas (en los buses modelados, en su caja).
      const y = tpl.cfg.letrero ?? tpl.roofY - 0.28;
      const texto = opts.ruta?.letrero ?? 'ARANJUEZ - CENTRO';
      // Todas las busetas de la plantilla son iguales (misma malla, matrices y
      // materiales): el parabrisas se busca con la primera y se recuerda.
      if (!('destFront' in tpl)) tpl.destFront = hit(body, _v.set(0, y, tpl.box.min.z - 2), new THREE.Vector3(0, 0, 1))?.point.z ?? null;
      const front = tpl.destFront === null ? null : { point: { z: tpl.destFront } };
      const destMat = shared(`bus-dest-${texto}`, () => {
        const t = textTexture(texto, { w: 1024, h: 128, bg: '#111111', fg: '#ffb000', font: 'bold 80px Arial', border: '#111111' });
        return new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.6 });
      }).clone();
      const dest = new THREE.Mesh(shared('bus-dest-geo', () => new THREE.PlaneGeometry(1, 0.24)), destMat);
      dest.scale.x = tpl.W - 0.5;
      if (tpl.cfg.letrero) dest.scale.y = 1.15;
      dest.position.set(0, y, (front ? front.point.z : tpl.box.min.z) - 0.02);
      dest.rotation.y = Math.PI;
      this.chassis.add(dest);
      this.lights.sign = destMat;
    }
    if (type === 'moto') {
      // Faro y stop, si el modelo no los trae como materiales separados.
      if (!hasHead) {
        const hl = new THREE.Mesh(shared('moto-hl', () => new THREE.CylinderGeometry(0.07, 0.07, 0.04, 16).rotateX(Math.PI / 2)), head);
        hl.position.set(0, tpl.cfg.headY ?? 0.86, tpl.box.min.z + (tpl.cfg.headZ ?? 0.42));
        this.chassis.add(hl);
      }
      if (!hasTail) {
        const tl = new THREE.Mesh(shared('moto-tl', () => new THREE.BoxGeometry(0.12, 0.05, 0.03)), tail);
        tl.position.set(0, tpl.cfg.tailY ?? 0.62, tpl.box.max.z - (tpl.cfg.tailZ ?? 0.06));
        this.chassis.add(tl);
      }
    }
    const boxFront = VEHICLE_VARIANTS[this.variant]?.box && tpl.ride ? this._deliveryBox(tpl, opts) : null;
    if (tpl.police) this._policeMoto(tpl);
    this.seat = { ...tpl.seat };
    // Para el personaje que la maneja (characterRig lee group.userData.ride).
    if (tpl.ride) this.group.userData.ride = { ...tpl.ride, speed: 0 };
    // Con caja de domicilios la pierna pasa delante de la caja.
    if (boxFront != null) this.group.userData.ride.pass = motoPass(tpl.seat.z, tpl.ride.seatY, tpl.ride.profile, boxFront);
  }

  _lights(width, L, frontY, rearY) {
    const head = new THREE.MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xfff1d0, emissiveIntensity: 0.2, roughness: 0.1 });
    const tail = new THREE.MeshStandardMaterial({ color: 0x6a0000, emissive: 0xff1a1a, emissiveIntensity: 0.3, roughness: 0.3 });
    const hg = new THREE.BoxGeometry(0.32, 0.12, 0.06);
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(hg, head);
      hl.position.set(s * (width / 2 - 0.25), frontY, -L / 2 - 0.01);
      const tl = new THREE.Mesh(hg, tail);
      tl.position.set(s * (width / 2 - 0.22), rearY, L / 2 + 0.01);
      this.chassis.add(hl, tl);
    }
    this.lights.head = head;
    this.lights.tail = tail;
  }

  _wheel(x, z, r, w, front) {
    const pivot = new THREE.Group();
    pivot.position.set(x, r, z);
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(shared(`tire${r}-${w}`, () => new THREE.CylinderGeometry(r, r, w, 20).rotateZ(Math.PI / 2)), tireMat());
    const rim = new THREE.Mesh(shared(`rim${r}-${w}`, () => new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.02, 12).rotateZ(Math.PI / 2)), rimMat());
    spin.add(tire, rim);
    pivot.add(spin);
    this.group.add(pivot);
    this.wheels.push(spin);
    if (front) this.frontPivots.push(pivot);
  }

  _buildCar(type, opts) {
    const dims = {
      taxi: [4.0, 1.73],
      sedan: [4.45, 1.77],
      camioneta: [4.4, 1.85],
      policia: [4.4, 1.85],
    }[type];
    const [L, W] = dims;
    const color = type === 'taxi' ? 0xf7c600 : type === 'policia' ? 0xf4f4f4 : this.color;
    this.color = color;
    const prof = bodyProfile(type, L);
    this.paint = paint(color);
    const body = new THREE.Mesh(profileGeo(prof.body, W), this.paint);
    const cabin = new THREE.Mesh(profileGeo(prof.cabin, W * 0.86, 0.05), glassMat());
    this.chassis.add(body, cabin);
    // Techo pintado sobre el vidrio.
    const roofY = prof.cabin[1][1];
    const roofL = prof.cabin[2][0] - prof.cabin[1][0];
    const roof = new THREE.Mesh(new RoundedBoxGeometry(W * 0.84, 0.06, roofL + 0.1, 2, 0.02), this.paint);
    roof.position.set(0, roofY + 0.01, -(prof.cabin[1][0] + prof.cabin[2][0]) / 2);
    this.chassis.add(roof);
    // Parachoques y retrovisores.
    for (const z of [-L / 2 - 0.02, L / 2 + 0.02]) {
      const bump = new THREE.Mesh(new RoundedBoxGeometry(W * 0.98, 0.18, 0.12, 2, 0.04), blackMat());
      bump.position.set(0, prof.body[0][1] + 0.05, z);
      this.chassis.add(bump);
    }
    for (const s of [-1, 1]) {
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.08), this.paint);
      mirror.position.set(s * (W / 2 + 0.06), prof.cabin[0][1] + 0.12, -(prof.cabin[3][0]) + 0.1);
      this.chassis.add(mirror);
    }
    // Rejilla frontal.
    const grille = new THREE.Mesh(new THREE.BoxGeometry(W * 0.45, 0.14, 0.04), chromeMat());
    grille.position.set(0, prof.body[0][1] + 0.3, -L / 2 - 0.02);
    this.chassis.add(grille);
    this._lights(W, L, prof.body[0][1] + 0.35, prof.body[0][1] + 0.45);

    if (type === 'taxi') {
      this._taxiSign(roofY + 0.04, roof.position.z);
      // Franja de cuadros en los costados.
      const checker = document.createElement('canvas');
      checker.width = 128;
      checker.height = 16;
      const ctx = checker.getContext('2d');
      for (let i = 0; i < 16; i++) {
        ctx.fillStyle = i % 2 ? '#111' : '#fff';
        ctx.fillRect(i * 8, 0, 8, 8);
        ctx.fillStyle = i % 2 ? '#fff' : '#111';
        ctx.fillRect(i * 8, 8, 8, 8);
      }
      const ct = new THREE.CanvasTexture(checker);
      ct.magFilter = THREE.NearestFilter;
      for (const s of [-1, 1]) {
        const strip = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.7, 0.1), new THREE.MeshStandardMaterial({ map: ct }));
        strip.rotation.y = s * Math.PI / 2;
        strip.position.set(s * (W / 2 + 0.005), 0.75, 0.05);
        this.chassis.add(strip);
      }
    }
    if (type === 'policia') {
      for (const s of [-1, 1]) {
        const stripe = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.9, 0.22), new THREE.MeshStandardMaterial({ color: 0x0b6b3a }));
        stripe.rotation.y = s * Math.PI / 2;
        stripe.position.set(s * (W / 2 + 0.005), 0.8, 0);
        this.chassis.add(stripe);
        const labelTex = textTexture('POLICÍA', { w: 512, h: 128, bg: '#f4f4f4', fg: '#0b6b3a', font: 'bold 90px Arial', border: '#f4f4f4' });
        const label = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.35), new THREE.MeshStandardMaterial({ map: labelTex }));
        label.rotation.y = s * Math.PI / 2;
        label.position.set(s * (W / 2 + 0.006), 1.0, 0.2);
        if (s < 0) label.scale.x = 1;
        this.chassis.add(label);
      }
      this._sirenBar(roofY + 0.05, roof.position.z, 1.2);
    }

    const r = type === 'camioneta' || type === 'policia' ? 0.38 : 0.32;
    const wb = { taxi: 2.5, sedan: 2.75, camioneta: 2.75, policia: 2.75 }[type];
    for (const s of [-1, 1]) {
      this._wheel(s * (W / 2 - 0.12), -wb / 2, r, 0.22, true);
      this._wheel(s * (W / 2 - 0.12), wb / 2, r, 0.22, false);
    }
    this.seat = { x: -0.38, y: 0.35, z: 0.1 };
    // Conductor al lado izquierdo (Colombia).
  }

  _buildBus(opts) {
    const L = 7.8;
    const W = 2.3;
    const colors = [0x1d4e89, 0xd62828, 0x2a9d8f, 0xf4a261];
    const base = opts.color ?? colors[Math.floor(Math.random() * colors.length)];
    this.paint = paint(0xf2f2f2);
    const body = new THREE.Mesh(new RoundedBoxGeometry(W, 2.35, L, 3, 0.18), this.paint);
    body.position.y = 1.55;
    this.chassis.add(body);
    const stripeMat = paint(base);
    for (const y of [0.75, 1.1]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(W + 0.02, 0.18, L - 0.3), y === 0.75 ? stripeMat : paint(0xf7c600));
      stripe.position.y = y;
      this.chassis.add(stripe);
    }
    const win = new THREE.Mesh(new THREE.BoxGeometry(W + 0.03, 0.8, L - 1.6), glassMat());
    win.position.set(0, 2.05, 0.4);
    const wind = new THREE.Mesh(new THREE.BoxGeometry(W - 0.2, 1.0, 0.05), glassMat());
    wind.position.set(0, 1.95, -L / 2 - 0.01);
    this.chassis.add(win, wind);
    const destTex = textTexture('ARANJUEZ - CENTRO', { w: 1024, h: 128, bg: '#111111', fg: '#ffb000', font: 'bold 80px Arial', border: '#111111' });
    const dest = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.3, 0.25), new THREE.MeshStandardMaterial({ map: destTex, emissive: 0xffffff, emissiveMap: destTex, emissiveIntensity: 0.6 }));
    dest.position.set(0, 2.6, -L / 2 - 0.03);
    dest.rotation.y = Math.PI;
    this.chassis.add(dest);
    this._lights(W, L, 0.8, 0.9);
    for (const s of [-1, 1]) {
      this._wheel(s * (W / 2 - 0.2), -L / 2 + 1.5, 0.48, 0.3, true);
      this._wheel(s * (W / 2 - 0.2), L / 2 - 1.6, 0.48, 0.3, false);
    }
    this.seat = { x: -0.6, y: 0.9, z: -L / 2 + 1.2 };
  }

  _buildMoto(opts) {
    const color = opts.color ?? [0xd62828, 0x111111, 0x1d3557, 0xf2f2f2, 0x2a9d8f][Math.floor(Math.random() * 5)];
    this.paint = paint(color);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.1), blackMat());
    frame.position.set(0, 0.55, 0);
    frame.rotation.x = 0.15;
    const tank = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.22, 0.5, 2, 0.08), this.paint);
    tank.position.set(0, 0.82, -0.2);
    const seat = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.1, 0.6, 2, 0.04), blackMat());
    seat.position.set(0, 0.85, 0.32);
    const engine = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.35), chromeMat());
    engine.position.set(0, 0.45, 0.0);
    const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.8), chromeMat());
    fork.position.set(0, 0.65, -0.72);
    fork.rotation.x = -0.35;
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.7).rotateZ(Math.PI / 2), blackMat());
    bar.position.set(0, 1.05, -0.62);
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.6).rotateX(Math.PI / 2), chromeMat());
    exhaust.position.set(0.16, 0.38, 0.35);
    const fender = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.5), this.paint);
    fender.position.set(0, 0.68, 0.72);
    this.chassis.add(frame, tank, seat, engine, fork, bar, exhaust, fender);
    const head = new THREE.MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xfff1d0, emissiveIntensity: 0.2 });
    const tail = new THREE.MeshStandardMaterial({ color: 0x6a0000, emissive: 0xff1a1a, emissiveIntensity: 0.3 });
    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 12).rotateX(Math.PI / 2), head);
    hl.position.set(0, 0.95, -0.8);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.04), tail);
    tl.position.set(0, 0.8, 0.98);
    this.chassis.add(hl, tl);
    this.lights.head = head;
    this.lights.tail = tail;
    this._wheel(0, -0.72, 0.3, 0.1, true);
    this._wheel(0, 0.68, 0.3, 0.12, false);
    this.seat = { x: 0, y: 0.45, z: 0.25 };
  }

  /** Sincroniza con el estado de la simulación. */
  sync(v, dt, night, siren = false) {
    this._fitGround(v, dt);
    if (this.doorAnim) this._stepDoor(dt);
    for (const w of this.wheels) w.rotation.x = -v.wheelSpin;
    if (this.remolque) {
      this.remolque.rotation.y = v.remolque?.rel ?? 0;
      for (const w of this.remWheels) w.rotation.x = -v.wheelSpin;
    }
    const ride = this.group.userData.ride;
    if (ride) {
      // Para la postura del piloto (characterRig._rideMoto).
      ride.speed = v.forwardSpeed;
      ride.lean = v.lean ?? 0;
      ride.steer = v.steer ?? 0;
      ride.wheelie = v.wheelie ?? 0;
    }
    if (this.lights.head) this.lights.head.emissiveIntensity = 0.2 + night * 4;
    if (this.lights.tail) {
      const braking = v.throttle === 0 && Math.abs(v.forwardSpeed) > 0.5;
      this.lights.tail.emissiveIntensity = 0.3 + night * 1.2 + (braking ? 2.5 : 0);
    }
    if (this.lights.sign) this.lights.sign.emissiveIntensity = 0.3 + night * 1.5;
    if (this.lights.bar.length) {
      this.sirenPhase += dt * 8;
      const on = siren ? Math.sin(this.sirenPhase) > 0 : false;
      const f = this.barFlash ?? 6;
      this.lights.bar[0].emissiveIntensity = siren ? (on ? f : 0.2) : 0.1;
      this.lights.bar[1].emissiveIntensity = siren ? (on ? 0.2 : f) : 0.1;
    }
    if (v.destroyed && !this.burnt) this.burn();
  }

  /**
   * Apoya las llantas en la superficie que se ve (asfalto con su `lift`,
   * andén con su sardinel), también en las pendientes y con los vehículos
   * parqueados (cuya física no corre): altura, cabeceo y alabeo salen de la
   * superficie bajo cada rueda. El cabeceo/balanceo de la suspensión
   * (bodyPitch/bodyRoll) mueve la carrocería y al conductor, no las ruedas; la
   * inclinación de la moto en las curvas sí incluye las ruedas.
   */
  _fitGround(v, dt) {
    const piv = (this._piv ??= this.wheels.map((w) => w.parent));
    const n = piv.length;
    const g = this.group;
    if (!n) {
      g.position.set(v.x, v.y, v.z);
      g.rotation.set(v.pitch + (v.bodyPitch ?? 0), v.heading, v.roll + (v.lean ?? 0) + (v.bodyRoll ?? 0) + this.boardTilt);
      return;
    }
    if (!this._fit) {
      this._fit = { h: new Float32Array(n), r: new Float32Array(n), base: piv.map((p) => p.position.clone()), init: false, qa: new THREE.Quaternion(), qb: new THREE.Quaternion(), qs: new THREE.Quaternion(), e: new THREE.Euler(0, 0, 0, 'YXZ'), up: new THREE.Vector3(0, 1, 0) };
    }
    const F = this._fit;
    const c = Math.cos(v.heading);
    const sn = Math.sin(v.heading);
    // Superficie bajo el punto de apoyo de cada rueda (x, z locales -> mundo).
    let mx = 0;
    let mz = 0;
    let mh = 0;
    const k = F.init ? 1 - Math.exp(-30 * dt) : 1;
    for (let i = 0; i < n; i++) {
      const b = F.base[i];
      const wx = v.x + b.x * c + b.z * sn;
      const wz = v.z - b.x * sn + b.z * c;
      // (+ lo que la sube un poste o árbol tumbado: VehicleView.bumpAt lo pone el juego.)
      const h = surfaceHeight(wx, wz, v.y) + (VehicleView.bumpAt ? VehicleView.bumpAt(wx, wz) : 0);
      // Se suaviza lo que sobresale del piso respecto a la altura del vehículo
      // (sardinel, tronco tumbado), no la loma: suavizando la altura entera la
      // rueda iba un cuadro atrás y subiendo se metía en el pavimento (2 cm a 40 km/h).
      const r = h - v.y;
      F.r[i] = Math.abs(r - F.r[i]) > 1 ? r : F.r[i] + (r - F.r[i]) * k;
      F.h[i] = v.y + F.r[i];
      mx += b.x;
      mz += b.z;
      mh += F.h[i];
    }
    F.init = true;
    mx /= n;
    mz /= n;
    mh /= n;
    // Plano por mínimos cuadrados: h = y0 + a·x + b·z (locales).
    let sxx = 0;
    let szz = 0;
    let sxh = 0;
    let szh = 0;
    for (let i = 0; i < n; i++) {
      const dx = F.base[i].x - mx;
      const dz = F.base[i].z - mz;
      const dh = F.h[i] - mh;
      sxx += dx * dx;
      szz += dz * dz;
      sxh += dx * dh;
      szh += dz * dh;
    }
    const a = sxx > 0.05 ? sxh / sxx : 0; // alabeo (moto: 0)
    const bz = szz > 0.05 ? szh / szz : 0;
    const pitch = Math.atan(-bz); // frente en -Z: sube si el frente está más alto
    const roll = Math.atan(a);
    const y0 = mh - a * mx - bz * mz;
    // Suelo (+ inclinación de la moto) y, aparte, la suspensión.
    const moto = this.type === 'moto';
    // Caballito (+) / stoppie (-): la moto entera gira sobre el punto de apoyo
    // de la llanta que queda en el piso (la de atrás o la de adelante).
    const wh = moto ? (v.wheelie ?? 0) : 0;
    if (wh) {
      if (F.zRear == null) {
        F.zRear = -Infinity;
        F.zFront = Infinity;
        for (const b of F.base) {
          F.zRear = Math.max(F.zRear, b.z);
          F.zFront = Math.min(F.zFront, b.z);
        }
      }
      const zp = wh > 0 ? F.zRear : F.zFront;
      const oz = zp * (1 - Math.cos(wh));
      g.position.set(v.x + oz * sn, y0 + zp * Math.sin(wh), v.z + oz * c);
    } else g.position.set(v.x, y0, v.z);
    const lean = (v.lean ?? 0) + (moto ? this.boardTilt : 0);
    const e = F.e;
    F.qa.setFromEuler(e.set(pitch + wh, v.heading, roll + lean));
    const bp = v.bodyPitch ?? 0;
    const br = (v.bodyRoll ?? 0) + (moto ? 0 : this.boardTilt);
    g.rotation.set(pitch + wh + bp, v.heading, roll + lean + br);
    // Corrección de las ruedas: C = full⁻¹ · suelo (deshace la suspensión).
    F.qb.copy(g.quaternion).invert().multiply(F.qa);
    // Cada rueda sobre su propio piso: el plano es un promedio y en un cruce
    // o junto al sardinel alguna quedaba metida en el pavimento (o en el aire).
    for (let i = 0; i < n; i++) {
      const p = piv[i];
      p.position.copy(F.base[i]).applyQuaternion(F.qb);
      const res = F.h[i] - (y0 + a * F.base[i].x + bz * F.base[i].z);
      p.position.y += res > 0.25 ? 0.25 : res < -0.25 ? -0.25 : res;
      p.quaternion.copy(F.qb);
    }
    for (const p of this.frontPivots) p.quaternion.multiply(F.qs.setFromAxisAngle(F.up, -v.steer));
  }

  burn() {
    this.burnt = true;
    const burnt = shared('burnt', () => new THREE.MeshStandardMaterial({ color: 0x151210, roughness: 1 }));
    const keep = new Set([tireMat(), MODEL_MATS.caucho()]);
    this.group.traverse((o) => {
      if (o.isMesh && !keep.has(o.material)) {
        releaseMaterial(o.material);
        o.material = burnt;
      }
    });
    for (const m of this.lights.bar) m.emissiveIntensity = 0;
  }

  // ------------------------------------------------ la puerta que abre (render/carDoors.js)
  /**
   * Lleva la puerta del lado `side` (-1 conductor, 1 copiloto) a `target`
   * (1 abierta, 0 cerrada) después de `delay` s. `hold`: s que queda abierta
   * antes de cerrarse sola (para el que se baja asustado). false si este
   * carro no tiene puerta que abre (moto, buseta, respaldo procedural...).
   */
  doorTo(side, target, delay = 0, hold = null) {
    if (!this.tpl || this.type === 'moto') return false;
    const a = this.doorAnim;
    if (a && a.side !== side) {
      // La otra puerta se cierra de una (una a la vez).
      this._setDoor(a.side, 0);
      this.doorAnim = null;
    }
    if (!this.doorAnim && target <= 0) return true;
    if (!this.doorAnim) {
      if (!doorKit(this.tpl, side, doorRay(this.tpl), registerDoorKit)) return false;
      this.doorAnim = { side, k: 0, target: 0, delay: 0, hold: null };
    }
    const d = this.doorAnim;
    // Ya iba hacia allá (abre al bajarse y otra vez al levantarse): no se detiene.
    if (d.target !== target || d.k === d.target) d.delay = delay;
    d.target = target;
    d.hold = hold;
    return true;
  }

  /**
   * Corta las dos puertas de la plantilla (~3-30 ms cada una, una sola vez):
   * en el calentamiento, para que no haya tirón la primera vez que abre una
   * (la del copiloto: la dama, el lado bloqueado, el compañero de la patrulla).
   */
  prepareDoors() {
    if (!this.tpl || this.type === 'moto') return false;
    const ok = !!doorKit(this.tpl, -1, doorRay(this.tpl), registerDoorKit);
    if (ok) doorKit(this.tpl, 1, doorRay(this.tpl), registerDoorKit);
    return ok;
  }

  /** Abre la puerta y la cierra sola al rato (el conductor que se baja corriendo, el cuerpo que sacan). */
  doorPulse(side = -1) {
    return this.doorTo(side, 1, 0, PUERTA.pulseHold);
  }

  _stepDoor(dt) {
    const d = this.doorAnim;
    if (d.delay > 0) {
      d.delay -= dt;
      return;
    }
    const k0 = d.k;
    if (d.target > d.k) d.k = Math.min(d.target, d.k + dt / PUERTA.openTime);
    else if (d.target < d.k) d.k = Math.max(d.target, d.k - dt / PUERTA.closeTime);
    if (k0 === 0 && d.k > 0) VehicleView.doorSound?.(this, 'abre');
    if (d.k >= 1 && d.hold != null) {
      d.hold -= dt;
      if (d.hold <= 0) {
        d.target = 0;
        d.hold = null;
      }
    }
    // (Suave al arrancar y al llegar.)
    const e = d.k * d.k * (3 - 2 * d.k);
    this._setDoor(d.side, e);
    if (d.k <= 0 && d.target <= 0) {
      if (k0 > 0) VehicleView.doorSound?.(this, 'cierra');
      this.doorAnim = null;
    }
  }

  /** Pone la puerta (0 cerrada .. 1 abierta); cerrada vuelve la carrocería de siempre. */
  _setDoor(side, k) {
    let r = this.doorRig;
    if (k <= 0) {
      if (r) {
        r.group.removeFromParent();
        this.doorRig = null;
        this.bodyMesh.visible = true;
        for (const m of this.decalMeshes) m.visible = true;
      }
      return;
    }
    if (!r || r.kit.side !== side) {
      if (r) this._setDoor(r.kit.side, 0);
      const kit = doorKit(this.tpl, side, doorRay(this.tpl), registerDoorKit);
      if (!kit) return;
      const head = this.lights.head;
      const tail = this.lights.tail;
      r = this.doorRig = new DoorRig(kit, (m) => (m.name === 'pintura' ? this.paint : m.name === 'faro' ? head : m.name === 'stop' ? tail : m));
      this.chassis.add(r.group);
      this.bodyMesh.visible = false;
      for (const m of this.decalMeshes) m.visible = false;
    }
    r.set(k);
  }

  dispose() {
    this.group.removeFromParent();
    const seen = new Set();
    this.group.traverse((o) => {
      if (!o.isMesh) return;
      if (o.geometry && !sharedSet.has(o.geometry)) o.geometry.dispose();
      if (seen.has(o.material)) return;
      seen.add(o.material);
      releaseMaterial(o.material);
    });
  }
}
