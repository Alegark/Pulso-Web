# T38 · v73 · Avance de descargas en segundo plano · PUBLICADA; ACEPTACIÓN FÍSICA PENDIENTE

Base `origin/release/v72` (`624cba5`, publicación `53ef49abcc81da5f`). En v70 el propietario observó que la cola se detenía tras unas dos canciones con la pantalla bloqueada y reportó D1, D2 y D3 como FALLA. [Acta física](T3-gate-fisico.md#observación-física-del-propietario--2026-11-29--v70--falla)

La reproducción local mantiene un solo elemento de audio. El primer `playing` prepara un rango acotado de la pista siguiente. El service worker reutiliza el cálculo en curso entre peticiones concurrentes del mismo token, asset y selección. Comprueba cada chunk entregado contra el resultado. La selección manual usa una URL nueva y un cálculo propio para verificar incluso los cambios realizados durante el prewarm. Los tickets y su prueba de control siguen sujetos a los Web Locks y a la identidad del medio.

| Requisito | Prueba y señal exigida | Nivel |
|---|---|---|
| B01 · Prewarm temprano, reutilización y un reintento | `player.test.ts` B01 cubre `playing` sin `timeupdate`, prewarm pendiente al avanzar y tres formas de fallo. `check-v71-lockscreen-continuity.mjs --v73` B01 cubre tres pistas sin `timeupdate` en oculto y conserva la URL de la petición pendiente. `check-sw-media-ranges.mjs` cuenta un solo hash con dos peticiones coincidentes. | U, B |
| B02 · `NotAllowedError` y `AbortError` conservan selección e intención | `player.test.ts` B02 comprueba `canplay`, visibilidad y MediaSession con hasta tres reintentos. La prueba B02 de navegador deniega `play()` en la segunda transición, comprueba que MediaSession sigue activa y recupera la misma selección al hacerse visible. | U, B |
| B03 · Vigilante y fallo de medio | `player.test.ts` B03 usa reloj falso con `waiting` y `stalled`, prueba la recuperación al volver visible y ejercita el código 2. La prueba B03 de navegador inyecta 503 para dos selecciones de la segunda pista y comprueba que la tercera llega a `playing`. | U, B |
| B04 · Cierre anormal de IndexedDB | `sw-advance.test.ts` usa el SW real y un IDB falso para comprobar 503 en la petición interrumpida, 206 con bytes correctos en la siguiente y bloqueo tras `versionchange`. `check-sw-media-ranges.mjs` comprueba recuperación de la lectura con los dos backends. | U, B |
| B05 · Control recuperado | `player.test.ts` B05 difiere y consume un `ended` una sola vez. `ownership.test.ts` B05 inyecta pérdida del lock y observa un único `ifAvailable` adicional. La prueba B05 de navegador ejecuta Play, Siguiente y Anterior en oculto tras dejar libre el lock. | U, B |
| B06 · Traza local del avance | `advance-trace.test.ts` comprueba activación, límite, persistencia y códigos cerrados. La prueba B06 de navegador activa la captura desde el panel, comprueba trazas tras `pagehide` y `pageshow` persistidos y vuelve a leerla después de recargar. | U, B |
| Integridad y regresiones | `check-local-playback.mjs` (integrity, playlist), `check-sw-media-ranges.mjs`, suites v68, v69, v71 y v72. | U, B |

Un avance autorizado espera `canplay`, primer plano o MediaSession cuando el navegador rechaza el permiso. Si hay una lectura o un `play()` sin resolución, el vigilante comprueba un plazo de 8 s, recarga una vez y omite hasta tres pistas por incidente. Una comprobación vuelve a evaluar ese plazo al hacerse visible. Los rechazos de permiso esperan un evento de reintento y agotar el límite deja cargada la pista para una acción explícita. Al perder un Web Lock, una nueva adquisición prepara tickets con su nueva prueba de control antes de recuperar la pista o el avance pendiente.

La captura se activa desde el diagnóstico existente. Guarda hasta 64 eventos y latencias en el navegador. Los códigos son cerrados y la traza omite títulos, URLs, mensajes de error, sesión y datos de cuenta. Se muestra en el panel para que el propietario pueda capturarla. Los registros de diagnóstico de la sesión siguen su propio ciclo de vida.

## Resultados de la validación local

Los casos de navegador B01, B02, B03, B05 y B06 tienen cuatro cruces cada uno (Chromium y WebKit con IDB y OPFS).

| Requisito | v72 | Candidato v73 |
|---|---|---|
| B01 | 0/3 U, 0/4 B | 3/3 U, 4/4 B. El SW compartió un hash en los 4 cruces adicionales de la suite de rangos. |
| B02 | 0/2 U, 0/4 B | 2/2 U, 4/4 B |
| B03 | 0/2 U, 0/4 B | 2/2 U, 4/4 B |
| B04 | 0/1 U. La siguiente petición seguía devolviendo 503. | 1/1 U y 4/4 B en la suite de rangos |
| B05 | 0/2 U, 0/4 B | 2/2 U, 4/4 B |
| B06 | 0/4 B. La variante WebKit/IDB se repitió tras un fallo inicial de arranque. | 1/1 U, 4/4 B. Persistencia verificada tras `pagehide` y recarga. |

`npm run check` pasó en la integración (1117 unitarias, 88 Cloudflare y 10 Python). Tras los ajustes de integridad pasaron las 81 unitarias focales. `npm run typecheck:tests`, `npm run build` y `git diff --check` pasaron. La matriz v73 dio 20/20, sin errores de página. Regresiones Chromium/WebKit: v68 24/24, v69 4/4, v71 2/2, v72 2/2, `local-playback` 28/28 de integridad y 4/4 de playlist, y `sw-media-ranges` 4/4. El caso de corrupción v71 vuelve a seleccionar y pausar la segunda pista antes de alterar la tercera para que el avance natural quede fuera del escenario de selección manual.

El runner general `npm run test:browser:run` quedó rojo en 5 módulos en Chromium y 12 en WebKit. La comparación aislada reprodujo los mismos módulos y grupos de aserción en v72. Los registros locales están en `.local/tmp/v73-validation/`.

La instrumentación de Chromium y WebKit en Linux simula visibilidad y MediaSession. El bloqueo real, las interrupciones del sistema y D1/D2/D3 en iPhone quedan **PENDIENTES / NO EJECUTADOS** para v73. Revisión independiente completada; aceptación física pendiente. USD 0.

- Revisión v73 M1/M2: Play explícito supera el límite de reintentos y un lock ocupado descarta la continuación antigua antes de recuperar el control.

## 2026-11-30 · Publicación de v73

Publicada desde `b8f7a35` en Cloudflare Workers Free (USD 0): entrada `/releases/f39c610c98b431ff.html`, despliegue `48370d8f-0013-4675-ac40-23e587630d89`, versión `d06ec118-ef5e-4e01-b8fe-f3d863c2e872` (77, 100 %). MCP verificó el módulo de 340.080 bytes SHA-256 `1b7db4b24a78e86b1efbe37b66a8e4144cf4aabd6447f619813a9d91f9589ba8`, 14 bindings, 15 reglas y configuración preservada. HTTPS verificó latest, 307/200 y meta, 50 rutas estáticas por bytes/SHA, CSP y Turnstile y 401 anónimo de perfil y biblioteca. `sw.js`: 56.780 bytes, SHA-256 `007b1bdb2f3779047e7052088350a1c4691896455b556607bbe82c0adf719c12`.

Chromium publicado en 1280×800 y 390×844: meta v73, biblioteca de cuenta HTTP 200 con perfil autorizado, audio en body oculto con `playsinline`, cero errores de consola o página. Revisión independiente: 0 bloqueantes y 0 altos; M1/M2 corregidos. La batería general conserva los fallos de v72; las pruebas focales pasaron 57/57 y los casos v73 20/20. D1/D2/D3 y aceptación física en iPhone siguen PENDIENTES.

Manifiesto promovido `.local/test-evidence/publish-v73/site-manifest.json`: 9.577 bytes, SHA-256 `06d763bd052e509fa3ecd2741924f059dfa1a7b0dbda5cc69a03d4f19edf150c`; recibos compactos en el mismo directorio privado.
