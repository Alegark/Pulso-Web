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
