# T53 — v88: Aceptar sufijos puros de remaster en título y no penalizar salud del Bot 1 por rechazos de metadatos por canción

- **Estado:** v88 publicada y verificada en Cloudflare; prueba real con Telegram y aceptación física pendientes.
- **Rama:** `fix/v88-kdmusic-remaster-y-salud` (base: `fix/v87-kdmusic-duracion-cero-playlists` / `692d06bd`)
- **Evidencia real en vivo sobre Cloudflare (`v87`) con la playlist de prueba de Spotify (72 canciones):**
  1. `KDMusic_Bot` entregó el MP4 real de *Let Down — Radiohead* (`4,84 MB`, `299,29 s` frente a `299,56 s`, artista exacto `"Radiohead"`, álbum `"OK Computer OKNOTOK 1997 2017"`), pero su tag interno de título era **`"Let Down (Remastered)"`**, disparando `metadata-title-mismatch` y forzando el paso a `DeezerMusicBot`.
  2. `src/library/bot-health.ts:18` contaba `metadata-rejected` como fallo de salud del bot: al ocurrir 2 rechazos de metadatos en canciones puntuales de la playlist (`Let Down` + `Motion Picture Soundtrack`), `KDMusic_Bot` quedaba penalizado durante **5 minutos** (`RETRY_AFTER_MS`), desviando decenas de canciones siguientes directamente a `DeezerMusicBot` aunque `KDMusic_Bot` estuviera sano.
- **Solución:**
  1. **Sufijos puros de remaster (`src/library/recording-title.ts`, `src/imports/expected-audio-metadata.ts`, `src/telegram/bot-search-protocol.ts`):** admitir marcadores terminales puros de remasterización (`(Remastered)`, `[Remastered]`, `(2017 Remaster)`, `(2017 Remastered)`, `(Remastered 2017)`, `(Remaster)`, `- Remastered`, `- 2017 Remaster`, `- Remastered 2017`) al comparar títulos con el mismo artista y duración dentro de margen, sin relajar jamás palabras de versión (`live`, `remix`, `rmx`, `cover`, `acoustic`, `instrumental`, `karaoke`, `demo`, `edit`, `mix`, `sped up`, `slowed`) ni el ordenamiento que prioriza coincidencias literales exactas.
  2. **Salud del bot (`src/library/bot-health.ts`):** retirar `outcome === 'metadata-rejected'` de los fallos que activan el enfriamiento de 5 minutos (`RETRY_AFTER_MS`), manteniendo el enfriamiento solo para fallos reales de transporte/bot (`timeout`, `unsupported`, `identity-changed`, `limit`, `isBotSearchLimitError`).
  3. **Regla permanente en `AGENTS.md`:** exigir prueba real en vivo contra Cloudflare con `.local/tmp/live-browser/profile` y Telegram real antes de cerrar cualquier entrega de bots, descargas, playlists o reproducción.
- **Restricciones:** USD 0; no modificar servicios ajenos; las 16 pruebas físicas de iPhone (`A1–E1` en `docs/guides/IPHONE-ACEPTACION.md`) siguen **PENDIENTES / NO EJECUTADAS**.

## Matriz ODD de verificación

| Caso | Nivel | Qué verifica | Estado |
| :--- | :--- | :--- | :--- |
| `T53-U1` | Unitaria | `recording-title.ts`, `expected-audio-metadata.ts`, `bot-search-protocol.ts`: `"Let Down"` acepta `"Let Down (Remastered)"`, `"(2017 Remaster)"`, `"- Remastered 2017"` (y viceversa) con artista y duración compatibles incluso con `album: null`; sigue rechazando `(Live)`, `(Remix)`, `(Acoustic)`, `(Cover)`, `(Demo)`, `(Instrumental)`, `(Sped Up)` y duración fuera de margen | PASS local (3 pruebas) |
| `T53-U2` | Unitaria | `bot-health.ts` y `ordered-bot-acquisition.test.ts`: múltiples `metadata-rejected` en distintas canciones NO bloquean 5 minutos al Bot 1 (sigue siendo consultado primero en la siguiente canción), mientras `timeout`/`unsupported`/`identity-changed`/`limit` siguen activando el enfriamiento de 5 min | PASS local (6 pruebas) |
| `T53-U3` | Unitaria | Candidatos del bot y tags de importación rechazan la equivalencia de remaster con duración de catálogo nula, la admiten con 299,56 s y preservan la coincidencia literal con duración nula | PASS local, Ronda 3 |
| `T53-U4` | Unitaria | La coincidencia literal tiene prioridad sobre el remaster con crédito `feat.` tanto en filas de audio de igual duración como en opciones | PASS local, Ronda 3 |
| `T53-U5` | Unitaria | Entre copias locales compatibles por metadatos se elige el único título literal. Dos copias literales mantienen la ambigüedad | PASS local, Ronda 3 |
| `T53-B1` | Navegador (Chromium + WebKit) | Batería completa (`npm run test:browser` + `npm run test:browser:run`) sin regresiones | PASS local sobre `08f4753`: 16/16 Chromium y 16/16 WebKit, batería completa |
| `T53-CF1` | Cloudflare vivo (HTTPS) | Despliegue v88 (USD 0), bindings/reglas conservados, 52/52 rutas HTTPS y Chromium escritorio/móvil sin errores | PASS: 52/52 rutas, configuración conservada y Chromium escritorio/móvil |
| `T53-LIVE1` | Cloudflare vivo + Telegram real (orquestador) | Prueba real con la playlist de prueba de Spotify comprobando que `Selfless`, `Let Down` y `All I Need` se descargan y guardan desde Bot 1 (`KDMusic_Bot`) y que Bot 1 NO queda castigado 5 min tras `Motion Picture Soundtrack` | PASS en vivo sobre `9db247152fe5ca6f`: 4/4 primeras pistas (`Selfless`, `Let Down (Remastered)`, `Motion Picture Soundtrack`, `All I Need`) descargadas y confirmadas desde Bot 1 (`KDMusic_Bot`, cero fallback a Deezer), y Bot 1 siguió primero en pista 5 (`Starting Over`) |
| `A1–E1` | iPhone físico (propietario) | 16 pruebas de `docs/guides/IPHONE-ACEPTACION.md` | PENDIENTES / NO EJECUTADAS |

La batería local de la Ronda 1 pasó con 1289 pruebas unitarias, 91 de Cloudflare y 10 de Python, sin fallos ni omisiones. Pasaron el chequeo de tipos de la aplicación y las pruebas, lint, el build web y la preparación local de 55 archivos para Cloudflare.

WebKit 27.2 pasó 16/16 grupos. Chromium 154.0.8037.57 pasó inicialmente 14/16, con tiempos de espera en `metadata-rescan` y `organization`. Ambos grupos pasaron en el reintento focal con WebKit cerrado. Cada motor sumó 240 resultados, 13 comprobaciones internas y cero errores de página. Se verificó la eliminación de perfiles temporales del runner.

## Validación local de la Ronda 3

- `npm run check` pasó con 1292/1292 unitarias, 91/91 de Cloudflare y 10/10 de Python. También pasaron el chequeo de tipos de la aplicación y lint.
- `npm run typecheck:tests` pasó tras completar `manualOverrides` en el fixture de copia local. El reintento focal con el fixture final pasó 11/11.
- `npm run build` y `git diff --check` pasaron. La primera preparación local de Cloudflare detectó cambios de Telegram sin commit. Tras el commit, `npm run build:cloudflare` pasó y preparó 55 archivos.
- Revisión independiente final: 0 bloqueantes y 0 altos; quedan diferidos dos hallazgos medios de desempate en `bot-search-protocol.ts` y `selected-song.ts`.
- `T53-LIVE1` sigue PENDIENTE para el orquestador y `A1–E1` PENDIENTES / NO EJECUTADAS.

## 2026-12-04 · Publicación de v88

Workers Free (USD 0) sirve [v88](https://pulso-web.pruebassoftware.workers.dev/releases/9db247152fe5ca6f.html), código `08f4753da0cecabbcffbd6518f14ed37c2b52d7d`, deployment `7d55a029-8fb2-4b30-9aa1-822318cb4d15`, versión `51f7a796-4eb0-4cb5-8d1d-99209ba7eac2` (92), tráfico 100 %. MCP confirmó 14 bindings y 15 reglas conservados; HTTPS verificó 52/52 rutas por bytes/SHA, latest, redirección, meta, CSP y cabeceras. Chromium público en escritorio y móvil confirmó el service worker activo y cero errores de consola o página. Manifiesto promovido: 9.893 bytes, SHA-256 `78d0064b0963ced0ff174a2369f6ca752a13a5b3d24f4cc635a237fd9ba49e0b`; recibos en `.local/test-evidence/publish-v88/`. La batería de navegador pasó 16/16 en cada motor; revisión independiente sin bloqueantes ni altos, con dos medios diferidos de desempate.

## 2026-12-04 · Prueba en vivo en Cloudflare con Telegram real (`T53-LIVE1`, orquestador)

- **Entorno:** v88 viva (`meta[name="pulso-release"] === "9db247152fe5ca6f"`), copia temporal de `.local/tmp/live-browser/profile`, playlist pública de Spotify importada en Pulso (`72 canciones`, `album: null`), cero errores de página.
- **Resultados canción por canción:**
  1. `Selfless` — The Strokes (`222,09 s`): Bot 1 (`KDMusic_Bot`) entregó `audio/mp4` (`3,60 MB`, `222,11 s`) → `confirmed`, sin consultar Deezer.
  2. `Let Down` — Radiohead (`299,56 s`): Bot 1 (`KDMusic_Bot`) entregó `audio/mp4` (`4,84 MB`, tag `Let Down (Remastered)`, `299,29 s`) → `confirmed`, sin consultar Deezer.
  3. `Motion Picture Soundtrack` — Radiohead (`200,48 s`): tras un rechazo de opción 1 en Bot 1 (`metadata-title-mismatch`), Bot 1 entregó opción 2 (`audio/mp4`, `3,25 MB`, `200,49 s`) → `confirmed`, sin consultar Deezer.
  4. `All I Need` — Radiohead (`228,75 s`): Bot 1 (`KDMusic_Bot`) entregó `audio/mp4` (`3,70 MB`, `228,75 s`) → `confirmed`, sin consultar Deezer.
  5. `Starting Over` — LSD and the Search for God (`304,24 s`): Bot 1 (`KDMusic_Bot`) siguió consultándose primero (sin enfriamiento de 5 min) y solo pasó a Bot 2 (`DeezerMusicBot`) tras agotar sus opciones incompatibles.
- **Limpieza:** perfil temporal y directorio `.local/tmp/v88-live-test/` eliminados al concluir. Las 16 pruebas físicas `A1–E1` siguen **PENDIENTES / NO EJECUTADAS** y `P0-W` permanece abierto.
