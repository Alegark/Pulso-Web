# T48 · v83 · KDMusic y filas de Biblioteca

Base `272ae8c` (v82). Rama `fix/v83-bots-kdmusic`. Presupuesto USD 0.

## Problema y causas

Al elegir una canción suelta, KDMusic podía recibir tres consultas antes de que la búsqueda pasara a DeezerMusicBot. Desde v79, la ruta de canción suelta usa el aceptador de candidatos. El bucle compartido volvía a consultar tras un timeout o al perder la selección. También descartaba audio admitido cuando la instantánea del canal cambiaba antes de guardar. La salud del bot se comparte entre canciones y lotes, y dos rechazos de metadatos en una canción bastaban para posponerlo cinco minutos.

Las filas de playlists, Favoritos y Biblioteca mostraban una barra durante la preparación o carga de audio. El propietario pidió la reproducción con el mismo indicador de las filas de álbum.

## Requisitos

- **R1.** En canción suelta, reintentar como máximo una vez una consulta sin despacho confirmado. Tras timeout o busy confirmado, pasar al siguiente bot sin repetir el envío. Mantener el fallback ante entrega incierta.
- **R2.** Si la selección no se admite, esperar el canal y reintentar una vez la misma fila del menú vigente. Si la fila o el menú ya no están disponibles, devolver `unavailable` y ofrecer «Reintentar».
- **R3.** Guardar el audio admitido aunque la instantánea del canal haya cambiado si siguen vigentes la intención, la autoridad de red capturada y la revisión de bots. Comprobar la consulta de admisión y el objetivo del audio.
- **R4.** Registrar como máximo un fallo de salud por metadatos por bot y canción, también en lote.
- **R5.** Eliminar la barra de carga de las filas y conservar el indicador de reproducción y la lógica de preparación.

## Invariantes

El reintento de selección sigue restringido a la consulta, el proveedor y la fila originales. Se conservan el fallback de entrega incierta, la recuperación de parciales, los recibos de guardado, las cancelaciones y las rutas de lote. Los casos de navegador y unidad usan clientes y archivos sintéticos. Las 16 pruebas físicas del iPhone siguen **NO EJECUTADAS**.

## Matriz de pruebas

| Requisito | Prueba | Comprobación |
| --- | --- | --- |
| R1 | U1 · `ordered-bot-acquisition.test.ts` | Timeout y busy con acuse producen `['one','two']`. |
| R1 | B1 · `v83-kd-timeout` | Una búsqueda a 101 y luego otra a 102, con audio del segundo bot. |
| R2 | U3 · `ordered-bot-acquisition.test.ts` | El rechazo previo a la admisión vuelve a seleccionar la misma fila y consulta una vez. |
| R2 | B2 · `v83-kd-refused` | Al rechazar la selección sin menú reutilizable aparece «Reintentar». Una búsqueda a 101 y ninguna lectura ni consulta a 102. |
| R3 | U2 · `ordered-bot-acquisition.test.ts` | Con `pending:true` después del audio se guarda la copia del primer bot. |
| R3 | B3 · `v83-kd-delivers` | Una búsqueda a 101 y lecturas solo del 101, con guardado confirmado. |
| R4 | U4 · `ordered-bot-acquisition.test.ts` | Dos rechazos de metadatos en la primera canción mantienen KDMusic primero en la segunda. |
| R5 | B5 · `playlist-detail-cases.mjs` | La fila en carga carece de barra y muestra el indicador tras `playing`. |
| Regresión | U02 · `download-recovery-v79.test.ts` y B04 · `v79-fallback` | Una entrega incierta del primer bot permite guardar la copia del segundo. |
| Regresión | `check-playlist-resume-main.mjs` y `check-download-feedback.mjs` | Reanudación de lotes y estados visibles de descarga. |

Los casos B se ejecutan en Chromium y WebKit. Los resultados del navegador se registran aparte de la aceptación física.

## Evidencia de base a head

| Caso | Base `272ae8c` | Head de la rama |
| --- | --- | --- |
| U1 timeout y busy | 2 FAIL. Tres consultas al primero y una al segundo. | 2 PASS. Una consulta a cada bot. |
| U2 | FAIL. Se guardó desde el segundo bot. | PASS. Se guardó desde el primero. |
| U3 | FAIL. Se volvió a buscar. | PASS. La misma fila se intentó dos veces sin volver a buscar. |
| U4 | FAIL. La segunda canción empezó en el segundo bot. | PASS. La segunda canción empezó en el primero. |
| B1 Chromium y WebKit | 2 FAIL. Búsquedas `[101,101,101,102]`. | 2 PASS. Búsquedas `[101,102]`. |
| B2 Chromium y WebKit | 2 FAIL. Búsquedas `[101,101]` con lectura del 101. | 2 PASS. Búsqueda `[101]` y «Reintentar», sin lecturas. |
| B3 Chromium y WebKit | 2 FAIL. Búsquedas `[101,102]` y lecturas de ambos. | 2 PASS. Búsqueda `[101]` y lecturas solo del 101. |
| B5 Chromium y WebKit | 2 FAIL. La fila en carga tenía una barra y un `progressbar`. | 2 PASS. Ambos ausentes y el indicador reapareció tras `playing`. |
| B04 Chromium y WebKit | 2 PASS. | 2 PASS. |

## Verificaciones de la entrega

- Pruebas focales de adquisición y recuperación de v79: 103/103, incluida U02.
- `npm run check`: typecheck, lint, 1210/1210 unitarias, 89/89 Cloudflare y 10/10 Python. Se repitieron los casos focales, los tipos y lint tras ajustar las comprobaciones de vigencia al reintentar una selección.
- `npm run typecheck:tests`, `npm run build` y `git diff --check`: PASS.
- `npm run test:browser` y `npm run test:browser:run`: 16/16 Chromium y 16/16 WebKit.
- `check-playlist-resume-main.mjs`: 46/46 Chromium y 46/46 WebKit.
- `check-download-feedback.mjs`: 16/16 en total, con ambos motores.
- `check-v83-kdmusic.mjs`: 4/4 Chromium y 4/4 WebKit, incluido `v79-fallback`.
- Detalle de playlist: 22/22 aserciones en head, incluidas las dos B5. El arnés global devolvió FAIL por seis errores WebKit de acceso a URLs `blob:` reproducidos también en v82 con los mismos casos. La primera ejecución había bloqueado B5 en la comprobación previa de carátula. La aserción de carga quedó como caso independiente y ambas comprobaciones pasaron en head.
