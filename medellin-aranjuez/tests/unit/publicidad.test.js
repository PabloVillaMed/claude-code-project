// Publicidad de la calle y tótem del parque (sim/marcas.js, sim/publicidad.js,
// render/publicidad.js y assets-src/utileria/publicidad_calle.py).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { city } from './helpers.js';
import { AFICHES, MARCA, MARCAS, MUPIS, PATROCINIO_TIENDA, SOMBRILLAS, VALLAS } from '../../src/sim/marcas.js';
import { PARADERO, VALLA } from '../../src/sim/publicidad.js';
import { onRoad } from '../../src/sim/terrain.js';
import { pointInPoly } from '../../src/sim/geom2d.js';

const c = city();
const sinTildes = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

describe('marcas', () => {
  it('ninguna lleva el nombre de la marca real (son parodias)', () => {
    const reales = ['Postobón', 'Colombiana', 'Pony Malta', 'Águila', 'Pilsen', 'Club Colombia', 'Poker', 'Antioqueño', 'Aguardiente Antioqueño', 'Café Sello Rojo', 'Sello Rojo', 'Colanta', 'Alpina', 'Ramo', 'Ponqué Ramo', 'Jet', 'Chocolatina Jet', 'Zenú', 'Salchichas Zenú', 'Margarita', 'Papas Margarita', 'Crem Helado'].map(sinTildes);
    for (const m of MARCAS) {
      expect(reales).not.toContain(sinTildes(m.nombre));
      for (const palabra of sinTildes(m.nombre).split(' ')) expect(['postobon', 'pony', 'aguila', 'pilsen', 'poker', 'antioqueno', 'colanta', 'alpina', 'ramo', 'jet', 'zenu', 'margarita', 'crem']).not.toContain(palabra);
    }
  });

  it('las listas usan marcas que existen y llenan sus casillas del atlas', () => {
    for (const id of [...VALLAS, ...MUPIS, ...AFICHES, ...PATROCINIO_TIENDA, ...SOMBRILLAS]) expect(MARCA[id]).toBeTruthy();
    expect(VALLAS).toHaveLength(8);
    expect(MUPIS).toHaveLength(8);
    expect(AFICHES).toHaveLength(16);
  });
});

describe('tótem del Parque de Aranjuez', () => {
  const totems = c.props.filter((p) => p.type === 'totemParque');
  const parque = c.areas.find((a) => a.kind === 'parque' && /Aranjuez/.test(a.name));

  it('hay uno, dentro del parque, cerca de la esquina de la Calle 93 con la Carrera 49A', () => {
    expect(totems).toHaveLength(1);
    const t = totems[0];
    expect(pointInPoly(t.x, t.z, parque.poly)).toBe(true);
    expect(Math.hypot(t.x - t.esquina.x, t.z - t.esquina.z)).toBeLessThan(35);
    expect(onRoad(t.x, t.z)).toBe(false);
  });

  it('mira a la calle (afuera del parque) y choca', () => {
    const t = totems[0];
    const [cx, cz] = parque.c;
    // +Z del modelo = (sin rot, cos rot): hacia afuera, lejos del centro del parque.
    expect(Math.sin(t.rot) * (t.x - cx) + Math.cos(t.rot) * (t.z - cz)).toBeGreaterThan(0);
    expect(c.collision.pointBlocked(t.x, t.z)).toBe(true);
  });
});

describe('paraderos con techo y mupi', () => {
  const paraderos = c.props.filter((p) => p.type === 'busStop' && p.abrigo);

  it('hay varios en las vías principales, separados', () => {
    expect(paraderos.length).toBeGreaterThanOrEqual(8);
    for (let i = 0; i < paraderos.length; i++) for (let k = i + 1; k < paraderos.length; k++) expect(Math.hypot(paraderos[i].x - paraderos[k].x, paraderos[i].z - paraderos[k].z)).toBeGreaterThan(PARADERO.cada * 0.5);
  });

  it('en el andén, con su marca, y la banca y el mupi chocan', () => {
    for (const p of paraderos) {
      expect(onRoad(p.x, p.z)).toBe(false);
      expect(MUPIS).toContain(p.marca);
      // La banca queda unos 0,35 m detrás del origen (hacia −z local).
      const bx = p.x - Math.sin(p.rot) * 0.35;
      const bz = p.z - Math.cos(p.rot) * 0.35;
      expect(c.collision.pointBlocked(bx, bz)).toBe(true);
      // Debajo del techo, adelante, se camina.
      expect(c.collision.pointBlocked(p.x + Math.sin(p.rot) * 0.3, p.z + Math.cos(p.rot) * 0.3)).toBe(false);
    }
  });
});

describe('vallas de azotea', () => {
  const vallas = c.props.filter((p) => p.type === 'valla');

  it('pocas, separadas, lejos del parque y sobre una azotea plana', () => {
    expect(vallas.length).toBeGreaterThanOrEqual(3);
    expect(vallas.length).toBeLessThanOrEqual(VALLA.max);
    const parque = c.areas.find((a) => a.kind === 'parque' && /Aranjuez/.test(a.name));
    for (let i = 0; i < vallas.length; i++) {
      const v = vallas[i];
      expect(Math.hypot(v.x - parque.c[0], v.z - parque.c[1])).toBeGreaterThan(VALLA.lejosDelParque - 30);
      for (let k = i + 1; k < vallas.length; k++) expect(Math.hypot(v.x - vallas[k].x, v.z - vallas[k].z)).toBeGreaterThanOrEqual(VALLA.separacion);
      const b = c.buildings.find((q) => Math.abs(q.topY - v.y) < 1e-6 && pointInPoly(v.x, v.z, [[q.minX, q.minZ], [q.maxX, q.minZ], [q.maxX, q.maxZ], [q.minX, q.maxZ]]));
      expect(b).toBeTruthy();
      expect(['terraza', 'plancha']).toContain(b.roof);
      expect(VALLAS).toContain(v.marca);
    }
  });
});

describe('caras de los anuncios', () => {
  it('el juego y el guion de Blender usan los mismos rectángulos', async () => {
    const { CARAS_PUBLICIDAD, celdaAnuncio } = await import('../../src/render/publicidad.js');
    const py = fs.readFileSync(new URL('../../assets-src/utileria/publicidad_calle.py', import.meta.url), 'utf8');
    const bloque = py.slice(py.indexOf('CARAS = {'), py.indexOf('}', py.indexOf('CARAS = {')));
    for (const [tipo, caras] of Object.entries(CARAS_PUBLICIDAD)) {
      const linea = bloque.split('\n').find((l) => l.includes(`'${tipo}'`));
      const nums = [...linea.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
      const esperado = caras.flatMap(([[x, y, z], w, h]) => [x, y, z, w, h]);
      // En Python el centro del mupi va como 1.62 ± 0.081: se comparan las sumas.
      const suma = (a) => a.reduce((s, v) => s + v, 0);
      expect(Math.abs(suma(nums) - suma(esperado))).toBeLessThan(0.01);
    }
    for (const f of ['valla', 'mupi', 'afiche']) {
      for (const i of [0, 7]) for (const v of celdaAnuncio(f, i)) expect(v >= 0 && v <= 1).toBe(true);
    }
  });
});
