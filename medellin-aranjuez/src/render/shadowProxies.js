// Geometría solo para la sombra del sol (REN-01).
//
// Los muros de las fachadas y los cuerpos de los edificios van en mallas
// grandes (trozos de 360 m o una sola para todo el mapa) para que el paso
// principal haga pocas llamadas. El mapa de sombras solo cubre ±65 m (Media)
// alrededor del jugador, pero three lo descarta por malla: cada trozo que lo
// toca entra entero, y los edificios entran siempre.
//
// Aquí se copian solo las posiciones de esos triángulos a celdas chicas
// (SHADOW_CELL), juntando todos los materiales en una malla por celda. Las
// mallas originales dejan de proyectar sombra y estas la proyectan en su
// lugar, con las mismas posiciones: la sombra (y el tapón que no deja entrar
// el sol a los locales) es la misma.
//
// Las copias viven en un grupo oculto que solo se muestra mientras three
// dibuja el mapa de sombras: WebGLRenderer arma la lista del paso principal
// (projectObject) antes de llamar a shadowMap.render, así que el paso
// principal nunca las ve. El material no escribe color ni profundidad
// (por si acaso, y para que el exportador de Unreal las salte).

import * as THREE from 'three';

export const SHADOW_CELL = 128; // m por lado de cada celda de sombra

/** ¿Se puede pasar la sombra de esta malla a las copias? (opaca, sin recortes por textura) */
export function proxyable(mat) {
  if (!mat || Array.isArray(mat)) return false;
  if (mat.alphaTest > 0 || mat.alphaMap || mat.transparent || mat.displacementMap) return false;
  if (mat.shadowSide !== null && mat.shadowSide !== undefined) return false;
  return true;
}

// Una cara (FrontSide): las de doble cara se copian en los dos sentidos y las
// de cara de atrás al revés, así toda la celda va en una sola llamada.
let proxyMat = null;
function proxyMaterial() {
  proxyMat ??= new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  proxyMat.name = 'solo-sombra';
  return proxyMat;
}

/** Celda de vértices sin repetir (posición cuantizada a 1 cm). */
class Cell {
  constructor() {
    this.pos = new Float32Array(3 * 1024);
    this.n = 0;
    this.idx = new Uint32Array(3 * 1024);
    this.ni = 0;
    this.map = new Map();
  }

  vertex(x, y, z) {
    // x, z locales a la celda (±655 m) e y desde -1 km, en cm: la clave cabe exacta en un double.
    const key = Math.round(x * 100) + 65536 + 131072 * (Math.round(z * 100) + 65536 + 131072 * Math.round((y + 1000) * 100));
    let i = this.map.get(key);
    if (i !== undefined) return i;
    i = this.n++;
    if (i * 3 + 3 > this.pos.length) {
      const p = new Float32Array(this.pos.length * 2);
      p.set(this.pos);
      this.pos = p;
    }
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.map.set(key, i);
    return i;
  }

  tri(a, b, c) {
    if (a === b || b === c || a === c) return; // degenerado al cuantizar
    if (this.ni + 3 > this.idx.length) {
      const p = new Uint32Array(this.idx.length * 2);
      p.set(this.idx);
      this.idx = p;
    }
    this.idx[this.ni++] = a;
    this.idx[this.ni++] = b;
    this.idx[this.ni++] = c;
  }
}

export class ShadowProxies {
  constructor(cell = SHADOW_CELL) {
    this.cell = cell;
    this.cells = new Map(); // "i,j" -> {cell, ox, oz}
    this.group = null;
    this.tris = 0;
  }

  /**
   * Copia los triángulos de `geo` (posiciones en coordenadas del mundo: la
   * malla no tiene transformación) a las celdas. Llamar antes de soltar sus
   * arreglos (render/releaseGeometry.js).
   */
  add(geo, side = THREE.FrontSide) {
    const P = geo.attributes.position?.array;
    if (!P) return false;
    const front = side !== THREE.BackSide;
    const back = side !== THREE.FrontSide;
    const I = geo.index?.array;
    const count = I ? I.length : P.length / 3;
    const S = this.cell;
    for (let t = 0; t < count; t += 3) {
      const a = I ? I[t] : t;
      const b = I ? I[t + 1] : t + 1;
      const c = I ? I[t + 2] : t + 2;
      const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
      const bx = P[b * 3], by = P[b * 3 + 1], bz = P[b * 3 + 2];
      const cx = P[c * 3], cy = P[c * 3 + 1], cz = P[c * 3 + 2];
      const ci = Math.floor((ax + bx + cx) / (3 * S));
      const cj = Math.floor((az + bz + cz) / (3 * S));
      const key = `${ci},${cj}`;
      let e = this.cells.get(key);
      if (!e) this.cells.set(key, (e = { cell: new Cell(), ox: ci * S, oz: cj * S }));
      const C = e.cell;
      const va = C.vertex(ax - e.ox, ay, az - e.oz);
      const vb = C.vertex(bx - e.ox, by, bz - e.oz);
      const vc = C.vertex(cx - e.ox, cy, cz - e.oz);
      if (front) C.tri(va, vb, vc);
      if (back) C.tri(va, vc, vb);
      this.tris += front && back ? 2 : 1;
    }
    return true;
  }

  /** Arma las mallas (una por celda) en un grupo oculto colgado de `root`. */
  build(root) {
    const group = new THREE.Group();
    group.name = 'sombras-solo';
    group.visible = false;
    for (const [key, e] of this.cells) {
      const C = e.cell;
      if (!C.ni) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(C.pos.slice(0, C.n * 3), 3));
      const idx = C.idx.subarray(0, C.ni);
      geo.setIndex(new THREE.BufferAttribute(C.n < 65535 ? new Uint16Array(idx) : idx.slice(), 1));
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, proxyMaterial());
      mesh.name = `sombra-${key}`;
      mesh.position.set(e.ox, 0, e.oz);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      group.add(mesh);
    }
    this.cells.clear();
    root.add(group);
    this.group = group;
    return group;
  }
}

const GROUPS = Symbol('gruposSoloSombra');

/**
 * Muestra los grupos de `proxies` solo mientras `renderer` dibuja mapas de
 * sombras (idempotente por grupo).
 */
export function showInShadowPassOnly(renderer, group) {
  const sm = renderer.shadowMap;
  if (!sm[GROUPS]) {
    const groups = (sm[GROUPS] = new Set());
    const base = sm.render;
    sm.render = function (...args) {
      for (const g of groups) g.visible = true;
      try {
        return base.apply(this, args);
      } finally {
        for (const g of groups) g.visible = false;
      }
    };
  }
  if (group) {
    group.visible = false;
    sm[GROUPS].add(group);
  }
}
