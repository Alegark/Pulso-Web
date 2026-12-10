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
