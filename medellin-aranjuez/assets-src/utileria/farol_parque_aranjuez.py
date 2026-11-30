# Farol del Parque de Aranjuez: poste blanco con brazo curvo y lámpara colgante.
# Se corre dentro de Blender (Scripting o MCP) y exporta
# public/models/utileria/farol_parque_aranjuez.glb:
#   import runpy; ns = runpy.run_path('<ruta>/farol_parque_aranjuez.py', run_name='lib')
#   ns['armar'](); ns['exportar']()
# Después: node scripts/assets/comprimir.mjs public/models/utileria/farol_parque_aranjuez.glb
#
# Referencia (levantamiento, src/data/levantamiento/parque-aranjuez.json):
# "postes blancos de brazo curvo en el perímetro y en los senderos". Medidas a
# ojo de la observación: 4,4 m de alto, brazo de unos 0,7 m.
#
# El brazo sale hacia +X de Blender (+X del juego); la lámpara queda en
# (BRAZO, ALTO_LUZ) y render/props.js pone ahí la luz de noche. El vidrio lleva
# la propiedad 'luz' (extras del material) para que el juego lo encienda.
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

BASE = os.path.dirname(bpy.data.filepath) if bpy.data.filepath else os.getcwd()
GLB = os.path.normpath(os.path.join(BASE, '..', '..', 'public', 'models', 'utileria', 'farol_parque_aranjuez.glb'))

BRAZO = 0.72
ALTO_LUZ = 3.98


def lineal(h):
    out = []
    for i in (1, 3, 5):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return out + [1.0]


def material(nombre, color, rough, metal, luz=False):
    m = bpy.data.materials.get(nombre) or bpy.data.materials.new(nombre)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = lineal(color)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if luz:
        m['luz'] = True
    return m


def anillo(bm, z, r, seg, cx=0.0):
    return [bm.verts.new((cx + r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), z)) for i in range(seg)]


def puentear(bm, a, b):
    n = len(a)
    for i in range(n):
        bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))


def torno(bm, perfil, seg, cx=0.0, tapa_abajo=True, tapa_arriba=True):
    """Sólido de revolución: perfil = [(z, r), ...] de abajo hacia arriba."""
    anillos = [anillo(bm, z, r, seg, cx) for z, r in perfil]
    for a, b in zip(anillos, anillos[1:]):
        puentear(bm, a, b)
    if tapa_abajo:
        bm.faces.new(list(reversed(anillos[0])))
    if tapa_arriba:
        bm.faces.new(anillos[-1])


def tubo_curvo(bm, puntos, r0, r1, seg=10):
    """Tubo a lo largo de una polilínea en el plano XZ (radio de r0 a r1)."""
    anillos = []
    n = len(puntos)
    for i, p in enumerate(puntos):
        a = puntos[max(0, i - 1)]
        b = puntos[min(n - 1, i + 1)]
        t = (Vector(b) - Vector(a)).normalized()
        lado = Vector((0, 1, 0))
        nrm = t.cross(lado).normalized()
        r = r0 + (r1 - r0) * i / (n - 1)
        anillos.append([bm.verts.new(Vector(p) + (nrm * math.cos(2 * math.pi * k / seg) + lado * math.sin(2 * math.pi * k / seg)) * r) for k in range(seg)])
    for a, b in zip(anillos, anillos[1:]):
        puentear(bm, a, b)
    bm.faces.new(anillos[-1])


def armar():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    for me in list(bpy.data.meshes):
        bpy.data.meshes.remove(me)
    pintura = material('farol_pintura', '#E6E4DE', 0.45, 0.25)
    vidrio = material('farol_vidrio', '#F4ECD8', 0.15, 0.0, luz=True)
    sc = bpy.context.scene
    cerca = bpy.data.objects.new('cerca', None)
    sc.collection.objects.link(cerca)

    bm = bmesh.new()
    # Base octagonal con moldura, fuste cónico con anillos y remate.
    torno(bm, [(0, 0.17), (0.08, 0.17), (0.1, 0.15), (0.32, 0.13), (0.36, 0.1), (0.4, 0.075)], 8)
    torno(bm, [(0.4, 0.068), (1.2, 0.062), (1.22, 0.075), (1.27, 0.075), (1.29, 0.06), (3.55, 0.047),
               (3.57, 0.058), (3.62, 0.058), (3.64, 0.046), (3.78, 0.044)], 12, tapa_abajo=False)
    # Brazo: sube, se curva hacia +X y baja hasta la lámpara.
    pts = []
    for i in range(13):
        t = i / 12
        ang = math.pi * t * 0.95
        pts.append((BRAZO / 2 - BRAZO / 2 * math.cos(ang), 0, 3.76 + 0.42 * math.sin(ang) + 0.05 * t))
    pts.append((BRAZO, 0, pts[-1][2] - 0.08))
    tubo_curvo(bm, pts, 0.042, 0.03)
    # Voluta decorativa: cuarto de elipse del fuste al lomo del brazo.
    vol = [(0.3 - 0.26 * math.cos(a), 0, 3.5 + 0.67 * math.sin(a)) for a in [k * math.pi / 2 / 8 for k in range(9)]]
    tubo_curvo(bm, vol, 0.016, 0.014, 6)
    # Sombrero de la lámpara.
    zc = pts[-1][2]
    torno(bm, [(zc - 0.2, 0.2), (zc - 0.17, 0.21), (zc - 0.1, 0.13), (zc - 0.03, 0.05), (zc, 0.035)], 16, cx=BRAZO)
    me = bpy.data.meshes.new('farol')
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = abs(p.normal.z) < 0.9
    me.materials.append(pintura)
    o = bpy.data.objects.new('farol', me)
    sc.collection.objects.link(o)
    o.parent = cerca

    # Globo de vidrio bajo el sombrero.
    bm = bmesh.new()
    z0 = zc - 0.21  # un centímetro bajo la tapa del sombrero (sin parpadeo)
    perfil = [(z0 - 0.28 + 0.28 * (1 - math.cos(a)), 0.16 * math.sin(a)) for a in [k * math.pi / 2 / 6 for k in range(1, 7)]]
    torno(bm, [(z0 - 0.28, 0.0001)] + perfil, 14, cx=BRAZO, tapa_abajo=False)
    mv = bpy.data.meshes.new('vidrio')
    bm.to_mesh(mv)
    bm.free()
    for p in mv.polygons:
        p.use_smooth = True
    mv.materials.append(vidrio)
    ov = bpy.data.objects.new('vidrio', mv)
    sc.collection.objects.link(ov)
    ov.parent = cerca
    return {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'}, round(z0 - 0.14, 2)


def exportar():
    # Los extras llevan 'luz' del vidrio; las propiedades de la escena (las del
    # complemento de Blender) no van al archivo.
    sc = bpy.context.scene
    guard = {k: sc[k] for k in list(sc.keys())}
    for k in guard:
        del sc[k]
    try:
        bpy.ops.export_scene.gltf(filepath=GLB, export_format='GLB', export_yup=True, export_apply=True,
                                  use_selection=False, export_extras=True, export_texcoords=False)
    finally:
        for k, v in guard.items():
            sc[k] = v
    return GLB


if __name__ == '__main__':
    print(armar())
