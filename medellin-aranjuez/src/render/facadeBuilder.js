// Geometría de las fachadas modeladas (a partir de sim/facades.js): muro con
// huecos reales, vanos con marco de aluminio, vidrio, alféizar, reja y
// cortinas; puertas metálicas, garajes y locales con cortina enrollable,
// interior iluminado, mostrador, nevera, aviso y toldo; vigas y columnas de
// concreto a la vista, zócalo enchapado, balcones y contador de energía.
// Las culatas y la parte de atrás quedan en ladrillo a la vista.
//
// Todo se acumula por material en zonas de 3x3 manzanas (pocas llamadas de
// dibujo y recorte por cámara); los detalles pequeños (marcos, rejas,
// cortinas, contadores) se ocultan más allá de quality.detailDraw.

import * as THREE from 'three';
import { GeoBuilder } from './geoBuilder.js';
import { photoMaterial, PHOTO_TEXTURES } from './photoMaterials.js';
import { CURTAIN_COLORS, FACADE, FRAME_COLORS, METAL_COLORS, SIGN_NAMES, ZOCALO_COLORS, faceFrame } from '../sim/facades.js';
import { MAP_MIN_X, MAP_MIN_Z } from '../sim/terrain.js';
import { makeRng } from '../sim/rng.js';
import { AWNING_SLOTS, DOOR_SLOTS, GRILLE_SLOTS, SIGN_COLS, SIGN_ROWS, STONE_M, VENTANA_SLOTS, awningAtlas, doorAtlas, grilleAtlas, signAtlas, slot, stoneVeneer, ventanaNocheAtlas, wallDirt } from './facadeTextures.js';
import { ATLAS, BACK_M, INTERIOR_KINDS, LUZ_INTERIOR as LUZ, SIDE_M, interiorAtlas, shopProps } from './shopInteriors.js';
import { proxyable } from './shadowProxies.js';

const CHUNK = 360; // m por lado de cada trozo (menos llamadas de dibujo en el mapa grande)
// Detalle y relieve (DETAIL, MID) solo se dibujan cerca: van en zonas más
// chicas, así no entra un trozo de 360 m entero (ni a la vista ni al mapa de
// sombras) por tener una esquina cerca de la cámara (REN-01).
const NEAR = 120;
// Lejos (quality.facadeFar, Media y Baja): el trozo entero cambia sus fachadas
// modeladas por las cuatro paredes simples de cada casa con el material de
// los edificios (ladrillo o pañete con ventanas pintadas que se encienden de
// noche), como las casas sin fachada modelada. A esa distancia una casa mide
// pocos píxeles y el trozo pasa de ~19 llamadas a 3-5 (REN-01). Las bases
// (muro, piedra) se quedan: sin ellas las casas de la loma quedarían en el aire.
const KEEP_FAR = new Set(['muro', 'piedra']);
const FAR_KEY = 'lejos:';
// Utilería de adentro de los locales: celdas más chicas, que solo se dibujan
// cerca (de lejos queda el cuarto pintado: fondo, paredes, piso y techo).
const CELL = 80;
// Materiales de detalle: se ocultan de lejos. 'relieve' (VIS-01: dinteles,
// molduras, cornisas, marcos de puerta) usa el material de 'trim' pero solo se
// dibuja cerca y sin sombra: en todo el mapa son cientos de miles de cajas.
const DETAIL = new Set(['detail', 'grille', 'relieve']);
// Relieve de la fachada (jambas, vigas, columnas, balcones, toldos): a media
// distancia ya no se distingue y en el mapa real son millones de triángulos.
const MID = new Set(['trim', 'awning', 'railingBars']);
// Materiales que no proyectan sombra (planos finos o hundidos en el muro).
// (muro y piedra: las bases en la loma, pegadas al suelo y bajo la sombra de la casa).
const NO_SHADOW = new Set(['glass', 'glassLit', 'grille', 'interior', 'shopProps', 'shopTex', 'sign', 'detail', 'gres', 'granito', 'door', 'muro', 'piedra']);
const LIT_WARM = [1, 0.77, 0.5];
const LIT_COOL = [0.72, 0.82, 1];

const WALLS = {
  brick0: 'red_brick',
  brick1: 'large_red_bricks',
  brick2: 'brick_wall_07',
  plaster0: 'painted_plaster_wall',
  plaster1: 'beige_wall_001',
  paintedBrick: 'painted_brick',
  peeling: 'peeling_painted_wall',
};

const WHITE = [1, 1, 1];
const UP_ = [0, 1, 0];
const DOWN_ = [0, -1, 0];
// Piso de cada tipo de local (los demás: baldosa roja o granito al azar).
const FLOORS = { carniceria: 'piso-granito', drogueria: 'piso-granito', peluqueria: 'piso-ajedrez', heladeria: 'piso-ajedrez', ropa: 'piso-granito', billares: 'piso-rojo' };
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

/** Cuadrilátero con la normal pedida (voltea el orden si hace falta). */
function face(g, pts, n, uvs, color = WHITE) {
  color ??= WHITE;
  _a.fromArray(pts[1]).sub(_b.fromArray(pts[0]));
  _c.fromArray(pts[2]).sub(_b);
  const cr = _a.cross(_c);
  if (cr.x * n[0] + cr.y * n[1] + cr.z * n[2] < 0) {
    g.quad(pts[0], pts[3], pts[2], pts[1], n, [uvs[0], uvs[3], uvs[2], uvs[1]], color);
  } else {
    g.quad(pts[0], pts[1], pts[2], pts[3], n, uvs, color);
  }
}

const lighten = (c, k = 1.1, add = 0.04) => c.map((v) => Math.min(1, v * k + add));

/** Número en [0, 1) fijo para un punto del mundo (variante y brillo de cada ventana encendida). */
function ventanaHash(p) {
  const x = p[0] ?? p.x;
  const y = p[1] ?? p.y;
  const z = p[2] ?? p.z;
  const s = Math.sin(x * 12.9898 + y * 4.1414 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Luz propia por vértice: el color hasta 1 tiñe (y se ilumina un poco con la
 * luz del local); lo que pase de 1 brilla (tubos, neveras, lámparas). Así la
 * utilería y los interiores van en un solo material cada uno.
 */
function selfLit(m, key) {
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_fragment>', 'vec3 litBase = min( vColor.rgb, vec3( 1.0 ) );\n  vec3 litGlow = max( vColor.rgb - 1.0, vec3( 0.0 ) );\n  diffuseColor.rgb *= litBase;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= litBase + litGlow * 2.0;');
  };
  m.customProgramCacheKey = () => key;
  return m;
}

export class FacadeBuilder {
  constructor(r) {
    this.r = r;
    this.quality = r.quality;
    this.groups = new Map();
    this.chunks = new Map(); // clave -> {minX,maxX,minZ,maxZ, detail: []}
    this.cells = new Map(); // celdas de utilería de los locales: clave -> {minX,maxX,minZ,maxZ, meshes: []}
    this.shops = []; // locales dibujados: nombre, tipo y frente (capturas y pruebas)
    this.mats = this._materials();
    this.farDist = r.quality?.facadeFar ?? Infinity;
  }

  // ------------------------------------------------------------ materiales
  _materials() {
    const r = this.r;
    const dirt = wallDirt(9);
    const wall = (id, normalScale = 1.1) => {
      const m = photoMaterial(id, { uvMeters: 1, vertexColors: true, normalScale });
      if (!m) return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
      const k = (PHOTO_TEXTURES[id]?.m ?? 2) / 12;
      m.onBeforeCompile = (shader) => {
        shader.uniforms.dirtMap = { value: dirt };
        shader.uniforms.dirtScale = { value: k };
        shader.fragmentShader = `uniform sampler2D dirtMap;\nuniform float dirtScale;\n${shader.fragmentShader}`.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec4 dirtC = texture2D( dirtMap, vMapUv * dirtScale );
          diffuseColor.rgb = mix( diffuseColor.rgb, dirtC.rgb, dirtC.a );`,
        );
      };
      m.customProgramCacheKey = () => 'muro-sucio';
      return m;
    };
    const std = (o) => new THREE.MeshStandardMaterial(o);
    const litGlass = () => {
      const g = std({ color: 0x3a4248, vertexColors: true, roughness: 0.08, metalness: 0.45, envMapIntensity: 2.2, emissive: 0xffffff, emissiveMap: ventanaNocheAtlas(), emissiveIntensity: 0 });
      g.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= vColor.rgb;');
      };
      g.customProgramCacheKey = () => 'vidrio-encendido';
      return g;
    };
    const night = (m, max, base = 0) => {
      r.nightMaterials.push({ m, max, base });
      return m;
    };
    const interiorTex = interiorAtlas();
    const signTex = signAtlas();
    const m = {
      trim: photoMaterial('concrete_wall_008', { uvMeters: 1, vertexColors: true }) ?? std({ vertexColors: true, roughness: 0.9 }),
      // Vidrio: bastante reflectivo (refleja el cielo) y teñido por casa.
      glass: std({ vertexColors: true, roughness: 0.06, metalness: 0.5, envMapIntensity: 2.4 }),
      // Ventanas que se encienden de noche: la luz toma el color del vértice
      // (cálida o fría de televisor), así ambas van en una sola llamada.
      glassLit: night(litGlass(), 1.2),
      // Marcos, cortinas, mostradores, contadores, ropa, antenas: un material.
      detail: std({ vertexColors: true, metalness: 0.3, roughness: 0.6 }),
      grille: std({ vertexColors: true, alphaMap: grilleAtlas(), alphaTest: 0.5, side: THREE.DoubleSide, metalness: 0.35, roughness: 0.55 }),
      door: std({ map: doorAtlas(), vertexColors: true, metalness: 0.3, roughness: 0.5 }),
      shutter: photoMaterial('painted_metal_shutter', { uvMeters: 1, vertexColors: true, extra: { metalness: 0.35 } }) ?? std({ vertexColors: true, metalness: 0.4, roughness: 0.5 }),
      // Cuarto de cada local (atlas pintado) y la utilería de adentro; los
      // tubos del cielo raso los alumbran de día y de noche (color e
      // intensidades: shopInteriors.js LUZ_INTERIOR).
      interior: night(selfLit(std({ map: interiorTex, emissiveMap: interiorTex, vertexColors: true, emissive: LUZ.color, emissiveIntensity: LUZ.cuarto.dia, roughness: 0.8 }), 'interior-local'), LUZ.cuarto.noche, LUZ.cuarto.dia),
      shopProps: night(selfLit(std({ vertexColors: true, emissive: LUZ.color, emissiveIntensity: LUZ.utileria.dia, roughness: 0.65, metalness: 0.1 }), 'utileria-local'), LUZ.utileria.noche, LUZ.utileria.dia),

      sign: night(std({ map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.7 }), 0.45),
      awning: std({ map: awningAtlas(), side: THREE.DoubleSide, roughness: 0.92 }),
      gres: photoMaterial('dirty_tiles', { uvMeters: 1, roughness: 0.6 }) ?? std({ color: 0x8a3b22, roughness: 0.6 }),
      granito: photoMaterial('granite_tile', { uvMeters: 1, roughness: 0.5 }) ?? std({ color: 0x777777, roughness: 0.5 }),
      zinc: photoMaterial('corrugated_iron_02', { uvMeters: 1, vertexColors: true, extra: { metalness: 0.4, side: THREE.DoubleSide } }) ?? std({ vertexColors: true, metalness: 0.4, roughness: 0.6, side: THREE.DoubleSide }),
    };
    m.shopTex = m.interior;
    m.relieve = m.trim;
    // Bases en la loma (render/baseBuilder.js): muro de contención de
    // concreto y enchape de piedra laja (el mismo programa de los muros: no
    // compila nada nuevo). UV en metros.
    m.muro = wall('concrete_wall_008');
    const stone = stoneVeneer();
    stone.repeat.set(1 / STONE_M, 1 / STONE_M);
    m.piedra = wall('concrete_wall_008');
    if (m.piedra.map) {
      m.piedra.map = stone;
      m.piedra.color.setRGB(1, 1, 1);
    } else m.piedra = std({ map: stone, vertexColors: true, roughness: 0.9 });
    // VIS-01: el ladrillo con más relieve (pega y bordes de cada ladrillo).
    for (const [k, id] of Object.entries(WALLS)) m[k] = wall(id, k.startsWith('brick') ? 1.75 : 1.1);
    return m;
  }

  // ------------------------------------------------------------ utilidades
  /**
   * Trozo de la casa `b`: "i,j/n:k,l" (trozo grande / zona cercana del
   * detalle). _g elige cuál según el material.
   */
  _chunkOf(b) {
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    const ci = Math.max(0, Math.floor((cx - MAP_MIN_X) / CHUNK));
    const cj = Math.max(0, Math.floor((cz - MAP_MIN_Z) / CHUNK));
    const ni = Math.max(0, Math.floor((cx - MAP_MIN_X) / NEAR));
    const nj = Math.max(0, Math.floor((cz - MAP_MIN_Z) / NEAR));
    const key = `${ci},${cj}`;
    const near = `n:${ni},${nj}`;
    for (const k of [key, near]) {
      let c = this.chunks.get(k);
      if (!c) this.chunks.set(k, (c = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, detail: [], mid: [], full: [], far: [], isFar: false }));
      c.minX = Math.min(c.minX, b.minX);
      c.maxX = Math.max(c.maxX, b.maxX);
      c.minZ = Math.min(c.minZ, b.minZ);
      c.maxZ = Math.max(c.maxZ, b.maxZ);
    }
    return `${key}/${near}`;
  }

  /**
   * Paredes simples de la casa `b` para cuando su trozo está lejos (null si
   * esta calidad no las usa): ladrillo si la casa es de ladrillo (`matKey`
   * de los edificios), si no pañete (CityRenderer.farWallMaterial): dos
   * llamadas por trozo a lo sumo.
   */
  farWalls(b, matKey) {
    if (!(this.farDist < Infinity)) return null;
    const chunk = this._chunkOf(b);
    return this._g(chunk.slice(0, chunk.indexOf('/')), FAR_KEY + (matKey.startsWith('brick') ? 'brick' : 'stucco'));
  }

  /** Celda de utilería de los locales que contiene el punto (x, z). */
  _cellOf(x, z) {
    const key = `c:${Math.floor((x - MAP_MIN_X) / CELL)},${Math.floor((z - MAP_MIN_Z) / CELL)}`;
    let c = this.cells.get(key);
    if (!c) this.cells.set(key, (c = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, meshes: [] }));
    c.minX = Math.min(c.minX, x - 4);
    c.maxX = Math.max(c.maxX, x + 4);
    c.minZ = Math.min(c.minZ, z - 4);
    c.maxZ = Math.max(c.maxZ, z + 4);
    return key;
  }

  _g(chunk, key) {
    const slash = chunk.indexOf('/');
    if (slash >= 0) chunk = DETAIL.has(key) || MID.has(key) ? chunk.slice(slash + 1) : chunk.slice(0, slash);
    const k = `${chunk}|${key}`;
    let g = this.groups.get(k);
    if (!g) this.groups.set(k, (g = new GeoBuilder()));
    return g;
  }

  // ------------------------------------------------------------ una casa
  /** Agrega la casa `b` con su distribución `L` (facadeLayout); `parapet` = muro de terraza. */
  add(b, L, parapet) {
    const chunk = this._chunkOf(b);
    const G = (key) => this._g(chunk, key);
    const f = L.face;
    const gy = b.groundY;
    const len = f.len;
    const top = L.height + parapet;
    const rng = makeRng(Math.floor((b.minX * 73 + b.minZ * 37) * 10));
    const P = (u, v, off = 0) => [f.x0 + f.rx * u + f.nx * off, gy + v, f.z0 + f.rz * u + f.nz * off];
    const N = [f.nx, 0, f.nz];
    const R = [f.rx, 0, f.rz];
    const L_ = [-f.rx, 0, -f.rz];
    const UP = [0, 1, 0];
    const DOWN = [0, -1, 0];
    const uOff = rng.range(0, 8);

    // Muro de la fachada principal y su color.
    const wallKey = L.wall === 'brick' ? `brick${L.variant}` : L.wall === 'plaster' ? `plaster${L.variant % 2}` : L.wall === 'tower' ? 'plaster0' : L.wall;
    const tint = rng.range(0.92, 1.05);
    // (el levantamiento trae el tinte del ladrillo real: L.brickTint)
    const wallColor = L.wall === 'brick' ? (L.brickTint ?? [tint, tint * rng.range(0.95, 1), tint * rng.range(0.92, 1)]) : b.color;
    const trimColor = L.wall === 'brick' || L.wall === 'tower' ? [0.74, 0.73, 0.7] : lighten(b.color, 1.02, 0.06);
    // Tinte del vidrio de la casa: gris oscuro, bronce, azul reflectivo o verdoso.
    const glassTint = rng.pick([[0.3, 0.34, 0.37], [0.42, 0.33, 0.24], [0.28, 0.38, 0.48], [0.3, 0.42, 0.38], [0.36, 0.38, 0.4]]);

    // Cuadrilátero plano sobre la fachada (u, v en metros; off hacia la calle).
    const fq = (g, u0, u1, v0, v1, off, uv, color) => face(g, [P(u0, v0, off), P(u1, v0, off), P(u1, v1, off), P(u0, v1, off)], N, uv ?? [[(uOff + u0), v0], [(uOff + u1), v0], [(uOff + u1), v1], [(uOff + u0), v1]], color);
    // Caja en coordenadas de fachada.
    // Caja orientada en coordenadas de fachada (u a lo largo, v alto, off hacia la calle).
    const fbox = (g, u0, u1, v0, v1, o0, o1, color, uvScale = 1) => {
      const k = 1 / uvScale;
      const du = (u1 - u0) * k;
      const dv = (v1 - v0) * k;
      const dd = (o1 - o0) * k;
      face(g, [P(u0, v0, o1), P(u1, v0, o1), P(u1, v1, o1), P(u0, v1, o1)], N, [[0, 0], [du, 0], [du, dv], [0, dv]], color);
      face(g, [P(u1, v0, o0), P(u0, v0, o0), P(u0, v1, o0), P(u1, v1, o0)], [-N[0], 0, -N[2]], [[0, 0], [du, 0], [du, dv], [0, dv]], color);
      face(g, [P(u1, v0, o1), P(u1, v0, o0), P(u1, v1, o0), P(u1, v1, o1)], R, [[0, 0], [dd, 0], [dd, dv], [0, dv]], color);
      face(g, [P(u0, v0, o0), P(u0, v0, o1), P(u0, v1, o1), P(u0, v1, o0)], L_, [[0, 0], [dd, 0], [dd, dv], [0, dv]], color);
      face(g, [P(u0, v1, o1), P(u1, v1, o1), P(u1, v1, o0), P(u0, v1, o0)], UP, [[0, 0], [du, 0], [du, dd], [0, dd]], color);
      face(g, [P(u0, v0, o0), P(u1, v0, o0), P(u1, v0, o1), P(u0, v0, o1)], DOWN, [[0, 0], [du, 0], [du, dd], [0, dd]], color);
    };
    // Relieve pegado al muro (VIS-01): caja de o = 0 a o1 sin la cara de atrás;
    // caras: f (frente), l / r (lados), t (arriba), b (abajo).
    const rbox = (u0, u1, v0, v1, o1, color, caras = 'flrtb') => {
      const g = G('relieve');
      const du = u1 - u0;
      const dv = v1 - v0;
      if (caras.includes('f')) face(g, [P(u0, v0, o1), P(u1, v0, o1), P(u1, v1, o1), P(u0, v1, o1)], N, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], color);
      if (caras.includes('r')) face(g, [P(u1, v0, o1), P(u1, v0, 0), P(u1, v1, 0), P(u1, v1, o1)], R, [[0, 0], [o1, 0], [o1, dv], [0, dv]], color);
      if (caras.includes('l')) face(g, [P(u0, v0, 0), P(u0, v0, o1), P(u0, v1, o1), P(u0, v1, 0)], L_, [[0, 0], [o1, 0], [o1, dv], [0, dv]], color);
      if (caras.includes('t')) face(g, [P(u0, v1, o1), P(u1, v1, o1), P(u1, v1, 0), P(u0, v1, 0)], UP, [[0, 0], [du, 0], [du, o1], [0, o1]], color);
      if (caras.includes('b')) face(g, [P(u0, v0, 0), P(u1, v0, 0), P(u1, v0, o1), P(u0, v0, o1)], DOWN, [[0, 0], [du, 0], [du, o1], [0, o1]], color);
    };
    // Muro con huecos: franjas verticales entre los bordes de los huecos.
    const wallWithHoles = (g, holes, vMin, vMax, off, color) => {
      const us = [0, len];
      for (const h of holes) us.push(Math.max(0, h.u0), Math.min(len, h.u1));
      us.sort((a, c) => a - c);
      for (let i = 0; i < us.length - 1; i++) {
        const ua = us[i];
        const ub = us[i + 1];
        if (ub - ua < 1e-4) continue;
        const mid = (ua + ub) / 2;
        const spans = holes.filter((h) => h.u0 < mid && h.u1 > mid).map((h) => [h.v0, h.v1]).sort((a, c) => a[0] - c[0]);
        let v = vMin;
        for (const [a, c] of spans) {
          if (a > v) fq(g, ua, ub, v, Math.min(a, vMax), off, null, color);
          v = Math.max(v, c);
          if (v >= vMax) break;
        }
        if (vMax > v) fq(g, ua, ub, v, vMax, off, null, color);
      }
    };
    // Jambas del vano (hacia adentro, profundidad D).
    const reveal = (o, D, color, bottom = true) => {
      const g = G('trim');
      face(g, [P(o.u0, o.v0, 0), P(o.u0, o.v0, -D), P(o.u0, o.v1, -D), P(o.u0, o.v1, 0)], R, [[0, o.v0], [D, o.v0], [D, o.v1], [0, o.v1]], color);
      face(g, [P(o.u1, o.v0, 0), P(o.u1, o.v0, -D), P(o.u1, o.v1, -D), P(o.u1, o.v1, 0)], L_, [[0, o.v0], [D, o.v0], [D, o.v1], [0, o.v1]], color);
      face(g, [P(o.u0, o.v1, 0), P(o.u1, o.v1, 0), P(o.u1, o.v1, -D), P(o.u0, o.v1, -D)], DOWN, [[o.u0, 0], [o.u1, 0], [o.u1, D], [o.u0, D]], color);
      if (bottom) face(g, [P(o.u0, o.v0, 0), P(o.u1, o.v0, 0), P(o.u1, o.v0, -D), P(o.u0, o.v0, -D)], UP, [[o.u0, 0], [o.u1, 0], [o.u1, D], [o.u0, D]], color);
    };
    // Rectángulo de un atlas mapeado a un cuadrilátero.
    const atlasUv = ([a0, b0, a1, b1]) => [[a0, b0], [a1, b0], [a1, b1], [a0, b1]];
    // Espacio libre (m) a la izquierda y a la derecha de un vano (hasta otro vano o el borde).
    const holgura = (o) => {
      let l = o.u0;
      let r = len - o.u1;
      for (const p of L.openings) {
        if (p === o || p.v1 <= o.v0 - 0.25 || p.v0 >= o.v1 + 0.25) continue;
        if (p.u1 <= o.u0 + 1e-3) l = Math.min(l, o.u0 - p.u1);
        else if (p.u0 >= o.u1 - 1e-3) r = Math.min(r, p.u0 - o.u1);
      }
      return [l, r];
    };
    // VIS-01: dintel (y jambas) con volumen alrededor de un vano: antes solo el
    // hueco y su jamba hacia adentro, sin nada que volara del muro.
    const marcoVano = (o, ancho, alto, vuelo, jambas) => {
      const [hl, hr] = holgura(o);
      const wl = Math.min(ancho, hl / 2 - 0.01);
      const wr = Math.min(ancho, hr / 2 - 0.01);
      if (o.v1 + alto < top - 0.12) rbox(o.u0 - Math.max(0, wl), o.u1 + Math.max(0, wr), o.v1, o.v1 + alto, vuelo, trimColor, 'flrtb');
      if (!jambas) return;
      const j = jambas === true ? vuelo : jambas;
      if (wl > 0.025) rbox(o.u0 - wl, o.u0, o.v0, o.v1, j, trimColor, 'flr');
      if (wr > 0.025) rbox(o.u1, o.u1 + wr, o.v0, o.v1, j, trimColor, 'flr');
    };

    // ---- muro principal con los huecos, culatas y trasera en ladrillo
    wallWithHoles(G(wallKey), L.openings, 0, top, 0, wallColor);
    const sideKey = L.wall === 'tower' ? 'plaster0' : `brick${(L.variant + 1) % 3}`;
    const sideColor = L.wall === 'tower' ? b.color : [1, 1, 1];
    // (Un costado lateral que da a la calle se arma aparte, con sus ventanas: ver abajo.)
    for (const side of L.lateral ? [] : ['N', 'S', 'W', 'E']) {
      if (side === L.side || L.laterales?.some((q) => q.side === side)) continue;
      const s = faceFrame(b, side);
      G(sideKey).wall(s.x0, s.z0, s.nx, s.nz, s.len, gy, b.topY + parapet, 1, sideColor, rng.range(0, 5), gy);
    }

    // ---- vanos
    for (const o of L.openings) {
      if (o.kind === 'window' || o.kind === 'balconyDoor') {
        const D = 0.14;
        reveal(o, D, trimColor, true);
        if (o.lit) {
          // Qué se ve adentro y qué tan fuerte (por la posición de la ventana: no gasta el rng de la casa).
          const h = ventanaHash(P(o.u0, o.v0, 0));
          const k = Math.floor(h * VENTANA_SLOTS) % VENTANA_SLOTS;
          const luz = 0.7 + 0.3 * ((h * 7.31) % 1);
          const c = o.cool ? LIT_COOL : LIT_WARM;
          fq(G('glassLit'), o.u0, o.u1, o.v0, o.v1, -D + 0.01, atlasUv(slot(k, VENTANA_SLOTS, 1)), [c[0] * luz, c[1] * luz, c[2] * luz]);
        }
        else fq(G('glass'), o.u0, o.u1, o.v0, o.v1, -D + 0.01, [[0, 0], [1, 0], [1, 1], [0, 1]], glassTint);
        // Marco de aluminio con división central (corrediza).
        const fc = FRAME_COLORS[o.frame];
        const fw = 0.05;
        const fo = -D + 0.045;
        const fr = G('detail');
        fq(fr, o.u0, o.u1, o.v0, o.v0 + fw, fo, null, fc);
        fq(fr, o.u0, o.u1, o.v1 - fw, o.v1, fo, null, fc);
        fq(fr, o.u0, o.u0 + fw, o.v0, o.v1, fo, null, fc);
        fq(fr, o.u1 - fw, o.u1, o.v0, o.v1, fo, null, fc);
        const mid = (o.u0 + o.u1) / 2;
        if (o.u1 - o.u0 > 0.8) fq(fr, mid - 0.025, mid + 0.025, o.v0, o.v1, fo, null, fc);
        if (o.kind === 'balconyDoor') fq(fr, o.u0, o.u1, o.v0 + 0.95, o.v0 + 1.0, fo, null, fc);
        if (o.curtain) {
          const cw = (o.u1 - o.u0) * o.curtain.frac;
          const cu0 = o.curtain.left ? o.u0 + fw : o.u1 - fw - cw;
          fq(G('detail'), cu0, cu0 + cw, o.v0 + fw, o.v1 - fw, -D + 0.03, null, CURTAIN_COLORS[o.curtain.color]);
        }
        // Dintel de concreto que vuela 3 cm (en ladrillo) o moldura alrededor (repello).
        marcoVano(o, 0.08, 0.12, 0.03, L.wall === 'brick' ? false : 0.02);
        if (o.kind === 'window') {
          // Alféizar de concreto.
          fbox(G('trim'), o.u0 - 0.07, o.u1 + 0.07, o.v0 - 0.06, o.v0, -0.02, 0.06, trimColor);
          if (o.grille >= 0) {
            const uv = atlasUv(slot(o.grille, GRILLE_SLOTS, 1));
            fq(G('grille'), o.u0 - 0.04, o.u1 + 0.04, o.v0 - 0.02, o.v1 + 0.04, 0.035, uv, METAL_COLORS[L.metalColor]);
          }
        }
      } else if (o.kind === 'door' || o.kind === 'garage') {
        const D = o.kind === 'door' ? 0.16 : 0.12;
        reveal(o, D, trimColor, false);
        if (o.glass) {
          fq(G('glass'), o.u0, o.u1, o.v0, o.v1, -D + 0.01, [[0, 0], [1, 0], [1, 1], [0, 1]], glassTint);
          const fc = FRAME_COLORS[3];
          fq(G('detail'), (o.u0 + o.u1) / 2 - 0.03, (o.u0 + o.u1) / 2 + 0.03, o.v0, o.v1, -D + 0.04, null, fc);
        } else {
          const s = o.kind === 'garage' ? 5 : o.design % (DOOR_SLOTS - 1);
          const dc = o.rgb ?? METAL_COLORS[o.color];
          fq(G('door'), o.u0, o.u1, o.v0, o.v1, -D + 0.01, atlasUv(slot(s, DOOR_SLOTS, 1)), dc);
          // VIS-01: la hoja con volumen: marco de ángulo alrededor, manija y,
          // en el portón, los nervios de la lámina (antes solo la textura).
          const mc = dc.map((c) => c * 0.78);
          const d0 = -D + 0.01;
          const d1 = -D + 0.045;
          fbox(G('detail'), o.u0, o.u0 + 0.045, o.v0, o.v1, d0, d1, mc);
          fbox(G('detail'), o.u1 - 0.045, o.u1, o.v0, o.v1, d0, d1, mc);
          fbox(G('detail'), o.u0 + 0.045, o.u1 - 0.045, o.v1 - 0.045, o.v1, d0, d1, mc);
          if (o.kind === 'garage') {
            for (let v = o.v0 + 0.3; v < o.v1 - 0.25; v += 0.34) fbox(G('detail'), o.u0 + 0.045, o.u1 - 0.045, v, v + 0.035, d0, d0 + 0.018, mc);
          } else {
            const hu = o.u1 - o.u0 > 1.3 ? (o.u0 + o.u1) / 2 - 0.07 : o.u1 - 0.13;
            fbox(G('detail'), hu - 0.016, hu + 0.016, o.v0 + 0.92, o.v0 + 1.1, d0, d0 + 0.065, [0.72, 0.71, 0.68]);
            fbox(G('detail'), hu - 0.03, hu + 0.03, o.v0 + 0.84, o.v0 + 0.9, d0, d0 + 0.025, [0.72, 0.71, 0.68]);
          }
        }
        // Jambas y dintel que vuelan del muro alrededor del vano.
        marcoVano(o, o.kind === 'door' ? 0.1 : 0.08, o.kind === 'door' ? 0.16 : 0.14, 0.045, true);
        // Escalón de la puerta.
        if (o.kind === 'door') fbox(G('trim'), o.u0 - 0.05, o.u1 + 0.05, -0.02, 0.08, -D, 0.22, [0.62, 0.6, 0.57]);
      } else if (o.kind === 'shop') {
        this._shop(G, P, N, R, L_, fq, fbox, reveal, o, L, trimColor, rng);
      }
    }

    // ---- zócalo: enchape de gres o granito, o franja pintada de otro color
    if (L.zocalo) {
      const holes = L.openings.filter((o) => o.floor === 0 && o.v0 < L.zocalo.h);
      if (L.zocalo.kind === 'pintado') {
        const key = L.wall === 'brick' ? 'paintedBrick' : wallKey;
        wallWithHoles(G(key), holes, 0, L.zocalo.h, 0.008, L.zocalo.rgb ?? ZOCALO_COLORS[L.zocalo.color]);
      } else {
        wallWithHoles(G(L.zocalo.kind === 'gres' ? 'gres' : 'granito'), holes, 0, L.zocalo.h, 0.014, null);
        fbox(G('trim'), 0, len, L.zocalo.h - 0.01, L.zocalo.h + 0.02, 0, 0.03, trimColor);
      }
    }

    // ---- tubería amarilla del gas: sube al contador y corre por la fachada
    if (L.gas) {
      const y = [0.93, 0.76, 0.08];
      const gp = G('detail');
      fbox(gp, 0.35, len - 0.35, L.gas.v - 0.025, L.gas.v + 0.025, 0.03, 0.08, y);
      fbox(gp, L.gas.u - 0.025, L.gas.u + 0.025, 0.05, L.gas.v + 0.025, 0.03, 0.08, y);
    }

    // ---- alero de teja de zinc sobre la fachada
    if (L.eave) {
      const zc = L.eaveColor ?? rng.pick([[0.78, 0.36, 0.25], [0.62, 0.64, 0.66], [0.52, 0.3, 0.2]]);
      const zk = G('zinc');
      face(zk, [P(-0.1, top, 0), P(len + 0.1, top, 0), P(len + 0.1, top - 0.16, 0.7), P(-0.1, top - 0.16, 0.7)], [f.nx * 0.22, 0.97, f.nz * 0.22], [[0, 0], [len + 0.2, 0], [len + 0.2, 0.72], [0, 0.72]], zc);
      fbox(G('trim'), -0.05, len + 0.05, top - 0.22, top - 0.16, 0.62, 0.7, [0.35, 0.3, 0.26]);
      // Canes de madera bajo el alero (levantamiento: "teja de barro con alero y canes de madera").
      if (L.eaveCanes) for (let u = 0.3; u < len - 0.2; u += 0.6) fbox(G('trim'), u - 0.04, u + 0.04, top - 0.3, top - 0.16, 0, 0.66, [0.4, 0.25, 0.14]);
    }

    // ---- alero de lámina sobre el andén (levantamiento): teja metálica inclinada,
    // frente de lámina, viga de tubo al borde y tirantes de tubo a la pared
    if (L.aleroAnden) {
      const { v, depth } = L.aleroAnden;
      const gris = [0.66, 0.68, 0.7];
      face(G('zinc'), [P(-0.05, v, 0), P(len + 0.05, v, 0), P(len + 0.05, v - 0.28, depth), P(-0.05, v - 0.28, depth)], [f.nx * 0.17, 0.98, f.nz * 0.17], [[0, 0], [len + 0.1, 0], [len + 0.1, depth], [0, depth]], gris);
      fbox(G('trim'), -0.05, len + 0.05, v - 0.42, v - 0.26, depth - 0.03, depth, gris);
      const tubo = [0.35, 0.36, 0.38];
      fbox(G('detail'), -0.05, len + 0.05, v - 0.34, v - 0.28, depth - 0.1, depth - 0.04, tubo);
      for (let u = 0.4; u < len - 0.2; u += Math.max(1.6, (len - 0.8) / Math.max(1, Math.round((len - 0.8) / 2.4)))) {
        // Tirante: de la pared (0,9 m más abajo) a la viga del borde, en tramos.
        for (let k = 0; k < 6; k++) {
          const t0 = k / 6;
          const t1 = (k + 1) / 6;
          fbox(G('detail'), u - 0.025, u + 0.025, v - 1.2 + 0.9 * t0, v - 1.2 + 0.9 * t1, (depth - 0.1) * t0, (depth - 0.1) * t1 + 0.05, tubo);
        }
      }
    }

    // ---- enchape cerámico (levantamiento): franja bajo la placa del segundo piso
    if (L.enchape && L.floors >= 2) {
      const v1 = L.floorH - FACADE.band / 2 - 0.02;
      const v0 = Math.max(FACADE.shopH + 0.05, v1 - 0.6);
      if (v1 - v0 > 0.15) this._tiles(G, fq, 0.05, len - 0.05, v0, v1, 0.012, L.enchape);
    }
    // Columnas del local enchapadas, a lado y lado de la vitrina.
    if (L.shop?.columnas) {
      const o = L.shop;
      for (const [a, c] of [[o.u0 - 0.34, o.u0 - 0.02], [o.u1 + 0.02, o.u1 + 0.34]]) {
        if (a < 0.02 || c > len - 0.02) continue;
        this._tiles(G, fq, a, c, 0, o.h ?? FACADE.shopH, 0.012, o.columnas, 0.16);
      }
    }

    // ---- antena parabólica
    if (L.dish) {
      const { u, v } = L.dish;
      const col = L.dish.red ? [0.78, 0.12, 0.1] : [0.82, 0.83, 0.84];
      const g = G('detail');
      fbox(g, u - 0.03, u + 0.03, v - 0.3, v + 0.05, 0, 0.3, [0.4, 0.4, 0.42]);
      // Plato: octágono inclinado hacia arriba y hacia la calle.
      const c = P(u, v + 0.15, 0.42);
      const rad = 0.34;
      const up = 0.45;
      const pts = [];
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const du = Math.cos(a) * rad;
        const dv = Math.sin(a) * rad;
        pts.push([c[0] + f.rx * du - f.nx * dv * up, c[1] + dv * 0.9, c[2] + f.rz * du - f.nz * dv * up]);
      }
      const dn = [f.nx * 0.9, 0.45, f.nz * 0.9];
      const back = [-dn[0], -dn[1], -dn[2]];
      for (let k = 0; k < 8; k++) {
        const a = pts[k];
        const b2 = pts[(k + 1) % 8];
        const cc = [c[0] - f.nx * 0.06, c[1], c[2] - f.nz * 0.06];
        g.tri(cc, a, b2, dn, [[0.5, 0.5], [0, 0], [1, 0]], col);
        g.tri(cc, b2, a, back, [[0.5, 0.5], [1, 0], [0, 0]], col);
      }
    }

    // ---- VIS-01: cornisa de dos escalones en el remate del muro de la terraza
    // (sin alero) y, en las casas repelladas sin vigas a la vista, una moldura
    // entre pisos que corta alrededor de los vanos.
    if (parapet > 0 && !L.eave && top > 2.4) {
      rbox(0, len, top - 0.09, top + 0.025, 0.085, trimColor, 'flrtb');
      rbox(0, len, top - 0.16, top - 0.09, 0.045, trimColor, 'flrb');
    }
    if (!L.frame && L.wall !== 'brick' && L.floors >= 2) {
      for (let fl = 1; fl < L.floors; fl++) {
        const v = fl * L.floorH;
        const cortes = L.openings.filter((o) => o.v0 < v + 0.16 && o.v1 + 0.16 > v - 0.04).map((o) => [o.u0 - 0.12, o.u1 + 0.12]).sort((a, c) => a[0] - c[0]);
        let u = 0;
        for (const [a, c] of [...cortes, [len, len]]) {
          if (a - u > 0.3) rbox(u, Math.min(a, len), v - 0.045, v + 0.045, 0.03, trimColor, 'flrtb');
          u = Math.max(u, c);
        }
      }
    }

    // ---- vigas de borde de placa y columnas de concreto a la vista
    if (L.frame) {
      const bc = L.wall === 'brick' ? [0.7, 0.69, 0.66] : trimColor;
      for (let fl = 1; fl <= L.floors; fl++) {
        const v = fl * L.floorH;
        fbox(G('trim'), 0, len, v - FACADE.band / 2, v + FACADE.band / 2, 0, 0.045, bc);
      }
      fbox(G('trim'), 0, FACADE.column, 0, top, 0, 0.035, bc);
      fbox(G('trim'), len - FACADE.column, len, 0, top, 0, 0.035, bc);
    }

    // ---- balcones
    for (const bal of L.balconies) {
      // (Vuelo real del catastro si lo trae; si no, el de siempre.)
      const depth = bal.depth ?? 0.95;
      fbox(G('trim'), bal.u0, bal.u1, bal.v - 0.14, bal.v + 0.03, 0, depth, trimColor);
      // VIS-03: canto de la losa con gotero (un labio más claro que sobresale abajo).
      fbox(G('trim'), bal.u0 - 0.03, bal.u1 + 0.03, bal.v - 0.17, bal.v - 0.09, depth - 0.03, depth + 0.03, lighten(trimColor, 1.08, 0.03));
      const hr = 1.0;
      // Barandas del levantamiento: vidrio, antepecho macizo o madera (con materas).
      if (bal.rail === 'vidrio' || bal.rail === 'macizo' || bal.rail === 'madera' || bal.rail === 'balaustres') {
        this._railing(G, fbox, fq, bal, depth, hr, trimColor, wallColor, glassTint, rng);
        continue;
      }
      const dark = bal.railColor ?? [0.14, 0.15, 0.16];
      // VIS-03: pasamanos grueso que vuela un poco, travesaño de abajo, parales
      // en las esquinas y cada ~1,3 m (antes solo un listón de 5 cm y barras).
      fbox(G('detail'), bal.u0 - 0.01, bal.u1 + 0.01, bal.v + hr - 0.06, bal.v + hr + 0.01, depth - 0.08, depth + 0.015, dark);
      fbox(G('detail'), bal.u0 - 0.01, bal.u0 + 0.06, bal.v + hr - 0.06, bal.v + hr + 0.01, 0, depth, dark);
      fbox(G('detail'), bal.u1 - 0.06, bal.u1 + 0.01, bal.v + hr - 0.06, bal.v + hr + 0.01, 0, depth, dark);
      fbox(G('detail'), bal.u0, bal.u1, bal.v + 0.07, bal.v + 0.11, depth - 0.055, depth - 0.01, dark);
      const np = Math.max(1, Math.round((bal.u1 - bal.u0) / 1.3));
      for (let k = 0; k <= np; k++) {
        const u = bal.u0 + ((bal.u1 - bal.u0 - 0.05) * k) / np;
        fbox(G('detail'), u, u + 0.05, bal.v + 0.03, bal.v + hr - 0.05, depth - 0.06, depth - 0.005, dark);
      }
      const bars = G('railingBars');
      const nb = Math.round((bal.u1 - bal.u0) / 0.25);
      fq(bars, bal.u0, bal.u1, bal.v + 0.03, bal.v + hr, depth - 0.03, [[0, 0], [nb, 0], [nb, 1], [0, 1]]);
      const ns = Math.round(depth / 0.25);
      face(bars, [P(bal.u0 + 0.02, bal.v + 0.03, 0), P(bal.u0 + 0.02, bal.v + 0.03, depth), P(bal.u0 + 0.02, bal.v + hr, depth), P(bal.u0 + 0.02, bal.v + hr, 0)], L_, [[0, 0], [ns, 0], [ns, 1], [0, 1]]);
      face(bars, [P(bal.u1 - 0.02, bal.v + 0.03, 0), P(bal.u1 - 0.02, bal.v + 0.03, depth), P(bal.u1 - 0.02, bal.v + hr, depth), P(bal.u1 - 0.02, bal.v + hr, 0)], R, [[0, 0], [ns, 0], [ns, 1], [0, 1]]);
      // Ropa (toallas, sábanas) colgada sobre la baranda.
      if (L.laundry && rng.chance(0.7)) {
        let cu = bal.u0 + rng.range(0.1, 0.5);
        while (cu < bal.u1 - 0.5) {
          const cw = rng.range(0.35, 0.8);
          if (cu + cw > bal.u1 - 0.1) break;
          const drop = rng.range(0.35, 0.7);
          fq(G('detail'), cu, cu + cw, bal.v + hr - drop, bal.v + hr + 0.02, depth + 0.015, null, CURTAIN_COLORS[rng.int(0, CURTAIN_COLORS.length - 1)]);
          cu += cw + rng.range(0.15, 0.6);
        }
      }
    }

    // ---- contador de energía junto a la puerta
    if (L.meter) {
      const { u, v } = L.meter;
      fbox(G('detail'), u - 0.16, u + 0.16, v - 0.21, v + 0.21, 0, 0.13, [0.62, 0.64, 0.66]);
    }

    // ---- costados de esquina que dan a la calle (facades.js lateralesDe):
    // la misma fachada (muro, zócalo, vigas) con solo ventanas.
    for (const q of L.laterales ?? []) {
      this.add(b, { ...L, side: q.side, face: q.face, openings: q.openings, lateral: true, laterales: null, balconies: [], shop: null, meter: null, gas: null, dish: null, eave: false, aleroAnden: null, enchape: null, laundry: false }, parapet);
    }
  }

  /**
   * Baranda de balcón que no es de barrotes (levantamiento): panel de vidrio
   * con pasamanos de aluminio, antepecho macizo del color de la fachada, o
   * madera (pasamanos, balaustres y, si se anotaron, materas encima).
   */
  _railing(G, fbox, fq, bal, depth, hr, trimColor, wallColor, glassTint, rng) {
    const { u0, u1, v } = bal;
    if (bal.rail === 'vidrio') {
      const al = [0.78, 0.8, 0.82];
      const t = [glassTint[0] * 1.3, glassTint[1] * 1.3, glassTint[2] * 1.3];
      fq(G('glass'), u0 + 0.04, u1 - 0.04, v + 0.08, v + hr - 0.06, depth - 0.04, [[0, 0], [1, 0], [1, 1], [0, 1]], t);
      fbox(G('detail'), u0, u1, v + hr - 0.05, v + hr, depth - 0.06, depth, al);
      for (const u of [u0, u1 - 0.04]) {
        fbox(G('detail'), u, u + 0.04, v + 0.03, v + hr, 0, 0.04, al);
        fbox(G('detail'), u, u + 0.04, v + 0.03, v + hr, depth - 0.06, depth - 0.02, al);
        fbox(G('detail'), u, u + 0.04, v + hr - 0.05, v + hr, 0, depth, al);
      }
      return;
    }
    if (bal.rail === 'macizo') {
      const c = wallColor;
      fbox(G('trim'), u0, u1, v + 0.03, v + hr, depth - 0.1, depth, c);
      fbox(G('trim'), u0, u0 + 0.1, v + 0.03, v + hr, 0, depth, c);
      fbox(G('trim'), u1 - 0.1, u1, v + 0.03, v + hr, 0, depth, c);
      fbox(G('trim'), u0 - 0.02, u1 + 0.02, v + hr, v + hr + 0.05, depth - 0.12, depth + 0.02, trimColor);
      return;
    }
    if (bal.rail === 'balaustres') {
      // Balaustrada blanca: base, pasamanos y balaustres torneados (cuerpo y anillo) cada 0,2 m.
      const w = [0.93, 0.92, 0.89];
      fbox(G('trim'), u0, u1, v + 0.03, v + 0.18, depth - 0.14, depth, w);
      fbox(G('trim'), u0 - 0.02, u1 + 0.02, v + hr - 0.09, v + hr, depth - 0.16, depth + 0.02, w);
      for (let u = u0 + 0.08; u < u1 - 0.08; u += 0.2) {
        fbox(G('trim'), u - 0.035, u + 0.035, v + 0.18, v + hr - 0.09, depth - 0.11, depth - 0.04, w);
        fbox(G('trim'), u - 0.055, u + 0.055, v + 0.42, v + 0.52, depth - 0.13, depth - 0.02, w);
      }
      for (const u of [u0, u1 - 0.12]) fbox(G('trim'), u, u + 0.12, v + 0.03, v + hr, 0, depth, w);
      return;
    }
    // Madera: pasamanos, zócalo y balaustres cada 0,14 m.
    const wood = [0.42, 0.26, 0.14];
    fbox(G('trim'), u0, u1, v + hr - 0.07, v + hr, depth - 0.08, depth, wood);
    fbox(G('trim'), u0, u1, v + 0.05, v + 0.12, depth - 0.07, depth - 0.01, wood);
    for (let u = u0 + 0.04; u < u1 - 0.04; u += 0.14) fbox(G('trim'), u, u + 0.04, v + 0.12, v + hr - 0.07, depth - 0.06, depth - 0.02, wood);
    for (const u of [u0, u1 - 0.07]) fbox(G('trim'), u, u + 0.07, v + 0.03, v + hr, 0, depth, wood);
    if (bal.materas) {
      // Materas de barro sobre el pasamanos, con su mata.
      for (let u = u0 + 0.35; u < u1 - 0.3; u += rng.range(0.55, 0.85)) {
        fbox(G('trim'), u - 0.1, u + 0.1, v + hr, v + hr + 0.16, depth - 0.1, depth + 0.04, [0.62, 0.3, 0.18]);
        fbox(G('detail'), u - 0.13, u + 0.13, v + hr + 0.16, v + hr + 0.36, depth - 0.12, depth + 0.07, [0.22, 0.45, 0.2]);
      }
    }
  }

  /** Enchape cerámico en cuadros de `s` m (ajedrez de dos colores o liso) sobre el rectángulo u0..u1 × v0..v1. */
  _tiles(G, fq, u0, u1, v0, v1, off, ench, s = 0.2) {
    const cs = ench.colors.length ? ench.colors : [[0.75, 0.14, 0.13]];
    if (!ench.ajedrez || cs.length < 2) {
      fq(G('trim'), u0, u1, v0, v1, off, null, cs[0]);
      return;
    }
    const nu = Math.max(1, Math.round((u1 - u0) / s));
    const nv = Math.max(1, Math.round((v1 - v0) / s));
    const du = (u1 - u0) / nu;
    const dv = (v1 - v0) / nv;
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) fq(G('trim'), u0 + i * du, u0 + (i + 1) * du, v0 + j * dv, v0 + (j + 1) * dv, off, null, cs[(i + j) % 2]);
  }

  /** Local comercial: cortina enrollable a medio subir, interior, mostrador, nevera, aviso y toldo. */
  _shop(G, P, N, R, L_, fq, fbox, reveal, o, L, trimColor, rng) {
    const shop = L.shop;
    const mid = P((o.u0 + o.u1) / 2, 0);
    this.shops.push({ name: shop.name, kind: shop.interior, x: mid[0], y: mid[1], z: mid[2], nx: N[0], nz: N[2], w: o.u1 - o.u0 });
    const D = 0.22;
    // (Los comercios del día a día, access 'local', conservan su vitrina, su aviso y su toldo: ver más abajo.)
    if (shop.access && shop.access !== 'local') {
      // Local al que se entra (sim/interiors.js): el vano queda libre (la
      // puerta doble, la cortina, la marquesina y el salón los pone
      // render/interiorBuilder.js) y el aviso de neón es grande, centrado
      // donde irían las ventanas del segundo piso.
      reveal(o, D, trimColor, false);
      const si = shop.sign >= 0 ? shop.sign : Math.max(0, SIGN_NAMES.findIndex(([n]) => n === shop.name));
      const uvS = slot(si, SIGN_COLS, SIGN_ROWS);
      const big = shop.access === 'grande';
      const sBot = o.v1 + 0.82;
      const hgt = Math.max(0.6, Math.min((L.face.len - 0.8) / 4, big ? 2.05 : 1.45, L.floorH * 2 - sBot - 0.15));
      const c = (o.u0 + o.u1) / 2;
      const s0 = c - hgt * 2;
      const s1 = c + hgt * 2;
      fq(G('sign'), s0, s1, sBot, sBot + hgt, 0.1, [[uvS[0], uvS[1]], [uvS[2], uvS[1]], [uvS[2], uvS[3]], [uvS[0], uvS[3]]]);
      fbox(G('detail'), s0 - 0.09, s1 + 0.09, sBot - 0.09, sBot + hgt + 0.09, 0, 0.09, [0.05, 0.05, 0.06]);
      return;
    }
    // Fondo del cuarto: en la loma se acorta si no cabe el hueco (sim/buildingBases.js).
    const depth = shop.depth ?? 3.2;
    const w = o.u1 - o.u0;
    const h = o.v1 - o.v0;
    reveal(o, D, trimColor, false);
    const kind = INTERIOR_KINDS.includes(shop.interior) ? shop.interior : 'tienda';
    const atlasUv = (r) => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
    // Recorte de una casilla: fracción `fu` del ancho (centrada o desde un lado) y `fv` del alto.
    const crop = (r, fu, fv = 1, from = 0.5) => {
      const du = (r[2] - r[0]) * Math.min(1, fu);
      const u0 = r[0] + (r[2] - r[0] - du) * from;
      return [u0, r[1], u0 + du, r[1] + (r[3] - r[1]) * Math.min(1, fv)];
    };
    // ---- el cuarto (siempre visible): fondo, paredes, piso y techo pintados
    const g = G('interior');
    const tint = rng.pick([[1, 1, 1], [1, 0.97, 0.9], [0.95, 1, 0.95], [0.94, 0.97, 1], [1, 0.95, 0.94]]);
    // Comercio al que se entra (access 'local'): el cuarto, la utilería y la
    // cortina los pone render/localInteriors.js (el interior de verdad, el
    // cuarto de lejos y la cortina que baja de noche); aquí quedan las guías,
    // el aviso y el toldo. (El azar se gasta igual: la fachada no cambia.)
    if (shop.access === 'local') {
      if (!FLOORS[kind]) rng.pick(['piso-rojo', 'piso-granito']);
      this._shopFront(G, P, N, fq, fbox, o, L, shop);
      return;
    }
    face(g, [P(o.u0, 0, -depth), P(o.u1, 0, -depth), P(o.u1, h, -depth), P(o.u0, h, -depth)], N, atlasUv(crop(ATLAS[`back:${kind}`], w / BACK_M)), tint);
    const fs = (depth - D) / SIDE_M;
    face(g, [P(o.u0, 0, -D), P(o.u0, 0, -depth), P(o.u0, h, -depth), P(o.u0, h, -D)], R, atlasUv(crop(ATLAS[`side:${kind}`], fs, 1, 0)), tint);
    const rs = crop(ATLAS[`side:${kind}`], fs, 1, 1);
    face(g, [P(o.u1, 0, -D), P(o.u1, 0, -depth), P(o.u1, h, -depth), P(o.u1, h, -D)], L_, atlasUv([rs[2], rs[1], rs[0], rs[3]]), tint);
    const floor = FLOORS[kind] ?? rng.pick(['piso-rojo', 'piso-granito']);
    face(g, [P(o.u0, 0.01, -D), P(o.u1, 0.01, -D), P(o.u1, 0.01, -depth), P(o.u0, 0.01, -depth)], [0, 1, 0], atlasUv(crop(ATLAS[floor], w / 4, (depth - D) / 4)));
    face(g, [P(o.u0, h, -D), P(o.u1, h, -D), P(o.u1, h, -depth), P(o.u0, h, -depth)], [0, -1, 0], atlasUv(ATLAS.techo));
    // ---- utilería 3D (solo de cerca): celdas propias
    const inner = P((o.u0 + o.u1) / 2, 0, -depth / 2);
    const cell = this._cellOf(inner[0], inner[2]);
    const GP = this._g(cell, 'shopProps');
    const GT = this._g(cell, 'shopTex');
    const X = o.u0;
    const FW = [N[0], 0, N[2]];
    const api = {
      // Caja sin cara de atrás ni de abajo (no se ven desde la calle).
      box: (u0, u1, v0, v1, d0, d1, c) => {
        const a = X + u0;
        const b = X + u1;
        face(GP, [P(a, v0, -d0), P(b, v0, -d0), P(b, v1, -d0), P(a, v1, -d0)], FW, [[0, 0], [1, 0], [1, 1], [0, 1]], c);
        face(GP, [P(b, v0, -d0), P(b, v0, -d1), P(b, v1, -d1), P(b, v1, -d0)], R, [[0, 0], [1, 0], [1, 1], [0, 1]], c);
        face(GP, [P(a, v0, -d1), P(a, v0, -d0), P(a, v1, -d0), P(a, v1, -d1)], L_, [[0, 0], [1, 0], [1, 1], [0, 1]], c);
        face(GP, [P(a, v1, -d0), P(b, v1, -d0), P(b, v1, -d1), P(a, v1, -d1)], UP_, [[0, 0], [1, 0], [1, 1], [0, 1]], c);
        if (v0 > 1.6) face(GP, [P(a, v0, -d0), P(b, v0, -d0), P(b, v0, -d1), P(a, v0, -d1)], DOWN_, [[0, 0], [1, 0], [1, 1], [0, 1]], c);
      },
      front: (name, u0, u1, v0, v1, d, c = WHITE) => fq(GT, X + u0, X + u1, v0, v1, -d, atlasUv(ATLAS[name]), c),
      side: (name, u, v0, v1, d0, d1, dir, c = WHITE) => {
        const r = ATLAS[name];
        const uv = dir > 0 ? atlasUv(r) : atlasUv([r[2], r[1], r[0], r[3]]);
        face(GT, [P(X + u, v0, -d0), P(X + u, v0, -d1), P(X + u, v1, -d1), P(X + u, v1, -d0)], dir > 0 ? R : L_, uv, c);
      },
    };
    shopProps(api, kind, w, depth, makeRng(Math.floor(Math.abs(inner[0] * 131 + inner[2] * 71))));
    // Cortina metálica: guías a los lados y la lámina enrollada a medio subir.
    const sc = shop.shutterRgb ?? METAL_COLORS[shop.shutterColor] ?? METAL_COLORS[4];
    const shutterTop = o.v1;
    const shutterBottom = o.v1 - Math.max(0.25, shop.shutter * h);
    fq(G('shutter'), o.u0, o.u1, shutterBottom, shutterTop, -0.05, null, lighten(sc, 1, 0.25));
    this._shopFront(G, P, N, fq, fbox, o, L, shop);
  }

  /** Guías de la cortina, aviso con el nombre y toldo de un local (también los de los comercios a los que se entra). */
  _shopFront(G, P, N, fq, fbox, o, L, shop) {
    fbox(G('detail'), o.u0, o.u0 + 0.06, 0, o.v1, -0.09, -0.02, [0.3, 0.31, 0.33]);
    // Reja plegable de acordeón recogida a lado y lado (de día), con su riel arriba.
    if (shop.reja) {
      const c = shop.reja.color;
      fbox(G('detail'), o.u0, o.u1, o.v1 - 0.06, o.v1, -0.12, -0.04, c);
      for (const [a, b] of [[o.u0 + 0.06, o.u0 + 0.3], [o.u1 - 0.3, o.u1 - 0.06]]) {
        for (let u = a; u < b - 0.01; u += 0.035) fbox(G('detail'), u, u + 0.018, 0.02, o.v1 - 0.06, -0.16 + ((u - a) / 0.035) % 2 * 0.03, -0.11 + ((u - a) / 0.035) % 2 * 0.03, c);
        for (let v = 0.3; v < o.v1 - 0.2; v += 0.5) fbox(G('detail'), a, b, v, v + 0.03, -0.16, -0.08, c);
      }
    }
    fbox(G('detail'), o.u1 - 0.06, o.u1, 0, o.v1, -0.09, -0.02, [0.3, 0.31, 0.33]);
    // Aviso con el nombre del negocio.
    const si = shop.sign >= 0 ? shop.sign : Math.max(0, SIGN_NAMES.findIndex(([n]) => n === shop.name));
    const uvS = slot(si, SIGN_COLS, SIGN_ROWS);
    const bal = shop.signOnBalcony;
    const s0 = Math.max(bal ? bal.u0 + 0.05 : 0.1, o.u0 - 0.25);
    const s1 = Math.min(bal ? bal.u1 - 0.05 : L.face.len - 0.1, o.u1 + 0.25);
    // Encima del toldo (que sale desde el borde del vano) y debajo de las ventanas del segundo piso;
    // con un balcón encima (levantamiento), colgado del frente del balcón.
    const sBot = bal ? L.floorH - 0.12 : o.v1 + 0.3;
    const sTop = bal ? L.floorH + 0.62 : Math.min(o.v1 + 1.05, L.floorH + 0.85);
    const sOff = bal ? bal.depth + 0.03 : 0.07;
    // VIS-08: el aviso es una caja con grosor (no un tablero suelto) y un marco
    // que sobresale alrededor de la cara; el marco cambia de casa en casa
    // (metal oscuro, blanco o aluminio), fijo por la posición.
    const mh = ventanaHash(P(s0, sBot, 0.5));
    const marco = mh < 0.45 ? [0.09, 0.09, 0.1] : mh < 0.75 ? [0.86, 0.86, 0.84] : [0.62, 0.64, 0.66];
    const mb = 0.045;
    const fondo = bal ? sOff - 0.06 : 0.0;
    fbox(G('detail'), s0, s1, sBot, sTop, fondo, sOff - 0.004, marco.map((v) => v * 0.8));
    fq(G('sign'), s0 + mb * 0.5, s1 - mb * 0.5, sBot + mb * 0.5, sTop - mb * 0.5, sOff, [[uvS[0], uvS[1]], [uvS[2], uvS[1]], [uvS[2], uvS[3]], [uvS[0], uvS[3]]]);
    fbox(G('detail'), s0 - 0.01, s1 + 0.01, sTop - mb, sTop + 0.01, sOff - 0.01, sOff + 0.025, marco);
    fbox(G('detail'), s0 - 0.01, s1 + 0.01, sBot - 0.01, sBot + mb, sOff - 0.01, sOff + 0.025, marco);
    fbox(G('detail'), s0 - 0.01, s0 + mb, sBot, sTop, sOff - 0.01, sOff + 0.025, marco);
    fbox(G('detail'), s1 - mb, s1 + 0.01, sBot, sTop, sOff - 0.01, sOff + 0.025, marco);
    if (!bal) fbox(G('detail'), s0, s1, sBot - 0.04, sBot, 0, 0.09, [0.2, 0.2, 0.2]);
    // Toldo de rayas (inclinado hacia la calle, con faldón al frente).
    if (shop.awning >= 0) {
      const [a0, b0, a1, b1] = slot(shop.awning, AWNING_SLOTS, 1);
      const bv = b0 + (b1 - b0) * 0.12;
      const t0 = o.v1 + 0.02;
      const t1 = o.v1 - 0.45;
      const out = 1.25;
      const u0 = o.u0 - 0.15;
      const u1 = o.u1 + 0.15;
      const slopeN = [N[0] * 0.34, 0.94, N[2] * 0.34];
      face(G('awning'), [P(u0, t0, 0.08), P(u1, t0, 0.08), P(u1, t1, out), P(u0, t1, out)], slopeN, [[a0, b1], [a1, b1], [a1, bv], [a0, bv]]);
      face(G('awning'), [P(u0, t1 - 0.25, out), P(u1, t1 - 0.25, out), P(u1, t1, out), P(u0, t1, out)], N, [[a0, b0], [a1, b0], [a1, bv], [a0, bv]]);
    }
  }

  // ------------------------------------------------------------ mallas
  /**
   * Arma las mallas. Con `shadows` (render/shadowProxies.js), los muros de
   * los trozos grandes pasan su sombra a las celdas chicas de solo sombra.
   */
  build(root, shadows = null) {
    const out = [];
    for (const [k, g] of this.groups) {
      if (!g.idx.length) continue;
      const [chunk, key] = k.split('|');
      if (key.startsWith(FAR_KEY)) {
        const mat = this.r.farWallMaterial(key.slice(FAR_KEY.length));
        if (!mat) continue;
        const mesh = new THREE.Mesh(g.build(), mat);
        g.release();
        mesh.name = 'fachadas-lejos';
        mesh.userData.soloLejos = true; // el exportador de Unreal las salta
        mesh.castShadow = false; // lejos del mapa de sombras
        mesh.receiveShadow = true;
        mesh.visible = false;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        root.add(mesh);
        out.push(mesh);
        this.chunks.get(chunk)?.far.push(mesh);
        continue;
      }
      const mat = key === 'railingBars' ? this.r.materials.railingBars : this.mats[key];
      if (!mat) continue;
      const mesh = new THREE.Mesh(g.build(), mat);
      g.release(); // baja el pico de memoria mientras se arman los demás
      mesh.name = `fachadas-${key}`;
      mesh.castShadow = !NO_SHADOW.has(key) && !DETAIL.has(key);
      mesh.receiveShadow = true;
      if (shadows && mesh.castShadow && !MID.has(key) && !chunk.startsWith('c:') && proxyable(mat) && shadows.add(mesh.geometry, mat.side)) mesh.castShadow = false;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      root.add(mesh);
      out.push(mesh);
      if (chunk.startsWith('c:')) this.cells.get(chunk)?.meshes.push(mesh);
      else if (DETAIL.has(key)) this.chunks.get(chunk)?.detail.push(mesh);
      else if (MID.has(key)) this.chunks.get(chunk)?.mid.push(mesh);
      else if (!KEEP_FAR.has(key)) this.chunks.get(chunk)?.full.push(mesh);
    }
    // Trozos sin paredes de lejos (ninguna casa con fachada modelada): nada que cambiar.
    for (const c of this.chunks.values()) if (!c.far.length) c.full.length = 0;
    this.groups.clear();
    return out;
  }

  /** Detalles pequeños solo cerca de la cámara (por zona). */
  update(camPos) {
    const far = this.quality?.detailDraw ?? 150;
    const mid = Math.max(200, far * 1.6);
    for (const c of this.chunks.values()) {
      const dx = Math.max(c.minX - camPos.x, 0, camPos.x - c.maxX);
      const dz = Math.max(c.minZ - camPos.z, 0, camPos.z - c.maxZ);
      const d = Math.hypot(dx, dz);
      for (const m of c.detail) m.visible = d < far;
      for (const m of c.mid) m.visible = d < mid;
      const lejos = d >= this.farDist;
      if (c.far.length && lejos !== c.isFar) {
        c.isFar = lejos;
        for (const m of c.full) m.visible = !lejos;
        for (const m of c.far) m.visible = lejos;
      }
    }
    // Utilería de los locales: de cerca (de lejos queda el cuarto pintado).
    const near = this.quality?.shopDraw ?? Math.min(90, Math.max(35, far * 0.45));
    for (const c of this.cells.values()) {
      const dx = Math.max(c.minX - camPos.x, 0, camPos.x - c.maxX);
      const dz = Math.max(c.minZ - camPos.z, 0, camPos.z - c.maxZ);
      const on = Math.hypot(dx, dz) < near;
      for (const m of c.meshes) m.visible = on;
    }
  }
}
