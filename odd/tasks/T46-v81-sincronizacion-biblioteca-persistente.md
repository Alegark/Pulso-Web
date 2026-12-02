# T46 · v81 · Sincronización persistente de biblioteca

## Problema y causa

En el iPhone del propietario, Inicio mostraba los álbumes y el minirreproductor locales, pero las playlists solo aparecían después de pulsar Actualizar o recargar.

- La sincronización exigía que terminaran actividades de arranque ajenas a la biblioteca, como la restauración de Telegram y la lectura de portadas. Un cambio transitorio de admisión podía descartar una respuesta HTTP válida o impedir la notificación a React después de confirmar la transacción de IndexedDB.
- La actualización posterior a sincronizar esperaba la comprobación de archivos y la estimación de espacio antes de mostrar las playlists.
- Al quedar la app oculta, el temporizador podía perderse. Volver a primer plano o despejar una condición de arranque tampoco despertaba la sincronización de inmediato.
- Durante la primera sincronización, Inicio mostraba la invitación a crear una playlist mientras esperaba la respuesta.

## Solución

La sincronización conserva las respuestas de la cuenta activa y comprueba la admisión local antes de escribir. Tras confirmar la transacción, notifica el cambio si sigue en la misma cuenta. Inicio muestra la organización persistida antes de comprobar los archivos. Al volver a primer plano o terminar un bloqueo de arranque, se reanuda la sincronización pendiente sin lanzar nuevas consultas si ya terminó. El estado «Sincronizando playlists…» informa de la espera en Inicio.

## Matriz ODD

| Caso | Nivel | Evidencia | Ronda 1 |
| --- | --- | --- | --- |
| T46-U1 | Unidad | Se conservan GET y PUT ante cambios de admisión. Si la escritura sigue bloqueada, se reencola sin aplicar. | PASS |
| T46-U2 | Unidad | Un cambio confirmado publica `saved` y notifica el cambio aunque caiga la admisión. | PASS |
| T46-U3 | Unidad | Un resultado tardío de otra cuenta se descarta sin publicar ni notificar. | PASS |
| T46-U4 | Unidad | La sincronización pendiente espera si la página está oculta y se reanuda al volver. Los avisos posteriores añaden 0 GET. | PASS |
| T46-B1 | Navegador | Dos álbumes locales permanecen visibles durante la restauración de Telegram y la espera de playlists. Las dos playlists aparecen automáticamente y tras recarga se muestran desde IndexedDB en menos de 3 s con el servidor retrasado 5 s. | PASS Chromium y WebKit |
| T46-B2 | Navegador | Las playlists con sus entradas persisten en IndexedDB y se muestran al recargar con APIs sin conexión simulada. Cinco eventos de visibilidad tras sincronizar añaden 0 GET. | PASS Chromium y WebKit |

Las pruebas usan una cuenta de fixture, un servidor temporal en loopback y una restauración de Telegram detenida en la configuración. La prueba offline conserva accesible el HTML y los recursos estáticos de la app en loopback y simula la falta de conexión para las APIs.

## Validación focal de Ronda 1

| Comando | Resultado |
| --- | --- |
| `npm run check` | PASS · 1199/1199 unitarias, 89/89 de servidor y 10/10 de Python |
| `npm run typecheck:tests` | PASS |
| `npm run build` | PASS |
| `node tests/integration/check-v81-library-sync-startup.mjs` | PASS · 2/2 Chromium y 2/2 WebKit |
| `node tests/integration/check-v77-account-and-artwork.mjs` | PASS · 4/4 Chromium y 4/4 WebKit, incluidos I1, I3 y el enfriamiento al volver a primer plano |
| `git diff --check` | PASS |

La lectura inicial de Engram verificó el contenido completo de 41/41 archivos ODD antes de crear T46.

En `/data` había 7 697 244 160 bytes libres al inicio, 7 713 869 824 antes de limpiar y 7 725 563 904 después. Se retiraron 11 503 617 bytes medidos en `dist/` y `.local/tmp/v81-r1/`, además de dos directorios de evidencia vacíos. El espacio libre aumentó 11 694 080 bytes durante la limpieza. Esta tarea conserva los totales de la validación.

La batería completa de publicación, CodeRabbit, revisión independiente, sincronización de Engram, PR y Cloudflare quedan pendientes.

## Aceptación física en iPhone

**PENDIENTE / NO EJECUTADA** para cada una de las 16 pruebas A1, A2, B1, B2, C1, C2, C3, C4, C5, C6, C7, D1, D2, D3, D4 y E1 del [protocolo de iPhone](../../docs/guides/IPHONE-ACEPTACION.md). P0-W permanece abierto.
