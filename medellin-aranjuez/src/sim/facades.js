// Fachadas de las casas del barrio, casa por casa: dónde van puertas,
// ventanas, garajes y locales según el ancho y los pisos de cada casa, con
// los detalles típicos de Aranjuez y Moravia (ladrillo farol con vigas y
// columnas de concreto a la vista, zócalo enchapado, rejas, cortinas,
// balcones, la puerta aparte para subir al segundo piso, el local con
// cortina metálica). Puro y determinista: render/facadeBuilder.js solo
// convierte esta descripción en geometría.

import { makeRng } from './rng.js';
import { clamp } from './math.js';
import { INTERIOR } from './interiors.js';
import { AVISOS_LEVANTAMIENTO, avisoKey, hexRgb, usoLocal } from './levantamiento.js';

/** Estilos de casa que se dibujan con fachada modelada. */
export const MODELED_STYLES = new Set(['ladrillo', 'pintada', 'tienda', 'torre']);

export const FACADE = {
  margin: 0.45, // de la esquina al primer hueco (deja ver la columna)
  column: 0.28, // ancho de la columna de concreto en las esquinas
  band: 0.22, // alto de la viga de borde de placa entre pisos
  door: [0.95, 2.2],
  garage: [2.7, 2.4],
  shopH: 2.65,
  sillH: 0.95, // antepecho de las ventanas
  winH: 1.35,
};

// Nombres genéricos de negocios de barrio (inventados, sin marcas).
export const SHOPS = [
  ['Tienda Doña Marta', 'tienda'],
  ['Tienda Mi Barrio', 'tienda'],
  ['Minimercado La 92', 'tienda'],
  ['Miscelánea La Esquina', 'tienda'],
  ['Granero El Surtidor', 'tienda'],
  ['Panadería El Trigal', 'panaderia'],
  ['Panadería Pan de Oro', 'panaderia'],
  ['Droguería San Nicolás', 'drogueria'],
  ['Droguería La Salud', 'drogueria'],
  ['Carnicería La Mejor', 'carniceria'],
  ['Frutería La Cosecha', 'fruteria'],
  ['Legumbrería La Huerta', 'fruteria'],
  ['Peluquería Estilos', 'peluqueria'],
  ['Barbería El Parce', 'peluqueria'],
  ['Ferretería El Tornillo', 'ferreteria'],
  ['Cacharrería Todo a Mil', 'ferreteria'],
  ['Papelería El Estudiante', 'papeleria'],
  ['Fotocopias y Minutos', 'papeleria'],
  ['Heladería La Delicia', 'heladeria'],
  ['Cafetería El Tinto', 'cafeteria'],
  ['Arepas Doña Gloria', 'cafeteria'],
  ['Asadero El Fogón', 'cafeteria'],
  ['Billares El Parche', 'billares'],
  ['Remontadora La Horma', 'ferreteria'],
];

/**
 * Locales con nombre propio (reales de OpenStreetMap o típicos del barrio):
 * [nombre, interior, letrero pequeño]. Van en casas escogidas por cityLayout,
 * nunca al azar.
 */
export const LOCALES = [
  ['Mandingas La 92', 'cafeteria', 'Papas mandingas · Salchipapas'],
  ['Mandingas La 94', 'cafeteria', 'Papas mandingas · Gaseosa'],
  ['Granizados La 92', 'heladeria', 'Granizados · Capuchinos'],
  ['Las Patatas', 'cafeteria', 'Salchipapas · Comidas rápidas'],
  ['Panadería Los Marinillos', 'panaderia', 'Pandebonos · Buñuelos · Tinto'],
  ['La Varaka', 'cafeteria', 'Almuerzos · Bandeja paisa'],
  ['El Migao', 'cafeteria', 'Café · Tinto · Parva'],
  ['maspan', 'panaderia', 'Panadería y pastelería'],
  ['Empanadas Diana', 'cafeteria', 'Empanadas · Pollo asado'],
  ['Arepas de Chócolo Doña Marleny', 'cafeteria', 'Arepas de chócolo con quesito'],
  ['Cholados y Salpicón La Cancha', 'heladeria', 'Cholados · Salpicón · Obleas'],
  ['Fritanga El Paisa', 'cafeteria', 'Chicharrón · Morcilla · Chorizo'],
  ['Billares La 92', 'billares', 'Cerveza fría · Parqués'],
  ['Carnicería La 90', 'carniceria', 'Res · Cerdo · Pollo'],
  ['Tienda Doña Rosa', 'tienda', 'Víveres · Tinto · Se fía'],
  // Negocios de barrio reales de OpenStreetMap (sin cadenas ni marcas).
  ['Farmacia La 90', 'drogueria', 'Drogas · Perfumería'],
  ['Droguería Juan XXIII', 'drogueria', 'Drogas · Inyectología'],
  ['Granero La Palma', 'tienda', 'Granos · Rancho · Licores'],
  ['Tortas y Tortas', 'panaderia', 'Tortas · Postres · Café'],
  ['El Coctelazo', 'heladeria', 'Cócteles de frutas · Helados'],
  ['Supermercado La 80', 'tienda', 'Mercado · Aseo · Licores'],
  ['Mercados Vélez', 'tienda', 'Supermercado de barrio'],
  ['Tienda Casera Carabobo', 'tienda', 'Víveres · Gaseosas'],
  ['Veterinaria La 92', 'drogueria', 'Centro médico veterinario'],
  ['Efi Carnes', 'carniceria', 'Res · Cerdo · Pollo'],
  ['Spa de Uñas', 'peluqueria', 'Manicure · Pedicure'],
  // Almacenes de ropa de la 92 y de Carabobo (inventados).
  ['Almacén Moda Paisa', 'ropa', 'Camisetas · Busos · Jeans'],
  ['Boutique Estilo La 92', 'ropa', 'Moda · Gafas · Accesorios'],
  ['Remates Carabobo', 'ropa', 'Todo en promoción · Precios de fábrica'],
  ['Deportes La Cancha', 'ropa', 'Camisetas · Sudaderas · Tenis'],
  ['Gorras y Tenis La 52', 'ropa', 'Gorras planas y curvas · Tenis'],
  // Vestimenta paisa.
  ['Almacén El Arriero', 'ropa', 'Sombreros · Ponchos · Alpargatas'],
  ['Talabartería Jericó', 'ropa', 'Carrieles de cuero · Correas'],
  ['Artesanías La Silletera', 'ropa', 'Artesanías paisas · Recuerdos'],
  // La rumba de la 92 (inventados): avisos de neón (render/facadeTextures.js).
  ['Discoteca Flow 92', 'discoteca', 'Reguetón · Crossover · Viernes y sábado'],
  ['Bar Los Compadres', 'discoteca', 'Cerveza fría · Salsa vieja'],
  ['Salsoteca La Clave', 'discoteca', 'Salsa brava · Son · Pista de baile'],
  ['Discoteca Neón', 'discoteca', 'Reguetón · Dembow · Luces'],
  ['Fonda La Ruana', 'discoteca', 'Fonda paisa · Guaro · Música de cantina'],
  ['Bar El Guaro', 'discoteca', 'Guaracha · Aguardiente · Cerveza'],
  ['Salsoteca Sabor y Son', 'discoteca', 'Salsa · Son · Timba'],
  ['Discoteca Bajo Cero', 'discoteca', 'Reguetón · Dembow · Hasta las 3'],
];

/**
 * Todos los avisos pintados, en el orden del atlas de letreros. Los del
 * levantamiento (sim/levantamiento.js) traen sus colores reales: [nombre,
 * interior, letrero chico, {bg, fg, key}].
 */
export const SIGN_NAMES = [...SHOPS.map(([n, k]) => [n, k, null]), ...LOCALES, ...AVISOS_LEVANTAMIENTO];

/**
 * Toldos: los cuatro de rayas de siempre y, después, los lisos que se ven en
 * el levantamiento (lila, azul, fucsia, rojo). [color, color de la raya].
 */
export const AWNING_SCHEMES = [
  ['#c1121f', '#f8f9fa'],
  ['#1d4e89', '#f8f9fa'],
  ['#2d6a4f', '#f8f9fa'],
  ['#f4a300', '#2d6a4f'],
  ['#5b3c8c', '#5b3c8c'],
  ['#2b4f8e', '#2b4f8e'],
  ['#d9508a', '#d9508a'],
  ['#c8302e', '#c8302e'],
];

/** Toldo liso más parecido a un color del levantamiento. */
function nearestAwning(hex) {
  const c = hexRgb(hex);
  if (!c) return -1;
  let best = -1;
  let bestD = Infinity;
  AWNING_SCHEMES.forEach(([a, b], i) => {
    if (a !== b) return;
    const d = hexRgb(a).reduce((s, v, k) => s + (v - c[k]) ** 2, 0);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

// Color promedio de las texturas de ladrillo farol (para teñirlas al color real).
const BRICK_REF = [0.62, 0.36, 0.26];

/**
 * Lo que el levantamiento dice de la fachada (sim/levantamiento.js): muro,
 * vigas, zócalo o primer piso de otro color, alero, parabólica.
 */
function applySurvey(layout, S, floorH) {
  const mat = S.muro?.material ?? '';
  layout.wall = /ladrillo/i.test(mat) && !/pintad/i.test(mat) ? 'brick' : /pintad/i.test(mat) || /repello/i.test(mat) ? 'plaster' : layout.wall;
  if (layout.wall === 'brick') {
    const c = hexRgb(S.muro?.color);
    if (c) layout.brickTint = c.map((v, k) => clamp(v / BRICK_REF[k], 0.45, 1.3));
  }
  layout.frame = layout.wall === 'brick' || !!S.vigas_columnas;
  const primer = hexRgb(S.color_primer_piso?.color ?? S.muro?.primer_piso);
  const zc = hexRgb(S.zocalo?.color);
  layout.zocalo = primer ? { h: Math.min(floorH - 0.05, 2.9), kind: 'pintado', color: 0, rgb: primer } : zc ? { h: S.zocalo.alto_m ?? 1, kind: 'pintado', color: 0, rgb: zc } : null;
  layout.eave = /alero/i.test(S.techo ?? '') && !/plancha|terraza/i.test(S.techo ?? '');
  // Alero de lámina sobre el andén, a la altura del primer piso, con estructura de tubo.
  if (/alero.*(metál|lámina)|teja metálica/i.test(`${S.techo ?? ''} ${S.pisos_altos ?? ''}`)) {
    layout.aleroAnden = { v: Math.min(floorH - 0.1, FACADE.shopH + 0.35), depth: 1.6 };
    layout.eave = false;
  }
  // Alero de teja de barro (no de zinc) y, si se anotaron, los canes de madera que lo sostienen.
  if (/teja de barro|teja\b(?! metál)/i.test(S.techo ?? '') && !layout.aleroAnden) layout.eaveColor = [0.66, 0.31, 0.2];
  else if (/zinc/i.test(S.techo ?? '')) layout.eaveColor = [0.6, 0.62, 0.64];
  layout.eaveCanes = /canes|madera/i.test(S.techo ?? '');
  // Enchape cerámico en una franja (bajo el balcón): en ajedrez o liso.
  if (S.enchape) layout.enchape = { colors: (S.enchape.colores ?? []).map(hexRgb).filter(Boolean), ajedrez: /ajedrez/i.test(S.enchape.patron ?? '') };
  layout.laundry = false;
}

/**
 * Balcones del catastro en coordenadas de fachada: `u0`/`u1` vienen desde el
 * centro del frente (eje de makeFrame) y la fachada mide desde su extremo
 * izquierdo. Se recortan al frente y se juntan los que se montan.
 */
function realBalconies(list, len, floors) {
  const out = [];
  for (const r of list) {
    const u0 = clamp(len / 2 + r.u0, 0.15, len - 0.15);
    const u1 = clamp(len / 2 + r.u1, 0.15, len - 0.15);
    if (u1 - u0 < 0.9) continue;
    out.push({ u0, u1, vuelo: clamp(r.vuelo, 0.4, 1.3), pisos: Math.min(floors - 1, Math.max(1, r.pisos)) });
  }
  out.sort((a, c) => a.u0 - c.u0);
  const merged = [];
  for (const r of out) {
    const last = merged[merged.length - 1];
    if (last && r.u0 < last.u1 + 0.3) Object.assign(last, { u1: Math.max(last.u1, r.u1), vuelo: Math.max(last.vuelo, r.vuelo), pisos: Math.max(last.pisos, r.pisos) });
    else merged.push({ ...r });
  }
  return merged;
}

/** Baranda que anota el levantamiento (texto de los pisos altos): tipo y color. */
function railingOf(S) {
  const t = `${S.pisos_altos ?? ''}`;
  if (/balaustr/i.test(t)) return { tipo: 'balaustres' };
  if (/vidrio/i.test(t)) return { tipo: 'vidrio' };
  if (/madera/i.test(t)) return { tipo: 'madera', materas: /matera/i.test(t) };
  if (/antepecho|maciz/i.test(t)) return { tipo: 'macizo' };
  if (/blanc/i.test(t)) return { tipo: 'barras', color: [0.9, 0.9, 0.88] };
  if (/hierro|metálic|negr/i.test(t)) return { tipo: 'barras' };
  return null;
}

/** "enchape cerámico rojo y blanco en ajedrez" / "tableta naranja #C0562F" → {colors, ajedrez} (o null). */
function enchapeColumnas(t) {
  if (!t) return null;
  const hex = [...t.matchAll(/#[0-9a-f]{6}/gi)].map((m) => hexRgb(m[0]));
  const nombres = { rojo: [0.75, 0.14, 0.13], blanco: [0.94, 0.93, 0.9], naranja: [0.75, 0.34, 0.18], verde: [0.2, 0.45, 0.3], azul: [0.2, 0.32, 0.6], negro: [0.1, 0.1, 0.1] };
  const colors = hex.length ? hex : Object.entries(nombres).filter(([n]) => new RegExp(n, 'i').test(t)).map(([, c]) => c);
  if (!colors.length) return null;
  return { colors, ajedrez: /ajedrez/i.test(t) };
}

/** Primer piso del levantamiento, de izquierda a derecha visto desde la calle. */
function surveyGround(S, usable, rng) {
  const items = [...S.primer_piso];
  // Si no cabe todo, ceden primero los garajes (el local se queda).
  const need = () => items.reduce((s, it) => s + (it.tipo === 'local' ? 2.4 + 0.45 : it.tipo === 'garaje' ? (it.cantidad ?? 1) * (FACADE.garage[0] + 0.25) : it.tipo === 'puerta' ? FACADE.door[0] + 0.45 : 0), 0);
  for (let k = items.length - 1; k >= 0 && need() > usable; k--) {
    const it = items[k];
    if (it.tipo !== 'garaje') continue;
    if ((it.cantidad ?? 1) > 1) items[k] = { ...it, cantidad: it.cantidad - 1 };
    else items.splice(k, 1);
    k = Math.min(k + 1, items.length);
  }
  const fixedW = { garaje: FACADE.garage[0] - 0.2, puerta: FACADE.door[0], ventana: 1.3 };
  let fixed = 0;
  let n = 0;
  let shops = 0;
  for (const it of items) {
    if (it.tipo === 'local') {
      shops++;
      n++;
    } else if (fixedW[it.tipo]) {
      const k = it.tipo === 'garaje' ? (it.cantidad ?? 1) : 1;
      fixed += fixedW[it.tipo] * k;
      n += k;
    }
  }
  const shopW = shops ? clamp((usable - fixed - 0.45 * Math.max(0, n - 1)) / shops, 2.2, 6) : 0;
  const out = [];
  for (const it of items) {
    if (it.tipo === 'local') {
      const { kind, name } = usoLocal(it.uso);
      const key = avisoKey(name, it.aviso?.fondo ?? '#F2F0EC', it.aviso?.texto ?? '#1B1B1B');
      const cortina = it.cortina ?? '';
      out.push({
        kind: 'shop',
        w: shopW,
        h: FACADE.shopH,
        name,
        interior: kind,
        sign: SIGN_NAMES.findIndex((e) => e[3]?.key === key),
        awning: it.toldo ? nearestAwning(it.toldo.color) : -1,
        shutter: /plegable|acorde/i.test(cortina) ? 0.05 : /enrollable/i.test(cortina) ? 0.14 : /puertas/i.test(cortina) ? 0.3 : rng.range(0.08, 0.3),
        shutterColor: /blanc/i.test(cortina) ? 1 : /verde/i.test(cortina) ? 2 : /negr/i.test(cortina) ? 0 : 4,
        // Cortinas de colores que no están en METAL_COLORS (roja, azul o un hex).
        shutterRgb: hexRgb(/#[0-9a-f]{6}/i.exec(cortina)?.[0]) ?? (/roj/i.test(cortina) ? [0.72, 0.13, 0.12] : /azul/i.test(cortina) ? [0.24, 0.52, 0.7] : null),
        // Reja plegable de acordeón: recogida a lado y lado de la vitrina.
        reja: /plegable|acorde/i.test(cortina) ? { color: /blanc/i.test(cortina) ? [0.88, 0.88, 0.86] : [0.45, 0.47, 0.5] } : null,
        counter: false,
        // Columnas del local enchapadas (en ajedrez o de tableta de un color).
        columnas: enchapeColumnas(it.columnas),
      });
    } else if (it.tipo === 'garaje') {
      for (let k = 0; k < (it.cantidad ?? 1); k++) out.push({ kind: 'garage', w: fixedW.garaje, h: FACADE.garage[1], rgb: hexRgb(it.color) });
    } else if (it.tipo === 'puerta') {
      out.push({ kind: 'door', w: FACADE.door[0], h: FACADE.door[1], rgb: hexRgb(it.color) });
    } else if (it.tipo === 'ventana') {
      out.push({ kind: 'window', w: fixedW.ventana, h: 1.2, grille: it.reja ? (/blanc/i.test(it.reja) ? 1 : 0) : -1 });
    }
  }
  // Toda casa tiene por dónde entrar: si no se anotó la puerta, va una junto a lo demás.
  if (!out.some((o) => o.kind !== 'window')) out.push({ kind: 'door', w: FACADE.door[0], h: FACADE.door[1] });
  return out;
}

/** Color de la carpintería de aluminio: natural, bronce, blanco, negro. */
export const FRAME_COLORS = [
  [0.72, 0.74, 0.76],
  [0.34, 0.25, 0.17],
  [0.9, 0.9, 0.88],
  [0.12, 0.12, 0.13],
];
/** Color de rejas y puertas metálicas: negro, blanco, verde, café, gris. */
export const METAL_COLORS = [
  [0.1, 0.1, 0.1],
  [0.9, 0.9, 0.88],
  [0.16, 0.36, 0.22],
  [0.32, 0.2, 0.12],
  [0.45, 0.47, 0.5],
];
/** Zócalos pintados (la franja de abajo de otro color). */
export const ZOCALO_COLORS = [
  [0.18, 0.3, 0.62],
  [0.62, 0.14, 0.12],
  [0.18, 0.42, 0.28],
  [0.35, 0.33, 0.31],
  [0.95, 0.95, 0.93],
  [0.55, 0.38, 0.22],
];
/** Cortinas de las ventanas. */
export const CURTAIN_COLORS = [
  [0.93, 0.88, 0.76],
  [0.76, 0.3, 0.27],
  [0.42, 0.55, 0.69],
  [0.89, 0.76, 0.35],
  [0.96, 0.95, 0.92],
  [0.54, 0.44, 0.62],
  [0.38, 0.6, 0.45],
];

/**
 * Marco de una cara del edificio: origen en su extremo izquierdo visto desde
 * afuera, dirección `r` a lo largo de la fachada y normal hacia la calle.
 */
export function faceFrame(b, side) {
  const f = b.frame;
  if (f) {
    // Rectángulo orientado: 'S' = frente (hacia la calle), 'N' = fondo,
    // 'W' / 'E' = costados izquierdo / derecho vistos desde la calle.
    const { x, z, nx, nz, ux, uz, hu, hv } = f;
    switch (side) {
      case 'S':
        return { x0: x - ux * hu + nx * hv, z0: z - uz * hu + nz * hv, nx, nz, rx: ux, rz: uz, len: 2 * hu };
      case 'N':
        return { x0: x + ux * hu - nx * hv, z0: z + uz * hu - nz * hv, nx: -nx, nz: -nz, rx: -ux, rz: -uz, len: 2 * hu };
      case 'W':
        return { x0: x - ux * hu - nx * hv, z0: z - uz * hu - nz * hv, nx: -ux, nz: -uz, rx: nx, rz: nz, len: 2 * hv };
      default:
        return { x0: x + ux * hu + nx * hv, z0: z + uz * hu + nz * hv, nx: ux, nz: uz, rx: -nx, rz: -nz, len: 2 * hv };
    }
  }
  const w = b.maxX - b.minX;
  const d = b.maxZ - b.minZ;
  switch (side) {
    case 'N':
      return { x0: b.maxX, z0: b.minZ, nx: 0, nz: -1, rx: -1, rz: 0, len: w };
    case 'S':
      return { x0: b.minX, z0: b.maxZ, nx: 0, nz: 1, rx: 1, rz: 0, len: w };
    case 'W':
      return { x0: b.minX, z0: b.minZ, nx: -1, nz: 0, rx: 0, rz: 1, len: d };
    default:
      return { x0: b.maxX, z0: b.maxZ, nx: 1, nz: 0, rx: 0, rz: -1, len: d };
  }
}

/** Punto del mundo en la fachada: u a lo largo, v de altura, off hacia la calle. */
export function facadePoint(f, u, off = 0) {
  return { x: f.x0 + f.rx * u + f.nx * off, z: f.z0 + f.rz * u + f.nz * off };
}

function pickWall(b, rng) {
  if (b.style === 'torre') return 'tower';
  if (b.style === 'ladrillo') return 'brick';
  const r = rng.next();
  if (b.informal) return r < 0.5 ? 'brick' : r < 0.82 ? 'paintedBrick' : 'peeling';
  if (b.style === 'tienda' && r < 0.35) return 'brick';
  return r < 0.55 ? 'plaster' : r < 0.82 ? 'paintedBrick' : 'peeling';
}

function windowAttrs(rng, ground, informal, frame) {
  return {
    grille: rng.chance(ground ? 0.75 : informal ? 0.5 : 0.35) ? rng.int(0, 3) : -1,
    curtain: rng.chance(0.6) ? { color: rng.int(0, CURTAIN_COLORS.length - 1), left: rng.chance(0.5), frac: rng.range(0.25, 0.55) } : null,
    lit: rng.chance(0.42),
    cool: rng.chance(0.3), // luz fría (televisor, LED)
    frame,
    sill: true,
  };
}

/**
 * Distribución de la fachada principal (la que da a la calle) de un edificio.
 * Devuelve null si el estilo no se modela.
 */
export function facadeLayout(b, idx) {
  // Las casas del fondo de manzana no dan a la calle: caja de ladrillo simple.
  if (!MODELED_STYLES.has(b.style) || b.interior) return null;
  // `fi`: el índice que tenía antes de que un local tumbara vecinos (cityLayout.js quitarEdificios).
  const rng = makeRng(0x51ed + (b.fi ?? idx) * 7919);
  // Local al que se entra (sim/interiors.js): puerta doble centrada y sin
  // ventanas en el segundo piso (el salón es de doble altura y ahí va el aviso grande).
  // (Los comercios a los que se entra, access 'local', conservan la fachada de
  // su tienda: el vano de la vitrina es la puerta; ver más abajo.)
  const access = !!b.local?.access && b.local.access !== 'local';
  const side = b.front ?? 'S';
  const f = faceFrame(b, side);
  const len = f.len;
  const floors = Math.max(1, b.floors);
  const H = b.topY - b.groundY;
  const floorH = H / floors;
  const tower = b.style === 'torre';
  const informal = !!b.informal;
  const wall = pickWall(b, rng);
  const layout = {
    side,
    face: f,
    floors,
    floorH,
    height: H,
    wall,
    variant: rng.int(0, 2),
    frame: !tower && (wall === 'brick' || rng.chance(0.55)), // vigas y columnas a la vista
    // Zócalo: enchape de gres o granito, o pintado de otro color (dos tonos).
    zocalo: !tower && rng.chance(wall === 'brick' ? 0.25 : informal ? 0.35 : 0.6) ? { h: rng.range(0.9, 1.3), kind: rng.pick(wall === 'brick' ? ['gres', 'granito', 'pintado'] : ['gres', 'granito', 'pintado', 'pintado']), color: rng.int(0, ZOCALO_COLORS.length - 1) } : null,
    frameColor: tower ? 3 : rng.int(0, FRAME_COLORS.length - 1),
    metalColor: rng.int(0, METAL_COLORS.length - 1),
    grilleDesign: rng.int(0, 3),
    openings: [],
    balconies: [],
    shop: null,
    meter: null,
    gas: null, // tubería amarilla del gas: altura del tramo horizontal
    dish: null, // antena parabólica
    eave: !tower && rng.chance(informal ? 0.45 : 0.15), // alero de teja de zinc
    laundry: rng.chance(informal ? 0.6 : 0.35), // ropa colgada en el balcón
  };
  // Predio del levantamiento (sim/levantamiento.js): sus datos mandan sobre el azar.
  const S = b.survey ?? null;
  if (S) applySurvey(layout, S, floorH);
  const M = FACADE.margin;
  const usable = len - 2 * M;
  if (usable < 1.2) return layout;

  // ---- pisos altos: ventanas alineadas verticalmente (misma retícula)
  const winW = tower ? rng.range(1.6, 2.0) : informal ? rng.range(0.9, 1.3) : rng.range(1.1, 1.7);
  const gap = tower ? 0.8 : 0.9;
  const n = clamp(Math.floor((usable + gap) / (winW + gap)), 1, tower ? 6 : 4);
  const slots = [];
  for (let i = 0; i < n; i++) {
    const c = M + (usable * (i + 0.5)) / n;
    slots.push([c - winW / 2, c + winW / 2]);
  }
  const balcony = !!b.balcony && floors >= 2 && !tower;
  const bw = Math.min(4.2, len * 0.6);
  const bc = len / 2;
  const doorW = Math.min(2.0, bw - 0.6);
  // Balcones del catastro (cityLayout placeCatastro: b.balcones): tramo real a
  // lo largo del frente (desde el centro), vuelo y cuántos pisos los tienen.
  const reales = balcony && b.balcones?.length ? realBalconies(b.balcones, len, floors) : null;
  const baranda = S ? railingOf(S) : null;
  for (let fl = 1; fl < floors; fl++) {
    if (access && fl === 1) continue;
    const base = fl * floorH;
    // Moravia: en algunos pisos las ventanas no quedan alineadas.
    const jitter = informal && rng.chance(0.4) ? rng.range(-0.4, 0.4) : 0;
    // Sobre un local, el segundo piso deja libre el aviso del negocio (salvo que el balcón sea real).
    const balc = !reales && balcony && !(b.style === 'tienda' && fl === 1);
    // Tramos [u0, u1] de las puertas de balcón de este piso (las ventanas no se montan encima).
    const puertas = [];
    if (balc) {
      layout.balconies.push({ floor: fl, u0: bc - bw / 2, u1: bc + bw / 2, v: base, rail: baranda?.tipo, railColor: baranda?.color, materas: !!baranda?.materas });
      layout.openings.push({ kind: 'balconyDoor', floor: fl, u0: bc - doorW / 2, u1: bc + doorW / 2, v0: base + 0.02, v1: base + 2.3, ...windowAttrs(rng, false, informal, layout.frameColor), grille: -1 });
      puertas.push([bc - doorW / 2, bc + doorW / 2]);
    }
    for (const r of reales ?? []) {
      if (fl > r.pisos) continue;
      layout.balconies.push({ floor: fl, u0: r.u0, u1: r.u1, v: base, depth: r.vuelo, rail: baranda?.tipo, railColor: baranda?.color, materas: !!baranda?.materas });
      const c = (r.u0 + r.u1) / 2;
      const dw = Math.min(1.8, Math.max(0.7, r.u1 - r.u0 - 0.4));
      layout.openings.push({ kind: 'balconyDoor', floor: fl, u0: c - dw / 2, u1: c + dw / 2, v0: base + 0.02, v1: base + 2.3, ...windowAttrs(rng, false, informal, layout.frameColor), grille: -1 });
      puertas.push([c - dw / 2, c + dw / 2]);
    }
    for (const [a0, a1] of slots) {
      let u0 = a0 + jitter;
      let u1 = a1 + jitter;
      if (u0 < M * 0.6 || u1 > len - M * 0.6) {
        u0 = a0;
        u1 = a1;
      }
      if (puertas.some(([p0, p1]) => u1 > p0 - 0.3 && u0 < p1 + 0.3)) continue; // la puerta del balcón ocupa ese sitio
      const v0 = base + (tower ? 0.8 : FACADE.sillH);
      layout.openings.push({ kind: 'window', floor: fl, u0, u1, v0, v1: v0 + (tower ? 1.5 : FACADE.winH), ...windowAttrs(rng, false, informal, layout.frameColor) });
    }
  }

  // ---- primer piso
  const ground = [];
  const upstairsDoor = floors >= 2 && !tower && rng.chance(0.55); // puerta aparte para subir
  if (S && Array.isArray(S.primer_piso) && !access && !b.local) {
    ground.push(...surveyGround(S, usable, rng));
  } else if (access) {
    const [name, kind] = [b.local.name, b.local.kind];
    ground.push({ kind: 'shop', w: INTERIOR.PUERTA_ANCHO, h: INTERIOR.PUERTA_ALTO, name, interior: kind, awning: -1, shutter: 1, shutterColor: rng.int(0, 4), counter: false, access: b.local.access, id: b.local.id });
  } else if (b.style === 'tienda') {
    const doorSpace = upstairsDoor ? FACADE.door[0] + 0.4 : 0;
    const sw = clamp(usable - doorSpace, 2.2, 5.2);
    const pickShop = SHOPS[rng.int(0, SHOPS.length - 1)];
    const [name, kind] = b.local ? [b.local.name, b.local.kind] : pickShop;
    ground.push({ kind: 'shop', w: sw, h: FACADE.shopH, name, interior: kind, awning: rng.chance(0.55) ? rng.int(0, 3) : -1, shutter: rng.range(0.08, 0.3), shutterColor: rng.int(0, 4), counter: rng.chance(0.7) });
    // Comercio al que se entra (sim/interiors.js armarLocal): el vano queda
    // libre (el interior, la cortina por horario y el cuarto de lejos los pone
    // render/localInteriors.js). Mismo azar gastado: la fachada no cambia.
    if (b.local?.access === 'local') Object.assign(ground[ground.length - 1], { access: 'local', id: b.local.id });
    // Las discotecas no llevan toldo (tapaba el aviso de neón); el azar se gasta igual.
    if (kind === 'discoteca') ground[ground.length - 1].awning = -1;
    if (upstairsDoor) ground.push({ kind: 'door', w: FACADE.door[0], h: FACADE.door[1] });
  } else if (tower) {
    ground.push({ kind: 'door', w: 1.8, h: 2.4, glass: true });
    for (let k = 0; k < 2; k++) ground.push({ kind: 'window', w: winW, h: 1.5 });
  } else {
    // noGarage (buildingBases.js): el garaje quedaría alto sobre el andén de la loma.
    const garage = usable >= 5.6 && rng.chance(informal ? 0.12 : 0.35) && !b.noGarage;
    if (garage) ground.push({ kind: 'garage', w: Math.min(FACADE.garage[0], usable - 1.6), h: FACADE.garage[1] });
    ground.push({ kind: 'door', w: FACADE.door[0], h: FACADE.door[1] });
    if (upstairsDoor) ground.push({ kind: 'door', w: 0.85, h: FACADE.door[1] });
    // Ventana de la sala en lo que sobre.
    for (let k = 0; k < 2; k++) ground.push({ kind: 'window', w: informal ? rng.range(0.9, 1.2) : rng.range(1.1, 1.6), h: 1.2 });
  }
  // Acomodar de izquierda a derecha (orden al azar para variar), quitando
  // ventanas si no caben.
  if (!S && rng.chance(0.5)) ground.reverse();
  const minGap = 0.45;
  while (ground.length > 1 && ground.reduce((s, o) => s + o.w, 0) + minGap * (ground.length - 1) > usable) {
    const iWin = ground.map((o) => o.kind).lastIndexOf('window');
    if (iWin < 0) break;
    ground.splice(iWin, 1);
  }
  const total = ground.reduce((s, o) => s + o.w, 0);
  const free = Math.max(0, usable - total);
  const gapG = ground.length > 1 ? Math.max(minGap, free / (ground.length + 1)) : 0;
  let u = M + (ground.length > 1 ? Math.max(0, (usable - total - gapG * (ground.length - 1)) / 2) : (usable - total) / 2);
  for (const o of ground) {
    const u0 = u;
    const u1 = Math.min(len - M * 0.5, u + o.w);
    u = u1 + gapG;
    if (u1 - u0 < 0.6) continue;
    if (o.kind === 'window') {
      layout.openings.push({ kind: 'window', floor: 0, u0, u1, v0: 1.0, v1: 1.0 + o.h, ...windowAttrs(rng, true, informal, layout.frameColor), ...(o.grille !== undefined ? { grille: o.grille } : {}) });
    } else if (o.kind === 'shop') {
      layout.openings.push({ kind: 'shop', floor: 0, u0, u1, v0: 0, v1: o.h, lit: true });
      // depth: fondo del cuarto que se ve por la vitrina (en la loma se acorta, ver buildingBases.js).
      layout.shop = { ...o, u0, u1, depth: b.shopDepth ?? 3.2 };
    } else {
      layout.openings.push({ kind: o.kind, floor: 0, u0, u1, v0: 0, v1: o.h, design: rng.int(0, 5), color: rng.int(0, METAL_COLORS.length - 1), glass: !!o.glass, ...(o.rgb ? { rgb: o.rgb } : {}) });
    }
  }
  // Balcón real del segundo piso sobre el local: el aviso se cuelga del frente del balcón.
  if (layout.shop) {
    const sh = layout.shop;
    const bal = layout.balconies.find((q) => q.floor === 1 && q.u1 > sh.u0 - 0.25 && q.u0 < sh.u1 + 0.25);
    if (bal) sh.signOnBalcony = { u0: bal.u0, u1: bal.u1, depth: bal.depth ?? 0.95 };
  }
  // Contador de energía junto a la primera puerta.
  const door = layout.openings.find((o) => o.floor === 0 && (o.kind === 'door' || o.kind === 'shop'));
  if (door && !tower) {
    // A un lado de la puerta, donde no haya otro hueco.
    for (const mu of [door.u1 + 0.35, door.u0 - 0.35]) {
      if (mu < M * 0.8 || mu > len - M * 0.8) continue;
      if (layout.openings.some((o) => o.floor === 0 && mu > o.u0 - 0.25 && mu < o.u1 + 0.25)) continue;
      layout.meter = { u: mu, v: 1.55 };
      break;
    }
  }
  // Tubería del gas: sube del andén al contador y corre a lo largo de la fachada.
  if (layout.meter && rng.chance(0.6)) layout.gas = { v: rng.range(2.45, 2.7), u: layout.meter.u + 0.25 };
  // Parabólica (roja o gris) en el último piso, cerca de una esquina.
  if (S ? /parab/i.test(S.techo ?? '') : !tower && floors >= 2 && rng.chance(informal ? 0.35 : 0.2)) {
    const left = rng.chance(0.5);
    layout.dish = { u: left ? 0.65 : len - 0.65, v: (floors - 1) * floorH + 2.3, red: rng.chance(0.6) };
  }
  layout.laterales = lateralesDe(b, idx, layout);
  return layout;
}

/**
 * Costados que dan a la calle (casas de esquina del catastro: b.lateral, ver
 * cityLayout placeCatastro): ventanas en cada piso, alineadas en retícula,
 * con reja en el primero. Usa su propio azar para no mover el de la fachada
 * principal. Null si no hay.
 */
function lateralesDe(b, idx, layout) {
  if (!b.lateral?.length || layout.wall === 'tower') return null;
  const rng = makeRng(0x1a7e + (b.fi ?? idx) * 7919);
  const out = [];
  for (const side of b.lateral) {
    const face = faceFrame(b, side);
    const usable = face.len - 2 * FACADE.margin;
    if (usable < 1.6) continue;
    const winW = b.informal ? rng.range(0.9, 1.2) : rng.range(1.0, 1.4);
    const n = clamp(Math.floor((usable + 1.6) / (winW + 1.6)), 1, 6);
    const openings = [];
    for (let fl = 0; fl < layout.floors; fl++) {
      const v0 = fl === 0 ? 1.0 : fl * layout.floorH + FACADE.sillH;
      for (let i = 0; i < n; i++) {
        // En el primer piso, una de cada dos (el resto es muro de la cocina o del garaje).
        if (fl === 0 && i % 2 === 1) continue;
        const c = FACADE.margin + (usable * (i + 0.5)) / n;
        openings.push({ kind: 'window', floor: fl, u0: c - winW / 2, u1: c + winW / 2, v0, v1: v0 + (fl === 0 ? 1.2 : FACADE.winH), ...windowAttrs(rng, fl === 0, !!b.informal, layout.frameColor) });
      }
    }
    out.push({ side, face, openings });
  }
  return out.length ? out : null;
}
