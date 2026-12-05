# Buses de Medellín modelados para el juego: el bus urbano de las rutas del
# barrio (carrocería tipo padrón de piso alto, el de las empresas de la
# ciudad) y el Metroplús articulado (bus de gas de 18 m con fuelle). Se corre
# dentro de Blender (Scripting o MCP) y exporta a public/models/vehiculos/:
#   import runpy; ns = runpy.run_path('<ruta>/buses.py', run_name='lib')
#   ns['armar']('bus');       ns['exportar']('bus')        # bus_urbano.glb
#   ns['armar']('metroplus'); ns['exportar']('metroplus')  # metroplus.glb
# Después: node scripts/assets/comprimir.mjs public/models/vehiculos/<archivo>.glb
#
# Formato que entiende VehicleView (render/vehicleMesh.js, ver
# scripts/assets/vehiculos.mjs): metros, piso en z = 0, centrado, frente a +Y
# de Blender (-Z del juego); nodo "carroceria" con una malla por material
# nombrada con su clave (pintura, vidrio, negro, gris, faro, stop,
# direccional, caucho, rin, detalle...) y una rueda por nodo
# ("rueda_del_izq"...) con el origen en el eje. "pintura" la colorea el juego
# (el color de la empresa o el verde del Metroplús); "detalle" trae color por
# vértice (blanco del techo, placas, asientos).
#
# El Metroplús trae además el nodo "remolque" (la parte de atrás) con el
# origen en la tornamesa: el juego lo arrastra detrás del cuerpo de adelante
# con su propio ángulo y gira sus ruedas ("remolque_rueda_izq/der").
#
# Medidas a ojo, de buses que se ven en las calles de Medellín (sin marcas ni
# logos: el letrero de ruta, la empresa y el nombre los pinta el juego).
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

BASE = os.path.dirname(bpy.data.filepath) if bpy.data.filepath else os.getcwd()
SALIDA = os.path.normpath(os.path.join(BASE, '..', '..', 'public', 'models', 'vehiculos'))
ARCHIVO = {'bus': 'bus_urbano', 'metroplus': 'metroplus'}

BLANCO = '#F2F2EE'
GRIS_CLARO = '#B9BEC2'
NEGRO = '#151618'
PLACA = '#F4F4F0'
ASIENTO = '#2F4F7A'
VERDE = '#5DA832'
AZUL = '#1D4E89'

# Color de muestra de cada clave (en el juego casi todas se cambian por su material).
MUESTRA = {'pintura': AZUL, 'vidrio': '#10181D', 'negro': NEGRO, 'gris': '#3B3E42', 'faro': '#F4F1E0',
           'stop': '#C0151B', 'direccional': '#E08A1A', 'caucho': '#161616', 'rin': '#AEB2B6',
           'plastico': '#232426', 'detalle': BLANCO}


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
    attr = next((n for n in nt.nodes if n.type == 'VERTEX_COLOR'), None) or nt.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    nt.links.new(attr.outputs['Color'], b.inputs['Base Color'])
    return m


class Cuerpo:
    """Mallas por material de una pieza (carrocería, rueda, remolque)."""

    def __init__(self):
        self.bms = {}

    def _bm(self, mat):
        if mat not in self.bms:
            bm = bmesh.new()
            self.bms[mat] = (bm, bm.loops.layers.float_color.new('Col'))
        return self.bms[mat]

    def _pintar(self, mat, caras, color):
        bm, col = self._bm(mat)
        c = lineal(color or MUESTRA.get(mat, BLANCO))
        for f in caras:
            for lp in f.loops:
                lp[col] = c

    def caja(self, mat, centro, tam, color=None, giro=(0.0, 0.0, 0.0)):
        bm, _ = self._bm(mat)
        rx, ry, rz = giro
        m = Matrix.Translation(Vector(centro)) @ Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X') @ Matrix.Diagonal((*tam, 1.0))
        r = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
        self._pintar(mat, {f for v in r['verts'] for f in v.link_faces}, color)

    def caja_y(self, mat, x0, x1, y0, y1, z0, z1, color=None):
        self.caja(mat, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), color)

    def cilindro_x(self, mat, centro, radio, ancho, color=None, seg=16):
        """Cilindro con el eje en X (ruedas, rines)."""
        bm, _ = self._bm(mat)
        cx, cy, cz = centro
        a = [bm.verts.new((cx - ancho / 2, cy + radio * math.cos(2 * math.pi * i / seg), cz + radio * math.sin(2 * math.pi * i / seg))) for i in range(seg)]
        b = [bm.verts.new((cx + ancho / 2, cy + radio * math.cos(2 * math.pi * i / seg), cz + radio * math.sin(2 * math.pi * i / seg))) for i in range(seg)]
        caras = [bm.faces.new((a[i], b[i], b[(i + 1) % seg], a[(i + 1) % seg])) for i in range(seg)]
        caras.append(bm.faces.new(a))
        caras.append(bm.faces.new(list(reversed(b))))
        self._pintar(mat, caras, color)

    def barra(self, mat, a, b, grueso, color=None):
        bm, _ = self._bm(mat)
        a = Vector(a)
        b = Vector(b)
        d = b - a
        q = Vector((0, 0, 1)).rotation_difference(d.normalized())
        m = Matrix.Translation((a + b) / 2) @ q.to_matrix().to_4x4() @ Matrix.Diagonal((grueso, grueso, d.length, 1.0))
        r = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
        self._pintar(mat, {f for v in r['verts'] for f in v.link_faces}, color)

    def mallas(self, prefijo, padre):
        for mat, (bm, _) in self.bms.items():
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
            me = bpy.data.meshes.new(f'{prefijo}_{mat}')
            bm.to_mesh(me)
            bm.free()
            for p in me.polygons:
                p.use_smooth = False
            me.materials.append(material(mat))
            o = bpy.data.objects.new(f'{prefijo}_{mat}', me)
            bpy.context.scene.collection.objects.link(o)
            o.parent = padre
        self.bms = {}


def vacio(nombre, padre=None, pos=(0.0, 0.0, 0.0)):
    o = bpy.data.objects.new(nombre, None)
    bpy.context.scene.collection.objects.link(o)
    o.parent = padre
    o.location = pos
    return o


def rueda(nombre, padre, pos, radio, ancho, doble=False, prefijo=None):
    """Rueda con el origen en el eje: llanta, rin con tuercas y (atrás) llanta doble."""
    n = vacio(nombre, padre, pos)
    c = Cuerpo()
    lado = 1 if pos[0] > 0 else -1
    if doble:
        for dx in (-ancho * 0.52, ancho * 0.52):
            c.cilindro_x('caucho', (dx, 0, 0), radio, ancho * 0.96)
    else:
        c.cilindro_x('caucho', (0, 0, 0), radio, ancho)
    afuera = lado * (ancho * (1.02 if doble else 0.5))
    c.cilindro_x('rin', (afuera, 0, 0), radio * 0.58, 0.03)
    # Cubo y tuercas metidos en el rin (no sobresalen de la llanta).
    c.cilindro_x('gris', (afuera - lado * 0.01, 0, 0), radio * 0.2, 0.04, seg=8)
    for i in range(8):
        a = 2 * math.pi * i / 8
        c.caja('gris', (afuera, radio * 0.38 * math.cos(a), radio * 0.38 * math.sin(a)), (0.025, 0.035, 0.035))
    c.mallas(prefijo or nombre, n)
    return n


def limpiar():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coleccion in (bpy.data.meshes, bpy.data.materials, bpy.data.curves):
        for d in list(coleccion):
            if d.users == 0:
                coleccion.remove(d)


# ----------------------------------------------------------------- piezas comunes
def costado(c, y0, y1, W, zp, zv0, zv1, zt, arcos, puertas, cada=1.25, lados=(-1, 1), y_ok=None):
    """Caja del cuerpo de y0 a y1: faldón de pintura con arcos de rueda, franja
    de ventanas (vidrio sobre fondo negro, con parales) y techo. `arcos`:
    [(y, radio)]; `puertas`: [(lado, y0, y1)] (vidrio de piso a techo)."""
    # Faldón: de zp a zv0, partido donde van las ruedas.
    cortes = sorted((y - r - 0.08, y + r + 0.08) for y, r in arcos)
    ys = [y0]
    for a, b in cortes:
        ys += [a, b]
    ys.append(y1)
    for i in range(0, len(ys), 2):
        if ys[i + 1] - ys[i] > 0.01:
            c.caja_y('pintura', -W / 2, W / 2, ys[i], ys[i + 1], zp, zv0)
    for (a, b), (y, r) in zip(cortes, sorted(arcos)):
        top = r * 2 + 0.12
        c.caja_y('pintura', -W / 2, W / 2, a, b, top, zv0)
        # Pozo de la rueda (oscuro, entre las llantas).
        c.caja_y('negro', -W / 2 + 0.32, W / 2 - 0.32, a, b, 0.3, top)
        # Guardabarros: ceja negra sobre el arco.
        for s in lados:
            c.caja_y('negro', s * W / 2 - 0.02, s * W / 2 + 0.02, a, b, top - 0.06, top)
    # Franja de ventanas: fondo negro un poco adentro y techo blanco.
    c.caja_y('negro', -W / 2 + 0.01, W / 2 - 0.01, y0, y1, zv0, zv1)
    c.caja_y('detalle', -W / 2, W / 2, y0, y1, zv1, zt, BLANCO)
    # Vidrios y parales (los parales tapan las juntas de los vidrios).
    for s in lados:
        x = s * (W / 2 + 0.004)
        huecos = sorted((p0, p1) for lado, p0, p1 in puertas if lado == s)
        tramos = []
        a = y0 + 0.25
        for p0, p1 in huecos:
            if p0 - a > 0.3:
                tramos.append((a, p0 - 0.08))
            a = p1 + 0.08
        if y1 - 0.25 - a > 0.3:
            tramos.append((a, y1 - 0.25))
        for t0, t1 in tramos:
            c.caja_y('vidrio', x - 0.004, x + 0.004, t0, t1, zv0 + 0.1, zv1 - 0.06)
            n = max(1, round((t1 - t0) / cada))
            for k in range(n + 1):
                yy = t0 + (t1 - t0) * k / n
                c.caja_y('detalle', x - 0.008 + s * 0.004, x + 0.008 + s * 0.004, yy - 0.045, yy + 0.045, zv0, zv1, BLANCO)
        # Puertas: dos hojas de vidrio con marco negro, de abajo hasta la franja de arriba.
        for p0, p1 in huecos:
            c.caja_y('negro', x - 0.006, x + 0.006, p0, p1, zp + 0.08, zv1)
            m = (p0 + p1) / 2
            for h0, h1 in ((p0 + 0.05, m - 0.02), (m + 0.02, p1 - 0.05)):
                c.caja_y('vidrio', x - 0.01 + s * 0.004, x + 0.01 + s * 0.004, h0, h1, zp + 0.18, zv1 - 0.08)
    # Franja de color bajo las ventanas y sobre ellas (lo que se ve de la empresa).
    c.caja_y('pintura', -W / 2 - 0.006, W / 2 + 0.006, y0 + 0.02, y1 - 0.02, zv1 - 0.02, zv1 + 0.1)


def asientos(c, y0, y1, W, zpiso, paso=0.78, lados=(-1, 1)):
    """Filas de sillas azules contra cada costado (se ven a través del vidrio)."""
    n = int((y1 - y0) / paso)
    for i in range(n):
        y = y0 + paso * (i + 0.5)
        for s in lados:
            x = s * (W / 2 - 0.5)
            c.caja('detalle', (x, y, zpiso + 0.45), (0.8, 0.42, 0.08), ASIENTO)
            c.caja('detalle', (x, y - 0.2, zpiso + 0.78), (0.8, 0.06, 0.62), ASIENTO)


def espejos(c, y, W, zt):
    """Espejos de bus ("orejas"): brazo negro hacia adelante y cabeza colgando."""
    for s in (-1, 1):
        a = (s * (W / 2 - 0.05), y - 0.05, zt - 0.25)
        b = (s * (W / 2 + 0.16), y + 0.38, zt - 0.32)
        c.barra('negro', a, b, 0.035)
        c.caja('negro', (b[0], b[1] + 0.02, b[2] - 0.22), (0.07, 0.12, 0.42))
        c.caja('vidrio', (b[0], b[1] - 0.045, b[2] - 0.22), (0.05, 0.01, 0.36))


def frente(c, y, W, zp, zt, parabrisas=(0.95, 2.55)):
    """Cara de adelante: parabrisas, caja del letrero de ruta, faros, parachoques y placa."""
    c.caja_y('detalle', -W / 2, W / 2, y - 0.05, y, zp, zt, BLANCO)
    c.caja_y('pintura', -W / 2 - 0.004, W / 2 + 0.004, y - 0.04, y + 0.006, zp, parabrisas[0] - 0.05)
    # Parabrisas en dos hojas, un poco inclinado.
    for s in (-1, 1):
        c.caja('vidrio', (s * W / 4, y + 0.02, (parabrisas[0] + parabrisas[1]) / 2), (W / 2 - 0.1, 0.02, parabrisas[1] - parabrisas[0]), giro=(math.radians(-4), 0, 0))
    c.caja_y('negro', -0.03, 0.03, y, y + 0.05, parabrisas[0], parabrisas[1])
    # Letrero de ruta (el juego pinta el texto encima).
    c.caja_y('negro', -W / 2 + 0.18, W / 2 - 0.18, y - 0.02, y + 0.03, parabrisas[1] + 0.06, zt - 0.08)
    # Faros dobles, direccionales y rejilla.
    for s in (-1, 1):
        for k, dx in enumerate((0.95, 0.72)):
            c.caja('faro', (s * dx, y + 0.02, zp + 0.3), (0.18, 0.04, 0.14))
        c.caja('direccional', (s * (W / 2 - 0.1), y + 0.02, zp + 0.3), (0.1, 0.04, 0.14))
    c.caja_y('negro', -0.55, 0.55, y, y + 0.03, zp + 0.2, zp + 0.42)
    c.caja_y('negro', -W / 2 - 0.02, W / 2 + 0.02, y - 0.05, y + 0.1, zp - 0.12, zp + 0.08)
    c.caja('detalle', (0, y + 0.105, zp - 0.02), (0.34, 0.01, 0.13), PLACA)


def cola(c, y, W, zp, zt, ventana=(1.75, 2.55)):
    """Cara de atrás: vidrio, stops en las esquinas, rejilla del motor y placa."""
    c.caja_y('detalle', -W / 2, W / 2, y, y + 0.05, zp, zt, BLANCO)
    c.caja_y('pintura', -W / 2 - 0.004, W / 2 + 0.004, y - 0.006, y + 0.04, zp, ventana[0] - 0.4)
    c.caja_y('vidrio', -W / 2 + 0.25, W / 2 - 0.25, y - 0.02, y, ventana[0], ventana[1])
    for s in (-1, 1):
        c.caja('stop', (s * (W / 2 - 0.1), y - 0.02, zp + 0.55), (0.14, 0.04, 0.5))
        c.caja('direccional', (s * (W / 2 - 0.1), y - 0.02, zp + 0.92), (0.14, 0.04, 0.14))
    for k in range(6):
        c.caja_y('negro', -0.6, 0.6, y - 0.03, y, zp + 0.15 + k * 0.09, zp + 0.19 + k * 0.09)
    c.caja_y('negro', -W / 2 - 0.02, W / 2 + 0.02, y - 0.1, y + 0.05, zp - 0.12, zp + 0.08)
    c.caja('detalle', (0, y - 0.105, zp - 0.02), (0.34, 0.01, 0.13), PLACA)


# ----------------------------------------------------------------- bus urbano
def bus():
    """Bus urbano de 10,6 m, piso alto, puerta adelante y en el medio a la derecha."""
    L, W = 10.6, 2.5
    zp, zv0, zv1, zt = 0.4, 1.3, 2.45, 3.0
    yf, yr = 3.05, -2.4  # ejes
    raiz = vacio('vehiculo')
    car = vacio('carroceria', raiz)
    c = Cuerpo()
    puertas = [(1, L / 2 - 1.95, L / 2 - 0.9), (1, -0.65, 0.55)]
    costado(c, -L / 2, L / 2, W, zp, zv0, zv1, zt, [(yf, 0.5), (yr, 0.52)], puertas)
    asientos(c, -L / 2 + 0.6, L / 2 - 2.3, W, 1.0)
    frente(c, L / 2, W, zp + 0.1, zt)
    cola(c, -L / 2, W, zp + 0.1, zt)
    espejos(c, L / 2, W, zt)
    # Techo: un escalón más angosto y dos claraboyas.
    c.caja_y('detalle', -W / 2 + 0.08, W / 2 - 0.08, -L / 2 + 0.05, L / 2 - 0.05, zt, zt + 0.06, BLANCO)
    for y in (-2.0, 1.6):
        c.caja('gris', (0, y, zt + 0.1), (0.7, 0.8, 0.08))
    # Escalones de las puertas (se ven al pasar).
    for _, p0, p1 in puertas:
        c.caja_y('gris', W / 2 - 0.4, W / 2 - 0.02, p0 + 0.05, p1 - 0.05, zp + 0.1, zp + 0.14)
    c.mallas('carroceria', car)
    for nombre, y, doble in (('del', yf, False), ('tras', yr, True)):
        for lado, s in (('izq', -1), ('der', 1)):
            rueda(f'rueda_{nombre}_{lado}', raiz, (s * (W / 2 - (0.4 if doble else 0.3)), y, 0.5), 0.5, 0.3, doble)
    return raiz


# ----------------------------------------------------------------- Metroplús
METRO = {'L': 11.2, 'W': 2.55, 'ejes': (2.95, -2.85), 'tornamesa': -6.05, 'remolque': 6.0, 'eje_remolque': -4.2}


def metroplus():
    """Metroplús articulado: cuerpo de adelante (11,2 m) y remolque (6 m) con fuelle."""
    L, W = METRO['L'], METRO['W']
    zp, zv0, zv1, zt = 0.4, 1.35, 2.6, 3.05
    yf, ym = METRO['ejes']
    raiz = vacio('vehiculo')
    car = vacio('carroceria', raiz)
    c = Cuerpo()
    # Puertas a la izquierda (estaciones en el separador) y a la derecha (paraderos).
    puertas = [(-1, L / 2 - 1.95, L / 2 - 0.75), (-1, -0.6, 0.6), (1, L / 2 - 1.95, L / 2 - 0.85), (1, -0.6, 0.5)]
    costado(c, -L / 2, L / 2, W, zp, zv0, zv1, zt, [(yf, 0.5), (ym, 0.52)], puertas, cada=1.35)
    asientos(c, -L / 2 + 0.3, L / 2 - 2.4, W, 1.0, paso=0.82)
    frente(c, L / 2, W, zp + 0.1, zt, parabrisas=(0.9, 2.65))
    espejos(c, L / 2, W, zt)
    # Cara de atrás del cuerpo de adelante: lámina negra (queda dentro del fuelle).
    c.caja_y('negro', -W / 2 + 0.05, W / 2 - 0.05, -L / 2 - 0.02, -L / 2, zp + 0.5, zt - 0.05)
    # Techo con la caja de los cilindros de gas y el aire acondicionado.
    c.caja_y('detalle', -W / 2 + 0.08, W / 2 - 0.08, -L / 2 + 0.05, L / 2 - 0.05, zt, zt + 0.06, BLANCO)
    c.caja_y('detalle', -W / 2 + 0.2, W / 2 - 0.2, -2.6, 1.6, zt + 0.06, zt + 0.42, BLANCO)
    c.caja_y('gris', -W / 2 + 0.24, W / 2 - 0.24, -2.56, 1.56, zt + 0.42, zt + 0.44)
    c.caja_y('detalle', -0.7, 0.7, 2.3, 3.6, zt + 0.06, zt + 0.3, GRIS_CLARO)
    c.mallas('carroceria', car)
    for nombre, y, doble in (('del', yf, False), ('tras', ym, True)):
        for lado, s in (('izq', -1), ('der', 1)):
            rueda(f'rueda_{nombre}_{lado}', raiz, (s * (W / 2 - (0.4 if doble else 0.3)), y, 0.5), 0.5, 0.3, doble)

    # Remolque: origen en la tornamesa, su cuerpo hacia -Y.
    rem = vacio('remolque', raiz, (0, METRO['tornamesa'], 0))
    r = Cuerpo()
    Lr = METRO['remolque']
    ye = METRO['eje_remolque']
    # Fuelle: costillas negras alternadas alrededor de la tornamesa.
    for k in range(9):
        y = -0.4 + k * 0.1
        g = 0.04 if k % 2 else 0.0
        r.caja_y('negro', -W / 2 + 0.06 + g, W / 2 - 0.06 - g, y - 0.03, y + 0.03, zp + 0.55 + g, zt - 0.02 - g)
    r.caja_y('gris', -1.0, 1.0, -0.45, 0.45, zp + 0.5, zp + 0.56)
    puertas_r = [(-1, -2.2, -1.0), (1, -2.2, -1.1)]
    costado(r, -0.45 - Lr, -0.45, W, zp, zv0, zv1, zt, [(ye, 0.52)], puertas_r, cada=1.35)
    asientos(r, -0.45 - Lr + 0.4, -2.4, W, 1.0, paso=0.82)
    r.caja_y('negro', -W / 2 + 0.05, W / 2 - 0.05, -0.45, -0.43, zp + 0.5, zt - 0.05)
    cola(r, -0.45 - Lr, W, zp + 0.1, zt)
    r.caja_y('detalle', -W / 2 + 0.08, W / 2 - 0.08, -0.4 - Lr, -0.5, zt, zt + 0.06, BLANCO)
    r.caja_y('detalle', -0.8, 0.8, -Lr + 0.2, -Lr + 1.8, zt + 0.06, zt + 0.36, GRIS_CLARO)
    r.mallas('remolque', rem)
    for lado, s in (('izq', -1), ('der', 1)):
        rueda(f'remolque_rueda_{lado}', rem, (s * (W / 2 - 0.4), ye, 0.5), 0.5, 0.3, True)
    return raiz


def armar(tipo='bus'):
    limpiar()
    raiz = bus() if tipo == 'bus' else metroplus()
    tris = 0
    for o in bpy.data.objects:
        if o.type == 'MESH':
            tris += sum(len(p.vertices) - 2 for p in o.data.polygons)
    return {'tipo': tipo, 'triangulos': tris}


def exportar(tipo='bus'):
    glb = os.path.join(SALIDA, ARCHIVO[tipo] + '.glb')
    sc = bpy.context.scene
    guard = {k: sc[k] for k in list(sc.keys())}
    for k in guard:
        del sc[k]
    try:
        bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', export_yup=True, export_apply=True,
                                  use_selection=False, export_extras=False, export_texcoords=False,
                                  export_vertex_color='MATERIAL')
    finally:
        for k, v in guard.items():
            sc[k] = v
    return glb


if __name__ == '__main__':
    print(armar('bus'))
