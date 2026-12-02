// Losas de concreto del Parque de Aranjuez y del carril del Metroplús que
// pasa frente a él (levantamiento: "losas de concreto gris con juntas",
// #b9b7b1 el parque y #9a9994 la vía; observado en Street View, sep. 2025).
// La foto de concrete_floor_02 es café y manchada, y bajo los mangos se leía
// como tierra: el color va en un canvas propio y la textura de Poly Haven
// queda solo para el relieve y la rugosidad.
//
// Determinista (semilla fija) y sin archivos nuevos.

import * as THREE from 'three';
import { makeRng } from '../sim/rng.js';

/** Parque: una repetición = 4 m (UV de la plaza x / 4), 4 × 4 losas de 1 m. */
export const LOSAS_PARQUE = { n: 4, base: [186, 184, 178], junta: 3, semilla: 9294 };
/** Carril del Metroplús: una repetición = 9 m (UV de las vías x / 9), 2 × 2 losas de 4,5 m. */
export const LOSAS_VIA = { n: 2, base: [158, 157, 152], junta: 2, semilla: 4949 };

/** CanvasTexture de las losas (null fuera del navegador). */
export function texturaLosas({ n, base, junta, semilla } = LOSAS_PARQUE, size = 512) {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  const rng = makeRng(semilla);
  const L = size / n;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      // Cada losa con su tono (unas más nuevas, otras más curtidas).
      const v = 0.92 + rng.next() * 0.12;
      g.fillStyle = `rgb(${base.map((c) => Math.round(c * v)).join(',')})`;
      g.fillRect(i * L, j * L, L, L);
      // Manchas suaves de uso y de humedad, dentro de la losa.
      for (let k = 0; k < 14; k++) {
        const r = rng.range(L * 0.05, L * 0.3);
        const x = i * L + rng.range(r, L - r);
        const y = j * L + rng.range(r, L - r);
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        const oscura = rng.chance(0.7);
        gr.addColorStop(0, oscura ? 'rgba(70, 66, 58, 0.07)' : 'rgba(255, 255, 250, 0.06)');
        gr.addColorStop(1, 'rgba(0, 0, 0, 0)');
        g.fillStyle = gr;
        g.fillRect(x - r, y - r, 2 * r, 2 * r);
      }
    }
  }
  // Grano fino del concreto.
  const img = g.getImageData(0, 0, size, size);
  const d = img.data;
  for (let p = 0; p < d.length; p += 4) {
    const e = (rng.next() - 0.5) * 14;
    d[p] += e;
    d[p + 1] += e;
    d[p + 2] += e;
  }
  g.putImageData(img, 0, 0);
  // Juntas: las del borde van partidas a la mitad para que la repetición empate.
  g.fillStyle = 'rgba(96, 94, 89, 0.85)';
  for (let k = 0; k <= n; k++) {
    g.fillRect(k * L - junta / 2, 0, junta, size);
    g.fillRect(0, k * L - junta / 2, size, junta);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
