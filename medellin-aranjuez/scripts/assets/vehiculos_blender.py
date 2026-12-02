# Paso previo en Blender para modelos de vehículos muy densos (scripts/assets/vehiculos.mjs).
#
# Algunos GLB de Sketchfab vienen como triángulos sueltos de un solo material
# con textura (p. ej. "125cc Naked Motorcycle", 189.000 triángulos): la
# simplificación de vehiculos.mjs no puede juntarlos sin perder las UV. Aquí
# Blender suelda los vértices repetidos y reduce la malla con Decimate
# (conserva UV y textura); el resultado va a .cache/vehiculos/<clave>.glb y
# vehiculos.mjs lo procesa como cualquier otro.
#
# Uso (Blender 4.2 o más nuevo):
#   blender --background --python scripts/assets/vehiculos_blender.py -- ENTRADA.glb SALIDA.glb RATIO INCLINAR [MATERIAL_A_QUITAR ...]
# o desde la consola de Blender: decimar(entrada, salida, ratio, quitar=[...], inclinar=grados).
# INCLINAR (grados, giro sobre X): endereza un modelo que viene apoyado en el gato.

import math
import sys

import bpy
from mathutils import Matrix


def limpiar():
    """Escena vacía sin tocar las preferencias (en el Blender abierto no se cae el complemento MCP)."""
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coleccion in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for d in list(coleccion):
            if d.users == 0:
                coleccion.remove(d)


def decimar(entrada, salida, ratio, quitar=(), inclinar=0.0):
    limpiar()
    bpy.ops.import_scene.gltf(filepath=entrada)
    # Mallas con un material de la lista (planos de piso, etc.): fuera.
    for o in list(bpy.data.objects):
        if o.type == 'MESH' and any(m and m.name.split('.')[0] in quitar for m in o.data.materials):
            bpy.data.objects.remove(o, do_unlink=True)
    mallas = [o for o in bpy.data.objects if o.type == 'MESH']
    antes = sum(len(o.data.polygons) for o in mallas)
    bpy.ops.object.select_all(action='DESELECT')
    for o in mallas:
        o.select_set(True)
    bpy.context.view_layer.objects.active = mallas[0]
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    # Giro en el marco del mundo (el importador deja los objetos en cuaterniones).
    obj.matrix_world = Matrix.Rotation(math.radians(inclinar), 4, 'X') @ obj.matrix_world
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # Soldar lo que coincide (sin unir piezas distintas).
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=1e-5, use_unselected=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    mod = obj.modifiers.new('reducir', 'DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    despues = len(obj.data.polygons)
    bpy.ops.export_scene.gltf(filepath=salida, export_format='GLB', export_apply=True, export_yup=True)
    print(f'vehiculos_blender: {antes} → {despues} triángulos → {salida}')
    return antes, despues


if __name__ == '__main__' and '--' in sys.argv:
    args = sys.argv[sys.argv.index('--') + 1 :]
    decimar(args[0], args[1], float(args[2]), args[4:], float(args[3]))
