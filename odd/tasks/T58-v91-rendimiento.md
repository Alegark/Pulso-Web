# T58 — v91-B: rendimiento interno de la app, carga diferida y limpieza

- **Estado:** implementado en local; sin publicar. Es una mejora interna: el comportamiento visible no cambia y no hay textos nuevos.
- **Rama:** `fix/v91-rendimiento` (base: `1b214f6`, la v89 publicada más las portadas de Spotify y el orden de Buscar).
- **Alcance:** solo rendimiento y limpieza. No toca `LibraryDownloadController`, `DownloadDock`, `TelegramPanel` ni el prefetcher de Spotify (trabajo paralelo de v90-A). No toca el SHA-256 del service worker (`sw.ts`): es una decisión deliberada de T38 que requiere la aprobación del propietario.

## Problema

1. Mientras suena música, la posición se guarda cada 2 s. Cada guardado abre y cierra una actividad (`Activity.begin/end`), y cada una avisa a React por `changed()` → `notify` → `emit()`. Resultado: unos 20 renders completos de `App` en 20 s.
2. `refresh` recrea `tracks`, `availability`, `addedTrackIds`, `playlists`, alias y álbumes guardados aunque nada cambie. Eso recalcula los memos de agrupación, portadas y precarga (por ejemplo `libraryAlbumCards`) con solo marcar un favorito.
3. `readLibraryTrackIds` hace 2 lecturas IndexedDB por pista (`get` + `getKey`).
4. El bundle inicial pesa unos 389 KB gzip (JS + CSS) y carga paneles de Configuración, importadores y el panel de Telegram que casi nunca se usan al arrancar.
5. `pilot.html` y `samples.html` (fixtures) entran en la build y en la caché del service worker de producción.
6. `insertionPresentations` crece sin límite y `HomeView` recibe una prop `recent` que no usa.

## Requisitos

| Id | Requisito |
| :--- | :--- |
| P1 | El guardado periódico de posición usa actividades silenciosas (`Activity.begin(true)`): mantienen admisión y cesión de pestaña, pero no avisan a React. 20 s reproduciendo producen como mucho 2 renders de `App`. |
| P2 | `refresh` reutiliza las filas que no cambian y devuelve los mismos objetos si nada cambió (`src/library/stable-rows.ts`). Las entradas de los memos de agrupación, portadas y claves de portada ignoran `favorite` y `revision`: alternar un favorito con 1.000 pistas da 0 recálculos de `libraryAlbumCards`. |
| P3 | `readLibraryTrackIds` lee por rango de claves (`getAllKeys` + `getAll`): número constante de peticiones (≤3) con resultado idéntico. |
| P4 | Carga diferida (`React.lazy` + `import()`, `Suspense` con hueco neutro) de `SpotifyPlaylistImport`, `StorageSettings`, `DiagnosticsPanel`, `LocalBatchPanel`, `OrganizationPanel`, `LocalCopiesController`, los importadores de Spotify y YouTube y, para llegar al presupuesto, `TelegramPanel`, `SavedArtistDetail`, `LyricsPanel`, `CollectionRemovalController`, `DownloadRemovalDialog` y `DownloadNotificationSettings`. Bundle inicial ≤300 KB gzip (JS + CSS, medido desde la build). El service worker precachea todos los chunks (`readdirSync` de `dist/assets`) y Configuración, Herramientas y el panel de importación abren sin conexión. |
| P5 | `pilot.html` y `samples.html` solo se compilan con `PULSO_FIXTURE_PAGES=1`. La lista del service worker sale de la `dist` real. Los scripts de prueba que usan esas páginas ponen la variable. |
| P6 | `insertionPresentations` borra cada entrada al terminar su operación y tiene un tope de 64. Se retira la prop `recent` de `HomeView`. |

## Invariantes

- **Misma funcionalidad:** ningún texto, mensaje ni flujo cambia. Los paneles diferidos se montan donde se montaban antes.
- **Funciona sin conexión:** todos los chunks diferidos están en la caché del service worker.
- **Integridad de datos:** no cambia ninguna escritura. La lectura de pertenencia sigue rechazando registros corruptos. Las filas reutilizadas se comparan por valor (igualdad estructural), nunca por `revision` solamente.

## Matriz base `1b214f6` → head

| Caso | Nivel | Qué verifica | Base `1b214f6` | Head |
| :--- | :--- | :--- | :--- | :--- |
| `T58-P1` | Navegador (Chromium + WebKit) `tests/integration/check-v91-render-offline.mjs` | Con contador `__PULSO_RENDER_STATS__` (`src/diagnostics/render-stats.ts`, solo existe si el entorno de prueba lo instala), 20 s reproduciendo dan ≤2 renders de `App` | FALLA: 20 renders | PASA: 0 renders |
| `T58-P2` | Navegador (ambos motores), mismo arnés | Con 1.002 pistas, alternar un favorito da 0 recálculos de `libraryAlbumCards` | FALLA: 1 | PASA: 0 |
| `T58-P2u` | Unitaria `tests/unit/stable-rows.test.ts` | Reutilización de filas, mapas, conjuntos y valores; un favorito no cambia las entradas de agrupación y un cambio de título sí | n/a (módulo nuevo) | PASA |
| `T58-P3` | Unitaria `tests/unit/library-membership.test.ts` | Con 1.000 pistas, ≤3 peticiones, mismo resultado y rechazo de registro corrupto | ~2.000 peticiones | PASA: 2 |
| `T58-P4a` | Build `tests/integration/check-v91-build.mjs` | Bundle inicial ≤300 KB gzip; chunks diferidos existen; cada chunk está en la lista del service worker | FALLA: 388,8 KB | PASA: 297,5 KB |
| `T58-P4b` | Navegador (ambos motores), mismo arnés que P1 | Con el service worker activo y sin red, Configuración, Herramientas y el panel de importación abren sin errores ni peticiones fallidas | n/a | PASA |
| `T58-P5` | Build, mismo script que P4a | Sin la variable, ni `dist` ni el service worker contienen las páginas; con ella, sí | FALLA | PASA |
| `T58-P6` | Unitaria `tests/unit/insertion-presentations.test.ts` | Tope de 64 y borrado de entradas | n/a (módulo nuevo) | PASA |
| `T58-REG` | Regresión | `npm run check`, `npm run typecheck:tests`, `npm run build`, `git diff --check` y arneses amplios en Chromium y WebKit | ver informe | ver informe |
| `A1–E1` | iPhone físico (propietario) | 16 pruebas de `docs/guides/IPHONE-ACEPTACION.md` | PENDIENTES / NO EJECUTADAS | PENDIENTES / NO EJECUTADAS |

## Notas

- `TelegramQrLogin` se carga con `TelegramPanel` (que ahora es un chunk diferido); no se edita `TelegramPanel.tsx` para no pisar el trabajo de v90-A.
- Cifras de bundle: JS 281,8 KB + CSS ~16 KB gzip en head, frente a JS 368,8 KB + CSS 19,9 KB en la base.

## Segunda ronda (parte A): base `057f9f9` → head

Hallazgos de la revisión independiente de la v91. Cada prueba falla en `057f9f9` y pasa en head.

| # | Hallazgo | Corrección | Prueba |
|---|----------|-----------|--------|
| 1 | ALTO: D2 comparaba en un solo sentido; «Actualizar» recortaba una lista de 50 con una de 10 | Similitud en ambos sentidos: `common >= 0,9 * max(origen, lista)`; sin origen guardado `update` exige lo mismo | `tests/unit/spotify-import.test.ts` |
| 2 | Parpadeo al arrancar: la regla `data-setup-pending` solo estaba en el chunk diferido | Regla movida a `shell.css` (CSS inicial) | `check-v91-build.mjs` (regla en el CSS inicial) |
| 3 | Un `import()` fallido desmontaba toda la app | `Deferred` (límite de error + `Suspense`, hueco vacío) en cada carga diferida; precarga de todos los chunks en reposo | `tests/unit/deferred-boundary.test.tsx` |
| 4 | Modo `local`: álbum vacío sin «Volver»; pendientes sin efecto | Álbumes con edición se abren desde `main` como lista local (descargadas reproducibles, «Volver»); álbumes guardados (solo metadatos, requieren Telegram) se ocultan en `local`; filas pendientes desactivadas. `AlbumPageController` no se modifica: `metadataOnly` solo lista nombres y no reproduce | `check-v92-offline-expired.mjs` (Chromium y WebKit) |
| 5 | Cierre de sesión con `invalidate()` concurrente dejaba `local-owner` | Se borra al resolver `signOut`, antes de comprobar la generación | `tests/unit/account-local-mode.test.ts` |
| 6 | P6: la presentación se borraba en `failed` y luego llegaba `uncertain` | Se borra en `inserted`, `cancelled` y `uncertain`; `failed` queda acotada por el tope de 64 | `tests/unit/insertion-presentations.test.ts` |
| 7 | `local` sin forma de reintentar | El aviso único incluye «Reintentar» (repite la comprobación de sesión) | `check-v92-offline-expired.mjs` |
| 8 | Caso `existing` prometía búsqueda de álbumes que no se lanzaba | Se omite ese texto cuando la playlist ya existe | revisión de texto (`SpotifyPlaylistImport.tsx`) |

Resultado en head: `npm run check` 1376 unitarias, 91 servidor y 10 Python en verde; `typecheck:tests`, `build` y `git diff --check` en verde; `check-v92-offline-expired`, `check-v91-render-offline` y `check-v91-build` en verde (Chromium y WebKit). Paquete inicial 297,2 KB gzip (límite 300).

## Cuarta ronda (P5 y retención): base `d55a7aa` → head

Motivo: el `freeze` de retención se detuvo con `Falta una ruta estable en el candidato: pilot.html`. T58 P5 (`077196a`) dejó de emitir `pilot.html` y `samples.html` fuera de `PULSO_FIXTURE_PAGES=1`, pero el manifiesto publicado (v90) los incluye y la retención solo retira rutas inmutables (`assets/` y `releases/`). Decisión del orquestador: se siguen publicando, pero el service worker no los precachea nunca, que era el objetivo útil de P5. Se conserva `scripts/cloudflare-retention.mjs` sin cambios.

| # | Fallo | Corrección | Prueba |
|---|---|---|---|
| 1 | `pilot.html` y `samples.html` ausentes del build de producción | `scripts/build-sw.mjs` los compila siempre, en una pasada de Vite aparte tras el worker (`PULSO_FIXTURE_PAGES=1` ahora selecciona solo esas entradas). Una entrada múltiple en una sola pasada subía el bundle inicial a 300,3 KB (> 300 KB) | `check-v91-build.mjs` |
| 2 | Las páginas y sus chunks no deben llegar a los dispositivos | La lista del service worker se calcula antes de la pasada de fixtures y nunca incluye `pilot.html`, `samples.html`, `fixtures/` ni `samples/` | `check-v91-build.mjs`: existen en `dist` y no aparecen en la lista de precarga; los assets no precacheados son solo los alcanzables desde esas páginas |
| 3 | Pruebas de fixtures | `check-samples` ya no exige la variable; `fixture-dist.mjs` no la define | `check-account-turnstile` en verde |

Resultado: `npm run check`, `typecheck:tests`, `build` y `git diff --check` en verde; bundle inicial 298,8 KB; simulación de freeze contra el manifiesto de v90 sin la falla de ruta estable. `check-local-assets` falla igual en `d55a7aa` sin estos cambios (el acceso a cuentas no está habilitado en el build local), ajeno a esta ronda. `check-samples` necesita `.local/review/private-access.json` y no se ejecutó.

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
