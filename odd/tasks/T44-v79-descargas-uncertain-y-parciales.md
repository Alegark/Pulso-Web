# T44 · v79 · Reintento de descargas y recuperación de parciales

Ronda 1 · 2026-12-02 · Base pública v78 (`/releases/c447048fa99af693.html`) · Rama `fix/v79-descargas-uncertain-y-parciales` · USD 0.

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
