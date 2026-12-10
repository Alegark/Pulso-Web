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

## Segunda ronda

Base `f625cec` → head: este commit (rama `fix/v90-mejoras`). Aceptación física en iPhone: **NO EJECUTADA**.

Hallazgos de la revisión independiente de la v90 y su prueba (cada una falla en `f625cec` y pasa en head):

| Hallazgo | Cambio | Prueba |
|---|---|---|
| C1 · el 502 real del Worker (H4) | `readSpotifyRelease` lee `reason`/`upstreamStatus` del 502: 404/410 o `metadata-format` → `null`; el resto lanza `SpotifyUnavailable`. Tras 3 fallos seguidos se pausa solo Spotify (60 s hasta 10 min, backoff doble); la fila con consulta pasa a iTunes y las demás esperan. | `T57-H4-U1/U3/U4` (`v90-tocar-y-reproducir.test.ts`, `artwork-prefetch.test.ts`); mock 502 con cuerpo en `check-v90-spotify-covers.mjs`. |
| C1 · fallos `v3:` de v89 | La firma de una fila de Spotify añade `\|s:<id>`. | `T57-R2-U3` (unitaria) y paso v89 → v90 en `check-v90-spotify-covers.mjs`. |
| C1 · fallo puntual de la imagen | `null` con `artworkUrl` suma un intento y `transient`; sin `spotifyTried` ni fallo negativo. | `T57-R2-U4`; navegador: imagen que falla una vez. |
| C1 · presupuesto compartido | `idle` espera mientras haya un enriquecimiento de Spotify (`spotifyCatalogFlights`); intervalo 600 → 1000 ms. No se cambió a 300 px (la URL de Spotify lleva el tamaño en el hash). | `T57-R2-U5`; navegador: ≥ ~1 s entre pedidos. |
| C1 · doble almacenamiento | La imagen se baja con la caché transitoria por defecto y solo se guarda `provider:<fila>`. | `T57-R2-U6`. |
| C2 · «sorry», «hello», «billy joel», «the cure», «camilo» | `isVersion` es falso si el artista es el exacto; sin cláusula de homónimo; con artista conocido, la canción de título igual va en el nivel 2 delante. | `T56-R2-U1/U2/U3` (`music-search-rank.test.ts`); `T56-C2-U1/U2/U3/U4` siguen verdes. |
| Pruebas | Navegador: 24/24 filas con imagen tras esperar a que cesen los pedidos; 502/404 definitivo, 502/429 reintentado, fallo de imagen y v89 → v90. | `check-v90-spotify-covers.mjs` (Chromium y WebKit). |

Desviación: `T56-C1-U3` no usa una caché con cuenta en Node (no hay IndexedDB); la persistencia en T26 se ejercita en el navegador (reinicio sin red con las portadas conservadas).

## Tercera ronda

Base `b7e1651` -> head (este commit).

| Hallazgo | Prueba | Base | Head |
|---|---|---|---|
| ALTO: fila de Spotify guardada se vuelve a pedir en cada arranque (`artwork-prefetch.ts`, comprobación de compilación omitida si la fila usa Spotify) | `T56-R3-U1` (3 sesiones: 1 pedido y 1 imagen); `check-v90-spotify-covers.mjs`: en la recarga con red solo vuelve a Spotify la fila que faltaba | FALLA | PASA |
| BAJO: 2 fallos de imagen de Spotify en la misma fila, con consulta, prueban iTunes | `T56-R3-U2` | FALLA | PASA |

Nota: en base el navegador falla antes (tiempo agotado esperando filas tras la recarga), no en la aserción nueva.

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
