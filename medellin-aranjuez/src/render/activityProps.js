// Utilería de las actividades del barrio (game/activities.js): cuerda de
// ropa con prendas, platón, escoba, balón, arquitos de microfútbol, piedras de
// arco, mesa de dominó con fichas, sillas plásticas y balde. Geometrías y
// materiales compartidos entre todas las copias; lo repetido (prendas,
// fichas, sillas) va en InstancedMesh: pocas llamadas de dibujo por escena.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { propTemplate } from './props.js';

const cache = {};
const cacheSet = new Set(); // geometrías y materiales compartidos: nunca se liberan
const once = (k, make) => {
  if (!(k in cache)) {
    cache[k] = make();
    cacheSet.add(cache[k]);
  }
  return cache[k];
};

/**
 * Saca de la escena un objeto de utilería de las actividades y libera lo que
 * sea solo suyo (cuerdas de tendedero, mesas armadas para ese lugar…); lo
 * compartido (prendas, balón, materiales) se queda. keepMaterials: no libera
 * ningún material (el muestrario del calentamiento: así sus programas siguen
 * en la caché de three para los que aparezcan después).
 */
export function releaseProp(obj, keepMaterials = false) {
  obj.removeFromParent();
  obj.traverse?.((o) => {
    if (o.isInstancedMesh) o.dispose();
    if (o.geometry && !cacheSet.has(o.geometry)) o.geometry.dispose();
    if (keepMaterials) return;
    for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) if (!cacheSet.has(m)) m.dispose();
  });
}

const mat = (k, opts) => once(`m:${k}`, () => new THREE.MeshStandardMaterial({ roughness: 0.8, ...opts }));

/** Pinta los vértices de una geometría de un color (para fusionar piezas con un solo material). */
function paint(g, color) {
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** Fusiona piezas (sin índice para que todas casen) con color por vértice. */
function merged(parts) {
  const flat = parts.map(([g, color]) => paint(g.index ? g.toNonIndexed() : g, color));
  const out = mergeGeometries(flat);
  // Las piezas sueltas ya no sirven (se copiaron a `out`).
  for (const [g] of parts) g.dispose();
  for (const g of flat) g.dispose();
  return out;
}

const vcMat = () => mat('vc', { vertexColors: true, roughness: 0.75 });

// ------------------------------------------------------------------ ropa
/** Tela colgada: rejilla del plano (x, y) con caída suave (abombada, con pliegues). */
function tela(w, h, sx, sy, x0 = 0, y0 = 0, onda = 0.03, pliegues = 2) {
  const g = new THREE.PlaneGeometry(w, h, sx, sy);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = (p.getX(i) + w / 2) / w;
    const v = (h / 2 - p.getY(i)) / h; // 0 arriba, 1 abajo
    // Abombada al medio y con pliegues verticales que crecen hacia abajo.
    p.setZ(i, Math.sin(u * Math.PI) * onda * (0.4 + v) + Math.sin(u * Math.PI * 2 * pliegues) * onda * 0.35 * v);
  }
  g.translate(x0, y0 - h / 2, 0);
  g.computeVertexNormals();
  return g;
}

/** Une geometrías (posición, normal y uv) sin índice. */
function unir(parts) {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const out = mergeGeometries(flat);
  for (const g of parts) g.dispose();
  for (const g of flat) if (!parts.includes(g)) g.dispose();
  return out;
}

/**
 * Prendas colgadas desde el origen (la cuerda) hacia abajo, en el plano XY
 * mirando a +Z: camiseta con mangas, jean de dos botas, toalla doblada
 * sobre la cuerda y un par de medias.
 */
const PRENDAS = {
  camiseta: () =>
    unir([
      tela(0.42, 0.56, 4, 6, 0, -0.01, 0.03, 2),
      tela(0.13, 0.15, 1, 2, -0.255, -0.02, 0.015, 1).rotateZ(-0.35),
      tela(0.13, 0.15, 1, 2, 0.255, -0.02, 0.015, 1).rotateZ(0.35),
    ]),
  pantalon: () =>
    unir([
      tela(0.38, 0.1, 3, 1, 0, 0, 0.012, 1),
      tela(0.17, 0.72, 2, 6, -0.1, -0.09, 0.02, 1).rotateZ(0.02),
      tela(0.17, 0.72, 2, 6, 0.1, -0.09, 0.02, 1).rotateZ(-0.02),
    ]),
  toalla: () => {
    // Doblada sobre la cuerda: el lado de adelante más largo que el de atrás.
    const fr = tela(0.5, 0.42, 4, 4, 0, 0, 0.02, 3).translate(0, 0, 0.012);
    const at = tela(0.5, 0.28, 4, 3, 0, 0, 0.015, 3).translate(0, 0, -0.012);
    const lomo = new THREE.CylinderGeometry(0.012, 0.012, 0.5, 6, 1, true).rotateZ(Math.PI / 2);
    return unir([fr, at, lomo]);
  },
  medias: () =>
    unir([
      tela(0.08, 0.24, 1, 3, -0.07, 0, 0.008, 1),
      tela(0.11, 0.06, 1, 1, -0.085, -0.21, 0.006, 1),
      tela(0.08, 0.24, 1, 3, 0.07, 0, 0.008, 1),
      tela(0.11, 0.06, 1, 1, 0.085, -0.21, 0.006, 1),
    ]),
};
/** Ancho (m) que ocupa cada prenda en la cuerda. */
const ANCHO_PRENDA = { camiseta: 0.56, pantalon: 0.42, toalla: 0.54, medias: 0.32 };
/** Orden en que se tienden (se repite): lo de todos los días. */
const ORDEN_PRENDAS = ['camiseta', 'pantalon', 'toalla', 'camiseta', 'medias', 'camiseta', 'pantalon', 'toalla'];
const garmentGeo = (tipo = 'camiseta') => once(`prenda:${tipo}`, PRENDAS[tipo]);

// Colores de ropa tendida: camisetas, toallas y sábanas; los jeans van en azules.
export const GARMENT_COLORS = [0xf2efe6, 0xc0392b, 0x2e5e8c, 0xe8c547, 0x5f8f4e, 0xd98cb3, 0x34495e, 0xf39c52, 0x8e44ad, 0x6d8fb3];
const JEANS = [0x3e5f8a, 0x2c3e57, 0x6d8fb3, 0x1f2a3a];
const GANCHOS = [0xe0473c, 0x3aa0d8, 0xf0c419, 0x7bc043];

const garmentMat = () => mat('garment', { side: THREE.DoubleSide, roughness: 0.95 });

/**
 * Cuerda de ropa en un balcón: dos palitos, la cuerda con su comba, las
 * prendas (una InstancedMesh por forma, con color por prenda), los ganchos
 * y el platón de ropa en el piso. a, b: extremos de la cuerda (mundo, a la
 * altura de la cuerda).
 */
export function buildClothesline(a, b, floorY, basketPos, seed = 0) {
  const g = new THREE.Group();
  g.name = 'ropa-balcon';
  const len = a.distanceTo(b);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  g.position.copy(mid);
  g.lookAt(b.x, mid.y, b.z); // +Z local hacia b
  // Comba de la cuerda: parábola que baja `comba` m en el medio.
  const comba = Math.min(0.12, 0.035 * len);
  const caida = (t) => 4 * comba * t * (1 - t);
  const hLine = a.y - floorY;
  const pts = [];
  for (let k = 0; k <= 12; k++) {
    const t = k / 12;
    pts.push(new THREE.Vector3(0, -caida(t), -len / 2 + t * len));
  }
  const frame = merged([
    [new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.005, 4, false), 0xe8e4da],
    [new THREE.CylinderGeometry(0.015, 0.015, hLine - 0.95, 5).translate(0, -(hLine - 0.95) / 2, -len / 2), 0x6b5a45],
    [new THREE.CylinderGeometry(0.015, 0.015, hLine - 0.95, 5).translate(0, -(hLine - 0.95) / 2, len / 2), 0x6b5a45],
  ]);
  const line = new THREE.Mesh(frame, vcMat());
  line.castShadow = false;
  g.add(line);
  // Espacios a lo largo de la cuerda, cada uno con su prenda (según el ancho de cada una).
  const tipos = [];
  let usado = 0;
  for (let i = 0; tipos.length < 12; i++) {
    const t = ORDEN_PRENDAS[(seed + i) % ORDEN_PRENDAS.length];
    if (usado + ANCHO_PRENDA[t] > len - 0.1) break;
    tipos.push(t);
    usado += ANCHO_PRENDA[t];
  }
  if (tipos.length < 2) {
    tipos.splice(0, tipos.length, 'medias', 'medias');
    usado = 2 * ANCHO_PRENDA.medias;
  }
  const slots = tipos.length;
  const hueco = Math.max(0, (len - usado) / slots);
  const centros = [];
  let z = -len / 2;
  for (const t of tipos) {
    const w = ANCHO_PRENDA[t] + hueco;
    centros.push(z + w / 2);
    z += w;
  }
  const colorDe = (i) => (tipos[i] === 'pantalon' ? JEANS[(seed + i) % JEANS.length] : GARMENT_COLORS[(seed + i * 3) % GARMENT_COLORS.length]);
  const col = new THREE.Color();
  const insts = {};
  for (const t of new Set(tipos)) {
    const im = new THREE.InstancedMesh(garmentGeo(t), garmentMat(), slots);
    im.castShadow = true;
    im.count = 0;
    im.setColorAt(0, col.set(0xffffff));
    g.add(im);
    insts[t] = im;
  }
  // Ganchos de ropa: dos por prenda (la toalla no los necesita: va doblada).
  const ganchos = new THREE.InstancedMesh(
    once('gancho', () => new THREE.BoxGeometry(0.012, 0.055, 0.016).translate(0, -0.012, 0)),
    mat('gancho', { roughness: 0.5 }),
    slots * 2,
  );
  ganchos.count = 0;
  ganchos.setColorAt(0, col.set(0xffffff));
  g.add(ganchos);
  // Platón plástico con ropa (en coordenadas de mundo -> locales del grupo).
  const basket = new THREE.Mesh(
    once('basket', () =>
      merged([
        [new THREE.CylinderGeometry(0.26, 0.21, 0.2, 12, 1, true).translate(0, 0.1, 0), 0x3b8fd1],
        [new THREE.CylinderGeometry(0.21, 0.21, 0.01, 12).translate(0, 0.005, 0), 0x3b8fd1],
        [new THREE.SphereGeometry(0.22, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.35, 1).translate(0, 0.14, 0), 0xe9e2d0],
      ]),
    ),
    vcMat(),
  );
  g.add(basket);
  g.updateMatrixWorld(true);
  basket.position.copy(g.worldToLocal(basketPos.clone()));
  // La que va en la mano mientras la cuelga (toma la forma de la que sigue: formaMano).
  const hand = new THREE.Mesh(garmentGeo('camiseta'), garmentMat().clone());
  hand.visible = false;
  hand.castShadow = true;
  hand.name = 'prenda-mano';
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const pv = new THREE.Vector3();
  const Y = new THREE.Vector3(0, 1, 0);
  const api = {
    group: g,
    slots,
    len,
    inst: insts,
    hand,
    /** Punto (mundo) del espacio i de la cuerda (con la comba). */
    slotWorld(i, out = new THREE.Vector3()) {
      const t = (centros[Math.min(i, slots - 1)] + len / 2) / len;
      out.copy(a).lerp(b, t);
      out.y -= caida(t);
      return out;
    },
    /** Cuántas prendas cuelgan (las primeras `n` de la cuerda). */
    setHung(n) {
      const k = Math.min(slots, n);
      for (const im of Object.values(insts)) im.count = 0;
      ganchos.count = 0;
      for (let i = 0; i < k; i++) {
        const t = (centros[i] + len / 2) / len;
        pv.set(0, -caida(t), centros[i]);
        // Cara hacia la calle: la prenda en el plano de la cuerda, apenas torcida.
        q.setFromAxisAngle(Y, Math.PI / 2 + (((i * 7919) % 10) - 5) * 0.012);
        sc.set(0.92 + ((i * 31) % 5) * 0.03, 0.9 + ((i * 17) % 4) * 0.05, 1);
        const im = insts[tipos[i]];
        const j = im.count++;
        im.setMatrixAt(j, m.compose(pv, q, sc));
        im.setColorAt(j, col.set(colorDe(i)));
        if (tipos[i] !== 'toalla') {
          const media = ANCHO_PRENDA[tipos[i]] * 0.36;
          for (const sg of [-1, 1]) {
            const gj = ganchos.count++;
            ganchos.setMatrixAt(gj, m.makeTranslation(0, -caida(t) + 0.004, centros[i] + sg * media));
            ganchos.setColorAt(gj, col.set(GANCHOS[(seed + i + (sg > 0 ? 1 : 0)) % GANCHOS.length]));
          }
        }
      }
      for (const im of [...Object.values(insts), ganchos]) {
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
    },
    colorOf(i) {
      return colorDe(Math.min(i, slots - 1));
    },
    /** Pone en la mano la prenda del espacio i (su forma). */
    formaMano(i) {
      hand.geometry = garmentGeo(tipos[Math.min(i, slots - 1)]);
    },
  };
  return api;
}

// ------------------------------------------------------------------ escoba
/** Colores de escoba plástica: cabeza y mechones. */
const ESCOBAS = [
  [0xd23b2e, 0xe6c35a],
  [0x2f6fb5, 0xd8c070],
  [0x3f9a4b, 0xe3d27a],
];

/**
 * Escoba plástica de las de la tienda: cerdas en mechones (más abiertas
 * abajo), cabeza de color con su rosca, palo pintado y tapa con argolla
 * para colgarla. Origen en las cerdas, palo hacia +Y hasta 1,25 m.
 */
export function broomMesh(variante = 0) {
  const v = ((variante % ESCOBAS.length) + ESCOBAS.length) % ESCOBAS.length;
  const [cabeza, cerda] = ESCOBAS[v];
  const geo = once(`broom:${v}`, () => {
    const parts = [];
    // Mechones: una fila de cuñas, un poco abiertas en abanico.
    const n = 11;
    for (let k = 0; k < n; k++) {
      const u = k / (n - 1) - 0.5;
      const mech = new THREE.CylinderGeometry(0.012, 0.016, 0.085, 4, 1).scale(1, 1, 1.6).translate(0, 0.0425, 0);
      mech.rotateZ(-u * 0.35);
      mech.translate(u * 0.25, 0, 0);
      parts.push([mech, k % 2 ? cerda : new THREE.Color(cerda).multiplyScalar(0.88).getHex()]);
    }
    // Cabeza: bloque de bordes redondeados (cápsula aplastada).
    parts.push([new THREE.CapsuleGeometry(0.024, 0.25, 3, 8).rotateZ(Math.PI / 2).scale(1, 1, 0.85).translate(0, 0.1, 0), cabeza]);
    // Rosca (cono) y palo pintado.
    parts.push([new THREE.CylinderGeometry(0.014, 0.024, 0.07, 8).translate(0, 0.155, 0), cabeza]);
    parts.push([new THREE.CylinderGeometry(0.0115, 0.0115, 1.05, 8).translate(0, 0.705, 0), 0xd9d4c8]);
    // Tapa del palo con su argolla.
    parts.push([new THREE.CylinderGeometry(0.014, 0.0125, 0.05, 8).translate(0, 1.225, 0), cabeza]);
    parts.push([new THREE.TorusGeometry(0.014, 0.004, 4, 10).translate(0, 1.262, 0), cabeza]);
    return merged(parts);
  });
  const mesh = new THREE.Mesh(geo, vcMat());
  mesh.castShadow = true;
  mesh.name = 'escoba';
  return mesh;
}

// ------------------------------------------------------------------ balón
function ballTexture() {
  return once('ballTex', () => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#f4f4f0';
    ctx.fillRect(0, 0, 128, 64);
    ctx.fillStyle = '#1c1c1c';
    // Parches oscuros repartidos (proyección equirrectangular aproximada).
    const spots = [
      [16, 14], [48, 12], [80, 14], [112, 12],
      [0, 36], [32, 34], [64, 36], [96, 34], [128, 36],
      [16, 56], [48, 56], [80, 56], [112, 56],
    ];
    for (const [x, y] of spots) {
      ctx.beginPath();
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        ctx.lineTo(x + Math.cos(a) * 7, y + Math.sin(a) * 5);
      }
      ctx.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

export function ballMesh(r) {
  const m = new THREE.Mesh(
    once('ball', () => new THREE.SphereGeometry(r, 14, 10)),
    once('m:ball', () => new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.55 })),
  );
  m.castShadow = true;
  m.name = 'balon';
  return m;
}

// ------------------------------------------------------------------ arcos
/** Arquito de microfútbol (tubos blancos, 2·w de ancho y h de alto) mirando a +Z. */
export function smallGoal(w, h) {
  const geo = once(`goal:${w}:${h}`, () => {
    const t = 0.04;
    return merged([
      [new THREE.CylinderGeometry(t, t, h, 6).translate(-w, h / 2, 0), 0xf2f2f2],
      [new THREE.CylinderGeometry(t, t, h, 6).translate(w, h / 2, 0), 0xf2f2f2],
      [new THREE.CylinderGeometry(t, t, 2 * w, 6).rotateZ(Math.PI / 2).translate(0, h, 0), 0xf2f2f2],
      [new THREE.CylinderGeometry(t * 0.8, t * 0.8, 2 * w, 6).rotateZ(Math.PI / 2).translate(0, 0.03, -0.8), 0xc8c8c8],
      [new THREE.CylinderGeometry(t * 0.8, t * 0.8, 0.95, 6).rotateX(Math.PI / 2 - 0.6).translate(-w, h / 2, -0.4), 0xc8c8c8],
      [new THREE.CylinderGeometry(t * 0.8, t * 0.8, 0.95, 6).rotateX(Math.PI / 2 - 0.6).translate(w, h / 2, -0.4), 0xc8c8c8],
    ]);
  });
  const m = new THREE.Mesh(geo, vcMat());
  m.castShadow = true;
  m.name = 'arquito';
  return m;
}

/** Dos piedras (o chanclas) que marcan un arco callejero de 2·w. */
export function stoneGoal(w) {
  const geo = once(`stones:${w}`, () =>
    merged([
      [new THREE.DodecahedronGeometry(0.13, 0).scale(1, 0.7, 1.2).translate(-w, 0.07, 0), 0x8a857a],
      [new THREE.DodecahedronGeometry(0.12, 0).scale(1.2, 0.7, 1).translate(w, 0.06, 0), 0x77736b],
    ]),
  );
  const m = new THREE.Mesh(geo, vcMat());
  m.castShadow = true;
  m.name = 'piedras-arco';
  return m;
}

// ------------------------------------------------------------------ dominó
/** Mesa plástica Rimax (cuadrada, 0.9 m) con las patas; el origen en el piso. */
function tableGeo() {
  return once('table', () => {
    const parts = [[new THREE.BoxGeometry(0.9, 0.035, 0.9).translate(0, 0.72, 0), 0xf1f0ea]];
    for (const [x, z] of [
      [-0.38, -0.38],
      [0.38, -0.38],
      [-0.38, 0.38],
      [0.38, 0.38],
    ]) parts.push([new THREE.CylinderGeometry(0.03, 0.035, 0.71, 6).translate(x, 0.355, z), 0xe6e4dc]);
    return merged(parts);
  });
}

/**
 * Mesa de dominó: la mesa, `seats` sillas plásticas alrededor (del modelo de
 * utilería, instanciadas) y las fichas (InstancedMesh). `seatPos(i)` da el
 * sitio (local) y el yaw de quien se sienta en la silla i.
 */
export function buildDominoTable(seats = 4) {
  const g = new THREE.Group();
  g.name = 'mesa-domino';
  const table = new THREE.Mesh(tableGeo(), vcMat());
  table.castShadow = true;
  g.add(table);
  const seatAt = [];
  for (let i = 0; i < seats; i++) {
    const a = (i / seats) * Math.PI * 2 + Math.PI / 4;
    const x = Math.sin(a) * 0.72;
    const z = Math.cos(a) * 0.72;
    // Mira al centro de la mesa (yaw del juego: 0 mira a -Z).
    seatAt.push({ x, z, yaw: Math.atan2(x, z) });
  }
  const tpl = propTemplate('silla_plastica');
  const parts = tpl?.cerca ?? [{ geometry: once('chairBox', () => new THREE.BoxGeometry(0.46, 0.85, 0.46).translate(0, 0.425, 0)), material: mat('chair', { color: 0xf2f2ee }) }];
  // Las piezas de la plantilla son las mismas de las sillas de la ciudad: al
  // levantar la mesa (releaseProp) no se liberan (antes se liberaban y todas
  // las sillas del barrio volvían a compilar su programa: un tirón).
  for (const part of parts) {
    cacheSet.add(part.geometry);
    cacheSet.add(part.material);
  }
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  for (const part of parts) {
    // (Copia del material, en caché: las sillas de la ciudad llevan color por instancia y estas no; con el mismo
    // material three volvía a buscar el programa en cada cambio, dos veces por cuadro con las dos a la vista.)
    const material = once(`sinTinte:${part.material.uuid}`, () => part.material.clone());
    const im = new THREE.InstancedMesh(part.geometry, material, seats);
    im.castShadow = true;
    for (let i = 0; i < seats; i++) {
      const s = seatAt[i];
      // Igual que las sillas del andén: la persona mira a rot + PI.
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw - Math.PI);
      im.setMatrixAt(i, m4.compose(new THREE.Vector3(s.x, 0, s.z), q, one));
    }
    g.add(im);
  }
  // Fichas: blancas con los puntos insinuados (la cara de arriba más gris).
  const tiles = new THREE.InstancedMesh(
    once('tile', () => new THREE.BoxGeometry(0.048, 0.012, 0.024)),
    mat('tile', { color: 0xf4f1e6, roughness: 0.4 }),
    28,
  );
  tiles.count = 0;
  tiles.castShadow = false;
  g.add(tiles);
  const api = {
    group: g,
    seatAt,
    tiles,
    /** Pone `n` fichas en fila (la culebrita del dominó) y `hand` fichas paradas frente a cada silla. */
    setTiles(n, hand = 5) {
      const p = new THREE.Vector3();
      const qq = new THREE.Quaternion();
      const s = new THREE.Vector3(1, 1, 1);
      let k = 0;
      for (let i = 0; i < n && k < 28; i++, k++) {
        // Culebra: de un lado al otro, doblando en las puntas.
        const row = Math.floor(i / 7);
        const col = i % 7;
        const x = (row % 2 ? 3 - col : col - 3) * 0.05;
        p.set(x, 0.744, (row - 1) * 0.06);
        qq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0);
        tiles.setMatrixAt(k, m4.compose(p, qq, s));
      }
      // Fichas en la mano: paradas de canto frente a cada jugador.
      for (let j = 0; j < seats && k < 28; j++) {
        const st = seatAt[j];
        const dx = -st.x;
        const dz = -st.z;
        const l = Math.hypot(dx, dz);
        for (let t = 0; t < Math.min(hand, 3) && k < 28; t++, k++) {
          const side = (t - 1) * 0.03;
          p.set(st.x + (dx / l) * 0.3 + (dz / l) * side, 0.752, st.z + (dz / l) * 0.3 - (dx / l) * side);
          qq.setFromEuler(new THREE.Euler(Math.PI / 2 - 0.3, st.yaw, 0, 'YXZ'));
          tiles.setMatrixAt(k, m4.compose(p, qq, s));
        }
      }
      tiles.count = k;
      tiles.instanceMatrix.needsUpdate = true;
    },
  };
  api.setTiles(0);
  return api;
}

// ------------------------------------------------------------------ balde
export function bucketMesh() {
  const geo = once('bucket', () =>
    merged([
      [new THREE.CylinderGeometry(0.15, 0.12, 0.28, 12, 1, true).translate(0, 0.14, 0), 0x2d7fc4],
      [new THREE.CylinderGeometry(0.12, 0.12, 0.01, 12).translate(0, 0.005, 0), 0x2d7fc4],
      [new THREE.CylinderGeometry(0.14, 0.14, 0.01, 12).translate(0, 0.22, 0), 0xdfe8ee],
      [new THREE.TorusGeometry(0.15, 0.006, 4, 12, Math.PI).translate(0, 0.28, 0), 0xcfcfcf],
    ]),
  );
  const m = new THREE.Mesh(geo, vcMat());
  m.castShadow = true;
  m.name = 'balde';
  return m;
}

/** Trapo en la mano (para lavar la moto). */
export function ragMesh() {
  const m = new THREE.Mesh(once('rag', () => new THREE.BoxGeometry(0.14, 0.03, 0.1)), mat('rag', { color: 0xe7c34a, roughness: 1 }));
  m.name = 'trapo';
  return m;
}
