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
