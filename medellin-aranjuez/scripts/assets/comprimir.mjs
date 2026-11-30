// Comprime los .glb exportados desde Blender (docs/BLENDER.md): suelda los
// vértices repetidos, quita lo que no se usa y comprime la geometría con
// meshopt (el juego la lee con MeshoptDecoder, render/assets.js).
// Idempotente: un archivo ya comprimido queda igual.
//
//   node scripts/assets/comprimir.mjs public/models/vegetacion/araucaria.glb [...]

import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

for (const file of process.argv.slice(2)) {
  const antes = fs.statSync(file).size;
  const doc = await io.read(file);
  await doc.transform(weld(), dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(file, doc);
  console.log(file, `${(antes / 1024).toFixed(0)} KB → ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
}
