# T45 · Álbum original de estudio en portadas v80

## Causa observada en v79

La captura del propietario muestra dos resultados de iTunes `/search?entity=song` para «Te Llevo para Que Me Lleves», de Gustavo Cerati. La fila 0 es `Infinito` (`997813556`) y la fila 2 es `Amor Amarillo` (`325221745`). Ambas filas tienen `releaseDate: 1993-11-01`, la fecha de la canción. El lookup conjunto de las colecciones devuelve `2015-06-02` y el copyright «esta Compilación» para `Infinito`, frente a `1993-11-01` para `Amor Amarillo`.

`PlayerArtworkProvider` resolvía ese empate por índice. El mismo patrón permitía que el soundtrack de 2018 precediera a `A Night At The Opera` (1975) para «Bohemian Rhapsody». En Buscar, `musicSearchCatalog` deduplicaba las sugerencias empatadas por relevancia conservando la primera fila de iTunes.

## Cambio de Ronda 1

- El proveedor solicita la fecha de colección en un lote de hasta 20 IDs si quedan varias colecciones candidatas y la consulta no fija un álbum ni una edición. Prioriza álbumes completos y ediciones estándar, usa la fecha real y desempata después por copyright e índice. Los créditos de Prince y Prince & The Revolution comparten el criterio de coincidencia de artista.
- `searchArtwork` detecta filas de una misma grabación por título y artista normalizados, y comparte el caché de colecciones en memoria (500 entradas, 30 minutos). Las fechas y el copyright llegan a `catalogSongsFromBatch` y `songArtwork`. Entre sugerencias de igual relevancia, Buscar prefiere álbum de estudio, álbum completo, edición estándar, fecha más temprana, ausencia de copyright de compilación y orden de origen, en ese orden.
- El relay admite lotes de hasta 20 IDs enteros seguros para metadatos de colección. Una respuesta 429, 503 o un error de red del lookup permite seguir clasificando con los metadatos disponibles.
- T26 usa la firma `v3:` y conserva en `meta` la comprobación de portadas ambiguas por firma, incluidas las que se confirman sin cambio de álbum. Se propagan los aliases faltantes. I1 limita las escrituras de prefetch a `pulso-web-cache-v1`. I3 conserva la agrupación y excluye el enriquecimiento Spotify.

## Matriz de aceptación

| ID | Nivel | Criterio |
|---|---|---|
| U1 | Unidad | El proveedor y Buscar eligen `Amor Amarillo` y su portada con las fechas reales. |
| U2 | Unidad | Queen resuelve al álbum estándar `A Night At The Opera` de 1975. |
| U3 | Unidad | Elton John resuelve a `Honky Château (Bonus Track Version)` por fecha, aun con copyright de compilación. |
| U4 | Unidad | Prince resuelve a `Purple Rain` con crédito de The Revolution. |
| U5–U7 | Unidad | 503, 429 y error de red del lookup conservan un resultado de búsqueda. |
| U8 | Unidad | Una única colección candidata emite cero lookups. |
| U9 | Unidad | T26 cambia `Infinito` a `Amor Amarillo`, propaga aliases y evita reconsulta con la firma persistida. |
| R1 | Servidor | El relay acepta 20 IDs seguros, rechaza lotes inválidos y conserva el lookup individual de edición. |
| B1 | Chromium y WebKit | La sugerencia en Buscar muestra `Amor Amarillo` con su portada y un único lookup por lotes. |
| B2 | Chromium y WebKit | La portada sembrada cambia de álbum y de SHA-256 en T26, y la recarga emite cero peticiones nuevas de iTunes. |
| D | iPhone físico | A1, A2, B1, B2, C1–C7, D1–D4 y E1. Las 16 siguen **PENDIENTES / NO EJECUTADAS**. Véase [Aceptación física](../../docs/guides/IPHONE-ACEPTACION.md). |

## Resultados de Ronda 1

| Comando | Resultado |
|---|---|
| `npm run check` | PASS · 1193/1193 unitarias, 89/89 de servidor, 10/10 de Python |
| `npm run typecheck:tests` | PASS |
| `npm run build` | PASS |
| `node tests/integration/check-v80-original-album-artwork.mjs` | PASS · 2/2 Chromium y 2/2 WebKit |
| `node tests/integration/check-v78-album-artwork-and-lockscreen.mjs` | PASS · 3/3 Chromium y 3/3 WebKit |
| `node tests/integration/check-v75-covers-main.mjs` | PASS · WebKit 1/1 en la primera corrida y Chromium 1/1 al repetir con `V75_ENGINE=chromium`. En la primera corrida, Chromium agotó 45 s esperando las tarjetas de la cuenta B después de completar los controles de portadas de la cuenta A. |
| `node tests/integration/check-persistent-cache-main.mjs` | PASS · 14/14 Chromium y 14/14 WebKit |
| `node tests/integration/check-v77-account-and-artwork.mjs` | PASS · 4/4 Chromium y 4/4 WebKit |
| `git diff --check` | PASS |

Engram de entrada, en solo lectura, verificó proyecto, contenido completo, byte count y SHA-256 de 39/39 archivos ODD. La batería completa de publicación de 16 suites por motor, CodeRabbit CLI, revisión independiente, sincronización de Engram, PR y publicación de v80 siguen **PENDIENTES / NO EJECUTADAS**. La aceptación física corresponde al propietario y sigue **PENDIENTE / NO EJECUTADA**.

En /data había 7 748 378 624 bytes libres al inicio, 7 727 280 128 antes de limpiar y 7 739 002 880 después. Se retiraron 11 546 726 bytes de artefactos medidos, 11 166 924 de `dist/` y 379 802 de `.local/tmp/v80-r1/`. El espacio libre aumentó 11 722 752 bytes durante la limpieza. `.local/browser-tests/` estaba ausente. Se conservaron los informes de V78 y T26 en `.local/test-evidence/` y el informe del primer V75 en `.local/tmp/v75-covers/R1-report.json` para documentar el timeout.
