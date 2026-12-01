# T40 · Precarga de portadas sincronizadas sin alterar la Biblioteca

- **Método:** ODD + Engram local.
- **Estado:** En implementación; la matriz de aceptación queda pendiente de registrar.
- **Fecha:** 2026-12-01.
- **Línea base:** v74, `6e1bd02`.
- **Origen:** diseño cerrado [diseno-final.md](/data/home/Proyectos/Pulso-Web/.local/research/v75-portadas/diseno-final.md), Claude Opus, 2026-12-01. Este documento traslada sus invariantes, cambios y pruebas para v75.
- **Incidente de origen:** `8eeb081`, T23.

## Causas raíz

1. Las importaciones de Spotify creaban canciones sin registro de pertenencia. Sin ese registro, la canción cuenta como si estuviera en Biblioteca (`library-membership.ts:39`, `library-local.ts:128`).
2. El botón «Actualizar álbumes y portadas de Spotify» (`main.tsx:1348-1372,1947`; también se lanza tras importar, en `:1894`) llama a `enrichSpotifyPlaylist` (`spotify-catalog.ts:153-185`), que a su vez llama a `saveRelease` (`:115-139`). Así se escribe `settings['spotify-catalog-release',…]`, que se proyecta como `track.catalogRelease` (`spotify-catalog.ts:59-72`, `main.tsx:809`).
3. `catalogRelease` sirve para agrupar:
   - `albumKeys` (`groups.ts:49-69`);
   - `displayTrackAlbum` (`catalog-release.ts:39-43`), que saca la canción de «Sin álbum».

El resultado eran N tarjetas de una sola canción. `enrichSpotifyPlaylist` sigue escribiendo a la vez portadas y datos de álbum, así que v75 no debe llamarlo ni imitarlo.

## Datos que deciden el agrupado

- `artist`, `album`, `manualOverrides`, `localAlbum` (`tracks`).
- `catalogChoice` (`albumEditionId`).
- `catalogRelease` (Spotify, local).
- La pertenencia (`library-membership`).
- Los álbumes guardados.
- Los alias.

La disponibilidad no agrupa.

## Invariantes bloqueantes

- **I1 · Solo lectura sobre `pulso-web-local-v1`.** Ni `tracks`, ni `playlists`, ni ningún `settings` (pertenencia, alias, `spotify-catalog-release`, `saved-catalog-album`, `artwork:v1:*`). Está prohibido llamar a `rememberSongAlias`, `enrichSpotifyPlaylist`, `saveRelease`, `saveAlbumRecord`, `addTrackToLibrary`, `changePlaylist`, `applyAccountLibrary`, `librarySync.changed` o `refresh()`. Está prohibido incrementar `artworkRefreshToken`. Solo se escribe en `pulso-web-cache-v1` (T26), vía `PlayerArtworkCache`.
- **I2 · Solo claves existentes.** La clave de tarjeta es `albumArtworkKey({editionId, album: label, artist})`, como en `main.tsx:1912,1916`; la clave de fila es `artworkKeys.get(id)`, de `main.tsx:1608` y `:1330-1333`. Una consulta por tarjeta, con un representante determinista. El resultado se guarda como alias en las filas de esa tarjeta, sin sobrescribir.
- **I3 · El agrupado no cambia.** `libraryAlbumCards` (clave, si está guardada, pistas), «Tus álbumes» y los grupos de álbum de `groupStorageDownloads` tienen que ser idénticos antes y después de la precarga. Las pistas que solo están en playlists o en Favoritos nunca crean tarjetas ni se unen a ellas.
- **I4 · Prioridad de portadas:** manual u oculta > local o incrustada > catálogo > proveedor. Nunca se sobrescribe una de mayor prioridad.
- **I5 · Aislamiento por cuenta.** `retire()` aborta y no deja escrituras posteriores.
- **I6 · Sin conexión, sin red.** Pausa cuando la app está en segundo plano o la pestaña no es visible.
- **I7 · Límites:** una tarea de red a la vez; 3,1 s entre consultas de metadatos; 2 imágenes como máximo a la vez; un 429 o 503 pausa al menos 60 s; como máximo 3 reintentos tras el intento inicial, a los 30 s, 2 min y 10 min (4 intentos en total; después del cuarto fallo transitorio, `exhausted`). No hay topes de escrituras ni de búsquedas aproximadas. Las búsquedas aproximadas tienen prioridad baja y solo corresponden a pistas sin catálogo exacto.
- **I7 · Límites y capacidad proporcional de T26:** por cuenta, `needed` es el número de claves únicas de trabajo y alias. `high.count` y `providerHigh` son `max(800, ceil(needed*1.25)+50)`; `high.bytes` es `max(30 MiB, high.count*96 KiB)`; cada límite `low` es el 80 % de su `high`. Guardas superiores: 10.000 entradas y 600 MiB. Estas guardas solo limitan errores y no deben alcanzarse con bibliotecas reales. La precarga fija estos límites en memoria y en `PersistentArtwork` antes de guardar, para conservar todas las portadas de la biblioteca. Las búsquedas aproximadas solo corresponden a pistas sin catálogo exacto.
- **I8 · Spotify excluido.** Una pista con `catalogChoice.source==='spotify'` no genera ninguna petición de red de precarga; también se excluyen registros heredados cuyo `catalogRelease.source==='spotify'` aunque no tengan `catalogChoice`.
- **I9 · Sin interfaz nueva.**

## Requisitos

| ID | Requisito | Criterio de aceptación |
|---|---|---|
| **C-V75-01** | `catalogChoiceArtworkQuery` y respaldo en `readSongArtworkIdentity` | Se derivan consultas seguras desde `catalogChoice` de iTunes/MusicBrainz y se usa el respaldo descrito en el diseño sin escribir en la base local. |
| **C-V75-02** | `PlayerArtwork` con `readArtwork(id,true)` | Una pista restaurada sin audio puede resolver su portada desde la identidad de catálogo; la prioridad manual/local se conserva. |
| **C-V75-03** | `loadDetailed` | El proveedor distingue `hit`, `miss` y `transient` según los estados del diseño, mantiene el espaciador de 3.100 ms y conserva el contrato de `load()`. |
| **C-V75-04** | `saveProvider` con alias | Una miniatura se genera una vez y se guarda bajo clave y alias válidos, con notificación a suscriptores y sin sobrescritura. |
| **C-V75-05** | `buildArtworkPrefetchJobs` | Las tareas salen únicamente de claves de tarjeta/fila existentes, con representante determinista, Spotify y claves `[` excluidos, prioridad visible y sin mutar entradas ni cambiar el agrupado. |
| **C-V75-06** | `ArtworkPrefetcher` | Precarga en serie desde cualquier pantalla con pausa por conectividad/visibilidad/actividad, lectura de portada local, caché de catálogo/proveedor, reintentos acotados y cancelación por `retire()`. No impone topes de escrituras ni de búsquedas aproximadas. No importa ni accede a los módulos de agrupado/descargas prohibidos en el diseño. |
| **C-V75-07** | Concurrencia de 2 | `catalog-artwork.ts` no supera dos imágenes en vuelo. |
| **C-V75-08** | Portadas sin abrir canciones, caché T26 y modo sin conexión | Las portadas elegibles aparecen en tarjetas y filas sin abrir canciones, quedan guardadas en `pulso-web-cache-v1` y siguen visibles sin conexión sin peticiones de red. |
| **C-V75-09** | Capacidad T26 proporcional por cuenta | La precarga calcula los límites a partir de las claves únicas de trabajo y alias; 1.000 claves caben sin expulsiones. `artworkOverHighWater` y `selectArtworkEvictions` respetan límites explícitos. |

**Criterio que sustituye C09 de T26:** Esta tarea sustituye para v75 el criterio T26 C09 "sin invocar PlayerArtworkProvider por fila": se permite una consulta en serie por cada clave visible existente, nunca por cada fila renderizada.

## Matriz de aceptación

Los resultados se deben registrar por separado para `6e1bd02` y el head de v75. Los casos de comportamiento deben fallar en la base y pasar en el head.

### V75-U1 — `tests/unit/catalog-release.test.ts`

`catalogChoiceArtworkQuery` devuelve consulta para iTunes (edición, `trackId`, `album:null`) y MusicBrainz; devuelve `null` con Spotify, lrclib, sin catálogo, `manualOverrides`, `duration` 0 o `null`, y `artist` `null`.

### V75-U2 — `tests/unit/selected-song-artwork.test.ts`

Una pista sin huella de audio y con `catalogChoice` devuelve la consulta sin abrir IndexedDB.

### V75-U3 — `player-artwork-provider.test.ts`

`loadDetailed` clasifica `hit`, `miss` y `transient` (404, 429, 503, red, JSON, MIME); `load` mantiene su contrato.

### V75-U4 — `player-artwork-cache.test.ts`

`saveProvider` con alias deja una entrada en memoria por clave, genera un solo thumbnail y avisa a los suscriptores.

### V75-U5 — `tests/unit/artwork-prefetch-jobs.test.ts`

- Una tarea por tarjeta, con representante determinista.
- Las claves son subconjunto de las claves de tarjeta y fila, y los alias cumplen la regla.
- Las pistas solo de playlist usan su propia clave de fila.
- Spotify y claves que empiezan por `[` quedan excluidas; también las pistas heredadas que solo conservan `catalogRelease.source==='spotify'`.
- Las visibles van primero.
- Oráculo I3: la huella de `libraryAlbumCards` y de `groupStorageDownloads` es igual antes y después.
- Control negativo: con las mismas 20 pistas de playlist y pertenencia `true` salen 20 tarjetas de una canción; con pertenencia `false` y la precarga, exactamente 2 tarjetas.

### V75-U6 — `tests/unit/artwork-prefetch.test.ts`

Con `PlayerArtworkCache` sin cuenta, el `PlayerArtworkProvider` real y un `fetcher` falso; los temporizadores de pausa y reintento se controlan con `mock.timers`:

- 30 pistas en 6 ediciones dan 6 consultas y 6 imágenes.
- Con portada en caché, portada local lista u oculta, hay 0 peticiones de red.
- Sin conexión, hay 0 `fetch`; al volver `online`, se reanuda.
- La pestaña oculta y la actividad ocupada pausan la cola; al volver a estar visible o inactiva, se reanuda.
- Un 429 pausa al menos 60 s.
- Hay un intento inicial y como máximo 3 reintentos transitorios, a los 30 s, 2 min y 10 min (4 intentos en total); un `miss` no se reintenta.
- Tras `retire()`, no hay escrituras.
- Con 1.000 claves, los límites calculados son al menos 1.000, `selectArtworkEvictions` no expulsa ninguna y las 1.000 tareas terminan; 61 búsquedas aproximadas también terminan. Solo hay una tarea a la vez.
- La guarda de imports lee `artwork-prefetch*.ts` y comprueba ausencia de imports prohibidos, `indexedDB` y `objectStore(`.

### V75-U7 — `catalog-artwork.test.ts`

Nunca hay más de 2 imágenes en vuelo.

### V75-U8 — `tests/unit/persistent-artwork-cache.test.ts`

`artworkOverHighWater` y `selectArtworkEvictions` respetan el objeto `ArtworkLimits` recibido, incluidos sus watermarks `high` y `low`.

### V75-B1 — `check-persistent-cache-main.mjs` (Chromium y WebKit)

- Hay filas `[accountId,'provider:<clave>']` y sus alias; otra cuenta no ve nada.
- Un `retire()` a mitad de la precarga deja 0 escrituras posteriores.
- I1: el volcado de `tracks`, `playlists` y `settings` de `pulso-web-local-v1` antes y después (Blob comparados por tamaño y SHA-256) es idéntico.

### V75-B2 — `tests/browser/artwork.ts`

`PlayerArtwork` con una pista restaurada sin audio y `catalogChoice` de iTunes solicita `lookup?id=E`, muestra la portada y la guarda en T26. Con una ocultación manual, hace 0 consultas.

### V75-R1 — `tests/integration/check-v75-covers-main.mjs` (Chromium y WebKit)

Ejecuta sobre la app compilada con `installRequiredAccountFixture`, el SDK sintético de `playlist-full-download-*` y un catálogo en loopback.

**Datos de la nube:**

- Biblioteca: 10 pistas con `inLibrary:true`, 6 de la edición iTunes 9001 y 4 de la 9002.
- Playlist «Mezcla»: 20 pistas con `inLibrary:false` (12 ediciones iTunes distintas, 3 de MusicBrainz, 2 de Spotify con `album:null` y 3 sin catálogo pero con etiqueta de álbum), más 2 entradas que apuntan a pistas de la 9001.
- Un favorito fuera de Biblioteca, de la edición 9201.

**Pasos:**

1. Contexto vacío: iniciar sesión y sincronizar. Guardar S0 (tarjetas de Biblioteca → Álbumes con clave visible, título y número de canciones, y recuento de «Tus álbumes») y H0 (volcado de datos de agrupado).
2. Descargar la playlist con el bot sintético; 5 audios llevan un ID3 `album` distinto del catálogo. Guardar S1 y H1; comprobar S1 = S0.
3. Precargar sin abrir canciones. Las tarjetas y filas muestran imagen, salvo las 2 de Spotify, que siguen con `♪`; hay 15 consultas `lookup`, 3 búsquedas aproximadas para las 3 pistas sin catálogo exacto y como máximo 2 imágenes a la vez.
4. Guardar S2 y H2. Comprobar S2 = S0: 2 tarjetas con las mismas claves y pistas, 0 tarjetas de una sola canción y el mismo recuento en Inicio; H2 = H1. En Gestionar descargas, comparar con S1 los grupos por clave y pistas: deben ser idénticos después de precargar, y ningún grupo de álbum puede contener solo pistas que pertenezcan a playlists o a Favoritos. Comprobar la fotografía obtenida; es esperable que aparezca el álbum 9001 con las pistas descargadas desde la playlist, además de la playlist y Favoritos si aplican. No se exige un número fijo de grupos porque `groupStorageDownloads` solo incluye álbumes cuyas pistas tienen audio local; el escenario no descarga pistas de la edición 9002.
5. Todas las claves de portada esperadas por los trabajos y alias de la biblioteca de prueba están en `pulso-web-cache-v1` para esa cuenta; no queda ninguna portada elegible fuera de T26.
6. Contexto sin conexión y recarga: las portadas siguen visibles con 0 peticiones.
7. Con la cuenta B no se ven portadas de A.

La prueba debe guardar evidencia en `.local/tmp/v75-covers-<id>/` y limpiar sus artefactos en `finally`.

## Fuera de alcance y pendientes

- Las portadas de Spotify en la precarga.
- Sincronizar álbumes guardados o releases de Spotify; requiere esquema v2.
- **Prueba física en iPhone: NO EJECUTADA.** Solo el propietario puede completar las 16 pruebas indicadas en `docs/guides/IPHONE-ACEPTACION.md`.

## Registro de validación — 2026-12-01

Registros y reportes resumidos: `.local/tmp/v75-20261201-01/`. Base exacta: `6e1bd028c989353a37b00de983d1c2b0afdc575e`.

| Requisito | Base | Head |
|---|---|---|
| C-V75-01 · consulta de catálogo y respaldo | FAIL · U1/U2 | PASS · U1/U2 |
| C-V75-02 · `PlayerArtwork` sin audio | FAIL · U2/B2 | PASS · U2/B2 |
| C-V75-03 · resultados del proveedor | FAIL · U3 | PASS · U3 |
| C-V75-04 · persistencia y alias | FAIL · U4 | PASS · U4 |
| C-V75-05 · trabajos e invariantes de agrupado | FAIL · U5 | PASS · U5 |
| C-V75-06 · precarga, pausas, reintentos y retiro | FAIL · U6/R1 | PASS · U6/R1 |
| C-V75-07 · máximo 2 imágenes | FAIL · U7 | PASS · U7 |
| C-V75-08 · caché T26 y uso offline | FAIL · B1/B2/R1 | PASS · B1/B2/R1 |
| C-V75-09 · límites explícitos y capacidad proporcional | FAIL · U6/U8 | PASS · U6/U8 |

| Prueba | Base | Head |
|---|---|---|
| U1 | FAIL · falta `catalogChoiceArtworkQuery` | PASS |
| U2 | FAIL · identidad `null` | PASS |
| U3 | FAIL · falta `loadDetailed` | PASS |
| U4 | FAIL · alias no guardado | PASS |
| U5 | FAIL · falta módulo `artwork-prefetch-jobs` | PASS · claves limitadas a las existentes, Spotify excluido y visibles primero |
| U6 | FAIL · falta módulo `artwork-prefetch` | PASS |
| U7 | FAIL · concurrencia 4 | PASS · concurrencia máxima 2 |
| U8 | FAIL · no respeta límites explícitos | PASS |
| B1 · `check-persistent-cache-main.mjs` | FAIL · build: módulo `artwork-prefetch` ausente | PASS · 28/28, ambos motores; I1 idéntico, cuenta B aislada, 0 escrituras tras `retire()` |
| B2 · `tests/browser/artwork.ts` | FAIL · no muestra la portada, ambos motores | PASS · ambos motores |
| R1 · `check-v75-covers-main.mjs` | FAIL · 0/2; falta `ArtworkPrefetcher`, tras S1 | PASS · 2/2, ambos motores |

U1–U8 en conjunto: base 22/30 (8 fallos), head 37/37. El conjunto completo `artwork.ts` tuvo en base 26/33 Chromium y 21/33 WebKit; en head, 27/33 Chromium y 22/33 WebKit. B2 pasa en ambos motores en head. Los fallos restantes, ya presentes en base, fueron en Chromium `corrección manual + portada manual sobreviven dedup y reparación de audio`, `revisión stale rechazada y eliminación manual persiste en reimportación`, `reopen independiente conserva Blob/hash y detección de corrupción de settings`, `conflicto de relación al guardar resultado embedded no toca track`, `reparación explícita reemplaza/oculta registro dañado sin confiar versión/procedencia/revisión` y `acuse de commit de portada perdido: reopen confirma y retry stale conserva resultado`; en WebKit fueron `worker real importa ID3 Unicode y APIC PNG después del audio`, `corrupción de contenido con estructura válida falla decodificación real`, `corrección manual + portada manual sobreviven dedup y reparación de audio`, `revisión stale rechazada y eliminación manual persiste en reimportación`, `portada manual gana frente a extracción embedded concurrente`, `reopen independiente conserva Blob/hash y detección de corrupción de settings`, `reparación explícita reemplaza/oculta registro dañado sin confiar versión/procedencia/revisión`, `token reparador stale y cambio durante decode se rechazan incluso con misma revisión`, `reparación: hash/Blob/decode fuera de tx y CAS breve sin keepAlive`, `snapshot enorme/cíclico/profundo no obtiene token ni lee Blob gigante` y `acuse de commit de portada perdido: reopen confirma y retry stale conserva resultado`. Estos casos no los introduce v75.

R1 en Chromium y WebKit: S0, S1 y S2 tienen las mismas 2 tarjetas, `Edición 9001` (6 pistas) y `Edición 9002` (4); ninguna tiene una sola canción. H1=H2: playlist `Mezcla` (22 pistas) y álbum local `Edición 9001` (2 pistas); sin cambios en datos de Biblioteca ni en Inicio. Las 21 claves de portada esperadas están en T26 (faltantes 0); hubo 15 `lookup`, 3 búsquedas aproximadas, máximo 1 imagen en vuelo, 21 filas de proveedor, 0 solicitudes offline y 0 portadas visibles de A en la cuenta B; las 2 pistas Spotify conservan `♪` y no generan consulta.

| Verificación head | Resultado |
|---|---|
| `npm run check` | PASS · unitarias 1135/1135, servidor 88/88, Python 10/10 |
| `npm run typecheck:tests` | PASS |
| `npm run build` | PASS |
| `check-persistent-cache-main.mjs` | PASS · 28/28 entre Chromium y WebKit |
| `check-artwork-rows-dock.mjs` | PASS · 12/12 entre Chromium y WebKit |
| `check-account-library-main.mjs` | PASS · 12/12 entre Chromium y WebKit, 0 peticiones externas |
| `git diff --check` | PASS |
| Engram `sync_odd_memory.py` y `--read-only` | PASS · 35 tareas, `FullContentVerified: true` |

El fixture de `check-account-library-main.mjs` responde en loopback a las consultas iTunes de la nueva precarga; conserva bloqueadas las demás solicitudes externas. No hay desviaciones del diseño ni cambios en T26. La aceptación física en iPhone sigue **NO EJECUTADA**.

## Segunda ronda

Se separó la hidratación silenciosa desde T26 de la publicación de una portada nueva. La caché de RAM admite 256 entradas y la vista conserva la portada publicada si se expulsa su clave. La precarga usa una firma de sus entradas y omite el trabajo si los trabajos son equivalentes. Una portada de proveedor con todos sus alias, o una portada de catálogo vigente, evita leer pistas locales y volver a validar. Si faltan alias de proveedor, se guardan solo los faltantes. Los límites se guardan por cuenta en T26 y se aplican antes de la primera escritura tras reabrir. Una cola vacía conserva los límites.

| Caso | Base `4c8fb25` | Segunda ronda |
|---|---|---|
| ALTO-1 · U, 300 claves y suscriptores | FAIL · 836 llamadas a `readProvider` y 90.000 avisos en la primera muestra simulada | PASS · 300 llamadas, 300 lecturas de disco y 0 avisos en ambas muestras hasta 2 s |
| ALTO-1 · B, 120 tarjetas en Chromium y WebKit | FAIL · Chromium 2.510 → 2.769 → 2.926, WebKit 1.767 → 2.031 → 2.133 lecturas tras recorrer la cuadrícula | PASS · 120/120 portadas decodificadas por motor. Chromium 344 → 344 → 344, WebKit 349 → 349 → 349 |
| M1 · cálculo y límites en render sin cambios | FAIL · cuatro recálculos y cuatro llamadas a `setLimits` adicionales por motor | PASS · 2 cálculos y 1 llamada a `setLimits` se mantienen en ambos motores |
| M2 · arranque con portadas completas | FAIL · 2 lecturas locales, 1 SHA y 2 avisos en U | PASS · 0 lecturas locales, SHA, escrituras y avisos en U. La precarga real de las 120 tarjetas hace 0 lecturas locales en ambos motores |
| M3 · límites tras cola vacía, reapertura y primera escritura | FAIL · 1.000 → 800 → 800, primera escritura deja 640 filas en ambos motores | PASS · 1.000 → 1.000 → 1.000, primera escritura conserva las 901 filas en ambos motores |

Las muestras de navegador comprueban estabilidad de lecturas durante los 5 s posteriores al recorrido. Los recuentos se tomaron sin medición de tiempo de CPU. El fixture adicional con 300 componentes decodificó todas las portadas y se mantuvo en 556 llamadas por motor.

- R1 PASS en ambos motores. Las tarjetas de Biblioteca conservan sus 6 y 4 pistas, las 21 claves esperadas están en T26 y se registran 15 lookups. La matriz de caché persistente (28/28) confirma el aislamiento y la igualdad de las instantáneas de `pulso-web-local-v1` en K05. La matriz de filas y reproductor pasó 12/12.
- U5/U6 y unitarias focales 17/17, `npm run typecheck:tests`, `npm run build` y `git diff --check` PASS. La repetición de `npm run check` pasó con 1.140 unitarias, 88 de servidor y 10 de Python. La ejecución inicial registró un timeout del navegador en la prueba de autorización ajena a portadas.
- La primera ejecución concurrente de R1 registró un timeout en Chromium. Otra ejecución de Chromium registró un lookup adicional y el reintento aislado pasó. El fixture de 300 componentes registró un timeout de decodificación en WebKit que pasó al repetirlo. Se conservan los resultados en `.local/tmp/v75-r2-validation/` y los recibos de navegador en `.local/test-evidence/`.

La aceptación física en iPhone sigue **NO EJECUTADA**. Esta ronda no publica en Cloudflare.

## Tercera ronda

La precarga comprueba la vigencia de las portadas y sus alias en T26 mediante lecturas agrupadas. Solo solicita la portada de proveedor para completar alias faltantes cuando las pistas locales no cubren el trabajo. Las claves de Biblioteca quedan protegidas por cuenta. La expulsión aplica LRU a las demás filas y solo recorta las protegidas si sigue excedido el techo de 10.000 filas o 600 MiB.

La cola se calcula a partir de las identidades de los datos de Biblioteca. El cambio de página actualiza la prioridad con los identificadores visibles. T26 compara los límites con los guardados antes de abrir una transacción de escritura. La comprobación de portadas locales consulta el estado registrado en serie y se detiene en la primera pista sin cobertura. El visor conserva su validación de imagen.

| Arreglo y prueba | Base `a72a899` | Tercera ronda |
|---|---|---|
| MEDIO-1 · U y B, proveedor, alias y catálogo con último acceso de hace 2 h | FAIL · 3 `touch` en U. Chromium registró 3 `touch`, 5 `put` y 5 transacciones `readwrite`, incluida la reafirmación de límites del fixture | PASS · 0 `touch`, `put`, `readwrite`, lecturas locales y avisos en Chromium y WebKit |
| MEDIO-1 · U de expulsión LRU con claves protegidas y techo de seguridad | FAIL · elige las tres filas protegidas más antiguas | PASS · expulsa las dos filas sin protección. Con todas las filas protegidas solo recorta el exceso del techo por cantidad o por bytes |
| MEDIO-2 · U de orden y B de 10 `emit()` más paginación | FAIL · sin actualización independiente de prioridad. La página suma 1 cálculo, 1 `setLimits` y 1 transacción de escritura en Chromium | PASS · tanto los `emit()` como la paginación suman 0 cálculos y 0 `setLimits`. La página cambia la prioridad y suma 0 transacciones de escritura en Chromium y WebKit |
| MEDIO-3 · U, segunda pista sin portada y cinco pistas listas | FAIL · 5 lecturas y 5 simultáneas antes de consultar al proveedor | PASS · 2 lecturas y concurrencia máxima de 1. Cinco portadas listas dan `skipped` con 5 lecturas en serie |
| BAJO-1 · U6 y R1 con intentos por clave | FAIL · la precarga carece de contadores. El nuevo R1 falla en Chromium con 15 lookups observados | PASS · R1 2/2, cada motor registra 15 lookups que coinciden con los despachados, un máximo de 4 intentos por clave y 21 imágenes con URL única |

- U5/U6 y las pruebas focales pasaron 40/40. En Chromium y WebKit se renderizaron las 120 portadas y las lecturas de proveedor quedaron estables en 234 y 236, respectivamente. La prueba U del bucle se mantuvo en 556 lecturas con 300 portadas por motor. M3 conservó el límite de 1.000 y dejó 901 filas tras reabrir y escribir.
- R1 conservó los dos álbumes de 6 y 4 pistas. La matriz de filas y reproductor pasó 12/12. K05 confirmó en ambos motores que las portadas externas dejan iguales las instantáneas de `pulso-web-local-v1`.
- La matriz de caché persistente pasó 14/14 en Chromium y 14/14 en la repetición aislada de WebKit. La primera ejecución WebKit agotó el tiempo de espera de C06 al abrir el minirreproductor tras cambiar de cuenta.
- El primer recorrido de B en la base llegó a 115 de 120 portadas decodificadas. El segundo recorrido visitó las tarjetas pendientes y permitió registrar las regresiones de la base. R1 corrigió tres respuestas sintéticas que compartían URL antes de comprobar la unicidad.
- Pasaron `npm run check` (1.142 unitarias, 88 de servidor y 10 de Python), `npm run typecheck:tests`, `npm run build` y `git diff --check`. Los registros están en `.local/tmp/v75-r3/` y los recibos de los navegadores en `.local/test-evidence/`.

La aceptación física en iPhone sigue **NO EJECUTADA**. Esta ronda termina con la subida de la rama y sin publicación en Cloudflare.


## Publicación de v75

Cloudflare Workers Free (USD 0) sirve la entrada `/releases/438824f0c15f9319.html` desde el código `af431f0`. Despliegue `bc1220e5-7bbc-4c98-a250-163e13ede0a7`, versión `b76e90cd-d49d-4589-9f9c-a53b69e2d108` (79, 100 %).

La batería local pasó `check` (1.142/1.142 unitarias, 88/88 servidor, 10/10 Python), `typecheck:tests`, `build` y la compilación de navegador. Chromium aprobó 11/16 módulos frente a 9/16 en v74; WebKit 4/16 frente a 4/16. Los fallos coinciden con los heredados de v74. El caso `artwork-containers` de reparación falló aislado tanto en v75 como en v74 Chromium; los timeouts WebKit de `metadata-rescan` y `blob-opfs` persistieron aislados. Registros en `.local/tmp/v75-publish/`. La revisión independiente Claude Opus concluyó «seguro publicar», con 0 bloqueantes y 0 altos.

El readback MCP confirmó el módulo de 340.080 bytes, SHA-256 `1b7db4b24a78e86b1efbe37b66a8e4144cf4aabd6447f619813a9d91f9589ba8`, 14 bindings, 15 reglas `run_worker_first` y configuración preservada. HTTPS confirmó latest, 307/200 y meta, 52/52 rutas estáticas por bytes y SHA-256, CSP y Turnstile, y 401 anónimo en perfil y biblioteca. `sw.js`: 56.846 bytes, SHA-256 `0d992f5be2c7565f7dc256bd55b577d1dfecb9df1ba0748901053876c1046f5a`. Chromium publicado en 1280×800 y 390×844 verificó meta v75 y cero errores de consola o página.

Manifiesto promovido `.local/test-evidence/publish-v75/site-manifest.json`: 9.901 bytes, SHA-256 `ae12951554ed7d4c7824774f41f1fa867503f7319b2f182aff73c269e6ef6612`; recibos en el mismo directorio. Prueba autenticada de portadas en Cloudflare: la ejecuta el orquestador. Las 16 pruebas físicas en iPhone siguen **NO EJECUTADAS**.

## 2026-12-01 · Prueba autenticada de portadas en Cloudflare (orquestador)

Se probó la v75 publicada, `/releases/438824f0c15f9319.html`; la raíz sirve el meta `438824f0c15f9319`. Se usó Chromium con una copia temporal del perfil de prueba autenticado: `/api/account-library` respondió 200. En la copia se borró `pulso-web-cache-v1` para simular un dispositivo nuevo.

- **Portadas sin abrir canciones.** La Biblioteca de la cuenta de prueba tiene Favoritos, 1 playlist y 1 álbum de 9 pistas. Mostró las 3 portadas sin abrir canciones.
- **Repoblado de T26.** Ya en la primera muestra había 2 entradas: 1 de proveedor y 38.614 bytes en total, con límite alto de 800. Hizo falta 1 consulta de metadatos y 2 imágenes. No hubo más crecimiento en los 100 s siguientes.
- **Agrupación intacta.** Se contaron 3 tarjetas al inicio, 3 al final y 3 sin conexión, con 1 álbum y 0 álbumes de una sola canción en los tres momentos.
- **Sin conexión.** Tras recargar, las portadas siguen visibles y no hay ninguna petición de metadatos ni de imágenes.
- **Consola.**
  - Un 404 aislado que no se reprodujo: una repetición de 25 s dio 0 respuestas ≥400.
  - 3 `ERR_INTERNET_DISCONNECTED`, esperados durante la fase sin conexión.
- **Limitación.** La biblioteca de prueba es pequeña. La escala de cientos de álbumes solo la cubren las pruebas locales (120 y 300 tarjetas). La aceptación física en iPhone sigue **NO EJECUTADA**.
- La copia del perfil y las capturas se eliminaron al terminar. Solo se conservan los recuentos, en `.local/tmp/v75-live-0719/result.json`.
