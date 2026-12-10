# T54 — v89-A: sincronización sin falsos avisos y arranque más robusto

- **Estado:** implementada y validada en local; sin publicar. Aceptación física en iPhone NO EJECUTADA.
- **Rama:** `fix/v89-sync-arranque` (base `711e9fe`, v88).

## Problema

1. **Falso aviso «No pudimos sincronizar».** `src/accounts/library-sync.ts` trataba cualquier error desconocido como `network`: publicaba `unavailable` y aplicaba una espera de `60 s · 2^fallos` (hasta 20 min). Cuando la app bloquea la sincronización por una operación local (guardar una canción, preparar la cola, añadir a la cola) y eso coincide con leer o aplicar la biblioteca, `library-local.ts` lanzaba `Error('account-changed')` y se mostraba el aviso aunque no hubiera fallado nada. Además, Ajustes repetía el estado y mostraba «· rev. N».
2. **Arranque con mala cobertura.** `freshShellDocument` esperaba hasta 5 s a la red antes de usar el documento guardado.
3. **Almacenamiento no persistente.** `navigator.storage.persist()` solo se pedía a mano; iOS puede borrar las descargas si falta espacio.
4. **Destello de tema.** El tema se leía de IndexedDB tras montar React.
5. **Borde de campos en tema oscuro** a 1,87:1.

## Requisitos

- **A1.** Una puerta cerrada por una operación local o la contención del bloqueo de escritura es un **aplazamiento** (`LibrarySyncDeferred`): no suma fallos, no publica `unavailable`, no avisa y se reintenta pronto (temporizador de disponibilidad de 1 a 5 s, `visibilitychange`, `online`). Un cambio de cuenta real sigue abortando en silencio como antes. El aviso visible solo aparece tras **2 fallos reales consecutivos** (red, 5xx o 401); conflicto, límite de tasa, regresión y datos inválidos no cambian. En Ajustes, «Biblioteca de tu cuenta» muestra **un solo** mensaje de estado y sin «· rev. N».
- **A2.** `freshShellDocument` espera como máximo **1500 ms** (`SHELL_NETWORK_WAIT_MS`); con `navigator.onLine === false` usa el documento guardado sin llamar a la red; un fallo inmediato de fetch ya caía a la caché. Sin cambios en `latest.json`, `/releases/…` ni `automatic-update.ts`.
- **A3.** Tras la **primera descarga guardada** (importación confirmada que no es caché de escucha) se pide `persist()` una sola vez si `persisted()` es falso. Se recuerda en `localStorage` (con `try/catch`) y en memoria. Sin ventanas ni mensajes.
- **A4.** Al guardar el tema se guarda una copia en `localStorage` (`pulso-theme`). `public/theme-boot.js`, un script externo y bloqueante en `index.html` (la CSP `script-src 'self'` impide uno en línea), la aplica a `<html>` antes de montar React. IndexedDB sigue mandando y corrige la copia. El script se añade a los archivos del shell sin conexión.
- **A5.** `--pulso-control-border` oscuro pasa de `#4d3a41` a `#77666c`: ≥ 3:1 contra el lienzo, la superficie y la superficie elevada.

## Invariantes

- No se pierden datos locales: ningún cambio toca tablas, pistas, listas ni la cola; solo el momento del reintento y qué se muestra.
- No cambia el flujo de actualización de versiones.
- USD 0; sin servicios nuevos, sin ventanas ni mensajes nuevos al entrar.

## Matriz de pruebas

Base = `711e9fe` (con módulos/exportaciones mínimas añadidas solo para poder importar la prueba). Head = esta rama.

| Caso | Nivel | Qué verifica | Base | Head |
| :--- | :--- | :--- | :--- | :--- |
| `T54-A1-U1` | Unitaria `tests/unit/v89-sync-startup.test.ts` | Aplicación local aplazada: 0 fallos, ningún `unavailable`, reintento ≤ 5 s | FALLA | PASA |
| `T54-A1-U2` | Unitaria | Puerta cerrada durante la lectura: silencio y reintento | FALLA | PASA |
| `T54-A1-U3` | Unitaria | Error de red real: primer fallo en silencio, espera de 60 s intacta, aviso al segundo | FALLA | PASA |
| `T54-A1-U4` | Unitaria (ajustadas) `v81-library-sync-reliability`, `v82-local-first-sync`, `account-library` | Las expectativas de «unavailable» tras un solo fallo pasan a requerir dos | n/a | PASA |
| `T54-A1-B1` | Navegador `tests/integration/check-v82-local-first-sync.mjs` (Chromium + WebKit) | Con el bloqueo de escritura retenido (importación) y «Sincronizar», sin aviso; un 503 no avisa, dos sí, con un único mensaje y sin «rev.» | FALLA (muestra «rev.») | PASA |
| `T54-A2-U1` | Unitaria | Fetch de 5 s: responde con la caché (constante 1500 ms; < 2,5 s medido con margen para cargas altas); sin red, 0 llamadas; red rápida usa la red | FALLA | PASA |
| `T54-A3-U1/U2` | Unitaria | `persist` 1 vez tras la primera descarga, 0 en la segunda, 0 si ya está persistido | FALLA (módulo ausente) | PASA |
| `T54-A4-U1` | Unitaria | `theme-boot.js` aplica `data-theme="light"` con copia guardada, ignora valores inválidos y almacenamiento bloqueado; `index.html` lo carga | FALLA | PASA |
| `T54-A5-U1` | Unitaria | Contraste del borde oscuro ≥ 3:1 en los tres fondos (base: 1,87:1 sobre la superficie) | FALLA | PASA |
| `T54-B2` | Navegador `check-v81-library-sync-startup.mjs` (Chromium + WebKit) | Sin regresiones del arranque | n/a | PASA |
| `T54-G1` | General | `npm run check`, `npm run typecheck:tests`, `npm run build`, `git diff --check` | n/a | ver informe |
| `A1–E1` | iPhone físico (propietario) | 16 pruebas de `docs/guides/IPHONE-ACEPTACION.md`; solo la D4 (sin conexión) toca esta entrega. No hay sección de sincronización | n/a | NO EJECUTADAS |

## Notas

- El navegador no tiene interfaz de importación de audio local: la coincidencia con una importación se simula reteniendo `WRITER_LOCK`, el mismo bloqueo que retiene cada importación.
- La prueba en vivo contra Cloudflare con Telegram real no aplica: no se tocan bots, descargas ni reproducción.

## Segunda ronda (revisión independiente de v89)

Base `ba8ff62` → head `62dc729` (más el commit de pruebas de textos). Cada prueba falla en la base y pasa en head.

| ID | Nivel | Hallazgo y arreglo | Base → head |
|---|---|---|---|
| `T54-R2-A3` | Navegador `check-playlist-resume-main.mjs` (modo `autoheal`, Chromium + WebKit) | **ALTO.** `requestPersistenceOnce` se llamaba en `import-file.ts`, que corre en el Web Worker de importación, donde no existen `StorageManager.persist` ni `localStorage`: salía siempre con `skipped`. Se quita esa llamada y se hace en `captureBotAudioImport` (hilo principal) tras una importación confirmada. Espía de `persist`: 1 llamada, justo tras la primera descarga guardada, y ninguna tras las otras tres | FALLA (`[]`) → PASA |
| `T54-R2-A4` | Navegador `playlist-detail-cases.mjs` (ambos motores) | Con «Clara» guardado, `MutationObserver` instalado antes de cargar: `data-theme` y `theme-color` nunca pasan a oscuro. Estado inicial de `theme` leído de lo que aplicó `theme-boot.js` | FALLA (`theme:dark`, `color:#000000`) → PASA |
| `T54-R2-A2` | Unitaria `shell-updates.test.ts` | La lectura de la caché conserva 2000 ms aunque la espera de red sea 1500 ms (caché de 1,7 s) | FALLA → PASA |
| `T54-R2-A1` | Unitaria `v82-local-first-sync.test.ts` | Tras un primer 401 silencioso (`idle`), `sessionConfirmed()` reintenta enseguida | FALLA → PASA |

### Desviación en A3

El encargo pedía llamar solo en la rama `libraryMode!=='cache'`. En la aplicación todas las descargas de bots (canciones, playlists, álbumes) se guardan con `libraryMode:'cache'` (`main.tsx`, `captureBotAudioImport('cache',…)`), de modo que esa rama nunca se ejecuta con descargas reales. La solicitud, que ya es única por dispositivo, se hace tras cualquier importación confirmada. Las importaciones de archivos locales no existen en el hilo principal (el lote local verifica, no importa).

## 2026-12-09 · Publicación de v89

Workers Free (USD 0) sirve [v89](https://pulso-web.pruebassoftware.workers.dev/releases/481c4663947c1df9.html) (entrada `/releases/481c4663947c1df9.html`), código `c78e7e06577074a16e6a1b989902639192711608` (rama `fix/v89-mejoras`), deployment `30ba1b42-1d20-4c47-bde7-39ba75c318c5`, versión `38d251c9-66c2-4193-b4f1-6d1605738c51` (93), tráfico 100 %, creado `2026-12-09T09:29:34.646Z`.

- **Batería local (una sola vez, sobre `c78e7e0`):** `npm run check` PASA (1.322/1.322 unitarias, 91/91 Cloudflare, 10/10 Python), `typecheck:tests` y `build` PASAN; matrices de navegador `test:browser` + `test:browser:run` PASAN 16/16 casos en Chromium y 16/16 en WebKit, sin casos fallidos. Al no haber fallos, no hizo falta comparar módulos con v88 (`711e9fe`).
- **Cloudflare por MCP:** módulo de 342.769 bytes, SHA-256 `a9836d732f29db8c6c624bef5fe95eedbae44ac2b3a31d257f9a2cbfe3df2ef0` (distinto del de v88, 341.173 bytes: el Worker cambia en v89); 14 bindings y 15 reglas (`run_worker_first`) conservados, sin `serve_directly`, sin cambios de infraestructura.
- **Cloudflare por HTTPS:** `latest.json` apunta a la entrada nueva; raíz 307/200 con `pulso-release` `481c4663947c1df9`; 53 rutas estáticas por bytes/SHA, incluida la nueva `/theme-boot.js`; CSP y clave Turnstile coherentes con el binding; 401 anónimo en perfil, biblioteca y playlist de YouTube; `sw.js` de 59.027 bytes, SHA-256 `1755141df7b485fd28afb7520b29876e5960f7a33ad3b7c8b10a8d5ea8fa7c37`. Retiradas 4 rutas de v88 (1.486.906 bytes).
- **Chromium contra la web publicada** (1280×800 y 390×844): meta nuevo, service worker activo y 0 errores de consola o de página.
- **Manifiesto promovido:** 10.040 bytes, SHA-256 `da75dda2a6fdcb66c4db5ba93af12f74f55cc5b164b39a0cd87ea340810986f8`; recibos en `.local/test-evidence/publish-v89/` (fuera de Git).
- **Prueba autenticada con Telegram real: la ejecuta el orquestador.**
- **iPhone: NO EJECUTADA** (las 16 pruebas físicas A1–E1 siguen PENDIENTES; P0-W permanece abierto).
