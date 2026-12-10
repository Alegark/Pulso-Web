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
| T46-U5 | Unidad | El primer plano recupera un reintento vencido, respeta los 60 s de `Retry-After` y evita GET adicionales después de `saved` o en estados terminales. | Añadida en Ronda 3 |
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

## Cierre de los hallazgos de Ronda 2

- CodeRabbit `minor`: al volver a primer plano, `nudge()` reconoce una sincronización pendiente aunque no haya ediciones locales en cola. Si el plazo venció, reintenta en cuanto haya admisión local. Si sigue vigente, rearma el temporizador respetando el plazo.
- CodeRabbit `unverified`: T46-U5 comprueba con reloj simulado que cinco avisos después de `saved` añaden cero GET tras avanzar 5 s. T46-B2 conserva la comprobación de integración de los eventos de visibilidad.
- Gemini `BAJO` de cobertura: T46-U5 verifica que `Retry-After: 60` evita peticiones prematuras y permite un solo reintento al vencer. También verifica cero reintentos en `tooLarge`, `invalid` y `reloadRequired`.
- Gemini `NIT`: T46-B2 ordena por `id` las filas de IndexedDB y las esperadas antes de comparar.
- Gemini `BAJO` opcional: se mantiene el estado inicial simple de `HomeView`. Puede existir un destello antes de conocer el estado de la biblioteca. Cuando la sincronización está activa, Inicio muestra «Sincronizando playlists…».

La verificación Engram de solo lectura de Ronda 3 se detuvo porque faltaba el recibo de T46 (`KeyError`). En Ronda 5 se verificó íntegramente la base previa de 40 archivos y se autorizó la incorporación de T46.

## Batería completa de Ronda 3

| Comando | Resultado |
| --- | --- |
| `npm run check` | PASS · tipado y lint de aplicación, 1200/1200 unitarias (incluidas T46-U1 a U5), 89/89 de servidor y 10/10 de Python |
| `npm run typecheck:tests` | PASS |
| `npm run build` | PASS |
| `npm run test:browser` | PASS · compilación de pruebas |
| `npm run test:browser:run` | PASS · Chromium 16/16 |
| `PULSO_BROWSER_ENGINE=webkit npm run test:browser:run` | PASS · WebKit 16/16 |
| `node tests/integration/check-v81-library-sync-startup.mjs` | PASS · Chromium 2/2, WebKit 2/2 |
| `node tests/integration/check-v80-original-album-artwork.mjs` | PASS · Chromium 2/2, WebKit 2/2 |
| `node tests/integration/check-v79-download-uncertain-recovery.mjs` | PASS · Chromium 4/4, WebKit 4/4 |
| `node tests/integration/check-v78-album-artwork-and-lockscreen.mjs` | PASS · Chromium 3/3, WebKit 3/3 |
| `node tests/integration/check-v77-account-and-artwork.mjs` | PASS · Chromium 4/4, WebKit 4/4 |
| `git diff --check` | PASS |

En `/data` había 7 708 360 704 bytes libres al inicio, 7 701 647 360 antes de limpiar y 7 717 773 312 después. Se retiraron 15 583 324 bytes medidos en las compilaciones, los temporales de Ronda 3 y los tres archivos de rondas anteriores, además de cinco carpetas de evidencia vacías. El espacio libre aumentó 16 125 952 bytes durante la limpieza. Se conservan dos resúmenes locales de v79 y v78 (2 138 bytes) y los totales de esta matriz.

## Aceptación física en iPhone

**PENDIENTE / NO EJECUTADA** para cada una de las 16 pruebas A1, A2, B1, B2, C1, C2, C3, C4, C5, C6, C7, D1, D2, D3, D4 y E1 del [protocolo de iPhone](../../docs/guides/IPHONE-ACEPTACION.md). P0-W permanece abierto.

## 2026-12-02 · Publicación de v81

Cloudflare Workers Free (USD 0) sirve [v81](https://pulso-web.pruebassoftware.workers.dev/releases/4b0ce31be3a447d5.html), código `2f0c9a332fbbac333d9e4ee883bc86b506f9e2d8`, deployment `a0070970-3bc7-45a0-9827-4d481f12b677`, versión `cf4cce21-78eb-43f7-9640-039d2d8e9bc9` (85), tráfico 100 %. MCP confirmó 14 bindings, 15 reglas, `observability: null` y `logpush: false`; HTTPS verificó 52 rutas, latest, 307/200, meta, CSP, Turnstile y 401 anónimo. Chromium público en escritorio y móvil confirmó el meta y cero errores de consola/página. Manifiesto promovido: 9.893 bytes, SHA-256 `81ff4aaee769fc3c1f3bf4a528ec973bd66da059c8a15a67bbee75e3561c7767`; recibos en `.local/test-evidence/publish-v81/`. Revisión privada CodeRabbit completada; revisión independiente final: seguro publicar, sin hallazgos bloqueantes, altos, medios, bajos ni nits. Las 16 pruebas físicas de iPhone siguen PENDIENTES / NO EJECUTADAS; P0-W permanece abierto.
