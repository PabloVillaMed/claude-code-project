// Texturas procedurales (canvas) para las fachadas modeladas: rejas, puertas
// metálicas, avisos con el nombre de cada negocio, toldos y suciedad de las
// paredes (los interiores de los locales están en shopInteriors.js). Se generan una vez al arrancar; cada una
// es un atlas para que todas las casas compartan material (pocas llamadas de
// dibujo). Las coordenadas de cada casilla las da `slot()`.

import * as THREE from 'three';
import { makeRng } from '../sim/rng.js';
import { AWNING_SCHEMES, SIGN_NAMES } from '../sim/facades.js';
import { canvas, noise, stains, toTexture } from './textures.js';
import { MARCA, PATROCINIO_TIENDA } from '../sim/marcas.js';
import { panelMarca } from './publicidad.js';

/** Rectángulo UV [u0, v0, u1, v1] de la casilla i en un atlas de cols x rows. */
export function slot(i, cols, rows) {
  const c = i % cols;
  const r = Math.floor(i / cols);
  return [c / cols, 1 - (r + 1) / rows, (c + 1) / cols, 1 - r / rows];
}

function atlasTexture(c, srgb = true) {
  const t = toTexture(c, { srgb, repeat: false });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// ------------------------------------------------------- ventanas de noche
export const VENTANA_SLOTS = 4;

/**
 * VIS-02: lo que se ve por una ventana encendida (gris: la luz; el color
 * cálido o frío lo pone el vértice). Antes era un rectángulo de luz pareja que
 * con el bloom se comía el marco. Casillas: cortinas a los lados, persiana,
 * cuarto con la lámpara del techo y un mueble, y visillo. Todas con el borde
 * del vidrio más oscuro, para que el marco se lea.
 */
export function ventanaNocheAtlas() {
  const S = 128;
  const c = canvas(S * VENTANA_SLOTS, S);
  const g = c.getContext('2d');
  const rng = makeRng(71).next;
  const gris = (v) => {
    const k = Math.round(Math.max(0, Math.min(1, v)) * 255);
    return `rgb(${k},${k},${k})`;
  };
  // Fondo de cuarto: más claro arriba (la luz del techo) que abajo.
  const cuarto = (x0, top, bottom) => {
    const gr = g.createLinearGradient(0, 0, 0, S);
    gr.addColorStop(0, gris(top));
    gr.addColorStop(1, gris(bottom));
    g.fillStyle = gr;
    g.fillRect(x0, 0, S, S);
  };
  for (let i = 0; i < VENTANA_SLOTS; i++) {
    const x0 = i * S;
    g.save();
    g.beginPath();
    g.rect(x0, 0, S, S);
    g.clip();
    if (i === 0) {
      // Cortinas recogidas a los lados, con pliegues.
      cuarto(x0, 0.95, 0.6);
      for (const lado of [0, 1]) {
        const w = S * (0.22 + rng() * 0.1);
        const cx = lado ? x0 + S - w : x0;
        for (let x = 0; x < w; x++) {
          const v = 0.42 + 0.12 * Math.sin((x / w) * Math.PI * 5 + lado) + (rng() - 0.5) * 0.04;
          g.fillStyle = gris(v);
          g.fillRect(cx + x, 0, 1, S);
        }
      }
    } else if (i === 1) {
      // Persiana: tablillas claras y rendijas oscuras.
      cuarto(x0, 0.85, 0.7);
      for (let y = 0; y < S; y += 7) {
        g.fillStyle = gris(0.38);
        g.fillRect(x0, y + 5, S, 2);
      }
    } else if (i === 2) {
      // Cuarto: la lámpara del techo, la pared del fondo y un mueble abajo.
      cuarto(x0, 0.75, 0.45);
      const gr = g.createRadialGradient(x0 + S * 0.55, S * 0.08, 2, x0 + S * 0.55, S * 0.08, S * 0.7);
      gr.addColorStop(0, gris(1));
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(x0, 0, S, S);
      g.fillStyle = gris(0.18);
      g.fillRect(x0 + S * 0.12, S * 0.66, S * 0.46, S * 0.34);
      g.fillRect(x0 + S * 0.7, S * 0.5, S * 0.16, S * 0.5);
    } else {
      // Visillo: tela clara con ondas verticales suaves.
      cuarto(x0, 0.9, 0.72);
      for (let x = 0; x < S; x++) {
        g.fillStyle = `rgba(0,0,0,${0.06 + 0.06 * Math.sin(x * 0.45)})`;
        g.fillRect(x0 + x, 0, 1, S);
      }
    }
    // Borde del vidrio, más oscuro.
    g.strokeStyle = gris(0.15);
    g.lineWidth = 6;
    g.strokeRect(x0 + 3, 3, S - 6, S - 6);
    g.restore();
  }
  return atlasTexture(c);
}

// ------------------------------------------------------------------ rejas
export const GRILLE_SLOTS = 4;

/** Rejas de ventana (blanco = hierro). Se usa como alphaMap y se tiñe por casa. */
export function grilleAtlas() {
  const S = 256;
  const c = canvas(S * GRILLE_SLOTS, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#fff';
  ctx.fillStyle = '#fff';
  const line = (x0, y0, x1, y1, w = 6) => {
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };
  for (let d = 0; d < GRILLE_SLOTS; d++) {
    const ox = d * S;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, 0, S, S);
    ctx.clip();
    ctx.lineWidth = 10;
    ctx.strokeRect(ox + 5, 5, S - 10, S - 10);
    if (d === 0) {
      // Barrotes verticales con dos travesaños.
      for (let x = 32; x < S; x += 32) line(ox + x, 0, ox + x, S);
      line(ox, S / 3, ox + S, S / 3, 7);
      line(ox, (2 * S) / 3, ox + S, (2 * S) / 3, 7);
    } else if (d === 1) {
      // Rombos.
      for (let k = -S; k < 2 * S; k += 48) {
        line(ox + k, 0, ox + k + S, S, 5);
        line(ox + k + S, 0, ox + k, S, 5);
      }
    } else if (d === 2) {
      // Abanico arriba y barrotes abajo (la reja paisa de siempre).
      const cx = ox + S / 2;
      const cy = S * 0.36;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(cx, cy, S * 0.42, Math.PI, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, S * 0.14, Math.PI, 0);
      ctx.stroke();
      for (let a = 0; a <= 8; a++) {
        const t = Math.PI + (a / 8) * Math.PI;
        line(cx + Math.cos(t) * S * 0.14, cy + Math.sin(t) * S * 0.14, cx + Math.cos(t) * S * 0.5, cy + Math.sin(t) * S * 0.5, 5);
      }
      line(ox, cy, ox + S, cy, 8);
      for (let x = 28; x < S; x += 28) line(ox + x, cy, ox + x, S);
    } else {
      // Cuadrícula con círculos.
      for (let x = 42; x < S; x += 42) line(ox + x, 0, ox + x, S, 5);
      for (let y = 42; y < S; y += 42) line(ox, y, ox + S, y, 5);
      ctx.lineWidth = 4;
      for (let x = 21; x < S; x += 84) {
        for (let y = 21; y < S; y += 84) {
          ctx.beginPath();
          ctx.arc(ox + x + 21, y + 21, 13, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }
  return atlasTexture(c, false);
}

// ------------------------------------------------------------------ puertas
export const DOOR_SLOTS = 6; // 0-4 puertas, 5 garaje

/** Puertas metálicas en gris claro (se tiñen del color de cada casa). */
export function doorAtlas() {
  const W = 256;
  const H = 512;
  const c = canvas(W * DOOR_SLOTS, H);
  const ctx = c.getContext('2d');
  const rng = makeRng(404);
  const panel = (x, y, w, h, depth = 1) => {
    ctx.fillStyle = depth > 0 ? '#bdbdbd' : '#e6e6e6';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillRect(x, y, w, 3);
    ctx.fillRect(x, y, 3, h);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x, y + h - 3, w, 3);
    ctx.fillRect(x + w - 3, y, 3, h);
  };
  for (let d = 0; d < DOOR_SLOTS; d++) {
    const ox = d * W;
    ctx.fillStyle = '#d9d9d9';
    ctx.fillRect(ox, 0, W, H);
    if (d === 0) {
      // Lámina con estrías horizontales y ventanita enrejada.
      for (let y = 150; y < H - 20; y += 16) panel(ox + 16, y, W - 32, 9, 1);
      ctx.fillStyle = '#2a3035';
      ctx.fillRect(ox + 40, 40, W - 80, 80);
      ctx.fillStyle = '#d9d9d9';
      for (let x = 60; x < W - 40; x += 22) ctx.fillRect(ox + x, 40, 5, 80);
    } else if (d === 1) {
      // Rombos repujados.
      for (let y = 30; y < H - 40; y += 64) {
        for (let x = 30; x < W - 30; x += 64) {
          ctx.fillStyle = '#b4b4b4';
          ctx.beginPath();
          ctx.moveTo(ox + x + 32, y);
          ctx.lineTo(ox + x + 64, y + 32);
          ctx.lineTo(ox + x + 32, y + 64);
          ctx.lineTo(ox + x, y + 32);
          ctx.closePath();
          ctx.fill();
        }
      }
    } else if (d === 2) {
      // Tres tableros verticales.
      for (let k = 0; k < 3; k++) panel(ox + 18 + k * 76, 24, 64, H - 48, 1);
    } else if (d === 3) {
      // Media luna de vidrio con reja arriba y tableros abajo.
      ctx.fillStyle = '#23292e';
      ctx.beginPath();
      ctx.moveTo(ox + 30, 220);
      ctx.lineTo(ox + 30, 110);
      ctx.arc(ox + W / 2, 110, W / 2 - 30, Math.PI, 0);
      ctx.lineTo(ox + W - 30, 220);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#d9d9d9';
      ctx.lineWidth = 5;
      for (let x = 54; x < W - 30; x += 24) {
        ctx.beginPath();
        ctx.moveTo(ox + x, 30);
        ctx.lineTo(ox + x, 220);
        ctx.stroke();
      }
      panel(ox + 30, 250, W - 60, 110, 1);
      panel(ox + 30, 380, W - 60, 110, 1);
    } else if (d === 4) {
      // Seis cuadros.
      for (let r = 0; r < 3; r++) for (let k = 0; k < 2; k++) panel(ox + 22 + k * 112, 26 + r * 158, 100, 144, 1);
    } else {
      // Garaje: lámina con nervaduras verticales.
      for (let x = 8; x < W; x += 20) {
        ctx.fillStyle = '#c4c4c4';
        ctx.fillRect(ox + x, 0, 8, H);
        ctx.fillStyle = 'rgba(255,255,255,0.4)';
        ctx.fillRect(ox + x, 0, 2, H);
      }
    }
    // Chapa y manija.
    if (d < 5) {
      ctx.fillStyle = '#3a3a3a';
      ctx.fillRect(ox + W - 46, H * 0.52, 14, 34);
      ctx.fillStyle = '#8a8a8a';
      ctx.fillRect(ox + W - 50, H * 0.5, 22, 8);
    }
    // Desgaste.
    for (let k = 0; k < 40; k++) {
      ctx.fillStyle = `rgba(60,50,40,${rng.range(0.03, 0.1)})`;
      ctx.fillRect(ox + rng.next() * W, rng.next() * H, rng.range(3, 30), rng.range(3, 60));
    }
  }
  return atlasTexture(c);
}

// ------------------------------------------------------------------ avisos
export const SIGN_COLS = 4;
// 68 casillas o más: genéricos, locales con nombre propio y avisos del levantamiento.
export const SIGN_ROWS = Math.max(17, Math.ceil(SIGN_NAMES.length / SIGN_COLS));

// Avisos de neón de las discotecas y bares de la 92: fondo casi negro y letra
// de tubo de color con su resplandor pintado. El material de avisos ya es
// emisivo de noche (facadeBuilder: sign), así que de noche solo brilla el tubo.
const NEON = ['#ff2bd6', '#22e6ff', '#ffb000', '#39ff6a', '#b46bff', '#ff4d4d'];

const SIGN_STYLES = [
  ['#c1121f', '#ffffff'],
  ['#003049', '#fcbf49'],
  ['#ffffff', '#1d3557'],
  ['#2a9d8f', '#ffffff'],
  ['#f1c40f', '#1b1b1b'],
  ['#1b4332', '#ffffff'],
  ['#6a040f', '#ffd166'],
  ['#e76f51', '#ffffff'],
];

/** Marca que patrocina el aviso de un negocio inventado (o null). */
function patrocinio(kind, i) {
  if (kind === 'tienda' || kind === 'billares' || (kind === 'cafeteria' && i % 2 === 0)) {
    const lista = kind === 'billares' ? PATROCINIO_TIENDA.filter((id) => MARCA[id].rubro === 'cerveza') : PATROCINIO_TIENDA;
    return lista[i % lista.length];
  }
  return null;
}

/** Avisos pintados de los negocios, un nombre por casilla (índice = SIGN_NAMES). */
/** Letras de los avisos (VIS-08): de molde gruesa, condensada, con serifa y cursiva de brocha (con respaldo si no están). */
const LETRAS_AVISO = [
  { familia: 'Impact, "Arial Narrow Bold", "Arial Black", sans-serif', peso: 'normal', size: 62 },
  { familia: '"Arial Black", "Segoe UI Black", Arial, sans-serif', peso: '900', size: 50 },
  { familia: 'Georgia, "Times New Roman", serif', peso: 'bold italic', size: 56 },
  { familia: '"Brush Script MT", "Segoe Script", cursive', peso: 'bold', size: 66 },
  { familia: '"Trebuchet MS", "Segoe UI", sans-serif', peso: 'bold', size: 56 },
  { familia: '"Cooper Black", "Bookman Old Style", Georgia, serif', peso: 'bold', size: 54 },
];

export function signAtlas() {
  const W = 512;
  const H = 128;
  const c = canvas(W * SIGN_COLS, H * SIGN_ROWS);
  const ctx = c.getContext('2d');
  const rng = makeRng(99);
  SIGN_NAMES.forEach(([name, kind, own, real], i) => {
    const ox = (i % SIGN_COLS) * W;
    const oy = Math.floor(i / SIGN_COLS) * H;
    if (kind === 'discoteca') return neonSign(ctx, ox, oy, W, H, name, own, NEON[i % NEON.length], NEON[(i + 2) % NEON.length]);
    // Avisos del levantamiento: con los colores reales del aviso.
    const [bg, fg] = real ? [real.bg, real.fg] : SIGN_STYLES[i % SIGN_STYLES.length];
    ctx.fillStyle = bg;
    ctx.fillRect(ox, oy, W, H);
    ctx.strokeStyle = fg;
    ctx.lineWidth = 5;
    ctx.strokeRect(ox + 6, oy + 6, W - 12, H - 12);
    // VIS-08: letra de aviso pintado (no la del sistema tan limpia): cada
    // aviso con una de varias letras, contorno y sombra corrida, como los
    // pintan a mano en el barrio. El fondo con un degradado leve.
    const gr = ctx.createLinearGradient(0, oy, 0, oy + H);
    gr.addColorStop(0, 'rgba(255,255,255,0.10)');
    gr.addColorStop(1, 'rgba(0,0,0,0.12)');
    ctx.fillStyle = gr;
    ctx.fillRect(ox, oy, W, H);
    const letra = LETRAS_AVISO[i % LETRAS_AVISO.length];
    // Aviso patrocinado (tiendas de barrio, billares y una de cada dos
    // cafeterías inventadas): la marca de gaseosa o cerveza ocupa la punta
    // derecha y el nombre del negocio se corre a la izquierda.
    const marca = !real ? patrocinio(kind, i) : null;
    const anchoMarca = marca ? Math.round(W * 0.28) : 0;
    if (marca) panelMarca(ctx, marca, ox + W - anchoMarca, oy, anchoMarca, H);
    const Wt = W - anchoMarca;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let size = letra.size;
    const fuente = (sz) => `${letra.peso} ${sz}px ${letra.familia}`;
    ctx.font = fuente(size);
    while (ctx.measureText(name).width > Wt - 44 && size > 22) {
      size -= 2;
      ctx.font = fuente(size);
    }
    const tx = ox + Wt / 2;
    const ty = oy + H * 0.42;
    // Sombra corrida y contorno del color del fondo oscurecido.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillText(name, tx + 3, ty + 3);
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, size * 0.09);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.strokeText(name, tx, ty);
    ctx.fillStyle = fg;
    ctx.fillText(name, tx, ty);
    const sub = { tienda: 'Víveres · Rancho · Licores', panaderia: 'Pan caliente todo el día', drogueria: 'Drogas · Perfumería', carniceria: 'Res · Cerdo · Pollo', fruteria: 'Frutas y verduras', peluqueria: 'Cortes · Tintes · Barbería', ferreteria: 'Todo para la casa', papeleria: 'Fotocopias · Minutos', heladeria: 'Helados · Postres', cafeteria: 'Tinto · Desayunos', billares: 'Cerveza fría', ropa: 'Ropa para toda la familia' }[kind];
    const subText = own ?? sub;
    ctx.font = 'bold 22px "Segoe UI", Arial, sans-serif';
    ctx.fillText(subText, ox + Wt / 2, oy + H * 0.78, Wt - 24);
    // Desgaste del aviso: manchas y la pintura saltada en el borde.
    for (let k = 0; k < 14; k++) {
      ctx.fillStyle = `rgba(255,255,255,${rng.range(0.04, 0.12)})`;
      const bx = rng.chance(0.5) ? ox + rng.range(0, 14) : ox + W - rng.range(4, 18);
      ctx.fillRect(bx, oy + rng.next() * H, rng.range(2, 8), rng.range(2, 12));
    }
    for (let k = 0; k < 25; k++) {
      ctx.fillStyle = `rgba(0,0,0,${rng.range(0.03, 0.09)})`;
      ctx.fillRect(ox + rng.next() * W, oy + rng.next() * H, rng.range(4, 40), rng.range(2, 10));
    }
  });
  return atlasTexture(c);
}

/** Aviso de neón: caja negra con marco de tubo, nombre con resplandor y letrero chico de otro color. */
function neonSign(ctx, ox, oy, W, H, name, sub, tube, tube2) {
  ctx.save();
  ctx.fillStyle = '#07040d';
  ctx.fillRect(ox, oy, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Marco de tubo (dos pasadas: el halo ancho y el tubo fino casi blanco).
  const glow = (color, blur, width, fn) => {
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    fn();
  };
  glow(tube2, 14, 4, () => ctx.strokeRect(ox + 10, oy + 10, W - 20, H - 20));
  glow('#ffffff', 4, 1.5, () => ctx.strokeRect(ox + 10, oy + 10, W - 20, H - 20));
  let size = 58;
  ctx.font = `bold ${size}px "Segoe UI", Arial, sans-serif`;
  while (ctx.measureText(name).width > W - 48 && size > 22) {
    size -= 2;
    ctx.font = `bold ${size}px "Segoe UI", Arial, sans-serif`;
  }
  glow(tube, 22, 3, () => ctx.fillText(name, ox + W / 2, oy + H * 0.42));
  glow(tube, 10, 3, () => ctx.fillText(name, ox + W / 2, oy + H * 0.42));
  // Centro del tubo: más claro que el color (se ve "encendido").
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillText(name, ox + W / 2, oy + H * 0.42 - 1);
  ctx.font = 'bold 21px "Segoe UI", Arial, sans-serif';
  glow(tube2, 8, 2, () => ctx.fillText(sub ?? 'Rumba · Bar', ox + W / 2, oy + H * 0.79));
  ctx.restore();
}

// ------------------------------------------------------------------ toldos
export const AWNING_SLOTS = AWNING_SCHEMES.length;

export function awningAtlas() {
  const S = 256;
  const c = canvas(S * AWNING_SLOTS, S);
  const ctx = c.getContext('2d');
  AWNING_SCHEMES.forEach(([a, b], i) => {
    for (let x = 0; x < S; x += 32) {
      ctx.fillStyle = (x / 32) % 2 ? b : a;
      ctx.fillRect(i * S + x, 0, 32, S);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(i * S, S - 30, S, 30);
  });
  const t = atlasTexture(c);
  return t;
}

// ------------------------------------------------------------------ suciedad de fachada
/** Manchas de humedad y chorreones (RGBA) que se mezclan sobre las paredes. */
export function wallDirt(seed = 5) {
  const S = 1024;
  const c = canvas(S);
  const ctx = c.getContext('2d');
  const rng = makeRng(seed);
  stains(ctx, S, S, rng, 30, '35,28,20', 0.2);
  for (let i = 0; i < 22; i++) {
    const x = rng.next() * S;
    const y = rng.next() * S;
    const h = rng.range(80, 260);
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, 'rgba(38,32,24,0.3)');
    g.addColorStop(1, 'rgba(38,32,24,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, rng.range(4, 14), h);
  }
  return toTexture(c);
}

// ------------------------------------------------------------------ zócalos
/** Metros de pared que cubre la textura del enchape de piedra (render/baseBuilder.js). */
export const STONE_M = 1.6;

/**
 * Enchape de piedra laja para zócalos y bases (repetible en los dos
 * sentidos): hiladas de piedras planas irregulares, ocres, grises y cafés,
 * con su pega de mortero y algo de mugre.
 */
export function stoneVeneer(seed = 31) {
  const S = 512;
  const c = canvas(S);
  const ctx = c.getContext('2d');
  const rng = makeRng(seed);
  ctx.fillStyle = '#7d776c';
  ctx.fillRect(0, 0, S, S);
  const PAL = [
    [150, 132, 104],
    [128, 118, 102],
    [168, 150, 118],
    [112, 100, 88],
    [140, 112, 84],
    [158, 154, 144],
    [120, 92, 70],
  ];
  const rows = 7;
  const rh = S / rows;
  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    const start = rng.range(0, 60);
    let x = start;
    while (x < S + start - 24) {
      const w = Math.min(rng.range(46, 112), S + start - x - 3);
      const j = () => rng.range(2, 7);
      // Contorno irregular (6 puntos) dentro de su casilla.
      const pts = [
        [x + j(), y0 + j()],
        [x + w * rng.range(0.35, 0.65), y0 + j() * 0.6],
        [x + w - j(), y0 + j()],
        [x + w - j(), y0 + rh - j()],
        [x + w * rng.range(0.35, 0.65), y0 + rh - j() * 0.6],
        [x + j(), y0 + rh - j()],
      ];
      const [cr, cg, cb] = PAL[rng.int(0, PAL.length - 1)];
      const k = rng.range(0.85, 1.12);
      for (const dx of [0, -S]) {
        ctx.beginPath();
        pts.forEach(([px, py], i) => (i ? ctx.lineTo(px + dx, py) : ctx.moveTo(px + dx, py)));
        ctx.closePath();
        const g = ctx.createLinearGradient(0, y0, 0, y0 + rh);
        g.addColorStop(0, `rgb(${Math.min(255, cr * k * 1.1)},${Math.min(255, cg * k * 1.1)},${Math.min(255, cb * k * 1.1)})`);
        g.addColorStop(1, `rgb(${cr * k * 0.82},${cg * k * 0.82},${cb * k * 0.82})`);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(40,34,28,0.55)';
        ctx.stroke();
      }
      x += w + rng.range(3, 6);
    }
  }
  noise(ctx, S, S, rng, 9000, 0.08, 2);
  stains(ctx, S, S, rng, 14, '30,26,20', 0.18);
  return toTexture(c);
}
