// Efectos visuales: trazadoras, fogonazos, chispas, sangre, humo, fuego,
// explosiones, marcas de quemado y marcadores de misión / puntos de interés.
//
// Todo sale de cuatro dibujos reciclados (sin crear nada en la GPU durante el
// juego):
//   - partículas aditivas (Points): puntos de luz y lenguas de fuego, que usan
//     el atlas de bocanadas, giran y cambian de color con la edad (blanco →
//     amarillo → naranja → rojo oscuro);
//   - humo (Points, alfa normal): bocanadas del atlas que giran, crecen,
//     aparecen suave, van más oscuras abajo que arriba y derivan con el viento;
//   - estelas (cuadros instanciados): chispas, esquirlas y brasas alargadas en
//     la dirección en que vuelan;
//   - marcas de quemado en el piso (instancias recicladas).
// El atlas de bocanadas (2 × 2) se dibuja con ruido al arrancar: no hay
// texturas externas.

import * as THREE from 'three';
import { glowSprite } from './cityRenderer.js';
import { groundHeight } from '../sim/terrain.js';

const MAX_SKIDS = 900;

const MAX_PARTICLES = 1500;
const MAX_SMOKE = 400;
/** Estelas (chispas, brasas, esquirlas) a la vez. */
export const MAX_ESTELAS = 600;
/** Marcas de quemado en el piso (las más viejas se reciclan). */
export const MAX_QUEMADOS = 12;
/** Trazadoras recicladas: líneas con su propia geometría y material, creadas una vez (un tiro no crea nada en la GPU). */
export const MAX_TRAZADORAS = 24;

/** Golpe a un animal: cuántas motas oscuras y de qué tamaño (m); poquito a propósito. */
export const ANIMAL_HIT = { drops: 2, size: 0.07 };

/** Vidrio de carro roto por un tiro: astillas claras que brillan y caen (cuántas, tamaño en m, vida en s) y un polvillo blanco. */
export const VIDRIO_HIT = { shards: 16, size: 0.085, life: 0.6, speed: 2.4, dust: 0.25 };

/** Viento suave (m/s) que arrastra el humo. */
export const VIENTO = { x: 0.35, z: 0.12 };

/**
 * Explosión: cuántas partes de cada fase. Bola de fuego (lenguas que se
 * expanden y frenan), escombros encendidos, anillo de polvo a ras de piso y
 * columna de humo que sube en tandas.
 */
export const EXPLOSION = { bola: 30, escombros: 70, anillo: 16, columna: 28, quemado: [2.8, 3.6] };

/** Fuego de un carro: lenguas por segundo, brasas por segundo y luz que titila (intensidad, alcance en m). */
export const FUEGO = { lenguas: 40, brasas: 9, humo: 11, luz: 22, alcance: 10 };

// ------------------------------------------------------------------ texturas

let _atlas = null;
let _quemado = null;

/** Ruido de valor 2D con semilla (suave, sin repetición visible en 128 px). */
function ruido(seed) {
  const h = (x, y) => {
    let n = (x * 374761393 + y * 668265263 + seed * 982451653) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const s = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = s(x - xi);
    const fy = s(y - yi);
    const a = h(xi, yi);
    const b = h(xi + 1, yi);
    const c = h(xi, yi + 1);
    const d = h(xi + 1, yi + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

function fbm(n, x, y) {
  let v = 0;
  let amp = 0.5;
  let f = 1;
  for (let o = 0; o < 5; o++) {
    v += amp * n(x * f, y * f);
    f *= 2.03;
    amp *= 0.5;
  }
  return v;
}

/**
 * Atlas de 2 × 2 bocanadas (alfa con ruido fractal y caída redonda, bordes
 * deshilachados). Lo usan el humo y las lenguas de fuego.
 */
export function smokeAtlas() {
  if (_atlas) return _atlas;
  const N = 128;
  const c = document.createElement('canvas');
  c.width = c.height = N * 2;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(N * 2, N * 2);
  for (let cell = 0; cell < 4; cell++) {
    const n = ruido(cell * 7 + 3);
    const ox = (cell % 2) * N;
    const oy = Math.floor(cell / 2) * N;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const u = (x + 0.5) / N - 0.5;
        const v = (y + 0.5) / N - 0.5;
        const r = Math.hypot(u, v) * 2;
        // Borde deformado por el ruido: la bocanada no es un círculo.
        const borde = 0.78 + 0.28 * (fbm(n, u * 3 + 11, v * 3 + 5) - 0.5) * 2;
        const caida = Math.max(0, 1 - r / borde);
        const textura = 0.45 + 0.75 * fbm(n, u * 6, v * 6);
        const a = Math.min(1, caida * caida * (3 - 2 * caida) * textura * 1.25);
        const i = ((oy + y) * N * 2 + ox + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
        img.data[i + 3] = Math.round(a * 255);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  _atlas = new THREE.CanvasTexture(c);
  _atlas.colorSpace = THREE.NoColorSpace;
  return _atlas;
}

/** Marca de quemado: mancha oscura de borde irregular con salpicaduras. */
function scorchTexture() {
  if (_quemado) return _quemado;
  const N = 128;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(N, N);
  const n = ruido(91);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N - 0.5;
      const v = (y + 0.5) / N - 0.5;
      const ang = Math.atan2(v, u);
      const r = Math.hypot(u, v) * 2;
      // Rayos de hollín: el borde sale en puntas.
      const borde = 0.62 + 0.22 * fbm(n, Math.cos(ang) * 2.5 + 4, Math.sin(ang) * 2.5 + 4) + 0.12 * Math.max(0, Math.sin(ang * 7 + fbm(n, u * 4, v * 4) * 6));
      const k = Math.max(0, 1 - r / borde);
      const a = Math.min(1, k * 1.6) * (0.55 + 0.45 * fbm(n, u * 9 + 20, v * 9));
      const i = (y * N + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  _quemado = new THREE.CanvasTexture(c);
  _quemado.colorSpace = THREE.NoColorSpace;
  return _quemado;
}

/** Color del fuego según la edad (0 = recién salido, 1 = se apaga): blanco → amarillo → naranja → rojo oscuro. */
export function colorFuego(t, out = [0, 0, 0]) {
  const P = [
    [0, 1.0, 0.95, 0.82],
    [0.18, 1.0, 0.74, 0.3],
    [0.5, 0.95, 0.38, 0.08],
    [0.8, 0.55, 0.12, 0.03],
    [1, 0.18, 0.04, 0.01],
  ];
  let i = 0;
  while (i < P.length - 2 && t > P[i + 1][0]) i++;
  const a = P[i];
  const b = P[i + 1];
  const k = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0])));
  out[0] = a[1] + (b[1] - a[1]) * k;
  out[1] = a[2] + (b[2] - a[2]) * k;
  out[2] = a[3] + (b[3] - a[3]) * k;
  return out;
}

// ------------------------------------------------------------------ shaders

/** Gira gl_PointCoord y busca la celda del atlas (fuera del cuadro girado: transparente). */
const ATLAS_GLSL = /* glsl */ `
  float atlasAlpha(sampler2D atlas, vec2 pc, float rot, float cell) {
    vec2 p = pc - 0.5;
    float c = cos(rot);
    float s = sin(rot);
    p = vec2(c * p.x - s * p.y, s * p.x + c * p.y) + 0.5;
    if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) return 0.0;
    vec2 off = vec2(mod(cell, 2.0), floor(cell / 2.0)) * 0.5;
    return texture2D(atlas, off + p * 0.5).a;
  }
`;

const POINTS_VS = /* glsl */ `
  attribute float size;
  attribute float rot;
  attribute float cell;
  attribute vec4 color4;
  varying vec4 vColor;
  varying float vRot;
  varying float vCell;
  void main() {
    vColor = color4;
    vRot = rot;
    vCell = cell;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * (420.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;

// ------------------------------------------------------------------ efectos

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this._initSkids();
    this._initQuemados();
    const atlas = smokeAtlas();

    // Partículas aditivas: puntos de luz (cell < 0) y lenguas de fuego (celda del atlas).
    this.pPos = new Float32Array(MAX_PARTICLES * 3);
    this.pCol = new Float32Array(MAX_PARTICLES * 4);
    this.pSize = new Float32Array(MAX_PARTICLES);
    this.pRot = new Float32Array(MAX_PARTICLES);
    this.pCell = new Float32Array(MAX_PARTICLES);
    this.particles = [];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    g.setAttribute('color4', new THREE.BufferAttribute(this.pCol, 4));
    g.setAttribute('size', new THREE.BufferAttribute(this.pSize, 1));
    g.setAttribute('rot', new THREE.BufferAttribute(this.pRot, 1));
    g.setAttribute('cell', new THREE.BufferAttribute(this.pCell, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: glowSprite() }, atlas: { value: atlas } },
      vertexShader: POINTS_VS,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        uniform sampler2D atlas;
        varying vec4 vColor;
        varying float vRot;
        varying float vCell;
        ${ATLAS_GLSL}
        void main() {
          float a = vCell < 0.0 ? texture2D(map, gl_PointCoord).a : atlasAlpha(atlas, gl_PointCoord, vRot, vCell);
          // El centro de las lenguas arde más que el borde.
          vec3 c = vCell < 0.0 ? vColor.rgb : vColor.rgb * (0.55 + 0.75 * a);
          gl_FragColor = vec4(c * a * vColor.a, a * vColor.a);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.name = 'efectos-luz';
    scene.add(this.points);

    // Humo (alfa normal): también la sangre, el polvo y las hojas.
    this.smokePos = new Float32Array(MAX_SMOKE * 3);
    this.smokeCol = new Float32Array(MAX_SMOKE * 4);
    this.smokeSize = new Float32Array(MAX_SMOKE);
    this.smokeRot = new Float32Array(MAX_SMOKE);
    this.smokeCell = new Float32Array(MAX_SMOKE);
    this.smoke = [];
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.smokePos, 3));
    sg.setAttribute('color4', new THREE.BufferAttribute(this.smokeCol, 4));
    sg.setAttribute('size', new THREE.BufferAttribute(this.smokeSize, 1));
    sg.setAttribute('rot', new THREE.BufferAttribute(this.smokeRot, 1));
    sg.setAttribute('cell', new THREE.BufferAttribute(this.smokeCell, 1));
    const smat = new THREE.ShaderMaterial({
      uniforms: { map: { value: glowSprite() }, atlas: { value: atlas } },
      vertexShader: POINTS_VS,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        uniform sampler2D atlas;
        varying vec4 vColor;
        varying float vRot;
        varying float vCell;
        ${ATLAS_GLSL}
        void main() {
          float a = vCell < 0.0 ? texture2D(map, gl_PointCoord).a : atlasAlpha(atlas, gl_PointCoord, vRot, vCell);
          // Luz de arriba: la parte de abajo de la bocanada, más oscura.
          float luz = vCell < 0.0 ? 1.0 : mix(1.08, 0.66, gl_PointCoord.y);
          gl_FragColor = vec4(vColor.rgb * luz, a * vColor.a);
        }
      `,
      transparent: true,
      depthWrite: false,
    });
    this.smokePoints = new THREE.Points(sg, smat);
    this.smokePoints.frustumCulled = false;
    this.smokePoints.name = 'efectos-humo';
    scene.add(this.smokePoints);

    // Estelas: cuadros instanciados a lo largo del recorrido de cada chispa.
    this.estelas = [];
    const eg = new THREE.InstancedBufferGeometry();
    eg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
    eg.setIndex([0, 1, 2, 0, 2, 3]);
    this.eA = new THREE.InstancedBufferAttribute(new Float32Array(MAX_ESTELAS * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.eB = new THREE.InstancedBufferAttribute(new Float32Array(MAX_ESTELAS * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.eC = new THREE.InstancedBufferAttribute(new Float32Array(MAX_ESTELAS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    eg.setAttribute('aTail', this.eA);
    eg.setAttribute('aHead', this.eB);
    eg.setAttribute('aColor', this.eC);
    eg.instanceCount = 0;
    const emat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        attribute vec3 aTail;
        attribute vec3 aHead;
        attribute vec4 aColor;
        varying vec3 vColor;
        varying vec2 vUv;
        void main() {
          vec4 a = modelViewMatrix * vec4(aTail, 1.0);
          vec4 b = modelViewMatrix * vec4(aHead, 1.0);
          vec4 p = mix(a, b, position.x);
          vec3 d = b.xyz - a.xyz + vec3(0.0, 1e-4, 0.0);
          vec3 lado = normalize(cross(d, p.xyz));
          p.xyz += lado * aColor.a * position.y;
          vColor = aColor.rgb;
          vUv = position.xy;
          gl_Position = projectionMatrix * p;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying vec2 vUv;
        void main() {
          float t = 1.0 - abs(vUv.y);
          float a = t * t * mix(0.12, 1.0, vUv.x);
          gl_FragColor = vec4(vColor * a, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.estelasMesh = new THREE.Mesh(eg, emat);
    this.estelasMesh.frustumCulled = false;
    this.estelasMesh.visible = false;
    this.estelasMesh.name = 'efectos-estelas';
    scene.add(this.estelasMesh);

    // Trazadoras.
    this.tracers = []; // las que se están viendo
    this.tracerMat = new THREE.LineBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    this.tracerPool = [];
    for (let i = 0; i < MAX_TRAZADORAS; i++) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3).setUsage(THREE.DynamicDrawUsage));
      const line = new THREE.Line(g, this.tracerMat.clone());
      line.frustumCulled = false; // (la caja de la geometría cambia en cada tiro)
      line.visible = false;
      line.name = 'trazadora';
      scene.add(line);
      this.tracerPool.push({ line, life: 0 });
    }

    // Luz de fogonazo / explosión / fuego reutilizable (una sola: agregar luces
    // recompila todos los materiales).
    this.flashLight = new THREE.PointLight(0xffb060, 0, 12, 2);
    scene.add(this.flashLight);
    this.flashTime = 0;
    this.explosions = [];
    this.fires = [];
    this._t = 0;
    this._col = [0, 0, 0];

    // Marcadores.
    this.markers = new Map();
    this.markerTime = 0;
  }

  _spawn(p) {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    p.rot ??= Math.random() * 6.28;
    p.spin ??= 0;
    p.cell ??= -1;
    p.grow ??= 0;
    p.drag ??= 0;
    p.delay ??= 0;
    this.particles.push(p);
  }

  /** Lengua de fuego: celda del atlas al azar, color según la edad (colorFuego). */
  _llama(x, y, z, vx, vy, vz, size, life, opts = {}) {
    this._spawn({ x, y, z, vx, vy, vz, life, max: life, r: 1, g: 1, b: 1, size, grav: opts.grav ?? 0, fuego: true, cell: Math.floor(Math.random() * 4), spin: (Math.random() - 0.5) * 3, grow: opts.grow ?? size * 0.8, drag: opts.drag ?? 0, delay: opts.delay ?? 0, brillo: opts.brillo ?? 1 });
  }

  /** Chispa, brasa o esquirla alargada en la dirección del vuelo. */
  _estela(x, y, z, vx, vy, vz, life, color, ancho = 0.025, opts = {}) {
    if (this.estelas.length >= MAX_ESTELAS) this.estelas.shift();
    this.estelas.push({ x, y, z, vx, vy, vz, life, max: life, r: color[0], g: color[1], b: color[2], ancho, grav: opts.grav ?? 9.8, drag: opts.drag ?? 0.4, largo: opts.largo ?? 0.035, titila: opts.titila ?? 0, delay: opts.delay ?? 0 });
  }

  muzzleFlash(pos, dir) {
    // Lengua corta hacia delante, un destello y unas chispitas.
    this._llama(pos.x + dir.x * 0.12, pos.y + dir.y * 0.12, pos.z + dir.z * 0.12, dir.x * 3, dir.y * 3, dir.z * 3, 0.42, 0.05, { grow: 1.5 });
    this._spawn({ x: pos.x, y: pos.y, z: pos.z, vx: 0, vy: 0, vz: 0, life: 0.04, max: 0.04, r: 1, g: 0.85, b: 0.5, size: 0.7, grav: 0 });
    for (let i = 0; i < 3; i++) {
      const s = 6 + Math.random() * 6;
      this._estela(pos.x, pos.y, pos.z, dir.x * s + (Math.random() - 0.5) * 2, dir.y * s + (Math.random() - 0.5) * 2, dir.z * s + (Math.random() - 0.5) * 2, 0.08, [1, 0.8, 0.45], 0.012, { largo: 0.02 });
    }
    // Humito del disparo.
    this.puff({ x: pos.x + dir.x * 0.25, y: pos.y, z: pos.z + dir.z * 0.25 }, 0.22, [0.62, 0.6, 0.58], 0.22, 0.25, 0.9);
    this.flashLight.position.copy(pos);
    this.flashLight.intensity = 6;
    this.flashLight.distance = 7;
    this.flashTime = 0.05;
  }

  tracer(from, to) {
    // La libre, o la que más pronto se iba a apagar.
    let t = null;
    for (const c of this.tracerPool) if (!t || c.life < t.life) t = c;
    const p = t.line.geometry.attributes.position;
    p.setXYZ(0, from.x, from.y, from.z);
    p.setXYZ(1, to.x, to.y, to.z);
    p.needsUpdate = true;
    if (t.life <= 0) this.tracers.push(t);
    t.life = 0.07;
    t.line.material.opacity = 0.9;
    t.line.visible = true;
  }

  impact(pos, normal, kind = 'spark') {
    if (kind === 'animal') {
      // Animal: poquito y pequeño (sin exagerar): dos motas oscuras y un poco de pelo en el aire.
      for (let i = 0; i < ANIMAL_HIT.drops; i++) {
        this.puff({ x: pos.x + (Math.random() - 0.5) * 0.08, y: pos.y + (Math.random() - 0.5) * 0.08, z: pos.z + (Math.random() - 0.5) * 0.08 }, ANIMAL_HIT.size, [0.32, 0.03, 0.03], 0.85, (Math.random() - 0.2) * 0.8, 0.35, { liso: true });
      }
      this.puff(pos, ANIMAL_HIT.size * 1.4, [0.55, 0.47, 0.38], 0.35, 0.5, 0.6);
      return;
    }
    if (kind === 'blood') {
      // La sangre no puede ser aditiva: va en el sistema de humo (alfa normal), con gotas que caen.
      for (let i = 0; i < 7; i++) {
        this.puff({ x: pos.x + (Math.random() - 0.5) * 0.2, y: pos.y + (Math.random() - 0.5) * 0.2, z: pos.z + (Math.random() - 0.5) * 0.2 }, 0.18, [0.42, 0.02, 0.02], 0.95, (Math.random() - 0.3) * 1.5, 0.45, { liso: true, grav: 3 });
      }
      return;
    }
    if (kind === 'glass') {
      // Vidrio roto: astillas que saltan hacia afuera del golpe (y hacia adentro del carro) y caen brillando.
      const V = VIDRIO_HIT;
      for (let i = 0; i < V.shards; i++) {
        const k = i % 3 === 0 ? -0.6 : 1; // (un tercio cae hacia adentro)
        this._spawn({
          x: pos.x,
          y: pos.y,
          z: pos.z,
          vx: (normal?.x ?? 0) * V.speed * k + (Math.random() - 0.5) * V.speed,
          vy: (normal?.y ?? 0) * V.speed * k + Math.random() * V.speed * 0.5,
          vz: (normal?.z ?? 0) * V.speed * k + (Math.random() - 0.5) * V.speed,
          life: V.life * (0.6 + Math.random() * 0.4),
          max: V.life,
          r: 0.72,
          g: 0.86,
          b: 0.95,
          size: V.size * (0.6 + Math.random() * 0.8),
          grav: 9.8,
        });
      }
      this.puff(pos, V.dust, [0.86, 0.9, 0.94], 0.4, 0.2, 0.45);
      return;
    }
    const nx = normal?.x ?? 0;
    const ny = normal?.y ?? 0;
    const nz = normal?.z ?? 0;
    if (kind === 'dust') {
      // Tierra o pared: motas que caen y una bocanada de polvo que se abre.
      for (let i = 0; i < 8; i++) {
        const s = 3;
        this._spawn({ x: pos.x, y: pos.y, z: pos.z, vx: nx * s + (Math.random() - 0.5) * s, vy: ny * s + Math.random() * s * 0.7, vz: nz * s + (Math.random() - 0.5) * s, life: 0.35, max: 0.35, r: 0.32, g: 0.28, b: 0.24, size: 0.08, grav: 9.8 });
      }
      this.puff(pos, 0.45, [0.52, 0.48, 0.42], 0.5, 0.35, 1.4, { vx: nx * 0.8, vz: nz * 0.8 });
      this.puff(pos, 0.3, [0.46, 0.42, 0.37], 0.4, 0.2, 1.0, { vx: nx * 1.4, vz: nz * 1.4 });
      return;
    }
    // Chispas de metal: estelas que rebotan hacia afuera y un destello.
    for (let i = 0; i < 9; i++) {
      const s = 4 + Math.random() * 4;
      this._estela(pos.x, pos.y, pos.z, nx * s + (Math.random() - 0.5) * s, ny * s + Math.random() * s * 0.6, nz * s + (Math.random() - 0.5) * s, 0.2 + Math.random() * 0.25, [1.8, 1.3 + Math.random() * 0.35, 0.6], 0.022);
    }
    this._spawn({ x: pos.x, y: pos.y, z: pos.z, vx: 0, vy: 0, vz: 0, life: 0.06, max: 0.06, r: 1, g: 0.85, b: 0.55, size: 0.35, grav: 0 });
  }

  /**
   * Marcas de llanta: segmentos oscuros sobre el asfalto detrás de las ruedas
   * traseras mientras el vehículo derrapa (anillo de instancias reciclado).
   */
  skid(v, on, dt) {
    void dt;
    if (!this.skids) this._initSkids();
    if (!on) {
      v._skidPrev = null;
      return;
    }
    const s = v.state;
    const fx = -Math.sin(s.heading);
    const fz = -Math.cos(s.heading);
    const rx = Math.cos(s.heading);
    const rz = -Math.sin(s.heading);
    const back = s.spec.length * 0.32;
    // Puntos de las llantas en dos juegos reciclados por vehículo (el actual y el anterior se turnan).
    const n = s.spec.twoWheels ? 1 : 2;
    const bufs = (v._skidBufs ??= [[{ x: 0, z: 0 }, { x: 0, z: 0 }], [{ x: 0, z: 0 }, { x: 0, z: 0 }]]);
    const prev = v._skidPrev;
    const cur = prev === bufs[0] ? bufs[1] : bufs[0];
    for (let k = 0; k < n; k++) {
      const t = n === 1 ? 0 : (k ? 0.42 : -0.42) * s.spec.width;
      cur[k].x = s.x - fx * back + rx * t;
      cur[k].z = s.z - fz * back + rz * t;
    }
    if (prev && Math.hypot(cur[0].x - prev[0].x, cur[0].z - prev[0].z) < 0.3) return;
    if (prev) {
      this.skids.visible = true;
      for (let k = 0; k < n; k++) {
        const a = prev[k];
        const b = cur[k];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len > 3) continue;
        const mx = (a.x + b.x) / 2;
        const mz = (a.z + b.z) / 2;
        this._sp.set(mx, groundHeight(mx, mz) + 0.025, mz);
        this._sq.setFromAxisAngle(this._up, Math.atan2(-(b.x - a.x), -(b.z - a.z)));
        this._ss.set(0.24, 1, len + 0.05);
        this.skids.setMatrixAt(this.skidNext, this._sm.compose(this._sp, this._sq, this._ss));
        this.skidNext = (this.skidNext + 1) % MAX_SKIDS;
        this.skids.count = Math.min(MAX_SKIDS, this.skids.count + 1);
      }
      this.skids.instanceMatrix.needsUpdate = true;
    }
    v._skidPrev = cur;
  }

  /**
   * Anillo de las marcas de llanta: se arma desde el principio (oculto hasta
   * la primera marca) para que el calentamiento compile su programa; antes se
   * armaba en el primer derrape, con un tirón en plena persecución.
   */
  _initSkids() {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: 0x0d0d0d, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    this.skids = new THREE.InstancedMesh(geo, mat, MAX_SKIDS);
    this.skids.count = 0;
    this.skids.frustumCulled = false;
    this.skids.visible = false;
    this.skidNext = 0;
    this.scene.add(this.skids);
    this._sm = new THREE.Matrix4();
    this._sq = new THREE.Quaternion();
    this._sp = new THREE.Vector3();
    this._ss = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this._n = new THREE.Vector3();
    this._q2 = new THREE.Quaternion();
  }

  /** Marcas de quemado de las explosiones (también desde el principio, por el calentamiento). */
  _initQuemados() {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ map: scorchTexture(), color: 0x0b0907, transparent: true, opacity: 0.72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5 });
    this.quemados = new THREE.InstancedMesh(geo, mat, MAX_QUEMADOS);
    this.quemados.count = 0;
    this.quemados.frustumCulled = false;
    this.quemados.visible = false;
    this.quemados.name = 'efectos-quemados';
    this.quemadoNext = 0;
    this.scene.add(this.quemados);
  }

  /**
   * Mancha de hollín en el piso bajo (x, z), de `size` m de diámetro, apoyada
   * en la pendiente del piso (la calzada tiene bombeo: plana se hundía y
   * quedaba cortada en línea recta).
   */
  scorch(x, z, size) {
    const r = size * 0.4;
    const hx = groundHeight(x + r, z) - groundHeight(x - r, z);
    const hz = groundHeight(x, z + r) - groundHeight(x, z - r);
    this._n.set(-hx, 2 * r, -hz).normalize();
    this._sp.set(x, groundHeight(x, z) + 0.05, z);
    this._sq.setFromUnitVectors(this._up, this._n).multiply(this._q2.setFromAxisAngle(this._up, Math.random() * 6.28));
    this._ss.set(size, 1, size);
    this.quemados.setMatrixAt(this.quemadoNext, this._sm.compose(this._sp, this._sq, this._ss));
    this.quemadoNext = (this.quemadoNext + 1) % MAX_QUEMADOS;
    this.quemados.count = Math.min(MAX_QUEMADOS, this.quemados.count + 1);
    this.quemados.instanceMatrix.needsUpdate = true;
    this.quemados.visible = true;
  }

  /**
   * Bocanada (humo, polvo, sangre, hojas): sube a `vy` m/s, crece, gira
   * despacio y se desvanece en `life` s. opts: vx, vz (velocidad lateral),
   * grav, drag (freno por segundo), delay (s antes de aparecer), liso (punto
   * redondo sin textura: gotas), grow (m/s).
   */
  puff(pos, size = 1, color = [0.2, 0.2, 0.2], alpha = 0.6, vy = 1.2, life = 2, opts = null) {
    if (this.smoke.length >= MAX_SMOKE) this.smoke.shift();
    this.smoke.push({
      x: pos.x,
      y: pos.y,
      z: pos.z,
      vx: opts?.vx ?? (Math.random() - 0.5) * 0.6,
      vy,
      vz: opts?.vz ?? (Math.random() - 0.5) * 0.6,
      life,
      max: life,
      size,
      grow: opts?.grow ?? size * 1.5,
      color,
      alpha,
      rot: Math.random() * 6.28,
      spin: (Math.random() - 0.5) * 0.8,
      cell: opts?.liso ? -1 : Math.floor(Math.random() * 4),
      grav: opts?.grav ?? 0,
      piso: opts?.piso ?? null,
      drag: opts?.drag ?? 0.25,
      delay: opts?.delay ?? 0,
    });
  }

  /**
   * Basura que sale de una bolsa (game/bolsas.js): pedazos de colores (papel,
   * cartón, plástico, cáscaras) que saltan hacia (dx, dz) según `vel`, caen al
   * piso, se arrastran y se quedan un rato; y una bocanada de polvo.
   */
  basura(pos, n, dx, dz, vel, colores) {
    const k = Math.min(1, 0.35 + vel / 12);
    const piso = pos.y - 0.22;
    for (let i = 0; i < n; i++) {
      const c = colores[i % colores.length];
      const a = Math.random() * Math.PI * 2;
      const h = (0.5 + Math.random() * 1.8) * k;
      const size = 0.05 + Math.random() * 0.08;
      const at = { x: pos.x + (Math.random() - 0.5) * 0.25, y: pos.y + Math.random() * 0.15, z: pos.z + (Math.random() - 0.5) * 0.25 };
      this.puff(at, size, c, 0.95, 1 + Math.random() * 2.4 * k, 2.6 + Math.random() * 2.2, {
        liso: true,
        grav: 9.8,
        drag: 0.5,
        grow: size * 0.05,
        piso,
        vx: Math.cos(a) * h + dx * vel * 0.22,
        vz: Math.sin(a) * h + dz * vel * 0.22,
      });
    }
    this.puff(pos, 0.32, [0.36, 0.33, 0.29], 0.3, 0.2, 0.8, { vx: dx * 0.6, vz: dz * 0.6 });
  }

  explosion(pos) {
    const E = EXPLOSION;
    const y = pos.y + 0.6;
    // Destello blanco.
    this._spawn({ x: pos.x, y: y + 0.4, z: pos.z, vx: 0, vy: 0, vz: 0, life: 0.14, max: 0.14, r: 1, g: 0.95, b: 0.85, size: 9, grav: 0 });
    // Bola de fuego: lenguas que salen rápido, frenan, crecen y suben.
    for (let i = 0; i < E.bola; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = Math.random() * Math.PI * 0.45;
      const s = 3 + Math.random() * 5;
      this._llama(pos.x, y, pos.z, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s + 1.5, Math.sin(a) * Math.cos(e) * s, 2.4 + Math.random() * 2, 0.8 + Math.random() * 0.5, { grow: 3.6, drag: 3.2, grav: -1.5, brillo: 1.4 });
    }
    // Escombros encendidos que caen con su estela.
    for (let i = 0; i < E.escombros; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = Math.random() * Math.PI * 0.5 - 0.1;
      const s = 7 + Math.random() * 15;
      this._estela(pos.x, y, pos.z, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s + 3, Math.sin(a) * Math.cos(e) * s, 0.6 + Math.random() * 0.9, [1.7, 1.0 + Math.random() * 0.4, 0.35], 0.04 + Math.random() * 0.03, { largo: 0.05, drag: 0.6 });
    }
    // Anillo de polvo a ras de piso.
    const gy = groundHeight(pos.x, pos.z);
    for (let i = 0; i < E.anillo; i++) {
      const a = (i / E.anillo) * Math.PI * 2 + Math.random() * 0.3;
      const s = 7 + Math.random() * 3;
      this.puff({ x: pos.x + Math.cos(a) * 0.8, y: gy + 0.4, z: pos.z + Math.sin(a) * 0.8 }, 1.3, [0.42, 0.38, 0.33], 0.55, 0.15, 2.4, { vx: Math.cos(a) * s, vz: Math.sin(a) * s, drag: 2.4, grow: 1.4 });
    }
    // Columna de humo negro que sube en tandas (después de la bola de fuego: si sale antes la tapa).
    for (let i = 0; i < E.columna; i++) {
      this.puff({ x: pos.x + (Math.random() - 0.5) * 2.2, y: y + 0.5, z: pos.z + (Math.random() - 0.5) * 2.2 }, 2.4 + Math.random() * 1.4, [0.07, 0.065, 0.06], 0.9, 2.4 + Math.random() * 2.4, 5 + Math.random() * 2.5, { delay: 0.35 + Math.random() * 0.9, drag: 0.3, grow: 1.8 });
    }
    this.scorch(pos.x, pos.z, E.quemado[0] + Math.random() * (E.quemado[1] - E.quemado[0]));
    this.flashLight.position.set(pos.x, pos.y + 2, pos.z);
    this.flashLight.intensity = 300;
    this.flashLight.distance = 40;
    this.flashTime = 0.4;
  }

  /** Fuego continuo (vehículo en llamas). Devuelve un id para apagarlo. */
  fire(getPos, duration = 6) {
    const f = { getPos, t: duration, acc: 0, accB: 0, accH: 0 };
    this.fires.push(f);
    return f;
  }

  /** Marcador vertical (haz de luz) para objetivos y tiendas. */
  setMarker(id, pos, color = 0xffd200, height = 3.5) {
    let m = this.markers.get(id);
    if (!m) {
      const group = new THREE.Group();
      // Geometrías y materiales compartidos por altura y color.
      const shared = (this._markerShared ??= new Map());
      const key = `${color}:${height}`;
      let sh = shared.get(key);
      if (!sh) {
        sh = {
          beamGeo: new THREE.CylinderGeometry(0.9, 0.9, height, 24, 1, true),
          // (forceSinglePass: aditivo y sin escribir profundidad, el orden de las caras no cambia nada; sin él three lo
          // dibuja en dos pasadas y le pone needsUpdate dos veces por cuadro: getParameters y la clave del programa cada vez.)
          beamMat: new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.14, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
          ringGeo: new THREE.TorusGeometry(0.95, 0.06, 8, 32).rotateX(Math.PI / 2),
          solid: new THREE.MeshBasicMaterial({ color }),
          arrowGeo: new THREE.ConeGeometry(0.35, 0.7, 4).rotateX(Math.PI),
        };
        shared.set(key, sh);
      }
      const beam = new THREE.Mesh(sh.beamGeo, sh.beamMat);
      beam.position.y = height / 2;
      const ring = new THREE.Mesh(sh.ringGeo, sh.solid);
      ring.position.y = 0.1;
      const arrow = new THREE.Mesh(sh.arrowGeo, sh.solid);
      arrow.position.y = height + 0.8;
      group.add(beam, ring, arrow);
      this.scene.add(group);
      m = { group, arrow };
      this.markers.set(id, m);
    }
    m.group.position.copy(pos);
    m.group.visible = true;
    return m;
  }

  removeMarker(id) {
    const m = this.markers.get(id);
    if (m) {
      m.group.removeFromParent();
      this.markers.delete(id);
    }
  }

  update(dt) {
    this._t += dt;
    this.markerTime += dt;
    for (const m of this.markers.values()) {
      m.arrow.position.y = m.arrow.position.y * 0 + 4.3 + Math.sin(this.markerTime * 3) * 0.25;
      m.arrow.rotation.y += dt * 2;
    }
    // Fuego: lenguas, brasas y humo; la luz titila sobre el primero.
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.t -= dt;
      f.acc += dt * FUEGO.lenguas;
      f.accB += dt * FUEGO.brasas;
      f.accH += dt * FUEGO.humo;
      const pos = f.getPos();
      while (f.acc >= 1) {
        f.acc -= 1;
        this._llama(pos.x + (Math.random() - 0.5) * 1.3, pos.y + 0.5 + Math.random() * 0.3, pos.z + (Math.random() - 0.5) * 1.3, (Math.random() - 0.5) * 0.4, 1.6 + Math.random() * 1.8, (Math.random() - 0.5) * 0.4, 1 + Math.random() * 0.8, 0.45 + Math.random() * 0.35, { grow: 0.7 });
      }
      while (f.accB >= 1) {
        f.accB -= 1;
        this._estela(pos.x + (Math.random() - 0.5), pos.y + 1, pos.z + (Math.random() - 0.5), (Math.random() - 0.5) * 1.2, 2 + Math.random() * 2.5, (Math.random() - 0.5) * 1.2, 1 + Math.random() * 0.8, [1.6, 0.9, 0.25], 0.022, { grav: -0.4, drag: 0.8, largo: 0.06, titila: 1 });
      }
      while (f.accH >= 1) {
        f.accH -= 1;
        this.puff({ x: pos.x + (Math.random() - 0.5) * 0.8, y: pos.y + 1.6, z: pos.z + (Math.random() - 0.5) * 0.8 }, 1.1 + Math.random() * 0.5, [0.06, 0.06, 0.06], 0.65, 2 + Math.random(), 3.5, { grow: 1.3 });
      }
      if (f.t <= 0) this.fires.splice(i, 1);
    }

    // Partículas aditivas.
    const P = this.particles;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      if (p.delay > 0) {
        p.delay -= dt;
        continue;
      }
      p.life -= dt;
      if (p.life <= 0) {
        P.splice(i, 1);
        continue;
      }
      const fr = 1 / (1 + p.drag * dt);
      p.vx *= fr;
      p.vz *= fr;
      p.vy = (p.vy - p.grav * dt) * fr;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.size += p.grow * dt;
      p.rot += p.spin * dt;
    }
    const c = this._col;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = P[i];
      if (p && p.delay <= 0) {
        const f = p.life / p.max;
        this.pPos[i * 3] = p.x;
        this.pPos[i * 3 + 1] = p.y;
        this.pPos[i * 3 + 2] = p.z;
        let k;
        if (p.fuego) {
          colorFuego(1 - f, c);
          // Aparece rápido y se apaga al final.
          k = Math.min(1, (1 - f) * 12) * Math.min(1, f * 2.2) * (p.brillo ?? 1);
        } else {
          c[0] = p.r;
          c[1] = p.g;
          c[2] = p.b;
          k = f;
        }
        this.pCol[i * 4] = c[0] * k;
        this.pCol[i * 4 + 1] = c[1] * k;
        this.pCol[i * 4 + 2] = c[2] * k;
        this.pCol[i * 4 + 3] = 1;
        this.pSize[i] = p.fuego ? p.size : p.size * (0.5 + f * 0.5);
        this.pRot[i] = p.rot;
        this.pCell[i] = p.cell;
      } else {
        this.pSize[i] = 0;
      }
    }
    const pg = this.points.geometry;
    pg.attributes.position.needsUpdate = true;
    pg.attributes.color4.needsUpdate = true;
    pg.attributes.size.needsUpdate = true;
    pg.attributes.rot.needsUpdate = true;
    pg.attributes.cell.needsUpdate = true;

    // Humo.
    const S = this.smoke;
    for (let i = S.length - 1; i >= 0; i--) {
      const s = S[i];
      if (s.delay > 0) {
        s.delay -= dt;
        continue;
      }
      s.life -= dt;
      if (s.life <= 0) {
        S.splice(i, 1);
        continue;
      }
      const fr = 1 / (1 + s.drag * dt);
      s.vx = s.vx * fr + VIENTO.x * (1 - fr);
      s.vz = s.vz * fr + VIENTO.z * (1 - fr);
      s.vy = (s.vy - s.grav * dt) * (s.grav ? 1 : fr);
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      // Con piso (basura, pedazos): cae, rebota corto y se arrastra hasta quedarse.
      if (s.piso !== null && s.y < s.piso) {
        s.y = s.piso;
        s.vy = s.vy < -1.2 ? -s.vy * 0.22 : 0;
        s.vx *= 0.55;
        s.vz *= 0.55;
        s.spin *= 0.5;
      }
      // Crece rápido al principio y cada vez más despacio.
      s.size += s.grow * dt * (0.35 + 0.65 * (s.life / s.max));
      s.rot += s.spin * dt;
    }
    for (let i = 0; i < MAX_SMOKE; i++) {
      const s = S[i];
      if (s && s.delay <= 0) {
        const f = s.life / s.max;
        const aparecer = Math.min(1, ((1 - f) * s.max) / Math.min(0.25, s.max * 0.15));
        this.smokePos[i * 3] = s.x;
        this.smokePos[i * 3 + 1] = s.y;
        this.smokePos[i * 3 + 2] = s.z;
        this.smokeCol[i * 4] = s.color[0];
        this.smokeCol[i * 4 + 1] = s.color[1];
        this.smokeCol[i * 4 + 2] = s.color[2];
        this.smokeCol[i * 4 + 3] = s.alpha * aparecer * Math.pow(f, 0.8);
        this.smokeSize[i] = s.size;
        this.smokeRot[i] = s.rot;
        this.smokeCell[i] = s.cell;
      } else {
        this.smokeSize[i] = 0;
      }
    }
    const sg = this.smokePoints.geometry;
    sg.attributes.position.needsUpdate = true;
    sg.attributes.color4.needsUpdate = true;
    sg.attributes.size.needsUpdate = true;
    sg.attributes.rot.needsUpdate = true;
    sg.attributes.cell.needsUpdate = true;

    // Estelas.
    const T = this.estelas;
    let n = 0;
    for (let i = T.length - 1; i >= 0; i--) {
      const e = T[i];
      if (e.delay > 0) {
        e.delay -= dt;
        continue;
      }
      e.life -= dt;
      if (e.life <= 0) {
        T.splice(i, 1);
        continue;
      }
      const fr = 1 / (1 + e.drag * dt);
      e.vx *= fr;
      e.vz *= fr;
      e.vy = (e.vy - e.grav * dt) * fr;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.z += e.vz * dt;
      // Rebote seco contra el piso.
      const gy = groundHeight(e.x, e.z);
      if (e.y < gy + 0.02 && e.vy < 0) {
        e.y = gy + 0.02;
        e.vy *= -0.35;
        e.vx *= 0.6;
        e.vz *= 0.6;
      }
    }
    for (let i = 0; i < T.length && n < MAX_ESTELAS; i++) {
      const e = T[i];
      if (e.delay > 0) continue;
      const f = e.life / e.max;
      const tit = e.titila ? 0.55 + 0.45 * Math.sin(this._t * 31 + i * 7.3) : 1;
      const k = Math.min(1, f * 1.6) * tit;
      this.eB.setXYZ(n, e.x, e.y, e.z);
      // La cola, hacia atrás en la dirección del vuelo (un mínimo para que se vea).
      const sp = Math.hypot(e.vx, e.vy, e.vz);
      const l = Math.max(e.largo, sp * e.largo) / Math.max(sp, 1e-3);
      this.eA.setXYZ(n, e.x - e.vx * l, e.y - e.vy * l - (sp < 0.05 ? e.ancho : 0), e.z - e.vz * l);
      this.eC.setXYZW(n, e.r * k, e.g * k, e.b * k, e.ancho);
      n++;
    }
    const eg = this.estelasMesh.geometry;
    eg.instanceCount = n;
    this.estelasMesh.visible = n > 0;
    if (n) {
      this.eA.needsUpdate = true;
      this.eB.needsUpdate = true;
      this.eC.needsUpdate = true;
    }

    // Trazadoras.
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      t.line.material.opacity = Math.max(0, t.life / 0.07);
      if (t.life <= 0) {
        t.life = 0;
        t.line.visible = false;
        this.tracers.splice(i, 1);
      }
    }
    if (this.flashTime > 0) {
      this.flashTime -= dt;
      if (this.flashTime <= 0) this.flashLight.intensity = 0;
      else this.flashLight.intensity *= 0.85;
    } else if (this.fires.length) {
      // Sin fogonazo pendiente, la luz se queda titilando en el fuego más reciente.
      const p = this.fires[this.fires.length - 1].getPos();
      const t = this._t;
      const titila = 0.72 + 0.16 * Math.sin(t * 17.3) + 0.12 * Math.sin(t * 41.7 + 1.3);
      this.flashLight.position.set(p.x, p.y + 1.4, p.z);
      this.flashLight.distance = FUEGO.alcance;
      this.flashLight.intensity = FUEGO.luz * titila;
    } else if (this.flashLight.intensity) {
      this.flashLight.intensity = 0;
    }
  }
}
