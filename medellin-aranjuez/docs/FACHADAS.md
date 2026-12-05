# Fachadas y calle fieles al barrio: plan

Estado: **aprobado el 29 nov. 2026; partes 1 a 6 hechas en la zona piloto**
(ver "Avance" al final). El levantamiento de la zona piloto está en
[`src/data/levantamiento/parque-aranjuez.json`](../src/data/levantamiento/parque-aranjuez.json).

## Lo que encontré

1. **El mapa ya está a escala real 1:1.** `scripts/mapa/region.mjs` proyecta
   la región de OSM a metros (1958 × 1548 m) y el juego la usa tal cual: no
   hay 9 × 9 manzanas comprimidas. Por eso la "ubicación exacta" ya se cumple
   para calles y manzanas, y no hace falta una zona a otra escala.
2. **OSM se queda corto en edificios.** En los 240 × 260 m alrededor del
   parque hay 23 huellas, y ninguna tiene `building:levels`. En todo el mapa,
   solo 23 de 6212 edificios traen pisos. El resto de casas las inventa
   `cityLayout.js`.
3. **El catastro de Medellín sí tiene los datos.** La capa «Construcción»
   (Subsecretaría de Catastro, **CC BY-SA 4.0**) trae 827 polígonos en esa
   misma caja, con número de pisos y código de lote. Encaja con las vías de
   OSM sin corrimiento visible. Para todo el mapa son 42 909 polígonos.
4. **Las fachadas son 100 % azar con semilla.** `sim/facades.js` decide
   color, muro, huecos y balcones con `makeRng(idx)`, y `cityLayout.js`
   comparte un `rng` para todo el mapa. Si un predio cambia cuánto azar
   gasta, se mueve todo lo que viene después. Los datos reales deben entrar
   sin gastar ese azar común.
5. Fuentes descartadas o con límites:
   - **Google Open Buildings 2.5D** (CC BY 4.0 / ODbL): alturas estimadas desde Sentinel-2, mucho menos precisas que el catastro.
   - **Overture** (ODbL): mezcla OSM y huellas de aprendizaje automático, menos precisas. No revisé si tiene pisos en Medellín.
   - **Modelo 3D de la Alcaldía**: es solo para uso interno.
   - **Mapillary**: tiene buena cobertura en la Calle 94 y la 93, pero las imágenes son de 2021.

## Zona piloto

| Fachada | Tramo | Largo | Predios |
|---|---|---|---|
| Calle 94, costado norte | Carrera 49B → Carrera 49 (frente al parque entre la 49A y la 49) | 140 m | 12 + esquina pendiente |
| Costado occidental del parque | Carrera 49A (carril del Metroplús), Calle 94 → Calle 93 | 123 m | 14 |

Están completos la geometría y los pisos de los 26 predios. Color, material y
elementos están observados en 17. Faltan 9 del costado occidental, que se ven
de muy cerca y tapados por la estación. El catastro y la calle no coinciden
en 3 predios: allí se ve un piso más (pisos nuevos después del avalúo). El
archivo guarda los dos valores y manda lo observado.

## Decisiones que necesito de ti

1. **¿Uso el catastro (CC BY-SA 4.0)?** `ASSETS-CREDITS.md` dice que solo se
   aceptan CC0, MIT y CC-BY. CC BY-SA obliga a compartir igual: los datos
   derivados (pisos y huellas por predio) quedarían bajo CC BY-SA. Propongo
   guardarlos en un archivo propio (`src/data/levantamiento/`), separado de
   `mapa.json` (ODbL), con crédito en el menú. Mapillary también es CC BY-SA,
   así que hay que tomar la misma decisión para sus fotos.
2. **Avisos de negocios reales.** Se ven marcas y nombres reales (operador de
   celular, restaurantes). Propongo avisos genéricos con el color y la forma
   reales, siguiendo la regla actual: "los nombres de negocios son inventados".
3. **Alcance del catastro.** Recomiendo darle pisos y huellas reales a todo el
   mapa (42 909 polígonos, ~1–2 MB en un archivo aparte), no solo a la zona
   piloto. Es la mejora de mayor alcance, y el levantamiento a mano queda
   para los detalles de la zona piloto.

## Plan priorizado

Cada parte termina con `npm test`, capturas de antes y después (día y noche)
desde la misma cámara, comparación con la referencia y revisión de
rendimiento (`scripts/perf.mjs`).

| # | Parte | Qué sale de datos / qué se modela | Tamaño |
|---|---|---|---|
| 1 | **Importador del catastro** `scripts/mapa/catastro.mjs` → `src/data/levantamiento/catastro.json` (lotes: huella simplificada, pisos de frente y máximos, cbml) | datos | S |
| 2 | **Predios reales en `cityLayout`**: en la zona piloto (o en todo el mapa, según la decisión 3) los lotes del catastro reemplazan las huellas de OSM y las casas inventadas. Cada lote usa su propio `rng` sembrado con el cbml, para no mover el resto del mapa | código | M |
| 3 | **Fachada desde el levantamiento**: `facadeLayout` acepta `b.survey` (color hex, muro, zócalo, enchape, orden de huecos del primer piso, tipo de balcón, techo, piso sin terminar) y solo sortea lo que falte | código | M |
| 4 | **Piezas modulares en Blender** (lista abajo), en `assets-src/fachada/` y `assets-src/utileria/` → `public/models/...` | Blender | L |
| 5 | **Texturas nuevas** (lista abajo) | Poly Haven CC0 + canvas | S |
| 6 | **Calle de la zona**: adoquín en la Carrera 49A, postes en su posición observada con el cableado de `wires.js` entre ellos, semáforo, PARE, señal de 30, baranda amarilla, jardinera, araucaria y palmas | datos + código | M |
| 7 | Completar los 9 predios pendientes y anotar de noche qué avisos y locales se iluminan | levantamiento | S |
| 8 | Segunda zona (Calle 93 al sur del parque o la Calle 92), con el mismo flujo | — | — |

### Piezas para Blender (por prioridad)

Todas usan +Y arriba, 1 unidad = 1 m, una sola malla por pieza y dos LOD
(cerca y lejos), con ficha en `manifest.json`. Se repiten por instancia o se
funden por material en los trozos de 360 m que ya existen.

| Pieza | Por qué (visto en la zona) | Triángulos cerca / lejos | Bytes .glb |
|---|---|---|---|
| Baranda de balcón: tubo y vidrio | Calle 94, predio 04010230003 | ≤ 400 / 40 | ≤ 40 KB |
| Baranda de balcón: hierro negro con voladizo y losa | predios …36, …05 | ≤ 900 / 60 | ≤ 60 KB |
| Baranda de madera con materas | esquina 49A, predio 04010220006 | ≤ 1 200 / 80 | ≤ 80 KB |
| Alero de teja de barro con canes de madera (por metro) | 6 predios | ≤ 300 / 24 por m | ≤ 40 KB |
| Alero de teja metálica sobre el andén, con tubos | Carrera 49A sur | ≤ 500 / 40 | ≤ 40 KB |
| Reja plegable de acordeón (vano de local) | restaurante de la 49A | ≤ 600 / plano | ≤ 50 KB |
| Portón metálico de garaje de dos hojas (teñible) | 3 portones verdes y otros | ≤ 300 / plano | ≤ 30 KB |
| Poste de concreto de 12 m con transformador, crucetas y aisladores | 4 en la Calle 94 (revisar la forma y la escala de `poste_a` / `poste_b`) | ≤ 3 500 / 250 | ≤ 300 KB |
| Señales: PARE, velocidad 30 y poste de nomenclatura | esquinas | ≤ 300 / 20 | ≤ 40 KB |
| Baranda peatonal amarilla (módulo de 2,5 m) | 49A sur, frutería | ≤ 250 / 20 | ≤ 25 KB |
| Jardinera de concreto con plantas | Calle 94 | ≤ 1 500 / 120 | ≤ 120 KB |
| Exhibición de frutería en el andén (canastas y huacales) | 04010220005 | ≤ 2 000 / 150 | ≤ 150 KB |
| Farol de brazo curvo del parque (hecho: `farol_parque_aranjuez`, 1 022 triángulos, 10 KB) | costado del parque | ≤ 1 500 / 60 | ≤ 120 KB |

### Texturas

- **Adoquín de concreto gris** (Carrera 49A): Poly Haven CC0, 1K y 2K en `hd/`.
- **Enchape cerámico en ajedrez rojo y blanco, y tableta naranja**: canvas
  procedural en `facadeTextures.js`. No pesa.
- **Ladrillo oscuro**: tinte del `brick_wall_07` que ya existe.
- **Avisos genéricos con colores reales**: amplían el atlas de avisos que ya
  existe.

## Presupuesto de rendimiento (zona piloto, calidad Alta)

| Medida | Límite |
|---|---|
| Triángulos extra visibles desde la zona | ≤ 60 000 (≈ 2 300 por predio) |
| Llamadas de dibujo extra | ≤ 12 (las piezas nuevas entran en materiales existentes o en un atlas común) |
| Texturas nuevas | ≤ 1,5 MB en total (1K), ≤ 4 MB con `hd/` |
| Modelos nuevos (`.glb`) | ≤ 1,2 MB en total |
| Catastro de todo el mapa | ≤ 2 MB en `src/data/` (comprimido con gzip ≤ 600 KB) |
| FPS en `scripts/perf.mjs` | no más de 3 % por debajo de la base, de día y de noche |

Los detalles nuevos siguen la regla de distancia actual: se ocultan más allá
de `quality.detailDraw` (80 / 120 / 170 m según la calidad) y el relieve
medio, a media distancia.

## Fuentes y licencias

Están en `src/data/levantamiento/manifest.json` y `ASSETS-CREDITS.md`.

- **Street View** se usó solo para mirar y anotar a mano. No hay imágenes de
  Google en el repositorio.
- **Las capturas de trabajo** quedan fuera del proyecto y no se usan como
  textura ni como fondo para calcar.

## Avance

### Hecho

- **Parte 1, importador del catastro** (`scripts/mapa/catastro.mjs`). Ajusta
  24 682 construcciones de todo el mapa a rectángulos sobre el paramento y
  cuelga 6 539 balcones (tipo B del catastro) del frente de su lote. Al
  juego (`src/data/catastro.json`, 22 KB) solo van los lotes de las zonas de
  `src/data/levantamiento/zonas.json`. El mapa completo (1,6 MB) queda en
  `.cache/mapa/catastro-todo.json` para ampliar zonas: se agrega la zona y
  se vuelve a correr el script.
- **Parte 2, predios reales en la zona piloto** (`CATASTRO_ZONAS` en
  `sim/cityLayout.js`). Las construcciones del catastro se arman con su
  propia semilla después de colocar los locales. Las casas que había se
  tumban como las que tumba un local, y las nuevas se asientan al final de
  la lista. Resultado: **fuera de la zona la ciudad es idéntica**, comprobado
  objeto por objeto (utilería, carros, edificios). Se respetan los locales
  con nombre (La Varaka, Arepas de Chócolo) y la estación del Metroplús.
- **Parte 3, fachadas desde el levantamiento** (`sim/levantamiento.js`).
  Cada fachada toma:
  - el material y el tinte real del ladrillo;
  - el primer piso de otro color o el zócalo, y el alero;
  - el primer piso en el orden observado (locales, puertas, garajes,
    ventanas con reja), sin partirse en tramos;
  - avisos genéricos con los colores reales y toldos lisos.

  Se aplica a 16 de los 17 predios observados. En las esquinas, el
  levantamiento va al frente que da a la calle de esa fachada.
- **Parte 4, primeras piezas en Blender:** señal PARE (SR-01), velocidad 30
  (SR-30), baranda peatonal amarilla y jardinera de concreto. Son 772
  triángulos y 80 KB en total, con un material por pieza y el color en los
  vértices.
- **Parte 6, calle de la zona:** las señales, la baranda, la jardinera, la
  palma, el árbol de copa ancha y la caneca van en su sitio observado, y en
  los andenes levantados se quita la utilería inventada. Toda esa utilería
  se funde en 2 llamadas de dibujo.

- **Balcones reales y barandas** (30 nov.): cada fachada usa el tramo, el
  vuelo y los pisos de sus balcones del catastro (con el eje corregido). La
  baranda sigue el levantamiento: barrotes negros o blancos, vidrio con
  pasamanos de aluminio, antepecho macizo o madera con materas. Si hay un
  balcón real sobre el local, el aviso se cuelga del frente del balcón.
- **Alero de teja de barro con canes de madera**, **enchape en ajedrez** (la
  franja bajo el balcón y las columnas del asadero) y **adoquín de concreto
  gris** en el carril del Metroplús frente al parque (Poly Haven CC0,
  `interlocking_concrete_pavers`, 618 KB). Todo es geometría de fachada
  fundida por material; el adoquín agrega una malla por trozo.

- **Estación del Metroplús Parque de Aranjuez** (30 nov.): modelada en Blender
  (`assets-src/estaciones/estacion_metroplus.blend`, 2 216 triángulos):
  - plataforma, paneles blancos perforados, puertas de vidrio, techo plano y letrero;
  - taquilla, torniquetes y rampa en la punta sur;
  - el carril es de losas de concreto (OSM `surface=concrete`).
- **Parque de Aranjuez**:
  - plaza de losas grises;
  - jardineras de muretes amarillos, rojo terracota y verde agua entre los senderos observados;
  - mangos dentro de las jardineras;
  - monumento estilizado (pedestal y dos figuras con palomas, sin copiar la escultura);
  - segunda versión del monumento (`assets-src/parque/monumento_parque.py`): pedestal escalonado con zócalo, paneles rehundidos, cornisa y placa con renglones en relieve; dos figuras de bronce hechas con Skin (él y ella, con falda), inclinadas hacia atrás con las palmas abiertas, y seis palomas que alzan vuelo desde las manos. 7 010 triángulos cerca y 1 048 lejos (nivel 'lejos' nuevo), 154 KB;
  - faroles blancos de brazo curvo con lámpara colgante (`assets-src/utileria/farol_parque_aranjuez.py`) en lugar del farol negro de Poly Haven; el brazo apunta a la plaza y la luz de noche sale de la lámpara.
  - bancas observadas en Street View (3 dic.; desde la entrada de la Carrera 49 y la esquina de la Calle 93 con la 49A), en lugar del anillo de diez bancas genéricas alrededor del monumento:
    - banca larga de tablillas de madera café oscuro con costados de platina negra (324 triángulos, 9 KB) y silla metálica individual color carbón con brazos en arco (456 triángulos, 11 KB), las dos en `assets-src/utileria/banca_parque_aranjuez.py`;
    - `src/sim/bancasParque.js` las reparte sin azar: de espaldas a los muretes de las jardineras mirando al sendero (dos bancas largas y luego un par de sillas, cada 15 m y a 7 m como mínimo una de otra) y cuatro pares de sillas en las diagonales de la plazoleta mirando al monumento. Las posiciones exactas no se ven bajo los mangos: el reparto es aproximado.
  - piso de losas de concreto gris claro con juntas (`render/losasParque.js`): la foto de `concrete_floor_02` era café y bajo los mangos se leía como tierra; ahora el color va en un canvas y la foto solo da el relieve.
  - canecas rojas en poste con la bolsa negra doblada (200 triángulos, 6 KB) al lado de una de cada dos bancas largas y de dos pares de sillas de la plazoleta, y dos casetas de venta de acero con toldo de franjas rojas y blancas (576 triángulos, 11 KB) en el sendero del costado de la Carrera 49, al norte de la entrada, con el ventero adentro; delante de cada caseta quedan 2,6 m libres. Las dos piezas están en `assets-src/utileria/caseta_parque_aranjuez.py`.
  - en las bancas y sillas se sienta a veces un vecino (como en las sillas plásticas, `game/world.js`).
  - vegetación en su sitio (3 dic.): la manzana del parque contaba como solar y le sembraban plátanos, pasto y maleza en los senderos y el lote, y la estación del Metroplús tenía una mata de plátanos adentro. Ahora en el parque solo hay plantas en las jardineras, en el andén solo árboles de calle junto al sardinel (menos los que caían sobre el sendero del parque) y ningún árbol a menos de 2,5 m de la estación.
  - jardineras con colisión: rectángulos de celdas medio metro más altos que el murete (el jugador sube escalones de 0,45 m).
  - tótem informativo (5 dic.) en la esquina de la Calle 93 con la Carrera 49A, como en Street View (sep. 2025): columna de aluminio claro de 5,8 m con «Aranjuez» en letras verdes verticales por las dos caras, remate oscuro y, a su lado, el tablero azul con el mapa del barrio («Usted está aquí», el parque y la estación del Metroplús; lo dibuja `render/publicidad.js` desde el mapa del juego). Mira a la calle según el borde del parque y el tablero queda a lo largo del borde (`sim/publicidad.js`). Modelo en `assets-src/utileria/publicidad_calle.py`.
- **Calle 92 entre la Carrera 50 y la Carrera 49** (zona `calle-92`):
  - catastro en los dos costados;
  - levantamiento de 14 predios en `src/data/levantamiento/calle-92.json`, con confianza media;
  - las discotecas y locales del juego se respetan.
- **Calle 92 entre la Carrera 51 y la Carrera 50** (zona `calle-92-oeste`):
  - catastro en los dos costados (62 predios con frente a la 92);
  - levantamiento de 32 predios en `src/data/levantamiento/calle-92-oeste.json`, con confianza media;
  - la Calle 92 tiene separador central (pasto, árboles y paraderos) que el
    juego no modela, y por eso los frentes del costado sur quedaban 5–6 m
    detrás del paramento y salían como casas de fondo. `scripts/mapa/catastro.mjs`
    (`adelantar`) traslada hasta el paramento, sin estirarla, toda
    construcción que quedó entre 5 y 9 m atrás sin otra delante. Lo mismo
    pasaba en la Calle 93 junto al parque y en la Carrera 49 (Metroplús);
  - casas de esquina: el costado que da a la otra calle lleva ventanas en
    cada piso (`lateralesDe` en `src/sim/facades.js`) en vez de culata;
  - los pedazos sueltos de una torre (6 pisos o más y menos de 25 m² de
    planta) no se levantan: eran láminas de 15 pisos pegadas a la calle;
  - Flow 92, Bar Los Compadres, La Clave, Moda Paisa, El Arriero, la
    veterinaria y los demás locales del juego se respetan.
  - Rendimiento en la vista aérea, contra la base: 858 contra 872 llamadas
    de día y el mismo tiempo de render.
- **Calle 92 completa** (30 nov.): zonas `calle-92-este` (Carrera 49 → 46) y
  `calle-92-carabobo` (Carrera 52 → 51), con catastro en los dos costados.
  - Levantamiento de 21 de 31 predios al oriente
    (`src/data/levantamiento/calle-92-este.json`; casas de dos a cinco
    pisos, ladrillo, enchape de piedra y repellos de colores). Al occidente
    solo hay tres lotes con frente a la 92: el edificio institucional de
    ladrillo del costado sur y dos lotes del colegio
    (`calle-92-carabobo.json`).
  - **Tandas** (`tanda` en `zonas.json`): `scripts/mapa/catastro.mjs` pone
    los lotes de las zonas nuevas después de los que ya estaban. Así los
    edificios de las zonas viejas conservan su lugar en la lista y la
    semilla de su fachada. La tanda se mide con la caja estricta de la zona.
    Seis edificios del final de la lista vieja se corrieron de todos modos
    (los asienta otro paso después); al ampliar otra zona, usar `tanda: 3`.
- **Carrera 49 (Venezuela) y Carrera 52 (Carabobo)** (30 nov., tanda 3):
  zonas `carrera-49` (Calle 93 → 90) y `carrera-52-norte`, `-centro` y
  `-sur` (Calle 94 → 89; tres cajas que siguen la curva de la Carabobo).
  - Levantamiento en `src/data/levantamiento/carrera-49.json` (66 de 67
    predios; el de la esquina con la 92 ya estaba en `calle-92-este.json`) y
    `carrera-52.json` (58 de 65). En las carreras cada predio lleva `z0`–`z1`
    (su frente) y `x` (la línea de fachada). En el juego salen con su fachada
    66 de 66 y 55 de 58 (los otros tres caen en lotes que no son
    residenciales).
  - La 49 entre la 93 y la 92 es comercial: restaurantes, tienda de ropa con
    maniquíes, kioscos y bares con terraza; de la 92 a la 90 son casas de dos
    a cuatro pisos, muchas con escalera exterior. La Carabobo al norte de la
    Transversal 92A es angosta, de casas de tres y cuatro pisos de bloque gris
    y repello; al sur va en talud y con separador de árboles grandes.
  - Al oriente de la Carabobo, entre la Calle 91 y la 89, no hay casas: es un
    lote arborizado con seto, muro y canchas. El catastro lo deja vacío y el
    levantamiento siembra dos filas de árboles detrás del andén
    (`calle.elementos` de `carrera-52.json`).
  - **Pasadas por tanda** (`pasadaCatastro` en `sim/cityLayout.js`): desde la
    tanda 3, las construcciones del catastro se colocan tanda por tanda. Un
    lote que cae en una zona vieja y en una nueva ya no mete edificios en medio
    de la lista. Las tandas 1 y 2 comparten la pasada 0 para no mover lo
    publicado.
  - Fuera de las zonas nuevas, los edificios conservan su posición y la
    semilla de su fachada. Cambian ocho edificios del final de la lista (los
    asienta otro paso, como en la tanda 2), sus escalones y seis vendedores
    ambulantes de la Calle 92. Los locales con nombre, las discotecas y los
    servicios quedan donde estaban.
  - Las carreras no tienen elementos de calle observados (salvo los árboles):
    sus andenes conservan la utilería (`placeCalleLevantamiento` solo limpia
    la franja de la Carrera 49A del parque).
- **Carrera 49 y Carabobo al sur** (30 nov., tanda 4): zonas `carrera-49-t4a`
  a `t4d` (Calle 90 → 86, y la cuadra oriental hasta cerca de la 85) y
  `carrera-52-t4a` a `t4e` (Calle 89 → esquina de la 82); cajas que siguen la
  curva de cada carrera.
  - Levantamiento en `src/data/levantamiento/carrera-49-sur.json` (51 de 63
    predios observados) y `carrera-52-sur.json` (40 de 50). Imágenes de
    Street View de sep. 2025, salvo tres predios junto a la Calle 86 que solo
    tienen imagen de ago. 2013 (lo dice su nota).
  - La 49 entre la 90 y la 89 tiene muros de contención con murales y casas
    retiradas arriba; entre la 88 y la 86 hay talleres, un comedor de
    almuerzos, repuestos y casas de tres pisos de ladrillo y repello. Entre la
    88 y la 87, al occidente, el catastro voltea los lotes hacia la calle de
    atrás: la carrera ve sus culatas (pendiente).
  - Al occidente de la 49, al sur de la Calle 86, la caja cubre un parque con
    árboles grandes, un kiosco y una caseta, junto a las canchas: sus casas
    inventadas desaparecen y el levantamiento siembra diez árboles
    (`calle.elementos` de `carrera-49-sur.json`).
  - La Carabobo al sur de la 89 tiene un colegio y un talud arborizado al
    oriente (dos filas de árboles en `calle.elementos`, apartadas de la
    entrada de la talabartería); entre la 86 y la 85, casas con antejardín y
    garaje; de la 85 a la 83, casas en lo alto de un talud ajardinado; y casas
    viejas de tapia y teja junto a la 83. En la esquina de la 86 hay un edificio
    en obra negra.
  - Fuera de las zonas nuevas cambian quince edificios del final de la lista
    (y sus escalones), unas pocas casas viejas que pisan los lotes del borde de
    las cajas y unos quince vendedores ambulantes (su sorteo gasta otros
    intentos). Los locales con nombre, las discotecas, los servicios, los
    lugares y los carros parqueados quedan iguales.
- **Carrera 49 y Carabobo, tanda 5** (1 dic.): zonas `carrera-49-t5a` a
  `t5e` (Calle 86 → Calle 81) y `carrera-52-t5a` a `t5c` (Calle 82 → borde
  del mapa, pasada la Calle 80). La Calle 79 queda por fuera del mapa del
  juego, que termina en z = 774.
  - Levantamiento en `carrera-49-sur-t5.json` (62 de 66 predios observados)
    y `carrera-52-sur-t5.json` (23 de 25), con imágenes de Street View de
    sep. 2025. De paso se observaron seis predios pendientes de la tanda 4,
    en el costado oriental de la 49 cerca de la Calle 86: `carrera-49-sur.json`
    queda con 57 de 63.
  - La 49 al sur de la 86 es comercial: serviteca, droguería, estación de
    gasolina, almacenes de motos y de tecnología, fruterías, asaderos,
    papelería y misceláneas. Entre la 82 y la 81 hay casas viejas de teja
    (una rosada con molduras en rombo, una verde de un piso) y edificios de
    tres a cinco pisos.
  - Los lotes sin casas tienen 53 árboles en `calle.elementos`. Al oriente
    están el talud sobre el muro pintado, entre la Calle 85C y el pasaje
    comercial, y el parque arborizado con senderos frente a la Carrera 49A.
    Al occidente está el lote de pasto de la esquina de la 49A con la Calle 84.
  - La Carabobo de la 82 a la 80, al oriente: un asadero en la esquina, el
    patio de los buses (sin lotes de vivienda) y casas de ladrillo detrás de
    los árboles del andén. Al occidente: casas de dos a cinco pisos retiradas
    detrás de una franja ancha con árboles y casetas de venta. Al final, al
    oriente, una bodega con grafitis.
  - La Carabobo lleva nueve árboles: en la esquina del colegio con la
    Calle 81F, junto a los kioscos del sur del asadero y en el frente del
    patio de los buses. El patio queda abierto, sin buses ni marquesina
    (pendiente).
  - Cuatro predios observados del occidente de la Carabobo (entre la 81 y
    la 80C) no salen en el juego. Son lotes de 3 a 5 m de frente, y el juego
    no levanta esas casas. La prueba de fachadas cuenta solo los lotes que el
    juego levanta.
  - Fuera de las zonas nuevas cambian:
    - los seis predios de la tanda 4 que ahora están observados;
    - unos cuarenta edificios del final de la lista (su fachada y sus
      escalones);
    - cuatro casas viejas que pisan lotes del borde de las cajas, con sus
      matas.

    Los vendedores ambulantes, los locales con nombre, los lugares y los
    carros parqueados quedan iguales.


### Puente de la Madre Laura (30 nov.)

El juego lo tenía como una calle a ras del suelo sobre un terraplén que
tapaba el río. El real es un viaducto de concreto gris claro: viga cajón
sobre columnas, barreras New Jersey pintadas con murales, malla verde
encima, faroles galvanizados y orejas hacia la Regional. Lo vi en Street
View (sep. 2025) y en fotos aéreas de prensa, solo como referencia.

- `src/sim/viaducto.js`: las vías con `bridge` de OSM dentro de la caja del
  puente (sin la Regional) se levantan. Arrancan a ras del suelo en los
  estribos (Calle 94 cerca de la Carabobo y en Castilla) y bajan cada lado
  al 6,5 % hasta encontrarse sobre el río, unos 23 m sobre las orillas. Las
  orejas suben al 7 % desde la vía a la que llegan. Las calles que pasan
  por debajo tienen al menos 5,2 m libres (`LIBRE_CRUCE`).
- `src/sim/terrain.js`: donde el tablero va elevado, el río tiene su cauce
  y la Regional pasa por debajo (`groundRoadAt`). El tablero es una
  estructura caminable `over`: se sube manejando o a pie y se pasa por
  debajo. Los carros pasan su altura a `groundHeight`
  (`sim/vehiclePhysics.js`) y nacen arriba si aparecen sobre el tablero.
  El tráfico no aparece sobre el viaducto; llega manejando.
- `src/sim/viaductoLayout.js`: barreras y malla como colisión con su rango
  de alturas, pilas donde va alto, relleno donde la rampa va baja, y se
  tumban las tres casas que quedaban en el cauce. Va al final de la
  generación para no cambiar el azar del resto de la utilería.
- `src/render/viaducto.js`: la malla del puente. La calzada y las líneas
  las dibuja `cityRenderer` a la altura del tablero, sin cebras.
- Prueba de manejo: un taxi sube por la rampa oriental, cruza el río y
  llega a la oreja occidental sin caerse. `tests/unit/viaducto.test.js`
  cubre la altura sobre el río, los dos niveles, la pendiente y el espacio
  libre sobre las calles de abajo.
- Rendimiento en la vista aérea del puente: 514 llamadas contra 506–516 de
  la base, con el mismo tiempo de render.
- Pendiente: el aviso aéreo sobre la vía, los murales con letras y las
  luces de colores de la iluminación nocturna del puente real.

### Rendimiento medido (calidad Alta, vista aérea de la zona)

Promedio de tres corridas. Los peatones y carros cambian entre corridas: el
ruido es de ±10 llamadas.

| | Base (antes de la rama) | Ahora |
|---|---|---|
| Llamadas de dibujo, día / noche | ≈ 1018 / ≈ 877 | ≈ 1053 / ≈ 891 |
| Triángulos, día / noche | 7,41 M / 5,68 M | 7,42 M / 5,69 M |
| Render, día / noche | ≈ 15,9 / ≈ 12,6 ms | ≈ 16,6 / ≈ 11,6 ms |

Mallas estáticas nuevas: solo 2 (la utilería fusionada); las fachadas
quedan igual (560 contra 561). El resto de la diferencia en llamadas viene
de contenido dinámico que ahora aparece en la zona, porque hay balcones y
locales reales: ropa colgada en los balcones (6), mesas de dominó (3) y
prendas en la mano (2).

### Pendiente

- **Calle 92:** faltan 30 predios por observar entre la Carrera 51 y la 50 (los tapados por árboles o por el separador) y 10 entre la 49 y la 46.
- **Carabobo:** faltan 7 predios de la tanda 3 (tapados por los árboles del separador o en talud), 10 de la tanda 4 (entre ellos la torre de la Calle 89 y varias casas del talud entre la 85 y la 83) y 2 de la tanda 5. Para llegar a la Calle 79 hay que ampliar el mapa del juego hacia el sur.
- **Carreras:** faltan 6 predios de la tanda 4 de la Carrera 49 y 4 de la tanda 5 (entre la Calle 82 y la 81). Al occidente de la 49, entre la Calle 88 y la 87, el catastro orienta los lotes hacia la calle de atrás (habría que voltearlos en `catastro.mjs`).
- **Peatones:** la red de andenes no tiene el cruce de la Calle 93 con la Carrera 49A (OSM sí tiene la cebra). Por eso muchas casas de la 49A quedan a más de 220 m de ruta desde el parque. La prueba de destinos pide ahora que llegue al menos la mitad.

- **Ampliar el catastro a más zonas.** Hay que revisar en cada una los
  locales, las discotecas y las misiones que dependen de sus casas. La
  Calle 92 necesita su propio paso.
- **Completar los 9 predios pendientes** del costado del parque y anotar de
  noche qué avisos y locales se iluminan.
- **Alero metálico sobre el andén y reja plegable de acordeón** (los
  locales del costado sur del parque).
- **Araucaria** (no hay modelo de árbol parecido).
- **Postes de redes en su posición real:** hace falta precisión de 1 m y
  reorientar el brazo de la luminaria.
- **Baranda con colisión:** primero hay que abrirle paso en las rutas de
  los peatones.
- **Paramento retrasado:** en el costado del parque el andén real es más
  ancho que el del juego, y la franja entre la fachada y el andén queda
  como lote.

## Publicidad de la calle (5 dic.)

Marcas colombianas de comida y bebida con el nombre cambiado un poco
(parodias: Postovón, La Colombianita, Poni Malta, Áquila, Pilsena, Club
Colombiano, Póquer, Antioqueñito, Café Sello Rubí, Colanda, Alpena, Ponqué
Rama, Chocolatina Yet, Salchichas Zenó, Papas Marguerita, Krem Helado), en
`src/sim/marcas.js`. Los anuncios se dibujan por código (`render/publicidad.js`)
y las piezas se modelaron en Blender (`assets-src/utileria/publicidad_calle.py`):

- **Paraderos con techo, banca y mupi** en las vías principales, cada ~260 m,
  en el andén y con casas detrás (no en separadores ni zonas verdes). El mupi
  se ilumina de noche.
- **Vallas de azotea** (8 × 3 m, con pasarela y reflectores) sobre edificios
  planos de 3 a 6 pisos frente a vías principales, lejos del parque: pocas y
  separadas. La cerveza y el aguardiente llevan la leyenda de ley.
- **Afiches en los postes** (uno de cada tres con luminaria), mirando a la
  calle; caen con el poste.
- **Avisos de tienda** con panel de la marca patrocinadora (como los de
  gaseosa y cerveza de las tiendas de barrio), y **sombrillas de los venteros**
  con marca.

