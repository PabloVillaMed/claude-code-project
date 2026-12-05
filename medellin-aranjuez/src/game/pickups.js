// Objetos recogibles: plata, munición, botiquín y chaleco.

import * as THREE from 'three';
import { groundHeight } from '../sim/terrain.js';
import { WEAPONS } from '../sim/weapons.js';
import { weaponModel } from '../render/weaponModels.js';

// COMB-02: antes eran cubos lisos de colores con brillo propio. Ahora son
// cosas que se reconocen (fajo de billetes, el arma del caído con su caja de
// balas, botiquín, chaleco) con un halo suave en el piso para encontrarlas.
// Lo que suelta alguien queda en el piso; los fijos (botiquín y chaleco, que
// reaparecen) flotan y giran despacio.

/** Halo del piso: radio (m), opacidad mínima y máxima del pulso, y su color por tipo (mezcla normal: de día, sobre el andén claro, la aditiva no se veía). */
/** Lo que suelta alguien se ve más grande que en la vida real (como en los juegos): si no, a 4 m es una mancha. */
export const ESCALA_SUELTO = 1.7;
export const HALO = { r: 0.75, min: 0.3, max: 0.62, color: { cash: 0x8fe39a, ammo: 0xffd36b, health: 0xff8a8a, armor: 0x8ab8ff } };

const TEX = {};
/** Textura de canvas, una sola vez por nombre. */
function tex(name, w, h, draw) {
  if (!TEX[name]) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    TEX[name] = t;
  }
  return TEX[name];
}

/** Billete genérico (no es el diseño de uno real): verde y crema con un óvalo y un número. */
const billete = () =>
  tex('billete', 128, 64, (g, w, h) => {
    g.fillStyle = '#cfd8b0';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#5f8a5a';
    g.fillRect(3, 3, w - 6, h - 6);
    g.fillStyle = '#9fbf8a';
    g.fillRect(8, 8, w - 16, h - 16);
    g.fillStyle = '#e8e4c8';
    g.beginPath();
    g.ellipse(w * 0.7, h / 2, 18, 22, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#2f5a35';
    g.font = 'bold 22px sans-serif';
    g.fillText('50', 14, 40);
  });

/** Caja de balas de cartón con su rótulo. */
const cajaBalas = () =>
  tex('caja-balas', 128, 64, (g, w, h) => {
    g.fillStyle = '#7a5a2e';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#e8d9a8';
    g.fillRect(6, 14, w - 12, h - 28);
    g.fillStyle = '#7a1c14';
    g.font = 'bold 18px sans-serif';
    g.fillText('9 mm', 30, 39);
  });

/** Halo: degradado radial, del color al borde transparente. */
const haloTex = () =>
  tex('halo', 64, 64, (g, w) => {
    const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    r.addColorStop(0, 'rgba(255,255,255,0.9)');
    r.addColorStop(0.45, 'rgba(255,255,255,0.35)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, w, w);
  });

const MATS = {};
function mat(name, make) {
  return (MATS[name] ??= make());
}
const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0, ...o });

function haloFor(type) {
  const m = new THREE.MeshBasicMaterial({ map: haloTex(), color: HALO.color[type] ?? 0xffffff, transparent: true, opacity: HALO.max, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const h = new THREE.Mesh(new THREE.PlaneGeometry(HALO.r * 2, HALO.r * 2), m);
  h.rotation.x = -Math.PI / 2;
  h.renderOrder = 2;
  return h;
}

function fajo() {
  const g = new THREE.Group();
  const caras = mat('billete', () => std({ map: billete(), roughness: 0.9 }));
  const canto = mat('billete-canto', () => std({ color: 0xc9d1ad, roughness: 0.95 }));
  // (Caras arriba y abajo con el billete; los cantos, papel.)
  const fx = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.075), [canto, canto, caras, caras, canto, canto]);
  const fx2 = fx.clone();
  fx2.position.set(0.03, 0.035, 0.01);
  fx2.rotation.y = 0.35;
  // Caucho rojo alrededor del de arriba.
  const caucho = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.04, 0.08), mat('caucho', () => std({ color: 0xa32222 })));
  caucho.position.copy(fx2.position);
  caucho.rotation.y = 0.35;
  g.add(fx, fx2, caucho);
  g.position.y = 0.02;
  return g;
}

function municion(weaponId) {
  const g = new THREE.Group();
  const arma = weaponModel(weaponId ?? 'pistol');
  if (arma) {
    // Acostada de lado en el piso (cañón −Z, empuñadura en el origen).
    arma.userData.compartida = true;
    arma.rotation.set(0, 0.6, Math.PI / 2);
    arma.position.set(0, 0.03, 0);
    arma.traverse((o) => {
      if (o.isMesh) o.castShadow = false;
    });
    g.add(arma);
  }
  const lado = mat('caja-balas-lado', () => std({ color: 0x7a5a2e }));
  const tapa = mat('caja-balas-tapa', () => std({ map: cajaBalas() }));
  const caja = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.08), [lado, lado, tapa, lado, lado, lado]);
  caja.position.set(0.2, 0.025, 0.12);
  caja.rotation.y = -0.4;
  g.add(caja);
  return g;
}

function botiquin() {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.26, 0.14), mat('botiquin', () => std({ color: 0xf2f2ee, roughness: 0.5 }))));
  const rojo = mat('cruz', () => std({ color: 0xd32f2f, roughness: 0.5 }));
  for (const z of [0.072, -0.072]) {
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.004), rojo);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.004), rojo);
    a.position.z = b.position.z = z;
    g.add(a, b);
  }
  const asa = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.03), mat('asa', () => std({ color: 0x333333 })));
  asa.position.y = 0.145;
  g.add(asa);
  return g;
}

function chaleco() {
  const g = new THREE.Group();
  const tela = mat('chaleco', () => std({ color: 0x1f2a36, roughness: 0.85 }));
  const cuerpo = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.42, 0.1), tela);
  const cuello = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.12), mat('cuello', () => std({ color: 0x0e141b })));
  cuello.position.y = 0.2;
  g.add(cuerpo, cuello);
  for (const x of [-0.13, 0.13]) {
    const tira = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.1), tela);
    tira.position.set(x, 0.25, 0);
    g.add(tira);
  }
  const placa = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.004), mat('placa', () => std({ color: 0xd9d9d9, roughness: 0.6 })));
  placa.position.set(0, 0.05, 0.052);
  g.add(placa);
  return g;
}

/** Libera lo propio del recogible (geometrías y el material del halo; el arma y los materiales son compartidos). */
function liberar(mesh) {
  mesh.removeFromParent();
  const visitar = (o) => {
    if (o.userData.compartida) return;
    if (o.isMesh) o.geometry.dispose();
    for (const c of o.children) visitar(c);
  };
  visitar(mesh);
  mesh.userData.halo.material.dispose();
}

/** Malla del recogible: { obj, halo } (obj gira o se queda en el piso). */
function meshFor(type, weaponId) {
  const g = new THREE.Group();
  const obj = type === 'cash' ? fajo() : type === 'ammo' ? municion(weaponId) : type === 'health' ? botiquin() : chaleco();
  const halo = haloFor(type);
  halo.position.y = 0.012;
  g.add(obj, halo);
  g.userData.obj = obj;
  g.userData.halo = halo;
  return g;
}

export class Pickups {
  constructor(game) {
    this.game = game;
    this.items = [];
    this.t = 0;
    // Recogibles fijos que reaparecen.
    const fixed = [
      ['health', 'hospital', 0, 4],
      ['armor', 'armeria', 3, 0],
      ['health', 'parque', -12, -10],
      ['armor', 'cancha', 0, -12],
      ['health', 'mirador', 8, 0],
    ];
    for (const [type, poiId, dx, dz] of fixed) {
      const poi = game.city.pois.find((p) => p.id === poiId);
      if (poi) this.add(type, poi.x + dx, poi.z + dz, type === 'health' ? 50 : 50, 60);
    }
  }

  add(type, x, z, amount, respawn = 0, weaponId = null) {
    const mesh = meshFor(type, weaponId);
    const y = groundHeight(x, z) + (respawn ? 0 : 0.03);
    mesh.position.set(x, y, z);
    // Lo que suelta alguien, en el piso y de cualquier lado.
    if (!respawn) {
      mesh.userData.obj.rotation.y = Math.random() * Math.PI * 2;
      mesh.userData.obj.scale.setScalar(ESCALA_SUELTO);
    }
    this.game.scene.add(mesh);
    const it = { type, x, y, z, amount, respawn, weaponId, mesh, cooldown: 0, life: respawn ? Infinity : 45 };
    this.items.push(it);
    return it;
  }

  drop(x, z, faction) {
    const r = Math.random();
    this.add('cash', x + 0.4, z, faction === 'civil' ? 20 + Math.floor(r * 80) : 60 + Math.floor(r * 140));
    if (faction !== 'civil') {
      const guns = WEAPONS.filter((w) => w.kind === 'gun');
      const w = faction === 'police' ? 'pistol' : guns[Math.floor(Math.random() * 2)].id;
      this.add('ammo', x - 0.4, z + 0.3, 24, 0, w);
    }
  }

  update(dt, player) {
    this.t += dt;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (it.cooldown > 0) {
        it.cooldown -= dt;
        it.mesh.visible = it.cooldown <= 0;
        continue;
      }
      const { obj, halo } = it.mesh.userData;
      // Los fijos flotan y giran despacio; lo que soltaron se queda en el piso.
      if (it.respawn) {
        obj.rotation.y += dt * 1.4;
        obj.position.y = 0.65 + Math.sin(this.t * 2.2 + i) * 0.08;
      }
      halo.material.opacity = HALO.min + (HALO.max - HALO.min) * (0.5 + 0.5 * Math.sin(this.t * 3 + i));
      it.life -= dt;
      if (it.life <= 0) {
        liberar(it.mesh);
        this.items.splice(i, 1);
        continue;
      }
      if (player.dead) continue;
      const d = Math.hypot(player.x - it.x, player.z - it.z);
      if (d < (player.inVehicle ? 2.2 : 1.1) && Math.abs(player.y - it.y) < 3) {
        if (this._collect(it, player)) {
          if (it.respawn) {
            it.cooldown = it.respawn;
            it.mesh.visible = false;
          } else {
            liberar(it.mesh);
            this.items.splice(i, 1);
          }
        }
      }
    }
  }

  _collect(it, player) {
    const g = this.game;
    switch (it.type) {
      case 'cash':
        g.addMoney(it.amount);
        return true;
      case 'health':
        if (player.health >= 100) return false;
        player.health = Math.min(100, player.health + it.amount);
        g.hud.toast(`+${it.amount} salud`);
        g.audio.ui('ok');
        return true;
      case 'armor':
        if (player.armor >= 100) return false;
        player.armor = Math.min(100, player.armor + it.amount);
        g.hud.toast(`+${it.amount} chaleco`);
        g.audio.ui('ok');
        return true;
      case 'ammo': {
        const inv = player.inventory;
        const id = it.weaponId ?? 'pistol';
        if (!inv.has(id)) {
          inv.give(id, it.amount);
          g.hud.toast(`Recogiste: ${WEAPONS.find((w) => w.id === id).name}`);
        } else {
          inv.addAmmo(id, it.amount);
          g.hud.toast(`+${it.amount} balas`);
        }
        g.audio.ui('ok');
        return true;
      }
      default:
        return false;
    }
  }
}
