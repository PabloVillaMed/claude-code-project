// Pesos de piel más suaves en hombros, codos y muñecas. Los avatares de
// Rocketbox llegan sin huesos de torsión y con transiciones de peso muy
// cortas: al levantar o girar el brazo, el hombro se pellizca en un pliegue
// y el antebrazo se tuerce de golpe en la muñeca ("el brazo se retuerce").
// Aquí se ensancha la transición promediando los pesos con los vecinos en
// la malla, solo donde se mezclan huesos del brazo, y se deja como siempre
// el resto (dedos, cara, piernas). Se hace una vez por geometría al cargar
// la plantilla: el archivo .glb no cambia.

/** Huesos cuya mezcla se suaviza (el brazo y lo que lo une al torso). */
const BRAZO = /^Bip01_(Spine2|Neck|[LR]_(Clavicle|UpperArm|Forearm|Hand))$/;

export const SUAVE = {
  /** Pasadas de promedio y cuánto pesan los vecinos en cada una. */
  pasadas: 4,
  vecinos: 0.5,
  /** Anillos de vecinos alrededor de la zona de mezcla que también se suavizan. */
  anillos: 2,
};

/**
 * Suaviza los pesos de `geometry` (skinIndex / skinWeight) para los huesos de
 * `bones` que son del brazo. Devuelve cuántos vértices cambió.
 */
export function suavizarPesos(geometry, bones, opts = SUAVE) {
  const pos = geometry.attributes.position;
  const si = geometry.attributes.skinIndex;
  const sw = geometry.attributes.skinWeight;
  const idx = geometry.index;
  if (!pos || !si || !sw || !idx || !bones?.length) return 0;
  const brazo = bones.map((b) => BRAZO.test(b?.name ?? ''));
  const n = pos.count;
  // Vértices soldados por posición (las costuras de la UV los duplican).
  const grupo = new Int32Array(n);
  const claves = new Map();
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    let gi = claves.get(k);
    if (gi === undefined) claves.set(k, (gi = claves.size));
    grupo[i] = gi;
  }
  const ng = claves.size;
  // Pesos por grupo (mapa hueso → peso, promedio de sus vértices).
  const pesos = Array.from({ length: ng }, () => new Map());
  const cuenta = new Uint16Array(ng);
  for (let i = 0; i < n; i++) {
    const m = pesos[grupo[i]];
    cuenta[grupo[i]]++;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w > 0) m.set(si.getComponent(i, k), (m.get(si.getComponent(i, k)) ?? 0) + w);
    }
  }
  for (let g = 0; g < ng; g++) for (const [b, w] of pesos[g]) pesos[g].set(b, w / cuenta[g]);
  // Vecindad por las aristas de los triángulos.
  const vec = Array.from({ length: ng }, () => new Set());
  for (let t = 0; t < idx.count; t += 3) {
    const a = grupo[idx.getX(t)];
    const b = grupo[idx.getX(t + 1)];
    const c = grupo[idx.getX(t + 2)];
    vec[a].add(b).add(c);
    vec[b].add(a).add(c);
    vec[c].add(a).add(b);
  }
  // Zona: solo grupos con pesos únicamente de huesos del brazo (nada de dedos
  // ni de cara) que mezclan dos o más; más unos anillos de vecinos.
  const soloBrazo = (g) => [...pesos[g].keys()].every((b) => brazo[b]);
  const dominante = (g) => {
    let best = -1;
    let bw = -1;
    for (const [b, w] of pesos[g]) if (w > bw) [best, bw] = [b, w];
    return best;
  };
  const zona = new Uint8Array(ng);
  for (let g = 0; g < ng; g++) {
    if (!soloBrazo(g)) continue;
    // Mezcla dos huesos, o es frontera seca: un vecino tiene otro hueso dominante.
    if (pesos[g].size >= 2) zona[g] = 1;
    else for (const v of vec[g]) if (soloBrazo(v) && dominante(v) !== dominante(g)) zona[g] = 1;
  }
  for (let r = 0; r < opts.anillos; r++) {
    const add = [];
    for (let g = 0; g < ng; g++) if (zona[g]) for (const v of vec[g]) if (!zona[v] && soloBrazo(v)) add.push(v);
    for (const v of add) zona[v] = 1;
  }
  // Pasadas de promedio con los vecinos (que también sean solo del brazo).
  for (let p = 0; p < opts.pasadas; p++) {
    const nuevos = new Map();
    for (let g = 0; g < ng; g++) {
      if (!zona[g]) continue;
      const acc = new Map();
      let nv = 0;
      for (const v of vec[g]) {
        if (!soloBrazo(v)) continue;
        nv++;
        for (const [b, w] of pesos[v]) acc.set(b, (acc.get(b) ?? 0) + w);
      }
      if (!nv) continue;
      const m = new Map();
      for (const [b, w] of pesos[g]) m.set(b, w * (1 - opts.vecinos));
      for (const [b, w] of acc) m.set(b, (m.get(b) ?? 0) + (w / nv) * opts.vecinos);
      nuevos.set(g, m);
    }
    for (const [g, m] of nuevos) pesos[g] = m;
  }
  // De vuelta a los vértices: las cuatro influencias mayores, normalizadas.
  let cambiados = 0;
  for (let i = 0; i < n; i++) {
    const g = grupo[i];
    if (!zona[g]) continue;
    const top = [...pesos[g]].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const s = top.reduce((acc, [, w]) => acc + w, 0) || 1;
    for (let k = 0; k < 4; k++) {
      si.setComponent(i, k, top[k]?.[0] ?? 0);
      sw.setComponent(i, k, top[k] ? top[k][1] / s : 0);
    }
    cambiados++;
  }
  si.needsUpdate = true;
  sw.needsUpdate = true;
  return cambiados;
}
