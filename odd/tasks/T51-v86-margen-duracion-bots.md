# T51 — v86: Margen unificado de duración en bots e importación (±15 s)

- **Estado:** Publicada y verificada en Cloudflare; aceptación física pendiente.
- **Rama:** `fix/v86-margen-duracion-bots` (base: `fix/v85-integridad-datos-y-backup` / `1844730`)
- **Problema reportado por el propietario:** El Bot 1 (`KDMusic_Bot`) entrega canciones válidas pero Pulso las rechaza indicando incompatibilidad por duración.
- **Causa raíz:**
  1. `BOT_SEARCH_DURATION_TOLERANCE_SECONDS` en `src/telegram/bot-search-protocol.ts` y `expectedAudioDurationMismatch` en `src/imports/expected-audio-metadata.ts` exigían **±5 s** (y **±1 s** para alias `(Album Version)`).
  2. `botOptionDurationMismatch` en `src/telegram/bot-search-protocol.ts` admitía botones de menú con **±7 s**, creando además una contradicción interna: botones con 6–7 s de diferencia se pulsaban y luego el audio recibido era rechazado por el límite de ±5 s.
  3. Entre catálogos (iTunes/MusicBrainz/Spotify) y archivos entregados por bots de Telegram es habitual una diferencia de 6–15 s por silencios, fade-out, redondeo VBR o máster de álbum vs sencillo.
- **Solución:** Compartir la tolerancia proporcional entre el menú, el audio del bot, el importador y la búsqueda de copias locales. El margen normal es del 20 % redondeado hacia abajo, con mínimo de 5 s y máximo de 15 s a partir de 75 s. El alias `(Album Version)` usa un 10 %, con mínimo de 1 s y máximo de 5 s a partir de 50 s. Se conservan las comprobaciones de título, artista y palabras de versión. En el ordenamiento, una duración compatible conocida precede a la inspección de una duración desconocida. La coincidencia literal tiene preferencia sobre el crédito equivalente a igual duración.
- **Restricciones:** USD 0; no modificar servicios ajenos; las 16 pruebas físicas de iPhone (`A1–E1` en `docs/guides/IPHONE-ACEPTACION.md`) siguen **PENDIENTES / NO EJECUTADAS**.

## Matriz ODD de verificación

| Caso | Nivel | Qué verifica | Estado |
| :--- | :--- | :--- | :--- |
| `T51-U1` | Unitaria | `bot-search-protocol.ts`: opciones de menú (`botOptionDurationMismatch`), filas de audio (`matchingSongRows`) y diagnóstico (`botAudioMismatchFields`) admiten ±15 s (±5 s en `(Album Version)`), rechazan >15 s (p. ej. previews de 30 s) y siguen priorizando la duración más cercana | PASS |
| `T51-U2` | Unitaria | `expected-audio-metadata.ts` y `recording-title.ts`: `expectedAudioDurationMismatch` y `recordingTitlesEquivalent` admiten ±15 s normal y ±5 s en `(Album Version)`, rechazando >15 s / >5 s y manteniendo estrictos título, artista y versión | PASS |
| `T51-U3` | Unitaria | Para 45 s se rechaza el preview de 30 s en menú, selección, diagnóstico y validación de duración WAV. A partir de 75 s se admite una diferencia de 15 s | PASS |
| `T51-U4` | Unitaria | El driver admite un alias con `feat.` a 105 s para un objetivo de 100 s. El DTO y el worker de importación conservan `recordingTitle` y la validación rechaza 111 s medidos en WAV | PASS |
| `T51-U5` | Unitaria | Una fila conocida a +11 s supera a la fila de 0 s. El crédito equivalente a +0 s supera a la literal a +11 s. A igual duración gana la literal | PASS |
| `T51-U6` | Unitaria | El resolvedor encuentra desde otro catálogo una copia local compatible a +11 s y descarta una a +16 s | PASS |
| `T51-B1` | Navegador (Chromium + WebKit) | Batería completa (`npm run test:browser` + `npm run test:browser:run`) sin regresiones | PASS sobre `5e6cbbe` |
| `T51-CF1` | Cloudflare vivo (HTTPS) | Despliegue v86 (USD 0), bindings/reglas conservados, 52/52 rutas HTTPS y Chromium escritorio/móvil sin errores | PASS |
| `A1–E1` | iPhone físico (propietario) | 16 pruebas de `docs/guides/IPHONE-ACEPTACION.md` | PENDIENTES / NO EJECUTADAS |

## Evidencia de la Ronda 1 · 2026-12-04

- `T51-U1` y `T51-U2`: 41/41 pruebas focales. Verificados ambos signos de los límites de 15 s y 5 s, el rechazo a partir de 16 s o 6 s respectivamente, el ejemplo de 30 s frente a 100 s y la prioridad de +1 s sobre +12 s en filas de audio. El puntaje de una coincidencia por colaboradores a 15 s es 1300 antes del ajuste de correlación.
- `npm run check`: tipos y lint PASS, 1274/1274 unitarias, 91/91 de Cloudflare y 10/10 Python. La primera ejecución del relay obtuvo 7 de 8 transportes en vuelo en una prueba con timeout de 15 ms. El reintento completo pasó tras finalizar ambos navegadores.
- `npm run typecheck:tests`, `npm run build`, `npm run build:cloudflare` y `git diff --check`: PASS. La preparación local de Cloudflare produjo 55 archivos tras guardar los cambios de Telegram en Git.
- `T51-B1`: `npm run test:browser` compiló la matriz. `npm run test:browser:run` pasó 16/16 grupos en Chromium 154.0.8037.57 y 16/16 en WebKit 27.2, con 0 errores de página en ambos. Cada motor informó 240 resultados y 13 comprobaciones internas. El WebKit de escritorio corrió en loopback y eliminó sus perfiles temporales.
- La prueba de integración de álbum con SDK sintético usa 61 s frente a 45 s para conservar el caso de rechazo. Se verificó su sintaxis. Su runner independiente quedó sin ejecutar porque invoca el helper de memoria.
- Limpieza local: retirados `dist/`, `.local/cloudflare-setup/` y los dos destinos `.local/tmp/t51-*`. Espacio libre en `/data` en bytes: 7512141824 al inicio, 7477215232 antes de limpiar y 7530201088 después; 52985856 recuperados. Se conserva este resumen en ODD.

## Evidencia de la Ronda 3 · 2026-12-04

- 62/62 pruebas focales de protocolo, driver, importación y copias locales. En el primer `npm run check`, 1277/1278 unitarias pasaron. La prueba del indicador de copia aún esperaba el rechazo a +6 s. Se movió su caso de rechazo a +16 s y su suite pasó 3/3.
- `npm run check` final PASS. Tipos y lint correctos, 1278/1278 unitarias, 91/91 de Cloudflare y 10/10 de Python.
- `npm run typecheck:tests`, `npm run build`, `npm run build:cloudflare` y `git diff --check` PASS. El candidato local `/releases/5cc3c46021a4c6e3.html` incluyó 55 archivos.
- Navegadores de la Ronda 3 NO EJECUTADOS. `T51-CF1` PENDIENTE y `A1–E1` PENDIENTES / NO EJECUTADAS. Sin publicación ni sincronización de memoria en esta ronda.
- Se retiraron `dist/`, `.local/cloudflare-setup/` y los dos destinos `.local/tmp/t51-*`. Espacio libre en `/data` en bytes de 7519899648 al inicio, 7495573504 antes de limpiar y 7543320576 después, con 47747072 recuperados. Este registro conserva la evidencia de la ronda.

## Publicación v86 · 2026-12-04

- `T51-B1` PASS sobre `5e6cbbefc09ae8bce48c6afbf4a6b99b0286c072`: Chromium 154.0.8037.57 y WebKit 27.2, 16/16 grupos en cada motor.
- Revisión independiente: 0 bloqueantes y 0 altos; se difieren 3 hallazgos medios relativos a desempate y copias múltiples.
- `T51-CF1` PASS: [v86](https://pulso-web.pruebassoftware.workers.dev/releases/5cc3c46021a4c6e3.html), deployment `689ef2fa-bb5e-4d8e-baae-540037b36bba`, versión `f7e3675a-79d4-4bc2-84c0-c42a40f6ac8d` (90), tráfico 100 %, 14 bindings y 15 reglas conservados; 52/52 rutas HTTPS, CSP y cabeceras comprobados. Chromium de escritorio y móvil registró el service worker activo sin errores de consola o página.
- Manifiesto promovido: 9.893 bytes, SHA-256 `ce1b0034e2249d1995d61db041ef6cfe1181b7f8c6ca6010d6aa1c68fdf552e3`. Recibos: `.local/test-evidence/publish-v86/`. `A1–E1` siguen PENDIENTES / NO EJECUTADAS; P0-W permanece abierto.
