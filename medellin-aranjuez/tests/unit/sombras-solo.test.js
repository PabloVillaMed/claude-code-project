// REN-01: copias de solo sombra en celdas chicas y terreno en losas.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SHADOW_CELL, ShadowProxies, proxyable, showInShadowPassOnly } from '../../src/render/shadowProxies.js';
import { splitByTile } from '../../src/render/cityRenderer.js';

/** Malla de `n` x `n` cuadros de `step` m en el plano XZ (y = altura fija). */
function grid(n, step, y = 0) {
  const pos = [];
  const idx = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) pos.push(i * step, y, j * step);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  return g;
}

describe('sombras solo en el mapa de sombras (REN-01)', () => {
  it('copia todos los triángulos a celdas chicas, sin repetir vértices', () => {
    const sp = new ShadowProxies();
    const g = grid(20, 16); // 320 m de lado: 3 x 3 celdas de 128 m
    expect(sp.add(g)).toBe(true);
    const root = new THREE.Group();
    const group = sp.build(root);
    expect(group.visible).toBe(false);
    expect(group.parent).toBe(root);
    const cells = Math.ceil((20 * 16) / SHADOW_CELL) ** 2;
    expect(group.children.length).toBe(cells);
    let tris = 0;
    let verts = 0;
    for (const m of group.children) {
      expect(m.castShadow).toBe(true);
      expect(m.material.colorWrite).toBe(false);
      expect(m.geometry.boundingSphere).not.toBeNull();
      tris += m.geometry.index.count / 3;
      verts += m.geometry.attributes.position.count;
    }
    expect(tris).toBe(20 * 20 * 2);
    // Los vértices se comparten dentro de la celda (solo se repiten en los bordes).
    expect(verts).toBeLessThan(20 * 20 * 2 * 3 * 0.25);
    // Posiciones de vuelta en el mundo: la celda va en su sitio.
    const world = new THREE.Box3().setFromObject(group);
    expect(world.min.x).toBeCloseTo(0, 3);
    expect(world.max.x).toBeCloseTo(320, 3);
  });

  it('las de doble cara van en los dos sentidos (una sola malla por celda)', () => {
    const sp = new ShadowProxies();
    sp.add(grid(2, 4), THREE.DoubleSide);
    const group = sp.build(new THREE.Group());
    expect(group.children.length).toBe(1);
    expect(group.children[0].geometry.index.count / 3).toBe(2 * 2 * 2 * 2);
    expect(group.children[0].material.side).toBe(THREE.FrontSide);
  });

  it('solo materiales opacos sin recortes pasan su sombra a las copias', () => {
    expect(proxyable(new THREE.MeshStandardMaterial())).toBe(true);
    expect(proxyable(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }))).toBe(true);
    expect(proxyable(new THREE.MeshStandardMaterial({ alphaTest: 0.5 }))).toBe(false);
    expect(proxyable(new THREE.MeshStandardMaterial({ transparent: true }))).toBe(false);
    expect(proxyable([new THREE.MeshStandardMaterial()])).toBe(false);
  });

  it('el grupo se ve solo mientras se dibuja el mapa de sombras', () => {
    const seen = [];
    const group = new THREE.Group();
    const renderer = { shadowMap: { render: () => seen.push(group.visible) } };
    showInShadowPassOnly(renderer, group);
    showInShadowPassOnly(renderer, group); // idempotente
    expect(group.visible).toBe(false);
    renderer.shadowMap.render();
    expect(seen).toEqual([true]);
    expect(group.visible).toBe(false);
  });
});

describe('terreno en losas (REN-01)', () => {
  it('reparte todos los triángulos y comparte los atributos', () => {
    const g = grid(30, 40); // 1200 m de lado: 2 x 2 losas de 600 m
    const tiles = splitByTile(g, 600);
    expect(tiles.length).toBe(4);
    let tris = 0;
    for (const t of tiles) {
      expect(t.attributes.position).toBe(g.attributes.position);
      expect(t.boundingSphere.radius).toBeLessThan(600);
      tris += t.index.count / 3;
    }
    expect(tris).toBe(g.index.count / 3);
  });

  it('una sola losa: la misma geometría', () => {
    const g = grid(4, 10);
    expect(splitByTile(g, 600)).toEqual([g]);
  });
});
