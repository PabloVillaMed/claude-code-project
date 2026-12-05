// Vegetación de Medellín: árboles, palmas, arbustos, pasto y enredaderas con
// modelos glTF (scripts/assets/vegetacion.mjs → public/models/vegetacion; ver
// ASSETS-CREDITS.md). Se dibujan con las mismas instancias por trozos de
// props.js (ChunkedInstances): una InstancedMesh por material y especie en
// cada trozo, con nivel de detalle por instancia (cerca / lejos).
//
// Entrada principal: buildVegetation(renderer, trees, gardens, extra).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { registerAssets } from './assetManifest.js';
import { ChunkedInstances, propTemplate } from './props.js';
import { GRID, terrainHeight } from '../sim/terrain.js';
import { ARBOL_HUNDIDO, ESPECIES_ARBOL, formaArbol, pisoArbol } from '../sim/arboles.js';
import { makeRng } from '../sim/rng.js';
import { pointInPoly, polyArea } from '../sim/geom2d.js';

// Vegetación de Medellín (scripts/assets/vegetacion.mjs → public/models/vegetacion).
export const VEG_MODELS = [
  'palma_coco', 'palma_real', 'palma_areca', 'guadua', 'arbol_saman', 'arbol_mango', 'arbol_aguacate', 'arbol_guayabo', 'platano',
  'croton', 'heliconia', 'helecho', 'monstera', 'seto', 'buganvilia', 'pasto', 'maleza', 'enredadera',
  // Modelada en Blender (assets-src/vegetacion/araucaria.blend).
  'araucaria',
];

registerAssets(VEG_MODELS.map((k) => ({ key: `vegetacion/${k}`, type: 'gltf', url: `models/vegetacion/${k}.glb` })));

// Color del follaje por especie (el modelo, la altura y el ancho están en
// sim/especiesArbol.js: la colisión usa la misma forma). Los modelos de
// utilería (arbol_copa_*) y el guayabo tienen el atlas de hojas casi gris y el
// color es el verde real; los de vegetación traen su textura verde y el color
// solo varía un poco el tono. Verde casi todo: los guayacanes son el acento.
const TONOS = {
  guayacan: { color: '#f2c230', jitter: 0.06 },
  guayacanRosado: { color: '#e78fb3', jitter: 0.06 },
  ceiba: { color: '#6f9a45', jitter: 0.08 },
  carbonero: { color: '#5e8a3a', jitter: 0.08 },
  ficus: { color: '#4a7a34', jitter: 0.08 },
  mango: { color: '#e2efd2', jitter: 0.08 },
  aguacate: { color: '#93ad7c', jitter: 0.07 },
  saman: { color: '#dcebc8', jitter: 0.07 },
  guayabo: { color: '#6c9a45', jitter: 0.08 },
  almendro: { color: '#4f8a3c', jitter: 0.12 },
  palma: { color: '#eef6e4', jitter: 0.06 },
  araucaria: { color: '#3d6a34', jitter: 0.06 },
  palmaReal: { color: '#d4e6c0', jitter: 0.05 },
  palmaAreca: { color: '#e6f2c8', jitter: 0.06 },
  platano: { color: '#f2f8e6', jitter: 0.06 },
  guadua: { color: '#e8f2d2', jitter: 0.06 },
};
const SPECIES = Object.fromEntries(Object.entries(ESPECIES_ARBOL).map(([k, v]) => [k, { ...v, ...TONOS[k] }]));

/**
 * Tipos de árbol que entiende props.js ({ type: 'tree', kind, x, z, scale?,
 * collider?, onBlock? }) y dónde se ven en Medellín, para el generador de ciudad.
 */
/** Hasta dónde se dibujan los árboles (el mapa real mide 2 km: no todos a la vez). */
export const treeFar = (r) => Math.min(r.quality?.drawDistance ?? 1500, r.quality?.treeFar ?? 650);

export const TREE_KINDS = {
  mango: 'Calle, patio y parque: el árbol de sombra más común del barrio (copa densa, oscura)',
  ficus: 'Andén y separador: ficus podado en copa redonda',
  saman: 'Parque, glorieta y avenida: copa enorme en sombrilla (dejar ~20 m libres)',
  carbonero: 'Calle y parque: copa extendida de hojas finas',
  almendro: 'Andén, parque y cancha: copa ancha en pisos',
  guayabo: 'Patio, solar y lote: árbol pequeño de tronco torcido',
  aguacate: 'Patio, solar y ladera: copa alta y oscura',
  ceiba: 'Parque y plaza: árbol monumental',
  palma: 'Parque, glorieta y separador: palma de coco',
  palmaReal: 'Avenida, separador y plaza: palma real alta de tronco gris',
  palmaAreca: 'Antejardín, entrada de casa y matera grande',
  platano: 'Patio, ladera y orilla de quebrada (en grupos de 2-5)',
  guadua: 'Orilla de quebrada y ladera: macizo de guadua (en grupos)',
  guayacan: 'Acento: calle y parque, florecido amarillo (poco)',
  guayacanRosado: 'Acento florecido rosado (el generador ya no lo siembra: no encajaba con el verde del barrio)',
};

// Arbustos ({ type: 'shrub', kind, x, z, rot?, scale?, len? }): h = altura (m),
// w = factor de ancho; el seto usa len (m) como largo a lo largo de rot.
const SHRUBS = {
  seto: { model: 'seto', h: 1.2, w: 1.0, color: '#e2f0d6', jitter: 0.06 },
  croton: { model: 'croton', h: 1.0, w: 0.5, color: '#ffffff', jitter: 0.05 },
  buganvilia: { model: 'buganvilia', h: 2.2, w: 1.0, color: '#ffffff', jitter: 0.05 },
  heliconia: { model: 'heliconia', h: 1.8, w: 0.55, color: '#e8f2dc', jitter: 0.06 },
  helecho: { model: 'helecho', h: 0.9, w: 0.8, color: '#dcebc8', jitter: 0.08 },
  monstera: { model: 'monstera', h: 1.1, w: 0.9, color: '#e8f2dc', jitter: 0.06 },
};

export const SHRUB_KINDS = {
  seto: 'Antejardín, separador y borde de parque: seto podado de swinglea (usar len)',
  croton: 'Antejardín y jardinera: crotos de colores',
  buganvilia: 'Contra muros, rejas y terrazas: buganvilia fucsia',
  heliconia: 'Jardín, Jardín Botánico y orilla de quebrada: heliconia / platanillo',
  helecho: 'Sombra, orilla de quebrada y Jardín Botánico: helecho',
  monstera: 'Antejardín y jardín sombreado: costilla de Adán',
};

/**
 * Pasto: { type: 'grass', x, z, r, density?, kind?: 'pasto'|'maleza', onBlock? }
 * reparte matas en un círculo de radio r (density = matas por m², 1,5 por
 * defecto). 'pasto' = bordes de prados y parques; 'maleza' = pasto alto de
 * lotes vacíos, laderas y orillas. Enredadera: { type: 'climber', x, z, rot,
 * w, h } sobre la cara de un muro que mira hacia rot (se reparte en tramos).
 */
export const GRASS_KINDS = { pasto: 'Prado, parque y borde de andén', maleza: 'Lote vacío, ladera, orilla de quebrada' };

// TEMPORAL (hasta que el generador nuevo use TREE_KINDS): reparte las especies
// que pide el generador actual (casi todo guayacanes) en el bosque verde de
// Medellín. Poner en false cuando cityLayout ya elija las especies.
const REMAP_ESPECIES_TEMPORAL = false;
const REMAP = {
  guayacan: [['guayacan', 2], ['mango', 3], ['carbonero', 2], ['almendro', 2], ['saman', 1], ['aguacate', 1], ['ficus', 1]],
  guayacanRosado: [['guayacanRosado', 2], ['mango', 3], ['carbonero', 2], ['almendro', 1], ['guayabo', 1], ['aguacate', 1], ['ficus', 2]],
  mango: [['mango', 4], ['aguacate', 1], ['guayabo', 1], ['saman', 1]],
  ficus: [['ficus', 3], ['almendro', 1], ['mango', 1]],
  palma: [['palma', 2], ['palmaReal', 2], ['palmaAreca', 1], ['platano', 1]],
  ceiba: [['ceiba', 1], ['saman', 2]],
};

/**
 * Follaje de doble cara: la cara trasera se ilumina con la misma normal que la
 * delantera (como una hoja translúcida), sin el volteo de three.js que la
 * dejaría oscura. Solo para los modelos de vegetación (doubleSided en el glTF).
 */
function foliageShading(m) {
  if (m.userData.follaje) return;
  m.userData.follaje = true;
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\n\tnormal *= faceDirection;\n#endif');
  };
  m.customProgramCacheKey = () => 'follaje-doble';
}

/**
 * Noche (0..1) para la copa de los árboles; lo pone render/nightLights.js en
 * cada cuadro. Es un uniforme compartido: nada que recompilar.
 */
export const FOLLAJE_NOCHE = { value: 0 };
/**
 * CAM-03: hueco en las copas sobre la línea de vista. Las hojas que quedan
 * entre la cámara y lo que sigue (el jugador o su vehículo) se borran con una
 * trama de puntos, en un tubo de `radio` m alrededor de esa línea que se
 * angosta hacia la cámara (HUECO_RADIO.cono: lo que queda del radio junto a
 * ella). Así una copa no tapa media pantalla al pasar en carro, y el resto del
 * árbol (y su sombra, que va en otra pasada) no cambia. Lo pone game/Game.js
 * en cada cuadro; radio 0 = apagado (primera persona, cámara de depuración).
 */
export const HUECO_COPA = {
  cam: { value: new THREE.Vector3() },
  foco: { value: new THREE.Vector3() },
  radio: { value: 0 },
};
/** Radio (m) del hueco a pie y en vehículo, y la fracción que queda junto a la cámara. */
export const HUECO_RADIO = { pie: 1.1, vehiculo: 2.0, cono: 0.45 };

/** Luz de la copa (lineal) desde la que se comprime de noche. */
const RODILLA_COPA = 0.2;

/**
 * Copa de noche: la luz de un farol a 2-4 m (PointLight y luz del piso)
 * llegaba a varias veces la del sol sobre las hojas. Una copa clara, como la
 * del guayacán amarillo, se veía casi fluorescente. De noche se comprime lo
 * que pasa de RODILLA_COPA, canal por canal: lo poco iluminado no cambia y lo
 * muy iluminado queda claro, sin quemarse y algo menos saturado. De día
 * (FOLLAJE_NOCHE = 0) la copa queda igual que antes.
 */
function copaDeNoche(m) {
  if (m.userData.copaNoche) return;
  m.userData.copaNoche = true;
  const prev = m.onBeforeCompile;
  const key = m.customProgramCacheKey(); // (antes de cambiar onBeforeCompile: la de three lo lee)
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.uniforms.uFollajeNoche = FOLLAJE_NOCHE;
    sh.uniforms.uHuecoCam = HUECO_COPA.cam;
    sh.uniforms.uHuecoFoco = HUECO_COPA.foco;
    sh.uniforms.uHuecoRadio = HUECO_COPA.radio;
    // Posición en el mundo de cada fragmento de hoja (con la instancia).
    sh.vertexShader = `varying vec3 vHuecoW;\n${sh.vertexShader}`.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      {
        vec4 hw = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          hw = instanceMatrix * hw;
        #endif
        vHuecoW = ( modelMatrix * hw ).xyz;
      }`,
    );
    sh.fragmentShader = `uniform float uFollajeNoche;\nuniform vec3 uHuecoCam;\nuniform vec3 uHuecoFoco;\nuniform float uHuecoRadio;\nvarying vec3 vHuecoW;\n${sh.fragmentShader}`
      .replace(
        'void main() {',
        `void main() {
        if ( uHuecoRadio > 0.0 ) {
          vec3 eje = uHuecoFoco - uHuecoCam;
          float t = dot( vHuecoW - uHuecoCam, eje ) / max( dot( eje, eje ), 1e-4 );
          if ( t > 0.0 && t < 1.0 ) {
            float d = length( vHuecoW - uHuecoCam - eje * t );
            float r = uHuecoRadio * mix( ${HUECO_RADIO.cono.toFixed(2)}, 1.0, t );
            // Borde suave (0 afuera, 1 en el centro), y en trama de puntos.
            float k = clamp( ( r - d ) / ( r * 0.45 ), 0.0, 1.0 ) * smoothstep( 1.0, 0.85, t );
            float ruido = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
            if ( ruido < k ) discard;
          }
        }`,
      )
      .replace(
      '#include <opaque_fragment>',
      `{
        vec3 sobra = max( outgoingLight - ${RODILLA_COPA.toFixed(2)}, 0.0 );
        outgoingLight = mix( outgoingLight, min( outgoingLight, ${RODILLA_COPA.toFixed(2)} ) + sobra / ( 1.0 + sobra * 1.5 ), uFollajeNoche );
      }
      #include <opaque_fragment>`,
    );
  };
  m.customProgramCacheKey = () => `${key}-noche`;
}

/**
 * VIS-04: copas de hoja ancha con volumen. Cada tarjeta de hojas traía su
 * propia normal plana y de cerca la copa se leía como grupos de polígonos
 * (unos claros, otros oscuros según hacia dónde mirara cada tarjeta). Aquí la
 * normal se lleva hacia la de un elipsoide que envuelve la copa: la luz pasa
 * de suave del lado del sol al lado en sombra, como en un volumen, y las hojas
 * de adentro y de abajo quedan más oscuras (oclusión en el color de vértice).
 * Las palmas, el plátano, la guadua y la araucaria no: sus hojas sueltas se ven
 * bien con su normal.
 */
const COPA_VOLUMEN = { arbol_copa_ancha: 0.72, arbol_copa_redonda: 0.65, 'vegetacion/arbol_mango': 0.45, 'vegetacion/arbol_aguacate': 0.45, 'vegetacion/arbol_saman': 0.45, 'vegetacion/arbol_guayabo': 0.45 };
/** Corteza: la textura de algunos modelos es casi negra (sRGB ~60); se aclara (factor lineal). */
const CORTEZA_CLARA = { arbol_copa_ancha: 2.3, arbol_copa_redonda: 1.6, 'vegetacion/arbol_guayabo': 1.6 };

function copaConVolumen(tpl, isLeaf) {
  const k = COPA_VOLUMEN[tpl.key];
  if (!k) return;
  const hojas = tpl.cerca.filter((p) => isLeaf(p.material));
  if (!hojas.length) return;
  const box = new THREE.Box3();
  for (const p of hojas) {
    p.geometry.computeBoundingBox();
    box.union(p.geometry.boundingBox);
  }
  const c = box.getCenter(new THREE.Vector3());
  const r = box.getSize(new THREE.Vector3()).multiplyScalar(0.5).max(new THREE.Vector3(0.5, 0.5, 0.5));
  // El centro de la luz un poco abajo: la copa es más plana por debajo.
  c.y -= r.y * 0.15;
  const n = new THREE.Vector3();
  const e = new THREE.Vector3();
  const hecho = new Set();
  for (const p of [...tpl.cerca, ...(tpl.lejos ?? [])]) {
    const g = p.geometry;
    if (!isLeaf(p.material) || hecho.has(g)) continue;
    hecho.add(g);
    const pos = g.attributes.position;
    const nor = g.attributes.normal;
    if (!nor) continue;
    let col = g.attributes.color;
    if (!col) {
      col = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 3).fill(1), 3);
      g.setAttribute('color', col);
      p.material.vertexColors = true;
    }
    const ao = new Float32Array(pos.count);
    let suma = 0;
    for (let i = 0; i < pos.count; i++) {
      const dx = (pos.getX(i) - c.x) / r.x;
      const dy = (pos.getY(i) - c.y) / r.y;
      const dz = (pos.getZ(i) - c.z) / r.z;
      e.set(dx / r.x, dy / r.y, dz / r.z);
      if (e.lengthSq() < 1e-8) e.set(0, 1, 0);
      e.normalize();
      n.fromBufferAttribute(nor, i);
      if (n.dot(e) < 0) n.negate();
      n.multiplyScalar(1 - k).addScaledVector(e, k).normalize();
      nor.setXYZ(i, n.x, n.y, n.z);
      // Oclusión: adentro de la copa y por debajo, más oscuro.
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const t = Math.min(1, Math.max(0, (d - 0.25) / 0.7));
      const hy = Math.min(1, Math.max(0, (pos.getY(i) - box.min.y) / (box.max.y - box.min.y)));
      ao[i] = (0.72 + 0.28 * t * t * (3 - 2 * t)) * (0.88 + 0.12 * hy);
      suma += ao[i];
    }
    // La copa conserva su brillo promedio: lo de afuera algo más claro, lo de adentro más oscuro.
    const media = suma / Math.max(1, pos.count);
    for (let i = 0; i < pos.count; i++) {
      const a = ao[i] / media;
      col.setXYZ(i, col.getX(i) * a, col.getY(i) * a, col.getZ(i) * a);
    }
    nor.needsUpdate = true;
    col.needsUpdate = true;
  }
}

/** Prepara los materiales de hoja de una plantilla (una sola vez por modelo). */
function prepareLeaves(tpl) {
  const isLeaf = (m) => m.name === 'follaje' || m.alphaTest > 0;
  if (tpl._hojas) return isLeaf;
  tpl._hojas = true;
  copaConVolumen(tpl, isLeaf);
  const clara = CORTEZA_CLARA[tpl.key];
  if (clara) for (const p of [...tpl.cerca, ...(tpl.lejos ?? [])]) if (p.material.name === 'corteza' && !p.material.userData.clara) {
    p.material.userData.clara = true;
    p.material.color.multiplyScalar(clara);
  }
  for (const p of [...tpl.cerca, ...(tpl.lejos ?? [])]) {
    const m = p.material;
    if (!isLeaf(m)) continue;
    m.vertexColors = !!p.geometry.attributes.color;
    if (m.side === THREE.DoubleSide) {
      // Vegetación nueva: corte de alpha del autor y doble cara.
      m.alphaTest = Math.max(0.15, m.alphaTest || 0.3);
      foliageShading(m);
    } else {
      // Tarjetas con cara trasera propia (arbol_copa_*, guayabo, seto).
      m.alphaTest = Math.max(0.35, m.alphaTest);
      m.side = THREE.FrontSide;
    }
    copaDeNoche(m);
  }
  return isLeaf;
}

/** Especie efectiva de un árbol (con el reparto temporal, determinista por posición). */
function treeKind(t) {
  if (!REMAP_ESPECIES_TEMPORAL || t.keepKind || !REMAP[t.kind]) return t.kind;
  const opts = REMAP[t.kind];
  const total = opts.reduce((a, o) => a + o[1], 0);
  let h = Math.abs(Math.sin(t.x * 12.9898 + t.z * 78.233) * 43758.5453) % 1;
  h *= total;
  for (const [k, w] of opts) if ((h -= w) < 0) return k;
  return t.kind;
}

export function buildTrees(r, trees) {
  const rng = makeRng(77);
  const forma = {};
  const leftovers = [];
  const sets = new Map();
  const col = new THREE.Color();
  const near = r.quality?.treeNear ?? 70;
  for (const t of trees) {
    const rk = treeKind(t);
    const kind = SPECIES[rk] ? rk : t.kind;
    const sp = SPECIES[kind];
    const tpl = sp && propTemplate(sp.model);
    if (!tpl) {
      leftovers.push(t);
      continue;
    }
    if (!sets.has(sp.model)) {
      const isLeaf = prepareLeaves(tpl);
      sets.set(sp.model, new ChunkedInstances(tpl, { near, far: treeFar(r), mid: Math.max(near * 2, r.quality?.treeMid ?? 200), blob: true, tint: isLeaf, name: `arboles-${sp.model}`, refs: r.propInstances ?? null }));
    }
    // Giro y escala de cada eje: los mismos de su colisión (sim/arboles.js;
    // con el reparto temporal de especies, la colisión sigue la especie pedida).
    const f = formaArbol(kind === t.kind ? t : { ...t, kind }, tpl.height, forma);
    const y = pisoArbol(t) - ARBOL_HUNDIDO;
    // Tono: los verdes van de amarillento a azulado (los de flor, como el guayacán, casi fijos).
    const flor = sp.color === '#f2c230' || sp.color === '#e78fb3';
    const tono = flor ? 0.01 : 0.035;
    col.set(sp.color).offsetHSL(rng.range(-tono, tono), rng.range(-sp.jitter, sp.jitter) * 0.5, rng.range(-sp.jitter, sp.jitter));
    // VIS-04: no todos con el mismo verde: algunos más secos (amarillentos y
    // claros, como en verano) y otros más tupidos y oscuros.
    if (!flor) {
      const v = rng.next();
      if (v < 0.16) col.offsetHSL(-0.035, -0.04, 0.05);
      else if (v < 0.32) col.multiplyScalar(0.88);
    }
    // Los que tienen colisión se pueden tumbar con un carro (render/destructibles.js).
    sets.get(sp.model).add(t.x, y, t.z, f.rot, f.sx, f.sy, f.sz, col, null, t.collider ? t : null);
  }
  for (const s of sets.values()) s.build(r.root, r.lodChunks);
  buildAlcorques(r, trees);
  return leftovers;
}

/**
 * VIS-04: alcorque de los árboles de andén. Antes el tronco salía directo del
 * piso y las raíces del modelo quedaban sobre el andén como una mancha oscura
 * y dentada. Ahora hay un bordillo de concreto de 12 cm alrededor de un cuadro
 * de tierra casi a ras del andén: se ve hundida, con profundidad (la sombra de
 * contacto oscurece el pie del bordillo por dentro y la orilla de la tierra).
 * Va girado con el sardinel (t.alcorque, de sim/cityLayout.js) e inclinado con
 * la pendiente; solo se ve cerca (no proyecta sombra). Algunos tienen pasto.
 */
const ALCORQUE = { lado: 1.0, borde: 0.1, alto: 0.12, tierra: 0.012, loma: 0.015, fondo: 0.3 };
/** Largo (a lo largo del sardinel, × lado) según qué tanto abren las raíces del modelo. */
const ALCORQUE_LARGO = { almendro: 1.45, carbonero: 1.35, guayacan: 1.3, mango: 1.2, aguacate: 1.1, palma: 0.95 };
let _alcorque = null;

function texturaTierra() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const ctx = cv.getContext('2d');
  const rng = makeRng(404);
  ctx.fillStyle = '#5a4532';
  ctx.fillRect(0, 0, 128, 128);
  // Grumos de tierra, piedritas y hojas secas.
  for (let i = 0; i < 900; i++) {
    const v = rng.range(-28, 22);
    ctx.fillStyle = `rgb(${90 + v},${69 + v * 0.8},${50 + v * 0.6})`;
    ctx.fillRect(rng.next() * 128, rng.next() * 128, rng.range(1, 3), rng.range(1, 3));
  }
  for (let i = 0; i < 40; i++) {
    const g = rng.range(140, 185);
    ctx.fillStyle = `rgb(${g},${g * 0.95},${g * 0.88})`;
    ctx.fillRect(rng.next() * 128, rng.next() * 128, rng.range(1, 2.5), rng.range(1, 2.5));
  }
  for (let i = 0; i < 26; i++) {
    ctx.save();
    ctx.translate(rng.next() * 128, rng.next() * 128);
    ctx.rotate(rng.next() * Math.PI);
    ctx.fillStyle = rng.pick(['#8a6a2e', '#9c7b3a', '#6f5a2a', '#7d7a3a']);
    ctx.beginPath();
    ctx.ellipse(0, 0, rng.range(3, 6), rng.range(1.2, 2.4), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function alcorqueTemplate() {
  if (_alcorque) return _alcorque;
  const { lado, borde, alto, tierra, loma, fondo } = ALCORQUE;
  const h = lado / 2;
  // Cada lado del bordillo en dos cajas (bajo tierra y a la vista) para que el
  // color de vértice oscurezca el pie (sombra de contacto) y no lo enterrado.
  const caja = (x0, x1, y0, y1, z0, z1) => {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    const p = g.attributes.position;
    const c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const t = Math.min(1, Math.max(0, p.getY(i) / alto));
      c.fill(0.58 + 0.42 * t, i * 3, i * 3 + 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  };
  const lados = [[-h, h, -h, -h + borde], [-h, h, h - borde, h], [-h, -h + borde, -h + borde, h - borde], [h - borde, h, -h + borde, h - borde]];
  const marco = mergeGeometries(lados.flatMap(([x0, x1, z0, z1]) => [caja(x0, x1, -fondo, 0, z0, z1), caja(x0, x1, 0, alto, z0, z1)]));
  const a = lado - 2 * borde;
  const suelo = new THREE.PlaneGeometry(a, a, 10, 10).rotateX(-Math.PI / 2);
  const p = suelo.attributes.position;
  const cs = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const q = Math.min(1, Math.hypot(p.getX(i), p.getZ(i)) / (a / 2));
    p.setY(i, tierra + loma * (1 - q * q));
    // Más oscura contra el bordillo (la tierra queda abajo, en su sombra).
    const e = 1 - Math.max(Math.abs(p.getX(i)), Math.abs(p.getZ(i))) / (a / 2);
    const t = Math.min(1, e / 0.22);
    cs.fill(0.6 + 0.4 * t * t * (3 - 2 * t), i * 3, i * 3 + 3);
  }
  suelo.setAttribute('color', new THREE.BufferAttribute(cs, 3));
  suelo.computeVertexNormals();
  const uv = suelo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.9, uv.getY(i) * 0.9);
  const concreto = new THREE.MeshStandardMaterial({ color: 0x8f8a80, roughness: 0.95, vertexColors: true, name: 'alcorque-concreto' });
  const tierraM = new THREE.MeshStandardMaterial({ map: texturaTierra(), roughness: 1, vertexColors: true, name: 'alcorque-tierra' });
  const cerca = [
    { geometry: marco, material: concreto },
    { geometry: suelo, material: tierraM },
  ];
  const box = new THREE.Box3();
  for (const c of cerca) {
    c.geometry.computeBoundingBox();
    box.union(c.geometry.boundingBox);
  }
  _alcorque = { key: 'alcorque', cerca, lejos: null, extras: {}, box, height: box.max.y - box.min.y, tierra: tierraM };
  return _alcorque;
}

export function buildAlcorques(r, trees) {
  const lista = trees.filter((t) => t.alcorque != null);
  if (!lista.length || typeof document === 'undefined') return;
  const tpl = alcorqueTemplate();
  const far = Math.max(60, Math.round((r.quality?.detailDraw ?? 120) * 0.8));
  const ci = new ChunkedInstances(tpl, { near: far, far, castShadow: false, perInstance: true, tint: (m) => m === tpl.tierra, name: 'alcorques' });
  const col = new THREE.Color();
  const q = new THREE.Quaternion();
  const qy = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const nrm = new THREE.Vector3();
  for (const t of lista) {
    const y = pisoArbol(t);
    // Pendiente del andén bajo el cuadro.
    const d = 0.5;
    const sx = (terrainHeight(t.x + d, t.z) - terrainHeight(t.x - d, t.z)) / (2 * d);
    const sz = (terrainHeight(t.x, t.z + d) - terrainHeight(t.x, t.z - d)) / (2 * d);
    nrm.set(-sx, 1, -sz).normalize();
    qy.setFromAxisAngle(up, t.alcorque);
    q.setFromUnitVectors(up, nrm).multiply(qy);
    // La tierra cambia un poco: más seca o más oscura (recién regada).
    const v = Math.abs(Math.sin(t.x * 3.17 + t.z * 7.31) * 43758.5453) % 1;
    col.setRGB(1, 1, 1).multiplyScalar(0.8 + 0.35 * v);
    const largo = (ALCORQUE_LARGO[t.kind] ?? 1) * Math.min(1.12, Math.max(0.9, t.scale ?? 1));
    ci.add(t.x, y, t.z, t.alcorque, largo, 1, 1, col, q);
  }
  ci.build(r.root, r.lodChunks);
}

/** Arbustos: setos, crotos, buganvilias, heliconias, helechos y costillas de Adán. */
export function buildShrubs(r, shrubs) {
  if (!shrubs.length) return;
  const rng = makeRng(91);
  const sets = new Map();
  const col = new THREE.Color();
  // Matas: detalle completo muy cerca, luego versión reducida y más allá una
  // bola verde barata; se dejan de dibujar a media distancia.
  const near = Math.round((r.quality?.treeNear ?? 70) * 0.45);
  const far = Math.max(110, (r.quality?.detailDraw ?? 120) * 1.3);
  const mid = Math.max(near + 15, (r.quality?.detailDraw ?? 120) * 0.55);
  for (const p of shrubs) {
    const sp = SHRUBS[p.kind] ?? SHRUBS.seto;
    const tpl = propTemplate(`vegetacion/${sp.model}`);
    if (!tpl) continue;
    if (!sets.has(sp.model)) {
      const isLeaf = prepareLeaves(tpl);
      sets.set(sp.model, new ChunkedInstances(tpl, { near, far, mid, blob: true, tint: isLeaf, name: `arbustos-${sp.model}` }));
    }
    const s = (p.scale ?? 1) * rng.range(0.9, 1.1);
    const k = (sp.h * s) / tpl.height;
    const y = p.y ?? terrainHeight(p.x, p.z) + (p.onBlock === false ? 0 : GRID.curb) - 0.04;
    col.set(sp.color).offsetHSL(0, 0, rng.range(-sp.jitter, sp.jitter));
    if (p.kind === 'seto') {
      // El modelo es un tramo de ~1,6 m a lo largo de X: se estira al largo pedido.
      const len = p.len ?? 1.6;
      const lx = tpl.box.max.x - tpl.box.min.x;
      const n = Math.max(1, Math.round(len / 2.4));
      const rot = p.rot ?? 0;
      for (let i = 0; i < n; i++) {
        const o = (i + 0.5) / n - 0.5;
        const x = p.x + Math.cos(rot) * o * len;
        const z = p.z - Math.sin(rot) * o * len;
        // Cada pedazo se apoya en el suelo de su propio tramo (el más bajo de
        // sus puntas): con una sola altura, en las lomas las puntas volaban.
        let yi = y;
        if (p.y === undefined) {
          const h = (len / n) / 2;
          const base = p.onBlock === false ? 0 : GRID.curb;
          yi = Math.min(terrainHeight(x, z), terrainHeight(x - Math.cos(rot) * h, z + Math.sin(rot) * h), terrainHeight(x + Math.cos(rot) * h, z - Math.sin(rot) * h)) + base - 0.04;
        }
        set(sets.get(sp.model), x, yi, z, rot, (len / n / lx) * 1.12, k, k * (p.depth ?? 1));
      }
      continue;
    }
    set(sets.get(sp.model), p.x, y, p.z, p.rot ?? rng.next() * Math.PI * 2, k * sp.w, k, k * sp.w);
  }
  function set(ci, x, y, z, rot, sx, sy, sz) {
    ci.add(x, y, z, rot, sx, sy, sz, col);
  }
  for (const s of sets.values()) s.build(r.root, r.lodChunks);
}

/** Matas de pasto y maleza en parches circulares (trozos pequeños y cortos de distancia). */
export function buildGrass(r, patches) {
  if (!patches.length || (r.quality?.detailDraw ?? 120) < 60) return;
  const far = Math.round((r.quality?.detailDraw ?? 120) * 0.9);
  const sets = {};
  const col = new THREE.Color();
  for (const p of patches) {
    const kind = p.kind === 'maleza' || p.tall ? 'maleza' : 'pasto';
    const tpl = propTemplate(`vegetacion/${kind}`);
    if (!tpl) continue;
    if (!sets[kind]) {
      const isLeaf = prepareLeaves(tpl);
      sets[kind] = new ChunkedInstances(tpl, { near: far, far, castShadow: false, tint: isLeaf, name: `pasto-${kind}`, chunk: 48 });
    }
    const rng = makeRng(Math.floor(Math.abs(p.x * 73.1 + p.z * 19.7)) + 5);
    const R = p.r ?? 3;
    const n = Math.min(600, Math.round((p.density ?? 1.5) * Math.PI * R * R * (kind === 'maleza' ? 0.6 : 1)));
    for (let i = 0; i < n; i++) {
      const a = rng.next() * Math.PI * 2;
      const d = Math.sqrt(rng.next()) * R;
      const x = p.x + Math.cos(a) * d;
      const z = p.z + Math.sin(a) * d;
      if (p.blocked?.(x, z)) continue;
      const y = terrainHeight(x, z) + (p.onBlock === false ? 0 : GRID.curb) - 0.03;
      const s = rng.range(0.75, 1.3) * (p.scale ?? 1);
      // Verde con matas más secas aquí y allá (pasto de ladera al sol).
      const dry = rng.chance(kind === 'maleza' ? 0.25 : 0.12);
      col.setRGB(dry ? 1.05 : 0.9, dry ? 0.95 : 1.05, dry ? 0.62 : 0.75).multiplyScalar(rng.range(0.85, 1.1));
      sets[kind].add(x, y, z, rng.next() * Math.PI * 2, s, s, s, col);
    }
  }
  for (const s of Object.values(sets)) s.build(r.root);
}

/** Enredaderas sobre muros: el modelo (2,5 × 2,9 m) se reparte en tramos a lo ancho. */
export function buildClimbers(r, climbers) {
  if (!climbers.length) return;
  const tpl = propTemplate('vegetacion/enredadera');
  if (!tpl) return;
  const isLeaf = prepareLeaves(tpl);
  const set = new ChunkedInstances(tpl, { near: Math.round((r.quality?.treeNear ?? 70) * 0.6), far: Math.max(200, (r.quality?.detailDraw ?? 120) * 2), castShadow: false, tint: isLeaf, name: 'enredaderas' });
  const rng = makeRng(123);
  const col = new THREE.Color();
  const W = tpl.box.max.x - tpl.box.min.x;
  const H = tpl.box.max.y - tpl.box.min.y;
  for (const c of climbers) {
    const w = c.w ?? 2.5;
    const n = Math.max(1, Math.round(w / W));
    const rot = c.rot ?? 0;
    const y = c.y ?? terrainHeight(c.x, c.z) + (c.onBlock === false ? 0 : GRID.curb);
    for (let i = 0; i < n; i++) {
      const o = ((i + 0.5) / n - 0.5) * w;
      const x = c.x + Math.cos(rot) * o;
      const z = c.z - Math.sin(rot) * o;
      const hh = (c.h ?? 3) * rng.range(0.8, 1.05);
      col.setRGB(0.95, 1, 0.92).multiplyScalar(rng.range(0.85, 1.05));
      set.add(x, y - 0.05, z, rot, (w / n / W) * 1.1, hh / H, 1, col);
    }
  }
  set.build(r.root, r.lodChunks);
}

// ------------------------------------------------------------------ jardines

const insidePoly = (poly, x, z) => pointInPoly(x, z, poly);

/**
 * Llena un jardín ({ type: 'garden', poly: [[x, z], ...], onBlock? }) con
 * matas de jardín y, en los bordes largos de jardines grandes, un seto bajo.
 * El prado del jardín ya lo dibuja cityRenderer; con g.grass = true se
 * añaden además matas de pasto 3D. Devuelve props sueltos (shrub / grass / tree).
 */
export function gardenPlants(g, seed = 0) {
  const poly = g.poly;
  if (!poly || poly.length < 3) return [];
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of poly) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  const rng = makeRng(Math.floor(Math.abs(minX * 31.7 + minZ * 17.3)) + seed + 1);
  const area = Math.abs(polyArea(poly));
  const onBlock = g.onBlock;
  const out = [];
  const inset = (x, z, d) => insidePoly(poly, x, z) && insidePoly(poly, x + d, z) && insidePoly(poly, x - d, z) && insidePoly(poly, x, z + d) && insidePoly(poly, x, z - d);
  const pick = (list) => {
    let t = rng.next() * list.reduce((a, o) => a + o[1], 0);
    for (const [k, w] of list) if ((t -= w) < 0) return k;
    return list[0][0];
  };
  // Pasto 3D opcional: parches de ~2,5 m que cubren el jardín (recortados al polígono).
  const cell = 2.6;
  for (let x = minX + cell / 2; g.grass && x < maxX; x += cell) {
    for (let z = minZ + cell / 2; z < maxZ; z += cell) {
      const px = x + rng.range(-0.6, 0.6);
      const pz = z + rng.range(-0.6, 0.6);
      if (!insidePoly(poly, px, pz)) continue;
      out.push({ type: 'grass', kind: 'pasto', x: px, z: pz, r: cell * 0.75, density: g.grassDensity ?? 1.6, onBlock, blocked: (qx, qz) => !insidePoly(poly, qx, qz) });
    }
  }
  // Matas de jardín: una cada ~7 m² (mínimo 1), lejos del borde.
  const kinds = g.kinds ?? [['croton', 3], ['heliconia', 2], ['monstera', 2], ['helecho', 2], ['buganvilia', 1], ['palmaAreca', 1]];
  const n = Math.max(1, Math.round(area / 7));
  for (let k = 0, tries = 0; k < n && tries < n * 12; tries++) {
    const x = rng.range(minX, maxX);
    const z = rng.range(minZ, maxZ);
    if (!inset(x, z, 0.6)) continue;
    const kind = pick(kinds);
    if (kind === 'palmaAreca') out.push({ type: 'tree', kind, x, z, scale: rng.range(0.7, 1), onBlock, keepKind: true });
    else out.push({ type: 'shrub', kind, x, z, scale: rng.range(0.8, 1.15), onBlock });
    k++;
  }
  // Seto bajo en los bordes largos de jardines grandes.
  if (area > 40 && rng.chance(g.hedge ?? 0.45)) {
    for (let i = 0; i < poly.length; i++) {
      const [ax, az] = poly[i];
      const [bx, bz] = poly[(i + 1) % poly.length];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 4) continue;
      // Hacia adentro 0,5 m (probando ambos lados de la arista).
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const sgn = insidePoly(poly, mx + nx * 0.5, mz + nz * 0.5) ? 1 : -1;
      out.push({ type: 'shrub', kind: 'seto', x: mx + nx * 0.5 * sgn, z: mz + nz * 0.5 * sgn, rot: -Math.atan2(bz - az, bx - ax), len: len - 1.2, scale: 0.75, onBlock });
    }
  }
  return out;
}

/**
 * Punto de entrada para el renderizador de ciudad.
 *  - trees: props { type: 'tree', kind, x, z, scale?, collider?, onBlock? }
 *    (kind: ver TREE_KINDS; los desconocidos vuelven en la lista devuelta).
 *  - gardens: props { type: 'garden', poly: [[x, z], ...] } → pasto + matas.
 *  - extra: props sueltos { type: 'shrub' | 'grass' | 'climber', ... }.
 * Necesita r.root, r.lodChunks (y updatePropLod de props.js en cada cuadro)
 * y opcionalmente r.quality. Devuelve los árboles que no tienen modelo.
 */
export function buildVegetation(r, trees = [], gardens = [], extra = []) {
  r.lodChunks ??= [];
  const by = { tree: [...trees], shrub: [], grass: [], climber: [] };
  if ((r.quality?.detailDraw ?? 120) < 60) gardens = gardens.filter((g, i) => i % 2 === 0); // Baja: la mitad
  gardens.forEach((g, i) => {
    for (const p of gardenPlants(g, i)) by[p.type].push(p);
  });
  for (const p of extra) by[p.type]?.push(p);
  // Matas de pasto en uno de cada tres alcorques (fijo por la posición).
  for (const t of by.tree) {
    if (t.alcorque == null || Math.abs(Math.sin(t.x * 5.13 + t.z * 2.71) * 24634.6345) % 1 > 0.35) continue;
    by.grass.push({ type: 'grass', kind: 'pasto', x: t.x, z: t.z, r: 0.36, density: 10, scale: 0.5 });
  }
  const leftovers = buildTrees(r, by.tree);
  buildShrubs(r, by.shrub);
  buildGrass(r, by.grass);
  buildClimbers(r, by.climber);
  r._lodAt = null;
  return leftovers;
}

/**
 * Dibuja una lista suelta de props de vegetación (árboles, arbustos, pasto,
 * enredaderas) sobre el renderizador de ciudad ya construido. Lo usa
 * scripts/vegetacion-escena.mjs para las capturas de prueba
 * (window.__vegetacion.build(window.__gameInstance.cityRenderer, props)).
 */
export function buildVegetationProps(r, props) {
  const by = {};
  for (const p of props) (by[p.type] ??= []).push({ keepKind: true, ...p });
  buildTrees(r, by.tree ?? []);
  buildShrubs(r, by.shrub ?? []);
  buildGrass(r, by.grass ?? []);
  buildClimbers(r, by.climber ?? []);
  r._lodAt = null;
}

if (typeof window !== 'undefined') window.__vegetacion = { build: buildVegetationProps, buildVegetation, TREE_KINDS, SHRUB_KINDS, GRASS_KINDS };
