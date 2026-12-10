# T57 · v90-H · Tocar una canción pendiente, plural del dock, bot que entrega y caché negativa de Spotify

Base `1b214f6` (v89 publicada más T56). Rama `fix/v90-mejoras`. Aceptación física en iPhone (`docs/guides/IPHONE-ACEPTACION.md`): **NO EJECUTADA**.

## Problema

- Al tocar en una playlist una canción sin descargar, se descarga («✓ 1 de 1 guardadas») pero no suena. Desde `71a95d3` (v49): `LibraryDownloadController.start` llamaba `capturePlay(!!restore)`, y `captureSongPlayback(purpose='playback',…)` recibía el booleano en `purpose`. `attempt.play` salía en silencio por `purpose!=='playback'` y la colección pendiente quedaba sin activar.
- El dock decía «1 de 1 guardadas».
- No se veía qué bot entregó cada canción: la línea «Última» solo contaba bots probados.
- `readSpotifyRelease` devolvía `null` igual en un 404 que en un fallo de red; con el navegador en línea, un fallo de red entraba 7 días en la caché negativa (T56).

## Requisitos

- **H1.** Tocar una canción pendiente de una playlist la descarga y la reproduce, y la reproducción continúa con la siguiente. La captura de reproducción no recibe argumentos (`pickCapture`, `src/library/capture-selection.ts`); `TelegramPanel` pasa `()=>captureSongPlayback()`; si `play` termina sin activar la colección se limpia `pendingCollectionContext`. Sin barra «Preparando canción…» en la fila ni avisos sobre el reproductor.
- **H2.** Todo texto de progreso guardado usa `savedProgressText`: «1 de 1 canción guardada», «2 de 3 canciones guardadas» (dock, aria-label, botón de colección, notificaciones).
- **H3.** La línea «Última» del dock antepone la etiqueta del bot que entregó (`winningBotSlot` → `orderedProviders(bots)`). Una sola línea, dentro del dock.
- **H4.** Solo «no encontrada» (404, otro 4xx o respuesta válida sin portada) entra en la caché negativa. Un fallo de red o un 5xx lanza `SpotifyUnavailable`; el prefetcher lo trata como transitorio (`transient`, reintentos de 30 s, 2 min y 10 min) y no escribe `saveProviderMiss`. `enrichSpotifyPlaylist` lo trata como «sin dato».

## Matriz

| Req. | Nivel | Prueba |
|---|---|---|
| H1 | U | `T57-H1-U1` (`v90-tocar-y-reproducir.test.ts`): con `play:true`, `capturePlay` se llama sin argumentos con `restore` verdadero y falso; el lote conserva `recoverPending`. |
| H1 | B | `check-playlist-resume-main.mjs` modo `single` (Chromium y WebKit): minirreproductor «Pista 3» con «Pausar», `testonly-plays` ≥ 1, cabecera «Pausar playlist», 0 `progress` en la lista, sin «Copia guardada» ni `alert`; después «Pista 4» (búsqueda y lectura en la traza, minirreproductor). Búsquedas `['Pista 3','Pista 3','Pista 4']`, copias `[false,false,true,true]`. `update-single` sigue con 0 reproducciones. |
| H2 | U | `download-notifications.test` (`collectionOutcome`), `v85-removal-backup-panels` (aviso pendiente), `savedProgressText` en `ui-wording-v89.test`. |
| H2 | B | Literales actualizados en `check-playlist-resume-main`, `check-account-library`, `check-playlist-full-download-main` y `check-download-feedback`. |
| H3 | B | Modo `single` (bot 101 falla, 102 entrega): «Última: deezermusicbot · … · 2 bots». |
| H4 | U | `T57-H4-U1` (`readSpotifyRelease`: 404 y respuesta vacía → `null`; red y 503 → `SpotifyUnavailable`); `T57-H4-U2` (`artwork-prefetch.test.ts`: el fallo de red no escribe la caché negativa y se reintenta; la respuesta sin portada sí). |
| Regresión | B | `check-download-feedback.mjs`, `check-v90-spotify-covers.mjs`. |
| Aceptación física | D | iPhone: NO EJECUTADA. |

## Desviaciones

- La línea «Última» sigue dependiendo del diagnóstico de la sesión (ya lo hacía); la etiqueta se resuelve con el orden actual de bots, igual que el índice `winningBotSlot`. Se antepone la etiqueta en lugar del título.
- No se añadió la precondición de otra cola en pausa en el modo `single`.

## Evidencia local

| Requisito | Base `1b214f6` | Head |
|---|---|---|
| H1 · U1 | Falla (módulo `capture-selection` inexistente). | Pasa. |
| H1/H3 · B `single` | Chromium: falla (el dock no llega a «1 de 1 canción guardada» en 45 s; la canción no suena). | Chromium y WebKit pasan. |
| H2 · U | `download-notifications` (1) y `v85-removal-backup-panels` (2) fallan. | Pasan. |
| H4 · U2 | Falla (el fallo de red entra en la caché negativa). | Pasa. |

- `check-playlist-resume-main.mjs` completo: 91 casos pasan; `single` repetido tras el último ajuste en Chromium y WebKit.
- `check-download-feedback.mjs` Chromium y WebKit pasan. `check-v90-spotify-covers.mjs`: 23/24 filas con imagen en ambos motores.
- `npm run check`: 1.333 unitarias y 91 de servidor pasan; `typecheck:tests`, `build` y `git diff --check` pasan. Registros en `.local/tmp/v90h/`.

## Segunda ronda

Base `f625cec` → head: este commit (rama `fix/v90-mejoras`). Aceptación física en iPhone: **NO EJECUTADA**.

- **H1 (navegador).** `check-playlist-resume-main.mjs` modo `single` exige además que «Pista 4» suene (`testonly-plays` ≥ 2). Corrección BAJA: `pendingCollectionContext` se limpia cuando una petición de reproducir termina sin llegar a `attempt.play` (`settlePlayRequest`, enganchado en el `start` de `LibraryDownloadController`). Prueba: `T57-R2-U1` (`v90-tocar-y-reproducir.test.ts`).
- **H3.** La etiqueta del bot ganador se guarda al medir la canción (`winningBotLabel(songSeq)`, memoria de las últimas 50) en lugar de resolver `winningBotSlot` con el orden actual del dock. Prueba: `T57-R2-U2` (`ordered-bot-acquisition.test.ts`): al reordenar los bots la etiqueta no cambia.
- **H4.** Corregido contra el 502 real del Worker: ver «Segunda ronda» de T56 (`T57-H4-U1` reescrita, `T57-H4-U3`, `T57-H4-U4`).

## Tercera ronda

Base `b7e1651` -> head (este commit).

| Hallazgo | Prueba | Base | Head |
|---|---|---|---|
| MEDIO: tocar mientras Telegram arranca perdía el contexto de playlist (el `finally` de `start` lo limpiaba con la petición aparcada en `waiting.current`) | `T56-R3-U3` (`settleUnlessParked`); se limpia al soltar la petición aparcada sin reproducir | FALLA | PASA |
| BAJO: `songSeq` reiniciado heredaba la etiqueta del bot de otra canción | `T57-R3-U1` | FALLA | PASA |

## Publicación de v90

Workers Free (USD 0) sirve [v90](https://pulso-web.pruebassoftware.workers.dev/releases/8c05826f38c2198d.html) (entrada `/releases/8c05826f38c2198d.html`), código `63f2eb12d63a4ca3be29907cffeb42bff7860f17`, deployment `b2c438d9-7590-4e31-9386-c74e262c2b28`, versión `2f49628a-71ce-4900-bac3-f521da0eb3c1` (94), tráfico 100 %. Publicada con `scripts/publish-cloudflare.mjs` (preflight, freeze, publish y verify) sobre la base v89.

- **Batería local (una sola vez, sobre `63f2eb1`):** `npm run check` PASA (1.348/1.348 unitarias, 91/91 Cloudflare, 10/10 Python), `typecheck:tests` y `build` PASAN; matrices de navegador `test:browser` + `test:browser:run` PASAN 16/16 casos en Chromium y 16/16 en WebKit, sin casos fallidos.
- **Comparación con v89 por módulo:** no hubo módulos con casos fallidos, por lo que no hizo falta repetir ninguno sobre `c78e7e0`; sin regresiones frente a v89.
- **Cloudflare por MCP:** módulo de 342.643 bytes, SHA-256 `fa126590e7a9fdac64c2349fa80125e28ecd3ba668b18918d639f4bd4ecfab65` (v89: 342.769 bytes); 14 bindings y 15 reglas (`run_worker_first`) conservados, sin `serve_directly`, sin cambios de infraestructura; runtime, settings, nombres de secretos y bindings coinciden con lo esperado.
- **Cloudflare por HTTPS:** `latest.json` apunta a la entrada nueva; raíz 307/200 con `pulso-release` `8c05826f38c2198d`; 53 rutas estáticas por bytes/SHA, `sw.js` de 59.018 bytes (SHA-256 `4069acf75ff36efb4c2ecb5fe3ccf837f2c916a0cfe98a80a19981eb6c5c5454`); CSP y clave Turnstile coherentes con el binding; 401 anónimo en perfil, biblioteca y playlist de YouTube. Primer `publish`: la verificación inmediata dio `Bytes o SHA-256 distintos: listen.html` (propagación del borde); `verify` repetido 20 s después pasó completo.
- **Chromium contra la web publicada** (1280×800 y 390×844, contexto limpio): meta nuevo y 0 errores de consola o de página.
- **Manifiesto promovido:** 10.040 bytes, SHA-256 `1c704841073e36b59480247013e1df28ae7bdc59833e7c572dd8e4e4582ac1a6`; recibos en `.local/test-evidence/publish-v90/` (fuera de Git).
- **Prueba autenticada con Telegram real: la ejecuta el orquestador.**
- **iPhone: NO EJECUTADA** (las 16 pruebas físicas A1–E1 siguen PENDIENTES; P0-W permanece abierto).

## 2026-12-10 · Prueba en vivo con Telegram real (orquestador)

Se probó la v90 publicada (`/releases/8c05826f38c2198d.html`) en Chromium, con una copia temporal del perfil de prueba autenticado y Telegram real. El diagnóstico de sesión estaba activado.

- **H1.** En la playlist de 72 canciones, ninguna conservada, se tocaron tres canciones sin descargar:
  - «when you sleep» sonó a los 8 s;
  - «molly and sex» sonó a los 8 s;
  - «Dine N'Dash» sonó a los 15 s.

  En los tres casos el dock mostró «1 de 1 canción guardada», y no hubo ningún `progress` en las filas.
- **Avance continuo.** Con «Dine N'Dash», tras saltar a 25 s del final, la playlist pasó sola a «Weird Fishes / Arpeggi».
  - Al saltar a 3 s del final no avanzó, pero es un artefacto de la prueba: el salto no deja ventana para la precarga.
- **Bot que entregó, H3, según el dock desplegado:**
  - «Dine N'Dash»: «Última: Deezer Music | Songs to profile · 13,1 s · 2 bots». Se probó KDMusic primero y entregó Deezer.
  - «Yellow · Coldplay», canción suelta desde Buscar: KDMusic (1/2), 4,3 MB, guardada y sonando en 8 s.
- **C1, portadas de Spotify.** En la playlist importada de Spotify, 50 de 50 filas visibles con portada a los 25 s.
- **C2, orden de Buscar.** Con «Coldplay», las primeras filas fueron Coldplay (Artista), Parachutes, A Rush of Blood to the Head, X&Y y Ghost Stories (Álbumes).
- **Evidencia y limpieza.** Las copias del perfil se eliminaron. Solo se conservan los recuentos, en `.local/tmp/v90-live-1813/` del checkout principal.
- **iPhone físico:** **NO EJECUTADA**.
