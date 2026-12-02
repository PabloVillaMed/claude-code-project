// El clip de baile (captura de movimiento) acompasado con la música del local:
// hombres y mujeres con su tempo propio, a doble o a medio tiempo si hace falta.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { CLIP_BAILE, ritmoClip } from '../../src/game/clubLife.js';
import { TEMPOS } from '../../src/sim/clubLife.js';

describe('clip de baile', () => {
  it('cada estilo del clip queda dentro del rango, para hombres y mujeres', () => {
    for (const estilo of CLIP_BAILE.estilos) {
      for (const bpmClip of [CLIP_BAILE.bpm, CLIP_BAILE.bpmF]) {
        const r = ritmoClip(TEMPOS[estilo].bpm, bpmClip);
        expect(r).toBeGreaterThanOrEqual(CLIP_BAILE.min);
        expect(r).toBeLessThanOrEqual(CLIP_BAILE.max);
      }
    }
  });

  it('a medio tiempo antes que recortar: la electrónica (126) con el de mujer (75) va a 0,84', () => {
    expect(ritmoClip(126, 75)).toBeCloseTo(0.84, 2);
    expect(ritmoClip(95, 75)).toBeCloseTo(95 / 75, 5);
    // El de hombre no cambia: 95 / 100.
    expect(ritmoClip(95, CLIP_BAILE.bpm)).toBeCloseTo(0.95, 5);
  });

  it('animaciones.glb trae el baile de mujer', () => {
    const glb = fs.readFileSync('public/models/personajes/animaciones.glb');
    const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
    // Los clips van empacados en una sola animación; la lista está en los extras de la escena.
    const nombres = Object.keys(json.scenes[0].extras.clips);
    expect(nombres).toContain('m_dance');
    expect(nombres).toContain('f_dance');
  });
});
