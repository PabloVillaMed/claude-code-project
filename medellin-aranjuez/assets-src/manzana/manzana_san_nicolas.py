# Manzana de la iglesia San Nicolás (costado oriental de la Carrera 49,
# frente al Parque de Aranjuez, entre la Calle 94 y la Calle 93): la iglesia
# con su atrio de escalas, el Colegio Agustiniano con su plazoleta y reja, y
# la fila de locales del lado de la Calle 94 (el supermercado, la
# distribuidora, la droguería...) sobre el andén alto con escalas.
#
# Se corre dentro de Blender (Scripting o MCP) y exporta a public/models/utileria/:
#   import runpy; ns = runpy.run_path('<ruta>/manzana_san_nicolas.py', run_name='lib')
#   ns['armar']('iglesia'); ns['exportar']('iglesia')   # iglesia_san_nicolas.glb
#   ns['armar']('colegio'); ns['exportar']('colegio')   # colegio_agustiniano.glb
#   ns['armar']('fila');    ns['exportar']('fila')      # fila_locales_cra49.glb
# Después: node scripts/assets/comprimir.mjs public/models/utileria/<archivo>.glb
#
# Referencia: observación en Street View (sep. 2025) desde la acera del
# parque, anotada a mano (medidas a ojo contra puertas, gente y pisos; las
# capturas no se guardan ni se usan como textura):
# - Iglesia: fachada neoclásica gris clara de unos 27 m de ancho; cuerpo
#   central saliente con dos órdenes de pilastras, puerta en arco con abanico
#   de vitral y reja negra, ventanal en arco de vitral azul, frontón con
#   reloj y espadaña con campana y cupulín; alas bajas con puertas
#   rectangulares de frontoncito. Delante, un atrio de unas ocho escalas de
#   piedra gris a todo lo ancho y bolardos verdes en el borde. Nave larga de
#   teja de barro hasta la Carrera 48.
# - Colegio Agustiniano: tres pisos de ladrillo con marco de concreto gris
#   (pilastras y franjas de entrepiso), ventanas en arco pareadas arriba;
#   plazoleta un poco alta con escalas, muro bajo y reja negra, garita.
# - Locales (de sur a norte): casa de ladrillo de tres pisos junto a la
#   iglesia, edificio amarillo de cuatro pisos con balcones, edificio blanco
#   de cuatro pisos, bodega gris de cortina metálica (la distribuidora), el
#   supermercado de dos pisos con su aviso amarillo grande y, hasta la
#   esquina de la 94, locales bajos con toldos. Todos sobre un andén alto con
#   escalas a lo largo de la carrera.
# Los nombres de los avisos están cambiados un poco (como en el resto del
# juego): «éxitto», «Droguería San Nicolás», etc.
#
# Convenciones (las de publicidad_calle.py, de donde se toman Pieza y el
# material): Z arriba, frente a -Y de Blender (+Z del juego), color por
# vértice ('Col') y un solo material. El origen es el pie de la fachada (o
# del andén alto) en el centro, a la altura de la calle; X a lo largo.
import math
import os
import runpy

import bpy
from mathutils import Matrix

AQUI = os.path.dirname(os.path.abspath(__file__))
LIB = runpy.run_path(os.path.join(AQUI, '..', 'utileria', 'publicidad_calle.py'), run_name='lib')
Pieza = LIB['Pieza']
material = LIB['material']
SALIDA = os.path.normpath(os.path.join(AQUI, '..', '..', 'public', 'models', 'utileria'))
ARCHIVO = {'iglesia': 'iglesia_san_nicolas', 'colegio': 'colegio_agustiniano', 'fila': 'fila_locales_cra49'}

# Medidas que el juego repite (src/sim/manzanaSanNicolas.js).
IGLESIA = {'atrio': 11.0, 'escalas': 8, 'huella': 0.35, 'contra': 0.175, 'ancho_atrio': 27.0, 'alas': 13.5, 'nave': (11.0, 50.0)}
COLEGIO = {'ancho': 34.0, 'fondo': 36.0, 'plazoleta': 5.0, 'alto_plazoleta': 0.45, 'reja': -4.0, 'puerta': (5.0, 8.0)}
FILA = {'largo': 57.0, 'anden': 2.6, 'escalas': 4, 'huella': 0.35, 'alto_anden': 0.6}

PIEDRA = '#B4B0A6'
PIEDRA_OSC = '#9B978D'
ESTUCO = '#CDC9C0'
ESTUCO_CLARO = '#E0DDD5'
ESTUCO_OSC = '#AAA69D'
TEJA = '#A4533A'
TEJA_OSC = '#86432F'
MADERA = '#3A2C22'
HIERRO = '#1E1F21'
VITRAL_AZUL = '#2E4C86'
VITRAL_ABANICO = '#6A4E78'
OSCURO = '#2F3236'
BLANCO_RELOJ = '#F2F0E8'
BRONCE = '#8A6A35'
VERDE_BOLARDO = '#2F4A35'
LADRILLO = '#B4684C'
LADRILLO_OSC = '#94533B'
CONCRETO = '#A8A49C'
CONCRETO_OSC = '#8E8A83'
VIDRIO = '#3F5560'
VIDRIO_CLARO = '#6E8A96'


def prisma(p, puntos, y0, y1, color):
    """Prisma de un polígono convexo en el plano XZ (puntos (x, z)), de y0 a y1."""
    a = [p.bm.verts.new((x, y0, z)) for x, z in puntos]
    b = [p.bm.verts.new((x, y1, z)) for x, z in puntos]
    n = len(puntos)
    caras = [p.bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i])) for i in range(n)]
    caras.append(p.bm.faces.new(list(reversed(a))))
    caras.append(p.bm.faces.new(b))
    p._pintar(caras, color)


def arco(p, cx, ancho, z0, alto, y0, y1, color, seg=8):
    """Vano en arco de medio punto: rectángulo más semicírculo (alto total)."""
    r = ancho / 2
    zr = z0 + alto - r
    pts = [(cx - r, z0), (cx + r, z0)]
    for i in range(seg + 1):
        t = math.pi * i / seg
        pts.append((cx + r * math.cos(t), zr + r * math.sin(t)))
    prisma(p, pts, y0, y1, color)


def caja(p, x0, x1, y0, y1, z0, z1, color):
    p.caja(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), color)


def texto(p, cuerpo, x, y, z, tam, color, grueso=0.03):
    """Letrero que se lee desde el frente (-Y), centrado en (x, z)."""
    p.texto(cuerpo, Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(90), 4, 'X'), tam, color, grueso=grueso)


def reja(p, x0, x1, y, z0, z1, paso=0.16, grueso=0.03):
    n = max(1, int((x1 - x0) / paso))
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        caja(p, x - grueso / 2, x + grueso / 2, y - grueso / 2, y + grueso / 2, z0, z1, HIERRO)
    for z in (z0 + 0.12, z1 - 0.05):
        caja(p, x0, x1, y - 0.03, y + 0.03, z - 0.03, z + 0.03, HIERRO)


def pilastra(p, x, y, z0, z1, ancho=0.62, color=ESTUCO_CLARO, pedestal=1.5):
    """Pedestal, fuste y capitel saliendo de la fachada hacia -Y desde `y`."""
    caja(p, x - ancho / 2 - 0.12, x + ancho / 2 + 0.12, y - 0.42, y, z0, z0 + pedestal, ESTUCO_OSC)
    caja(p, x - ancho / 2, x + ancho / 2, y - 0.3, y, z0 + pedestal, z1 - 0.7, color)
    caja(p, x - ancho / 2 - 0.16, x + ancho / 2 + 0.16, y - 0.45, y, z1 - 0.7, z1, ESTUCO_OSC)


# ------------------------------------------------------------------ iglesia
def iglesia(cerca, lejos, mat):
    I = IGLESIA
    A = I['atrio']
    H = I['escalas'] * I['contra']  # alto del atrio
    W2 = I['ancho_atrio'] / 2
    p = Pieza()
    # Atrio: escalas a todo lo ancho (cada una llega hasta la fachada) y el descanso.
    for i in range(I['escalas']):
        y0 = -A + I['huella'] * i
        caja(p, -W2, W2, y0, 0.2, -2.0, I['contra'] * (i + 1), PIEDRA if i % 2 == 0 else PIEDRA_OSC)
    # Bolardos verdes al borde de la acera.
    for k in range(9):
        x = -12 + 3 * k
        p.tubo(-0.1, 0.65, 0.09, 0.08, VERDE_BOLARDO, seg=8, centro=(x, -A - 0.35))
    z0 = H
    # Alas bajas y cuerpo central saliente (bajan hasta -3 m por la pendiente de atrás).
    al = I['alas']
    for s in (-1, 1):
        caja(p, min(s * 7, s * al), max(s * 7, s * al), 0, 10, -3, z0 + 11.5, ESTUCO)
        caja(p, min(s * 7, s * (al + 0.3)), max(s * 7, s * (al + 0.3)), -0.4, 10, z0 + 9.9, z0 + 10.4, ESTUCO_OSC)
        caja(p, min(s * 7, s * al), max(s * 7, s * al), -0.15, 10, z0 + 11.2, z0 + 11.7, ESTUCO_CLARO)
        # Puerta lateral con su frontoncito y ventanita alta en arco.
        xc = s * 10.25
        caja(p, xc - 1.45, xc + 1.45, -0.12, 0.0, z0, z0 + 4.9, ESTUCO_CLARO)
        caja(p, xc - 1.1, xc + 1.1, -0.16, -0.02, z0, z0 + 4.5, MADERA)
        prisma(p, [(xc - 1.6, z0 + 5.0), (xc + 1.6, z0 + 5.0), (xc, z0 + 5.75)], -0.35, 0.0, ESTUCO_CLARO)
        arco(p, xc, 1.1, z0 + 7.2, 2.2, -0.1, 0.02, OSCURO)
        for xp in (s * 7.6, s * 13.0):
            pilastra(p, xp, 0.0, z0, z0 + 10.0, ancho=0.55)
    caja(p, -7, 7, -0.6, 10, -3, z0 + 11.2, ESTUCO)
    caja(p, -7.3, 7.3, -0.95, 10, z0 + 10.9, z0 + 11.9, ESTUCO_OSC)
    caja(p, -7.4, 7.4, -1.05, 10, z0 + 11.9, z0 + 12.3, ESTUCO_CLARO)
    for x in (-6.5, -3.4, -2.4, 2.4, 3.4, 6.5):
        pilastra(p, x, -0.6, z0, z0 + 10.9)
    # Puerta central en arco con abanico de vitral, marco y reja.
    arco(p, 0, 4.2, z0, 7.9, -0.68, -0.55, ESTUCO_CLARO)
    arco(p, 0, 3.4, z0, 7.2, -0.72, -0.6, VITRAL_ABANICO)
    caja(p, -1.7, 1.7, -0.76, -0.6, z0, z0 + 5.4, MADERA)
    reja(p, -1.7, 1.7, -1.05, z0, z0 + 3.1, paso=0.17)
    # Cuerpo alto: pilastras, ventanal de vitral azul, entablamento y frontón con reloj.
    caja(p, -5.6, 5.6, -0.4, 8, z0 + 12.3, z0 + 19.0, ESTUCO)
    for x in (-5.0, -3.0, 3.0, 5.0):
        pilastra(p, x, -0.4, z0 + 12.3, z0 + 18.6, ancho=0.5, pedestal=0.8)
    arco(p, 0, 3.4, z0 + 12.8, 5.8, -0.5, -0.38, ESTUCO_CLARO)
    arco(p, 0, 2.9, z0 + 13.1, 5.3, -0.55, -0.42, VITRAL_AZUL)
    caja(p, -0.04, 0.04, -0.6, -0.5, z0 + 13.1, z0 + 17.9, ESTUCO_CLARO)
    caja(p, -1.45, 1.45, -0.6, -0.5, z0 + 15.6, z0 + 15.7, ESTUCO_CLARO)
    caja(p, -5.9, 5.9, -0.75, 8, z0 + 18.6, z0 + 19.4, ESTUCO_OSC)
    prisma(p, [(-6.1, z0 + 19.4), (6.1, z0 + 19.4), (0, z0 + 22.6)], -0.7, 4.0, ESTUCO)
    prisma(p, [(-6.4, z0 + 19.35), (6.4, z0 + 19.35), (0, z0 + 22.85)], -0.55, 3.6, ESTUCO_CLARO)
    _disco(p, 0, -0.76, z0 + 20.6, 0.72, BLANCO_RELOJ)
    _disco(p, 0, -0.78, z0 + 20.6, 0.08, HIERRO)
    caja(p, -0.03, 0.03, -0.8, -0.77, z0 + 20.6, z0 + 21.15, HIERRO)
    caja(p, 0.0, 0.42, -0.8, -0.77, z0 + 20.57, z0 + 20.63, HIERRO)
    # Espadaña: cuerpo con vano en arco y campana, cornisa, cupulín y cruz.
    zt = z0 + 21.4
    caja(p, -2.3, 2.3, 1.0, 5.0, z0 + 19.4, zt + 3.4, ESTUCO)
    arco(p, 0, 1.7, zt + 0.5, 2.6, 0.92, 1.0, OSCURO)
    p.tubo(zt + 1.2, zt + 2.3, 0.55, 0.18, BRONCE, seg=10, centro=(0, 1.6))
    caja(p, -2.6, 2.6, 0.7, 5.3, zt + 3.4, zt + 3.8, ESTUCO_CLARO)
    p.tubo(zt + 3.8, zt + 5.3, 1.9, 0.35, ESTUCO_CLARO, seg=12, centro=(0, 3.0))
    p.tubo(zt + 5.3, zt + 5.8, 0.35, 0.3, ESTUCO_OSC, seg=8, centro=(0, 3.0))
    caja(p, -0.06, 0.06, 2.94, 3.06, zt + 5.8, zt + 7.0, HIERRO)
    caja(p, -0.35, 0.35, 2.94, 3.06, zt + 6.45, zt + 6.57, HIERRO)
    # Nave hasta la Carrera 48: muros con ventanas en arco y techo de teja a dos aguas.
    nw, nl = I['nave']
    caja(p, -nw, nw, 9.5, nl, -3, z0 + 12.1, ESTUCO)
    caja(p, -nw - 0.15, nw + 0.15, 9.5, nl + 0.15, z0 + 11.8, z0 + 12.3, ESTUCO_CLARO)
    for y in range(14, int(nl) - 3, 6):
        for s in (-1, 1):
            # (Vano en el muro lateral: arco en el plano YZ, rotado a mano.)
            _arco_lateral(p, s * (nw + 0.02), y, z0 + 4.5, 1.6, 5.0, OSCURO)
    prisma(p, [(-nw - 0.6, z0 + 12.1), (nw + 0.6, z0 + 12.1), (0, z0 + 17.4)], 9.2, nl + 0.5, TEJA)
    prisma(p, [(-0.25, z0 + 17.3), (0.25, z0 + 17.3), (0.25, z0 + 17.55), (-0.25, z0 + 17.55)], 9.2, nl + 0.5, TEJA_OSC)
    p.malla('iglesia', mat, cerca)

    q = Pieza()
    for i in (0, 3, 6):
        caja(q, -W2, W2, -A + I['huella'] * i, 0.2, -2.0, I['contra'] * (i + 2), PIEDRA)
    caja(q, -al, al, 0, 10, -3, z0 + 11.5, ESTUCO)
    caja(q, -7, 7, -0.6, 10, -3, z0 + 12.3, ESTUCO)
    caja(q, -5.6, 5.6, -0.4, 8, z0 + 12.3, z0 + 19.4, ESTUCO)
    prisma(q, [(-6.1, z0 + 19.4), (6.1, z0 + 19.4), (0, z0 + 22.6)], -0.7, 4.0, ESTUCO)
    caja(q, -2.3, 2.3, 1.0, 5.0, z0 + 19.4, zt + 3.8, ESTUCO)
    q.tubo(zt + 3.8, zt + 5.3, 1.9, 0.35, ESTUCO_CLARO, seg=6, centro=(0, 3.0))
    caja(q, -nw, nw, 9.5, nl, -3, z0 + 12.1, ESTUCO)
    prisma(q, [(-nw - 0.6, z0 + 12.1), (nw + 0.6, z0 + 12.1), (0, z0 + 17.4)], 9.2, nl + 0.5, TEJA)
    q.malla('iglesia_lejos', mat, lejos)


def _disco(p, x, y, z, r, color, seg=16):
    pts = [(x + r * math.cos(2 * math.pi * i / seg), z + r * math.sin(2 * math.pi * i / seg)) for i in range(seg)]
    prisma(p, pts, y - 0.02, y + 0.02, color)


def _arco_lateral(p, x, yc, z0, ancho, alto, color, seg=6):
    """Vano en arco en un muro que mira a ±X (centro yc a lo largo de Y)."""
    r = ancho / 2
    zr = z0 + alto - r
    pts = [(yc - r, z0), (yc + r, z0)] + [(yc + r * math.cos(math.pi * i / seg), zr + r * math.sin(math.pi * i / seg)) for i in range(seg + 1)]
    a = [p.bm.verts.new((x - 0.06, y, z)) for y, z in pts]
    b = [p.bm.verts.new((x + 0.06, y, z)) for y, z in pts]
    n = len(pts)
    caras = [p.bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i])) for i in range(n)]
    caras.append(p.bm.faces.new(list(reversed(a))))
    caras.append(p.bm.faces.new(b))
    p._pintar(caras, color)


# ------------------------------------------------------------------ colegio
def colegio(cerca, lejos, mat):
    C = COLEGIO
    W2 = C['ancho'] / 2
    F = C['fondo']
    hp = C['alto_plazoleta']
    P = C['plazoleta']
    p = Pieza()
    # Plazoleta con tres escalas al frente.
    for i in range(3):
        caja(p, -W2, W2, -P + 0.3 * i, 0.1, -1.5, hp / 3 * (i + 1), PIEDRA if i % 2 == 0 else PIEDRA_OSC)
    # Muro bajo de ladrillo y reja negra (con la entrada abierta), garita y bancas.
    yr = C['reja']
    g0, g1 = C['puerta']
    for x0, x1 in ((-W2, g0), (g1, W2)):
        caja(p, x0, x1, yr - 0.15, yr + 0.15, hp, hp + 0.5, LADRILLO_OSC)
        reja(p, x0, x1, yr, hp + 0.5, hp + 2.3, paso=0.2)
    for x in (g0, g1):
        caja(p, x - 0.2, x + 0.2, yr - 0.2, yr + 0.2, hp, hp + 2.6, CONCRETO)
    caja(p, 9.0, 11.6, yr + 0.3, yr + 2.4, hp, hp + 2.4, CONCRETO)
    caja(p, 9.1, 11.5, yr + 0.25, yr + 0.3, hp + 1.0, hp + 2.0, VIDRIO)
    caja(p, 8.8, 11.8, yr + 0.1, yr + 2.6, hp + 2.4, hp + 2.6, CONCRETO_OSC)
    for x in (-8.0, -1.0):
        caja(p, x - 1.0, x + 1.0, -2.2, -1.8, hp, hp + 0.42, CONCRETO)
    # Cuerpo de ladrillo (baja 4 m: atrás el terreno sube).
    H = 13.0
    caja(p, -W2, W2, 0, F, -4, H, LADRILLO)
    caja(p, -W2 - 0.05, W2 + 0.05, -0.08, F, hp, hp + 0.6, CONCRETO_OSC)
    for z in (4.5, 8.6):
        caja(p, -W2 - 0.1, W2 + 0.1, -0.16, F, z, z + 0.4, CONCRETO)
    caja(p, -W2 - 0.2, W2 + 0.2, -0.3, F + 0.2, H - 0.5, H + 0.25, CONCRETO)
    bahias = 8
    paso = C['ancho'] / bahias
    for k in range(bahias + 1):
        x = -W2 + paso * k
        caja(p, x - 0.25, x + 0.25, -0.18, 0.0, hp, H - 0.5, CONCRETO)
    for k in range(bahias):
        xc = -W2 + paso * (k + 0.5)
        if k == 5:
            # Entrada: portón oscuro con marco de concreto y el nombre encima.
            caja(p, xc - 1.6, xc + 1.6, -0.1, 0.0, hp, hp + 3.4, CONCRETO)
            caja(p, xc - 1.35, xc + 1.35, -0.14, -0.05, hp, hp + 3.1, OSCURO)
        else:
            caja(p, xc - 1.3, xc + 1.3, -0.08, 0.0, 2.2, 3.9, OSCURO)
            reja(p, xc - 1.3, xc + 1.3, -0.12, 2.2, 3.9, paso=0.14, grueso=0.025)
        caja(p, xc - 1.4, xc + 1.4, -0.08, 0.0, 5.6, 7.9, OSCURO)
        caja(p, xc - 1.4, xc + 1.4, -0.12, 0.0, 6.7, 6.78, CONCRETO)
        for dx in (-0.55, 0.55):
            arco(p, xc + dx, 0.8, 9.6, 2.4, -0.08, 0.0, OSCURO)
    xe = -W2 + paso * 5.5
    texto(p, 'COLEGIO AGUSTINIANO SAN NICOLÁS', xe, -0.2, 4.13, 0.3, '#F2F0E8', grueso=0.03)
    caja(p, xe - 3.9, xe + 3.9, -0.16, -0.1, 3.88, 4.4, '#24456E')
    p.malla('colegio', mat, cerca)

    q = Pieza()
    caja(q, -W2, W2, -P, 0.1, -1.5, hp, PIEDRA)
    caja(q, -W2, W2, 0, F, -4, H, LADRILLO)
    caja(q, -W2, W2, -0.1, 0, 5.6, 7.9, LADRILLO_OSC)
    caja(q, -W2, W2, yr - 0.15, yr + 0.15, hp, hp + 2.3, HIERRO)
    q.malla('colegio_lejos', mat, lejos)


# ------------------------------------------------------------------ fila de locales
# (x0, x1, alto, fondo, color, clase, aviso, color del aviso)  de norte (-X) a sur (+X).
LOCALES = [
    (-28.5, -22.6, 6.8, 18, '#9EA19A', 'toldo', 'PANADERÍA LA 94', '#3E7A4A'),
    (-22.6, -16.0, 6.8, 18, '#A7A49B', 'toldo', 'CELULARES Y ACCESORIOS', '#C23B2E'),
    (-16.0, -4.5, 8.6, 30, '#ECEBE6', 'super', 'éxitto', '#F2CF1D'),
    (-4.5, 4.5, 8.0, 20, '#D3D3CE', 'bodega', 'DISTRIBUIDORA LA GALLINITA', '#C8282B'),
    (4.5, 12.5, 13.0, 18, '#E9E7E1', 'balcones', 'PAPELERÍA Y MISCELÁNEA', '#2D5D9A'),
    (12.5, 21.5, 13.0, 18, '#E2B847', 'balcones', 'DROGUERÍA SAN NICOLÁS', '#2E8B57'),
    (21.5, 28.5, 10.5, 16, '#A8644A', 'casa', '', ''),
]


def fila(cerca, lejos, mat):
    F = FILA
    L2 = F['largo'] / 2
    ha = F['alto_anden']
    p = Pieza()
    # Andén alto con escalas a todo lo largo.
    for i in range(F['escalas']):
        y0 = -F['anden'] - F['huella'] * (F['escalas'] - i)
        caja(p, -L2, L2, y0, 0.1, -1.5, ha / F['escalas'] * (i + 1), PIEDRA if i % 2 == 0 else PIEDRA_OSC)
    caja(p, -L2, L2, -F['anden'], 0.1, -1.5, ha, '#B9B6AE')
    q = Pieza()
    caja(q, -L2, L2, -F['anden'] - F['huella'] * F['escalas'], 0.1, -1.5, ha, PIEDRA)
    for x0, x1, h, fondo, color, clase, aviso, color_aviso in LOCALES:
        xc = (x0 + x1) / 2
        w = x1 - x0
        top = ha + h
        caja(p, x0 + 0.02, x1 - 0.02, 0, fondo, -1.5, top, color)
        caja(q, x0, x1, 0, fondo, -1.5, top, color)
        caja(p, x0, x1, -0.12, fondo, top - 0.05, top + 0.35, CONCRETO_OSC if clase != 'super' else '#DADAD6')
        if clase == 'toldo':
            caja(p, x0 + 0.4, x1 - 0.4, -0.06, 0.0, ha, ha + 3.0, VIDRIO)
            caja(p, x0 + 0.5, x1 - 0.5, -0.1, -0.04, ha, ha + 2.6, '#55595C')
            # Toldo inclinado de lona y aviso arriba.
            p.caja((xc, -0.85, ha + 3.25), (w - 0.6, 1.75, 0.08), color_aviso, giro=(math.radians(-18), 0, 0))
            caja(p, x0 + 0.3, x1 - 0.3, -0.1, 0.0, ha + 3.6, ha + 4.5, '#F2F0E8')
            texto(p, aviso, xc, -0.13, ha + 4.05, 0.42, color_aviso)
            for xv in (x0 + 1.3, xc, x1 - 1.3):
                caja(p, xv - 0.7, xv + 0.7, -0.06, 0.0, ha + 5.0, ha + 6.2, OSCURO)
        elif clase == 'super':
            # Vitrina de vidrio con parales, alero claro y aviso amarillo grande.
            caja(p, x0 + 0.3, x1 - 0.3, -0.08, 0.0, ha, ha + 3.5, VIDRIO_CLARO)
            for k in range(6):
                xv = x0 + 0.3 + (w - 0.6) * k / 5
                caja(p, xv - 0.05, xv + 0.05, -0.12, 0.0, ha, ha + 3.5, '#D8D8D4')
            caja(p, x0 + 0.1, x1 - 0.1, -1.7, 0.0, ha + 3.6, ha + 3.9, '#D9D9D6')
            caja(p, x0 + 0.5, x1 - 0.5, -0.4, -0.1, ha + 4.1, ha + 7.9, color_aviso)
            caja(q, x0 + 0.5, x1 - 0.5, -0.4, -0.1, ha + 4.1, ha + 7.9, color_aviso)
            texto(p, aviso, xc, -0.43, ha + 6.25, 2.3, '#3B3B3B', grueso=0.06)
            texto(p, 'express', xc + 2.2, -0.43, ha + 4.75, 0.6, '#3B3B3B', grueso=0.04)
        elif clase == 'bodega':
            # Cortina metálica corrugada y aviso sobre ella; ventanitas arriba.
            caja(p, x0 + 1.0, x1 - 1.0, -0.06, 0.0, ha, ha + 3.6, '#9A9C9E')
            for k in range(12):
                z = ha + 0.15 + k * 0.29
                caja(p, x0 + 1.0, x1 - 1.0, -0.09, -0.05, z, z + 0.05, '#7E8184')
            caja(p, x0 + 0.5, x1 - 0.5, -0.1, 0.0, ha + 3.9, ha + 4.8, '#F2F0E8')
            texto(p, aviso, xc, -0.13, ha + 4.35, 0.38, color_aviso)
            for xv in (x0 + 2.2, x1 - 2.2):
                caja(p, xv - 0.9, xv + 0.9, -0.06, 0.0, ha + 5.6, ha + 6.9, OSCURO)
        elif clase == 'balcones':
            # Local con toldo y aviso; tres pisos con balcón de losa y baranda.
            caja(p, x0 + 0.5, x1 - 0.5, -0.06, 0.0, ha, ha + 2.9, VIDRIO)
            p.caja((xc, -0.7, ha + 3.1), (w - 1.0, 1.4, 0.08), color_aviso, giro=(math.radians(-15), 0, 0))
            caja(p, x0 + 0.4, x1 - 0.4, -0.1, 0.0, ha + 3.4, ha + 4.1, '#F2F0E8')
            texto(p, aviso, xc, -0.13, ha + 3.75, 0.36, color_aviso)
            if 'DROGUER' in aviso:
                caja(p, x1 - 1.2, x1 - 0.6, -0.16, -0.1, ha + 3.5, ha + 4.0, '#2E8B57')
                caja(p, x1 - 1.05, x1 - 0.75, -0.18, -0.15, ha + 3.45, ha + 4.05, '#2E8B57')
            for piso in range(3):
                zb = ha + 4.4 + piso * 2.85
                caja(p, x0 + 0.6, x1 - 0.6, -0.06, 0.0, zb + 0.3, zb + 2.3, VIDRIO_CLARO if color != '#E2B847' else VIDRIO)
                caja(p, x0 + 0.4, x1 - 0.4, -1.1, 0.0, zb, zb + 0.15, CONCRETO)
                reja(p, x0 + 0.45, x1 - 0.45, -1.05, zb + 0.15, zb + 1.1, paso=0.12, grueso=0.025)
                if color == '#E9E7E1':
                    caja(p, x0 + 0.45, x1 - 0.45, -1.09, -1.0, zb + 0.2, zb + 1.05, '#8FA9B3')
        elif clase == 'casa':
            # Casa de ladrillo de tres pisos: puerta, ventanas de marco blanco.
            caja(p, xc - 0.7, xc + 0.7, -0.06, 0.0, ha, ha + 2.4, MADERA)
            for piso in range(3):
                zb = ha + 0.9 + piso * 3.2
                for xv in (x0 + 1.6, x1 - 1.6):
                    if piso == 0 and abs(xv - xc) < 1.5:
                        continue
                    caja(p, xv - 0.75, xv + 0.75, -0.08, 0.0, zb + 0.3, zb + 1.9, '#F2F0E8')
                    caja(p, xv - 0.62, xv + 0.62, -0.1, -0.02, zb + 0.42, zb + 1.78, OSCURO)
                caja(p, x0, x1, -0.1, 0.0, zb + 2.6, zb + 2.75, LADRILLO_OSC)
    p.malla('fila', mat, cerca)
    q.malla('fila_lejos', mat, lejos)


def armar(tipo='iglesia'):
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    for me in list(bpy.data.meshes):
        bpy.data.meshes.remove(me)
    sc = bpy.context.scene
    cerca = bpy.data.objects.new('cerca', None)
    lejos = bpy.data.objects.new('lejos', None)
    sc.collection.objects.link(cerca)
    sc.collection.objects.link(lejos)
    mat = material(f'{tipo}_manzana')
    {'iglesia': iglesia, 'colegio': colegio, 'fila': fila}[tipo](cerca, lejos, mat)
    return {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'}


def exportar(tipo='iglesia'):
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
