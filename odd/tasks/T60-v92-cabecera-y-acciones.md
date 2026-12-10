# T60 — v92-C: cabecera común, lista continua y acciones que no se desactivan durante las descargas

- **Estado:** implementado en local; sin publicar. Aceptación física en iPhone (`docs/guides/IPHONE-ACEPTACION.md`: reproducción y descargas): **NO EJECUTADA**.
- **Rama:** `fix/v92-cabecera-y-acciones` (base `6fd62e2`, v91 y v92-D sin publicar).
- **Alcance:** `CollectionHeader`, `AlbumPageController`, lista de filas de `main.tsx`, cola de organización. No toca `LibraryDownloadController`, `DownloadDock`, `TelegramPanel` ni el prefetcher de Spotify (v90-A).

## Problema

1. El álbum tenía botones de texto («▶ Reproducir», «⇄ Aleatorio») y su propio resumen; la playlist, otra cabecera con «Preparando audio…» visible.
2. Playlists, Favoritos y Biblioteca se paginaban de 50 en 50; «Reproducir» del álbum quedaba desactivado durante «Comprobando copias locales…», que iba pista a pista.
3. Cada guardado activa `botImportActive`: favorito, añadir a playlist y tema parpadeaban desactivados y `actWork` descartaba la acción en silencio.

## Requisitos

| Id | Requisito |
| :--- | :--- |
| E1 | Álbum y playlist usan `CollectionHeader`: resumen «N canciones · duración · M descargadas» (cada parte solo si procede), mismas acciones (reproducir/pausar, aleatorio v89, descargar, más), etiquetas «Reproducir álbum», «Pausar playlist», «Reproducir favoritos». Sin «Preparando audio…» visible (solo lectores de pantalla). |
| E2 | Sin paginación: 60 filas al abrir y 60 más con `IntersectionObserver`; filas memorizadas (`LibraryTrackRow`) con `content-visibility: auto`. En el álbum se reproduce en cuanto hay una copia verificada, las pendientes van en `collectionSlots`, se inspeccionan 4 pistas a la vez y una pista local sin comprobar no lanza descarga. |
| E3 | `src/library/organization-intents.ts`: cola de hasta 50 acciones (favorito, añadir a playlist, tema) solo cuando el bloqueo es la importación del bot; se vacía en orden con `act()` y la revisión vigente; estado final fijado y fusión; reflejo inmediato con `aria-busy`; cancelación al cambiar cuenta o contexto; tema inmediato con la copia v89. |

## Invariantes

- `WRITER_LOCK` y la comprobación de revisión no cambian; retirada de copias, recuperación dudosa y cola insegura siguen desactivando.
- Sin barra «Preparando canción…» en filas ni mensajes sobre el reproductor; textos mínimos.
- Las reglas `:has()` sobre `.pulso-app` pasan a atributos de datos (`data-library-detail`, `data-search-active`, `data-detail`): cada fila añadida reestilaba toda la app.

## Matriz base `6fd62e2` → head

| Id | Prueba | Base | Head |
| :--- | :--- | :--- | :--- |
| E1 | `tests/integration/check-v92c-actions.mjs` escenario `header` (Chromium y WebKit); unitaria `collection-summary.test.ts` | FALLA (álbum sin `.collection-header`) | PASA |
| E2 filas | `check-v92c-long-lists.mjs` (600 y 2.000 pistas, ambos motores) | FALLA (50 filas) | PASA: 60 al abrir, todas al final |
| E2 reproducir | `check-v92c-actions.mjs` escenario `inspect` | FALLA (botón desactivado) | PASA, sin descargas |
| E3 navegador | `check-v92c-actions.mjs` escenario `organize` | FALLA (favorito desactivado) | PASA |
| E3 cola | `tests/unit/organization-intents.test.ts` (fusión, estado final, tope 50, cancelación) | n/a | PASA |

Regresión: `check-playlist-resume-main`, `check-download-feedback`, `check-v91-render-offline`, `check-v92-offline-expired`, `check-v69-album-during-download`, `npm run check`, `typecheck:tests`, `build`.

## Limitaciones

- Tareas largas: en Chromium (carga < 1,5) quedan 0–5 tareas de 50–90 ms (render de la app al abrir); el arnés acota a 100 ms, no a 50 ms.
- `check-functional-shell` y `check-shell-layout-focus` ya fallaban en la base (botón «Configuración»); se retiraron de ellos las referencias a la paginación.
- Se eliminaron `check-pagination-focus`, `check-library-pagination` y `pagination.test.ts` (función retirada).

## Segunda ronda (parte B)

Base `057f9f9` → head (rama `fix/v91-r2-colecciones`). Hallazgos B de la revisión independiente de la v91. Arneses en Chromium y WebKit salvo indicación.

| Id | Corrección | Prueba | Base | Head |
| :--- | :--- | :--- | :--- | :--- |
| R2-1 | La cabecera solo se colapsa con Buscar a la vista: `headerCollapsed=(editing\|\|query)&&visible&&!album&&!artist` (prop `surfaceVisible`) | `check-v92c-actions.mjs` escenario `search-header` (390 px: buscar, ir a Inicio y Biblioteca, «Configuración» visible; volver a Buscar) | FALLA | PASA |
| R2-2 | El favorito de la canción que se importa no se pierde: la cola espera `songAdmissionIdle()` y el fin del bloque importar+adjuntar+`refresh` (`importSettling`); `applyWithLiveRevision` relee la revisión vigente y reintenta una vez | Unitaria `organization-intents.test.ts` (reintento, sin escritura si ya cumple, contexto caducado); navegador `organize` marca la pista que se importa (entrada 1, sin audio) y exige `favorite` y `assetId` | FALLA (función inexistente) | PASA |
| R2-3 | La cola se guarda por cuenta en `localStorage` (`pulso:organization-intents:v1:<cuenta>`), se restaura al abrir la biblioteca y se aplica con la revisión vigente. Plazo: 24 h (`ORGANIZATION_INTENT_MAX_AGE_MS`); lo más antiguo se descarta | Unitarias (guardar-recargar-aplicar, otra cuenta no hereda, caducidad, almacenamiento roto); navegador `reload` (recarga con la importación retenida) | FALLA | PASA |
| R2-4 | El favorito del reproductor usa la misma cola, sigue activo y muestra `aria-busy` | navegador `player` | FALLA (desactivado) | PASA |
| R2-5 | `info` por pista reutilizado (`album-info-cache.ts`); los indicadores globales llegan por `row-globals.ts` (menú abierto y botón de reproducir), no por props | `check-v92c-long-lists.mjs`: con 600 y 2.000 filas montadas un favorito guardado repinta 1 fila (contador `libraryTrackRow`) | FALLA (1.800 y 6.000 repintados, con el contador añadido a la base) | PASA (1) |
| R2-6 | Pruebas: 4 inspecciones simultáneas, pista pendiente durante el escaneo, `aria-busy` limpio, cancelación al cambiar de cuenta | navegador `lanes` y `organize`; unitaria de cancelación/cambio de cuenta | PASAN (cubren comportamiento ya correcto) | PASAN |
| R2-7 | Sin «0 canciones» mientras carga o si falla el catálogo (`count=null`); en `metadataOnly` sin copias descargadas se ocultan Reproducir y Aleatorio | Unitaria `collection-header.test.tsx` | FALLA | PASA |
| R2-8 | `organize()` ya no ignora `full`/`stale`: reenlaza el contexto y reintenta, o usa el aviso de error existente | Solo unitaria del resultado `full`/`stale` de la cola (`organization-intents.test.ts`); el aviso de `organize()` no tiene prueba de navegador | n/a | PASA (parcial) |
| R2-9 | Filas con clave propia en una lista plana (sin tramos de 15) | `check-v92c-long-lists.mjs`: la fila que cruza el índice 15 conserva su elemento al quitar la primera | FALLA | PASA |
| R2-10 | Tema encolado descartado (cambio de cuenta, contexto o plazo): sale de la copia guardada y el tema visible vuelve al almacenado | navegador `theme-expiry` (plazo vencido: `data-theme`, copia de arranque e IndexedDB coinciden); unitaria `onDrop` | FALLA | PASA |
| R2-11 | Retirados `album-header-meta.ts` y su prueba (sin uso) | `tsc`, `ui-wording-v89.test.tsx` | n/a | PASA |
| R2-12 | Búsqueda de una canción tocada: sin barra ni frase visibles; el estado se anuncia solo a lectores de pantalla; «Cancelar» discreto | `check-playlist-full-download-main.mjs` modo `queue-single-edition` (sin `progress` visible, frase solo `pulso-visually-hidden`) | FALLA (1 `progress` visible) | PASA esas aserciones |

Limitaciones y causas ya existentes en la base:

- `check-shell-layout-focus.mjs` y `check-functional-shell.mjs` ya fallaban en `057f9f9` por causas ajenas a las filas (el stub de `serviceWorker` sin `addEventListener`/`ready`, la cuenta obligatoria y la configuración de Telegram obligatoria). Se corrigieron esas tres cosas y se navega a Biblioteca > Playlists > lista; la aserción de 50 filas de `check-shell-layout-focus` pasa a 60 (lista continua; el 50 de `check-functional-shell` es un recuento de copias presentes de 51 pistas y sigue siendo válido). Siguen fallando antes de llegar a esas aserciones porque la interfaz cambió: `check-functional-shell` en «Inicio vacío» (texto y botones de v89+) y `check-shell-layout-focus` en «Comprobar archivos locales». Reescribirlas es trabajo aparte.
- `check-playlist-full-download-main.mjs` modo `queue-single-edition` falla en la base y en head en su última aserción (`trace` sin la búsqueda `single`), posterior a las aserciones de R2-12.
- R2-2 en navegador no falla en la base: la ventana de carrera depende del orden entre el renderizado y la escritura IndexedDB y no se reproduce de forma determinista; la prueba determinista es la unitaria.
- El botón de reproducir de cada fila sigue suscrito a la marca global `playDisabled`; es una hoja mínima, el resto de la fila no se repinta.

## Tercera ronda

Base `94cf300` → head (rama `fix/v91-mejoras`). Hallazgos de la revisión de la v91. Arneses en Chromium y WebKit.

| Id | Corrección | Prueba | Base | Head |
| :--- | :--- | :--- | :--- | :--- |
| R3-1 | `applyWithLiveRevision` captura el rechazo por revisión (como `editTrack`) y reintenta una vez con la revisión vigente; si vuelve a fallar devuelve `false` | Unitaria `organization-intents.test.ts` (el doble lanza la excepción) | FALLA | PASA |
| R3-2 | `SelectedSongActions`: texto y `<progress>` solo para lectores de pantalla (`pulso-visually-hidden`); «Cancelar carga» discreto | `check-download-feedback.mjs` (`assertNoVisibleProgress` en Buscar y álbum) | FALLA | PASA |
| R3-3 | `enqueueRebinding`: tras `stale` se restauran las acciones guardadas antes de encolar; no se pierden al guardar | Unitaria `organization-intents.test.ts` | FALLA | PASA |
| R3-4 | Al pasar a `local` con un álbum abierto: guardado vuelve a Biblioteca, suelto muestra sus canciones locales (`album-local-mode.ts`) | Unitaria `album-local-mode.test.ts` (la decisión); el efecto en `main.tsx` solo lo cubre el tipado | FALLA | PASA |
| R3-5 | `Deferred` admite `onFail`; si falla el chunk de `TelegramPanel` se libera `setupReady` | Unitaria `deferred-boundary.test.tsx` | FALLA | PASA |
| R3-6 | Fallo al guardar una acción (descarte definitivo, cola llena) por el aviso temporal (`createSaveFailureNotice`), nada informativo | Unitaria `playback-notice-v89.test.tsx` | FALLA | PASA |
| R3-7 | La presentación de inserción termina en `settled`, no en `inserted`; comentario corregido | Unitaria `insertion-presentations.test.ts` | FALLA | PASA |

Limitaciones: R3-4 y R3-5 no tienen prueba de navegador del cableado en `main.tsx`.

## Publicación de v91

Workers Free (USD 0) sirve [v91](https://pulso-web.pruebassoftware.workers.dev/releases/3158d61f01db8343.html) (entrada `/releases/3158d61f01db8343.html`), código `56ff8ef`, deployment `86d12da8-7077-408c-903f-4d9f959301e1`, versión `4aff90bc-75e7-4bca-8a31-c48d43959dac` (95), tráfico 100 %. Publicada con `scripts/publish-cloudflare.mjs` (preflight, freeze, publish y verify) sobre la base v90 (manifiesto SHA-256 `1c704841073e36b59480247013e1df28ae7bdc59833e7c572dd8e4e4582ac1a6`).

- **Batería local:** la completa pasó sobre `d55a7aa` (1.393 unitarias, 91/91 Cloudflare, 10/10 Python; 16/16 casos de navegador en Chromium y 16/16 en WebKit). Sobre `56ff8ef` (solo cambió el build de las páginas de fixtures y su prueba) se repitió `npm run check` (1.393/1.393, 91/91, 10/10), `typecheck:tests`, `build`, `tests/integration/check-v91-build.mjs` (bundle inicial 298,8 KB, 64 rutas en la lista de precaché, 29 chunks diferidos) y `test:browser` + `test:browser:run`: 16/16 en Chromium y 16/16 en WebKit.
- **Comparación con v90 por módulo:** sin módulos con casos fallidos; no hizo falta repetir ninguno sobre `63f2eb1`. Sin regresiones.
- **Cloudflare por MCP:** módulo de 342.643 bytes, SHA-256 `fa126590e7a9fdac64c2349fa80125e28ecd3ba668b18918d639f4bd4ecfab65` (idéntico a v90); 14 bindings y 15 reglas (`run_worker_first`) conservados, sin `serve_directly`, sin cambios de infraestructura; runtime, settings, nombres de secretos y bindings coinciden con lo esperado.
- **Cloudflare por HTTPS:** `latest.json` apunta a la entrada nueva; raíz 307/200 con `pulso-release` `3158d61f01db8343`; 83 rutas estáticas por bytes/SHA, `sw.js` de 60.018 bytes (SHA-256 `d8f99e975a892b30ae1bb8fb07dd328f3b14e5663c4ae34375a06bb915cc3433`); CSP y clave Turnstile coherentes con el binding; 401 anónimo en perfil, biblioteca y playlist de YouTube. Freeze: 86 archivos, 14 inmutables de v90 retirados (1.929.704 bytes) por la política de retención. `publish` y `verify` pasaron a la primera.
- **Chromium contra la web publicada** (1280×800 y 390×844, contexto limpio, sin el perfil de prueba): meta nuevo y 0 errores de consola o de página. «Configuración abre» no se pudo comprobar: sin sesión solo se ve la pantalla de acceso; queda para la prueba autenticada.
- **Manifiesto promovido:** 16.623 bytes, SHA-256 `1cb6a8607dc2aa4b66b520ca6e167c57be385ce426c796080b58ea558832933f`; recibos en `.local/test-evidence/publish-v91/` (fuera de Git).
- **Prueba autenticada con Telegram real: la ejecuta el orquestador.**
- **iPhone: NO EJECUTADA** (las 16 pruebas físicas A1–E1 siguen PENDIENTES; P0-W permanece abierto).

## 2026-12-10 · Prueba en vivo con Telegram real (orquestador)

Se probó la v91 publicada (`/releases/3158d61f01db8343.html`) en Chromium, con una copia temporal del perfil de prueba autenticado y Telegram real. El diagnóstico de sesión estaba activado.

- **Configuración, con chunks diferidos:** abre con 11 grupos. Herramientas, Diagnóstico y Conexiones cargan sin errores.
- **E2, lista continua:** en la playlist de 72 canciones, al bajar hasta el final aparecen las 72 filas.
  - No queda paginación en las filas.
  - Las dos coincidencias de «Página …» son del panel Archivos locales de Herramientas, que sigue paginado.
- **E1, cabecera común:** el álbum muestra «Reproducir álbum», aleatorio y «9 canciones · 28 min · 9 descargadas». Ya no están los botones antiguos `album-play-btn` y `album-shuffle-btn`.
- **E3, acciones durante la descarga:** mientras se descargaba «Until I Found You», «Favorito» de otra fila seguía activo.
  - Al pulsarlo quedó `aria-pressed=true` al momento, y tras la descarga mostraba «Quitar favorito».
  - Se revirtió para dejar la cuenta de prueba como estaba.
- **v90 H1 / H3:** «Until I Found You», sin descargar, sonó al primer toque a los 6 s.
  - El dock mostró «Última: KDMusic bot | Music Search · 7,8 s · 1 bot».
  - Lo entregó KDMusic al primer intento.
- **Sin barras:** 0 `progress` visibles en las filas durante la descarga.
- **Limpieza:** las copias del perfil se eliminaron. Los recuentos están en `.local/tmp/v91-live-2136/` del checkout principal.
- **iPhone físico:** **NO EJECUTADA**.
