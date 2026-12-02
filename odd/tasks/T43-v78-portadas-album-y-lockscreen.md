# T43 — v78: portadas de álbum y pantalla bloqueada

Estado: EN CURSO. Implementación y validación focal completas; batería completa ejecutada con fallos, revisión independiente y aceptación física pendientes. No publicar todavía.

## Causas y objetivo

El selector trataba colaboraciones como equivalentes sin priorizar la grabación sin colaboración, mezclaba recopilatorios homónimos con álbumes de estudio y priorizaba fechas antes que ediciones estándar. La portada incrustada bloqueaba las carátulas de catálogo. La actualización asíncrona de MediaSession podía publicar la siguiente pista antes de resolver su portada.

La prioridad prevista es **Manual > Álbum iTunes/catálogo > Incrustada**; una elección manual oculta también prevalece. El matcher debe preferir la coincidencia sin colaboración, álbumes de estudio con título propio sobre recopilatorios homónimos, y la edición estándar frente a las especiales del mismo álbum. El pre-calentamiento de MediaSession mantiene como máximo la pista actual y sus vecinas, con revocación de URL y aislamiento de cuenta.

## Invariantes y aceptación

- I1: prefetch solo lee `pulso-web-local-v1` y escribe sus resultados exclusivamente en T26 (`pulso-web-cache-v1`).
- I3: no cambiar la agrupación de álbumes ni ejecutar `enrichSpotifyPlaylist` desde prefetch.
- Presupuesto USD 0; no se habilitan mecanismos prohibidos en SPEC §I.player o §I.background.
- Las 16 pruebas físicas de `docs/guides/IPHONE-ACEPTACION.md` siguen **PENDIENTES / NO EJECUTADAS**; solo el propietario puede realizarlas.
- La validación focal de la ronda 1c está completa; la batería completa de la ronda 2 no pasó, y siguen pendientes la revisión independiente y la aceptación física del propietario.

## Evidencia histórica de implementación parcial (antes de Ronda 1c)

- `npm run check`: 1171 unitarias, 88 de servidor y 10 de Python pasaron antes del último ajuste en `main.tsx`; `typecheck:tests` y `build` también pasaron antes de ese ajuste. Tras él pasó `npm run typecheck`.
- `check-persistent-cache-main.mjs`: 26/28; C03 falló en Chromium y WebKit con dos solicitudes frente a cero esperadas (línea 340). C04 pasó en ambos. Se retiró después una búsqueda añadida al pre-calentamiento, pero falta repetir la regresión y confirmar la causa. Los tiempos de esa ejecución no son válidos: carga de un minuto superior a 1,5.
- Las pruebas de aceptación física siguen NO EJECUTADAS. La integración v78 y la comprobación de conflictos manuales/vida útil de MediaSession siguen pendientes.
- `check-v75-covers-main.mjs`: 0/2 motores; Chromium esperaba 30 trabajos y observó 31 (línea 211), WebKit falló la expectativa de desempate de colección (línea 212). La prueba comenzó antes del último ajuste de `main.tsx`; hace falta investigar y volver a ejecutarla.


## Ronda 1c — diseño y alcance implementado

- MediaSession conserva como máximo tres pistas: actual, siguiente y anterior. El resolver consulta primero el estado local; una portada manual visible prevalece y una ocultación manual o estado no disponible se representa como `hidden`, que bloquea el fallback síncrono. En los demás casos consulta solo T26 local (catálogo y proveedor), sin iniciar `fetch`, y usa la portada incrustada si falta o falla la caché. Se revocan las URL al salir de la ventana y al retirar la caché o cambiar de cuenta.
- La selección síncrona utiliza la clave compartida de la pista; las generaciones impiden que una resolución antigua reactive una portada tras un cambio de ventana. Las pruebas unitarias cubren el primer cambio A → B, prioridad y ocultación manual, fallback, cancelación obsoleta y revocación.
- La nueva matriz de navegador usa datos sintéticos, mide por separado prioridad y fallback offline, matcher y persistencia en T26 con I1/I3, y primera metadata de B con el documento oculto. La pantalla bloqueada se simula mediante MediaSession en Linux; no es aceptación de iPhone.
- El fixture v75 enfrenta una recopilación Greatest Hits con su álbum de estudio y mantiene las expectativas de 30 imágenes y 12 búsquedas difusas.
- En una ejecución de diagnóstico WebKit comunicó errores de acceso a blobs y solicitudes con el proxy del fixture; la aserción de pista había pasado, pero esa corrida no se aceptó. El fixture de pantalla bloqueada se repitió con T26 offline y rutas que bloquean destinos externos, sin proxy en WebKit: dos diagnósticos 2/2, sin errores de navegador ni peticiones externas.

La batería completa 16/16, la revisión independiente y las 16 pruebas físicas de iPhone continúan **PENDIENTES / NO EJECUTADAS**. No se ha ejecutado el helper de Engram en esta ronda por instrucción expresa del coordinador; la memoria ODD deberá sincronizarse y verificarse posteriormente.

### Validación focal de la versión final

- `npm run check`: PASS, 1176 unitarias, 88 de servidor y 10 de Python.
- `npm run typecheck:tests`, `npm run build` y `git diff --check`: PASS.
- `check-v78-album-artwork-and-lockscreen.mjs`: dos corridas consecutivas PASS, cada una con tres casos en Chromium y tres en WebKit; la transición de pantalla bloqueada usó T26 offline, sin errores de navegador ni destinos externos observados.
- `check-persistent-cache-main.mjs`: PASS 28/28, 14 por motor, incluidos C03 y C04.
- `check-v75-covers-main.mjs`: PASS R1 2/2 (Chromium y WebKit), con 30 imágenes, 12 búsquedas difusas, sin peticiones offline y con I1/I3 verificados.
- `check-artwork-eviction-main.mjs`: PASS 2/2 (Chromium y WebKit).
- `check-v77-account-and-artwork.mjs`: PASS 8/8 (4 por motor).
- `check-v72-lockscreen-track-controls.mjs`: PASS 2/2 (Chromium y WebKit), sin errores de navegador ni destinos externos.
- `check-v71-lockscreen-continuity.mjs`: PASS 2/2 (Chromium y WebKit), sin errores de navegador ni destinos externos.

Limpieza de Ronda 1c: se retiraron el `dist/` generado, los logs y perfiles/evidencias temporales de esta ronda, incluidos dos directorios de pruebas interrumpidas; 20.325.889 bytes aparentes inventariados. `/data` tenía 7.896.993.792 bytes disponibles al comenzar y 7.913.955.328 al finalizar la limpieza; la variación del espacio libre incluye actividad concurrente del sistema. Se conserva este resumen versionado; no se tocaron Engram, credenciales, sesiones ni datos reales.

## Batería completa pre-publicación (Ronda 2)

Ejecutada en serie el 2026-12-02 sobre `37ea0612237c75f07a8ceb4465423567a58f286c`. Resultado global **NO PASS**; no autoriza publicación.

| Comprobación | Resultado |
| --- | --- |
| `npm run check` | PASS: 1176 unitarias, 88 servidor, 10 Python |
| `npm run typecheck:tests`, `npm run build`, `git diff --check`, `npm run test:browser` | PASS (4/4) |
| Matriz Chromium | PASS: `passed: true`, 16/16 |
| Matriz WebKit | FAIL: `passed: false`, 15/16 |
| `check-v78-album-artwork-and-lockscreen.mjs` | FAIL (salida 1) |
| `check-v77-account-and-artwork.mjs` | PASS |
| `check-v75-covers-main.mjs` | FAIL (salida 1) |
| `check-artwork-eviction-main.mjs` | PASS |
| `check-persistent-cache-main.mjs` | PASS |
| `check-account-library-main.mjs` | PASS |
| `check-startup-splash.mjs` | PASS |
| `check-v74-logo.mjs` | PASS |
| `check-v72-lockscreen-track-controls.mjs` | PASS |
| `check-v71-lockscreen-continuity.mjs` | PASS |
| `check-youtube-import.mjs` | PASS |
| `check-spotify-import.mjs` | PASS |
| `check-v69-album-during-download.mjs` | PASS |
| `check-v68-continuous-and-album.mjs` | PASS |
| `check-v67-storage-removal.mjs` | PASS |
| `check-v66-polish.mjs` | PASS |
| `check-ux-v65.mjs` | PASS |
| `check-sw-media-ranges.mjs` | PASS |
| `check-download-feedback.mjs` | PASS |

- WebKit `artwork-containers`: `44000 chunks AAC propios` falló en reproducción con `play: NotSupportedError: The operation is not supported.`
- v78: las seis comprobaciones funcionales de prioridad, matcher y lockscreen pasaron (tres por motor), pero la suite salió 1 por tres errores WebKit `Cannot load blob ... due to access control checks` en lockscreen.
- v75: 1/2; `chromium:V75-R1` falló con `TimeoutError: page.waitForFunction: Timeout 45000ms exceeded.`; WebKit PASS.
- Las 16 pruebas físicas de `docs/guides/IPHONE-ACEPTACION.md` siguen **PENDIENTES / NO EJECUTADAS**. La revisión independiente y la sincronización y verificación de memoria también quedan pendientes.

Limpieza de Ronda 2: retirados `dist/`, `.local/browser-tests/`, los logs de `.local/tmp/v78-r2/` y artefactos de prueba identificados de esta ejecución; 15.661.297 bytes de archivos inventariados. `/data` libre: 7.909.863.424 bytes antes y 7.914.762.240 después; la variación incluye actividad concurrente. Se conserva este resumen de resultados y fallos.
