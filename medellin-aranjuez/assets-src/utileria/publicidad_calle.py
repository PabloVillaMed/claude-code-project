# Tótem informativo del Parque de Aranjuez, paradero de bus con panel de
# publicidad y valla de azotea. Se corre dentro de Blender (Scripting o MCP) y
# exporta a public/models/utileria/:
#   import runpy; ns = runpy.run_path('<ruta>/publicidad_calle.py', run_name='lib')
#   ns['armar']('totem');    ns['exportar']('totem')     # totem_parque_aranjuez.glb
#   ns['armar']('paradero'); ns['exportar']('paradero')  # paradero_publicidad.glb
#   ns['armar']('valla');    ns['exportar']('valla')     # valla_azotea.glb
# Después: node scripts/assets/comprimir.mjs public/models/utileria/<archivo>.glb
#
# Los anuncios y el mapa NO van en el modelo: el juego pinta su atlas
# (render/publicidad.js) sobre los rectángulos `CARAS` de abajo, que el código
# del juego repite en `CARAS_PUBLICIDAD`. Así se cambian sin volver a exportar.
#
# Referencia del tótem: observación en Street View (sep. 2025) desde la
# esquina de la Calle 93 con la Carrera 49A, anotada a mano: columna gris
# clara, alta y angosta (unos 5,6 m, a ojo contra el semáforo y la gente), con
# la palabra «Aranjuez» en letras verdes verticales que se leen de abajo hacia
# arriba, remate oscuro arriba y, al lado, un tablero bajo azul oscuro con el
# mapa del sector. Paradero y valla: tipo genérico de Medellín, medidas a ojo.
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
ARCHIVO = {'totem': 'totem_parque_aranjuez', 'paradero': 'paradero_publicidad', 'valla': 'valla_azotea'}

CONCRETO = '#9A9893'
ALUMINIO = '#C9CDD0'
ALUMINIO_OSC = '#8F969B'
REMATE = '#5E6469'
VERDE = '#4FA83D'
AZUL_TABLERO = '#1E3A5C'
METAL = '#5E656B'
METAL_OSC = '#3C4247'
POLICARBONATO = '#9FB3BD'
VIDRIO = '#6F8A96'
AZUL_PARADERO = '#1D4E89'
BLANCO = '#F2F2EE'
LAMINA = '#8C9196'
REJILLA = '#2E3236'

# Rectángulos donde el juego pinta el atlas: centro (x, y, z) en Blender,
# ancho, alto y hacia dónde mira la cara ('-y', '+y', '-x', '+x').
CARAS = {
    'totem': [((1.55, -0.036, 1.32), 0.84, 1.12, '-y'), ((1.55, 0.036, 1.32), 0.84, 1.12, '+y')],
    'paradero': [((1.701, 0.15, 1.3), 1.04, 1.62, '+x'), ((1.539, 0.15, 1.3), 1.04, 1.62, '-x')],
    'valla': [((0.0, -0.066, 3.9), 7.8, 2.8, '-y')],
}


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
    b.inputs['Roughness'].default_value = 0.5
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

    def caja(self, centro, tam, color, giro=(0.0, 0.0, 0.0)):
        rx, ry, rz = giro
        m = Matrix.Translation(Vector(centro)) @ Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X') @ Matrix.Diagonal((*tam, 1.0))
        r = bmesh.ops.create_cube(self.bm, size=1.0, matrix=m)
        self._pintar({f for v in r['verts'] for f in v.link_faces}, color)

    def barra(self, a, b, grueso, color):
        """Caja de sección cuadrada de `a` a `b` (riostras)."""
        a = Vector(a)
        b = Vector(b)
        d = b - a
        q = Vector((0, 0, 1)).rotation_difference(d.normalized())
        m = Matrix.Translation((a + b) / 2) @ q.to_matrix().to_4x4() @ Matrix.Diagonal((grueso, grueso, d.length, 1.0))
        r = bmesh.ops.create_cube(self.bm, size=1.0, matrix=m)
        self._pintar({f for v in r['verts'] for f in v.link_faces}, color)

    def tubo(self, z0, z1, r0, r1, color, seg=10, centro=(0.0, 0.0)):
        cx, cy = centro
        a = [self.bm.verts.new((cx + r0 * math.cos(2 * math.pi * i / seg), cy + r0 * math.sin(2 * math.pi * i / seg), z0)) for i in range(seg)]
        b = [self.bm.verts.new((cx + r1 * math.cos(2 * math.pi * i / seg), cy + r1 * math.sin(2 * math.pi * i / seg), z1)) for i in range(seg)]
        caras = [self.bm.faces.new((a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i])) for i in range(seg)]
        caras.append(self.bm.faces.new(list(reversed(a))))
        caras.append(self.bm.faces.new(b))
        self._pintar(caras, color)

    def texto(self, cuerpo, matriz, tam, color, grueso=0.01):
        """Letras con volumen (fuente incluida en Blender), puestas con `matriz`."""
        cu = bpy.data.curves.new('letras', 'FONT')
        cu.body = cuerpo
        cu.size = tam
        cu.extrude = grueso / 2
        cu.align_x = 'CENTER'
        cu.align_y = 'CENTER'
        cu.resolution_u = 3
        ob = bpy.data.objects.new('letras', cu)
        bpy.context.scene.collection.objects.link(ob)
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        bpy.data.objects.remove(ob)
        bpy.data.curves.remove(cu)
        tmp = bmesh.new()
        tmp.from_mesh(me)
        bmesh.ops.transform(tmp, matrix=matriz, verts=tmp.verts)
        bmesh.ops.triangulate(tmp, faces=tmp.faces)
        bpy.data.meshes.remove(me)
        mapa = {}
        for v in tmp.verts:
            mapa[v] = self.bm.verts.new(v.co)
        caras = []
        for f in tmp.faces:
            try:
                caras.append(self.bm.faces.new([mapa[v] for v in f.verts]))
            except ValueError:
                pass
        tmp.free()
        self._pintar(caras, color)

    def malla(self, nombre, mat, padre):
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=1e-5)
        me = bpy.data.meshes.new(nombre)
        self.bm.to_mesh(me)
        self.bm.free()
        for p in me.polygons:
            p.use_smooth = False
        me.materials.append(mat)
        o = bpy.data.objects.new(nombre, me)
        bpy.context.scene.collection.objects.link(o)
        o.parent = padre
        return o


def totem(cerca, lejos, mat):
    W, D, H = 0.52, 0.36, 5.5
    z0 = 0.12
    p = Pieza()
    p.caja((0, 0, z0 / 2), (0.8, 0.6, z0), CONCRETO)
    p.caja((0, 0, z0 + H / 2), (W, D, H), ALUMINIO)
    # Juntas verticales oscuras en las cuatro aristas (lámina doblada).
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.caja((sx * (W / 2 - 0.006), sy * (D / 2 - 0.006), z0 + H / 2), (0.016, 0.016, H + 0.002), ALUMINIO_OSC)
    # Franja de zócalo y remate oscuro con el sensor arriba.
    p.caja((0, 0, z0 + 0.15), (W + 0.012, D + 0.012, 0.3), ALUMINIO_OSC)
    p.caja((0, 0, z0 + H + 0.05), (W + 0.04, D + 0.04, 0.1), REMATE)
    p.tubo(z0 + H + 0.1, z0 + H + 0.22, 0.07, 0.05, REMATE, seg=10)
    # «Aranjuez» en verde, de abajo hacia arriba, adelante y atrás.
    adelante = Matrix.Translation((0, -D / 2 - 0.004, z0 + 2.9)) @ Matrix.Rotation(math.radians(-90), 4, 'Y') @ Matrix.Rotation(math.radians(90), 4, 'X')
    atras = Matrix.Rotation(math.pi, 4, 'Z') @ adelante
    for m in (adelante, atras):
        p.texto('Aranjuez', m, 0.4, VERDE, grueso=0.012)
    # Tablero del mapa al lado: dos patas, marco azul oscuro y viserita.
    tx = 1.55
    for sx in (-0.4, 0.4):
        p.caja((tx + sx, 0, 0.95), (0.06, 0.06, 1.9), METAL_OSC)
    p.caja((tx, 0, 1.32), (0.96, 0.07, 1.24), AZUL_TABLERO)
    p.caja((tx, 0, 1.99), (1.04, 0.16, 0.04), AZUL_TABLERO)
    p.caja((tx, 0, 0.03), (1.0, 0.3, 0.06), CONCRETO)
    p.malla('totem', mat, cerca)

    q = Pieza()
    q.caja((0, 0, (H + z0) / 2), (W, D, H + z0), ALUMINIO)
    q.caja((0, -D / 2 - 0.004, z0 + 2.9), (0.2, 0.01, 2.0), VERDE)
    q.caja((tx, 0, 1.0), (0.96, 0.07, 2.0), AZUL_TABLERO)
    q.malla('totem_lejos', mat, lejos)


def paradero(cerca, lejos, mat):
    # Origen: medio del paradero a 0,6 m del sardinel; adelante (-Y) la calle.
    p = Pieza()
    yb = 0.5  # línea de los postes y el vidrio de atrás
    for sx in (-1.55, 1.55):
        p.caja((sx, yb, 1.3), (0.1, 0.1, 2.6), METAL)
        p.caja((sx, yb, 0.02), (0.22, 0.22, 0.04), METAL_OSC)
    # Techo curvo de policarbonato con viga de borde, en voladizo hacia la calle.
    seg = 6
    y0, y1 = -0.6, yb + 0.15
    prev = None
    for i in range(seg + 1):
        t = i / seg
        y = y0 + (y1 - y0) * t
        z = 2.55 + 0.12 * math.sin(math.pi * t)
        if prev:
            (ya, za) = prev
            mid = ((ya + y) / 2, (za + z) / 2)
            largo = math.hypot(y - ya, z - za)
            ang = math.atan2(z - za, y - ya)
            p.caja((0, mid[0], mid[1]), (3.5, largo + 0.01, 0.03), POLICARBONATO, giro=(ang, 0, 0))
        prev = (y, z)
    p.caja((0, y0, 2.53), (3.56, 0.08, 0.1), METAL_OSC)
    p.caja((0, y1, 2.53), (3.56, 0.08, 0.1), METAL_OSC)
    for sx in (-1.55, 1.55):
        p.barra((sx, yb, 2.5), (sx, y0 + 0.05, 2.5), 0.06, METAL)
    # Vidrio de atrás con travesaño.
    p.caja((0, yb + 0.02, 1.3), (3.0, 0.02, 1.9), VIDRIO)
    p.caja((0, yb + 0.02, 0.35), (3.0, 0.04, 0.05), METAL)
    p.caja((0, yb + 0.02, 2.24), (3.0, 0.04, 0.05), METAL)
    # Banca de lámina perforada (se lee como lámina gris) sobre ménsulas.
    p.caja((-0.25, yb - 0.22, 0.46), (2.1, 0.38, 0.04), METAL)
    for sx in (-1.1, 0.0, 0.6):
        p.caja((sx, yb - 0.1, 0.23), (0.05, 0.06, 0.46), METAL_OSC)
    # Mupi: caja de luz de doble cara en el costado (+X), mirando a lo largo del andén.
    p.caja((1.62, 0.15, 1.3), (0.16, 1.2, 1.86), METAL_OSC)
    p.caja((1.62, 0.15, 0.1), (0.2, 0.5, 0.2), METAL_OSC)
    # Placa azul de PARADERO en el borde del techo.
    p.caja((-1.0, y0 - 0.05, 2.72), (1.1, 0.03, 0.26), AZUL_PARADERO)
    placa = Matrix.Translation((-1.0, y0 - 0.068, 2.72)) @ Matrix.Rotation(math.radians(90), 4, 'X')
    p.texto('PARADERO', placa, 0.15, BLANCO, grueso=0.006)
    p.malla('paradero', mat, cerca)

    q = Pieza()
    for sx in (-1.55, 1.55):
        q.caja((sx, yb, 1.3), (0.1, 0.1, 2.6), METAL)
    q.caja((0, -0.05, 2.6), (3.5, 1.3, 0.1), POLICARBONATO)
    q.caja((0, yb + 0.02, 1.3), (3.0, 0.03, 1.9), VIDRIO)
    q.caja((1.62, 0.15, 1.3), (0.16, 1.2, 1.86), METAL_OSC)
    q.malla('paradero_lejos', mat, lejos)


def valla(cerca, lejos, mat):
    # Origen: al pie, sobre la losa de la azotea; el aviso mira a -Y (la calle).
    W, H, zb = 8.0, 3.0, 2.4
    p = Pieza()
    # Tablero: lámina por detrás con refuerzos, marco al frente.
    p.caja((0, 0.0, zb + H / 2), (W, 0.12, H), LAMINA)
    for z in (zb + 0.05, zb + H - 0.05):
        p.caja((0, -0.07, z), (W + 0.1, 0.04, 0.1), METAL_OSC)
    for x in (-W / 2 - 0.0, W / 2):
        p.caja((x, -0.07, zb + H / 2), (0.1, 0.04, H + 0.1), METAL_OSC)
    for z in (zb + 0.8, zb + 1.6, zb + 2.4):
        p.caja((0, 0.1, z), (W - 0.2, 0.08, 0.08), METAL_OSC)
    # Patas y riostras hacia atrás.
    for x in (-2.6, 2.6):
        p.caja((x, 0.25, (zb + H) / 2), (0.2, 0.25, zb + H), METAL)
        p.barra((x, 0.25, zb + 1.2), (x, 2.0, 0.05), 0.12, METAL)
        p.caja((x, 2.0, 0.05), (0.3, 0.3, 0.1), CONCRETO)
        p.caja((x, 0.25, 0.05), (0.45, 0.45, 0.1), CONCRETO)
    # Pasarela de rejilla adelante con baranda.
    p.caja((0, -0.55, zb - 0.06), (W, 0.8, 0.05), REJILLA)
    for x in (-2.6, 2.6):
        p.barra((x, 0.2, zb - 0.06), (x, -0.9, zb - 0.06), 0.08, METAL_OSC)
    for x in [i * 1.0 - 4.0 for i in range(9)]:
        p.caja((x, -0.93, zb + 0.45), (0.04, 0.04, 0.9), METAL_OSC)
    p.caja((0, -0.93, zb + 0.9), (W, 0.05, 0.05), METAL_OSC)
    # Tres reflectores arriba, en brazos hacia adelante.
    for x in (-2.7, 0.0, 2.7):
        p.barra((x, -0.05, zb + H), (x, -1.0, zb + H + 0.45), 0.05, METAL_OSC)
        p.caja((x, -1.05, zb + H + 0.45), (0.4, 0.22, 0.12), REMATE, giro=(math.radians(-35), 0, 0))
    p.malla('valla', mat, cerca)

    q = Pieza()
    q.caja((0, 0.0, zb + H / 2), (W, 0.12, H), LAMINA)
    for x in (-2.6, 2.6):
        q.caja((x, 0.25, (zb + H) / 2), (0.2, 0.25, zb + H), METAL)
    q.malla('valla_lejos', mat, lejos)


def armar(tipo='totem'):
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    for me in list(bpy.data.meshes):
        bpy.data.meshes.remove(me)
    sc = bpy.context.scene
    cerca = bpy.data.objects.new('cerca', None)
    lejos = bpy.data.objects.new('lejos', None)
    sc.collection.objects.link(cerca)
    sc.collection.objects.link(lejos)
    mat = material(f'{tipo}_calle')
    {'totem': totem, 'paradero': paradero, 'valla': valla}[tipo](cerca, lejos, mat)
    return {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'}


def exportar(tipo='totem'):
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
    print(armar('totem'))
