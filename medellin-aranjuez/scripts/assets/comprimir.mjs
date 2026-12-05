// Comprime los .glb exportados desde Blender (docs/BLENDER.md): suelda los
// vértices repetidos, quita lo que no se usa y comprime la geometría con
// meshopt (el juego la lee con MeshoptDecoder, render/assets.js).
// Idempotente: un archivo ya comprimido queda igual.
//
//   node scripts/assets/comprimir.mjs public/models/vegetacion/araucaria.glb [...]
//   --recorte=mat1,mat2: esos materiales con alfa recortado (MASK) en vez de
//   mezclado (paneles perforados, hojas): sin problemas de orden al dibujar.
//   --nombres: no junta materiales iguales con nombres distintos (vehículos:
//   el juego cambia cada material por su clave: pintura, vidrio, faro...).

import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const nombres = process.argv.includes('--nombres');
const recorte = process.argv.find((a) => a.startsWith('--recorte='))?.slice(10).split(',') ?? [];
for (const file of process.argv.slice(2).filter((a) => !a.startsWith('--'))) {
  const antes = fs.statSync(file).size;
  const doc = await io.read(file);
  for (const m of doc.getRoot().listMaterials()) if (recorte.includes(m.getName())) m.setAlphaMode('MASK').setAlphaCutoff(0.5);
  await doc.transform(weld(), dedup({ keepUniqueNames: nombres }), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(file, doc);
  console.log(file, `${(antes / 1024).toFixed(0)} KB → ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
}
