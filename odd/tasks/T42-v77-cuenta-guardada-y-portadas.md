# T42 · v77 cuenta guardada y portadas

Estado: EN CURSO. La validación focal pasa; no autoriza publicación.

## Causas y diseño

La cuenta confirmada se recupera sincrónicamente desde el perfil público con caducidad y se revalida en segundo plano; una revocación confirmada lo elimina. La biblioteca local se presenta antes de las comprobaciones de activos. El foco y la visibilidad respetan el enfriamiento de cinco minutos; online y cambios entre pestañas siguen revalidando.

El proveedor acepta búsquedas completas de 50 resultados y reconoce ruido de vídeo de YouTube sin confundir versiones musicales. La precarga admite consultas Spotify sin publicación catalogada, lee estados locales por lote y solo escribe en T26; las suscripciones se limitan a la clave afectada. Al terminar la sincronización de biblioteca o una actividad ocupada, se reanuda inmediatamente la precarga y se cancela la espera previa de cinco segundos.

## Invariantes

I1: la precarga solo lee `pulso-web-local-v1` y escribe sus resultados únicamente en `pulso-web-cache-v1`. I3: no cambia agrupaciones de álbumes ni ejecuta `enrichSpotifyPlaylist`. No se almacenan credenciales en el perfil público. USD 0, sin cambios de infraestructura.

## Matriz de validación focal · r1c

- `npm run check`: PASS, 1.165/1.165 unitarias, 88/88 servidor y 10/10 Python. Incluye la reanudación inmediata de la cola sin esperar cinco segundos.
- `npm run typecheck:tests`, `npm run build` y `git diff --check`: PASS.
- `check-v77-account-and-artwork`: PASS en 3/3 corridas, Chromium y WebKit; cuatro escenarios por motor: cuenta guardada y enfriamiento de sesión y biblioteca, revalidación online, Inicio local sin falso vacío con sync lento, lote y suscripción por clave, e iTunes de 50 resultados, ruido YouTube, rechazo de remix y Spotify en T26 con I1/I3.
- `check-persistent-cache-main`: PASS en 2/2 corridas; cada corrida 14/14 Chromium y 14/14 WebKit, incluidos C03 y C04.
- `check-v75-covers-main`: PASS 2/2 motores. `check-artwork-eviction-main`: PASS 2/2 motores. `check-account-library-main.mjs dist`: PASS 6/6 Chromium y 6/6 WebKit.

Pendientes: batería completa de publicación, revisión independiente y las 16 pruebas físicas de `docs/guides/IPHONE-ACEPTACION.md`, que siguen PENDIENTES / NO EJECUTADAS. Chromium y WebKit de escritorio no constituyen aceptación física. Engram no se sincronizó por instrucción expresa de esta ronda.

Limpieza r1c: eliminados `dist/`, `.local/tmp/t42-v77-r1c/`, el reporte `R1-report.json` y la evidencia temporal creada en esta ronda (11.906.298 bytes inventariados). `/data` tenía 7.302.938.624 bytes libres al inicio y 7.312.805.888 después de limpiar; la diferencia incluye actividad concurrente. Se conserva este resumen verificable.

## Batería completa pre-publicación (Ronda 2)

Código probado: `3590473ec10ce247eb2535a612f736831404702e`; suites secuenciales en Chromium y WebKit de escritorio.

| Comprobación | Resultado |
|---|---|
| `check` | PASS · 1.165/1.165 unitarias; 88/88 servidor; 10/10 Python |
| `typecheck:tests` | PASS |
| `build` | PASS |
| `git diff --check` | PASS |
| `test:browser` | PASS · compilación |
| `test:browser:run` | FAIL · Chromium 11/16 módulos, WebKit 4/16; detalle abajo |
| `check-v77-account-and-artwork` | PASS |
| `check-v75-covers-main` | PASS |
| `check-artwork-eviction-main` | PASS |
| `check-persistent-cache-main` | PASS |
| `check-account-library-main` | PASS |
| `check-account-context-main` | FAIL inicial: rutas históricas ausentes; repetición con ACCOUNT_SITE=dist FAIL ambos motores, caso `actual SDK login cookie survives reload and seeds one device library`: `.pulso-header` oculto (timeout). |
| `check-pulso-accounts` | FAIL inicial: rutas históricas ausentes; repetición con ACCOUNT_SITE=dist FAIL ambos motores, caso `initial session and one account dialog, usable with keyboard and focus return`: click en `.account-access-button` agotó timeout. |
| `check-startup-splash` | PASS |
| `check-v74-logo` | PASS |
| `check-v72-lockscreen-track-controls` | PASS |
| `check-v71-lockscreen-continuity` | PASS |
| `check-youtube-import` | PASS |
| `check-spotify-import` | PASS |
| `check-v69-album-during-download` | PASS |
| `check-v68-continuous-and-album` | PASS |
| `check-v67-storage-removal` | FAIL: limpieza completa de caché, línea 31, esperado [0,0,0], obtenido [1,0,0]; el proceso quedó detenido tras el fallo y se terminó tras cinco minutos. |
| `check-v66-polish` | PASS |
| `check-ux-v65` | PASS |
| `check-sw-media-ranges` | PASS |
| `check-download-feedback` | PASS |
| `check-update-settings` | FAIL inicial: falta INTERFACE_FREEZE; repetición con snapshot de 336 archivos actuales FAIL ambos motores, `execution`: timeout al pulsar Configuración. |

Módulos de `test:browser:run` (P = PASS, F = FAIL):

- **Chromium**: `metadata-rescan` F; `album-source` P; `lrclib` P; `organization` P; `restored-tracks` P; `lyrics` P; `embedded-lyrics` P; `local-batches` P; `artwork` F; `artwork-containers` F; `blob-opfs` P; `opfs` F; `library` F; `blob` P; `storage` P; `sdk` P.

Casos fallidos de Chromium:
- `metadata-rescan`: F04 exact 8MiB accepted; +1 before Worker/IO, no-local-copy; full Track fingerprint coherence; F05 IDB missing/extra/corrupt bytes and OPFS missing; no create, no Track/audio mutation.
- `artwork`: corrección manual + portada manual sobreviven dedup y reparación de audio; revisión stale rechazada y eliminación manual persiste en reimportación; reopen independiente conserva Blob/hash y detección de corrupción de settings; conflicto de relación al guardar resultado embedded no toca track; reparación explícita reemplaza/oculta registro dañado sin confiar versión/procedencia/revisión; acuse de commit de portada perdido.
- `artwork-containers`: manual/correcciones sobreviven dedup y repair de bytes en ambos contenedores.
- `opfs`: IDB legacy sin migración; reparación OPFS missing/corrupt conserva organización y generaciones; cancelación y cuota durante copia limpian solo staging propio en ambos backends; cleanup revisado espera lectores, rechaza referencias kept e incertidumbre incompleta; resume duplicado reutiliza dedup, conserva revisión y limpia staging; jobs inválidos/legacy bloquean hasta retención expresa; snapshot y ownership protegen bytes.
- `library`: reimportación repara bytes corruptos conservando identidad y corrección; reimportación idéntica elimina solo su staging no publicado; cancelación durante escritura no publica pista ni pierde original; cuota simulada en copia no publica pista ni elimina bytes conservados.

- **WebKit**: `metadata-rescan` F; `album-source` F; `lrclib` F; `organization` F; `restored-tracks` F; `lyrics` F; `embedded-lyrics` P; `local-batches` F; `artwork` F; `artwork-containers` F; `blob-opfs` F; `opfs` F; `library` F; `blob` P; `storage` P; `sdk` P.

Casos fallidos de WebKit:
- `metadata-rescan`: timeout.
- `album-source`: MP3; WAV-ID3; v2 opfs; recovery lost OPFS close ACK, dedup conservative and invalid DTO/job shape.
- `lrclib`: B04 MIME/JSON/stream byte bound, native network and redirect deny.
- `organization`: same origin; opfs; opfs; opfs; opfs; bounded settings snapshot never materializes artwork or unrelated settings.
- `restored-tracks`: opfs; recovery close incierto enlaza placeholders sin publicación parcial; cancel en commit revierte enlaces, recovery dedup enlaza pendientes; dedup; recovery; shape inválido de ficha aborta antes de enlazar cualquier placeholder.
- `lyrics`: corrupción no acotable/Blob rechazada sin lectura IO ni reparación.
- `local-batches`: dos backends reales; snapshot congela orden/repeticiones/labels; rename/reorder/add/delete no lo reescribe; missing y corrupción reales conservan track/playlist/kept en ambos backends; asset repair durante lectura devuelve changed y libera generation lock; cancelación midverify conserva ready y counts/progreso de bytes reales; listado settings por prefijo evita materializar covers; manifiesto inválido se rechaza; cancelar primer chunk persiste 65536; reopen conserva y retry reinicia desde cero.
- `artwork`: worker real importa ID3 Unicode y APIC PNG después del audio; corrupción de contenido con estructura válida falla decodificación real; corrección manual + portada manual sobreviven dedup y reparación de audio; revisión stale rechazada y eliminación manual persiste en reimportación; portada manual gana frente a extracción embedded concurrente; reopen independiente conserva Blob/hash y detección de corrupción de settings; reparación explícita reemplaza/oculta registro dañado sin confiar versión/procedencia/revisión; token reparador stale y cambio durante decode se rechazan incluso con misma revisión; reparación; snapshot enorme/cíclico/profundo no obtiene token ni lee Blob gigante; acuse de commit de portada perdido.
- `artwork-containers`: M4A PNG; M4A JPEG; WAV ID3 APIC; manual/correcciones sobreviven dedup y repair de bytes en ambos contenedores; procedencias históricas ID3/manual y reparación explícita continúan válidas; 44000 chunks AAC propios.
- `blob-opfs`: timeout.
- `opfs`: OPFS real; IDB legacy sin migración; reparación OPFS missing/corrupt conserva organización y generaciones; cancelación y cuota durante copia limpian solo staging propio en ambos backends; close incierto conserva bytes, bloquea mutaciones y recupera tras doble reopen; cleanup revisado espera lectores, rechaza referencias kept e incertidumbre incompleta; resume duplicado reutiliza dedup, conserva revisión y limpia staging; fallos create/writable y segundo put IDB no dejan commit parcial ni complete; jobs inválidos/legacy bloquean hasta retención expresa; snapshot y ownership protegen bytes.
- `library`: reimportación repara bytes corruptos conservando identidad y corrección; reimportación idéntica elimina solo su staging no publicado; cancelación durante escritura no publica pista ni pierde original; cuota simulada en copia no publica pista ni elimina bytes conservados; quitar y volver a importar borra portadas y letras incrustadas y conserva las manuales.

Los fallos anteriores no se han comparado con la versión publicada: su condición de preexistentes o nuevos queda **sin determinar**. Los mensajes incluyen fallos de lectura/reparación y conservación de audio, errores de almacenamiento Blob en WebKit y timeouts; se requiere diagnóstico independiente antes de publicar.

Las 16 pruebas físicas de `docs/guides/IPHONE-ACEPTACION.md` siguen **PENDIENTES / NO EJECUTADAS**; esta batería no acredita iPhone físico. No se sincronizó Engram por instrucción expresa.

Resultado de las 21 integraciones: 17 PASS y 4 FAIL, contando la primera ejecución y manteniendo FAIL tras las repeticiones indicadas. Limpieza: eliminados `dist/`, `.local/browser-tests/`, `.local/tmp/v77-r2/`, los artefactos y perfiles sintéticos identificados de esta ronda (27.098.620 bytes inventariados, sin seguir enlaces ni cruzar montajes); se conserva este resumen. `/data` libre: 7.305.396.224 bytes antes y 7.302.819.840 después; la diferencia incluye actividad concurrente. La suite v67 requirió terminar su proceso tras el fallo, por lo que no se acredita su teardown normal completo.

## Correcciones de revisión y batería (Ronda 3b)

- Se asigna la propiedad de `pending` al intento que la activa, evitando que una carga silenciosa libere una operación concurrente; la prueba cubre cierre de sesión, exclusión y confirmación.
- La inicialización perezosa del proveedor conserva Google y la clave de Turnstile; una configuración deshabilitada revoca la pista y publica `disabled`.
- Las recopilaciones usan la misma normalización de artista que la coincidencia, incluido el sufijo YouTube `- Topic`.
- Se eliminan sufijos consecutivos de ruido de YouTube de forma acotada, conservando etiquetas musicales como Remix.
- La coordinación de sesión aplica el enfriamiento de cinco minutos desde el arranque; `online` y los avisos entre pestañas mantienen su revalidación.
- La precarga de portadas se pausa en Configuración o durante `collectionGate` y se reanuda al salir; se actualizó la instrumentación de la prueba de expulsión.

Resultados locales de esta ronda: `npm run check` PASS (1167 unitarias, 88 adicionales, 10 servidor), `npm run typecheck:tests` PASS, `npm run build` PASS y `git diff --check` PASS. `check-v67-storage-removal` PASS 10/10 (Chromium y WebKit, incluida la purga `[0,0,0]`); `check-v77-account-and-artwork` PASS 8/8 en cada una de dos corridas; `check-persistent-cache-main` PASS 28/28; `check-account-library-main dist` PASS 12/12. `check-artwork-eviction-main` inicialmente no compiló porque su arnés buscaba literalmente el predicado anterior; después de adaptar la instrumentación, PASS en ambos motores (U y ocho comprobaciones B por motor).

`check-v75-covers-main` **NO PASS**: en ambas corridas Chromium pasó y WebKit falló en V75-R1 porque observó 14 búsquedas difusas y 32 imágenes frente a 12 y 30 esperadas. No se ha establecido la causa ni se debe considerar validada esta entrega hasta resolverlo y repetir la batería aplicable. Los otros tres fallos registrados en Ronda 2 (`check-account-context-main`, `check-pulso-accounts`, `check-update-settings`) corresponden a arneses históricos previos a v64/T18; según el resultado previo de Ronda 2, `test:browser:run` reproduce 11/16 en Chromium y 4/16 en WebKit como v75/v76, no se volvió a ejecutar en esta ronda.

Las 16 pruebas físicas de iPhone siguen **PENDIENTES / NO EJECUTADAS**; no se declara completo P0-W ni se autoriza publicación por esta batería incompleta.

## Corrección de carrera de precarga durante descargas (Ronda 3c)

En WebKit, la descarga de las 22 pistas de «Mezcla» permitía que `ArtworkPrefetcher` consultara antes de guardar los archivos locales las pistas Spotify sin álbum Playlist 16 y 17. Al añadirse `assetId` y `audioSha256`, cambiaba su clave y se repetían dos búsquedas difusas y dos descargas de imágenes.

El prefetcher solo considera disponible el periodo de precarga cuando tampoco hay importación de audio ni descarga de colección; el efecto de reanudación respeta ambas condiciones y escucha al coordinador para reanudar inmediatamente al finalizar la colección. Se actualizó la instrumentación literal de la prueba de expulsión; `sharedArtworkKey` permanece intacta.

Validación local, en serie: `npm run check` PASS (1167/1167 y 88/88 en Node, 10/10 en Python); `npm run typecheck:tests`, `npm run build` y `git diff --check` PASS. `check-v75-covers-main.mjs` pasó dos corridas consecutivas R1 2/2; en cada corrida, Chromium y WebKit registraron cada uno `lookupCount: 15`, `fuzzyCount: 12` y 30 imágenes. `check-artwork-eviction-main.mjs` PASS en ambos motores (U y 8 comprobaciones B por motor); `check-v67-storage-removal.mjs` PASS 10/10; `check-v77-account-and-artwork.mjs` PASS 8/8; `check-persistent-cache-main.mjs` PASS 28/28; `check-account-library-main.mjs dist` PASS 12/12.

Las 16 pruebas físicas de iPhone siguen **PENDIENTES / NO EJECUTADAS**. No se ejecutó la sincronización de memoria por instrucción expresa de esta ronda; estos resultados no completan P0-W ni sustituyen la revisión independiente o la aceptación física.

## Corrección de fallos heredados de test:browser:run (Ronda 5)

El runner usa perfiles persistentes aislados en WebKit; library, OPFS y portadas distinguen reparaciones de generaciones ausentes y corruptas. Metadata-rescan instrumenta getAll y verifica una pasada OPFS por bytes.

En WebKit el bootstrap de módulo desde Blob no arrancaba: ahora se sirve por loopback e importa el worker de producción sin alterarlo. La intercepción global también interfería con la lectura de Blob en workers: se limita a HTTP(S), conservando el bloqueo de solicitudes externas; así pasan metadata-rescan y album-source. LRCLIB prueba redirect:error contra un 302 HTTP real en loopback y comprueba reason=network y cero accesos al destino; WebKit informa además el rechazo nativo esperado como error de página y el runner lo identifica específicamente.

validateArtwork verifica CRC-32 de chunks PNG después del preflight estructural y de dimensiones, y rechaza corrupción con decode-failed. Los PNG sintéticos con CRC inválido se sustituyeron por muestras válidas. El caso de procedencia histórica materializa el Blob antes de reescribirlo en IDB; en el AAC de 44000 chunks la duración de película se calcula desde la escala y duración del medio, evitando multiplicar un redondeo previo. Se conserva la verificación nativa de duración, codec, reproducción y seek.

Validación local en serie: npm run check PASS (1167 unitarias, 88 servidor, 10 Python); typecheck:tests, build y test:browser PASS; Chromium **16/16 PASS** y WebKit **16/16 PASS**. Las regresiones check-account-library-main, check-v77-account-and-artwork, check-v75-covers-main (2/2), check-v67-storage-removal (10 PASS) y check-persistent-cache-main pasaron. git diff --check PASS. El harness heredado check-account-library.mjs no se ejecutó.

Las 16 pruebas físicas de iPhone siguen **PENDIENTES / NO EJECUTADAS**. No se sincronizó Engram por instrucción expresa de esta ronda; quedan pendientes la revisión independiente, la publicación y la aceptación física. Estos resultados no completan P0-W.


## Revisión independiente final (Ronda 6)

Revisión independiente de `3b81bcc..939ba32`: **Seguro publicar v77**; 0 Bloqueantes, 0 Altos, 0 Medios, 0 Bajos, 3 Nits.

## Publicación de v77

Cloudflare Workers Free (USD 0), commit de código `939ba32a8bc976bb837955514cdc1c14580901c0`: entrada `/releases/62b842cf8cab81fc.html`, meta `62b842cf8cab81fc`, despliegue `28f18b11-4c40-45ad-a6b2-b2d51170ee59`, versión `0c5ceead-e3fe-4b6f-b985-b351b1c05278` (81). Worker 340.080 bytes, SHA-256 `1b7db4b24a78e86b1efbe37b66a8e4144cf4aabd6447f619813a9d91f9589ba8`; `sw.js` 56.837 bytes, SHA-256 `e3c5aa78d70927c3cbb194f9c0adddee33b0c49a05990d0b9035a45631c983e8`. Manifiesto promovido `.local/test-evidence/publish-v77/site-manifest.json`: 9.901 bytes, SHA-256 `c11b9fbf89fcdf94531691fba00f56e959a1afe3e64a070bdeee205583089f34`. MCP confirmó 14 bindings y 15 reglas; HTTPS verificó 52 rutas estáticas, 307/200, meta, CSP, Turnstile y 401 anónimo.

Chromium público en 1280×800 y 390×844: meta v77 y cero errores de consola o página. En copia temporal del perfil autenticado, sin pantalla de cuenta al segundo ni a los ocho segundos, una playlist y un álbum visibles, y cinco eventos focus sin solicitudes de sesión ni biblioteca; la recarga offline mostró dos imágenes cargadas y registró 17 solicitudes totales, por lo que no acredita cero peticiones de portadas. Evidencia numérica privada en `.local/test-evidence/publish-v77/live-verification.json`; copia temporal eliminada.

Las 16 pruebas físicas de `docs/guides/IPHONE-ACEPTACION.md` siguen **PENDIENTES / NO EJECUTADAS**. P0-W permanece abierto.
