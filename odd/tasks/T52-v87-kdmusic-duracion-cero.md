# T52 — v87: Permitir inspección de duración real cuando Telegram devuelve `duration: 0` en playlists sin álbum (`KDMusic_Bot`)

- **Estado:** Validada y publicada en v87. Aceptación física pendiente.
- **Rama:** `fix/v87-kdmusic-duracion-cero-playlists` (base: `fix/v86-margen-duracion-bots` / `b7f3a84`)
- **Problema reportado con capturas reales del iPhone:** Al descargar una playlist importada de Spotify (`❤️ 🚯`, p. ej. *Nude — Radiohead*), el Bot 1 (`KDMusic_Bot`) entrega el audio exacto del estudio (*In Rainbows*) pero Pulso lo rechaza en las 3 opciones con `La opción no coincide (duración) · probando otra…` y termina recurriendo a `DeezerMusicBot`.
- **Causa raíz exacta:**
  1. Todas las pistas importadas de playlists de Spotify tienen `album: null` (`src/playlists/spotify-import.ts:39`).
  2. `KDMusic_Bot` entrega audios con `documentAttributeAudio.duration === 0` en Telegram (a diferencia de `DeezerMusicBot`, que sí informa la duración en el atributo de Telegram).
  3. `canCheckBotDurationFromFile` en `src/telegram/bot-search-protocol.ts:143` exigía `!!target.album?.trim()` para delegar la comprobación de duración al importador real (`import-file.ts:98`). Con `album: null`, devolvía siempre `false`, calculando `|255 - 0| = 255 > 15` y rechazando cada audio de `KDMusic_Bot` por duración antes siquiera de inspeccionar los bytes reales del archivo.
- **Solución:** En `canCheckBotDurationFromFile` (`src/telegram/bot-search-protocol.ts`), eliminar el requisito artificial de `!!target.album?.trim()` cuando `row.durationSeconds === 0` y `target.durationSeconds > 0`, exigiendo coincidencia exacta de título + artista (o crédito equivalente `collaboratorRecordingMatch` con `feat.`), mientras el importador (`import-file.ts:98`) sigue verificando siempre la duración real parseada del archivo (`expectedAudioDurationMismatch`) antes de guardar.
- **Restricciones:** USD 0; no modificar servicios ajenos; las 16 pruebas físicas de iPhone (`A1–E1` en `docs/guides/IPHONE-ACEPTACION.md`) siguen **PENDIENTES / NO EJECUTADAS**.

## Matriz ODD de verificación

| Caso | Nivel | Qué verifica | Estado |
| :--- | :--- | :--- | :--- |
| `T52-U1` | Unitaria | `bot-search-protocol.ts`: `canCheckBotDurationFromFile`, `matchingSongRows` y `botAudioMismatchFields` admiten `durationSeconds: 0` cuando `target.album === null` (playlists de Spotify) con título y artista exactos o `feat.` equivalente, siguen rechazando título/artista/versión distintos (`(Live)`, `(Album Version)` sin álbum, performer distinto), siguen priorizando una fila con duración conocida sobre `0` y mantienen `expectedAudioDurationMismatch` en el importador para rechazar archivos reales con duración fuera de margen | PASS |
| `T52-B1` | Navegador (Chromium + WebKit) | Batería completa (`npm run test:browser` + `npm run test:browser:run`) sin regresiones | PASS tras reintento focal en Chromium |
| `T52-CF1` | Cloudflare vivo (HTTPS) | Despliegue v87 (USD 0), bindings/reglas conservados, 52/52 rutas HTTPS y Chromium escritorio/móvil sin errores | PASS |
| `A1–E1` | iPhone físico (propietario) | 16 pruebas de `docs/guides/IPHONE-ACEPTACION.md` | PENDIENTES / NO EJECUTADAS |

## Evidencia de la Ronda 1 · 2026-12-04

- `T52-U1` pasó 3/3 casos nuevos y 9/9 en el archivo focal. La fila de duración conocida conservó prioridad. Se confirmó en `src/main.tsx` que el DTO conserva `expected.durationSeconds` para una playlist sin álbum y en `src/imports/import-file.ts` que la comprobación de duración real precede al guardado. La prueba del DTO analizó sus propios bytes WAV y rechazó 30 s frente a 255 s mediante `expectedAudioDurationMismatch`.
- `npm run check` pasó tipos, lint, 1281/1281 unitarias, 91/91 de Cloudflare y 10/10 de Python. `npm run typecheck:tests` y `npm run build` también pasaron.
- `npm run build:cloudflare` generó 55 archivos para el candidato local `/releases/692d06bd11cf5b63.html` tras confirmar las fuentes en Git. El primer intento se detuvo en la comprobación de procedencia que exige ese commit.
- `npm run test:browser` compiló la matriz. WebKit 27.2 pasó 16/16 grupos. Chromium 154.0.8037.57 pasó 14/16 inicialmente, con tiempo de espera en `metadata-rescan` y `organization`. El reintento focal de esos dos grupos pasó 2/2 tras finalizar WebKit. Cada motor sumó 16/16 grupos, 240 resultados, 13 comprobaciones internas y 0 errores de página. Se verificó la eliminación de los perfiles temporales del runner.
- `git diff --check` pasó. Se eliminaron `dist/`, `.local/cloudflare-setup/` y los dos destinos `.local/tmp/t52-*`. Espacio libre en `/data` en bytes: 7503290368 al inicio, 7474929664 antes de limpiar y 7526752256 después, con 51822592 recuperados. Este registro conserva el resumen de validación.

## Publicación y verificación T52-CF1 · 2026-12-04

Workers Free (USD 0) sirve [v87](https://pulso-web.pruebassoftware.workers.dev/releases/692d06bd11cf5b63.html), código `ed73c77b96b9fc25a61ae622ff70fe7a9eaf0b4e`, deployment `e48675b3-b4c2-4836-ac35-2f4ad8c8d5a6`, versión `9e491fc3-3ebf-47ca-8c0a-928fdbafe0f0` (91), tráfico 100 %. MCP confirmó los 14 bindings y 15 reglas conservados. HTTPS verificó 52/52 rutas por bytes/SHA, latest, redirección 307/200, meta, CSP y cabeceras; Chromium público en escritorio y móvil confirmó el service worker activo y cero errores de consola o página. Manifiesto promovido: 9.893 bytes, SHA-256 `179c6e8e7a7063639b54d8b19e1167482da63c2424b8ba39191f33edd99d2790`; recibos en `.local/test-evidence/publish-v87/`. La revisión independiente concluyó seguro publicar, sin hallazgos. Las 16 pruebas físicas A1–E1 siguen PENDIENTES / NO EJECUTADAS y P0-W permanece abierto.
