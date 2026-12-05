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

## Vistos en el clip, pendientes

| Código | Qué se ve | Tiempo | Notas |
| --- | --- | --- | --- |
| CAM-03 | Con la cámara del carro, la vista queda dentro de las copas de los árboles de andén. | 1:30, 2:04 | CAM-01 ataja la cámara con los troncos, no con las copas. Habría que acercar la cámara o hacer las hojas transparentes cuando la tapan. |
| NOC-01 | Manchas negras en el piso de noche. | 2:06 | Lo más probable son las bolsas de basura, sin el relleno de noche que tienen las armas. Falta confirmarlo. |
| REN-01 | Pocos cuadros por segundo: 21 a 31 en calidad Media con la resolución al 50 %. | Todo el clip | Falta perfilar con el contador de llamadas de dibujo en esa zona. |
| VIS-05 | Contraste excesivo entre el farol y la oscuridad (quedó del reporte del 4 de diciembre). | Escenas de noche | Se cruza con LUZ-01..03. |

## Comprobación

- Toda la suite de vitest pasa: 83 archivos y 781 pruebas. Las sumas de
  `carga-ciudad.test.js` cambian solo en la utilería y la colisión, por la
  estación; queda una nota en la prueba.
- Capturas de antes y después con el juego compilado:
  - cielo desde el puente y desde el borde del parque;
  - estación de lado, entrando por la rampa;
  - primera persona con pistola, revólver, navaja y machete, quieto y apuntando;
  - un taxi que choca una moto parqueada, que queda acostada y corrida unos 0,8 m.
