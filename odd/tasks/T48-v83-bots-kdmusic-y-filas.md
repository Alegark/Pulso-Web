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

## Segunda ronda

Base `6a15b67`. En una descarga individual, un rechazo local confirmado como `not-dispatched` conserva la fila de menú durante su vigencia original y permite un solo reintento. Si la fila ya no está disponible, o si la búsqueda sigue sin despacharse tras su reintento, se ofrece «Reintentar». Un `timeout` con acuse en la búsqueda o el vencimiento del plazo del bot antes del clic permite pasar al siguiente proveedor. Un `network` con acuse tras el clic también pasa a Deezer sin repetir ese clic, porque repetirlo podría duplicarlo en KDMusic.

| Punto | Prueba | Base `6a15b67` | Candidato |
|---|---|---|---|
| M1 | U · Rechazo `busy` del worker después de la admisión local | FAIL · Avanza a Deezer | PASS · Una búsqueda y dos intentos de la misma fila de KDMusic |
| M2 | U · Dos búsquedas `busy/not-dispatched` | FAIL · Avanza a Deezer | PASS · `unavailable`, cero búsquedas a Deezer |
| M2 | U1 · `timeout/acknowledged` | PASS | PASS · Avanza sin repetir la búsqueda |
| M3 | B · `v83-kd-menu-retry`, Chromium y WebKit | 2 FAIL · Audio del peer 102 | 2 PASS · Una búsqueda a 101, dos intentos de la misma fila, un callback y copia guardada |
| B1 | U · Vence el plazo del bot antes de admitir el clic | FAIL · `unavailable` | PASS · Solo se selecciona la fila del siguiente bot |
| B3 | U2 y B3 · La copia del 101 se guarda | PASS en primera ronda | PASS · El cliente capturado aporta la revisión vigente. U2 conserva el caso de una instantánea pendiente |
| B5 | B5 · Detalle de playlist | PASS en primera ronda | PASS en ambos motores · Se retira el estado sin lectores y se conserva la reproducción |

El SDK sintético devuelve el rechazo antes de invocar el driver para `v83-kd-refused` y para el primer intento de `v83-kd-menu-retry`. En el segundo intento del caso de menú, el driver real procesa un único callback y guarda el audio sintético. `v83-kd-delivers` verifica la descarga y el guardado a través del worker. La instantánea pendiente se simula en U2 porque pertenece al cliente, fuera del SDK del worker.

Verificación focal del candidato:

- `ordered-bot-acquisition.test.ts` y `download-recovery-v79.test.ts`: 105/105, incluida U02.
- `check-v83-kdmusic.mjs` ejecutó `check-playlist-resume-main.mjs` con 5/5 en Chromium y 5/5 en WebKit, incluido `v79-fallback`. La primera corrida del candidato tuvo un timeout de inicio antes de la búsqueda en Chromium. La repetición completa pasó.
- `check-download-feedback.mjs`: 16/16 en ambos motores.
- `playlist-detail-cases.mjs`: 10/10 en Chromium y 10/10 en WebKit, incluida B5. El arnés general `check-interface-main.mjs` quedó en 42/44 por `home and navigation` en ambos motores: el primer resultado «Sintética 2» estaba oculto. Los casos de detalle pasaron.
- `npm run check`: typecheck, lint, 1212/1212 unitarias, 89/89 Cloudflare y 10/10 Python. `npm run typecheck:tests`, `npm run build` y `git diff --check`: PASS.

Aceptación física en iPhone · 16 pruebas NO EJECUTADAS.

## Tercera ronda

Base `00e414d`. En canción suelta, solo los rechazos transitorios antes del despacho (`busy`, `rate-limit`, `network` o búsqueda sin admisión) conservan el reintento local. Un rechazo concluyente pasa al siguiente proveedor. Los fallos de identidad cuentan para la salud del bot. El vencimiento del worker previo al callback registra el agotamiento del tiempo y permite intentar el segundo proveedor.

| Punto | Prueba | Base `00e414d` | Head |
|---|---|---|---|
| A1 | Búsqueda `identity-changed` y `unsupported` sin despacho | 2 FAIL · reintenta KDMusic y sale sin guardar | 2 PASS · registra cada fallo de salud y guarda desde el segundo bot |
| A1 | Selección `unsupported`, `conflict` y `expired` sin despacho | 3 FAIL · reintenta la fila y sale sin guardar | 3 PASS · guarda desde el segundo bot sin repetir la fila |
| B-b | Selección `timeout` sin despacho, con menú aún visible al cliente | FAIL · reintenta la fila y sale sin guardar | PASS · registra el timeout y guarda desde el segundo bot |
| B-a | Fallo de `readKnown` o `readHistory` en cliente y driver reales con dependencia sintética | 2 PASS | 2 PASS · fila y vigencia conservadas, un solo callback tras repetir la orden |
| B-b | Plazo real del driver con reloj simulado, segundo bot con audio | PASS | PASS · cero callbacks y guardado desde el segundo bot |
| B-b | Plazo real del driver con reloj simulado, segundo bot sin resultados | FAIL · `known-failure` | PASS · `unavailable` por agotamiento del plazo, tras consultar el segundo bot |
| Regresión | M1, M2, B1 y U02 de v79 | 4 PASS | 4 PASS |

Las pruebas focales pasan de 11/18 a 18/18. B-a documenta una garantía que ya se cumplía en la base. El caso B-b con el segundo bot vacío distingue el registro del agotamiento aunque ambos candidatos consulten al segundo bot.

- `npm run check` PASS · tipos, lint, 1222/1222 unitarias, 89/89 Cloudflare y 10/10 Python. `npm run typecheck:tests`, `npm run build` y `git diff --check` PASS.
- `check-v83-kdmusic.mjs` PASS · 5/5 en Chromium y 5/5 en WebKit, incluidos `v83-kd-menu-retry` y `v79-fallback`.
- `check-playlist-resume-main.mjs` PASS · 46/46 en Chromium y 46/46 en WebKit. El primer bundle de esta ejecución se compiló antes de ampliar la salida al segundo bot a los demás errores concluyentes de selección sin despacho.
- Con el código final, 10/10 en Chromium y 10/10 en WebKit al repetir los cinco casos focales y `bot-timeout`, `bot-unsupported`, `manual-lane`, `manual-lane-settled` y `single`.

Las 16 pruebas físicas de iPhone siguen NO EJECUTADAS.

## Publicación de v83

Publicada en Cloudflare Workers Free (USD 0) desde `be14933`: entrada `/releases/d968152999633920.html`, deployment `d4d5d605-18c5-4042-9155-06202416232c`, versión `058d0f50-d36e-41c4-a01e-8c1a5ec4dcb5` (87), tráfico 100 %.

Batería completa: `npm run check` PASS (1222/1222 unitarias, 89/89 Cloudflare, 10/10 Python; tipos y lint PASS), `npm run typecheck:tests`, `npm run build`, `npm run test:browser` y `npm run test:browser:run` PASS. Chromium y WebKit: 16/16 módulos, 240/240 casos en cada motor. No hubo módulos fallidos en HEAD, por lo que no se requirió comparación por módulo con v82.

Readback MCP: módulo 342200 bytes, SHA-256 `3b542953a6a1ab693cd518421106c9f8faf05bdfa649c6c80727ff1260940bbc`, 14 bindings y 15 reglas conservados; configuración, secretos por nombre y runtime coinciden. HTTPS: 52/52 rutas estáticas por bytes/SHA, latest y redirección 307/200 con meta, CSP y Turnstile, perfil y biblioteca anónimos 401; `sw.js` 56929 bytes, SHA-256 `1a63cdba757e75757d7d8056af8be3d7928b9735a5a73af395b7ca256aad5d74`. Chromium publicado en 1280×800 y 390×844: meta v83 y cero errores de consola o página. Manifiesto promovido: 9893 bytes, SHA-256 `ed2f8e7d31b8a8cc36132c3af93ea054e86d8f6bd300a25e0bdf7cb7494e4693`; evidencia privada en `.local/test-evidence/publish-v83/`.

Prueba autenticada en Cloudflare: la ejecuta el orquestador. Las 16 pruebas físicas de iPhone siguen **NO EJECUTADAS**; P0-W permanece abierto.

## 2026-12-03 · Prueba en Cloudflare con Telegram real (orquestador)

Pedida por el propietario: «Prueba vos».

**Entorno:**
- v83 publicada en `/releases/d968152999633920.html`; la raíz sirve el meta `d968152999633920`.
- Chromium con una copia temporal del perfil de prueba, autenticado en Pulso y con la sesión de Telegram de prueba.
- Bots: KDMusic (1/2) y DeezerMusicBot (2/2).

**Canción suelta desde Búsqueda: «Yellow» · Coldplay (versión original).**
- KDMusic recibió **una sola** consulta («Probando KDMusic… (1/2)»).
- El bot preparó el archivo y se descargaron 4,3 MB.
- Se guardó la copia y empezó a reproducirse desde la copia local a los **12 s**.
- **No se consultó DeezerMusicBot.**

**Versiones que no tiene ningún bot: remix «Creep (Very 2021 Rmx)» y covers de «Creep».**
- KDMusic no la entregó y se pasó a Deezer, que tampoco.
- Terminó en «Ningún bot entregó un archivo válido · Reintentar» en menos de 3 s.
- No hubo consultas repetidas a KDMusic.

**Filas de Biblioteca.**
- Al tocar la canción de una playlist no apareció `.collection-track-loading` ni ningún `progress`: 0 apariciones en 8 s, con muestreo cada 100 ms.
- La cola quedó preparada.

**Observación aparte, no relacionada con v83.** En la cuenta de prueba aparece el aviso «No pudimos sincronizar. Tus datos locales se conservan.», del área de sincronización de v81/v82. Queda pendiente de diagnóstico.

**Limpieza y evidencia.**
- Las copias del perfil y las capturas se eliminaron.
- Los recuentos están en `.local/tmp/v83-live-0728/`.

La aceptación física en iPhone sigue **NO EJECUTADA**.
