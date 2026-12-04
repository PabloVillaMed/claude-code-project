// La pinta del jugador sobre el avatar Rocketbox ('jugador'): recolorea en el
// shader las islas UV de la textura del cuerpo (camiseta, mangas, brazos si
// el buso es de manga larga, jean, tenis) y pega a los huesos mallas simples
// para lo que el avatar no trae: gorra (plana o curva) en la cabeza, capota
// y bolsillo del buso, cadena al cuello, canguro terciado y gafas.
//
// Las mallas se arman una vez por avatar y prenda en el espacio del modelo
// en reposo (pose en T, mirando a +Z) y se pasan al marco del hueso; todas
// comparten tres materiales (tela, metal y lente) con color por vértice.
//
// Islas UV de m019_body (textura 1024², origen arriba a la izquierda):
//   camiseta  x 0.327-0.673, y 0.02-0.875 · mangas x <0.31 | >0.69, y 0.435-0.585
//   brazos    mismas columnas, y 0.585-0.84 (piel)
//   jean      x <0.28 | >0.72, y <0.435
//   tenis     capellada negra y > 0.87, x 0.21-0.40 | 0.60-0.79; suela y 0.69-0.87

import * as THREE from 'three';
import { ROPA_BY_ID } from '../sim/ropa.js';

const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 1 });
const lens = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.75, envMapIntensity: 1.6 });

const col = (hex) => new THREE.Color().setHex(hex); // sRGB -> lineal

/**
 * Zonas de la ropa por vértice para los avatares que no son el del jugador
 * (sus islas UV no son las de m019): cuatro pesos (torso, antebrazo,
 * piernas, pies) según el hueso que más mueve cada vértice. Se calcula una
 * vez por geometría (la comparten todos los clones de la plantilla).
 */
function zonasDe(mesh) {
  const g = mesh.geometry;
  if (g.attributes.zonas) return true;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  const bones = mesh.skeleton?.bones;
  if (!si || !sw || !bones) return false;
  const zona = bones.map((b) => (/Forearm/i.test(b.name) ? 1 : /Spine|Clavicle|UpperArm/i.test(b.name) ? 0 : /^Bip01$|Pelvis|Thigh|Calf/i.test(b.name) ? 2 : /Foot|Toe/i.test(b.name) ? 3 : -1));
  const n = si.count;
  const out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    let best = -1;
    let bw = 0;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w > bw) {
        bw = w;
        best = si.getComponent(i, k);
      }
    }
    const z = best >= 0 ? zona[best] : -1;
    if (z >= 0) out[i * 4 + z] = 1;
  }
  g.setAttribute('zonas', new THREE.BufferAttribute(out, 4));
  return true;
}

/** Recoloreado de la ropa en el shader del cuerpo (uniformes compartidos por la instancia). */
function outfitMaterial(src, porZonas = false) {
  const m = src.clone();
  if (porZonas) m.defines = { ...(m.defines ?? {}), PINTA_ZONAS: '' };
  const u = {
    uShirt: { value: new THREE.Color(1, 1, 1) },
    uShirt2: { value: new THREE.Color(1, 1, 1) },
    uShirtMode: { value: 0 }, // 0 original, 1 liso, 2 rayas, 3 franja
    uLong: { value: 0 },
    uPants: { value: new THREE.Color(1, 1, 1) },
    uPants2: { value: new THREE.Color(1, 1, 1) },
    uPantsMode: { value: 0 }, // 0 original, 1 jean teñido, 2 sudadera, 3 medias (vestido)
    uShoe: { value: new THREE.Color(1, 1, 1) },
    uShoe2: { value: new THREE.Color(1, 1, 1) },
    uShoeMode: { value: 0 }, // 0 original, 1 tenis de color, 2 chanclas con medias
  };
  m.userData.outfit = u;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    if (porZonas) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 zonas;\nvarying vec4 vZonas;\nvarying float vAlto;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvZonas = zonas;\nvAlto = position.y;');
    }
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uShirt; uniform vec3 uShirt2; uniform float uShirtMode; uniform float uLong;
uniform vec3 uPants; uniform vec3 uPants2; uniform float uPantsMode;
uniform vec3 uShoe; uniform vec3 uShoe2; uniform float uShoeMode;
bool pintaPiel( vec3 c ) { return c.r > c.g * 1.12 && c.g > c.b * 1.05 && c.r > 0.12 && c.r - c.b > 0.08; }
#ifdef PINTA_ZONAS
varying vec4 vZonas;
varying float vAlto;
#endif`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
#if defined( USE_MAP ) && defined( PINTA_ZONAS )
  {
    // Avatares civiles: la zona sale de los huesos (vZonas); el color de la
    // prenda manda y la textura original solo deja el sombreado (pliegues).
    vec3 c = diffuseColor.rgb;
    float lum = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
    float sh = sqrt( lum );
    // Gana la zona con más peso (en la cintura y los hombros los vértices se reparten).
    float zm = max( max( vZonas.x, vZonas.y ), max( vZonas.z, vZonas.w ) );
    bool zTorso = zm > 0.2 && vZonas.x >= zm;
    bool zBrazo = zm > 0.2 && !zTorso && vZonas.y >= zm;
    bool zPierna = zm > 0.2 && !zTorso && !zBrazo && vZonas.z >= zm;
    bool zPie = zm > 0.2 && !zTorso && !zBrazo && !zPierna;
    if ( uShirtMode > 0.5 && ( zTorso || ( uLong > 0.5 && zBrazo ) ) ) {
      vec3 t = uShirt;
      if ( uShirtMode > 1.5 && uShirtMode < 2.5 ) t = mix( uShirt, uShirt2, step( 0.5, fract( vAlto * 16.0 ) ) );
      if ( uShirtMode > 2.5 ) t = mix( uShirt, uShirt2, step( 1.2, vAlto ) * step( vAlto, 1.27 ) );
      diffuseColor.rgb = t * ( 0.72 + 0.42 * sh );
    } else if ( uPantsMode > 0.5 && zPierna ) {
      vec3 p = uPants * ( 0.66 + 0.5 * sh );
      if ( uPantsMode > 2.5 ) p = uPants * mix( 0.85, 1.12, clamp( lum * 2.5, 0.0, 1.0 ) );
      diffuseColor.rgb = p;
    } else if ( uShoeMode > 0.5 && zPie ) {
      diffuseColor.rgb = ( uShoeMode < 1.5 ? uShoe : uShoe2 ) * ( 0.6 + 0.5 * sh );
    }
  }
#elif defined( USE_MAP )
  {
    vec2 q = vMapUv;
    vec3 c = diffuseColor.rgb;
    float lum = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
    bool lado = q.x < 0.31 || q.x > 0.69;
    bool torso = q.x > 0.327 && q.x < 0.673 && q.y > 0.02 && q.y < 0.875;
    bool manga = lado && q.y > 0.435 && q.y < 0.585;
    if ( uShirtMode > 0.5 && ( torso || manga ) ) {
      vec3 t = uShirt;
      if ( uShirtMode > 1.5 && uShirtMode < 2.5 && torso ) t = mix( uShirt, uShirt2, step( 0.5, fract( ( q.x - 0.327 ) * 16.0 ) ) );
      if ( uShirtMode > 2.5 && torso ) {
        float y = q.y < 0.45 ? q.y : q.y - 0.55;
        t = mix( uShirt, uShirt2, step( 0.14, y ) * step( y, 0.19 ) );
      }
      diffuseColor.rgb = t * clamp( lum / 0.8, 0.35, 1.1 );
    }
    if ( uLong > 0.5 && lado && q.y >= 0.585 && q.y < 0.84 && pintaPiel( c ) ) {
      diffuseColor.rgb = uShirt * clamp( 0.55 + lum * 1.2, 0.5, 1.0 );
    }
    if ( uPantsMode > 0.5 && q.y < 0.435 && ( q.x < 0.28 || q.x > 0.72 ) ) {
      float k = clamp( lum / 0.2, 0.45, 1.5 );
      vec3 p = uPants * k;
      if ( uPantsMode > 2.5 ) {
        // Vestido: debajo de la falda, medias lisas (casi sin la tela del jean).
        p = uPants * mix( 0.85, 1.12, clamp( lum * 2.5, 0.0, 1.0 ) );
      } else if ( uPantsMode > 1.5 ) {
        // Sudadera: tela lisa con franja a los lados de la pierna.
        float e = min( abs( q.x - 0.012 ), abs( q.x - 0.988 ) );
        p = mix( uPants * mix( 1.0, k, 0.35 ), uPants2, step( e, 0.012 ) );
      }
      diffuseColor.rgb = p;
    }
    bool zap = ( ( q.x > 0.21 && q.x < 0.40 ) || ( q.x > 0.60 && q.x < 0.79 ) ) && q.y > 0.87;
    bool suela = ( ( q.x > 0.235 && q.x < 0.325 ) || ( q.x > 0.675 && q.x < 0.765 ) ) && q.y > 0.69 && q.y <= 0.87;
    if ( uShoeMode > 0.5 && zap && !pintaPiel( c ) && lum < 0.3 ) {
      if ( uShoeMode < 1.5 ) diffuseColor.rgb = uShoe * clamp( 0.55 + lum * 8.0, 0.5, 1.2 );
      else {
        // Chanclas con medias blancas: la capellada es media y una tira de color la cruza.
        bool tira = q.y > 0.925 && q.y < 0.955;
        diffuseColor.rgb = tira ? uShoe : uShoe2 * clamp( 0.72 + lum * 3.0, 0.7, 1.0 );
      }
    }
    if ( uShoeMode > 1.5 && suela && lum > 0.3 ) diffuseColor.rgb = uShoe * 0.8;
  }
#endif`,
      );
  };
  m.customProgramCacheKey = () => (porZonas ? 'pinta-zonas' : 'pinta-jugador');
  return m;
}

// ------------------------------------------------------------------ medidas del avatar
const measures = new WeakMap();

/** Medidas del avatar en reposo: cabeza, ojos, cuello, pecho y espalda (una vez por plantilla). */
function measure(scene) {
  if (measures.has(scene)) return measures.get(scene);
  scene.updateMatrixWorld(true);
  const bone = (n) => scene.getObjectByName(n);
  const wp = (n) => bone(n)?.getWorldPosition(new THREE.Vector3()) ?? null;
  const head = wp('Bip01_Head');
  const neck = wp('Bip01_Neck');
  const re = wp('Bip01_REye');
  const le = wp('Bip01_LEye');
  const pts = { head: [], body: [] };
  const v = new THREE.Vector3();
  scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const pos = o.geometry.attributes.position;
    const list = /head/i.test(o.material?.name ?? o.name) ? pts.head : pts.body;
    // Con los huesos en reposo: las mallas vienen cuantizadas (posiciones de
    // -1 a 1) y la escala real está en las matrices de enlace del esqueleto.
    // Leer la posición cruda daba un cráneo NaN y una gorra con NaN.
    for (let i = 0; i < pos.count; i += 1) {
      o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld);
      list.push(v.x, v.y, v.z);
    }
  });
  const eyeY = re && le ? (re.y + le.y) / 2 : head.y + 0.08;
  // Cráneo: puntos de la cabeza por encima de los ojos.
  let top = -Infinity;
  const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (let i = 0; i < pts.head.length; i += 3) {
    const [x, y, z] = [pts.head[i], pts.head[i + 1], pts.head[i + 2]];
    top = Math.max(top, y);
    if (y > eyeY + 0.01) {
      b.minX = Math.min(b.minX, x);
      b.maxX = Math.max(b.maxX, x);
      b.minZ = Math.min(b.minZ, z);
      b.maxZ = Math.max(b.maxZ, z);
    }
  }
  // Sin puntos de cráneo (malla rara): medidas de una cabeza promedio.
  if (!Number.isFinite(b.minX) || !Number.isFinite(top)) {
    const hy = head?.y ?? 1.6;
    top = Number.isFinite(top) && top > hy ? top : hy + 0.13;
    Object.assign(b, { minX: -0.075, maxX: 0.075, minZ: (head?.z ?? 0) - 0.09, maxZ: (head?.z ?? 0) + 0.1 });
  }
  // Frente y espalda del tronco a una altura dada (franja central).
  const slab = (y0, y1, xMax = 0.12) => {
    let f = -Infinity;
    let k = Infinity;
    for (let i = 0; i < pts.body.length; i += 3) {
      const [x, y, z] = [pts.body[i], pts.body[i + 1], pts.body[i + 2]];
      if (y < y0 || y > y1 || Math.abs(x) > xMax) continue;
      f = Math.max(f, z);
      k = Math.min(k, z);
    }
    return { front: f, back: k };
  };
  const m = {
    top,
    eyeY,
    eyeZ: re && le ? Math.max(re.z, le.z) : b.maxZ - 0.02,
    eyeX: re && le ? Math.abs(re.x - le.x) / 2 : 0.032,
    skull: { cx: (b.minX + b.maxX) / 2, cz: (b.minZ + b.maxZ) / 2, rx: (b.maxX - b.minX) / 2, rz: (b.maxZ - b.minZ) / 2 },
    neck,
    chest: slab(neck.y - 0.2, neck.y - 0.12),
    collar: slab(neck.y - 0.08, neck.y - 0.03, 0.06),
    belly: slab(neck.y - 0.5, neck.y - 0.42),
    shoulderX: 0.17,
    hip: null,
  };
  // Cadera (para la falda del vestido): ancho y fondo del cuerpo a la altura de la pelvis.
  const pelvis = wp('Bip01_Pelvis');
  if (pelvis) {
    const h = { y: pelvis.y, minX: Infinity, maxX: -Infinity, front: -Infinity, back: Infinity };
    for (let i = 0; i < pts.body.length; i += 3) {
      const [x, y, z] = [pts.body[i], pts.body[i + 1], pts.body[i + 2]];
      if (y < pelvis.y - 0.03 || y > pelvis.y + 0.07 || Math.abs(x - pelvis.x) > 0.3) continue;
      h.minX = Math.min(h.minX, x);
      h.maxX = Math.max(h.maxX, x);
      h.front = Math.max(h.front, z);
      h.back = Math.min(h.back, z);
    }
    if (Number.isFinite(h.minX) && h.maxX - h.minX > 0.15 && h.front - h.back > 0.1) m.hip = h;
    else m.hip = { y: pelvis.y, minX: pelvis.x - 0.17, maxX: pelvis.x + 0.17, front: pelvis.z + 0.11, back: pelvis.z - 0.12 };
  }
  measures.set(scene, m);
  return m;
}

// ------------------------------------------------------------------ mallas
/** Pinta de color una geometría (atributo color) y la devuelve. */
function paint(g, hex) {
  const c = col(hex);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

function merge(parts) {
  // Unión simple de geometrías indexadas (posición, normal, color).
  const geos = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const cl = new Float32Array(n * 3);
  let o = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    cl.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(cl, 3));
  return out;
}

/** Gorra: copa en media esfera, visera recta (plana) o curva, botón y costuras. */
function capGeo(m, it) {
  const s = m.skull;
  const base = m.eyeY + 0.038;
  const h = m.top + 0.016 - base;
  const rx = s.rx * 1.1 + 0.006;
  const rz = s.rz * 1.06 + 0.006;
  const crown = new THREE.SphereGeometry(1, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  crown.scale(rx, h, rz);
  // Un poco echada para atrás: la frente más baja que la nuca.
  crown.rotateX(-0.12);
  crown.translate(s.cx, base + 0.004, s.cz - 0.004);
  paint(crown, it.color);
  const parts = [crown];
  // Banda de la copa (un pelo más ancha, del segundo color en la plana).
  const band = new THREE.CylinderGeometry(1, 1, 0.012, 22, 1, true);
  band.scale(rx * 1.005, 1, rz * 1.005);
  band.rotateX(-0.12);
  band.translate(s.cx, base + 0.01, s.cz - 0.004);
  parts.push(paint(band, it.type === 'gorra-plana' ? it.color : it.color));
  // Visera: medio óvalo extruido.
  const flat = it.type === 'gorra-plana';
  const vw = rx * 0.98;
  const vl = flat ? 0.085 : 0.075;
  const sh = new THREE.Shape();
  sh.moveTo(-vw, 0);
  sh.absellipse(0, 0, vw, vl, Math.PI, 0, true);
  sh.lineTo(-vw, 0);
  const visor = new THREE.ExtrudeGeometry(sh, { depth: 0.007, bevelEnabled: false, curveSegments: 14 });
  // De XY (Y = hacia delante) a XZ con Z hacia delante.
  visor.rotateX(Math.PI / 2);
  const p = visor.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    // La curva dobla los lados hacia abajo y la punta un poco.
    if (!flat) p.setY(i, p.getY(i) - 0.035 * (x / vw) ** 2 - 0.12 * z * z * 4);
  }
  visor.computeVertexNormals();
  visor.rotateX(flat ? 0.02 : 0.2);
  visor.translate(s.cx, base + 0.01, s.cz + rz * 0.9);
  paint(visor, flat ? it.color : it.color2 ?? it.color);
  parts.push(visor);
  // Calcomanía dorada en la visera plana (la de siempre, sin marca).
  if (flat) {
    const st = new THREE.BoxGeometry(0.018, 0.0015, 0.018);
    st.translate(s.cx + vw * 0.45, base + 0.012, s.cz + rz * 0.9 + 0.035);
    parts.push(paint(st, 0xd8a93a));
  }
  const btn = new THREE.CylinderGeometry(0.008, 0.009, 0.006, 10);
  btn.translate(s.cx, m.top + 0.017, s.cz - 0.006);
  parts.push(paint(btn, it.color2 ?? it.color));
  return merge(parts);
}

/** Capota del buso recogida en la nuca (rollo del cuello y bolsa en la espalda) y cordones. */
function hoodGeo(m, it) {
  const n = m.neck;
  const parts = [];
  // Capota recogida en la nuca: un arco que abraza el cuello solo por detrás
  // y se afina hasta cerrarse a los lados, sin nada adelante. El anillo
  // entero de antes atravesaba el cuello y se veía al frente (y en primera
  // persona); un arco de grosor parejo dejaba ganchos en las puntas.
  const R = 0.086;
  const A = Math.PI * 0.9; // de un costado del cuello al otro, pasando por la nuca
  const ring = new THREE.TorusGeometry(R, 0.028, 12, 40, A);
  const rp = ring.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const x = rp.getX(i);
    const y = rp.getY(i);
    const z = rp.getZ(i);
    let u = Math.atan2(y, x);
    if (u < 0) u += Math.PI * 2;
    if (u > A + 0.01) u = 0; // el redondeo de atan2 en la punta inicial
    const cx = Math.cos(u) * R;
    const cy = Math.sin(u) * R;
    const f = Math.max(0.04, Math.sin((Math.PI * u) / A)) ** 0.6; // 1 en la nuca, ~0 en las puntas
    rp.setXYZ(i, cx + (x - cx) * f, cy + (y - cy) * f, z * f);
  }
  ring.rotateX(Math.PI / 2);
  ring.rotateY(A / 2 + Math.PI / 2); // el medio del arco atrás (-Z)
  ring.computeVertexNormals();
  ring.scale(1.15, 0.8, 1.0);
  // Centrado en el hueso del cuello, no en la franja del escote: la malla es
  // rala ahí y la medida del escote quedaba casi en la garganta, así que el
  // anillo se corría hacia adelante y su parte de atrás se enterraba.
  ring.translate(n.x, n.y - 0.025, n.z - 0.008);
  parts.push(paint(ring, it.color));
  // La capota recostada en la espalda: una bolsa aplanada que cae de la nuca.
  const back = new THREE.SphereGeometry(1, 24, 16);
  back.scale(0.095, 0.08, 0.026);
  back.rotateX(0.3);
  back.translate(n.x, n.y - 0.075, n.z - 0.092);
  parts.push(paint(back, it.color));
  // Cordones con su puntera.
  for (const sx of [-0.035, 0.035]) {
    const cord = new THREE.CylinderGeometry(0.003, 0.003, 0.12, 6);
    cord.translate(n.x + sx, n.y - 0.13, m.chest.front + 0.01);
    parts.push(paint(cord, 0xeeeeee));
    const tip = new THREE.CylinderGeometry(0.0045, 0.0045, 0.018, 6);
    tip.translate(n.x + sx, n.y - 0.198, m.chest.front + 0.01);
    parts.push(paint(tip, 0xcfcfcf));
  }
  return merge(parts);
}

/**
 * Bolsillo canguro del buso: un panel delgado que sigue la curva de la
 * barriga, más angosto arriba (las bocas van en diagonal), un tono más oscuro
 * que el buso. Va en el hueso bajo de la columna: antes, colgado del pecho,
 * se despegaba de la barriga como una tabla al inclinarse.
 */
function pocketGeo(m, it) {
  const n = m.neck;
  const w = 0.26;
  const h = 0.11;
  const R = 0.17; // curvatura del vientre (m)
  const yc = n.y - 0.47;
  const z0 = m.belly.front + 0.008;
  const dark = col(it.color).multiplyScalar(0.8).getHex(THREE.LinearSRGBColorSpace);
  const tono = new THREE.Color().setHex(dark, THREE.LinearSRGBColorSpace).getHex();
  const ancho = (y) => (w / 2) * (1 - 0.18 * (y / h + 0.5)); // medio ancho a la altura y (de -h/2 a h/2)
  const panel = new THREE.PlaneGeometry(w, h, 12, 3);
  const p = panel.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const x = (p.getX(i) / (w / 2)) * ancho(y);
    p.setXYZ(i, n.x + x, yc + y, z0 - (x * x) / (2 * R));
  }
  panel.computeVertexNormals();
  const parts = [paint(panel, tono)];
  // Bocas: dos ribetes oscuros a lo largo de los lados en diagonal.
  for (const sg of [-1, 1]) {
    const x0 = ancho(-h / 2) * sg;
    const x1 = ancho(h / 2) * sg;
    const len = Math.hypot(x1 - x0, h);
    const rib = new THREE.BoxGeometry(0.008, len, 0.003);
    rib.rotateZ(Math.atan2(x0 - x1, h));
    const xm = (x0 + x1) / 2;
    rib.translate(n.x + xm, yc, z0 - (xm * xm) / (2 * R) + 0.002);
    parts.push(paint(rib, new THREE.Color(tono).multiplyScalar(0.75).getHex()));
  }
  return merge(parts);
}

/** Cadena: anillo delgado alrededor del cuello, caído adelante, con dije. */
function chainGeo(m, it) {
  const n = m.neck;
  const zc = (m.collar.front + m.collar.back) / 2;
  const rz = (m.collar.front - m.collar.back) / 2 + 0.012;
  const ring = new THREE.TorusGeometry(1, it.id === 'cadena-dorada' ? 0.075 : 0.05, 6, 36);
  ring.rotateX(Math.PI / 2);
  ring.scale(0.078, 0.078, rz);
  // Tubo de grosor constante: el torus escalado lo afina; se compensa con el radio.
  const p = ring.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    // Cae por delante (sobre el pecho) y sube por la nuca.
    p.setY(i, p.getY(i) - Math.max(0, z / rz) * 0.075);
  }
  ring.computeVertexNormals();
  ring.translate(n.x, n.y - 0.05, zc + 0.006);
  const parts = [paint(ring, it.color)];
  const dije = new THREE.CylinderGeometry(0.012, 0.012, 0.004, 12);
  dije.rotateX(Math.PI / 2);
  dije.translate(n.x, n.y - 0.05 - 0.075 - 0.016, m.chest.front + 0.012);
  parts.push(paint(dije, it.color));
  return merge(parts);
}

/** Canguro terciado: bolso en el pecho y correa del hombro izquierdo a la cadera derecha. */
function bagGeo(m, it) {
  const n = m.neck;
  const parts = [];
  const tilt = 0.45;
  const bag = new THREE.BoxGeometry(0.2, 0.09, 0.055);
  bag.rotateZ(tilt);
  bag.translate(n.x - 0.02, n.y - 0.24, m.chest.front + 0.03);
  parts.push(paint(bag, it.color));
  const zip = new THREE.BoxGeometry(0.19, 0.006, 0.004);
  zip.rotateZ(tilt);
  zip.translate(n.x - 0.02 - 0.005, n.y - 0.225, m.chest.front + 0.059);
  parts.push(paint(zip, it.color2 ?? 0x111111));
  // Correas: adelante y atrás, en diagonal (del hombro izquierdo del personaje a la cadera derecha).
  for (const [z, len] of [[m.chest.front + 0.012, 0.52], [m.chest.back - 0.012, 0.56]]) {
    const s = new THREE.BoxGeometry(0.035, len, 0.006);
    s.rotateZ(-0.62);
    s.translate(n.x + 0.0, n.y - 0.2, z);
    parts.push(paint(s, 0x151515));
  }
  return merge(parts);
}

/** Sombrero aguadeño: copa alta de paja, cinta oscura y ala ancha que cae un poco en el borde. */
function hatGeo(m, it) {
  const s = m.skull;
  const base = m.eyeY + 0.05;
  const rx = s.rx * 1.16 + 0.008;
  const rz = s.rz * 1.1 + 0.008;
  const h = 0.105;
  const parts = [];
  const crown = new THREE.CylinderGeometry(0.93, 1, h, 22, 1, false);
  crown.scale(rx, 1, rz);
  crown.translate(0, h / 2, 0);
  // Copa con el "quiebre" de arriba: el centro un poco hundido.
  const p = crown.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > h - 1e-4) p.setY(i, h - 0.012 * (1 - Math.hypot(p.getX(i) / rx, p.getZ(i) / rz)));
  crown.computeVertexNormals();
  parts.push(paint(crown, it.color));
  const band = new THREE.CylinderGeometry(1.003, 1.003, 0.024, 22, 1, true);
  band.scale(rx, 1, rz);
  band.translate(0, 0.016, 0);
  parts.push(paint(band, it.color2 ?? 0x111111));
  // Ala: anillo plano (de la copa hacia afuera) con caída suave en el borde.
  const W = 0.078;
  const brim = new THREE.RingGeometry(1, 1 + W / Math.min(rx, rz), 28, 3);
  brim.rotateX(-Math.PI / 2);
  const q = brim.attributes.position;
  for (let i = 0; i < q.count; i++) {
    const x = q.getX(i);
    const z = q.getZ(i);
    const r = Math.hypot(x, z);
    const k = Math.max(0, r - 1) / (W / Math.min(rx, rz));
    q.setXYZ(i, (x / r) * (rx + (r - 1) * Math.min(rx, rz)), 0.002 - 0.018 * k * k, (z / r) * (rz + (r - 1) * Math.min(rx, rz)));
  }
  brim.computeVertexNormals();
  // Doble cara (el ala se ve desde abajo): segunda copia volteada.
  const under = brim.clone();
  under.scale(1, 1, 1);
  const idx = under.index.array;
  for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  under.translate(0, -0.003, 0);
  under.computeVertexNormals();
  parts.push(paint(brim, it.color), paint(under, it.color));
  const g = merge(parts);
  // Un poco echado para atrás, centrado en el cráneo.
  g.rotateX(-0.08);
  g.translate(s.cx, base, s.cz - 0.004);
  return g;
}

/** Poncho doblado al hombro izquierdo: arco sobre el hombro y las dos puntas colgando, con rayitas. */
function ponchoGeo(m, it) {
  const n = m.neck;
  const zc = (m.chest.front + m.chest.back) / 2;
  const R = (m.chest.front - m.chest.back) / 2 + 0.03;
  const x = n.x + 0.15; // el hombro izquierdo del personaje (mira hacia +Z)
  const yTop = n.y - 0.035;
  const parts = [];
  const arch = new THREE.TorusGeometry(R, 0.017, 6, 14, Math.PI);
  arch.rotateY(Math.PI / 2);
  arch.scale(3.4, 1, 1); // doblado: ancho de lado a lado, delgado hacia arriba
  arch.translate(x, yTop - R, zc);
  parts.push(paint(arch, it.color));
  // Puntas: la de adelante más corta, la de atrás cae más.
  for (const [z, len] of [[zc + R, 0.27], [zc - R, 0.34]]) {
    const end = new THREE.BoxGeometry(0.115, len, 0.034);
    end.translate(x, yTop - R - len / 2, z);
    parts.push(paint(end, it.color));
    for (const dy of [0.035, 0.06]) {
      const stripe = new THREE.BoxGeometry(0.117, 0.008, 0.036);
      stripe.translate(x, yTop - R - len + dy, z);
      parts.push(paint(stripe, it.color2 ?? 0x111111));
    }
  }
  return merge(parts);
}

/** Carriel: bolso de cuero con tapa a la cadera derecha y correa terciada desde el hombro izquierdo. */
function carrielGeo(m, it) {
  const n = m.neck;
  const strap = [];
  for (const [z, len] of [[m.chest.front + 0.013, 0.6], [m.chest.back - 0.013, 0.64]]) {
    const s = new THREE.BoxGeometry(0.028, len, 0.006);
    s.rotateZ(-0.55);
    s.translate(n.x - 0.01, n.y - 0.3, z);
    strap.push(paint(s, 0x24170d));
  }
  const bag = [];
  const zMid = (m.belly.front + m.belly.back) / 2;
  const body = new THREE.BoxGeometry(0.2, 0.15, 0.05);
  const bottom = new THREE.CylinderGeometry(0.1, 0.1, 0.05, 14, 1, false, Math.PI / 2, Math.PI);
  bottom.rotateX(Math.PI / 2);
  bottom.scale(1, 0.45, 1);
  bottom.translate(0, -0.075, 0);
  bag.push(paint(body, it.color), paint(bottom, it.color));
  const flap = new THREE.BoxGeometry(0.205, 0.085, 0.006);
  flap.translate(0, 0.035, 0.028);
  bag.push(paint(flap, it.color2 ?? 0x3a2312));
  const buckle = new THREE.BoxGeometry(0.022, 0.016, 0.006);
  buckle.translate(0, -0.006, 0.032);
  bag.push(paint(buckle, 0xc9a24a));
  const b = merge(bag);
  // Colgado al lado derecho, mirando hacia afuera y adelante.
  b.rotateY(-1.0);
  b.translate(n.x - 0.19, n.y - 0.6, zMid + 0.03);
  return { strap: merge(strap), bag: b };
}

/** Gafas: dos lentes, puente y patas hasta las orejas. */
function glassesGeo(m, it) {
  const z = m.eyeZ + 0.03;
  const y = m.eyeY + 0.002;
  const cx = m.skull.cx;
  const lensParts = [];
  const frame = [];
  for (const sx of [-1, 1]) {
    const l = new THREE.CylinderGeometry(0.026, 0.026, 0.004, 16);
    l.rotateX(Math.PI / 2);
    l.scale(1.15, 0.8, 1);
    l.translate(cx + sx * (m.eyeX + 0.004), y, z);
    lensParts.push(paint(l, it.color));
    const t = new THREE.BoxGeometry(0.004, 0.006, 0.105);
    t.translate(cx + sx * (m.eyeX + 0.034), y + 0.008, z - 0.052);
    frame.push(paint(t, 0x111111));
  }
  const br = new THREE.BoxGeometry(0.022, 0.004, 0.004);
  br.translate(cx, y + 0.012, z);
  frame.push(paint(br, 0x111111));
  const top = new THREE.BoxGeometry(2 * m.eyeX + 0.07, 0.005, 0.006);
  top.translate(cx, y + 0.02, z - 0.001);
  frame.push(paint(top, 0x111111));
  return { lens: merge(lensParts), frame: merge(frame) };
}

/** La misma malla vista por dentro (caras al revés), pa que no se vea hueca desde abajo. */
function inside(g) {
  const n = g.index ? g.toNonIndexed() : g.clone();
  const p = n.attributes.position.array;
  const q = n.attributes.normal.array;
  for (let i = 0; i < p.length; i += 9) {
    for (let k = 0; k < 3; k++) {
      [p[i + 3 + k], p[i + 6 + k]] = [p[i + 6 + k], p[i + 3 + k]];
      [q[i + 3 + k], q[i + 6 + k]] = [q[i + 6 + k], q[i + 3 + k]];
    }
  }
  for (let i = 0; i < q.length; i++) q[i] = -q[i];
  return n;
}

/**
 * Falda del vestido: cono abierto de la cintura a medio muslo, ovalado como
 * la cadera y abierto abajo (sobre todo adelante y atrás, por donde salen las
 * piernas al caminar), con pretina y ruedo un poco más oscuros.
 */
function skirtGeo(m, it) {
  const h = m.hip;
  const cx = (h.minX + h.maxX) / 2;
  const cz = (h.front + h.back) / 2;
  const rx = (h.maxX - h.minX) / 2 + 0.018;
  const rz = (h.front - h.back) / 2 + 0.022;
  const top = h.y + 0.1;
  const len = 0.44;
  const parts = [];
  const body = new THREE.CylinderGeometry(1, 1, len, 22, 4, true);
  // Abre hacia abajo: 1.32 de lado a lado y 1.55 adelante y atrás.
  const pos = body.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = 0.5 - pos.getY(i) / len; // 0 arriba, 1 abajo
    pos.setX(i, pos.getX(i) * rx * (1 + 0.32 * t));
    pos.setZ(i, pos.getZ(i) * rz * (1 + 0.55 * t));
  }
  body.computeVertexNormals();
  body.translate(cx, top - len / 2, cz);
  parts.push(paint(body, it.color), paint(inside(body), it.color));
  const dark = (c, k) => {
    const r = ((c >> 16) & 255) * k;
    const g = ((c >> 8) & 255) * k;
    const b = (c & 255) * k;
    return (r << 16) | (g << 8) | b;
  };
  const band = new THREE.CylinderGeometry(1, 1, 0.035, 22, 1, true);
  band.scale(rx + 0.004, 1, rz + 0.004);
  band.translate(cx, top - 0.02, cz);
  parts.push(paint(band, dark(it.color, 0.7)));
  const hem = new THREE.CylinderGeometry(1, 1, 0.025, 22, 1, true);
  hem.scale(rx * 1.32 + 0.003, 1, rz * 1.55 + 0.003);
  hem.translate(cx, top - len + 0.012, cz);
  parts.push(paint(hem, dark(it.color, 0.75)));
  return merge(parts);
}

// ------------------------------------------------------------------ montaje
const geoCache = new WeakMap(); // escena de la plantilla -> Map(id -> [{geo, mat, bone}])

function accessory(scene, it) {
  let cache = geoCache.get(scene);
  if (!cache) geoCache.set(scene, (cache = new Map()));
  if (cache.has(it.id)) return cache.get(it.id);
  const m = measure(scene);
  const list = [];
  const add = (geo, mat, boneName) => {
    const bone = scene.getObjectByName(boneName);
    if (!bone) return;
    geo.applyMatrix4(bone.matrixWorld.clone().invert());
    geo.computeBoundingSphere();
    list.push({ geo, mat, bone: boneName });
  };
  if (it.type === 'sombrero') add(hatGeo(m, it), cloth, 'Bip01_Head');
  else if (it.slot === 'cabeza') add(capGeo(m, it), cloth, 'Bip01_Head');
  else if (it.slot === 'hombro') add(ponchoGeo(m, it), cloth, 'Bip01_Spine2');
  else if (it.type === 'carriel') {
    const g = carrielGeo(m, it);
    add(g.strap, cloth, 'Bip01_Spine2');
    add(g.bag, cloth, scene.getObjectByName('Bip01_Pelvis') ? 'Bip01_Pelvis' : 'Bip01_Spine2');
  }
  else if (it.type === 'buso') {
    add(hoodGeo(m, it), cloth, 'Bip01_Spine2');
    add(pocketGeo(m, it), cloth, scene.getObjectByName('Bip01_Spine') ? 'Bip01_Spine' : 'Bip01_Spine2');
  }
  else if (it.type === 'vestido') {
    if (m.hip) add(skirtGeo(m, it), cloth, 'Bip01_Pelvis');
  }
  else if (it.slot === 'cuello') add(chainGeo(m, it), metal, 'Bip01_Spine2');
  else if (it.slot === 'cintura') add(bagGeo(m, it), cloth, 'Bip01_Spine2');
  else if (it.slot === 'ojos') {
    const g = glassesGeo(m, it);
    add(g.lens, lens, 'Bip01_Head');
    add(g.frame, cloth, 'Bip01_Head');
  }
  cache.set(it.id, list);
  return list;
}

/**
 * Viste al personaje con la pinta `outfit` ({cabeza, torso, piernas, pies,
 * cuello, cintura, ojos} -> id de sim/ropa.js). Solo cambia lo necesario; en
 * el muñeco procedural de respaldo no hace nada.
 */
export function applyOutfit(rig, outfit) {
  if (!rig?.model || !rig.tpl) return false;
  const st = (rig._outfit ??= { mat: null, meshes: [] });
  if (!st.mat) {
    rig.model.traverse((o) => {
      if (o.isSkinnedMesh && /body/i.test(o.material?.name ?? '')) {
        // El avatar del jugador tiene sus islas UV medidas; los demás, por zonas de huesos.
        const jugador = rig.look?.avatar === 'jugador' || rig.look?.outfit === 'player';
        st.mat = outfitMaterial(o.material, !jugador && zonasDe(o));
        o.material = st.mat;
      }
    });
  }
  const u = st.mat?.userData.outfit;
  const get = (slot) => ROPA_BY_ID[outfit?.[slot]] ?? null;
  const top = get('torso');
  const legs = get('piernas');
  const feet = get('pies');
  if (u) {
    const mode = !top ? 0 : top.pattern === 'rayas' ? 2 : top.pattern === 'franja' ? 3 : 1;
    u.uShirtMode.value = top?.color == null ? 0 : mode;
    if (top?.color != null) u.uShirt.value.setHex(top.color);
    u.uShirt2.value.setHex(top?.color2 ?? 0xffffff);
    u.uLong.value = top?.long ? 1 : 0;
    const vestido = legs?.type === 'vestido';
    u.uPantsMode.value = legs?.color == null ? 0 : legs.type === 'sudadera' ? 2 : vestido ? 3 : 1;
    // Vestido: la falda es malla; debajo, las piernas van con medias (color2).
    if (legs?.color != null) u.uPants.value.setHex(vestido ? (legs.color2 ?? 0x221c1e) : legs.color);
    u.uPants2.value.setHex(legs?.color2 ?? 0xffffff);
    u.uShoeMode.value = !feet || (feet.type === 'tenis' && feet.color == null) ? 0 : feet.type === 'chanclas' ? 2 : 1;
    if (feet?.color != null) u.uShoe.value.setHex(feet.color);
    u.uShoe2.value.setHex(feet?.color2 ?? 0xffffff);
  }
  // Accesorios pegados a los huesos.
  for (const mesh of st.meshes) mesh.removeFromParent();
  st.meshes = [];
  const scene = rig.tpl.scene;
  for (const slot of ['cabeza', 'torso', 'piernas', 'cuello', 'cintura', 'ojos', 'hombro']) {
    const it = get(slot);
    if (!it || (slot === 'torso' && it.type !== 'buso') || (slot === 'piernas' && it.type !== 'vestido')) continue;
    for (const a of accessory(scene, it)) {
      const bone = rig.bones[a.bone];
      if (!bone) continue;
      const mesh = new THREE.Mesh(a.geo, a.mat);
      mesh.name = `ropa-${it.id}`;
      mesh.userData.slot = slot; // (el LOD de la gente lejana esconde los accesorios chicos: game/nightlife.js)
      mesh.castShadow = rig._shadowOn !== false; // (como el resto del muñeco: la gente sin sombra de adentro sigue sin sombra)
      bone.add(mesh);
      st.meshes.push(mesh);
    }
  }
  // La lista de mallas con sombra cambió (ver setRigShadow); las nuevas ya nacen con el _shadowOn de siempre.
  rig._shadowMeshes = null;
  rig._poseDirty = true; // (personaje congelado: lo nuevo necesita sus matrices)
  // En primera persona, lo nuevo de la cabeza y del cuello tampoco se ve (characterRig.setFirstPerson).
  if (rig.fpOn) rig.setFirstPerson?.(true, true);
  return true;
}

// Las mallas de la ropa también visten las repisas de los almacenes a los que
// se entra (render/localInteriors.js: sombreros, gorras y carrieles exhibidos).
export { capGeo, carrielGeo, hatGeo };
