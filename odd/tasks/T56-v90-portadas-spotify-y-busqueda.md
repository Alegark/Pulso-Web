# T56 · v90-A · Portadas de Spotify importadas y orden de Buscar

Base `ba8ff62` (v89 integrada, sin publicar). Rama `fix/v90-portadas-spotify-y-busqueda`.

Las canciones importadas de Spotify nacen sin portada. Solo `enrichSpotifyPlaylist` añade la URL, pista a pista. Se corta al cambiar de contexto o con el primer 429, se guarda por dispositivo y no se sincroniza. En un iPhone nuevo o tras restaurar no hay portada. La precarga de T40/T41 excluye Spotify, salvo una búsqueda aproximada en iTunes que exige duración > 0 y título y crédito idénticos («A, B» nunca coincide con «A & B»). En Buscar, la puntuación da la misma prioridad a una coincidencia en el título que al artista exacto. LRCLIB responde antes que iTunes, de modo que «ColdPlay · ColdPlay» o un EP de piano de versiones aparecen primero y sin portada.

## Requisitos

- **C1.** Toda pista suelta de Spotify sin portada de catálogo lleva su `spotifyTrackId` en el `PrefetchJob`. El prefetcher pide `/api/spotify-track/<id>`, baja la imagen por el relay y la guarda con la clave de fila en `pulso-web-cache-v1` (T26). Mínimo 600 ms entre pedidos a Spotify. Un 429 pausa 60 s (o el `Retry-After` mayor) y conserva la cola. Si Spotify no da portada se prueba iTunes con las reglas de v76. Si tampoco, el fallo queda en la caché negativa de T26 (firma `v3s:<id>` si no hay consulta).
- **C2.** Buscar ordena con la función pura `rankMusicChoices` (`src/library/music-search-rank.ts`) en niveles fijos: 0 artista exacto · 1 sus álbumes (completos antes que single, EP o recopilatorio) · 2 sus canciones · 3 el resto (título igual a la consulta, luego artista, álbum, canción) · 4 versiones (cover, karaoke, tribute, piano, instrumental, lullaby, in the style of, o un artista que solo contiene la consulta; no se penalizan si la palabra está en la consulta) · 5 LRCLIB sin respaldo del catálogo · 6 LRCLIB con título igual al artista. El panel ya no reordena. LRCLIB se retiene hasta el primer lote de iTunes o 2,5 s. Mientras carga la portada, el hueco es neutro (sin ♪). Las sugerencias se memorizan.

## Excepción a T40/I8

T40 I8 excluía Spotify de la precarga («ninguna petición de red»). C1 la levanta solo para pistas sueltas sin `catalogUrl`, y es segura porque:

1. Escribe únicamente en `pulso-web-cache-v1` (T26) con `saveProvider(clave de fila)`. No escribe en `tracks`, `settings` ni en `spotify-catalog-release` de `pulso-web-local-v1`. Lo que en v75 creó álbumes de una sola canción fue escribir metadatos en la pista; aquí no se tocan.
2. `artwork-prefetch.ts` sigue sin importar `spotify-catalog` ni `storage/database` (lo comprueba V75-U6). La lectura de Spotify se inyecta desde `main.tsx` (`spotifyRelease`).
3. La agrupación no cambia: `libraryAlbumCards` y `groupStorageDownloads` idénticos antes y después, con 0 álbumes de una sola canción (T56-C1-U1 y B).
4. El relay y la CSP ya permiten `i.scdn.co`. No se tocan.

## Invariantes

- **I1.** Cero escrituras de precarga en `pulso-web-local-v1` (la prueba traba `indexedDB` durante U3 y U4).
- **I2.** Metadatos de iTunes cada 3,1 s y pausa de 60 s ante 429/503 (T41). Spotify añade su propio ritmo de 600 ms.
- **I3.** Tarjetas de álbum y grupos de descargas sin cambios, 0 álbumes de una canción.
- **I4.** `rankMusicChoices` no añade, quita ni reescribe filas y conserva el orden de entrada dentro de cada nivel.

## Matriz

| Caso | Nivel | Evidencia |
|---|---|---|
| C1 · trabajos | U | `T56-C1-U1`: 72 pistas (algunas con duración 0 y créditos «A, B») generan `spotifyTrackId`; oráculo T41. `T56-C1-U2`: con portada de catálogo no se pide Spotify. |
| C1 · precarga | U | `T56-C1-U3`: ritmo de 600 ms, 429 pausa 60 s y se reanuda, solo T26. `T56-C1-U4`: iTunes de respaldo y fallo registrado. |
| C1 · playlist | B | `check-v90-spotify-covers.mjs` (Chromium y WebKit): ≥ 95 % de filas con imagen sin abrir canciones, tarjetas y grupos idénticos, 0 `spotify-catalog-release`, recarga sin red con 0 peticiones. |
| C2 · orden | U | `T56-C2-U1` «Coldplay»; `U2` «coldplay piano»; `U3` consultas típicas y acentos; `U4` palabra de versión en la consulta y pureza. |
| C2 · orden | B | `check-v90-search-order.mjs` (Chromium y WebKit): primera fila = artista, completos antes que EP, LRCLIB al final y nunca antes del primer lote de iTunes. |
| Regresión | U/B | `music-search-catalog.test.ts` actualizado, `check-v75-covers-main.mjs`, `music-search-combined.mjs`. |
| Aceptación física | D | Pruebas del propietario en iPhone (NO EJECUTADA). |

`check-music-search-main.mjs` ya fallaba en la base y no se usa como criterio. `check-music-search-flow.mjs` exige un freeze y `sync_odd_memory.py`; no se ejecuta en esta ronda.

## Evidencia local

| Requisito | Base `ba8ff62` | Head |
|---|---|---|
| C1 · U1, U3, U4 | Fallan (sin `spotifyTrackId`, sin `spotifyRelease`). | Pasan. |
| C1 · B | Chromium: 0 de 24 filas con imagen en 120 s. | Chromium 23/24 y WebKit 23/24, 23 pedidos a Spotify separados ≥ 598 ms. |
| C2 · U1 | LRCLIB «ColdPlay · ColdPlay» primero. | Pasa. |
| C2 · B | Chromium y WebKit 0/2: primera fila `lrclib:1`. | 2/2. |

## Verificaciones al cierre

- `npm run check`: 1.320 unitarias, 91 de servidor y 10 de Python pasan. `npm run typecheck:tests`, `npm run build` y `git diff --check` pasan.
- `check-v75-covers-main.mjs`: R1 2/2 (Chromium y WebKit).
- `check-v90-spotify-covers.mjs`: Chromium y WebKit 23/24 filas con imagen. Con `V90_RATE_LIMIT=1` (un 429 simulado, `Retry-After: 1`) Chromium también pasa, con 24 pedidos a Spotify (uno repetido tras la pausa).
- `check-v90-search-order.mjs`: 2/2. `music-search-combined.mjs` pasa.
- Registros en `.local/tmp/v90a/`. La aceptación física en iPhone sigue **NO EJECUTADA**.
