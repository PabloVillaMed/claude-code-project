// Levantamiento de fachadas reales (src/data/levantamiento/*.json, ver
// docs/FACHADAS.md): por cada predio observado, su material, sus colores,
// los pisos que se ven y lo que hay en el primer piso. cityLayout.js lo
// engancha a los edificios del catastro por el código de lote (cbml) y
// sim/facades.js arma la fachada con esos datos en vez de sortearlos.
// Puro y determinista.

import PARQUE_ARANJUEZ from '../data/levantamiento/parque-aranjuez.json';
import CALLE_92 from '../data/levantamiento/calle-92.json';
import CALLE_92_OESTE from '../data/levantamiento/calle-92-oeste.json';
import CALLE_92_ESTE from '../data/levantamiento/calle-92-este.json';
import CALLE_92_CARABOBO from '../data/levantamiento/calle-92-carabobo.json';
import CARRERA_49 from '../data/levantamiento/carrera-49.json';
import CARRERA_52 from '../data/levantamiento/carrera-52.json';
import CARRERA_49_SUR from '../data/levantamiento/carrera-49-sur.json';
import CARRERA_52_SUR from '../data/levantamiento/carrera-52-sur.json';
import CARRERA_49_SUR_T5 from '../data/levantamiento/carrera-49-sur-t5.json';
import CARRERA_52_SUR_T5 from '../data/levantamiento/carrera-52-sur-t5.json';

export const ZONAS = [PARQUE_ARANJUEZ, CALLE_92, CALLE_92_OESTE, CALLE_92_ESTE, CALLE_92_CARABOBO, CARRERA_49, CARRERA_52, CARRERA_49_SUR, CARRERA_52_SUR, CARRERA_49_SUR_T5, CARRERA_52_SUR_T5];

/** '#RRGGBB' → [r, g, b] en 0..1 (o null). */
export function hexRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// Uso del local → [interior de sim/interiors.js, aviso genérico]. Los nombres
// reales de los negocios no se copian (ASSETS-CREDITS: nombres inventados):
// el aviso dice qué se vende, con los colores reales.
const USOS = [
  [/comidas|asadero|restaurante|cafeter/i, 'cafeteria', null],
  [/helad/i, 'heladeria', 'Heladería'],
  [/frut|mercado/i, 'fruteria', 'Frutas y Verduras'],
  [/droguer|miscel/i, 'drogueria', 'Droguería'],
  [/ropa|almac/i, 'ropa', 'Almacén'],
  [/piñat|fiesta/i, 'ferreteria', 'Piñatería · Fiestas'],
  [/minutos|celular/i, 'papeleria', 'Celulares · Minutos'],
  [/licor/i, 'tienda', 'Licorera'],
  [/casino|tragamonedas/i, 'billares', 'Casino · Tragamonedas'],
  [/distribuidora|tienda/i, 'tienda', 'Distribuidora'],
];
const NOMBRE_COMIDA = (uso) => (/asadero/i.test(uso) ? 'Asadero' : /restaurante/i.test(uso) ? 'Restaurante' : /comidas/i.test(uso) ? 'Comidas Rápidas' : 'Cafetería');

/** Interior y nombre del aviso genérico de un local del levantamiento. */
export function usoLocal(uso = '') {
  for (const [re, kind, name] of USOS) if (re.test(uso)) return { kind, name: name ?? NOMBRE_COMIDA(uso) };
  return { kind: 'tienda', name: 'Tienda' };
}

/** Clave del aviso (nombre + colores): una casilla del atlas por combinación. */
export const avisoKey = (name, bg, fg) => `${name}|${bg}|${fg}`;

const predios = new Map();
const avisos = new Map();
for (const z of ZONAS) {
  for (const f of z.fachadas) {
    for (const p of f.predios) {
      if (!p.cbml || p.confianza === 'pendiente') continue;
      predios.set(p.cbml, { ...p, zona: z.zona, fachada: f.id, normal: f.normal_calle });
      for (const o of Array.isArray(p.primer_piso) ? p.primer_piso : []) {
        if (o.tipo !== 'local') continue;
        const { kind, name } = usoLocal(o.uso);
        const bg = o.aviso?.fondo ?? '#F2F0EC';
        const fg = o.aviso?.texto ?? '#1B1B1B';
        const key = avisoKey(name, bg, fg);
        if (!avisos.has(key)) avisos.set(key, [name, kind, null, { bg, fg, key }]);
      }
    }
  }
}

/** Predios observados por código de lote del catastro. */
export const PREDIOS = predios;
/** Avisos genéricos del levantamiento: [nombre, interior, letrero chico, {bg, fg, key}]. */
export const AVISOS_LEVANTAMIENTO = [...avisos.values()];

/**
 * Atributos de edificio (cityLayout addBuilding) que manda el levantamiento:
 * estilo, color, pisos que se ven y techo. Null si el predio no está observado.
 */
export function atributosPredio(p) {
  if (!p) return null;
  const mat = p.muro?.material ?? '';
  const brick = /ladrillo/i.test(mat) && !/pintad/i.test(mat);
  const local = (Array.isArray(p.primer_piso) ? p.primer_piso : []).some((o) => o.tipo === 'local');
  const out = { style: local ? 'tienda' : brick ? 'ladrillo' : 'pintada', survey: p };
  const rgb = hexRgb(p.muro?.color);
  if (rgb) out.color = rgb;
  if (p.pisos_observados) out.floors = p.pisos_observados;
  const techo = p.techo ?? '';
  if (/dos aguas|teja/i.test(techo)) out.roof = 'dosAguas';
  else if (/terraza/i.test(techo)) out.roof = 'terraza';
  else if (/plancha/i.test(techo)) out.roof = 'plancha';
  out.tank = false;
  return out;
}
