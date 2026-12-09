# T55 — v89-B: reproducción de colecciones, aleatorio, avisos visibles y detalles de interfaz

- **Estado:** implementada en rama; no publicada. Aceptación física en iPhone **NO EJECUTADA**.
- **Rama:** `fix/v89-reproduccion-ui` (base: `711e9fe`, v88 publicada).
- **Problema (auditoría, verificada contra el código de `711e9fe`):**
  1. En una playlist con canciones sin descargar, `planInitialCollectionQueue` corta la cola en la primera canción ausente y `collectionQueueMatches` exigía que la cola coincidiera entera con la colección. La app no reconocía que la playlist sonaba: el botón no pasaba a Pausa, Aleatorio quedaba desactivado y pulsar Reproducir reiniciaba la playlist.
  2. El botón «Aleatorio» del álbum siempre empezaba por la pista 1 y el de la playlist solo activaba el modo.
  3. Los avisos generales y el estado del reproductor existían solo para lectores de pantalla: el usuario no veía «Toca Reproducir para continuar» ni los fallos al preparar una cola, que además pausan la música.
  4. Textos, plurales, etiquetas y detalles de interfaz obsoletos o técnicos.

## Requisitos

- **B1.** Una colección «está sonando» cuando su contexto de reproducción posee la cola y la canción actual es suya. El botón alterna Pausa/Reanudar sin reiniciar; Aleatorio está activo si hay al menos una canción disponible. No cambia el avance continuo ni las descargas en cola.
- **B2.** En álbum y playlist, si la colección no suena, Aleatorio empieza en modo aleatorio desde una canción disponible al azar y encola todas las disponibles; si ya suena, alterna el modo sin cortar la canción actual.
- **B3.** Aviso visible, discreto y temporal (se cierra solo a los 8 s o al tocarlo, sobre el reproductor sin taparlo) reutilizando `ErrorBubble`. Solo para errores que detienen la reproducción o la preparación de una cola o canción, y para «Toca Reproducir para continuar». Ningún mensaje informativo ni nada encima del reproductor al entrar. Las regiones `role="status"` se conservan.
- **B4.** Plurales («1 canción»); textos técnicos u obsoletos en lenguaje llano; panel «Otras fuentes de Telegram» oculto; «esta app» en modo instalado; estado vacío con filtro; confirmación al vaciar la cola; etiquetas naturales del minirreproductor y artista en `aria-label` de filas; atajos de «Explora tu música»; sin menú de imagen del sistema en iOS (`-webkit-touch-callout`, `user-select`).

## Invariantes

- No se cambia la lógica de descargas, bots, sincronización, service worker ni temas. El controlador de avance continuo (`createContinuousCollectionController`) no se modifica.
- Preferencias del propietario: nada informativo sobre el reproductor al entrar; sin barra «Preparando canción…» en las filas; interfaz mínima.
- USD 0; sin Telegram real; sin publicar.

## Matriz de pruebas (base `711e9fe` → head)

| Caso | Nivel | Qué verifica | Base → head |
| :--- | :--- | :--- | :--- |
| `T55-U1` | Unitaria `collection-playing-v89.test.ts` | `isCollectionCurrent` reconoce la colección con una canción ausente; rechaza otra cola, otra colección o canción ajena | FAIL (el módulo no existe) → PASS |
| `T55-U2` | Unitaria `collection-playing-v89.test.ts` | `chooseShuffleStart` con aleatoriedad simulada: empieza donde toca; con `random=0` la 1.ª | FAIL → PASS |
| `T55-U3` | Unitaria `playback-notice-v89.test.tsx` | Fallo de cola y «Toca Reproducir…» visibles; «Cola lista y pausada» y estados de arranque nunca visibles | FAIL → PASS |
| `T55-U4` | Unitaria `ui-wording-v89.test.tsx` | Plurales, «esta app» en modo instalado, etiquetas del minirreproductor, panel de fuentes ausente, mensaje de filtro | FAIL → PASS |
| `T55-B1` | Navegador Chromium + WebKit, `playlist-detail-cases.mjs` | Playlist de 4 con la 3.ª sin descargar: Reproducir → Pausa; Pausa → Reanudar en la misma canción y posición; Aleatorio habilitado y alterna sin cortar | FAIL → PASS en ambos motores |
| `T55-B2` | Navegador Chromium + WebKit, `playlist-detail-cases.mjs` | Aleatorio con la colección parada empieza en la canción al azar elegida (aleatoriedad fijada) y en modo aleatorio | FAIL → PASS en ambos motores |
| `T55-B4` | Navegador Chromium + WebKit, `playlist-detail-cases.mjs` | Etiquetas «Pausar/Reproducir/Abrir reproductor/Ampliar reproductor», artista en «Escuchar …», atajo de «Explora tu música» con foco, sin menú de sistema en filas | FAIL → PASS en ambos motores |
| `A1–E1` | iPhone físico (propietario) | 16 pruebas de `docs/guides/IPHONE-ACEPTACION.md` | **NO EJECUTADAS** |

Notas de método: las pruebas de navegador se ejecutaron con `check-interface-main.mjs` (`INTERFACE_GO=1`, `PLAYLIST_ONLY=1`, `PLAYLIST_DETAIL=1`) sobre instantáneas congeladas de `711e9fe` (base) y del árbol de trabajo (head), con las mismas pruebas.

## Verificación local (head, sobre `fix/v89-reproduccion-ui`)

- Unitarias 1304/1304, Cloudflare 91/91, Python 10/10; `typecheck`, `lint`, `typecheck:tests`, `build` y `git diff --check` en verde.
- `playlist-detail-cases.mjs` (vía `check-interface-main.mjs`): 14/14 por motor en Chromium y WebKit, incluidas B1, B2 y B4. Sobre `711e9fe` fallan B1, B2 y B4 en ambos motores.
- `check-playlist-resume-main.mjs`: 46/46 Chromium y 46/46 WebKit.
- `check-download-feedback.mjs`: 16/16 (Chromium y WebKit).
- `check-music-search-main.mjs`: **no concluyente**. El arnés exige 145 archivos congelados, 14 tareas de memoria y ejecuta `sync_odd_memory.py`, que este encargo prohíbe. Una copia sin esas comprobaciones falla los 17 grupos con `locator.click: Timeout`, igual en `711e9fe` (grupos 01 y 02), por lo que el fallo es previo. Los textos de bot que cambian en B4 se cubren con `music-search-main/browser.mjs` y `music-search-panel-r142.mjs`, actualizados pero no ejecutados.
- Pruebas antiguas no ejecutadas: `telegram-bot-pool-main-browser.mjs` y `check-telegram-bot-pool-session-browser.mjs` abren el panel «Otras fuentes de Telegram», ahora oculto. Quedan obsoletas en esos pasos.
- Las pruebas de integración con textos cambiados (etiquetas del minirreproductor, «Escuchar …, artista», «Vaciar cola», «Cuenta autenticada…», «Avisos desactivados…») se actualizaron por búsqueda de texto; solo se ejecutaron las citadas arriba.

Aceptación física en iPhone · 16 pruebas NO EJECUTADAS.

## Segunda ronda (revisión independiente de v89)

Base `ba8ff62` → head `62dc729` (más el commit de pruebas de textos). Cada prueba falla en la base y pasa en head.

| ID | Nivel | Hallazgo y arreglo | Base → head |
|---|---|---|---|
| `T55-R2-B1` | Navegador `playlist-detail-cases.mjs`, Chromium + WebKit | Tras recargar, la playlist que sonaba no se reconocía y Reproducir reiniciaba desde la primera canción. `collectionCurrent` acepta también la cola restaurada que coincide con la colección (mismas canciones, cualquier orden). Reproducir reanuda la misma canción | FALLA → PASA |
| `T55-R2-B3a` | Unitaria `playback-notice-v89.test.tsx` | El fallo de cola pasa a la menor prioridad, no se muestra con la reproducción en marcha y se limpia en `accountBoundary` | FALLA → PASA |
| `T55-R2-B3b` | Unitaria (marcado) | Con el reproductor completo abierto el aviso usa `error-bubble-host--top` (arriba, con *safe area*) | FALLA → PASA |
| `T55-R2-CSS` | Navegador `playlist-detail-cases.mjs` | `user-select` calculado de un `<input>` dentro de una fila distinto de `none` (regla positiva `text` para campos editables; exclusiones en los selectores `*`) | FALLA → PASA |
| `T55-R2-TXT` | Unitaria `ui-wording-v89.test.tsx` | `savedProgressText`: «1 de 1 canción guardada», «N de M canciones guardadas»; sin «N canciones» sin pluralizar (cuadrícula de Biblioteca, cabecera, organización); el aviso de búsqueda ya no pide elegir versión | FALLA → PASA |
| `T55-R2-TC` | Navegador `playlist-detail-cases.mjs` | `-webkit-touch-callout`: si el motor expone el valor calculado debe ser `none`; si no, se exige la regla en el texto de la hoja de estilos (sin `\|\|'none'`) | ya cumplía; ahora mide |

### Pruebas obsoletas

- `telegram-bot-pool-main-browser.mjs`: se retira el grupo 07 (exclusión bot/canal con el panel «Otras fuentes de Telegram», oculto desde B4; ya no es alcanzable por el usuario).
- `check-telegram-bot-pool-session-browser.mjs`: se retira la etapa «source optional» y la aserción sobre «Consultar fuentes». Ambos arneses son manuales (R131/R133) y no están en la batería; no se ejecutaron.
- `helpersalbum-library/browser.mjs`, `singles.mjs` y `selected-song/browser.mjs`: «Agregar canción» pasa a «Añadir a Biblioteca». No se ejecutaron: dependen de arneses manuales congelados.

## Tercera ronda (hallazgos medios de la revisión de v89)

Base `607967d` → head (commit de esta ronda). Las pruebas unitarias nuevas importan funciones que no existen en la base, por lo que fallan allí.

| ID | Nivel | Hallazgo y arreglo | Base → head |
|---|---|---|---|
| `T55-R3-M1` | Unitaria `collection-playing-v89.test.ts` | Dos colecciones con las mismas canciones en distinto orden se marcaban las dos como «sonando» (ids ordenados + OR con el marcador). `isCollectionPlaying`: con marcador vivo de la época actual decide solo el marcador; sin él (recarga o restauración) la cola restaurada debe tener las mismas canciones **en el mismo orden**. A marcada, B muestra «Reproducir» y, al pulsarla, su marcador la sustituye | FALLA → PASA |
| `T55-R3-M2` | Unitaria `playback-notice-v89.test.tsx` | El aviso «No se pudo preparar la cola» reaparecía en cada pausa tras reanudar la cola anterior. `createQueueFailureNotice` lo borra al pasar el reproductor a `playing` y al cerrarlo el usuario (`PlaybackNotice` ahora informa `onDismiss`). Fallo → `playing` → pausa: no vuelve; cerrado: no vuelve; otros avisos no lo borran | FALLA → PASA |
| `T55-R3-B3` | Navegador `playlist-detail-cases.mjs`, Chromium + WebKit | R2-B2 dependía de la cola heredada del caso Aleatorio. Ahora toca la última canción descargada (la cola que se crea ahí contiene todas las disponibles, en orden), reproduce, pausa, recarga y reanuda en la misma canción. Pasa sola y dentro del grupo | PASA (frágil) → PASA (independiente) |

Notas: WebKit emite de forma intermitente errores de página `Cannot load blob … access control checks` (también sobre `607967d`, con 2 a 8 por ejecución); el informe marca entonces FAIL global aunque los 32 casos pasan, y a veces falla un caso previo (B1) sin relación con esta ronda.

## 2026-12-09 · Publicación de v89

Workers Free (USD 0) sirve [v89](https://pulso-web.pruebassoftware.workers.dev/releases/481c4663947c1df9.html) (entrada `/releases/481c4663947c1df9.html`), código `c78e7e06577074a16e6a1b989902639192711608` (rama `fix/v89-mejoras`), deployment `30ba1b42-1d20-4c47-bde7-39ba75c318c5`, versión `38d251c9-66c2-4193-b4f1-6d1605738c51` (93), tráfico 100 %, creado `2026-12-09T09:29:34.646Z`.

- **Batería local (una sola vez, sobre `c78e7e0`):** `npm run check` PASA (1.322/1.322 unitarias, 91/91 Cloudflare, 10/10 Python), `typecheck:tests` y `build` PASAN; matrices de navegador `test:browser` + `test:browser:run` PASAN 16/16 casos en Chromium y 16/16 en WebKit, sin casos fallidos. Al no haber fallos, no hizo falta comparar módulos con v88 (`711e9fe`).
- **Cloudflare por MCP:** módulo de 342.769 bytes, SHA-256 `a9836d732f29db8c6c624bef5fe95eedbae44ac2b3a31d257f9a2cbfe3df2ef0` (distinto del de v88, 341.173 bytes: el Worker cambia en v89); 14 bindings y 15 reglas (`run_worker_first`) conservados, sin `serve_directly`, sin cambios de infraestructura.
- **Cloudflare por HTTPS:** `latest.json` apunta a la entrada nueva; raíz 307/200 con `pulso-release` `481c4663947c1df9`; 53 rutas estáticas por bytes/SHA, incluida la nueva `/theme-boot.js`; CSP y clave Turnstile coherentes con el binding; 401 anónimo en perfil, biblioteca y playlist de YouTube; `sw.js` de 59.027 bytes, SHA-256 `1755141df7b485fd28afb7520b29876e5960f7a33ad3b7c8b10a8d5ea8fa7c37`. Retiradas 4 rutas de v88 (1.486.906 bytes).
- **Chromium contra la web publicada** (1280×800 y 390×844): meta nuevo, service worker activo y 0 errores de consola o de página.
- **Manifiesto promovido:** 10.040 bytes, SHA-256 `da75dda2a6fdcb66c4db5ba93af12f74f55cc5b164b39a0cd87ea340810986f8`; recibos en `.local/test-evidence/publish-v89/` (fuera de Git).
- **Prueba autenticada con Telegram real: la ejecuta el orquestador.**
- **iPhone: NO EJECUTADA** (las 16 pruebas físicas A1–E1 siguen PENDIENTES; P0-W permanece abierto).
