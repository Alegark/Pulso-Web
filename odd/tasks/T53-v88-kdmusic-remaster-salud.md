# T53 — v88: Aceptar sufijos puros de remaster en título y no penalizar salud del Bot 1 por rechazos de metadatos por canción

- **Estado:** Ronda 1 validada en local y navegador. Revisión independiente, publicación y aceptación real pendientes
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
| `T53-B1` | Navegador (Chromium + WebKit) | Batería completa (`npm run test:browser` + `npm run test:browser:run`) sin regresiones | PASS local (16/16 por motor tras reintento focal en Chromium) |
| `T53-CF1` | Cloudflare vivo (HTTPS) | Despliegue v88 (USD 0), bindings/reglas conservados, 52/52 rutas HTTPS y Chromium escritorio/móvil sin errores | PENDIENTE |
| `T53-LIVE1` | Cloudflare vivo + Telegram real (orquestador) | Prueba real con la playlist de prueba de Spotify comprobando que `Selfless`, `Let Down` y `All I Need` se descargan y guardan desde Bot 1 (`KDMusic_Bot`) y que Bot 1 NO queda castigado 5 min tras `Motion Picture Soundtrack` | PENDIENTE |
| `A1–E1` | iPhone físico (propietario) | 16 pruebas de `docs/guides/IPHONE-ACEPTACION.md` | PENDIENTES / NO EJECUTADAS |

La batería local pasó con 1289 pruebas unitarias, 91 de Cloudflare y 10 de Python, sin fallos ni omisiones. Pasaron el chequeo de tipos de la aplicación y las pruebas, lint, el build web y la preparación local de 55 archivos para Cloudflare.

WebKit 27.2 pasó 16/16 grupos. Chromium 154.0.8037.57 pasó inicialmente 14/16, con tiempos de espera en `metadata-rescan` y `organization`. Ambos grupos pasaron en el reintento focal con WebKit cerrado. Cada motor sumó 240 resultados, 13 comprobaciones internas y cero errores de página. Se verificó la eliminación de perfiles temporales del runner.
