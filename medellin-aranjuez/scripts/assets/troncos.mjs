// Cortes del tronco de cada modelo de árbol, para su colisión (sim/arboles.js):
// en cada altura, la caja de la corteza en el marco del modelo (mm): hasta
// dónde llega hacia +x, +z, −x y −z. Lee public/models y escribe src/sim/troncos.js.
//
//   node scripts/assets/troncos.mjs
//
// Volver a correrlo si cambia un modelo de árbol o ESPECIES_ARBOL.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ARBOL_ESCALA_MIN, ARBOL_HUNDIDO, ARBOL_LADERA_MAX, ARBOL_TRONCO, ESPECIES_ARBOL } from '../../src/sim/especiesArbol.js';
import { cortar, leerTronco, trozoTronco } from './cortes-tronco.mjs';

const SALIDA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/sim/troncos.js');
const NIVELES = 50; // cortes por alto del modelo
const DIRS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

const modelos = new Map();
for (const sp of Object.values(ESPECIES_ARBOL)) modelos.set(sp.model, Math.min(modelos.get(sp.model) ?? Infinity, sp.h));

const out = {};
for (const [model, hMin] of modelos) {
  const ruta = model.includes('/') ? model : `utileria/${model}`;
  const M = await leerTronco(ruta);
  if (!M.tris.length) {
    console.log(`${model}: sin corteza (no se corta)`);
    continue;
  }
  const paso = M.alto / NIVELES;
  // Hasta lo más alto que pide la colisión (en ladera), en el árbol más bajo de ese modelo (con holgura).
  const sy = ((hMin * ARBOL_ESCALA_MIN) / M.alto) * 0.94;
  const n = Math.min(NIVELES, Math.ceil((ARBOL_TRONCO[1] + ARBOL_LADERA_MAX + ARBOL_HUNDIDO) / sy / paso) + 2);
  const s = [];
  // Solo el tronco: en cada corte, el trozo de corteza más cerca del tronco
  // del corte de abajo (sin las ramas ni la copa), empezando en el eje del modelo.
  let cx = 0;
  let cz = 0;
  for (let i = 0; i <= n; i++) {
    const g = trozoTronco(cortar(M.tris, M.minY + i * paso + 1e-6), cx, cz);
    if (!g) {
      s.push(null);
      continue;
    }
    cx = (g.x0 + g.x1) / 2;
    cz = (g.z0 + g.z1) / 2;
    const p = g.p;
    s.push(
      DIRS.map(([ux, uz]) => {
        let m = -Infinity;
        for (let j = 0; j < p.length; j += 2) m = Math.max(m, p[j] * ux + p[j + 1] * uz);
        return Math.ceil(m * 1000);
      }),
    );
  }
  out[model] = { alto: +M.alto.toFixed(6), minY: +M.minY.toFixed(6), paso: +paso.toFixed(6), s };
  console.log(`${model}: alto ${M.alto.toFixed(2)}, ${s.length} cortes`);
}

const filas = Object.entries(out).map(
  ([k, v]) => `  '${k}': {\n    alto: ${v.alto},\n    minY: ${v.minY},\n    paso: ${v.paso},\n    s: [\n${v.s.map((r) => `      ${r ? `[${r.join(', ')}]` : 'null'},`).join('\n')}\n    ],\n  },`,
);
fs.writeFileSync(
  SALIDA,
  `// GENERADO por scripts/assets/troncos.mjs: no editar a mano.\n// Cortes del tronco de cada modelo de árbol (ver sim/arboles.js): alto del\n// modelo (caja de 'cerca'), base, paso entre cortes y, en cada corte, hasta\n// dónde llega la corteza hacia +x, +z, −x y −z (mm, marco del modelo).\nexport const TRONCOS = {\n${filas.join('\n')}\n};\n`,
);
console.log(`→ ${path.relative(process.cwd(), SALIDA)}`);
