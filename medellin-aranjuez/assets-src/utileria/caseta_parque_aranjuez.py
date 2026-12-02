# Caneca y caseta de venta del Parque de Aranjuez. Se corre dentro de Blender
# (Scripting o MCP) y exporta a public/models/utileria/:
#   import runpy; ns = runpy.run_path('<ruta>/caseta_parque_aranjuez.py', run_name='lib')
#   ns['armar']('caneca'); ns['exportar']('caneca')   # caneca_parque_aranjuez.glb
#   ns['armar']('caseta'); ns['exportar']('caseta')   # caseta_parque_aranjuez.glb
# Después: node scripts/assets/comprimir.mjs public/models/utileria/<archivo>.glb
#
# Referencia: observación en Street View (sep. 2025) desde la entrada de la
# Carrera 49, anotada a mano (docs/FACHADAS.md):
# - caneca: canasta cilíndrica de lámina roja sobre un tubo gris, con la bolsa
#   negra doblada por encima del borde;
# - caseta: cajón de acero inoxidable con ventanilla de atención al frente,
#   repisa, techo plano y toldo de franjas rojas y blancas inclinado hacia
#   adelante. Medidas a ojo.
#
# Mismas convenciones que banca_parque_aranjuez.py: Z arriba, frente a -Y de
# Blender (+Z del juego), color por vértice ('Col') y un solo material.
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

BASE = os.path.dirname(bpy.data.filepath) if bpy.data.filepath else os.getcwd()
SALIDA = os.path.normpath(os.path.join(BASE, '..', '..', 'public', 'models', 'utileria'))
ARCHIVO = {'caneca': 'caneca_parque_aranjuez', 'caseta': 'caseta_parque_aranjuez'}

ROJO = '#C2362A'
TUBO = '#4A4C4F'
BOLSA = '#141414'
ACERO = '#AEB2B5'
ACERO_OSC = '#7C8084'
HUECO = '#202224'
TOLDO_R = '#C4302B'
TOLDO_B = '#EEEDE8'
MERCANCIA = ['#E8B520', '#2F7FC1', '#D2462F', '#3E9E57', '#F0EDE4']


def lineal(h):
    out = []
    for i in (1, 3, 5):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return out + [1.0]


def material(nombre):
    m = bpy.data.materials.get(nombre) or bpy.data.materials.new(nombre)
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Roughness'].default_value = 0.55
    b.inputs['Metallic'].default_value = 0.0
    attr = next((n for n in nt.nodes if n.type == 'VERTEX_COLOR'), None) or nt.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    nt.links.new(attr.outputs['Color'], b.inputs['Base Color'])
    return m


class Pieza:
    def __init__(self):
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.float_color.new('Col')

    def _pintar(self, caras, color):
        c = lineal(color)
        for f in caras:
            for lp in f.loops:
                lp[self.col] = c

    def caja(self, centro, tam, color, giro_x=0.0):
        m = Matrix.Translation(Vector(centro)) @ Matrix.Rotation(giro_x, 4, 'X') @ Matrix.Diagonal((*tam, 1.0))
        r = bmesh.ops.create_cube(self.bm, size=1.0, matrix=m)
        self._pintar({f for v in r['verts'] for f in v.link_faces}, color)

    def tubo(self, z0, z1, r0, r1, color, seg=12, abierto_arriba=False, abierto_abajo=False, centro=(0.0, 0.0), adentro=False):
        """Tronco de cono vertical (canasta, tubo). `adentro`: caras hacia el eje (forro de la canasta)."""
        cx, cy = centro
        a = [self.bm.verts.new((cx + r0 * math.cos(2 * math.pi * i / seg), cy + r0 * math.sin(2 * math.pi * i / seg), z0)) for i in range(seg)]
        b = [self.bm.verts.new((cx + r1 * math.cos(2 * math.pi * i / seg), cy + r1 * math.sin(2 * math.pi * i / seg), z1)) for i in range(seg)]
        caras = [self.bm.faces.new((a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i])) for i in range(seg)]
        if not abierto_abajo:
            caras.append(self.bm.faces.new(list(reversed(a))))
        if not abierto_arriba:
            caras.append(self.bm.faces.new(b))
        if adentro:
            for f in caras:
                f.normal_flip()
        self._pintar(caras, color)
        return caras

    def malla(self, nombre, mat, padre):
        me = bpy.data.meshes.new(nombre)
        self.bm.to_mesh(me)
        self.bm.free()
        for p in me.polygons:
            p.use_smooth = abs(p.normal.z) < 0.9
        me.materials.append(mat)
        o = bpy.data.objects.new(nombre, me)
        bpy.context.scene.collection.objects.link(o)
        o.parent = padre
        return o


def caneca(cerca, lejos, mat):
    # El tubo va detrás (+Y) y la canasta adelante, colgada de una abrazadera.
    yc = -0.06
    p = Pieza()
    p.tubo(0.0, 1.02, 0.03, 0.03, TUBO, seg=8, centro=(0.0, 0.2))
    p.caja((0.0, 0.2, 0.005), (0.14, 0.14, 0.01), TUBO)
    for z in (0.5, 0.86):  # abrazaderas: del tubo a la pared de la canasta
        p.caja((0.0, 0.18, z), (0.05, 0.05, 0.04), TUBO)
    # Canasta: lámina roja por fuera, fondo y borde enrollado.
    p.tubo(0.36, 0.92, 0.18, 0.205, ROJO, seg=14, abierto_arriba=True, centro=(0.0, yc))
    p.tubo(0.9, 0.93, 0.212, 0.212, ROJO, seg=14, abierto_arriba=True, abierto_abajo=True, centro=(0.0, yc))
    # Bolsa negra: forro por dentro (caras hacia el eje, con fondo) y doblada sobre el borde.
    p.tubo(0.42, 0.93, 0.17, 0.2, BOLSA, seg=14, abierto_arriba=True, centro=(0.0, yc), adentro=True)
    p.tubo(0.84, 0.95, 0.218, 0.21, BOLSA, seg=14, abierto_arriba=True, abierto_abajo=True, centro=(0.0, yc))
    p.malla('caneca', mat, cerca)

    q = Pieza()
    q.caja((0.0, 0.2, 0.5), (0.06, 0.06, 1.0), TUBO)
    q.tubo(0.36, 0.95, 0.19, 0.21, ROJO, seg=6, centro=(0.0, yc))
    q.malla('caneca_lejos', mat, lejos)


def caseta(cerca, lejos, mat):
    W, D, H = 1.5, 1.1, 2.05
    p = Pieza()
    # Cajón: paredes de acero con zócalo más oscuro.
    p.caja((0, 0.0, 0.06), (W + 0.02, D + 0.02, 0.12), ACERO_OSC)
    p.caja((-W / 2 + 0.025, 0, H / 2), (0.05, D, H), ACERO)  # costado izquierdo
    p.caja((W / 2 - 0.025, 0, H / 2), (0.05, D, H), ACERO)  # costado derecho
    p.caja((0, D / 2 - 0.025, H / 2), (W, 0.05, H), ACERO)  # espalda
    # Frente: antepecho abajo, ventanilla al medio y dintel arriba.
    p.caja((0, -D / 2 + 0.025, 0.5), (W, 0.05, 1.0), ACERO)
    p.caja((0, -D / 2 + 0.025, 1.93), (W, 0.05, 0.24), ACERO)
    p.caja((0, 0.1, 1.4), (W - 0.1, D - 0.3, 0.8), HUECO)  # fondo oscuro del interior
    # Repisa de atención y mercancía en la ventanilla.
    p.caja((0, -D / 2 - 0.08, 1.02), (W - 0.06, 0.2, 0.035), ACERO_OSC)
    x = -W / 2 + 0.18
    k = 0
    while x < W / 2 - 0.15:
        w = 0.1 + 0.04 * (k % 3)
        h = 0.14 + 0.05 * ((k * 7) % 3)
        p.caja((x + w / 2, -D / 2 + 0.12, 1.06 + h / 2), (w, 0.14, h), MERCANCIA[k % len(MERCANCIA)])
        x += w + 0.04
        k += 1
    for z in (1.42, 1.66):  # entrepaños con más mercancía
        p.caja((0, -D / 2 + 0.2, z), (W - 0.14, 0.24, 0.02), ACERO_OSC)
        x = -W / 2 + 0.2
        while x < W / 2 - 0.2:
            p.caja((x + 0.06, -D / 2 + 0.2, z + 0.07), (0.12, 0.14, 0.12), MERCANCIA[(k * 3) % len(MERCANCIA)])
            x += 0.16
            k += 1
    # Techo plano con alero.
    p.caja((0, 0.0, H + 0.03), (W + 0.12, D + 0.12, 0.06), ACERO_OSC)
    # Toldo de franjas rojas y blancas, inclinado hacia adelante.
    franjas = 8
    inc = math.radians(22)
    largo = 0.7
    for i in range(franjas):
        ancho = (W + 0.1) / franjas
        xc = -(W + 0.1) / 2 + ancho * (i + 0.5)
        p.caja((xc, -D / 2 - largo / 2 * math.cos(inc), H - 0.05 - largo / 2 * math.sin(inc)), (ancho, largo, 0.015), TOLDO_R if i % 2 == 0 else TOLDO_B, giro_x=inc)
    # Faldón del toldo.
    zf = H - 0.05 - largo * math.sin(inc)
    for i in range(franjas):
        ancho = (W + 0.1) / franjas
        xc = -(W + 0.1) / 2 + ancho * (i + 0.5)
        p.caja((xc, -D / 2 - largo * math.cos(inc), zf - 0.07), (ancho, 0.012, 0.14), TOLDO_R if i % 2 == 0 else TOLDO_B)
    p.malla('caseta', mat, cerca)

    q = Pieza()
    q.caja((0, 0, H / 2), (W, D, H), ACERO)
    q.caja((0, -D / 2 - 0.33, H - 0.18), (W + 0.1, 0.66, 0.02), TOLDO_R, giro_x=inc)
    q.malla('caseta_lejos', mat, lejos)


def armar(tipo='caneca'):
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    for me in list(bpy.data.meshes):
        bpy.data.meshes.remove(me)
    sc = bpy.context.scene
    cerca = bpy.data.objects.new('cerca', None)
    lejos = bpy.data.objects.new('lejos', None)
    sc.collection.objects.link(cerca)
    sc.collection.objects.link(lejos)
    mat = material(f'{tipo}_parque')
    (caneca if tipo == 'caneca' else caseta)(cerca, lejos, mat)
    return {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'}


def exportar(tipo='caneca'):
    glb = os.path.join(SALIDA, ARCHIVO[tipo] + '.glb')
    sc = bpy.context.scene
    guard = {k: sc[k] for k in list(sc.keys())}
    for k in guard:
        del sc[k]
    try:
        bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', export_yup=True, export_apply=True,
                                  use_selection=False, export_extras=True, export_texcoords=False,
                                  export_vertex_color='MATERIAL')
    finally:
        for k, v in guard.items():
            sc[k] = v
    return glb


if __name__ == '__main__':
    print(armar('caneca'))
