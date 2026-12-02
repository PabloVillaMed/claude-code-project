# Bancas del Parque de Aranjuez: banca larga de tablillas de madera con marco
# negro y silla metálica individual con brazos en arco. Se corre dentro de
# Blender (Scripting o MCP) y exporta a public/models/utileria/:
#   import runpy; ns = runpy.run_path('<ruta>/banca_parque_aranjuez.py', run_name='lib')
#   ns['armar']('banca'); ns['exportar']('banca')   # banca_parque_aranjuez.glb
#   ns['armar']('silla'); ns['exportar']('silla')   # silla_parque_aranjuez.glb
# Después: node scripts/assets/comprimir.mjs public/models/utileria/<archivo>.glb
#
# Referencia: observación en Street View (sep. 2025) desde la entrada de la
# Carrera 49 y la esquina de la Calle 93 con la Carrera 49A, anotada a mano
# (docs/FACHADAS.md). Hay dos clases de asiento:
# - banca larga (~1,8 m): seis tablillas de madera café oscuro (cuatro de
#   asiento y dos anchas de espaldar) sobre dos costados de platina negra con
#   brazo; va contra los muretes de las jardineras, mirando al sendero.
# - silla individual (~0,65 m): toda metálica color carbón, asiento y espaldar
#   de tablillas y brazos en arco que bajan del espaldar al frente; de a una o
#   de a dos alrededor de la plazoleta y en las esquinas.
# Medidas a ojo (asiento a 0,45 m, como una banca urbana estándar).
#
# Ejes: Z arriba, X a lo largo; el frente (hacia donde mira quien se sienta)
# es -Y en Blender, que al exportar con +Y arriba queda como +Z del juego. El
# color de cada parte va por vértice ('Col') y hay un solo material.
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

BASE = os.path.dirname(bpy.data.filepath) if bpy.data.filepath else os.getcwd()
SALIDA = os.path.normpath(os.path.join(BASE, '..', '..', 'public', 'models', 'utileria'))
ARCHIVO = {'banca': 'banca_parque_aranjuez', 'silla': 'silla_parque_aranjuez'}

NEGRO = '#1D1E20'  # platina de la banca larga
MADERA = '#463428'  # tablillas café oscuro
CARBON = '#2A2B2D'  # silla individual
CARBON_TAB = '#333537'


def lineal(h):
    out = []
    for i in (1, 3, 5):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return out + [1.0]


def material(nombre):
    """Un solo material blanco que toma el color del atributo 'Col'."""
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
    """bmesh con capa de color por esquina."""

    def __init__(self):
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.float_color.new('Col')

    def _pintar(self, caras, color):
        c = lineal(color)
        for f in caras:
            for lp in f.loops:
                lp[self.col] = c

    def caja(self, centro, tam, color, giro_x=0.0):
        """Caja de tamaño (x, y, z) centrada en `centro`, girada sobre X (espaldares)."""
        m = Matrix.Translation(Vector(centro)) @ Matrix.Rotation(giro_x, 4, 'X') @ Matrix.Diagonal((*tam, 1.0))
        r = bmesh.ops.create_cube(self.bm, size=1.0, matrix=m)
        caras = {f for v in r['verts'] for f in v.link_faces}
        self._pintar(caras, color)

    def barra(self, puntos, ancho, alto, color, x=0.0):
        """Platina de sección ancho (X) × alto, a lo largo de una polilínea en el plano YZ."""
        for a, b in zip(puntos, puntos[1:]):
            a = Vector((x, *a))
            b = Vector((x, *b))
            d = b - a
            largo = d.length + alto  # se traslapan en las esquinas
            ang = math.atan2(d.z, d.y)
            m = Matrix.Translation((a + b) / 2) @ Matrix.Rotation(ang, 4, 'X') @ Matrix.Diagonal((ancho, largo, alto, 1.0))
            r = bmesh.ops.create_cube(self.bm, size=1.0, matrix=m)
            self._pintar({f for v in r['verts'] for f in v.link_faces}, color)

    def malla(self, nombre, mat, padre):
        me = bpy.data.meshes.new(nombre)
        self.bm.to_mesh(me)
        self.bm.free()
        me.materials.append(mat)
        o = bpy.data.objects.new(nombre, me)
        bpy.context.scene.collection.objects.link(o)
        o.parent = padre
        return o


def arco(y0, z0, y1, z1, n=7):
    """Cuarto de elipse del espaldar (y0, z0) al frente (y1, z1), abombado hacia arriba."""
    return [(y0 + (y1 - y0) * math.sin(a), z1 + (z0 - z1) * math.cos(a)) for a in [k * math.pi / 2 / n for k in range(n + 1)]]


def banca(cerca, lejos, mat):
    L = 1.8
    xs = (-0.8, 0.8)
    p = Pieza()
    # Asiento: cuatro tablillas, la de adelante un poco redondeada (más baja).
    for i, y in enumerate((-0.19, -0.078, 0.034, 0.146)):
        p.caja((0, y, 0.4325 - (0.004 if i == 0 else 0)), (L, 0.092, 0.035), MADERA)
    # Espaldar: dos tablillas anchas, inclinadas 14° hacia atrás.
    inc = math.radians(14)
    for y, z in ((0.235, 0.585), (0.272, 0.745)):
        p.caja((0, y, z), (L, 0.034, 0.13), MADERA, giro_x=-inc)
    # Costados: pata delantera, pata trasera que sigue como apoyo del espaldar,
    # riel del asiento y brazo que baja a la pata delantera.
    for x in xs:
        p.barra([(-0.2, 0.0), (-0.2, 0.415)], 0.05, 0.045, NEGRO, x)
        p.barra([(0.2, 0.0), (0.2, 0.415), (0.215, 0.5), (0.29, 0.83)], 0.05, 0.045, NEGRO, x)
        p.barra([(-0.24, 0.395), (0.21, 0.395)], 0.05, 0.04, NEGRO, x)
        p.barra([(0.235, 0.64), (-0.17, 0.645), (-0.215, 0.62), (-0.2, 0.43)], 0.055, 0.035, NEGRO, x)
        # Zapatas.
        for y in (-0.2, 0.2):
            p.caja((x, y, 0.005), (0.09, 0.1, 0.01), NEGRO)
    # Travesaño bajo el asiento (que no se vea hueca desde abajo).
    p.caja((0, 0.0, 0.375), (1.56, 0.04, 0.03), NEGRO)
    p.malla('banca', mat, cerca)

    q = Pieza()
    q.caja((0, -0.02, 0.43), (L, 0.44, 0.035), MADERA)
    q.caja((0, 0.255, 0.665), (L, 0.034, 0.3), MADERA, giro_x=-inc)
    for x in xs:
        q.caja((x, 0.0, 0.31), (0.05, 0.44, 0.62), NEGRO)
    q.malla('banca_lejos', mat, lejos)


def silla(cerca, lejos, mat):
    W = 0.6
    xs = (-0.325, 0.325)
    p = Pieza()
    for y in (-0.185, -0.1, -0.015, 0.07, 0.155):
        p.caja((0, y, 0.435), (W, 0.06, 0.025), CARBON_TAB)
    inc = math.radians(12)
    for k in range(4):
        z = 0.54 + k * 0.08
        y = 0.2 + (z - 0.5) * math.tan(inc)
        p.caja((0, y, z), (W, 0.022, 0.055), CARBON_TAB, giro_x=-inc)
    for x in xs:
        p.barra([(-0.19, 0.0), (-0.19, 0.42)], 0.04, 0.035, CARBON, x)
        p.barra([(0.17, 0.0), (0.18, 0.42), (0.2, 0.5), (0.27, 0.84)], 0.04, 0.035, CARBON, x)
        p.barra([(-0.22, 0.41), (0.19, 0.41)], 0.04, 0.03, CARBON, x)
        p.barra(arco(0.225, 0.66, -0.215, 0.425), 0.04, 0.028, CARBON, x)
        for y in (-0.19, 0.17):
            p.caja((x, y, 0.004), (0.07, 0.07, 0.008), CARBON)
    # Riel superior del espaldar.
    p.caja((0, 0.27, 0.835), (W + 0.04, 0.03, 0.03), CARBON)
    p.malla('silla', mat, cerca)

    q = Pieza()
    q.caja((0, -0.015, 0.435), (W, 0.42, 0.03), CARBON_TAB)
    q.caja((0, 0.235, 0.68), (W, 0.03, 0.32), CARBON_TAB, giro_x=-inc)
    for x in xs:
        q.caja((x, 0.0, 0.33), (0.04, 0.42, 0.66), CARBON)
    q.malla('silla_lejos', mat, lejos)


def armar(tipo='banca'):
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
    (banca if tipo == 'banca' else silla)(cerca, lejos, mat)
    out = {}
    for o in bpy.data.objects:
        if o.type == 'MESH':
            out[o.name] = sum(len(p.vertices) - 2 for p in o.data.polygons)
    return out


def exportar(tipo='banca'):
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
    print(armar('banca'))
