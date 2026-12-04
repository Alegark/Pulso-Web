# T43 — v78: portadas de álbum y pantalla bloqueada

Estado: validación PASS y revisión independiente Seguro publicar v78; publicada v78 en Cloudflare Workers Free. Aceptación física en iPhone pendiente.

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

## Correcciones de revisión y batería (Ronda 3c)

La revisión previa dejó cambios en la selección de álbumes y colaboraciones, el desempate de ediciones, la comprobación persistente de recopilatorios, sus alias, la ordenación de prefetch y la prioridad y revocación de imágenes de MediaSession, con pruebas unitarias. Las rutas de prioridad y matcher se restringieron a HTTP/HTTPS para no interceptar blobs; el límite de espera de `artwork-containers` se amplió a 60 segundos. La limpieza explícita del elemento de audio ya estaba presente.

Resultado global **NO PASS**: `npm run check` pasó (1179 unitarias, 88 de servidor, 10 Python); `typecheck:tests`, `build`, `test:browser` y `git diff --check` pasaron. Chromium pasó 16/16; WebKit quedó en 14/16: `metadata-rescan` agotó el plazo y el caso AAC de 44.000 chunks agotó una espera experimental de metadatos. Esa espera se retiró al no resolver el fallo; antes de introducirla una ejecución focal pasó y otra falló con `NotSupportedError`. La causa no está confirmada.

La primera integración v78 pasó sus seis casos funcionales, pero falló por cuatro errores WebKit de acceso a blobs en lockscreen; no se ejecutó una segunda corrida. v75 pasó R1 2/2 en cada una de dos corridas; caché persistente 28/28, expulsión 2/2, v77 8/8, v72 2/2, v71 2/2 y biblioteca de cuenta 12/12 pasaron. La batería completa se ejecutó antes de retirar la espera experimental, por lo que debe repetirse sobre la versión corregida. No se creó commit ni se publicó. Las 16 pruebas físicas de iPhone siguen **PENDIENTES / NO EJECUTADAS**; la sincronización de memoria queda pendiente por instrucción expresa.

## Correcciones de revisión y cierre de batería (Ronda 3d)

Resultado **NO PASS; cierre pendiente**. Se amplió a 60 s la espera de WebKit (Chromium conserva 30 s) y el matcher compila su propio bundle temporal con limpieza, sin depender de `dist/`. Los siete arreglos de revisión previos abarcan selección de álbum y colaboraciones, desempate de ediciones, comprobación persistente de recopilatorios, conservación de alias, orden de prefetch y prioridad y revocación de portadas de MediaSession.

`check` pasó (1179 unitarias, 88 servidor, 10 Python), al igual que `typecheck:tests`, `build`, `test:browser`, Chromium 16/16 y `git diff --check`. WebKit dio inicialmente 15/16 por `artwork-containers`: reproducción AAC de 44.000 chunks falló en `play` con `NotSupportedError`; una repetición pasó 16/16, sin resolver la causa intermitente. La primera integración v78 pasó 6/6 casos funcionales, pero salió con dos errores WebKit de acceso a blobs; una ejecución diagnóstica de lockscreen volvió a registrar dos errores durante `seed-and-app-start`, antes de la fase de activación del service worker, sin correlación con las URL creadas en la página instrumentada. La causa exacta sigue sin confirmar y no se ejecutó una segunda integración v78 limpia. v75 R1 2/2, caché persistente 28/28, expulsión 2/2 y v77 8/8 pasaron. No se creó commit ni se publicó. Las 16 pruebas físicas de iPhone siguen **PENDIENTES / NO EJECUTADAS**; la sincronización de memoria queda pendiente por instrucción expresa.


## Ronda 3e — arneses y batería

Resultado **NO PASS; sin commit ni publicación**. El service worker se activa en la página de preparación antes de sembrar los datos y la portada; lockscreen pasó tres corridas consecutivas en ambos motores, sin errores. El arnés AAC usa preload y reintenta una vez únicamente ante NotSupportedError con audio.error nulo; dos corridas focales consecutivas pasaron, pero la matriz WebKit falló después en los 44.000 chunks: NotSupportedError con MediaError código 4, por lo que no se reintentó ni se declara resuelto.

- check PASS: 1179 unitarias, 88 servidor y 10 Python; typecheck:tests, build, test:browser y git diff --check PASS.
- Chromium PASS 16/16; WebKit FAIL 15/16 (artwork-containers, AAC 44.000 chunks).
- Integración v78: dos corridas PASS, 6/6 por corrida en ambos motores y cero errores. v75 R1 2/2, caché persistente 28/28, expulsión 2/2 y v77 8/8 PASS.
- La revisión independiente final, la sincronización de memoria y las 16 pruebas físicas de iPhone siguen PENDIENTES / NO EJECUTADAS. La validación completa y el commit local quedan pendientes hasta resolver el fallo de WebKit.

## Ronda 3f — estabilidad WebKit: fallo focal

Resultado **NO PASS; sin commit**. El arnés crea audio y URL nuevos por intento y limita a tres los intentos ante NotSupportedError de play con MediaError nulo o código 4. La primera corrida focal WebKit falló en AAC de 44.000 chunks con «The operation is not supported»; se detuvo la validación (0/1 PASS; las otras cuatro corridas y la batería final no se ejecutaron). `npm run test:browser` pasó. La lectura de memoria falló con `KeyError` por ausencia del recibo de T43; no se sincronizó ni sobrescribió memoria. Revisión independiente final, sincronización Engram y las 16 pruebas físicas de iPhone siguen PENDIENTES / NO EJECUTADAS.

## Ronda 3h — loopback HTTP Range en `artwork-containers` y validación completa PASS

Resultado **PASS (commit local listo para revisión independiente final)**. El diagnóstico con `GST_DEBUG` y `WEBKIT_GST_USE_PLAYBIN3=0` confirmó que el fallo intermitente (~50 %) de `44000 chunks AAC propios` (`12.914.649` bytes) en WebKitGTK 27.2 provenía de `BlobResourceHandle` + `queue2` sobre `blob:` > 2 MiB (no del archivo MP4). Se restauró el fixture `manyChunks` original intacto en `tests/browser/artwork-containers.ts` y se añadió un endpoint loopback acotado `/__test-media` con HTTP `206 Partial Content` en `scripts/run-browser-tests.mjs` (sin tocar `src/` ni relajar aserciones; `176 chunks` sigue sobre `blob:`).

- Focal WebKit `artwork-containers`: **5/5 PASS** consecutivas.
- `npm run check`: **PASS** (1.179 unitarias, 88 servidor, 10 Python); `typecheck:tests`, `build`, `test:browser` y `git diff --check`: **PASS**.
- Matriz de navegador: **Chromium 16/16 PASS**, **WebKit 16/16 PASS**.
- Integración v78: **2/2 corridas PASS** (6/6 por corrida en Chromium y WebKit, 0 errores).
- Regresiones: `check-v75-covers-main.mjs` **2/2 PASS**, `check-persistent-cache-main.mjs` **28/28 PASS**, `check-artwork-eviction-main.mjs` **2/2 PASS**, `check-v77-account-and-artwork.mjs` **8/8 PASS**.
- Limpieza: retirados `dist/`, `.local/browser-tests/` y temporales de ejecución (`15.613.514` bytes en R3h; `/data` libre 7.882.379.264 bytes).
- Pendientes: revisión independiente final (Ronda 4), publicación Cloudflare + verificación pública + sincronización Engram (Ronda 5) y las **16 pruebas físicas de iPhone** de `docs/guides/IPHONE-ACEPTACION.md` (**PENDIENTES / NO EJECUTADAS**).

## Ronda 4 — revisión independiente final

`gemini-4-neon` medio, solo lectura sobre `e016aa4..54656e0`: **Seguro publicar v78**; 0 Bloqueantes, 0 Altos, 0 Medios, 0 Bajos y 2 NITs. Cerrados 7/7 hallazgos de Ronda 3.

## Publicación v78 (2026-12-02)

Cloudflare Workers Free (USD 0): entrada `/releases/c447048fa99af693.html`, código `54656e0`, despliegue `a18ee754-2298-4539-ab97-defa63c1a49d`, versión `caaaa286-36ac-43ca-b12c-c3aa0ca87bd2` (82). MCP verificó 14 bindings, 15 reglas, `observability: null` y logpush desactivado; HTTPS verificó latest, meta, 52 rutas estáticas, CSP, Turnstile y 401 anónimo en `/api/account-profile` y `/api/account-library`. Primera lectura de un asset 404 tras PUT, repetición de verificación PASS. Chromium público escritorio y móvil: meta v78 y cero errores de consola y página; la URL visible final permanece en `/`. Manifiesto promovido: 9.893 bytes, SHA-256 `d6ee6e383cf81bc63b2a0bcacbd0cedf43b6be884d22222e78d2c3ce437970d1`. Las 16 pruebas físicas de iPhone siguen **PENDIENTES / NO EJECUTADAS**.
