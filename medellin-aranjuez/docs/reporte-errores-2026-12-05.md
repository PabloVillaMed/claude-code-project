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
| REN-01 | Diagnosticado, sin cambio | Ver abajo. |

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

## Comprobación

- Toda la suite de vitest pasa: 84 archivos y 783 pruebas. Las sumas de
  `carga-ciudad.test.js` cambian solo en la utilería y la colisión, por la
  estación; queda una nota en la prueba.
- Capturas de antes y después con el juego compilado:
  - cielo desde el puente y desde el borde del parque;
  - estación de lado, entrando por la rampa;
  - primera persona con pistola, revólver, navaja y machete, quieto y apuntando;
  - un taxi que choca una moto parqueada, que queda acostada y corrida unos 0,8 m.
