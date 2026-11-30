# Monumento del Parque de Aranjuez (versión estilizada, no copia la obra).
# Se corre dentro de Blender (Scripting o MCP): rehace los objetos de
# monumento_parque.blend y exporta public/models/utileria/monumento_parque.glb.
#   import runpy; ns = runpy.run_path('<ruta>/monumento_parque.py', run_name='lib')
#   ns['armar'](); ns['exportar']()
# Después: node scripts/assets/comprimir.mjs public/models/utileria/monumento_parque.glb
#
# Referencia (observación en Street View, solo para mirar): escultura metálica
# de dos figuras con los brazos en alto soltando palomas, sobre un pedestal de
# piedra rosada (#B98C7A) con placa. Aquí: pedestal escalonado con molduras y
# paneles, placa de bronce al frente (-Y de Blender) y dos figuras de bronce
# hechas con el modificador Skin, con palomas blancas que salen de las manos.
#
# Niveles: 'cerca' (detalle completo) y 'lejos' (figuras diezmadas, pedestal
# sin paneles) para el LOD del juego (render/props.js).
import math
import os
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

BASE = os.path.dirname(bpy.data.filepath) if bpy.data.filepath else os.getcwd()
GLB = os.path.normpath(os.path.join(BASE, '..', '..', 'public', 'models', 'utileria', 'monumento_parque.glb'))

rng = random.Random(9204)


def srgb(h):
    """'#RRGGBB' → color lineal (los atributos de color van en lineal)."""
    out = []
    for i in (1, 3, 5):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return out


PIEDRA = srgb('#B98C7A')
PIEDRA_OSC = srgb('#9C7262')
GRADA = srgb('#A9A49A')
BRONCE = srgb('#6B5A48')
PALOMA = srgb('#E9E6DE')
LETRAS = srgb('#A88A5C')


# ---------------------------------------------------------------- materiales

def material(nombre, rough, metal):
    m = bpy.data.materials.get(nombre) or bpy.data.materials.new(nombre)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Col'
    nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    return m


M_PIEDRA = material('monumento_piedra', 0.85, 0.0)
# Metal a medias: con más metal la figura queda negra de noche, sin reflejos.
M_BRONCE = material('monumento_bronce', 0.45, 0.55)
M_PALOMA = material('monumento_paloma', 0.6, 0.0)
# Alas y cola son láminas: se ven por los dos lados (glTF doubleSided).
M_PALOMA.use_backface_culling = False


# ---------------------------------------------------------------- utilidades

def caja(bm, x0, x1, y0, y1, z0, z1, color, bisel=0.0):
    """Caja con bisel opcional en las aristas; pinta las caras nuevas."""
    nuevo = bmesh.ops.create_cube(bm, size=1.0)['verts']
    for v in nuevo:
        v.co.x = x0 if v.co.x < 0 else x1
        v.co.y = y0 if v.co.y < 0 else y1
        v.co.z = z0 if v.co.z < 0 else z1
    caras = list({f for v in nuevo for f in v.link_faces})
    if bisel > 0:
        aristas = list({e for f in caras for e in f.edges})
        res = bmesh.ops.bevel(bm, geom=aristas, offset=bisel, segments=1, affect='EDGES', profile=0.5)
        caras = list(set(caras) | set(res['faces']))
        caras = [f for f in caras if f.is_valid]
    for f in caras:
        f[bm.faces.layers.int['tono']] = len(color_tabla)
    color_tabla.append(color)
    return caras


def objeto(nombre, me, padre, mats):
    o = bpy.data.objects.new(nombre, me)
    bpy.context.scene.collection.objects.link(o)
    o.parent = padre
    for m in mats:
        o.data.materials.append(m)
    return o


def pintar(me, fn):
    """fn(poly, loop_vertex_co, normal) → (r, g, b). Escribe el atributo 'Col'."""
    if 'Col' in me.color_attributes:
        me.color_attributes.remove(me.color_attributes['Col'])
    at = me.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
    for p in me.polygons:
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            r, g, b = fn(p, co)
            at.data[li].color = (min(1, max(0, r)), min(1, max(0, g)), min(1, max(0, b)), 1)


def tris(me):
    return sum(len(p.vertices) - 2 for p in me.polygons)


# ---------------------------------------------------------------- pedestal

color_tabla = []


def pedestal(detalle):
    global color_tabla
    color_tabla = []
    bm = bmesh.new()
    bm.faces.layers.int.new('tono')
    s = 1.0
    b = 0.012 if detalle else 0.0
    # Gradas de piedra gris.
    caja(bm, -1.1, 1.1, -1.1, 1.1, 0.0, 0.16, GRADA, b)
    caja(bm, -0.95, 0.95, -0.95, 0.95, 0.16, 0.31, GRADA, b)
    # Zócalo con moldura.
    caja(bm, -0.8, 0.8, -0.8, 0.8, 0.31, 0.52, PIEDRA_OSC, b)
    caja(bm, -0.74, 0.74, -0.74, 0.74, 0.52, 0.6, PIEDRA, b)
    # Fuste.
    fuste = caja(bm, -0.66, 0.66, -0.66, 0.66, 0.6, 2.08, PIEDRA, 0)
    # Cornisa en dos pasos y remate.
    caja(bm, -0.72, 0.72, -0.72, 0.72, 2.08, 2.16, PIEDRA, b)
    caja(bm, -0.8, 0.8, -0.8, 0.8, 2.16, 2.28, PIEDRA_OSC, b)
    caja(bm, -0.74, 0.74, -0.74, 0.74, 2.28, 2.36, PIEDRA, b)
    if detalle:
        # Paneles rehundidos en las cuatro caras del fuste.
        lados = [f for f in fuste if f.is_valid and abs(f.normal.z) < 0.5]
        res = bmesh.ops.inset_individual(bm, faces=lados, thickness=0.1, depth=0)
        res = bmesh.ops.inset_individual(bm, faces=lados, thickness=0.0, depth=-0.025)
        tono = bm.faces.layers.int['tono']
        for f in lados:
            f[tono] = len(color_tabla)
        color_tabla.append(PIEDRA_OSC)
    # Placa de bronce al frente (-Y) con renglones de letras en relieve. Va
    # con el material mate de la piedra: una placa plana y metálica refleja el
    # cielo y se ve plateada.
    caja(bm, -0.36, 0.36, -0.7, -0.66, 1.05, 1.5, BRONCE, 0.008 if detalle else 0)
    if detalle:
        for i, (ancho, z) in enumerate(((0.26, 1.41), (0.22, 1.35), (0.25, 1.29), (0.2, 1.23), (0.12, 1.14))):
            caja(bm, -ancho, ancho, -0.706, -0.7, z - (0.016 if i == 0 else 0.011), z + (0.016 if i == 0 else 0.011), LETRAS)
    me = bpy.data.meshes.new('pedestal' if detalle else 'pedestal_lejos')
    bm.to_mesh(me)
    bm.free()
    tono = me.attributes['tono'].data
    for p in me.polygons:
        p.use_smooth = False

    def color(p, co):
        base = color_tabla[tono[p.index].value]
        # Veteado suave y sombra de contacto abajo.
        h = math.sin(co.x * 7.1 + co.z * 3.3) * math.sin(co.y * 5.7 - co.z * 2.1)
        k = 1 + 0.06 * h
        if base is BRONCE or base is LETRAS:
            k = 1.0
        if co.z < 0.02:
            k *= 0.8
        return [c * k for c in base]

    pintar(me, color)
    me.attributes.remove(me.attributes['tono'])
    return me


# ---------------------------------------------------------------- figuras

def figura(huesos, radios, raiz=0):
    """Malla Skin a partir de un esqueleto (lista de puntos y aristas)."""
    me = bpy.data.meshes.new('esqueleto')
    me.from_pydata([Vector(p) for p, _ in huesos], radios, [])
    o = bpy.data.objects.new('esqueleto', me)
    bpy.context.scene.collection.objects.link(o)
    sk = o.modifiers.new('skin', 'SKIN')
    sk.use_smooth_shade = True
    sk.branch_smoothing = 0.35
    sv = me.skin_vertices[0].data
    for i, (_, r) in enumerate(huesos):
        sv[i].radius = r if isinstance(r, tuple) else (r, r)
    sv[raiz].use_root = True
    sub = o.modifiers.new('sub', 'SUBSURF')
    sub.levels = 2
    sub.render_levels = 2
    # La subdivisión 2 da la curva limpia; el diezmado deja un tercio de los
    # triángulos sin que se note el facetado con sombreado suave.
    dec = o.modifiers.new('dec', 'DECIMATE')
    dec.ratio = 0.33
    dg = bpy.context.evaluated_depsgraph_get()
    ev = o.evaluated_get(dg)
    out = bpy.data.meshes.new_from_object(ev)
    bpy.data.objects.remove(o)
    bpy.data.meshes.remove(me)
    return out


def persona(alto, falda, inclinacion, giro, dx, dy):
    """Figura estilizada de pie con los brazos en alto (unidades: m).

    Devuelve la malla y la punta de los dedos de cada mano (donde se posan
    las palomas)."""
    a = alto / 2.25
    P = []
    E = []

    def n(x, y, z, r):
        P.append(((x * a, y * a, z * a), (r[0] * a, r[1] * a) if isinstance(r, tuple) else r * a))
        return len(P) - 1

    # Tronco, cuello y cabeza (ella: cintura más fina, cadera más ancha).
    pel = n(0, 0, 1.0, (0.19, 0.13) if falda else (0.16, 0.11))
    cin = n(0, 0.01, 1.25, (0.115, 0.085) if falda else (0.135, 0.09))
    pec = n(0, 0.02, 1.5, (0.15, 0.11) if falda else (0.18, 0.115))
    hom = n(0, 0.03, 1.69, (0.17, 0.08) if falda else (0.21, 0.09))
    cue = n(0, 0.04, 1.79, 0.042)
    bar = n(0, 0.03, 1.87, (0.06, 0.07))
    cab = n(0, 0.05, 1.96, (0.088, 0.1))
    tope = n(0, 0.06, 2.06, 0.055)
    E += [(pel, cin), (cin, pec), (pec, hom), (hom, cue), (cue, bar), (bar, cab), (cab, tope)]
    if falda:
        # Moño atrás.
        mono = n(0, 0.16, 2.0, 0.05)
        E.append((cab, mono))
    manos = []
    for s in (-1, 1):
        # Piernas; con falda, el muslo y el ruedo forman una campana.
        if falda:
            cad = n(0.1 * s, 0, 0.95, (0.17, 0.14))
            ruedo = n(0.13 * s, 0.02, 0.6, (0.16, 0.14))
            pan = n(0.11 * s, 0.02, 0.5, 0.045)
            E += [(pel, cad), (cad, ruedo), (ruedo, pan)]
        else:
            cad = n(0.09 * s, 0, 0.95, 0.1)
            rod = n(0.11 * s, 0.02, 0.52, 0.06)
            pan = n(0.115 * s, 0.03, 0.36, 0.055)
            E += [(pel, cad), (cad, rod), (rod, pan)]
        tob = n(0.12 * s, 0.0, 0.08, 0.035)
        pie = n(0.13 * s, -0.14, 0.03, (0.045, 0.03))
        E += [(pan, tob), (tob, pie)]
        # Brazos en V hacia arriba y un poco adelante, palma abierta.
        hb = n(0.2 * s, 0.03, 1.67, 0.055)
        cod = n(0.36 * s, 0.0, 1.97, 0.042)
        mun = n(0.47 * s, -0.05, 2.24, 0.03)
        pal = n(0.5 * s, -0.06, 2.32, (0.04, 0.018))
        ded = n(0.52 * s, -0.06, 2.41, (0.03, 0.012))
        pul = n(0.47 * s, -0.1, 2.35, 0.013)
        E += [(hom, hb), (hb, cod), (cod, mun), (mun, pal), (pal, ded), (pal, pul)]
        manos.append(ded)
    me = figura(P, E, raiz=pel)
    m = Matrix.Translation((dx, dy, 0)) @ Matrix.Rotation(giro, 4, 'Z') @ Matrix.Rotation(inclinacion, 4, 'X')
    me.transform(m)
    return me, [m @ Vector(P[i][0]) for i in manos]


def paloma(bm, pos, rumbo, alas, escala):
    """Paloma estilizada: cuerpo, cabeza, cola y dos alas abiertas (bmesh)."""
    m = Matrix.Translation(pos) @ Matrix.Rotation(rumbo, 4, 'Z') @ Matrix.Scale(escala, 4)
    v = []
    cuerpo = bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=0.5, matrix=m @ Matrix.Diagonal((0.09, 0.18, 0.08, 1)))
    cabeza = bmesh.ops.create_uvsphere(bm, u_segments=6, v_segments=4, radius=0.5, matrix=m @ Matrix.Translation((0, -0.1, 0.05)) @ Matrix.Diagonal((0.05, 0.06, 0.05, 1)))
    v += cuerpo['verts'] + cabeza['verts']
    # Cola en abanico.
    t0 = bm.verts.new(m @ Vector((0, 0.06, 0.0)))
    t1 = bm.verts.new(m @ Vector((-0.05, 0.17, 0.02)))
    t2 = bm.verts.new(m @ Vector((0.05, 0.17, 0.02)))
    bm.faces.new((t0, t1, t2))
    # Alas (láminas de una cara; el material es de dos caras): dos tramos por lado, levantadas según 'alas' (rad).
    for s in (-1, 1):
        r0 = bm.verts.new(m @ Vector((0.03 * s, -0.04, 0.02)))
        r1 = bm.verts.new(m @ Vector((0.03 * s, 0.05, 0.02)))
        c = math.cos(alas)
        z = math.sin(alas)
        e0 = bm.verts.new(m @ Vector((0.16 * s * c, -0.03, 0.02 + 0.16 * z)))
        e1 = bm.verts.new(m @ Vector((0.16 * s * c, 0.07, 0.02 + 0.16 * z)))
        p0 = bm.verts.new(m @ Vector((0.3 * s * c, 0.0, 0.02 + 0.3 * z - 0.03)))
        p1 = bm.verts.new(m @ Vector((0.28 * s * c, 0.09, 0.02 + 0.28 * z - 0.03)))
        for q in ((r0, r1, e1, e0), (e0, e1, p1, p0)):
            bm.faces.new(q if s > 0 else q[::-1])


# ---------------------------------------------------------------- armado

def armar():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    for me in list(bpy.data.meshes):
        bpy.data.meshes.remove(me)
    sc = bpy.context.scene
    cerca = bpy.data.objects.new('cerca', None)
    lejos = bpy.data.objects.new('lejos', None)
    sc.collection.objects.link(cerca)
    sc.collection.objects.link(lejos)
    top = 2.36

    # Figuras: él más alto, ella con falda; espalda con espalda en diagonal,
    # cuerpos inclinados hacia atrás mirando al cielo.
    f1, p1 = persona(2.3, False, -0.1, math.radians(-14), -0.2, 0.08)
    f2, p2 = persona(2.12, True, -0.12, math.radians(16), 0.22, -0.06)
    bm = bmesh.new()
    for f in (f1, f2):
        f.transform(Matrix.Translation((0, 0, top)))
        bm.from_mesh(f)
        bpy.data.meshes.remove(f)
    # Base de bronce bajo los pies.
    bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=0.62, radius2=0.6, depth=0.05,
                          matrix=Matrix.Translation((0, 0, top + 0.025)))
    esc = bpy.data.meshes.new('escultura')
    bm.to_mesh(esc)
    bm.free()

    def bronce(p, co):
        # Pátina: más oscuro en las caras hacia abajo, brillo leve arriba.
        k = 0.78 + 0.32 * max(0.0, p.normal.z) + 0.05 * math.sin(co.z * 23 + co.x * 9)
        verde = 0.05 * max(0.0, p.normal.z)
        return [BRONCE[0] * k, BRONCE[1] * k + verde * 0.12, BRONCE[2] * k + verde * 0.08]

    pintar(esc, bronce)
    for p in esc.polygons:
        p.use_smooth = True
    o_esc = objeto('escultura', esc, cerca, [M_BRONCE])

    # Palomas: una posada en los dedos de cada mano, alzando vuelo, y dos
    # más arriba, unidas por una varilla corta a la paloma de la mano.
    manos = [v + Vector((0, 0, top)) for v in p1 + p2]
    bm = bmesh.new()
    vuelo = [
        (manos[0] + Vector((0, 0, 0.06)), 0.5, 0.55, 1.0),
        (manos[1] + Vector((0, 0, 0.06)), -0.4, 0.75, 1.0),
        (manos[2] + Vector((0, 0, 0.06)), 2.3, 0.5, 0.95),
        (manos[3] + Vector((0, 0, 0.06)), -2.5, 0.8, 0.95),
    ]
    for i, d, rumbo, alas in ((1, Vector((0.12, -0.1, 0.32)), 1.2, 0.95), (2, Vector((0.08, 0.12, 0.3)), -1.8, 0.35)):
        vuelo.append((vuelo[i][0] + d, rumbo, alas, 0.9))
    for pos, rumbo, alas, esc_ in vuelo:
        paloma(bm, pos, rumbo, alas, esc_)
    for i, j in ((1, 4), (2, 5)):
        a0 = vuelo[i][0] + Vector((0, 0, 0.03))
        d = vuelo[j][0] - Vector((0, 0, 0.03)) - a0
        res = bmesh.ops.create_cone(bm, cap_ends=False, segments=5, radius1=0.007, radius2=0.007, depth=d.length,
                                    matrix=Matrix.Translation(a0 + d / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4())
        for f in {f for v in res['verts'] for f in v.link_faces}:
            f.material_index = 1
    pal = bpy.data.meshes.new('palomas')
    bm.to_mesh(pal)
    bm.free()
    pintar(pal, lambda p, co: BRONCE if p.material_index == 1 else [c * (0.92 + 0.08 * max(0, p.normal.z)) for c in PALOMA])
    o_pal = objeto('palomas', pal, cerca, [M_PALOMA, M_BRONCE])

    o_ped = objeto('pedestal', pedestal(True), cerca, [M_PIEDRA])

    # Nivel lejano: copias diezmadas.
    def diezmada(src, nombre, ratio, mats):
        me = src.data.copy()
        me.name = nombre
        o = objeto(nombre, me, lejos, mats)
        d = o.modifiers.new('dec', 'DECIMATE')
        d.ratio = ratio
        dg = bpy.context.evaluated_depsgraph_get()
        out = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
        o.modifiers.clear()
        o.data = out
        bpy.data.meshes.remove(me)
        return o

    diezmada(o_esc, 'escultura_lejos', 0.12, [M_BRONCE])
    diezmada(o_pal, 'palomas_lejos', 0.3, [M_PALOMA, M_BRONCE])
    objeto('pedestal_lejos', pedestal(False), lejos, [M_PIEDRA])

    alto = max((o.matrix_world @ v.co).z for o in cerca.children for v in o.data.vertices)
    sc['size'] = [2.2, round(alto, 2), 2.2]
    info = {o.name: tris(o.data) for o in bpy.data.objects if o.type == 'MESH'}
    return info


def exportar():
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.export_scene.gltf(filepath=GLB, export_format='GLB', export_yup=True, export_apply=True,
                              use_selection=False, export_vertex_color='MATERIAL', export_extras=False,
                              export_normals=True, export_texcoords=False)
    return GLB


if __name__ == '__main__':
    print(armar())
