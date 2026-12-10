# T44 · v79 · Reintento de descargas y recuperación de parciales

Publicada v79 · 2026-12-02 · Base pública v78 (`/releases/c447048fa99af693.html`) · Rama `fix/v79-descargas-uncertain-y-parciales` · USD 0.

## Problema observado

En el iPhone del propietario, la pista 12 «Peces Muertos» del álbum *ATP* de Nsqk mostró «No se pudo confirmar si el bot recibió o completó la consulta». Una consulta terminada podía dejar `uncertain` en el cliente de Telegram y bloquear los siguientes gestos. La canción suelta usaba la adquisición sin aceptación de candidatos, de modo que una entrega incierta del primer bot podía terminar el intento antes de probar los siguientes. Una copia de caché interrumpida podía impedir la admisión de nuevas canciones y dejar filas de álbum pendientes de forma indefinida.

## Contrato

- Un gesto explícito verifica primero la copia vinculada. Si la única barrera de Almacenamiento son operaciones no terminales de caché de la cuenta activa, reconcilia esas operaciones y toma un nuevo intento con la autoridad vigente.
- La recuperación usa la operación de importación y su revisión bajo `WRITER_LOCK`. Un staging completo que se verifica se recupera. Sólo se descarta staging de caché cuya propiedad y falta de publicación se comprueban. Un error transitorio al publicar o una verificación inconclusa conserva los datos y el bloqueo. Las importaciones manuales, las incidencias de importación, las operaciones de otra cuenta y las copias confirmadas se conservan.
- Tras el cierre de la consulta o precarga anterior, el intento explícito puede limpiar `uncertain`, `cancelled` o `expired` de una consulta ya asentada, respetando el plazo de Telegram. La canción usa la ruta compartida de aceptación, verificación de recibo y fallback de candidatos y bots. Un nuevo intento requiere un gesto. «Reintentar» conserva la canción, el modo y su posición en la cola solicitada. Una cancelación o una intención de reproducción posterior impide iniciar la reproducción del intento anterior.
- En un reintento explícito de álbum, las filas de esa edición bloqueadas como `uncertain` vuelven a comprobarse cuando Almacenamiento está resuelto. Las filas pendientes conservan una acción recuperable. Una reanudación automática de la cola conserva sus comprobaciones y límites.

## Matriz de aceptación de Ronda 1

| ID | Nivel | Resultado esperado | Evidencia |
| --- | --- | --- | --- |
| U01 | U | El reintento explícito de álbum limpia el error asentado y vuelve a consultar sólo las pistas elegibles de la edición. | `download-recovery-v79.test.ts` |
| U02 | U | Tras entrega incierta del primer bot, la ruta con aceptación guarda la copia del segundo y reporta bytes. | `download-recovery-v79.test.ts` |
| B01 | B Chromium | IndexedDB real recupera staging completo, descarta el parcial y conserva las operaciones manuales y de otra cuenta. | `download-recovery-v79.test.ts` |
| B02 | B Chromium | El componente muestra «Reintentar» tras el fallo, llama al controlador al pulsarlo y respeta la autoridad del gesto. | `download-recovery-v79.test.ts` |
| B03 | B Chromium/WebKit | En un álbum, una primera consulta incierta termina con un control «Reintentar». Ese control y, en otro recorrido, tocar la siguiente pista vuelven a consultar y guardan la pista elegida. | `check-v79-download-uncertain-recovery.mjs` |
| B04 | B Chromium/WebKit | En búsqueda, el primer bot queda incierto y el segundo entrega una pista que queda guardada. | `check-v79-download-uncertain-recovery.mjs` |
| B05 | B Chromium/WebKit | Un gesto descarta el parcial incompleto de la cuenta, conserva la copia confirmada byte a byte y guarda la pista nueva. | `check-v79-download-uncertain-recovery.mjs` |
| B06 | B Chromium/WebKit | Regresiones de reanudación de descargas y controles de estado. | `check-playlist-resume-main.mjs` y `check-download-feedback.mjs` |

### iPhone físico

La [guía de aceptación](../../docs/guides/IPHONE-ACEPTACION.md) describe los gestos y el resultado esperado. El propietario ejecuta y reporta cada prueba.

| ID | Estado |
| --- | --- |
| A1 | PENDIENTE / NO EJECUTADA |
| A2 | PENDIENTE / NO EJECUTADA |
| B1 | PENDIENTE / NO EJECUTADA |
| B2 | PENDIENTE / NO EJECUTADA |
| C1 | PENDIENTE / NO EJECUTADA |
| C2 | PENDIENTE / NO EJECUTADA |
| C3 | PENDIENTE / NO EJECUTADA |
| C4 | PENDIENTE / NO EJECUTADA |
| C5 | PENDIENTE / NO EJECUTADA |
| C6 | PENDIENTE / NO EJECUTADA |
| C7 | PENDIENTE / NO EJECUTADA |
| D1 | PENDIENTE / NO EJECUTADA |
| D2 | PENDIENTE / NO EJECUTADA |
| D3 | PENDIENTE / NO EJECUTADA |
| D4 | PENDIENTE / NO EJECUTADA |
| E1 | PENDIENTE / NO EJECUTADA |

## Ronda 1

La primera pasada de reanudación completó los 92 recorridos. El runner marcó FAIL porque bloqueó 169 solicitudes de portadas de pistas sintéticas sin una respuesta configurada en el fixture. Se añadió una respuesta local vacía para esas búsquedas de portadas y se repitió la regresión.

| Comprobación | Resultado |
| --- | --- |
| `npm run check` | PASS · 1182 del runner unitario, 88 de servidor y 10 de Python |
| `npm run typecheck:tests` | PASS |
| `npm run build` | PASS |
| `check-v79-download-uncertain-recovery.mjs` | PASS · Chromium 4/4, WebKit 4/4 |
| `check-playlist-resume-main.mjs` | PASS · Chromium 46/46, WebKit 46/46 |
| `check-download-feedback.mjs` | PASS · Chromium 8/8, WebKit 8/8 |
| `git diff --check` | PASS |

La app compilada ejecutó los recorridos de navegador con el cliente y el worker reales de Telegram, cuenta y transporte sintéticos y cero solicitudes externas inesperadas en las pasadas aprobadas. Se conservaron los informes finales de T44 (`.local/test-evidence/background-resume-8mKh6p/`), reanudación (`.local/test-evidence/background-resume-pvV4fh/`) y controles (`.local/test-evidence/download-dock-ui-Qtpwfi/`).

Se retiraron `dist/`, `.local/tmp/v79-r1/` y la evidencia intermedia reemplazada, 12 213 536 bytes de artefactos. `.local/browser-tests/` estaba ausente. `/data` tenía 7 729 741 824 bytes libres al inicio, 7 726 075 904 antes de limpiar y 7 738 134 528 después. La limpieza recuperó 12 058 624 bytes libres medidos.

La ejecución de la batería completa de publicación (16/16), CodeRabbit CLI con contexto privado, la revisión independiente, el push/PR, Cloudflare, la sincronización de Engram y las 16 pruebas físicas de iPhone siguen PENDIENTES / NO EJECUTADAS. P0-W permanece abierto.

## Ronda 2 · Revisiones

- Revisión independiente con Gemini `gemini-4-neon` (esfuerzo medio). Resultado «Seguro avanzar», con 0 bloqueantes, 0 altos, 0 medios, 1 bajo y 1 nit.
- Revisión profunda local en privado con CodeRabbit CLI (`--deep --base-commit b4c51c6`). Resultado de 0 Critical, 0 Major y 1 Minor.

## Ronda 3 · Cierre de hallazgos y batería de publicación

| Hallazgo | Cambio | Evidencia |
| --- | --- | --- |
| Minor · CodeRabbit | Una pausa o un cambio de pista durante la recuperación de caché revoca la intención de reproducción. El guardado conserva su propia admisión. | `download-recovery-v79.test.ts` ejecuta el controlador con revocación durante la reconciliación y durante el refresco, y comprueba el caso sin revocación. |
| Bajo · Gemini | Al iniciar la comprobación de una canción se limpia la consulta mostrada, incluso si la pista se resuelve localmente. | Revisión del estado en `chooseChoice`; regresiones de búsqueda y controles en `check-v79-download-uncertain-recovery.mjs` y `check-download-feedback.mjs`. |
| Nit · Gemini | El inicio de la descarga del álbum toma las props más recientes tras la recuperación. | Revisión del punto de captura en `addAlbum`; regresiones de álbum y reanudación en `check-playlist-resume-main.mjs`. |

| Comprobación en serie | Resultado |
| --- | --- |
| `npm run check` | PASS · 1183/1183 unitarias, 88/88 de servidor, 10/10 de Python |
| `npm run typecheck:tests` | PASS |
| `npm run build` | PASS |
| `npm run test:browser` | PASS · build del runner |
| `PULSO_BROWSER_ENGINE=chromium node scripts/run-browser-tests.mjs` | PASS · 16/16 |
| `PULSO_BROWSER_ENGINE=webkit node scripts/run-browser-tests.mjs` | PASS · 16/16 |
| `node tests/integration/check-v79-download-uncertain-recovery.mjs` · 1.ª corrida | PASS · Chromium 4/4 y WebKit 4/4 |
| `node tests/integration/check-v79-download-uncertain-recovery.mjs` · 2.ª corrida | PASS · Chromium 4/4 y WebKit 4/4 |
| `node tests/integration/check-playlist-resume-main.mjs` | PASS · Chromium 46/46 y WebKit 46/46 |
| `node tests/integration/check-download-feedback.mjs` | PASS · Chromium 8/8 y WebKit 8/8 |
| `node tests/integration/check-v78-album-artwork-and-lockscreen.mjs` | PASS · Chromium 3/3 y WebKit 3/3 |
| `node tests/integration/check-v77-account-and-artwork.mjs` | PASS · Chromium 4/4 y WebKit 4/4 |
| `git diff --check` | PASS |

Se conservaron los informes y las capturas de reanudación en `.local/test-evidence/`: `background-resume-lkAfYc/` y `background-resume-irwm2o/` para T44, `background-resume-u3gMtb/` para reanudación, `download-dock-ui-tIGtFa/` para avisos y `v78-lockscreen-partial-k0so5K/` para pantalla bloqueada.

Se retiraron `dist/` (11 162 697 bytes), `.local/browser-tests/` (4 021 445 bytes) y `.local/tmp/v79-r3/` (448 512 bytes), un total de 15 632 654 bytes de artefactos. El espacio libre de `/data` fue de 7 751 704 576 bytes al inicio, 7 730 216 960 antes de limpiar y 7 746 310 144 después. La limpieza recuperó 16 093 184 bytes libres medidos.

La verificación de Engram en solo lectura encontró recibos con SHA-256 coincidente para 38 de los 39 archivos ODD y se detuvo por falta del recibo de T44. La revisión final del delta, el push y la PR, la publicación en Cloudflare, la sincronización de Engram y las 16 pruebas físicas de iPhone siguen PENDIENTES / NO EJECUTADAS. P0-W permanece abierto.

## Ronda 4 — revisión independiente final

Antigravity `gemini-4-neon` medio, solo lectura sobre `b4c51c6..c15aebb`: **Seguro publicar v79**, 0 bloqueantes y 0 altos. CodeRabbit CLI privado: 0 Critical, 0 Major y 1 Minor cerrado en `c15aebb`.

## Publicación v79 (2026-12-02)

Cloudflare Workers Free (USD 0), código `c15aebb`, entrada `/releases/69872a0fa8ed1baf.html`, despliegue `c69ae878-ce1c-44d8-afa3-39dfdabe18be`, versión `8aea19d2-da3a-4a6c-8f68-097bfed260e6` (83). MCP y HTTPS PASS: 14 bindings, 15 reglas, observability null y logpush false preservados; latest, 52 rutas, meta, CSP, Turnstile y perfil/biblioteca anónimos 401. Chromium público escritorio y móvil: meta correcta y cero errores de consola/página. Manifiesto promovido `.local/test-evidence/publish-v79/site-manifest.json`, 9.893 bytes, SHA-256 `34e7dced655359bda4d282b35f45c3b962a4ce8b3c67c7638f4074a25c59fb28`. Las 16 pruebas físicas de iPhone siguen PENDIENTES / NO EJECUTADAS; P0-W permanece abierto.
