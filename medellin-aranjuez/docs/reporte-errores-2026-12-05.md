# Reporte de errores: clip del 5 de diciembre de 2026

Clip: `Medellín_ Aranjuez - Google Chrome 2026-12-05 10-23-58.mp4` (3 min 20 s,
calidad Media, resolución al 50 %). Los tiempos son del clip.

## Corregidos en esta ronda

| Código | Qué se ve | Causa | Arreglo | Archivos |
| --- | --- | --- | --- | --- |
| CIE-01 | Una capa café tapa el cielo al cambiar de altura: abajo, por el puente de Madre Laura, o arriba del parque de Aranjuez junto al borde del mapa (lo señaló el usuario). | Las montañas del horizonte (`horizon.js`) empiezan a 600 m del centro y también se dibujaban debajo del barrio. Al bajar o subir la cámara, la parte cercana del relieve tapaba el cielo. | El relieve lejano no se dibuja sobre el rectángulo del mapa (con 200 m de orilla) ni dentro del alcance de la cámara. Pasa igual con las luces de la ciudad lejana. | `src/render/horizon.js` |
| EST-01 | La estación del Metroplús flota sobre la calle y no se puede entrar (lo señaló el usuario; la cámara atraviesa la pared entre 3:04 y 3:16). | La estación era una caja plana a la altura del punto más bajo del lote, sobre una loma, y su colisión era un bloque macizo de 3,2 m. | La estación se asienta con la pendiente de la loma, con un zócalo de concreto debajo. Ahora se entra por la rampa de la punta; el andén se camina y las paredes, la taquilla y las barandas atajan por separado. | `src/sim/cityLayout.js`, `src/render/props.js`, `tests/unit/estacion-metroplus.test.js` |
| FP-06 | En primera persona, al apuntar, la mano tapa el arma. Con el revólver no se ve nada del arma. Con el machete la muñeca se dobla hacia abajo y el mango del machete y de la navaja queda por fuera de los dedos (lo señaló el usuario). | Al apuntar, la mira quedaba justo en la línea de los ojos, y el dorso de la mano es más alto que la corredera. El revólver es bajo. El agarre de tercera persona, visto a un palmo de la cámara, no cierra. | Pistola y revólver: la mira queda 6 cm por debajo de los ojos y el arma 10 cm más adelante (`FP_ADS_PISTOLA`). En primera persona el revólver sube 3,5 cm en la mano; el machete y la navaja se meten en la palma (`FP_GRIP`). El machete se inclina menos (−0,8 rad en vez de −1,3), así la muñeca queda recta. La mano izquierda se pone más adelante y más abajo bajo la pistola. | `src/render/characterRig.js` |
| VEH-01 | Las motos parqueadas no se mueven al chocarlas (lo señaló el usuario). Tampoco los carros parqueados. | El choque sí les sumaba velocidad, pero en `vx/vz`. El bucle de vehículos solo movía lo parqueado cuando `forwardSpeed` o `lateralSpeed` pasaban de 0,05, y esas siguen en cero hasta el primer paso de física. | Lo parqueado también se mueve si tiene velocidad en `vx/vz`. Una moto sin piloto que recibe un golpe de 1,2 m/s o más (un carro a unos 8 km/h) se cae hacia donde la empujan y se arrastra (`empujarVehiculo`). | `src/sim/vehiclePhysics.js`, `src/game/Game.js`, `src/game/world.js`, `tests/unit/moto-parqueada.test.js` |

## Segunda ronda

| Código | Estado | Detalle |
| --- | --- | --- |
| CAM-03 | Corregido | La cámara del carro quedaba dentro de las copas de los árboles (1:30 y 2:04). Ahora las hojas que quedan entre la cámara y lo que sigue (el jugador o su vehículo) se borran con una trama de puntos, en un tubo de 2 m alrededor de la línea de vista (1,1 m a pie) que se angosta hacia la cámara. El resto del árbol y su sombra no cambian; en primera persona no actúa. Está en `render/vegetation.js` (`HUECO_COPA`, `HUECO_RADIO`) y lo actualiza `game/Game.js` en cada cuadro. La prueba es `tests/unit/hueco-copa.test.js`. |
| NOC-01 | No es error | Visto a resolución completa (2:05 a 2:07): las manchas negras son bolsas de basura negras sobre el andén y ramas bajas del árbol. |
| VIS-05 | Ya resuelto | En el clip (2:00 a 2:22) y en capturas nuevas a las 21:30, calidad Media, la noche se ve pareja: el andén bajo el farol no se quema y lo oscuro se lee. Lo arreglaron los cambios de luz del lote D (LUZ-01 a LUZ-04). |
| REN-01 | Corregido (tercera ronda) | Media: −31 % de triángulos y −7 % de llamadas por cuadro; el paso de sombras, −53 %. Ver abajo. |

### REN-01: de dónde salen los triángulos (calidad Media, parque, 11:00)

- Cada cuadro: 1.137 llamadas de dibujo y 6,3 millones de triángulos. De esos, 5 millones son del paso principal y 1,4 millones del paso de sombras (132 llamadas), que se recalcula en cada cuadro.
- Paso principal: todo está partido en trozos de unos 250 m y se recorta bien por la vista; no hay una malla gigante que se dibuje siempre. Lo que más pesa:
  - fachadas: unos 2 millones entre muro, relieve, detalle y revoques;
  - terreno: 0,48 millones;
  - patios y sardineles.
- Paso de sombras: las capas de fachada (revoque, ladrillo, pintura y relieve) suman unos 1,2 millones. El mapa de sombras cubre solo ±65 m, pero cada trozo de fachada mide unos 250 m y entra entero.
- En la GPU Intel UHD del clip, con la resolución al 50 %, el límite no son los píxeles sino la geometría y las llamadas. Por eso bajar la resolución no ayudaba.
- Por qué no se cambió aquí: quitarle la sombra a las capas de fachada deja pasar el sol a los interiores de los locales, y en esta máquina el juego va a 60 cuadros con tope, así que no se puede medir la mejora. Queda como tarea aparte. Las opciones:
  - trozos de fachada más pequeños solo para la sombra;
  - sombras cada dos cuadros en Media y Baja;
  - menos distancia de dibujo de las fachadas lejanas en Media.

### REN-01: el arreglo (tercera ronda)

Medido con `renderer.info` alrededor de un `postfx.render` síncrono, con el
juego compilado, en Media, en el parque a las 11:00, a 1280×720. Son cuatro
vistas (norte, este, sur y oeste) y se da el promedio. En esta máquina el juego
va a 60 cuadros con tope, así que se comparan triángulos y llamadas, no cuadros
por segundo.

| Media | Antes | Después |
| --- | --- | --- |
| Total por cuadro | 831 llamadas, 5,69 M triángulos | 776 llamadas, 3,94 M |
| Paso de sombras | 130 llamadas, 1,40 M | 110 llamadas, 0,66 M |
| Paso principal | 701 llamadas, 4,29 M | 666 llamadas, 3,27 M |
| Vista más pesada (este) | 1.158 llamadas, 6,38 M | 1.032 llamadas, 4,71 M |

Baja: de 523 llamadas y 3,78 M a 507 llamadas y 2,71 M. Alta: de 1.026
llamadas y 7,17 M a 1.054 llamadas y 5,40 M. En Alta no hay fachadas de lejos;
suben un poco las llamadas por las zonas chicas, pero bajan los triángulos.

Contado malla por malla, el paso de sombras no era lo que decía el
diagnóstico. Las fachadas ponían 0,36 M, los cuerpos de los edificios 0,28 M
(una malla por material para todo el mapa, que entraba entera), los 4.119
tanques de agua de las azoteas 0,23 M (una sola malla instanciada) y los
mangos del parque 0,20 M.

Qué se cambió:

1. Geometría solo para la sombra (opción 1), en `render/shadowProxies.js`.
   Los muros de fachada de los trozos grandes y los cuerpos de los edificios
   copian sus posiciones a celdas de 128 m, con una malla por celda que junta
   todos los materiales. Las mallas originales ya no proyectan sombra; las
   copias sí, con las mismas posiciones. El tapón no cambia: el sol no entra a
   los locales. Las copias viven en un grupo oculto que solo se muestra
   mientras three dibuja el mapa de sombras. three arma la lista del paso
   principal antes de llamar a `shadowMap.render`, así que la vista nunca las
   ve. En Media son unas 7 llamadas y 15 mil triángulos, en vez de unas 40
   llamadas y 0,6 M.
2. Detalle y relieve de las fachadas (`detail`, `relieve`, `trim`, `awning`,
   `grille`, `railingBars`) en zonas de 120 m. Solo se dibujan cerca, pero
   iban en trozos de 360 m que entraban enteros, a la vista y a la sombra.
3. El terreno se parte en losas de 600 m que comparten los vértices: no hay
   costuras ni memoria de más. Los tanques de agua van por zonas de 600 m,
   y los árboles y palmas sin modelo por zonas de 300 m.
4. Fachadas lejanas (opción 3, `facadeFar`: 800 m en Media, 600 m en Baja).
   Más allá de esa distancia, cada trozo cambia las fachadas modeladas
   (unos 19 materiales) por las cuatro paredes simples de cada casa. Usan el
   material de ladrillo o de pañete de los edificios, con las ventanas
   pintadas. Se quedan las bases (muro y piedra) y los techos. Las paredes
   lejanas tienen su propia luz de noche (0,25 en vez de 1,4): con la luz de
   los edificios, todas las ventanas pintadas encendidas se veían de lejos
   como una mancha naranja. Alta y Ultra no cambian.

Lo que no se hizo:

- Sombras cada dos cuadros (opción 2). Con los cambios de arriba, el paso de
  sombras pesa menos de la mitad. Saltar cuadros dejaría cuadros pesados y
  livianos alternados, y a 25-30 cuadros eso se nota como tirones. Además,
  las sombras de lo que se mueve (un carro a 60 km/h avanza medio metro por
  cuadro) quedarían un cuadro atrás.
- La sombra del mango con el modelo lejano. La sombra moteada bajo los
  árboles del parque se vería distinta.

Comprobación de REN-01:

- Capturas de antes y después, en Media, comparadas píxel a píxel.
- Cuatro locales cerca del parque, de frente, a las 11:00 y a las 15:30:
  interiores iguales, sin sol adentro. Las diferencias son peatones y el
  marcador de misión.
- Calles a 1,8 m de altura a las 8:00 y a las 16:30, con sombras largas, y
  vistas a 25 m de altura a 250 m. La diferencia media es menor de 0,4 sobre
  255.
- Vistas altas sobre la ciudad hacia los cuatro lados, a las 11:00 y a las
  20:30. De día no cambian. De noche, la ciudad lejana queda con puntos de
  luz tenues, como antes.
- Prueba nueva: `tests/unit/sombras-solo.test.js`. Revisa las copias de
  sombra (celdas, doble cara, que solo se vean en el paso de sombras) y las
  losas del terreno.

## Comprobación

- Toda la suite de vitest pasa: 84 archivos y 783 pruebas. Las sumas de
  `carga-ciudad.test.js` cambian solo en la utilería y la colisión, por la
  estación; queda una nota en la prueba.
- Capturas de antes y después con el juego compilado:
  - cielo desde el puente y desde el borde del parque;
  - estación de lado, entrando por la rampa;
  - primera persona con pistola, revólver, navaja y machete, quieto y apuntando;
  - un taxi que choca una moto parqueada, que queda acostada y corrida unos 0,8 m.
