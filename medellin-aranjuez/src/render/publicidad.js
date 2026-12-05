// Publicidad de la calle (marcas en sim/marcas.js; lugares en sim/publicidad.js):
//  - un atlas de anuncios dibujado en canvas: vallas, paneles de paradero
//    (mupi) y afiches de poste, con el nombre de la marca, el lema, el precio
//    y la silueta del producto (botella, lata, taza, paquete...), sin logos;
//  - el mapa del tablero del tótem del parque, dibujado con las vías reales
//    del juego alrededor y el "usted está aquí";
//  - las caras donde va cada anuncio sobre los modelos de Blender
//    (assets-src/utileria/publicidad_calle.py, `CARAS`), fundidas en una sola
//    malla por material y encendidas de noche (caja de luz y reflectores);
//  - afiches pegados en uno de cada tres postes de redes, que se caen con su
//    poste (render/destructibles.js, `r.pegados`).

import * as THREE from 'three';
import { GRID, terrainHeight } from '../sim/terrain.js';
import { AFICHES, MARCA, MUPIS, SOMBRILLAS, VALLAS } from '../sim/marcas.js';
import { canvas, toTexture } from './textures.js';

// ------------------------------------------------------------------ ajustes
/** Caras de anuncio sobre cada modelo (centro en ejes de Blender, ancho, alto, hacia dónde mira). */
export const CARAS_PUBLICIDAD = {
  totem: [[[1.55, -0.036, 1.32], 0.84, 1.12, '-y'], [[1.55, 0.036, 1.32], 0.84, 1.12, '+y']],
  paradero: [[[1.701, 0.15, 1.3], 1.04, 1.62, '+x'], [[1.539, 0.15, 1.3], 1.04, 1.62, '-x']],
  valla: [[[0, -0.066, 3.9], 7.8, 2.8, '-y']],
};
/** Brillo de noche de los anuncios (caja de luz del mupi, reflectores de la valla). */
export const ANUNCIO_NOCHE = { max: 0.85, base: 0.04 };
/** Afiches de poste: uno de cada `cada` postes, a `alto` m, de `tam` m, a `radio` m del eje. */
export const AFICHE_POSTE = { cada: 3, alto: 2.35, tam: [0.36, 0.5], radio: 0.165 };

// Atlas: vallas 2 x 4 de 1024 x 368 arriba, 8 mupis de 256 x 400 y 16 afiches de 128 x 176.
const AT = 2048;
const VALLA_C = [1024, 368];
const MUPI_C = [256, 400];
const AFICHE_C = [128, 176];
const Y_MUPI = VALLA_C[1] * 4;
const Y_AFICHE = Y_MUPI + MUPI_C[1];

/** Rectángulo UV [u0, v0, u1, v1] de una casilla del atlas (v hacia arriba, como en three). */
export function celdaAnuncio(formato, i) {
  let x;
  let y;
  let w;
  let h;
  if (formato === 'valla') [x, y, w, h] = [(i % 2) * VALLA_C[0], Math.floor(i / 2) * VALLA_C[1], ...VALLA_C];
  else if (formato === 'mupi') [x, y, w, h] = [i * MUPI_C[0], Y_MUPI, ...MUPI_C];
  else [x, y, w, h] = [i * AFICHE_C[0], Y_AFICHE, ...AFICHE_C];
  // Medio píxel adentro: el filtrado no trae el borde de la casilla vecina.
  return [(x + 0.5) / AT, 1 - (y + h - 0.5) / AT, (x + w - 0.5) / AT, 1 - (y + 0.5) / AT];
}

// ------------------------------------------------------------------ letras y productos
const FUENTES = {
  italica: (s) => `italic 900 ${s}px "Arial Black", "Segoe UI Black", Arial, sans-serif`,
  redonda: (s) => `bold ${s}px "Arial Rounded MT Bold", "Trebuchet MS", "Segoe UI", sans-serif`,
  gruesa: (s) => `${s}px Impact, "Arial Narrow Bold", "Arial Black", sans-serif`,
  serifa: (s) => `bold ${s}px Georgia, "Times New Roman", serif`,
};

/** Texto ajustado al ancho, con contorno y sombra (como el aviso impreso). */
function rotulo(ctx, texto, cx, cy, maxW, size, fuente, color, borde = null, sombra = true) {
  let s = size;
  ctx.font = fuente(s);
  while (ctx.measureText(texto).width > maxW && s > 8) ctx.font = fuente((s -= 2));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (sombra) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillText(texto, cx + s * 0.05, cy + s * 0.06);
  }
  if (borde) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, s * 0.12);
    ctx.strokeStyle = borde;
    ctx.strokeText(texto, cx, cy);
  }
  ctx.fillStyle = color;
  ctx.fillText(texto, cx, cy);
  return s;
}

/** Nombre de la marca en su letra; las de letra cursiva llevan el subrayado de trazo. */
function marcaTexto(ctx, m, cx, cy, maxW, size) {
  const [fondo, letra, acento] = m.colores;
  const borde = claro(fondo) === claro(letra) ? acento : null;
  const s = rotulo(ctx, m.nombre, cx, cy, maxW, size, FUENTES[m.letra] ?? FUENTES.gruesa, letra, borde);
  if (m.letra === 'italica') {
    const w = Math.min(maxW, ctx.measureText(m.nombre).width);
    ctx.strokeStyle = acento;
    ctx.lineWidth = Math.max(2, s * 0.09);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.45, cy + s * 0.55);
    ctx.quadraticCurveTo(cx, cy + s * 0.78, cx + w * 0.5, cy + s * 0.42);
    ctx.stroke();
  }
  return s;
}

const claro = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 > 150;
};

/** Color del líquido según el rubro. */
const LIQUIDO = { gaseosa: '#5a1d0e', malta: '#24100a', cerveza: '#d99a1f', aguardiente: '#e8eef0' };

function redondeado(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function brillo(ctx, x, y, h) {
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = Math.max(1.5, h * 0.025);
  ctx.beginPath();
  ctx.moveTo(x, y + h * 0.12);
  ctx.lineTo(x, y + h * 0.82);
  ctx.stroke();
}

/** Silueta del producto, apoyada en (cx, base), de alto h. */
function producto(ctx, m, cx, base, h) {
  const [fondo, letra, acento] = m.colores;
  const top = base - h;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = h * 0.06;
  ctx.shadowOffsetX = h * 0.025;
  ctx.shadowOffsetY = h * 0.02;
  switch (m.producto) {
    case 'botella': {
      const w = h * 0.3;
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.16, top + h * 0.04);
      ctx.lineTo(cx - w * 0.16, top + h * 0.26);
      ctx.bezierCurveTo(cx - w * 0.5, top + h * 0.36, cx - w * 0.5, top + h * 0.4, cx - w * 0.5, top + h * 0.48);
      ctx.lineTo(cx - w * 0.5, base - h * 0.03);
      ctx.quadraticCurveTo(cx - w * 0.5, base, cx - w * 0.4, base);
      ctx.lineTo(cx + w * 0.4, base);
      ctx.quadraticCurveTo(cx + w * 0.5, base, cx + w * 0.5, base - h * 0.03);
      ctx.lineTo(cx + w * 0.5, top + h * 0.48);
      ctx.bezierCurveTo(cx + w * 0.5, top + h * 0.4, cx + w * 0.5, top + h * 0.36, cx + w * 0.16, top + h * 0.26);
      ctx.lineTo(cx + w * 0.16, top + h * 0.04);
      ctx.closePath();
      ctx.fillStyle = LIQUIDO[m.rubro] ?? '#5a1d0e';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = acento;
      ctx.fillRect(cx - w * 0.2, top, w * 0.4, h * 0.06);
      // Etiqueta con la inicial.
      ctx.fillStyle = fondo;
      ctx.fillRect(cx - w * 0.5, top + h * 0.55, w, h * 0.24);
      ctx.fillStyle = acento;
      ctx.fillRect(cx - w * 0.5, top + h * 0.55, w, h * 0.03);
      rotulo(ctx, m.nombre.split(' ').pop(), cx, top + h * 0.67, w * 0.9, h * 0.1, FUENTES[m.letra] ?? FUENTES.gruesa, letra, null, false);
      brillo(ctx, cx - w * 0.3, top + h * 0.3, h * 0.65);
      break;
    }
    case 'lata': {
      const w = h * 0.55;
      redondeado(ctx, cx - w / 2, top + h * 0.04, w, h * 0.94, w * 0.12);
      ctx.fillStyle = fondo;
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#c9cdd1';
      ctx.fillRect(cx - w * 0.42, top, w * 0.84, h * 0.06);
      ctx.fillStyle = acento;
      ctx.fillRect(cx - w / 2, top + h * 0.62, w, h * 0.1);
      ctx.save();
      ctx.translate(cx, top + h * 0.42);
      ctx.rotate(-Math.PI / 2);
      rotulo(ctx, m.nombre.split(' ').pop(), 0, 0, h * 0.62, w * 0.42, FUENTES[m.letra] ?? FUENTES.gruesa, letra, null, false);
      ctx.restore();
      brillo(ctx, cx - w * 0.32, top + h * 0.05, h * 0.9);
      break;
    }
    case 'garrafa': {
      const w = h * 0.46;
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.12, top + h * 0.05);
      ctx.lineTo(cx - w * 0.12, top + h * 0.2);
      ctx.quadraticCurveTo(cx - w * 0.5, top + h * 0.26, cx - w * 0.5, top + h * 0.4);
      ctx.lineTo(cx - w * 0.5, base);
      ctx.lineTo(cx + w * 0.5, base);
      ctx.lineTo(cx + w * 0.5, top + h * 0.4);
      ctx.quadraticCurveTo(cx + w * 0.5, top + h * 0.26, cx + w * 0.12, top + h * 0.2);
      ctx.lineTo(cx + w * 0.12, top + h * 0.05);
      ctx.closePath();
      ctx.fillStyle = 'rgba(225,235,240,0.92)';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = acento;
      ctx.fillRect(cx - w * 0.15, top, w * 0.3, h * 0.08);
      ctx.fillStyle = fondo;
      ctx.fillRect(cx - w * 0.44, top + h * 0.5, w * 0.88, h * 0.34);
      ctx.strokeStyle = acento;
      ctx.lineWidth = Math.max(1, h * 0.012);
      ctx.strokeRect(cx - w * 0.4, top + h * 0.53, w * 0.8, h * 0.28);
      rotulo(ctx, 'Aguardiente', cx, top + h * 0.6, w * 0.72, h * 0.06, FUENTES.serifa, acento, null, false);
      rotulo(ctx, m.nombre, cx, top + h * 0.71, w * 0.74, h * 0.085, FUENTES.serifa, letra, null, false);
      brillo(ctx, cx - w * 0.34, top + h * 0.35, h * 0.6);
      break;
    }
    case 'taza': {
      const w = h * 0.7;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(cx, base - h * 0.06, w * 0.62, h * 0.07, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.4, top + h * 0.38);
      ctx.lineTo(cx + w * 0.4, top + h * 0.38);
      ctx.quadraticCurveTo(cx + w * 0.38, base - h * 0.08, cx, base - h * 0.1);
      ctx.quadraticCurveTo(cx - w * 0.38, base - h * 0.08, cx - w * 0.4, top + h * 0.38);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = h * 0.05;
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx + w * 0.42, top + h * 0.56, h * 0.1, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
      ctx.fillStyle = '#3b1f12';
      ctx.beginPath();
      ctx.ellipse(cx, top + h * 0.39, w * 0.38, h * 0.045, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = acento;
      ctx.fillRect(cx - w * 0.3, top + h * 0.55, w * 0.6, h * 0.05);
      // Humo del tinto.
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = h * 0.025;
      for (const dx of [-0.15, 0.05, 0.22]) {
        ctx.beginPath();
        ctx.moveTo(cx + w * dx, top + h * 0.32);
        ctx.bezierCurveTo(cx + w * (dx - 0.12), top + h * 0.22, cx + w * (dx + 0.12), top + h * 0.14, cx + w * dx, top + h * 0.03);
        ctx.stroke();
      }
      break;
    }
    case 'leche': {
      const w = h * 0.5;
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.5, top + h * 0.12);
      ctx.quadraticCurveTo(cx, top, cx + w * 0.5, top + h * 0.12);
      ctx.quadraticCurveTo(cx + w * 0.62, top + h * 0.55, cx + w * 0.52, base);
      ctx.lineTo(cx - w * 0.52, base);
      ctx.quadraticCurveTo(cx - w * 0.62, top + h * 0.55, cx - w * 0.5, top + h * 0.12);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = letra;
      ctx.fillRect(cx - w * 0.56, top + h * 0.56, w * 1.12, h * 0.16);
      ctx.fillStyle = acento;
      ctx.beginPath();
      ctx.arc(cx, top + h * 0.38, h * 0.1, 0, Math.PI * 2);
      ctx.fill();
      rotulo(ctx, 'LECHE', cx, top + h * 0.64, w, h * 0.09, FUENTES.redonda, '#ffffff', null, false);
      break;
    }
    case 'vaso': {
      const w = h * 0.55;
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.5, top + h * 0.1);
      ctx.lineTo(cx + w * 0.5, top + h * 0.1);
      ctx.lineTo(cx + w * 0.38, base);
      ctx.lineTo(cx - w * 0.38, base);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = fondo;
      ctx.fillRect(cx - w * 0.47, top + h * 0.35, w * 0.94, h * 0.3);
      ctx.fillStyle = '#f2d37a';
      ctx.beginPath();
      ctx.ellipse(cx, top + h * 0.08, w * 0.52, h * 0.06, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = acento;
      for (let k = 0; k < 6; k++) ctx.fillRect(cx - w * 0.4 + k * w * 0.15, top + h * 0.02 + (k % 2) * h * 0.03, w * 0.08, h * 0.04);
      rotulo(ctx, m.nombre, cx, top + h * 0.5, w * 0.85, h * 0.12, FUENTES.redonda, letra, null, false);
      break;
    }
    case 'ponque': {
      const w = h * 0.9;
      ctx.fillStyle = '#e9b949';
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.5, top + h * 0.35);
      ctx.lineTo(cx + w * 0.3, top + h * 0.2);
      ctx.lineTo(cx + w * 0.5, top + h * 0.35);
      ctx.lineTo(cx + w * 0.5, base);
      ctx.lineTo(cx - w * 0.5, base);
      ctx.closePath();
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#7a3e1d';
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.5, top + h * 0.35);
      ctx.lineTo(cx + w * 0.3, top + h * 0.2);
      ctx.lineTo(cx + w * 0.5, top + h * 0.35);
      ctx.lineTo(cx + w * 0.5, top + h * 0.44);
      ctx.lineTo(cx - w * 0.5, top + h * 0.44);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(160,100,30,0.35)';
      for (let k = 0; k < 14; k++) ctx.fillRect(cx - w * 0.45 + ((k * 37) % 90) * w * 0.01, top + h * 0.5 + ((k * 23) % 40) * h * 0.01, w * 0.03, h * 0.03);
      break;
    }
    case 'chocolatina': {
      const w = h * 1.1;
      ctx.translate(cx, base - h * 0.45);
      ctx.rotate(-0.18);
      redondeado(ctx, -w / 2, -h * 0.22, w, h * 0.44, h * 0.04);
      ctx.fillStyle = fondo;
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = acento;
      ctx.fillRect(-w / 2, -h * 0.22, w * 0.18, h * 0.44);
      ctx.fillRect(w / 2 - w * 0.08, -h * 0.22, w * 0.08, h * 0.44);
      rotulo(ctx, m.nombre.split(' ').pop(), w * 0.06, 0, w * 0.6, h * 0.3, FUENTES[m.letra] ?? FUENTES.gruesa, letra, null, false);
      break;
    }
    case 'salchicha': {
      const w = h * 0.9;
      for (let k = 0; k < 3; k++) {
        redondeado(ctx, cx - w / 2 + k * w * 0.05, base - h * (0.3 + k * 0.22), w * 0.9, h * 0.2, h * 0.1);
        ctx.fillStyle = ['#c0533a', '#b84a33', '#cc5d42'][k];
        ctx.fill();
      }
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.lineWidth = h * 0.02;
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.moveTo(cx - w * 0.38 + k * w * 0.05, base - h * (0.26 + k * 0.22));
        ctx.lineTo(cx + w * 0.3 + k * w * 0.05, base - h * (0.26 + k * 0.22));
        ctx.stroke();
      }
      break;
    }
    case 'paquete': {
      const w = h * 0.62;
      ctx.beginPath();
      ctx.moveTo(cx - w / 2, top + h * 0.06);
      for (let k = 0; k <= 8; k++) ctx.lineTo(cx - w / 2 + (w * k) / 8, top + (k % 2 ? 0 : h * 0.06));
      ctx.quadraticCurveTo(cx + w * 0.6, top + h * 0.5, cx + w / 2, base - h * 0.06);
      for (let k = 8; k >= 0; k--) ctx.lineTo(cx - w / 2 + (w * k) / 8, base - (k % 2 ? 0 : h * 0.06));
      ctx.quadraticCurveTo(cx - w * 0.6, top + h * 0.5, cx - w / 2, top + h * 0.06);
      ctx.fillStyle = fondo;
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#f3c25b';
      ctx.beginPath();
      ctx.ellipse(cx, top + h * 0.66, w * 0.3, h * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
      rotulo(ctx, m.nombre.split(' ').pop(), cx, top + h * 0.34, w * 0.9, h * 0.13, FUENTES[m.letra] ?? FUENTES.gruesa, letra, acento, false);
      break;
    }
    case 'paleta': {
      const w = h * 0.36;
      ctx.fillStyle = '#d8b07a';
      ctx.fillRect(cx - w * 0.08, base - h * 0.32, w * 0.16, h * 0.32);
      redondeado(ctx, cx - w / 2, top + h * 0.02, w, h * 0.68, w * 0.45);
      ctx.fillStyle = '#f06a8c';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#5b2d12';
      ctx.beginPath();
      ctx.moveTo(cx - w / 2, top + h * 0.3);
      ctx.quadraticCurveTo(cx, top + h * 0.38, cx + w / 2, top + h * 0.26);
      ctx.lineTo(cx + w / 2, top + h * 0.2);
      ctx.arc(cx, top + h * 0.2, w / 2, 0, Math.PI, true);
      ctx.closePath();
      ctx.fill();
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

/** Texto de ley que llevan los anuncios de trago en Colombia. */
const LEY_ALCOHOL = 'El exceso de alcohol es perjudicial para la salud. Ley 30 de 1986. Prohíbase el expendio de bebidas embriagantes a menores de edad. Ley 124 de 1994.';
const esTrago = (m) => m.rubro === 'cerveza' || m.rubro === 'aguardiente';

function fondoMarca(ctx, m, x, y, w, h) {
  const [fondo, , acento] = m.colores;
  ctx.fillStyle = fondo;
  ctx.fillRect(x, y, w, h);
  // Franja diagonal de acento y un degradado de luz (impreso, no plano).
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = acento;
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.moveTo(x + w * 0.58, y + h);
  ctx.lineTo(x + w * 0.74, y);
  ctx.lineTo(x + w * 0.8, y);
  ctx.lineTo(x + w * 0.64, y + h);
  ctx.fill();
  ctx.globalAlpha = 1;
  const g = ctx.createRadialGradient(x + w * 0.75, y + h * 0.35, 0, x + w * 0.75, y + h * 0.35, Math.max(w, h) * 0.7);
  g.addColorStop(0, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

function valla(ctx, m, x, y, w, h) {
  fondoMarca(ctx, m, x, y, w, h);
  const [, letra, acento] = m.colores;
  const pie = esTrago(m) ? h * 0.1 : 0;
  producto(ctx, m, x + w * 0.79, y + h - pie - h * 0.06, h * 0.8 - pie);
  marcaTexto(ctx, m, x + w * 0.33, y + h * 0.36, w * 0.56, h * 0.33);
  rotulo(ctx, m.lema, x + w * 0.33, y + h * 0.66, w * 0.58, h * 0.12, FUENTES.redonda, letra, null, false);
  if (pie) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y + h - pie, w, pie);
    rotulo(ctx, LEY_ALCOHOL, x + w / 2, y + h - pie / 2, w * 0.96, pie * 0.42, (s) => `bold ${s}px Arial, sans-serif`, '#111111', null, false);
  } else {
    ctx.fillStyle = acento;
    ctx.fillRect(x, y + h - h * 0.03, w, h * 0.03);
  }
}

function mupi(ctx, m, x, y, w, h) {
  fondoMarca(ctx, m, x, y, w, h);
  const [fondo, letra, acento] = m.colores;
  producto(ctx, m, x + w / 2, y + h * 0.56, h * 0.42);
  marcaTexto(ctx, m, x + w / 2, y + h * 0.66, w * 0.9, h * 0.1);
  rotulo(ctx, m.lema, x + w / 2, y + h * 0.77, w * 0.92, h * 0.045, FUENTES.redonda, letra, null, false);
  // Precio en una placa.
  ctx.fillStyle = acento;
  redondeado(ctx, x + w * 0.18, y + h * 0.83, w * 0.64, h * 0.09, h * 0.02);
  ctx.fill();
  rotulo(ctx, m.precio, x + w / 2, y + h * 0.875, w * 0.58, h * 0.055, FUENTES.gruesa, claro(acento) ? '#111111' : fondo === acento ? '#ffffff' : '#ffffff', null, false);
  if (esTrago(m)) rotulo(ctx, 'Prohíbase su venta a menores de edad', x + w / 2, y + h * 0.96, w * 0.95, h * 0.022, (s) => `bold ${s}px Arial, sans-serif`, letra, null, false);
}

function afiche(ctx, m, x, y, w, h, k) {
  const [fondo, letra, acento] = m.colores;
  ctx.fillStyle = fondo;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = acento;
  ctx.fillRect(x, y, w, h * 0.06);
  marcaTexto(ctx, m, x + w / 2, y + h * 0.18, w * 0.9, h * 0.13);
  producto(ctx, m, x + w / 2, y + h * 0.7, h * 0.42);
  rotulo(ctx, m.precio, x + w / 2, y + h * 0.82, w * 0.92, h * 0.1, FUENTES.gruesa, letra, claro(fondo) ? null : '#00000055', false);
  // Papel pegado: esquinas con cinta y algo de sol y lluvia.
  ctx.fillStyle = 'rgba(235,230,210,0.75)';
  ctx.fillRect(x + 2, y + 2, w * 0.18, h * 0.05);
  ctx.fillRect(x + w - w * 0.2, y + h - h * 0.06, w * 0.18, h * 0.05);
  ctx.fillStyle = `rgba(255,255,255,${0.06 + (k % 3) * 0.05})`;
  ctx.fillRect(x, y, w, h);
}

let _atlas = null;
/** El atlas de anuncios (uno para todo el juego). */
export function atlasPublicidad() {
  if (_atlas) return _atlas;
  const c = canvas(AT, AT);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, AT, AT);
  VALLAS.forEach((id, i) => valla(ctx, MARCA[id], (i % 2) * VALLA_C[0], Math.floor(i / 2) * VALLA_C[1], ...VALLA_C));
  MUPIS.forEach((id, i) => mupi(ctx, MARCA[id], i * MUPI_C[0], Y_MUPI, ...MUPI_C));
  AFICHES.forEach((id, i) => afiche(ctx, MARCA[id], i * AFICHE_C[0], Y_AFICHE, ...AFICHE_C, i));
  const t = toTexture(c, { repeat: false });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  _atlas = t;
  return t;
}

// ------------------------------------------------------------------ sombrillas
/** Atlas de las sombrillas de los venteros: una fila por marca, gajos con el nombre. */
export const SOMBRILLA_FILA = 48;
export function sombrillaAtlas() {
  const W = 512;
  const c = canvas(W, SOMBRILLA_FILA * SOMBRILLAS.length);
  const ctx = c.getContext('2d');
  SOMBRILLAS.forEach((id, i) => {
    const m = MARCA[id];
    const [fondo, letra] = m.colores;
    const y = i * SOMBRILLA_FILA;
    const gajos = 6;
    for (let k = 0; k < gajos; k++) {
      const x = (k * W) / gajos;
      const par = k % 2 === 0;
      ctx.fillStyle = par ? fondo : letra;
      ctx.fillRect(x, y, W / gajos + 1, SOMBRILLA_FILA);
      // El nombre en los gajos de color de fondo, cerca del borde (abajo de la fila).
      if (par) rotulo(ctx, m.nombre.split(' ').pop(), x + W / gajos / 2, y + SOMBRILLA_FILA * 0.66, W / gajos - 8, SOMBRILLA_FILA * 0.42, FUENTES[m.letra] ?? FUENTES.gruesa, letra, null, false);
    }
  });
  const t = toTexture(c, { repeat: false });
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// ------------------------------------------------------------------ mapa del tótem
/**
 * Mapa del tablero: las vías del juego a 230 m alrededor, con el parque en
 * verde, la estación del Metroplús y el "usted está aquí". Se dibuja con el
 * arriba hacia donde mira quien lo lee (de frente al tablero, hacia el parque).
 */
export function mapaTotem(city, t) {
  const W = 480;
  const H = 640;
  const c = canvas(W, H);
  const ctx = c.getContext('2d');
  const AZUL = '#1e3a5c';
  ctx.fillStyle = '#f3f1ea';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = AZUL;
  ctx.fillRect(0, 0, W, 104);
  rotulo(ctx, 'Parque de Aranjuez', W / 2, 40, W - 40, 40, FUENTES.redonda, '#ffffff', null, false);
  rotulo(ctx, 'Comuna 4 · Aranjuez · Medellín', W / 2, 80, W - 60, 22, (s) => `${s}px "Segoe UI", Arial, sans-serif`, '#cfe3f5', null, false);
  // Marco del mapa.
  const mx = 20;
  const my = 120;
  const mw = W - 40;
  const mh = 400;
  ctx.fillStyle = '#e6e2d6';
  ctx.fillRect(mx, my, mw, mh);
  const R = 230;
  const esc = mw / (2 * R);
  // Arriba del mapa = hacia el parque (−z local del tótem).
  const ax = -Math.sin(t.rot);
  const az = -Math.cos(t.rot);
  const bx = az; // derecha de quien lee: arriba girado −90°
  const bz = -ax;
  const aMapa = (x, z) => {
    const dx = x - t.x;
    const dz = z - t.z;
    return [mx + mw / 2 + (dx * -bx + dz * -bz) * esc, my + mh * 0.62 - (dx * ax + dz * az) * esc];
  };
  ctx.save();
  ctx.beginPath();
  ctx.rect(mx, my, mw, mh);
  ctx.clip();
  // Manzanas (bloques) de fondo.
  ctx.fillStyle = '#d9d3c3';
  for (const b of city.blocks ?? []) {
    if (!b.ring || Math.hypot(b.cx - t.x, b.cz - t.z) > R * 1.6) continue;
    ctx.beginPath();
    b.ring.forEach(([x, z], i) => (i ? ctx.lineTo(...aMapa(x, z)) : ctx.moveTo(...aMapa(x, z))));
    ctx.fill();
  }
  // Parques.
  ctx.fillStyle = '#8cc27a';
  for (const a of city.areas ?? []) {
    if (a.kind !== 'parque' || !a.poly || Math.hypot(a.c[0] - t.x, a.c[1] - t.z) > R * 1.5) continue;
    ctx.beginPath();
    a.poly.forEach(([x, z], i) => (i ? ctx.lineTo(...aMapa(x, z)) : ctx.moveTo(...aMapa(x, z))));
    ctx.fill();
  }
  // Vías: blanco con borde gris; las principales más anchas.
  const cerca = (city.edges ?? []).filter((e) => e.active && e.pts.some(([x, z]) => Math.hypot(x - t.x, z - t.z) < R * 1.5));
  for (const pasada of [0, 1]) {
    for (const e of cerca) {
      const w = Math.max(3, e.width * esc) + (pasada ? 0 : 3);
      ctx.strokeStyle = pasada ? '#ffffff' : '#9a958a';
      ctx.lineWidth = w;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      e.pts.forEach(([x, z], i) => (i ? ctx.lineTo(...aMapa(x, z)) : ctx.moveTo(...aMapa(x, z))));
      ctx.stroke();
    }
  }
  // Nombres de las vías (uno por nombre, en el tramo más cercano).
  const nombres = new Map();
  for (const e of cerca) {
    if (!e.name || e.length < 40) continue;
    const mid = e.pts[Math.floor(e.pts.length / 2)];
    const d = Math.hypot(mid[0] - t.x, mid[1] - t.z);
    if (d < R * 0.95 && (!nombres.has(e.name) || d < nombres.get(e.name).d)) nombres.set(e.name, { e, d });
  }
  ctx.font = 'bold 13px "Segoe UI", Arial, sans-serif';
  for (const { e } of nombres.values()) {
    const [p, q] = [e.pts[0], e.pts[e.pts.length - 1]];
    const [x0, y0] = aMapa(...p);
    const [x1, y1] = aMapa(...q);
    let ang = Math.atan2(y1 - y0, x1 - x0);
    if (ang > Math.PI / 2) ang -= Math.PI;
    if (ang < -Math.PI / 2) ang += Math.PI;
    const [cx, cy] = aMapa((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.fillStyle = '#4a4a4a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(e.name.replace('Carrera', 'Cra.').replace('Calle', 'Cl.'), 0, 0);
    ctx.restore();
  }
  // Estación del Metroplús.
  for (const p of city.props ?? []) {
    if (p.type !== 'estacionMetroplus' || Math.hypot(p.x - t.x, p.z - t.z) > R) continue;
    const [sx, sy] = aMapa(p.x, p.z);
    ctx.fillStyle = '#6aa84f';
    ctx.beginPath();
    ctx.arc(sx, sy, 13, 0, Math.PI * 2);
    ctx.fill();
    rotulo(ctx, 'M', sx, sy + 1, 20, 18, FUENTES.gruesa, '#ffffff', null, false);
  }
  // Usted está aquí.
  const [ux, uy] = aMapa(t.x, t.z);
  ctx.fillStyle = '#d62828';
  ctx.beginPath();
  ctx.arc(ux, uy, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#d62828';
  redondeado(ctx, ux - 70, uy + 14, 140, 26, 6);
  ctx.fill();
  rotulo(ctx, 'Usted está aquí', ux, uy + 27, 130, 16, (s) => `bold ${s}px "Segoe UI", Arial, sans-serif`, '#ffffff', null, false);
  ctx.restore();
  ctx.strokeStyle = AZUL;
  ctx.lineWidth = 3;
  ctx.strokeRect(mx, my, mw, mh);
  // Leyenda.
  const ley = [
    ['#6aa84f', 'M', 'Metroplús Parque de Aranjuez'],
    ['#8cc27a', '', 'Parque y zonas verdes'],
    ['#d62828', '', 'Usted está aquí'],
  ];
  ley.forEach(([col, l, txt], i) => {
    const y = my + mh + 26 + i * 30;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(mx + 14, y, 10, 0, Math.PI * 2);
    ctx.fill();
    if (l) rotulo(ctx, l, mx + 14, y + 1, 14, 14, FUENTES.gruesa, '#ffffff', null, false);
    ctx.fillStyle = '#2b2b2b';
    ctx.font = '17px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, mx + 34, y);
  });
  const tex = toTexture(c, { repeat: false });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

// ------------------------------------------------------------------ caras sobre los modelos
/** Junta cuadriláteros texturizados en una geometría (posiciones, normales, uv). */
class Cuadros {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
  }

  get n() {
    return this.pos.length / 3;
  }

  /**
   * Cuadro en el mundo: centro (x, y, z), ejes `u` (derecha de quien lo mira)
   * y `v` (arriba) de largo medio ancho/alto, normal `n`, casilla `r` del atlas.
   */
  add(c, u, v, n, r) {
    const p = (su, sv) => [c[0] + u[0] * su + v[0] * sv, c[1] + u[1] * su + v[1] * sv, c[2] + u[2] * su + v[2] * sv];
    const q = [p(-1, -1), p(1, -1), p(1, 1), p(-1, -1), p(1, 1), p(-1, 1)];
    const t = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[1]], [r[2], r[3]], [r[0], r[3]]];
    for (let i = 0; i < 6; i++) {
      this.pos.push(...q[i]);
      this.nor.push(...n);
      this.uv.push(...t[i]);
    }
  }

  geometry() {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}

/** Ejes en el mundo de una cara de `CARAS_PUBLICIDAD` sobre un objeto en (x, y, z) con giro `rot`. */
function caraEnMundo(p, y0, [[bx, by, bz], w, h, mira]) {
  const c = Math.cos(p.rot ?? 0);
  const s = Math.sin(p.rot ?? 0);
  // Blender → juego: x → x, -y → +z, z → y; luego el giro en Y.
  const lx = bx;
  const lz = -by;
  const mundo = (x, z) => [x * c + z * s, -x * s + z * c];
  const [ox, oz] = mundo(lx, lz);
  const centro = [p.x + ox, y0 + bz, p.z + oz];
  // Normal local y eje "derecha" de quien mira la cara.
  const N = { '-y': [0, 1], '+y': [0, -1], '+x': [1, 0], '-x': [-1, 0] }[mira];
  const [nx, nz] = mundo(N[0], N[1]);
  // Derecha = arriba × normal… con arriba (0,1,0): (nz, 0, −nx).
  const u = [nz * (w / 2), 0, -nx * (w / 2)];
  const v = [0, h / 2, 0];
  return { centro, u, v, n: [nx, 0, nz] };
}

const sueloDe = (p) => terrainHeight(p.x, p.z) + GRID.curb;

/**
 * Construye las caras de publicidad (vallas, mupis, mapa del tótem) y los
 * afiches de los postes. Llamar después de buildModelProps (los postes ya
 * tienen su instancia para tumbarse).
 */
export function buildPublicidad(r, byType) {
  const city = r.city;
  const atlas = atlasPublicidad();
  const anuncios = new Cuadros();
  for (const p of byType.valla ?? []) {
    const i = Math.max(0, VALLAS.indexOf(p.marca));
    for (const cara of CARAS_PUBLICIDAD.valla) {
      const k = caraEnMundo(p, p.y ?? sueloDe(p), cara);
      anuncios.add(k.centro, k.u, k.v, k.n, celdaAnuncio('valla', i));
    }
  }
  for (const p of byType.busStop ?? []) {
    if (!p.abrigo) continue;
    const i = Math.max(0, MUPIS.indexOf(p.marca));
    for (const cara of CARAS_PUBLICIDAD.paradero) {
      const k = caraEnMundo(p, sueloDe(p), cara);
      anuncios.add(k.centro, k.u, k.v, k.n, celdaAnuncio('mupi', i));
    }
  }
  const mats = [];
  const gA = anuncios.geometry();
  if (gA) {
    const m = new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.55, emissive: 0xffffff, emissiveMap: atlas, emissiveIntensity: ANUNCIO_NOCHE.base });
    r.nightMaterials?.push({ m, max: ANUNCIO_NOCHE.max, base: ANUNCIO_NOCHE.base });
    const mesh = new THREE.Mesh(gA, m);
    mesh.name = 'publicidad';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    r.root.add(mesh);
    mats.push(m);
  }
  // Mapa del tótem.
  for (const t of byType.totemParque ?? []) {
    const q = new Cuadros();
    for (const cara of CARAS_PUBLICIDAD.totem) {
      const k = caraEnMundo(t, sueloDe(t), cara);
      q.add(k.centro, k.u, k.v, k.n, [0, 0, 1, 1]);
    }
    const tex = mapaTotem(city, t);
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.02 });
    r.nightMaterials?.push({ m, max: 0.35, base: 0.02 });
    const mesh = new THREE.Mesh(q.geometry(), m);
    mesh.name = 'totem-mapa';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    r.root.add(mesh);
  }
  afichesPostes(r, byType.pole ?? [], atlas);
  return mats;
}

/** ¿Este poste lleva afiche? (estable por posición). */
export function llevaAfiche(p) {
  return p.luzRot !== undefined && Math.abs(Math.floor(p.x * 3.7 + p.z * 1.3)) % AFICHE_POSTE.cada === 0;
}

/**
 * Afiches de papel pegados al poste de redes, mirando a la calzada (hacia
 * donde va el brazo de la luminaria). Fundidos en una malla que guarda sus
 * vértices: cuando el poste se tumba, su afiche cae con él.
 */
function afichesPostes(r, poles, atlas) {
  const q = new Cuadros();
  const partes = [];
  for (const p of poles) {
    if (!llevaAfiche(p)) continue;
    // El brazo va hacia −Z local del giro luzRot: esa es la cara que mira a la calle.
    const nx = -Math.sin(p.luzRot);
    const nz = -Math.cos(p.luzRot);
    const [w, h] = AFICHE_POSTE.tam;
    const c = [p.x + nx * AFICHE_POSTE.radio, terrainHeight(p.x, p.z) + GRID.curb - 0.1 + AFICHE_POSTE.alto, p.z + nz * AFICHE_POSTE.radio];
    const i = Math.abs(Math.floor(p.x * 1.7 - p.z * 2.3)) % AFICHES.length;
    const a = q.n;
    q.add(c, [nz * (w / 2), 0, -nx * (w / 2)], [0, h / 2, 0], [nx, 0, nz], celdaAnuncio('afiche', i));
    partes.push([p, a, q.n - a]);
  }
  const g = q.geometry();
  if (!g) return;
  const m = new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.8 });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'afiches-postes';
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  // Sus vértices se mueven cuando se tumba el poste (render/destructibles.js).
  mesh.userData.keepGeometry = true;
  r.root.add(mesh);
  r.pegados ??= new Map();
  for (const [p, start, count] of partes) r.pegados.set(p, [{ mesh, start, count }]);
}

// ------------------------------------------------------------------ avisos de tienda
/**
 * Panel de la marca que patrocina un aviso de tienda (el letrero de barrio
 * con la gaseosa o la cerveza al lado): fondo de la marca, su nombre y un
 * remate. Se dibuja en el atlas de avisos (render/facadeTextures.js).
 */
export function panelMarca(ctx, id, x, y, w, h) {
  const m = MARCA[id];
  if (!m) return;
  const [fondo, letra, acento] = m.colores;
  ctx.save();
  ctx.fillStyle = fondo;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = acento;
  ctx.fillRect(x, y, Math.max(3, w * 0.04), h);
  // Círculo con el nombre (como la chapa de la tapa) y el remate abajo.
  ctx.fillStyle = acento;
  ctx.beginPath();
  ctx.arc(x + w * 0.52, y + h * 0.42, Math.min(w, h) * 0.36, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = fondo;
  ctx.beginPath();
  ctx.arc(x + w * 0.52, y + h * 0.42, Math.min(w, h) * 0.31, 0, Math.PI * 2);
  ctx.fill();
  marcaTexto(ctx, m, x + w * 0.52, y + h * 0.42, w * 0.86, h * 0.3);
  rotulo(ctx, m.rubro === 'cerveza' ? 'Bien fría' : m.rubro === 'gaseosa' ? 'Bien helada' : 'Aquí la hay', x + w * 0.52, y + h * 0.86, w * 0.86, h * 0.13, FUENTES.redonda, letra, null, false);
  ctx.restore();
}
