// Cortes horizontales del tronco de los modelos de árbol (los triángulos de
// corteza, sin el follaje ni el nivel 'lejos'), para la colisión de los
// árboles (scripts/assets/troncos.mjs → src/sim/troncos.js) y su prueba
// (tests/unit/troncos.test.js). Solo Node: lee los .glb de public/models.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const MODELOS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/models');

let io = null;
async function lector() {
  if (io) return io;
  await MeshoptDecoder.ready;
  io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  return io;
}

function mul(m, x, y, z, out, o) {
  out[o] = m[0] * x + m[4] * y + m[8] * z + m[12];
  out[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
  out[o + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
}

/**
 * Lee un modelo ('vegetacion/arbol_mango', 'utileria/arbol_copa_ancha'...).
 * Devuelve { alto, minY, tris }: el alto de la caja de todas las partes de
 * 'cerca' (la misma que tpl.height de render/props.js) y los triángulos de
 * corteza (9 números cada uno, en el marco del modelo).
 */
export async function leerTronco(modelo) {
  const doc = await (await lector()).read(path.join(MODELOS, `${modelo}.glb`));
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const tris = [];
  let minY = Infinity;
  let maxY = -Infinity;
  const p = [0, 0, 0];
  const v = new Float64Array(9);
  const visitar = (node, lejos) => {
    const enLejos = lejos || node.getName() === 'lejos';
    const mesh = node.getMesh();
    if (mesh && !enLejos) {
      const m = node.getWorldMatrix();
      for (const prim of mesh.listPrimitives()) {
        const mat = prim.getMaterial();
        // Hojas: como render/vegetation.js (prepareLeaves): 'follaje' o con recorte de alfa.
        const hoja = !mat || mat.getName() === 'follaje' || mat.getAlphaMode() === 'MASK';
        const pos = prim.getAttribute('POSITION');
        const n = pos.getCount();
        for (let i = 0; i < n; i++) {
          pos.getElement(i, p);
          const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        if (hoja) continue;
        const idx = prim.getIndices();
        const nt = idx ? idx.getCount() : n;
        for (let t = 0; t + 2 < nt; t += 3) {
          for (let k = 0; k < 3; k++) {
            pos.getElement(idx ? idx.getScalar(t + k) : t + k, p);
            mul(m, p[0], p[1], p[2], v, k * 3);
          }
          tris.push(...v);
        }
      }
    }
    for (const c of node.listChildren()) visitar(c, enLejos);
  };
  for (const n of scene.listChildren()) visitar(n, false);
  return { alto: maxY - minY, minY, tris: Float64Array.from(tris) };
}

/**
 * Corte del tronco a la altura y (marco del modelo): los puntos [x, z, ...]
 * donde los triángulos de corteza cruzan el plano (vacío si no lo cruzan).
 */
export function cortar(tris, y) {
  const out = [];
  for (let t = 0; t < tris.length; t += 9) {
    for (let k = 0; k < 3; k++) {
      const a = t + k * 3;
      const b = t + ((k + 1) % 3) * 3;
      const ya = tris[a + 1];
      const yb = tris[b + 1];
      if ((ya < y) === (yb < y)) continue;
      const f = (y - ya) / (yb - ya);
      out.push(tris[a] + (tris[b] - tris[a]) * f, tris[a + 2] + (tris[b + 2] - tris[a + 2]) * f);
    }
  }
  return out;
}

/**
 * Trozos de un corte (cortar): cada triángulo da un segmento (4 números) y los
 * segmentos que comparten punta forman un trozo (el contorno del tronco, de
 * una rama...). Devuelve [{ p: [x, z, ...], x0, x1, z0, z1 }].
 */
export function trozos(p) {
  const n = p.length >> 2;
  const padre = Array.from({ length: n }, (_, i) => i);
  const raiz = (i) => {
    while (padre[i] !== i) i = padre[i] = padre[padre[i]];
    return i;
  };
  const visto = new Map();
  for (let j = 0; j < n; j++) {
    for (let k = 0; k < 2; k++) {
      const key = `${Math.round(p[j * 4 + k * 2] * 1e4)},${Math.round(p[j * 4 + k * 2 + 1] * 1e4)}`;
      const o = visto.get(key);
      if (o === undefined) visto.set(key, j);
      else padre[raiz(j)] = raiz(o);
    }
  }
  const grupos = new Map();
  for (let j = 0; j < n; j++) {
    const r = raiz(j);
    let g = grupos.get(r);
    if (!g) grupos.set(r, (g = { p: [], x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity }));
    for (let k = 0; k < 4; k += 2) {
      const x = p[j * 4 + k];
      const z = p[j * 4 + k + 1];
      g.p.push(x, z);
      if (x < g.x0) g.x0 = x;
      if (x > g.x1) g.x1 = x;
      if (z < g.z0) g.z0 = z;
      if (z > g.z1) g.z1 = z;
    }
  }
  return [...grupos.values()];
}

/** Distancia (m) del punto (x, z) a la caja de un trozo (0 si cae dentro). */
const aTrozo = (g, x, z) => Math.hypot(Math.max(g.x0 - x, 0, x - g.x1), Math.max(g.z0 - z, 0, z - g.z1));

/**
 * El trozo del tronco en un corte: el más cercano a (cx, cz), el centro del
 * tronco un poco más abajo; null si no hay ninguno a menos de `lejos` m (las
 * ramas sueltas y la copa no cuentan: con ellas la caja cerraba andenes).
 */
export function trozoTronco(p, cx, cz, lejos = 0.6) {
  let mejor = null;
  let d = lejos;
  for (const g of trozos(p)) {
    const dg = aTrozo(g, cx, cz);
    if (dg < d || (dg === d && mejor === null)) {
      d = dg;
      mejor = g;
    }
  }
  return mejor;
}
