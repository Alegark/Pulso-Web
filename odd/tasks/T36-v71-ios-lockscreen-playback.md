# T36 · Continuidad y recuperación de reproducción en pantalla bloqueada de iOS (v71)

Estado: **EN CURSO**. Alcance del incremento web; la aceptación física de D1/D2/D3 en iPhone sigue **PENDIENTE** y solo puede reportarla el propietario.

## Origen y alcance

La observación física aportada el 2026-11-29 para v70 (`/releases/8343797dc7910080.html`) informa FALLA en D1/D2/D3: la reproducción se detiene tras aproximadamente dos canciones / 5–6 minutos bloqueado, «Reproducir» en la pantalla bloqueada no responde y entrar a la app es necesario; después de audio externo no retoma. El resto de pruebas continúa NO EJECUTADO. T36 mejora la continuidad del único `HTMLAudioElement`, la intención de reproducción, la precarga acotada de la pista siguiente y el estado de Media Session. No modifica el Worker ni la lectura/protección de assets.

## Requisitos

- **U-V71-01 · Intención y transición continua:** `Player.activeIntent` conserva la orden vigente mientras una pista está `loading`/`buffering`; `loadedmetadata` no la convierte en pausa. En `ended`, el cambio automático a la siguiente pista mantiene el elemento de audio sin `pause()` ni `load()` y conserva la intención.
- **U-V71-02 · Prewarm de una siguiente pista local:** precalienta como máximo un origen local verificado cuando hay reproducción activa, duración finita mayor de 15 s, posición de al menos 5 s y 20 s o menos restantes. Reutiliza exactamente el URL que incluye `?selection=`. Pausa, cambio de selección/cola/modos, rechazo local, suspensión y demás cambios de cola cancelan el `AbortController`; un rechazo o `false` del prewarm no bloquea el avance.
- **U-V71-03 · Recuperación al reanudar:** `play()` vuelve a seleccionar la misma pista y conserva la posición cuando el origen está roto, falta, tiene `networkState === 3` o una tubería pausada no preparada (`readyState === 0 && networkState === 0`). Un `AbortError` benigno mientras el elemento sigue reproduciendo no marca error ni borra la intención.
- **U-V71-04 · DOM y Media Session:** el único audio vive adjunto al `document.body`, con `hidden` y `playsinline`. Media Session declara `none` sin selección, `playing` durante carga/buffer con intención y posición válida; registra play/pause/anterior/siguiente/seek y deja `seekbackward`/`seekforward` en `null`. Se reinstalan handlers al iniciar o cambiar la pista y al volver visible sin autoplay. El guard de propietario/reserva se conserva. El guardado de posición en progreso usa 2 s visible y 15 s oculta.

## Invariantes y límites

- Un único `HTMLAudioElement` persistente; selección, generación, owner, `sourceProtection`, `handoff`, `pagehide`, `verifyOnRead`, `ownerAllowed` y `clientId` conservan su autoridad y orden.
- El prewarm solo llama `fetch` en mismo origen bajo `/_pulso/media/<sourceUUID>` y con cuenta/owner/estado de mutación aptos; pide `Range: bytes=0-1`, `cache: no-store`, `credentials: same-origin` y `AbortSignal`. Solo acepta 206 con `Content-Length` entero de 1 a 64 tras drenar el cuerpo; cualquier otra respuesta cancela el cuerpo, y 200 no se convierte en audio persistido.
- Restaurar, volver de `visibilitychange` o reinstalar Media Session no reproduce automáticamente. No añade audio silencioso, `loop=true` con salto en `timeupdate`, wakelock, bucles de foco ni heartbeat para impedir suspensión (SPEC §I.player y §I.background).
- Chromium y WebKit de escritorio validan código y comportamiento de navegador, no iOS físico ni ejecución sostenida en pantalla bloqueada. Conforme a SPEC §I.background, el navegador no expone necesariamente las interrupciones de otras apps: no se promete recuperación/paridad nativa tras audio externo o llamadas sin observación real.
- La observación FALLA de D1/D2/D3 corresponde únicamente a v70. D1, D2 y D3 sobre v71 quedan PENDIENTES hasta el propietario; las otras pruebas físicas siguen NO EJECUTADAS.

## Matriz de trazabilidad

| Requisito | Unitarias | Integración de navegador | iPhone v71 |
|---|---|---|---|
| U-V71-01 | `tests/unit/player.test.ts`: ended sin pause/load, `activeIntent`, metadata y pausa obsoleta/real | `check-v71-lockscreen-continuity.mjs`: Chromium + WebKit, transición real del elemento y estado de Media Session | D1: PENDIENTE; D3: PENDIENTE |
| U-V71-02 | `tests/unit/player.test.ts`: umbrales, una solicitud, URL exacto, cancelación y fallos | `check-v71-lockscreen-continuity.mjs`: IDB/OPFS, rango, URL de selección y 409 tras corrupción | D1: PENDIENTE |
| U-V71-03 | `tests/unit/player.test.ts`: error/red/origen ausente/tubería fría y AbortError | `check-v71-lockscreen-continuity.mjs`: acción `play`, pipeline roto y posición conservada | D2: PENDIENTE |
| U-V71-04 | `tests/unit/media-session.test.ts`: estados, posición, handlers y limpieza | `check-v71-lockscreen-continuity.mjs`: elemento DOM, acciones, `setPositionState`, reinstalación y guardado oculto | D1/D2/D3: PENDIENTE |

## Validación automática local · 2026-11-29

La validación local del 2026-11-29 en `release/v71` terminó así:

- `npm run typecheck`, `npm run typecheck:tests`, `npm run lint` y `npm run build`: **PASS**.
- `npm run test:unit`: **1104/1104 PASS**.
- `node tests/integration/check-v71-lockscreen-continuity.mjs`: **2/2 PASS**, Chromium y WebKit.
- `node tests/integration/check-sw-media-ranges.mjs`: **2/2 PASS**, IDB y OPFS.
- `PULSO_T27_MODE=integrity node tests/integration/check-local-playback.mjs head=<build>`: **28/28 PASS**, `runs=3`; sin mediciones de carga.
- `node tests/integration/check-v68-continuous-and-album.mjs`: **24/24 PASS**, Chromium y WebKit.

La integración específica usa audios de muestra en IDB/OPFS y Media Session simulada. Comprueba la transición sin `pause()`/`load()`, URL precalentado exacto, estado y posición, reinstalación de handlers, guardado visible/oculto, recuperación desde pausa, cancelación del prewarm y rechazo `409` tras corrupción. Estos resultados validan código y navegador; no prueban iOS físico, audio externo ni reproducción sostenida con pantalla bloqueada.

## Aceptación física requerida

El propietario debe probar sobre la versión v71 publicada los casos D1, D2 y D3 de `docs/guides/IPHONE-ACEPTACION.md`: avance de al menos tres canciones bloqueado, controles play/pause/siguiente/anterior en pantalla bloqueada y diez canciones / unos 30 minutos. Informar también si el caso tras audio externo retoma; se registra como límite observado, no como garantía del navegador. La prueba v70 FALLA está transcrita en `T3-gate-fisico.md`; no reutilizarla para v71.

## Revisión quirúrgica y batería prepublicación · 2026-11-29

Correcciones de auditoría aplicadas en `release/v71`:

- Las dos actualizaciones de posición de Media Session comprueban propietario y disponibilidad de `navigator.mediaSession` antes de leerla.
- `maybePrewarmNext` inicia el proveedor desde una cadena de promesas para capturar errores síncronos. Una respuesta `false` o un rechazo deja reservado el intento fallido con `ready: false`; no hay reintento para la misma pareja `(entryId, rawSrc)` mientras no se cancele al cambiar pista, cola o modos. El `ended` automático descarta ese prewarm no listo y genera una URL nueva con `selectionUrl`.
- Las pruebas unitarias cubren `false`, rechazo y excepción síncrona, varios `timeupdate` dentro de los últimos 20 s y avance sin bloqueo por `ended`. La integración T36 fija `defaultPlaybackRate`/`playbackRate` en 0,5, mantiene `playbackRate` en 0,5 al arrancar «T36 Camino», espera 450 ms antes de medir el throttle oculto y restaura el getter nativo de `error` al reasignar `src`.

| Validación | Resultado |
|---|---|
| `npm run check` | PASS: typecheck, lint, unitarias 1105/1105, Cloudflare 88/88 y Python 10/10 |
| `npm run typecheck:tests` | PASS |
| `npm run build` | PASS |
| 3 ejecuciones consecutivas de `node tests/integration/check-v71-lockscreen-continuity.mjs` | 6/6 PASS: Chromium 3/3 y WebKit 3/3 |

| Suite de integración | Chromium | WebKit / otro | Total |
|---|---:|---:|---:|
| `node tests/integration/check-sw-media-ranges.mjs` | IDB 1 + OPFS 1 | — | 2/2 |
| `PULSO_T27_MODE=integrity node tests/integration/check-local-playback.mjs head=dist` | 14/14 | 14/14 | 28/28 |
| `PULSO_T27_MODE=playlist node tests/integration/check-local-playback.mjs head=dist` | 2/2 | 2/2 | 4/4 |
| `PULSO_COLLECTION_FILTER=queue node tests/integration/check-collection-removal-current.mjs` | 2/2 (IDB + OPFS) | — | 2/2 |
| `PULSO_BROWSER=webkit PULSO_COLLECTION_FILTER=idb:queue node tests/integration/check-collection-removal-current.mjs` | — | IDB 1/1 | 1/1 |
| `node tests/integration/check-v68-continuous-and-album.mjs` | 12/12 | 12/12 | 24/24 |
| `node tests/integration/check-v69-album-during-download.mjs` | 2/2 | 2/2 | 4/4 |
| `node tests/integration/check-youtube-import.mjs` | 12/12 | 12/12 | 24/24 |
| `node tests/integration/check-spotify-import.mjs` | 2/2 | 2/2 | 4/4 |
| `node tests/integration/check-settings-design.mjs` | 4/4 | 4/4 | 8/8 |
| `node tests/integration/check-v67-storage-removal.mjs` | 5/5 | 5/5 | 10/10 |
| `node tests/integration/check-v66-polish.mjs` | 2/2 | 2/2 | 4/4 |
| `node tests/integration/check-ux-v65.mjs` | 8/8 | 8/8 | 16/16 |
| `node tests/integration/check-download-feedback.mjs` | 8/8 | 8/8 | 16/16 |
| `node tests/integration/check-persistent-cache-main.mjs` | 13/13 | 13/13 | 26/26 |
| `node tests/integration/check-account-library-main.mjs dist` | 6/6 | 6/6 | 12/12 |
| **Batería de 16 suites** |  |  | **191/191 PASS** |

En `check-collection-removal-current.mjs`, WebKit ejecutó solo `idb:queue` (1/1). El runner usa un contexto efímero donde Playwright WebKit WPE no expone OPFS; el caso `opfs:queue` ya había fallado antes con `phase: "open"`, antes de iniciar escritura.

El diagnóstico previo del runner heredado `npm run test:browser:run` registró fallos fuera del alcance v71: Chromium 11/16 suites principales PASS y fallos en `metadata-rescan`, `artwork`, `artwork-containers`, `opfs` y `library`; WebKit 4/16 suites principales PASS con fallos que incluyen `metadata-rescan`, `artwork`, `artwork-containers`, `opfs` y `library` (además de otros grupos). Esta batería focal de 16 suites terminó PASS; esos fallos heredados no se atribuyen ni se convierten en cobertura de T36.

**D1, D2 y D3 físicos en iPhone siguen PENDIENTES / NO EJECUTADOS.** Los resultados de Chromium/WebKit no sustituyen esa aceptación; T36 permanece EN CURSO.

## Revisión independiente y publicación Cloudflare · 2026-11-29

Revisión independiente `gemini-4-neon` (medio): dictamen **`Seguro publicar v71`**, con **0 Bloqueantes / 0 Altos / 0 Medios / 1 Bajo**. El hallazgo `[Bajo]` en `src/main.tsx:192` devuelve `response.status === 200` después de cancelar el cuerpo de la respuesta; se evaluó sin impacto.

Publicada Pulso Web v71 en Cloudflare Workers Free (USD 0), desde `release/v71` sobre el código validado `ae4c658a301e820e249d8df397c258f3380d6f72`. La entrada vigente es [`/releases/399ed435a99959d5.html`](https://pulso-web.pruebassoftware.workers.dev/releases/399ed435a99959d5.html). MCP confirmó el despliegue `9db3d2d7-2f6a-4ae2-bb6c-39759e19428d`, versión `e019676b-22c7-4d7f-ab56-5888ef0a7738`, **versionNumber 75**, 100 % y `createdAt: 2026-11-29T07:46:04.378806Z`. El Worker ocupa **340.080 bytes**, SHA-256 `1b7db4b24a78e86b1efbe37b66a8e4144cf4aabd6447f619813a9d91f9589ba8`; el manifiesto promovido ocupa **9.577 bytes**, SHA-256 `b7a53586c1c81c08027185228dcf273832cb54cacdb7347e3c856fbceca7e322`. La retención fue de **0 publicaciones anteriores** y **0 archivos copiados**; el sitio contiene 50 rutas estáticas, con **15** reglas `run_worker_first`, **14** bindings, `observability: null`, `logpush: false` y sin cabecera `X-Pulso-Diag`. Recibos mínimos en `.local/test-evidence/publish-v71/`.

Verificación en vivo con el perfil autorizado de Chromium headless: PASS en escritorio `1280×800` y móvil `390×844`; en ambos el meta es `399ed435a99959d5`, `GET /api/account-library` devuelve HTTP `200` y el único `<audio>` sigue conectado al `document.body`, `hidden` y con `playsinline`. Resultado global: `consoleErrors: 0`, `pageErrors: 0`, `diagResponses: 0`, `ownerMusicDeleted: 0`. El recurso v70 `/releases/8343797dc7910080.html` devuelve `404` sin `Accept: text/html` y sirve la app v71 con ese `Accept`; `/api/youtube-playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf` sin sesión devuelve `401`.

La matriz Chromium/WebKit y las comprobaciones HTTP no aceptan iOS físico. Safari/WebKit no garantiza recuperar la reproducción después de audio externo; queda como limitación observada que el propietario debe probar. **D1, D2 y D3 físicos en iPhone siguen PENDIENTES / NO EJECUTADOS; las 16 pruebas físicas siguen NO EJECUTADAS y T36 permanece EN CURSO.**
