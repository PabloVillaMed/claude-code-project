// Edificios reales del catastro de Medellín (Subsecretaría de Catastro, capa
// «Construcción», CC BY-SA 4.0): huella de cada nivel de construcción con su
// número de pisos, su tipo (normal, edificio, torre, balcón…) y el código del
// lote (cbml). OpenStreetMap trae pocas huellas en Aranjuez y casi ninguna con
// pisos; el catastro tiene todas.
//
//  1. Descarga (con caché en .cache/mapa/catastro.json) los polígonos de la
//     región del mapa (scripts/mapa/region.mjs) del servicio ArcGIS público.
//  2. Ajusta cada polígono a rectángulos orientados (el de área mínima o, en
//     huellas en L o en U, hasta cuatro), los mete dentro del paramento de su
//     manzana (src/data/mapa.json), los voltea hacia la calle y marca los del
//     fondo del lote.
//  3. Los balcones (tipo B) no son edificios: se cuelgan del frente de la
//     construcción del mismo lote (tramo, vuelo y pisos).
// Salida: src/data/catastro.json, aparte de mapa.json (otra licencia:
// CC BY-SA 4.0), solo con los lotes de las zonas de
// src/data/levantamiento/zonas.json (lo que usa el juego); el mapa completo
// queda en .cache/mapa/catastro-todo.json. Reproducible: mismo caché → mismo archivo.
// Uso: node scripts/mapa/catastro.mjs  (descarga lo que falte y construye)

import fs from 'node:fs';
import path from 'node:path';
import { REGION, project } from './region.mjs';
import { distToPolyEdge, pointInPoly, polyArea, polyBounds, polyCentroid } from '../../src/sim/geom2d.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '../..');
const CACHE = path.join(ROOT, '.cache/mapa');
const RAW = path.join(CACHE, 'catastro.json');
const OUT = path.join(ROOT, 'src/data/catastro.json');
// Zonas que ya usan el catastro en el juego (las mismas de cityLayout.js): al
// juego solo va lo de esas zonas; el mapa completo queda en .cache para medir.
const ZONAS = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/levantamiento/zonas.json'), 'utf8'));
const enZona = (x, z) => ZONAS.some((q) => x >= q.minX - 30 && x <= q.maxX + 30 && z >= q.minZ - 30 && z <= q.maxZ + 30);
const SERVICE = 'https://www.medellin.gov.co/servidormapas/rest/services/mapas_nacionales/VC_Catastro/MapServer/2/query';
const FIELDS = ['objectid', 'cbml', 'numero_pisos', 'numero_sotanos', 'numero_semisotanos', 'numero_mezanines', 'tipo_construccion', 'numero_edificacion'];
const MARGIN = 0.0008; // ~90 m: las casas del borde del mapa

// ------------------------------------------------------------------ descarga
async function download() {
  if (fs.existsSync(RAW) && fs.statSync(RAW).size > 1e6) return JSON.parse(fs.readFileSync(RAW, 'utf8'));
  fs.mkdirSync(CACHE, { recursive: true });
  const env = [REGION.west - MARGIN, REGION.south - MARGIN, REGION.east + MARGIN, REGION.north + MARGIN].join(',');
  const feats = [];
  let last = -1;
  for (;;) {
    const q = new URLSearchParams({
      f: 'json',
      where: `objectid > ${last}`,
      orderByFields: 'objectid',
      resultRecordCount: '2000',
      geometryType: 'esriGeometryEnvelope',
      geometry: env,
      inSR: '4326',
      outSR: '4326',
      spatialRel: 'esriSpatialRelIntersects',
      outFields: FIELDS.join(','),
      geometryPrecision: '7',
      returnGeometry: 'true',
    });
    let j = null;
    for (let intento = 0; intento < 6 && !j; intento++) {
      try {
        // El servidor rechaza agentes desconocidos: nombre de navegador genérico.
        const r = await fetch(`${SERVICE}?${q}`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        const t = await r.json();
        if (t.error) throw new Error(JSON.stringify(t.error));
        j = t;
      } catch (e) {
        console.log('  reintento:', e.message);
        await new Promise((res) => setTimeout(res, 3000 * (intento + 1)));
      }
    }
    if (!j) throw new Error('No se pudo descargar el catastro');
    if (!j.features.length) break;
    for (const f of j.features) feats.push({ a: f.attributes, g: f.geometry?.rings ?? [] });
    last = j.features[j.features.length - 1].attributes.objectid;
    process.stdout.write(`\rcatastro: ${feats.length} polígonos`);
    if (!j.exceededTransferLimit && j.features.length < 2000) break;
  }
  console.log('');
  const data = { fecha: new Date().toISOString().slice(0, 10), fuente: SERVICE, feats };
  fs.writeFileSync(RAW, JSON.stringify(data));
  return data;
}

// ------------------------------------------------------------------ rectángulos
/** Rectángulo orientado de área mínima (en el eje de alguna arista). */
function minRect(poly) {
  let best = null;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[(i + 1) % n];
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 0.3) continue;
    const ux = (bx - ax) / l;
    const uz = (bz - az) / l;
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const [x, z] of poly) {
      const u = x * ux + z * uz;
      const v = -x * uz + z * ux;
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
    }
    const a = (u1 - u0) * (v1 - v0);
    if (!best || a < best.area) best = { area: a, ux, uz, u0, u1, v0, v1 };
  }
  return best;
}

/** Huella en L o en U: hasta cuatro rectángulos (celdas de 0.5 m), el más grande primero. */
function decompose(poly, R0, polyA) {
  const S = 0.5;
  const nu = Math.max(1, Math.ceil((R0.u1 - R0.u0) / S));
  const nv = Math.max(1, Math.ceil((R0.v1 - R0.v0) / S));
  const grid = new Uint8Array(nu * nv);
  let total = 0;
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const u = R0.u0 + (i + 0.5) * S;
      const v = R0.v0 + (j + 0.5) * S;
      if (pointInPoly(u * R0.ux - v * R0.uz, u * R0.uz + v * R0.ux, poly)) {
        grid[j * nu + i] = 1;
        total++;
      }
    }
  }
  const rects = [];
  let covered = 0;
  const h = new Int32Array(nu);
  for (let k = 0; k < 4 && covered < total * 0.9; k++) {
    h.fill(0);
    let best = null;
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) h[i] = grid[j * nu + i] ? h[i] + 1 : 0;
      const st = [];
      for (let i = 0; i <= nu; i++) {
        const hi = i < nu ? h[i] : 0;
        let start = i;
        while (st.length && st[st.length - 1][1] >= hi) {
          const [s0, hh] = st.pop();
          const a = hh * (i - s0);
          if (hh > 0 && (!best || a > best.a)) best = { a, i0: s0, i1: i, j0: j - hh + 1, j1: j + 1 };
          start = s0;
        }
        st.push([start, hi]);
      }
    }
    if (!best) break;
    const w = (best.i1 - best.i0) * S;
    const d = (best.j1 - best.j0) * S;
    if (best.a * S * S < Math.max(6, polyA * 0.1) || Math.min(w, d) < 2.2) break;
    for (let j = best.j0; j < best.j1; j++) for (let i = best.i0; i < best.i1; i++) grid[j * nu + i] = 0;
    covered += best.a;
    rects.push({ ux: R0.ux, uz: R0.uz, u0: R0.u0 + best.i0 * S, u1: R0.u0 + best.i1 * S, v0: R0.v0 + best.j0 * S, v1: R0.v0 + best.j1 * S });
  }
  return rects;
}

/** Distancia con signo al borde del lote (positiva adentro). */
const inside = (lot, x, z) => (pointInPoly(x, z, lot) ? 1 : -1) * distToPolyEdge(x, z, lot);

/**
 * Mete el rectángulo dentro del paramento del lote, lo voltea hacia la calle
 * y, si quedó a menos de 1.8 m del paramento, lo lleva hasta él.
 * Devuelve [x, z, nx, nz, hu, hv, interior] o null.
 */
function fitRect(lot, r) {
  let { u0, u1, v0, v1 } = r;
  const { ux, uz } = r;
  const W = (u, v) => [u * ux - v * uz, u * uz + v * ux];
  const dAt = (u, v) => inside(lot, ...W(u, v));
  const sides = [
    ['u', -1],
    ['u', 1],
    ['v', -1],
    ['v', 1],
  ];
  const samples = (side, out = 0) => {
    const [ax, sg] = side;
    const pts = [];
    if (ax === 'u') {
      const u = (sg > 0 ? u1 : u0) + sg * out;
      const n = Math.max(1, Math.ceil((v1 - v0 - 0.2) / 0.5));
      for (let k = 0; k <= n; k++) pts.push([u, v0 + 0.1 + ((v1 - v0 - 0.2) * k) / n]);
    } else {
      const v = (sg > 0 ? v1 : v0) + sg * out;
      const n = Math.max(1, Math.ceil((u1 - u0 - 0.2) / 0.5));
      for (let k = 0; k <= n; k++) pts.push([u0 + 0.1 + ((u1 - u0 - 0.2) * k) / n, v]);
    }
    return pts;
  };
  const move = (side, d) => {
    const [ax, sg] = side;
    if (ax === 'u') {
      if (sg > 0) u1 += d;
      else u0 -= d;
    } else if (sg > 0) v1 += d;
    else v0 -= d;
  };
  // Recortar lo que se sale del paramento (andén o calle del juego).
  for (let it = 0; it < 200; it++) {
    if (u1 - u0 < 2.2 || v1 - v0 < 2.2) return null;
    let worst = null;
    for (const s of sides) {
      const pts = samples(s);
      const bad = pts.filter(([u, v]) => dAt(u, v) < -0.05).length / pts.length;
      if (bad > 0 && (!worst || bad > worst.bad)) worst = { s, bad };
    }
    if (!worst) break;
    move(worst.s, -0.25);
  }
  if (u1 - u0 < 2.2 || v1 - v0 < 2.2) return null;
  // Frente: el lado más cercano al paramento.
  let front = null;
  for (const s of sides) {
    const pts = samples(s, 0.3);
    const mean = pts.reduce((acc, [u, v]) => acc + Math.abs(dAt(u, v)), 0) / pts.length;
    if (!front || mean < front.mean) front = { s, mean };
  }
  const interior = front.mean > 5 ? 1 : 0;
  if (!interior) {
    const pts = samples(front.s);
    const gap = Math.min(...pts.map(([u, v]) => dAt(u, v))) - 0.02;
    if (gap > 0.05 && gap < 1.8) {
      move(front.s, gap);
      if (samples(front.s).some(([u, v]) => dAt(u, v) < -0.05)) move(front.s, -gap);
    }
  }
  const [ax, sg] = front.s;
  // Entre 5 y 9 m del paramento: puede ser una casa de frente detrás de un
  // andén ancho o de un separador que el juego no tiene (la Calle 92). Se
  // anota cuánto habría que trasladarla (sin estirarla) para llegar al
  // paramento; adelantar() decide si no hay otra construcción delante.
  let adelante = null;
  if (interior && front.mean <= 9) {
    const gap = Math.min(...samples(front.s).map(([u, v]) => dAt(u, v))) - 0.02;
    const opp = [ax, -sg];
    move(front.s, gap);
    move(opp, -gap);
    if (gap > 0.05 && !sides.some((s) => samples(s).some(([u, v]) => dAt(u, v) < -0.05))) adelante = W(ax === 'u' ? sg * gap : 0, ax === 'v' ? sg * gap : 0);
    move(front.s, -gap);
    move(opp, gap);
  }
  const [cx, cz] = W((u0 + u1) / 2, (v0 + v1) / 2);
  const nx = ax === 'u' ? ux * sg : -uz * sg;
  const nz = ax === 'u' ? uz * sg : ux * sg;
  const along = ax === 'u' ? v1 - v0 : u1 - u0;
  const depth = ax === 'u' ? u1 - u0 : v1 - v0;
  const out = [r2(cx), r2(cz), r4(nx), r4(nz), r2(along / 2 - 0.02), r2(depth / 2), interior];
  if (adelante) out.adelante = adelante;
  return out;
}

/** ¿El punto (px, pz) cae dentro del rectángulo [.., x, z, nx, nz, hu, hv] (desde el índice k)? */
const enRect = (e, k, px, pz) => {
  const [x, z, nx, nz, hu, hv] = e.slice(k, k + 6);
  const dx = px - x;
  const dz = pz - z;
  return Math.abs(dx * nz - dz * nx) <= hu && Math.abs(dx * nx + dz * nz) <= hv;
};

/**
 * Adelanta hasta el paramento las construcciones marcadas por fitRect
 * (`adelante`) si en la franja entre su frente y el paramento no hay ninguna
 * otra construcción de la manzana: entonces son casas de frente y no de
 * fondo. `todas` = [edificio, manzana] de todos los lotes.
 */
function adelantar(todas) {
  const porManzana = new Map();
  for (const [e, blk] of todas) (porManzana.get(blk) ?? porManzana.set(blk, []).get(blk)).push(e);
  let n = 0;
  for (const lista of porManzana.values()) {
    for (const e of lista) {
      if (!e.adelante) continue;
      const [x, z, nx, nz, hu, hv] = e.slice(3, 9);
      const [dx, dz] = e.adelante;
      const gap = Math.hypot(dx, dz);
      const fx = x + nx * hv;
      const fz = z + nz * hv;
      let libre = true;
      for (let a = -hu + 0.3; a <= hu - 0.3 && libre; a += 0.5) {
        for (let d = 0.3; d < gap && libre; d += 0.5) {
          const px = fx + nz * a + nx * d;
          const pz = fz - nx * a + nz * d;
          if (lista.some((o) => o !== e && enRect(o, 3, px, pz))) libre = false;
        }
      }
      if (!libre) continue;
      e[3] = r2(x + dx);
      e[4] = r2(z + dz);
      e[9] = 0;
      n++;
    }
  }
  return n;
}
const r2 = (v) => Math.round(v * 100) / 100;
const r4 = (v) => Math.round(v * 1e4) / 1e4;

// Tipos (dominio CAT_TipoConstruccion del catastro).
const BUILD = new Set(['N', 'E', 'BQ', 'TO', 'M', 'T', 'CA', 'ZC', 'C', 'PQ']);
const BALCON = 'B';

// ------------------------------------------------------------------ construcción
function build(raw) {
  const mapa = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/mapa.json'), 'utf8'));
  const blocks = mapa.blocks
    .filter((b) => b.curb && b.lot?.length)
    .map((b) => ({ id: b.id, curb: b.curb, bb: polyBounds(b.curb), lots: b.lot.filter((l) => Math.abs(polyArea(l)) > 20) }));
  const blockAt = (x, z) => blocks.find((b) => x >= b.bb.minX && x <= b.bb.maxX && z >= b.bb.minZ && z <= b.bb.maxZ && pointInPoly(x, z, b.curb));
  const lotAt = (b, x, z) => b.lots.find((l) => pointInPoly(x, z, l)) ?? b.lots.reduce((best, l) => (!best || distToPolyEdge(x, z, l) < distToPolyEdge(x, z, best) ? l : best), null);

  const byLot = new Map();
  const stats = { poligonos: raw.feats.length, edificios: 0, balcones: 0, fueraDeManzana: 0, descartados: 0 };
  for (const f of raw.feats) {
    const t = f.a.tipo_construccion;
    const pisos = f.a.numero_pisos ?? 0;
    if (!(BUILD.has(t) || t === BALCON) || pisos <= 0) {
      stats.descartados++;
      continue;
    }
    // Anillo exterior: el de mayor área.
    let ring = null;
    let ringA = 0;
    for (const rg of f.g) {
      const p = rg.map(([lo, la]) => project(la, lo));
      const a = Math.abs(polyArea(p));
      if (a > ringA) {
        ring = p;
        ringA = a;
      }
    }
    if (!ring || ringA < (t === BALCON ? 1 : 6)) {
      stats.descartados++;
      continue;
    }
    if (ring.length > 3 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring.pop();
    const [cx, cz] = polyCentroid(ring);
    const blk = blockAt(cx, cz);
    if (!blk) {
      stats.fueraDeManzana++;
      continue;
    }
    const key = f.a.cbml;
    if (!byLot.has(key)) byLot.set(key, { cbml: key, block: blk.id, parts: [], balc: [] });
    const L = byLot.get(key);
    if (t === BALCON) L.balc.push({ ring, pisos });
    else L.parts.push({ ring, area: ringA, t, pisos, sot: (f.a.numero_sotanos ?? 0) + (f.a.numero_semisotanos ?? 0), blk });
  }

  const lotes = [];
  const cov = new Map();
  const ajustados = [];
  for (const L of [...byLot.values()].sort((a, b) => (a.cbml < b.cbml ? -1 : 1))) {
    const edif = [];
    ajustados.push([L, edif]);
    for (const p of L.parts) {
      const [cx, cz] = polyCentroid(p.ring);
      const lot = lotAt(p.blk, cx, cz);
      if (!lot) continue;
      const R0 = minRect(p.ring);
      if (!R0) continue; // polígono degenerado (aristas de menos de 30 cm)
      const fill = p.area / R0.area;
      const rects = fill > 0.8 ? [R0] : decompose(p.ring, R0, p.area);
      for (const r of rects) {
        const fr = fitRect(lot, r);
        if (!fr) continue;
        const e = [p.t, p.pisos, p.sot, ...fr];
        if (fr.adelante) e.adelante = fr.adelante;
        edif.push(e);
        cov.set(L.block, (cov.get(L.block) ?? 0) + 4 * fr[4] * fr[5]);
      }
    }
  }
  // Casas de frente detrás de un andén ancho o un separador: al paramento.
  for (const [, edif] of ajustados) for (const e of edif) e.orig = [e[3], e[4]];
  stats.adelantados = adelantar(ajustados.flatMap(([L, edif]) => edif.map((e) => [e, L.block])));
  for (const [L, edif] of ajustados) {
    if (!edif.length) continue;
    // Balcones: tramo sobre el frente de la construcción del lote más cercana.
    const balc = [];
    for (const b of L.balc) {
      const [bx, bz] = polyCentroid(b.ring);
      let host = -1;
      let hostD = Infinity;
      edif.forEach((e, i) => {
        if (e[9]) return; // interiores
        const [, , , , , nx, nz, hu, hv] = e;
        const [x, z] = e.orig;
        const fx = x + nx * hv;
        const fz = z + nz * hv;
        const ux = -nz;
        const uz = nx;
        const along = Math.abs((bx - fx) * ux + (bz - fz) * uz);
        const off = (bx - fx) * nx + (bz - fz) * nz;
        const d = Math.max(0, along - hu) + Math.abs(off);
        if (d < hostD) {
          hostD = d;
          host = i;
        }
      });
      if (host < 0 || hostD > 3) continue;
      const [, , , , , nx, nz, hu, hv] = edif[host];
      const [x, z] = edif[host].orig;
      const fx = x + nx * hv;
      const fz = z + nz * hv;
      // Eje a lo largo del frente: el mismo de makeFrame (src/sim/geom2d.js): u = (nz, -nx).
      const ux = nz;
      const uz = -nx;
      let u0 = Infinity;
      let u1 = -Infinity;
      let vout = 0;
      for (const [px, pz] of b.ring) {
        const u = (px - x) * ux + (pz - z) * uz;
        u0 = Math.min(u0, u);
        u1 = Math.max(u1, u);
        vout = Math.max(vout, (px - fx) * nx + (pz - fz) * nz);
      }
      u0 = Math.max(-hu, u0);
      u1 = Math.min(hu, u1);
      if (u1 - u0 < 0.8) continue;
      // [construcción, desde, hasta (a lo largo del frente, desde el centro), vuelo, pisos]
      balc.push([host, r2(u0), r2(u1), r2(Math.min(1.5, Math.max(0.3, vout))), b.pisos]);
      stats.balcones++;
    }
    stats.edificios += edif.length;
    lotes.push(balc.length ? [L.cbml, L.block, edif, balc] : [L.cbml, L.block, edif]);
  }
  // Cobertura de cada manzana (fracción del área de los lotes).
  const cobertura = {};
  for (const b of blocks) {
    const A = b.lots.reduce((s, l) => s + Math.abs(polyArea(l)), 0);
    if (A > 0 && cov.has(b.id)) cobertura[b.id] = Math.round(Math.min(1, cov.get(b.id) / A) * 100) / 100;
  }
  const out = {
    version: 1,
    nota: 'Edificios del catastro de Medellín (Subsecretaría de Catastro, capa Construcción), ajustados a rectángulos sobre el paramento de src/data/mapa.json. Generado por scripts/mapa/catastro.mjs.',
    licencia: 'CC BY-SA 4.0 · Alcaldía de Medellín, Subsecretaría de Catastro',
    fecha: raw.fecha,
    formato: {
      lote: '[cbml, manzana, edificios, balcones?]',
      edificio: '[tipo, pisos, sotanos, x, z, nx, nz, hu, hv, interior]',
      balcon: '[edificio, u0, u1, vuelo, pisos]',
    },
    cobertura,
    lotes,
  };
  fs.writeFileSync(path.join(CACHE, 'catastro-todo.json'), JSON.stringify(out));
  // Por tandas (zonas.json, `tanda`): los lotes de una zona nueva van después de los
  // que ya estaban, así los edificios de las zonas viejas conservan su lugar en la
  // lista (y la semilla de su fachada). La tanda se mide con la caja estricta de la
  // zona, la misma con la que cityLayout.js decide qué se levanta.
  const tanda = (ed) => Math.min(...ed.map(([, , , x, z]) => Math.min(...ZONAS.filter((q) => x >= q.minX && x <= q.maxX && z >= q.minZ && z <= q.maxZ).map((q) => q.tanda ?? 1))));
  const sel = lotes
    .filter(([, , ed]) => ed.some(([, , , x, z]) => enZona(x, z)))
    .map((l, k) => [tanda(l[2]), k, l])
    .sort((p, q) => p[0] - q[0] || p[1] - q[1])
    .map((p) => p[2]);
  const bl = new Set(sel.map((l) => l[1]));
  const juego = { ...out, zonas: ZONAS.map((q) => q.id), cobertura: Object.fromEntries(Object.entries(cobertura).filter(([k]) => bl.has(+k))), lotes: sel };
  fs.writeFileSync(OUT, JSON.stringify(juego));
  console.log(stats, 'lotes', lotes.length, 'en zonas', sel.length, `${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
}

build(await download());
