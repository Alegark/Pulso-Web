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

Engram de entrada, en solo lectura, verificó proyecto, contenido completo, byte count y SHA-256 de 39/39 archivos ODD. La batería completa de publicación, las revisiones y la publicación se registran en las rondas posteriores. La aceptación física corresponde al propietario y sigue **PENDIENTE / NO EJECUTADA**.

En /data había 7 748 378 624 bytes libres al inicio, 7 727 280 128 antes de limpiar y 7 739 002 880 después. Se retiraron 11 546 726 bytes de artefactos medidos, 11 166 924 de `dist/` y 379 802 de `.local/tmp/v80-r1/`. El espacio libre aumentó 11 722 752 bytes durante la limpieza. `.local/browser-tests/` estaba ausente. Se conservaron los informes de V78 y T26 en `.local/test-evidence/` y el informe del primer V75 en `.local/tmp/v75-covers/R1-report.json` para documentar el timeout.

## Ronda 2 — revisiones privadas (CodeRabbit CLI y revisión independiente)

- **Revisión independiente (`gemini-4-neon` medio, solo lectura sobre `2232bd4..991b4a4`):** `Seguro avanzar` (0 Bloqueantes, 0 Altos, 0 Medios, 0 Bajos, 1 Nit: deduplicar y acotar `ids` a 20 dentro de `lookupArtworkCollections`).
- **Revisión profunda local en privado con CodeRabbit CLI (`--agent --deep --base-commit 2232bd4`, sin comentarios en GitHub):** 0 Critical, **1 Major** (`markChecked` en `src/library/artwork-prefetch.ts` sellaba `compilation:<key>` con `MAX_SAFE_INTEGER` aunque `lookupArtworkCollections` hubiera degradado por 429/503/red).

## Ronda 3 — cierre de hallazgos y batería completa PASS

- Cerrados el **Major** de CodeRabbit (`lookupArtworkCollections` devuelve `{ collections, degraded }`, `ProviderOutcome` expone `collectionLookupDegraded?: true` y `ArtworkPrefetcher` no persiste `markChecked` cuando `collectionLookupDegraded` es verdadero, con prueba unitaria de recuperación tras `503` → `200` → recarga con `0` peticiones) y el **Nit** de la revisión independiente (deduplicación y tope de 20 enteros seguros dentro de `lookupArtworkCollections`).
- `npm run check`: **PASS** (`1.195/1.195` unitarias, `89/89` servidor, `10/10` Python); `typecheck:tests`, `build`, `test:browser` y `git diff --check`: **PASS**.
- Matrices de navegador: **Chromium 16/16 PASS**, **WebKit 16/16 PASS**.
- Integración: `check-v80-original-album-artwork.mjs` **4/4 ×2 PASS**, `check-v79-download-uncertain-recovery.mjs` **8/8 PASS**, `check-v78-album-artwork-and-lockscreen.mjs` **6/6 PASS**, `check-v75-covers-main.mjs` **2/2 PASS**, `check-v77-account-and-artwork.mjs` **8/8 PASS**.
- `check-persistent-cache-main.mjs`: en la primera pasada WebKit dio 14/14 y Chromium 13/14 por C05 (`7` peticiones en el servidor con `0` bytes, `0` imágenes y `0` intentos en la página offline durante el cierre de la página anterior); al repetir sobre el mismo árbol limpio dio **28/28 PASS** (`14/14` Chromium y `14/14` WebKit, `reopen-offline` con `requests: 0, attempts: 0, count: 30` en ambos motores).
- Limpieza: retirados `dist/`, `.local/browser-tests/`, `.local/tmp/v80-r3/` (`15.562.681` bytes) y carpetas temporales de evidencia T26.
- Pendientes: revisión independiente final sobre el delta (Ronda 4), publicación Cloudflare + verificación pública + sincronización Engram + PR (Ronda 5) y las **16 pruebas físicas de iPhone** de `docs/guides/IPHONE-ACEPTACION.md` (**PENDIENTES / NO EJECUTADAS**).

## Ronda 4 — revisión independiente final

Revisión independiente `gemini-4-neon` medio, solo lectura sobre `2232bd4..f22d00f`: **Seguro publicar v80**, 0 Bloqueantes y 0 Altos. CodeRabbit CLI privado: 0 Critical y 1 Major, cerrado en `f22d00f` con T45-U10.

## Publicación v80 (2026-12-02)

Cloudflare Workers Free (USD 0) publicó código `f22d00f`, entrada `/releases/89ef8f4f8016cc75.html`, deployment `4498b25f-7889-4a8c-862e-37354dbcb91a`, versión `55e78b6e-3eb3-44d9-b6cd-12ac376da2f8` (84). MCP y HTTPS PASS: 14 bindings, 15 reglas, `observability: null`, `logpush: false`, 52 rutas estáticas, latest, meta, CSP, Turnstile y 401 anónimo; Chromium escritorio y móvil sin errores de consola o página. La primera lectura HTTPS tras el PUT devolvió el puntero anterior; la verificación posterior pasó. Manifiesto promovido: 9.893 bytes, SHA-256 `cc16a68b357a94be653b93ea101c67ef13692a62f72d9f0d4a459e53323d1169`.

El GET real del relay para las dos colecciones devolvió **403**, no 200: el coordinador verificó bloqueo de Apple al egress de Cloudflare, también para un ID; la validación de lotes acepta dos IDs y rechaza inválidos y 21 IDs. El navegador consulta iTunes directamente y recibió 200. Las 16 pruebas físicas de iPhone siguen **PENDIENTES / NO EJECUTADAS**; P0-W permanece abierto.
