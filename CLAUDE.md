# Football Match: guía para Claude

Juego de fútbol 3D para el navegador, 6 contra 6, en español. La meta es que se sienta como un juego AAA y sirva para ratos cortos. Se juega sobre todo en un iPhone en horizontal y también en PC.

- Publicado en https://jennuz.github.io/juego/ (GitHub Pages, desde `main`).
- Babylon.js desde su CDN y módulos de JavaScript. **No hay paso de compilación ni dependencias que instalar.**

## Cómo trabajar con la persona dueña

- Responder en español simple, sin jerga: no programa.
- Puedes publicar los cambios del juego sin preguntar. Pregunta antes si algo cuesta dinero, borra cosas suyas o cambia mucho la forma de jugar.
- Prefiere varias mejoras juntas y publicadas al final, bien probadas.
- Di con claridad lo que no se pudo probar. Desde un navegador de pruebas no se ven el calor, la fluidez real ni el sonido de un iPhone.

## Lo que no se debe romper

- **Jugadores humanos siempre.** Los robots son solo un respaldo si fallan los modelos.
- **La versión TELÉFONO debe ser liviana** para que no se caliente: sin sombras, público quieto, pocas partículas y a 30 cuadros por segundo. Lo pesado va solo en PC.
- Cámara lateral de inicio y atacando hacia la derecha; las vistas de atrás siguen en AJUSTES. Siempre planos amplios.
- Botones transparentes. El joystick de mover aparece donde se apoya el pulgar, sigue al dedo y, empujado a fondo, corre (SPRINT no tiene botón). En su lugar está AL ESPACIO, como el triángulo de FIFA: pase al hueco con balón (mantenido, por arriba) y salida del portero sin balón. Se corre igual con y sin balón, y tocar la pantalla nunca hace zoom.
- Sonido apagado de inicio.
- Cancha (105 × 68 m), arcos y jugadores con medidas reales.
- Los compañeros acompañan: corren a fondo cuando la jugada se les va, pisan el área y vuelven a defender. Si cambias `_planAttack`, `_support` o `_mark` en `js/ai.js`, mide con partidos simulados contra la versión publicada.
- El árbitro agrega tiempo por faltas, tarjetas, cambios y goles, y nunca corta un ataque que pasó los 3/4 de cancha (`_timeUp` en `js/match.js`).
- Que el nivel difícil sea exigente, pero no aplastante.
- Las partidas guardadas deben seguir sirviendo. Si cambias el formato, completa los datos que falten.

## Archivos

| Archivo | Qué hace |
|---|---|
| `js/main.js` | Arranque |
| `js/game.js` | Une todo: controles del usuario, cámara, tiros, goles, versión TELÉFONO o PC |
| `js/ai.js` | Compañeros, rivales, porteros, pases, faltas, saques, cansancio |
| `js/match.js` | Menús, ajustes, tiempos, estadísticas |
| `js/controls.js` | Joysticks, botones y teclado |
| `js/players.js`, `js/motion.js`, `js/animator.js` | Futbolistas, movimientos grabados, robots |
| `js/ball.js`, `js/pitch.js` | Física del balón y medidas de la cancha |
| `js/stadium.js`, `js/fans.js`, `js/sky.js`, `js/effects.js` | Estadio, público, cielo, partículas |
| `js/replay.js`, `js/commentary.js`, `js/audio.js`, `js/referee.js` | Repeticiones, relato, sonido, árbitro |
| `js/career.js`, `js/league.js`, `js/cup.js`, `js/club.js`, `js/bench.js`, `js/teams.js` | Carrera, liga, torneo, MI EQUIPO, cambios, rivales |
| `tools/` | Scripts que generaron los modelos y movimientos; el juego no los usa |

## Convenciones

- Metros y segundos. El equipo del usuario (`home`, `dir` −1) ataca hacia −z; el ancho de la cancha es x.
- Con la cámara lateral, la derecha de la pantalla es −z. Convierte siempre el joystick con `_cameraRelativeDir`.
- Un control táctil nuevo debe usar `_track` de `controls.js`: así no queda pegado cuando el navegador pierde el aviso de soltar.
- Comentarios y textos en español, al estilo del código que ya existe.
- Lo guardado vive en `localStorage`, con claves `fm-…`. La cámara usa `fm-view` y la versión usa `fm-version` (`telefono` o `pc`).
- `game.playerLook` es la opción de futbolistas o robots; `game.look` es hacia dónde mira la cámara. No los confundas.
- Los movimientos son de la Universidad Carnegie Mellon (`moves.json`: correr, caer, levantarse) y de Gameplay Football (`football.json`: tiros, pases, barrida, chilena, palomita). Conserva `assets/motion/LICENSE.txt`.
- Para sumar movimientos de fútbol, usa `tools/make-football-moves.py`.

## Probar

Sirve la carpeta con `python3 -m http.server` y ábrela con Playwright. Si el CDN de Babylon está bloqueado, responde esas dos direcciones con copias de los paquetes npm `babylonjs` y `babylonjs-loaders`. Para llegar al juego desde una prueba, reemplaza al vuelo `game.start();` por `window.game = game;` en `js/main.js` y avanza con `game._update(1 / 60)`.

Antes de publicar, revisa en las versiones TELÉFONO y PC:

- Errores en la consola y un partido completo, con gol, repetición, córner, tiro libre y penal.
- Botones y joysticks con toques reales, incluso con dos dedos a la vez.
- Que los menús quepan en 844×390 y 667×331.
- Capturas de pantalla de lo que cambió.
- Costo de dibujo comparado con la versión publicada.

## Publicar

1. Sube el número de versión en `index.html` (dos lugares) y en `CACHE_NAME` de `sw.js`. Si no, los teléfonos siguen con la versión vieja.
2. Si agregaste un archivo `.js`, súmalo a `ASSETS` en `sw.js`.
3. Rama, pull request y unión a `main`. Pages publica solo, en un minuto más o menos.
4. Comprueba que la página publicada tenga los mismos archivos y cargue bien.

Los cambios que no tocan el juego, como los de este archivo, no necesitan subir la versión.

El repositorio es público: nunca pongas en él datos personales, claves ni conversaciones.
