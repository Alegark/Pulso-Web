# Pendientes abiertos · 2026-11-29

## Estado tras v91

Publicada v91 (`/releases/3158d61f01db8343.html`), rama `fix/v91-mejoras`: rendimiento (menos renders, lecturas por favorito y carga inicial diferida), modo local sin sesión tras 7 días sin red, playlists de Spotify sin duplicados, cabecera común de álbum y playlist, lista continua, Reproducir durante la comprobación y acciones encoladas durante las descargas.

Hallazgos bajos abiertos: los de v83 (a) un rechazo de `searchBot` en el propio cliente con estado anterior `acknowledged` pasa a Deezer sin contactar a KDMusic, y (b) un `expired` con acuse en la descarga puede volver a consultar a KDMusic; ninguno se reverificó. WebKit emite de forma intermitente errores de página `Cannot load blob … access control checks` en la matriz de navegador; en la batería de v91 pasó 16/16 en ambos motores. El relay de iTunes en Cloudflare devuelve 403 por bloqueo upstream de Apple; la aplicación consulta iTunes directamente desde el navegador.

Pendientes: el SHA-256 del service worker por selección (decisión de T38; requiere aprobación del propietario) y los arneses de shell `check-functional-shell` y `check-shell-layout-focus`, rotos desde antes por selectores viejos. La prueba autenticada con Telegram real de v91 la ejecuta el orquestador, y «Configuración abre» en la web publicada se cubre ahí. Las 16 pruebas físicas de iPhone (A1–E1) siguen **PENDIENTES / NO EJECUTADAS**.

### Antecedentes de v76

Publicada v76 (`/releases/7494f1be749fbffa.html`): portadas de pistas sin álbum en playlists y favoritos. Siguen abiertos los hallazgos bajos de v75: límites calculados sin el conjunto protegido, `schedule([])` vacía ese conjunto, 3 imágenes en vuelo y Spotify excluido. Con más de 5.000 misses vigentes se descartan los que caducan antes, lo que provoca consultas repetidas. Siguen PENDIENTES el alt del logo, la cobertura del selector Apariencia y D1/D2/D3; las 16 pruebas físicas de iPhone siguen NO EJECUTADAS. Detalle de los hallazgos bajos:

- Si las claves protegidas superan por sí solas el límite alto, la expulsión se repite en cada `put` y no persisten portadas ajenas a la biblioteca (`src/cache/artwork-policy.ts:63-74`). Hay que calcular los límites con el conjunto protegido, incluidas las URL de catálogo.
- `schedule([])` vacía el conjunto protegido (`src/library/artwork-prefetch.ts:84`).
- La imagen del proveedor no pasa por el semáforo de `catalog-artwork.ts`, por lo que puede haber tres imágenes en vuelo.
- Las portadas de Spotify quedaron excluidas de v75.

Siguen pendientes los hallazgos heredados de v74: el alt del logo de carga y la cobertura del selector Apariencia. D1, D2 y D3 y las 16 pruebas físicas de iPhone siguen **PENDIENTES / NO EJECUTADAS**.

La publicación histórica [v73](https://pulso-web.pruebassoftware.workers.dev/releases/f39c610c98b431ff.html) procedió de `fix/v73-background-advance`. El registro de publicación está en [T38](../../odd/tasks/T38-v73-avance-segundo-plano.md). La [PR 20 de v60](https://github.com/Alegark/Pulso-Web/pull/20) queda abierta.

## Pendientes de v73

- D1/D2/D3 siguen **PENDIENTES** de aceptación física en iPhone. Propietario: prueba el avance en segundo plano y, si se para, consulta la traza en el panel de diagnóstico.
- Hallazgos bajos de revisión: vigilar el plazo de 8 s con archivos grandes; pausas nativas ignoradas durante recuperación; recuperación del lock en segundo plano; traza activa tras `resetScope`; prewarm tras `insertQueue`.

## Pendientes de v64 / v63

- **V64-08 en vivo:** validado en Chromium y WebKit (`queue-v64-album-playback`), pendiente de comprobación en vivo sobre un álbum guardado sin descargar.
- **Portadas de sugerencias LRCLIB sin par iTunes:** en Buscar, los resultados exclusivos de LRCLIB sin coincidencia `(artista, álbum)` con iTunes en el mismo lote siguen mostrando `♪` (69 portadas vs 8 notas en «Get Lucky»).
- **Dos menores de la revisión independiente de v64:** tolerancia combinada `Album Version` + `feat.` (5 s vs 1 s) en `bot-search-protocol.ts`/`bot-search-driver.ts`, y limpieza de `src/ui/ShellNotice.tsx` / `src/ui/shell-notice.css` sin consumidores.
- **T27 P01:** La pista suelta tardó 550 → 495 ms en IDB (−10,0 %) y 1.114 → 574 ms en OPFS (−48,5 %) en Chromium sintético. La meta era −50 %. Queda completar la medición comparable en WebKit.
- **M1 con Telegram real:** Comprobar suspensión y reconexión bajo demanda, conservación de la sesión y presencia «en línea» tras restaurar la conexión. La prueba con Telegram real sigue **NO EJECUTADA**.

## 1. Hallazgos abiertos de v60

- **Q09b, heredado de v59.** El shell no recupera automáticamente el control al volver de BFCache. «Usar en esta pestaña» devuelve el control y la cola reanuda la descarga.
- **Menor 1 de la revisión 8.** Una recuperación de una pista anterior puede dar una ronda adicional acotada de reconexión a una pista posterior.
- **Menor 2 de la revisión 8.** El temporizador de un menú retenido puede sustituir `file-invalid` o `file-too-large` por `expired` a los 120 s en una descarga de canción individual.

## 2. Hallazgos medios de v61

- Si el audio falla permanentemente tras el reintento de precarga, el reproductor carece de indicador visual. Se conserva el anuncio accesible y se puede reintentar manualmente.
- En `Player.select()`, `audio.load()` precede a `this.state = 'loading'`. Si un medio sintético emite `error` dentro de la llamada, la asignación posterior sobrescribe el estado de error. Chromium y WebKit entregan el evento de forma asíncrona.

## 3. Mejoras de velocidad · rama local `perf/faster-bot-pipeline`

- La rama es local, sin push, con head `2edb77e`, en el worktree `/data/home/.t3/worktrees/Pulso-Web/t3-c5cd15c5-713ad003c8500674`.
- Ninguno de sus commits está revisado.
- Una variante de cola dio 28/30 y no se investigó.
- Depende de rebasar sobre la PR 20 final.
- El diseño está en `.local/research/latency-design-neon-2026-11-24/report.md`, fuera de Git:
  - guardado más ligero;
  - updates de MTProto;
  - menos viajes de ida y vuelta;
  - reloj por bot;
  - rechazo temprano.

El propietario retomó las mejoras de velocidad como T25 en `perf/t25-inc1` el 2026-11-25. La rama local anterior conserva el estado descrito arriba.

## 4. Aceptación física en iPhone

[Las 16 pruebas](IPHONE-ACEPTACION.md) siguen **NO EJECUTADAS**. Solo puede ejecutarlas el propietario en su iPhone con Telegram real. B1, B2 y C3 ya cuentan con la v60 publicada.

## 5. Engram de Pulso Web

Al registrar v61 se sincronizó la base local compartida `.local/engram` con los ODD de `fix/artwork-rows-dock`. La lectura posterior verificó el proyecto `Pulso-Web`, contenido íntegro, bytes y SHA-256 de los 19 archivos. Un checkout con ODD de otra rama puede mostrar divergencias respecto a ese recibo. En las primeras rondas de T25 se usó una copia de proyecto en su propio worktree. La integración de T25 con v61 se sincronizó en la base compartida. Una invocación posterior en modo lectura verificó los 20 archivos, con contenido íntegro, bytes y SHA-256. El acta y la ubicación de la copia de proyecto previa están en [T25](../../odd/tasks/T25-velocidad-bots.md#engram-compartido-y-limpieza).

## 6. Decisiones del propietario

- El 2026-11-25 el propietario decidió descartar la caché temporal de canciones de Telegram porque la primera reproducción sigue esperando la descarga completa. El informe está en `.local/research/telegram-cache-playback-2026-11-25/report.md`.
- Despliegue automático en Cloudflare al hacer push: sin decidir. No configurar nada.
- Bot privado de YouTube Music en un equipo de su casa: idea opcional, sin respuesta. El acceso directo desde la app web a YouTube no es viable; ver `.local/research/ytmusic-direct-neon-2026-11-24/report.md` y `.local/research/youtube-viability-2026-11-24/report.md`.

## 7. Infracción CSP heredada en WebKit

WebKit WPE emite `style-src-attr` con `blockedURI: inline` para el selector de Apariencia de [src/main.tsx:1547](../../src/main.tsx#L1547). El mapa de fuentes sitúa el evento en `node_modules/react-dom/cjs/react-dom-client.production.js:8514`, en la llamada que crea el elemento `select`. La política aplicada procede de [index.html:1](../../index.html#L1). La reproducción se confirmó en v60 (`086aaac`) y v61 (`d718b9d`). El arnés de velocidad registra esa infracción y la compara con la ejecución de referencia del mismo perfil.

## 8. Estado histórico tras v71 · 2026-11-29

La publicación entonces vigente era **v71** (`/releases/399ed435a99959d5.html`), rama `release/v71`, despliegue `9db3d2d7-2f6a-4ae2-bb6c-39759e19428d` (versión 75). La observación física del propietario para v70 —D1, D2 y D3 **FALLA**— sigue transcrita en [T3-gate-fisico](../../odd/tasks/T3-gate-fisico.md); no implica un resultado para v71.

### 8.0 Resuelto en v71 (`T36`)
- **Continuidad y recuperación del reproductor en segundo plano (`U-V71-01`..`04`):** conserva la intención vigente al cargar, cambia de pista sin pausar ni recargar el único `HTMLAudioElement`, precalienta como máximo una pista local verificada con rango mínimo y cancelación al cambiar estado, recupera fuentes o tuberías interrumpidas al pedir `play()` y reinstala los controles y la posición de Media Session sin autoplay. En producción se verificaron el Worker de 340.080 bytes, manifiesto de 9.577 bytes, 0 publicaciones retenidas, 0 archivos copiados, 15 reglas y 14 bindings; `observability: null`, `logpush: false`, sin `X-Pulso-Diag`. Entrada `/releases/399ed435a99959d5.html`; deployment `9db3d2d7-2f6a-4ae2-bb6c-39759e19428d`, versión 75.
- **Revisión y verificación en vivo:** `gemini-4-neon` medio dictaminó **`Seguro publicar v71`** (0 Bloqueantes / 0 Altos / 0 Medios / 1 Bajo en `src/main.tsx:192`, sin impacto). Chromium autorizado pasó en escritorio `1280×800` y móvil `390×844`: meta de v71, `/api/account-library` HTTP 200 y audio conectado al body, oculto y con `playsinline`; 0 errores de consola/página, 0 respuestas diagnósticas y 0 canciones del propietario borradas. La entrada v70 responde 404 sin `Accept: text/html` y 200 con ese encabezado, sirviendo v71; YouTube playlist anónimo devuelve 401. **D1, D2 y D3 físicos en iPhone siguen PENDIENTES / NO EJECUTADOS; las 16 pruebas físicas siguen NO EJECUTADAS.** Safari/WebKit no garantiza retomar tras audio externo, y T36 no declara resuelta esa limitación.

### 8.0a Resuelto en v70 (`T35`)
- **Importación de playlists de YouTube en Conexiones (`U-V70-01`..`04`):** integración endurecida de la colaboración PR #30 (`luisjose1010`, commit `3eac66e` preservado) en `ffe00c8`/`f97bd6f`. El importador unificado (Spotify y YouTube/YouTube Music, URL o ID suelto con `type="text" inputMode="url"`) pasó a **Configuración → Conexiones** (ausente en General, sin sincronización automática al iniciar sesión y sin nuevos permisos OAuth en Google). Al importar desde YouTube crea o actualiza la playlist en Biblioteca sin iniciar descargas automáticas, ofreciendo «Abrir en Biblioteca» y un botón manual opcional «Descargar faltantes (N)». En Cloudflare Workers (`deployment/cloudflare/youtube-playlist.mjs`), `GET /api/youtube-playlist` exige origen mismo sitio, sesión Pulso autenticada (`401` anónimo, propagación `Set-Cookie`), doble rate limit en `PULSO_SPOTIFY_LIMIT` (usuario + IP, `429`), secreto `YOUTUBE_API_KEY` (`USD 0`, `15` reglas `run_worker_first`, `14` bindings), lectura acotada `readBoundedJson`, deadline y tope de 30 páginas / 1.500 ítems sin fugar clave ni `videoId`. En cliente/IDB precarga alias en lote (`IDBKeyRange.bound`), vincula playlists por `youtubePlaylistId` para reimportar sin sobrescribir playlists manuales por nombre y mantiene `duration: 0` válido en `validateAccountLibrary` (sync Neon). Además endurece `scripts/publish-cloudflare.mjs` para transiciones autorizadas de reglas y secretos.

### 8.0b Resuelto en v69 (`T34`)
- **Álbumes visibles y reproducibles durante descarga de playlist (`U-V69-01`):** `AlbumPageController` resuelve el estado local verificado (`effectiveAlbumCopy` en `src/library/album-effective-copy.ts`) desde `localTracks` + `songAliases` + `localAvailability === 'available'` + `libraryTrackIds` cuando una descarga global de otra playlist suspende la inspección profunda (preservando la prioridad de `copies[id]` en reposo y sin falsos positivos en copias corruptas o huérfanas). Así los álbumes ya descargados muestran todas sus canciones descargadas (y `✓` completado en `CollectionDownloadButton`) y permiten pulsar `▶ Reproducir`, `⇄ Aleatorio` o cualquier pista descargada vía `trackMenuHost.onPlayTracks` (ampliado con `startIndex` y `collectionSlots`) sin interrumpir ni competir con la descarga de la playlist.

### 8.1 Resuelto en v68 (`T33`)
- **Vista de álbum unificada (`U-V68-01`):** abrir cualquier álbum con `editionId` desde Inicio o Biblioteca (ya sea guardado localmente o sincronizado desde la cuenta en escritorio) entra directamente a `AlbumPageController` sin pantalla intermedia ni botón «Ver álbum completo», ofreciendo «Retirar álbum» en `Opciones del álbum` y fallback offline «Ver pistas locales».
- **Reproducción continua con pre-descarga inteligente (`U-V68-02`):** nuevo controlador `src/playback/continuous-collection.ts` conectado a `main.tsx` y `TelegramPanel.tsx`. Encola inicialmente el tramo contiguo descargado hasta el primer hueco y, durante la reproducción (`playing`, `repeat !== 'one'`, sin `shuffle`), al llegar a `≤ 45 s` restantes o `≥ 60 %` de progreso, pre-descarga 1 sola canción por adelantado en segundo plano (caché de escucha en álbum no guardado sin añadir a Biblioteca; copia del `Track` en playlist) y la inserta vía `queueInsertions` sin pausar ni reiniciar la pista actual. Si termina la pista o se pulsa **Siguiente** hacia una pista pendiente, muestra «Preparando siguiente canción…» y continúa; pausa manual o cambio de pista cancela la continuación; cualquier acción manual del usuario preempta el prefetch sin dos consultas concurrentes; `rate-limit`/fallo no entra en bucle.
- **Portadas estables en iOS / caso «mosca» (`U-V68-03`):** `CollectionCover` enclava visibilidad tras mostrarse (resiste callbacks `isIntersecting: false` de Safari iOS) y añade modo `eager` en cabeceras; `AlbumPageController` y `CollectionHeader` pasan hasta 6 pistas + `sharedArtworkKey`; `CatalogArtwork` con `allowFallbackOnUnavailable` continúa a `fallbackTrackIds`/`imageUrl`/`sharedArtworkKey` cuando una pista candidata devuelve `unavailable` (preservando intacto `artworkPriority` C04, ocultación manual `manual: true` y revocación `A01`/`A02b`) y evita el parpadeo a `♪` al cambiar `key`.
- **Precarga rápida desde Inicio y calentamiento MTProto (`U-V68-04`):** `artworkCache.preload` se ejecuta desde Inicio y Biblioteca en una transacción IDB `readonly` (0 peticiones de red offline) y abrir colecciones con pistas pendientes llama a `connectionActivity()` (`warm`) sin disparar búsquedas ni descargas masivas de MP3.

### 8.1a Resuelto en v67 (`T31` + `T32`)
- **Agrupación fiel de álbumes sincronizados en escritorio (`T31`, `U-V67-01`):** `searchedAlbumChoice()` / `searchedITunesRelease()` conservan la edición de catálogo explícita (`itunes`/`musicbrainz`) sin exigir igualdad con la etiqueta ID3 `track.album` del bot cuando no hay `manualOverrides` (respetando el contrato de Spotify y la prioridad absoluta de `manualOverrides`), con ordenación por `catalogChoice.id` de respaldo y agrupación unificada en Inicio y Biblioteca. Verificado en vivo en Cloudflare: las 9 pistas del álbum real del perfil aparecen como **1** solo álbum (antes 2).
- **Borrado real de descargas al retirar álbum (`T32`, `U-V67-02`):** `evictFromQueue()` libera bundles de `sourceProtection`, actualiza `savedCheckpoint` y `library-playback` (incluyendo retiradas consecutivas sin recarga) y realiza re-preview manteniendo intactos `strictPolicy` y el CAS de `confirmCollectionRemoval`; además `affectedFor()` y `otherSavedTrackIds` cubren `coverTrackIds` de álbumes guardados. Verificado en vivo tras reproducir/pausar el álbum: «Retirar álbum» reporta `9/9` copias elegibles (`37,98 MB`, `0` protegidas) con aviso de retirada de cola.
- **Gestión manual de descargas agrupada y seleccionable (`T32`, `U-V67-03`, `U-V67-04`):** `groupStorageDownloads()` recibe `addedTrackIds` para que las canciones de playlists se muestren dentro de su playlist y no generen álbumes individuales falsos; las pistas en cola pasan a `· En cola` con checkbox habilitado (evicción al confirmar), reservando `· En uso` deshabilitado a operaciones activas o estado `unknown`; cada fila está envuelta en `<label className="storage-download-row">` (`≥ 44 px`, `74,36 px` en vivo) para seleccionar tocando cualquier punto.
- **Limpiar caché en dos modos (`T32`, `U-V67-05`):** Almacenamiento ofrece `Limpiar caché de escucha` (solo audios no guardados) y `Limpiar toda la caché` (habilitado incluso con `cacheCopies === 0`; borra audios no guardados, purga `pulso-web-cache-v1`, rota `PlayerArtworkCache` revocando ObjectURLs `A01`/`A02b` y limpia las 4 cachés de búsqueda en memoria conservando rate-limits, Biblioteca, álbumes guardados, playlists, Favoritos, portadas manuales y Telegram).

### 8.1b Resuelto en v66 (`T30`)
- **Nuevo control del reproductor (`U-V66-01`):** sustituido el glifo Unicode `⌄` por un tirador centrado estilo iOS (`.player-surface__grabber`, `72×44 px`, píldora redondeada + gesto swipe-down) y el chevrón `∧` del MiniPlayer por un icono SVG limpio de expansión diagonal.
- **Portadas de álbumes en Biblioteca e Inicio (`U-V66-02`, caso «mosca»):** `libraryAlbumCards()` expone `coverTrackIds` (incluyendo pistas en caché de escucha sin tocar `trackIds`/`albumRemovalMembership`), `CollectionCover`/`CatalogArtwork` revisan hasta 6 pistas candidatas + `sharedArtworkKey` (`albumArtworkKey`, respetando `K01` y revocación `A01`/`A02b`) + chequeo inmediato de visibilidad, y `preloadKeys` precarga `provider:<sharedKey>` y `artworkUrl`.
- **Poda de versiones anteriores en Cloudflare (`U-V66-03`):** política de retención ajustada a `0` versiones previas por instrucción expresa del propietario (`2026-11-27`). Retirados **300 archivos antiguos (84,40 MB)** en el despliegue de v66 (`50` rutas estáticas, `0` históricas; GET directo al recurso v65 anterior responde `404` y navegación `Accept: text/html` responde `200` abriendo v66). Los otros 3 Workers ajenos de la cuenta no se tocaron.

### 8.1c Resuelto en v65
- **Paleta negro puro OLED (`#000000`) + rojo vino oscuro (`#8c1630` / `#d84a67`):** tema oscuro por defecto en app, `index.html`, `manifest.webmanifest` y splash, modo claro manual (`#faf7f8` / `#7a1228`) conservado, Favoritos/letras/almacenamiento armonizados (`U-THEME-01`).
- **Rediseño UX/UI estilo Apple Music (`T29`, `U-UX-01`–`U-UX-08`):** eliminación de la tarjeta azul inline en álbumes y búsqueda; filas compactas de 2 líneas con icono discreto de descarga, `⋯` (`TrackActionsMenu`) y pulsación larga (`useLongPress`); `PlaybackIndicator` sustituyendo al número de pista en álbumes y superpuesto sobre carátula `48×48` en playlists y búsqueda; cabecera de álbum unificada sin `1 discos` con **▶ / ⇄ / ↓ / `⋯`**; sellado opaco inferior del `.mini-player` móvil (`::after` + `overflow: hidden` + progreso limpio); cola compacta con iconos SVG (`↑`, `↓`, `×`) a `320 px` 200 %; Inicio sin «Continuar escuchando» y con «Tus álbumes».
- **Sincronización Neon entre dispositivos (`U-SYNC-01`):** corregida la carrera de arranque antes de `prepareAccountLibrary()` (`preparedLibraryAccount === activeAccount`), el reencolado de cambios concurrentes durante una sincronización (`needsSync`) y el reintento manual `librarySync.retry()` bloqueado por backoff. Validado en prueba real de 3 contextos con dispositivo B limpio (`5/5` Chromium y WebKit) y verificado en vivo (`GET /api/account-library` HTTP `200`). Pendiente solo confirmación del propietario en un segundo dispositivo físico tras recargar v65.

### 8.2 Resuelto en v64
- **Sincronización 503 en producción (bloqueante anterior):** Cloudflare Workers rechazaba `redirect: 'error'` en `fetch()` con `TypeError`. Corregido con `redirect: 'manual'` en `deployment/cloudflare/account-data.mjs` y `deployment/cloudflare/turnstile.mjs` (con prueba de runtime Miniflare). Verificado en vivo con `GET /api/account-profile` y `/api/account-library` devolviendo **HTTP 200** y sincronización exitosa.
- **v64 en vivo y mejoras UX (`T28`):** resueltos D01 («Get Lucky» reprodujo en vivo sin `[D01]`), aviso transitorio «No se pudo guardar la canción», retirada del recuadro visual de cola sobre `MiniPlayer`, caché de portada compartida por álbum con precarga en lote y fixes WebKit T26 C03/C04, reproducción individual en álbum guardado en Biblioteca (`V64-08` nivel B), Siguiente/Anterior en álbumes (`V64-09` verificado en vivo) y retirada de «Añadidas recientemente» en Inicio (`V64-10` verificado en vivo).

### 8.3 Sesiones de prueba que siguen abiertas hasta tu aviso
- `.local/tmp/live-browser/profile` conserva tu sesión de Pulso **y la de Telegram** (utilizada con tu autorización para verificar v64 y v65 en vivo). Cuando lo indiques: cerramos la sesión de Telegram desde la app o desde Telegram → Ajustes → Dispositivos y borramos el perfil. No compartir ese perfil.
- El MCP de Neon sigue conectado en Codex en solo lectura.


## 9. Estado tras v72 · 2026-11-30

T37 se publicó en `/releases/53ef49abcc81da5f.html`, despliegue `99c22a5c-e4be-4480-af00-95651931ee67`. La batería completa de Ronda 2 pasó; la revisión independiente dictaminó seguro publicar, sin hallazgos bloqueantes, altos ni medios. En Chromium publicado pasaron escritorio y móvil con biblioteca autenticada 200 y sin errores de consola/página. [Registro](../../odd/tasks/T37-v72-ios-lockscreen-track-controls.md#2026-11-30--publicación-de-v72).

Quedan seis hallazgos bajos de revisión: B1, llamadas de posición sin throttle cuando no hay duración publicable; B2, reafirmaciones frecuentes de handlers y posición; B3, posible cancelación de continuidad por `durationchange` en una ventana estrecha; B4, falta cobertura de selección guardada nula; B5, duración de catálogo temporalmente distinta de la real; B6, nota documental corregida sobre los flujos y `queueWork`. D1, D2 y D3 y las 16 pruebas físicas de iPhone siguen **PENDIENTES / NO EJECUTADAS**.
