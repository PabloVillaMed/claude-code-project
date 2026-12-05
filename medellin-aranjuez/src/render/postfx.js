// Postprocesado según la calidad: oclusión ambiental, bloom, antialias y
// salida con tonemapping ACES.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { N8AOPass } from 'n8ao';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

// Viñeta sutil + gradación de color cálida (look cinematográfico).
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.35 },
    uSaturation: { value: 1.08 },
    uDamage: { value: 0 },
    uNight: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    uniform float uSaturation;
    uniform float uDamage;
    uniform float uNight;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, uSaturation);
      // Noche: las sombras y medios tonos se enfrían y pierden algo de color
      // (visión nocturna); lo iluminado por postes y faros conserva su tono cálido.
      float dark = uNight * (1.0 - smoothstep(0.05, 0.5, l));
      c.rgb = mix(c.rgb, mix(vec3(l), c.rgb, 0.7) * vec3(0.9, 0.98, 1.14), dark);
      vec2 d = vUv - 0.5;
      float vig = uVignette * (1.0 - 0.45 * uNight); // de noche la viñeta no hunde los bordes
      float v = smoothstep(0.85, 0.2, length(d) * (1.0 + vig));
      c.rgb *= mix(1.0, v, vig * 1.4);
      // Destello rojo al recibir daño: solo en las orillas, el centro limpio
      // (COMB-04: antes empezaba casi en el centro y teñía toda la pantalla).
      float edge = smoothstep(0.42, 0.95, length(d) * 1.4);
      c.rgb = mix(c.rgb, vec3(0.6, 0.0, 0.0), uDamage * edge * 0.75);
      gl_FragColor = c;
    }
  `,
};

/**
 * Luminancia máxima que entra al bloom de noche. Un reflejo especular del
 * farol en una vitrina o en una ventana (vidrio casi espejo) llega a decenas:
 * sin tope, por bajo que sea el umbral, hacía un halo enorme sobre la
 * fachada y tapaba el letrero de al lado.
 */
const TOPE_BLOOM_NOCHE = 2.5;

/** Filtro de luminancia del bloom con tope (uniforme uTope). */
function topeBloom(bloom) {
  bloom.highPassUniforms.uTope = { value: 1e6 };
  bloom.materialHighPassFilter.fragmentShader = /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec3 defaultColor;
    uniform float defaultOpacity;
    uniform float luminosityThreshold;
    uniform float smoothWidth;
    uniform float uTope;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D( tDiffuse, vUv );
      float v = luminance( texel.xyz );
      texel.rgb *= min( 1.0, uTope / max( v, 1e-4 ) );
      float alpha = smoothstep( luminosityThreshold, luminosityThreshold + smoothWidth, v );
      gl_FragColor = mix( vec4( defaultColor.rgb, defaultOpacity ), texel, alpha );
    }
  `;
  bloom.materialHighPassFilter.needsUpdate = true;
}

export class PostFX {
  constructor(renderer, scene, camera, quality) {
    this.renderer = renderer;
    this.enabled = quality.post;
    this.grade = null;
    if (!this.enabled) return;
    const size = renderer.getSize(new THREE.Vector2());
    const composer = new EffectComposer(renderer);
    if (quality.ao) {
      // Oclusión ambiental N8AO: dibuja la escena una sola vez y calcula la
      // oclusión desde la profundidad (GTAO necesitaba otro pase completo de
      // la escena y duplicaba las llamadas de dibujo).
      const ao = new N8AOPass(scene, camera, size.x, size.y);
      Object.assign(ao.configuration, {
        aoRadius: 2.2,
        distanceFalloff: 1.2,
        intensity: 2.6,
        halfRes: quality.ao === 'half',
        depthAwareUpsampling: true,
        gammaCorrection: false, // la corrección la hace OutputPass
        aoSamples: quality.ao === 'half' ? 12 : 16,
        denoiseSamples: 8,
      });
      // Sin el modo "consciente de transparencias": con él N8AO dibujaba la
      // escena dos veces más por cuadro (solo lo transparente, cambiando
      // `visible` de los ~20 000 nodos en 4 recorridos) y volvía a calcular
      // todas las matrices y el mapa de sombras. Lo único que hacía era quitar
      // la oclusión sobre los vidrios (carros, estación del metro): medido en
      // Alta, cambia <0,25 % de los píxeles en más de 3/255, a simple vista
      // igual. La detección automática lo prendía sola en el primer cuadro.
      ao.autoDetectTransparency = false;
      ao.configuration.transparencyAware = false;
      this.ao = ao;
      composer.addPass(ao);
    } else {
      composer.addPass(new RenderPass(scene, camera));
    }
    // Umbral alto: solo brillan luces y reflejos intensos, no el cielo.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.2, 0.35, 5);
    topeBloom(this.bloom);
    composer.addPass(this.bloom);
    composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    composer.addPass(this.grade);
    if (quality.smaa) composer.addPass(new SMAAPass(size.x * renderer.getPixelRatio(), size.y * renderer.getPixelRatio()));
    this.composer = composer;
  }

  setSize(w, h) {
    if (this.composer) this.composer.setSize(w, h);
  }

  setPixelRatio(pr) {
    if (this.composer) this.composer.setPixelRatio(pr);
  }

  setDamage(v) {
    if (this.grade) this.grade.uniforms.uDamage.value = v;
  }

  setNight(n) {
    if (this.bloom) {
      // De día solo destellos muy intensos. De noche brillan los lentes de los
      // faroles, los tubos y los avisos, con un halo corto: con el umbral en
      // 1,1, la fuerza en 0,65 y el radio de día (0,35), también pasaban las
      // vitrinas y las paredes que alumbra el farol. Quedaba una neblina
      // blanca sobre los letreros, y el halo de un farol a 10 m ocupaba
      // ~22 % del alto de la pantalla (ahora ~9 %, con la luminaria incluida).
      this.bloom.strength = 0.15 + n * 0.1;
      this.bloom.threshold = 5 - n * 2.8; // 2,2 de noche: ni las vitrinas ni lo que alumbra el farol
      this.bloom.radius = 0.35 - n * 0.27; // de noche solo los niveles finos: halo pequeño
      // Tope de lo que aporta un píxel (de día sin tope: igual que antes).
      this.bloom.highPassUniforms.uTope.value = n > 0.01 ? TOPE_BLOOM_NOCHE / n : 1e6;
    }
    if (this.grade) this.grade.uniforms.uNight.value = n;
  }

  render(scene, camera) {
    if (this.composer) this.composer.render();
    else this.renderer.render(scene, camera);
  }
}

// Presupuesto por calidad. pedDraw/driverDraw: distancia (m) a la que se
// dibujan peatones y conductores; shadowChars: hasta dónde proyectan sombra;
// treeNear: hasta dónde árboles y postes van con el modelo completo;
// hdTextures: color de 2048 px en las superficies principales.
// lampLights: luces reales en los faroles más cercanos; headlight: foco de los faros del jugador.
// vehicleDraw/parkedDraw: distancia a la que se dibujan vehículos en marcha y parqueados.
// minScale: resolución mínima que puede usar el escalado dinámico.
// skyLow: cielo horneado más pequeño y nubes de una sola capa (render/sky.js).
// texMax: lado máximo (px) de las texturas fotográficas y de los modelos al
// cargarlas (render/assets.js); canvasScale: escala de los lienzos
// procedurales grandes (render/textures.js). Las dos solo en Baja (celulares).
// groundTol: tolerancia (m) del suelo drapeado de las manzanas (andenes, patios,
// prados, sardineles): se subdivide solo donde la ladera se curva.
export const QUALITY_PRESETS = {
  baja: { label: 'Baja', texMax: 512, canvasScale: 0.5, groundTol: 0.05, skyLow: true, pixelRatio: 0.75, minScale: 0.5, shadows: 0, shadowExtent: 50, post: false, ao: false, smaa: false, hdTextures: false, horizonBearings: 480, horizonRings: 80, horizonLights: 6000, backdropHouses: 4000, peds: 24, traffic: 14, drawDistance: 900, pedDraw: 60, driverDraw: 35, shadowChars: 0, treeFar: 350, treeNear: 50, detailDraw: 80, facadeFar: 600, lampLights: 0, headlight: false, vehicleDraw: 160, parkedDraw: 80 },
  media: { label: 'Media', groundTol: 0.03, pixelRatio: 1, minScale: 0.65, shadows: 2048, shadowExtent: 65, post: true, ao: false, smaa: true, hdTextures: false, horizonBearings: 640, horizonRings: 100, horizonLights: 10000, backdropHouses: 10000, peds: 34, traffic: 20, drawDistance: 1500, pedDraw: 80, driverDraw: 45, shadowChars: 25, treeFar: 500, treeNear: 65, detailDraw: 120, facadeFar: 800, lampLights: 4, headlight: true, vehicleDraw: 200, parkedDraw: 100 },
  alta: { label: 'Alta', pixelRatio: 1, minScale: 0.75, shadows: 4096, shadowExtent: 80, post: true, ao: 'half', smaa: true, hdTextures: true, horizonBearings: 720, horizonRings: 110, horizonLights: 24000, backdropHouses: 16000, peds: 44, traffic: 26, drawDistance: 2500, pedDraw: 110, driverDraw: 60, shadowChars: 40, treeFar: 650, treeNear: 95, detailDraw: 170, lampLights: 8, headlight: true, vehicleDraw: 260, parkedDraw: 120 },
  ultra: { label: 'Ultra', pixelRatio: 1.5, minScale: 0.8, shadows: 4096, shadowExtent: 95, post: true, ao: 'full', smaa: true, hdTextures: true, horizonBearings: 960, horizonRings: 130, horizonLights: 32000, backdropHouses: 24000, peds: 56, traffic: 32, drawDistance: 4000, pedDraw: 140, driverDraw: 80, shadowChars: 60, treeFar: 900, treeNear: 130, detailDraw: 240, lampLights: 12, headlight: true, headlightShadow: true, vehicleDraw: 320, parkedDraw: 160 },
};
