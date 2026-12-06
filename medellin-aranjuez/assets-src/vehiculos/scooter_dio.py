# Scooter del juego (public/models/vehiculos/scooter.glb): paso previo en
# Blender sobre "honda-smart-dio-z4-2006-1" de PhotoCanon (Sketchfab, ver
# ASSETS-CREDITS.md), que viene en gris de un solo material.
#
# Antes vehiculos.mjs pintaba el modelo triángulo por triángulo con zonas a
# ojo: los bordes quedaban en serrucho, el escudo de las piernas salía negro
# por dentro como si le faltara un pedazo y las llantas, medidas desde un eje
# puesto a mano, quedaban grises. Aquí Blender:
#   - suelda la carrocería y corta con planos rectos (bisect) donde cambia el
#     color, para que cada cara caiga entera de un lado;
#   - pone un material por zona: pintura (la colorea el juego; también el
#     escudo por dentro: la curva no tiene borde donde cortar), negro
#     (sillín, piso, bajos, espejos, puños, soportes),
#     metal (motor, escape, barras de la horquilla, amortiguador), caucho y
#     rin (cada rueda por la distancia de cada cara a su propio eje);
#   - voltea las normales hacia afuera (el modelo dependía del material de
#     dos caras: en el juego, de una cara, se veían huecos).
# El resultado va a .cache/vehiculos/dio_blender.glb y vehiculos.mjs lo
# procesa como cualquier otro (SOURCES.dio.blender.script).
#
# Uso:
#   blender --background --python assets-src/vehiculos/scooter_dio.py -- ENTRADA.glb SALIDA.glb [ARCHIVO.blend]
# o desde la consola de Blender:
#   import runpy; ns = runpy.run_path('<ruta>/scooter_dio.py', run_name='lib'); ns['preparar'](entrada, salida, blend)
#
# Marco del modelo original (Blender, sin escalar): largo en X con el frente
# en -X (la rueda de adelante en x = -5,6 y la de atrás en x = 5,1), ancho en
# Y, alto en Z (piso en z = 0,17); radio de las llantas, 1,96.

import math
import sys

import bmesh
import bpy
from mathutils import Vector

COLORES = {
    'pintura': (0.8, 0.8, 0.8),
    'negro': (0.025, 0.025, 0.028),
    'metal': (0.22, 0.22, 0.24),
    'caucho': (0.012, 0.012, 0.012),
    'rin': (0.5, 0.51, 0.53),
}

# Piezas sueltas del modelo (nombre del nodo -> material).
PIEZAS = {
    'pCylinder2': 'negro',  # espejos
    'pCylinder3': 'negro',
    'pCylinder10': 'metal',  # barras de la horquilla
    'pCylinder11': 'metal',
    'pCube18': 'negro',  # soportes del gato
    'pCube20': 'negro',
    'pCylinder18': 'metal',  # amortiguador
    'pCylinder19': 'metal',
    'pCube21': 'metal',
    'pCylinder20': 'metal',
    'pCube22': 'metal',  # motor y escape
    'pCylinder21': 'metal',
    'pCube23': 'metal',
    'pCylinder22': 'metal',
    'pCube24': 'metal',
}
RUEDAS = ('pCylinder12', 'pCylinder13')
CUERPO = 'polySurface1'

# Cortes de la carrocería (marco original).
SILLIN = {'z': 6.05, 'x0': 0.3, 'x1': 5.2}  # arriba de z, entre x0 y x1: el sillín
PISO = {'z': 3.8, 'x0': -3.4, 'x1': 2.6, 'nz': 0.55}  # caras hacia arriba bajo z
PUNOS = 2.2  # |y| desde donde el manubrio es puño
RIN = 0.68  # fracción del radio: hacia adentro, rin; hacia afuera, caucho


def limpiar():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for col in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for d in list(col):
            if d.users == 0:
                col.remove(d)


def material(nombre):
    m = bpy.data.materials.get(nombre) or bpy.data.materials.new(nombre)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*COLORES[nombre], 1)
    bsdf.inputs['Roughness'].default_value = 0.6 if nombre in ('pintura', 'rin', 'metal') else 0.85
    m.diffuse_color = (*COLORES[nombre], 1)
    return m


def base(nombre):
    return nombre.split('_lambert')[0]


def normales_afuera(bm, centro_eje):
    """Normales coherentes y hacia afuera de la línea central del modelo (eje X a la altura z)."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # Si la mayoría (por área) mira hacia adentro, se voltea todo.
    s = 0.0
    for f in bm.faces:
        c = f.calc_center_median()
        r = Vector((0.0, c.y, c.z - centro_eje))
        s += f.calc_area() * f.normal.dot(r)
    if s < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)


def pintar_cuerpo(obj, mats):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.transform(obj.matrix_world)
    obj.matrix_world.identity()
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    # Cortes rectos donde cambia el color.
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    for co, no in (
        ((0, 0, SILLIN['z']), (0, 0, 1)),
        ((SILLIN['x0'], 0, 0), (1, 0, 0)),
        ((SILLIN['x1'], 0, 0), (1, 0, 0)),
        ((0, PUNOS, 0), (0, 1, 0)),
        ((0, -PUNOS, 0), (0, 1, 0)),
    ):
        r = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, dist=1e-4)
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    normales_afuera(bm, 4.5)
    idx = {k: i for i, k in enumerate(mats)}
    for f in bm.faces:
        c = f.calc_center_median()
        n = f.normal
        m = 'pintura'
        if c.z > SILLIN['z'] and SILLIN['x0'] < c.x < SILLIN['x1']:
            m = 'negro'
        elif n.z > PISO['nz'] and c.z < PISO['z'] and PISO['x0'] < c.x < PISO['x1']:
            m = 'negro'
        elif abs(c.y) > PUNOS:
            m = 'negro'
        elif n.z < -0.6 and c.z < 3.2:
            m = 'negro'
        f.material_index = idx[m]
    bm.to_mesh(obj.data)
    bm.free()


def pintar_rueda(obj, mats):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.transform(obj.matrix_world)
    obj.matrix_world.identity()
    xs = [v.co.x for v in bm.verts]
    zs = [v.co.z for v in bm.verts]
    cx, cz = (min(xs) + max(xs)) / 2, (min(zs) + max(zs)) / 2
    radio = max(max(xs) - min(xs), max(zs) - min(zs)) / 2
    normales_afuera(bm, cz)
    idx = {k: i for i, k in enumerate(mats)}
    for f in bm.faces:
        c = f.calc_center_median()
        f.material_index = idx['caucho' if math.hypot(c.x - cx, c.z - cz) > radio * RIN else 'rin']
    bm.to_mesh(obj.data)
    bm.free()
    return cx, cz, radio


def pintar_pieza(obj, mats, nombre):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.transform(obj.matrix_world)
    obj.matrix_world.identity()
    zs = [v.co.z for v in bm.verts] or [0]
    normales_afuera(bm, (min(zs) + max(zs)) / 2)
    i = list(mats).index(nombre)
    for f in bm.faces:
        f.material_index = i
    bm.to_mesh(obj.data)
    bm.free()


def preparar(entrada, salida, blend=None):
    limpiar()
    bpy.ops.import_scene.gltf(filepath=entrada)
    mats = list(COLORES)
    # Cada malla al mundo, sin padres (el importador las cuelga de vacíos girados).
    mallas = [o for o in bpy.data.objects if o.type == 'MESH']
    mundo = {o.name: o.matrix_world.copy() for o in mallas}
    for o in mallas:
        o.parent = None
        o.matrix_world = mundo[o.name]
    for o in mallas:
        b = base(o.name)
        o.data = o.data.copy()
        o.data.materials.clear()
        for k in mats:
            o.data.materials.append(material(k))
        if b == CUERPO:
            pintar_cuerpo(o, mats)
        elif b in RUEDAS:
            cx, cz, r = pintar_rueda(o, mats)
            print('rueda', b, 'centro', round(cx, 2), round(cz, 2), 'radio', round(r, 2))
        else:
            pintar_pieza(o, mats, PIEZAS.get(b, 'metal'))
        o.name = b
        o.data.name = b
    # Sin los vacíos del importador (las mallas quedaron en el mundo).
    for o in list(bpy.data.objects):
        if o.type != 'MESH':
            bpy.data.objects.remove(o, do_unlink=True)
    if blend:
        bpy.ops.wm.save_as_mainfile(filepath=blend, copy=True)
    bpy.ops.export_scene.gltf(filepath=salida, export_format='GLB', export_apply=True, export_materials='EXPORT', export_normals=True, export_texcoords=False)
    caras = {k: 0 for k in mats}
    for o in bpy.data.objects:
        if o.type == 'MESH':
            for p in o.data.polygons:
                caras[o.data.materials[p.material_index].name.split('.')[0]] += 1
    print('scooter_dio: caras por material', caras)


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else []
    if len(argv) >= 2:
        preparar(argv[0], argv[1], argv[2] if len(argv) > 2 else None)
