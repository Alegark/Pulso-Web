# T50 — v85: Integridad de datos, almacenamiento, biblioteca, retiradas y backup (Ola 2)

- **Estado:** En progreso (Rondas 1A y 1B comprobadas localmente)
- **Rama:** `fix/v85-integridad-datos-y-backup` (base: `fix/v84-seguridad-sw-estabilidad` / `a182b88`)
- **Origen:** Evaluación completa del programa con CodeRabbit CLI `0.9.7` (`--agent --deep`, 331/331 archivos, Ola 2 — 28 hallazgos mayores de integridad de datos, almacenamiento, importaciones, biblioteca, retiradas y backup).
- **Restricciones:** USD 0; no modificar servicios ajenos; conservar invariantes W11/I1/I3/`SPEC.md`; las 16 pruebas físicas de iPhone (`A1–E1` en `docs/guides/IPHONE-ACEPTACION.md`) siguen **PENDIENTES / NO EJECUTADAS** hasta que el propietario las reporte.

## Alcance (Ola 2 / v85 — 28 hallazgos mayores)

### Bloque A — Almacenamiento, importaciones, biblioteca, descargas y portadas (14)
1. `src/imports/import-file.ts` — Reintento de un `operationId` en estado durable `publishing` devuelve `uncertain` (`recoveryRequired: true`) en lugar de `failed/not-started`.
2. `src/imports/artwork.ts` — Acotar lecturas MP4 `stsd` leyendo la tabla acotada una sola vez en lugar de hasta 50 000 lecturas separadas de `Blob`.
3. `src/storage/import-operations.ts` — Sellar el duplicado confirmado dentro de la actualización de limpieza sin dejarlo en `discarded`.
4. `src/imports/metadata-rescan.worker.ts` — Liberar el `AssetReader` si `openAssetReader` finaliza tras cancelación.
5. `src/imports/local-copy.worker.ts` — Liberar el `AssetReader` si `openAssetReader` finaliza tras cancelación.
6. `src/storage/assets.ts` — Acumular chunks de streams en un buffer de 64 KiB antes de persistir/verificar.
7. `src/storage/database.ts` — Exigir al menos una política viva al completar revalidación.
8. `src/library/selected-song.ts` — Evitar que insertar el alias distinto n.º 2 001 deshabilite todas las lecturas masivas de alias.
9. `src/library/library-download.ts` — Conservar durable el historial de candidatos fallidos hasta el reintento real de la pista.
10. `src/library/song-admission.ts` — Resolver siempre la promesa de admisión y retirar el listener de abort aunque falle la limpieza al cancelar.
11. `src/library/album-download.ts` — Liberar el coordinador de descarga de álbum (`active`/`running`) incluso si un callback lanza excepción.
12. `src/library/player-artwork-provider.ts` — Reevaluar el cooldown 429 de iTunes antes de iniciar una petición en cola.
13. `src/library/artwork-prefetch.ts` — Rechazar finalizaciones pertenecientes a un job reemplazado bajo la misma clave.
14. `src/library/artwork-prefetch.ts` — Incluir la URL de catálogo en la identidad de completado para no omitir cambios de fuente bajo la misma clave.

### Bloque B — Retirada de copias/colecciones, respaldo y paneles de gestión (14)
15. `src/library/collection-removal.ts` — Limitar la limpieza solo a copias mostradas como elegibles en la vista previa.
16. `src/library/collection-removal.ts` — Distinguir fallo de lectura de recibo de ausencia confirmada al liquidar `readCopyRemovalTarget()`.
17. `src/library/collection-removal.ts` — Aplicar límites de filas (20 000) y bytes con cursor acotado antes de retener todo con `getAll()`.
18. `src/library/local-copy-removal.ts` — No bloquear recuperación de retirada por ediciones no relacionadas (p. ej. renombrar otra playlist).
19. `src/library/local-copy-removal.ts` — Mantener reintentable la confirmación (`ack`) cuando no se puede adquirir `WRITER_LOCK`.
20. `src/library/local-copy-removal.ts` — Hacer elegibles para `ack` los recibos terminales conciliados tras inspección o continuación.
21. `src/library/local-copy-inventory.ts` — Contabilizar `v.buffer.byteLength` una vez por buffer subyacente distinto contra el límite de 8 MiB.
22. `src/library/organization-backup.ts` — Comprobar el presupuesto completo de snapshot (24 MiB) antes de publicar el plan de restauración.
23. `src/library/organization-backup.ts` — No adjuntar huella (`fingerprint`) a una pista local conservada con duración `0` sin audio.
24. `src/library/organization-backup.ts` — Aislar recibos antiguos al crear una identidad UUID sustituta de biblioteca.
25. `src/library/organization-backup.ts` — Preservar duración local conocida cuando el backup V3 tiene duración `0` y `audio: null`.
26. `src/ui/LibraryDownloadController.tsx` — Conservar el checkpoint de un trabajo pausado hasta que la eliminación en cola se escriba con éxito.
27. `src/ui/local-copy-removal-state.ts` — Permitir inspeccionar/rotar referencias pendientes posteriores cuando la primera referencia no tiene objetivo recuperable.
28. `src/ui/OrganizationPanel.tsx` — Salir de `phase === 'applying'` cuando una operación obsoleta concluye tras cambiar `canWrite`.

## Matriz ODD de verificación

| Caso | Nivel | Qué verifica | Estado |
| :--- | :--- | :--- | :--- |
| `T50-U1` | Unitaria | Importaciones y almacenamiento (puntos 1–7): reintento en `publishing`, `stsd` acotado, duplicado sellado, lectores liberados tras cancelación, buffer de 64 KiB y política viva en revalidación | PASS local · Ronda 3 · 7/7 |
| `T50-U2` | U y B focal (Chromium para persistencia de U2.13) | Biblioteca, descargas y portadas (puntos 8–14): límite de alias, historial durable de candidatos, admisión y coordinador ante excepción, cooldown iTunes 429, identidad y reemplazo de trabajos en `artwork-prefetch` | PASS local · Ronda 3 · 12/12 (11 U, 1 B) |
| `T50-U3` | B focal (Chromium) | Retirada de copias y colecciones (puntos 15–21): elegibilidad de preview, error vs ausencia de recibo, cursor acotado, recuperación ante edición ajena, retry de `ack` sin lock, `ack` de recibos conciliados, `buffer.byteLength` | PASS local · Ronda 3 · 8/8 |
| `T50-U4` | B focal (Chromium) | Respaldo y paneles de gestión (puntos 22–28): presupuesto 24 MiB, duración `0` / `fingerprint` / duración conocida, aislamiento de recibos por UUID, checkpoint preservado si falla borrado de cola, rotación de referencias pendientes y salida de `applying` en `OrganizationPanel` | PASS local · Ronda 3 · 7/7 |
| `T50-B1` | Navegador (Chromium + WebKit) | Batería completa de publicación (`npm run test:browser` + `npm run test:browser:run`) | PASS local · Ronda 3 · Chromium 16/16 y WebKit 16/16 |
| `T50-CF1` | Cloudflare vivo (HTTPS) | Despliegue v85 (USD 0), verificación de bindings/reglas, 52/52 rutas HTTPS y Chromium escritorio/móvil sin errores | PASS · 52/52 rutas, 14 bindings, 15 reglas y Chromium escritorio/móvil sin errores |
| `A1–E1` | iPhone físico (propietario) | 16 pruebas de `docs/guides/IPHONE-ACEPTACION.md` | PENDIENTES / NO EJECUTADAS |

Las 15 regresiones de Ronda 1A están en `tests/unit/v85-storage-library-integrity.test.ts`. El reemplazo de trabajos de portada se prueba por separado para catálogo y proveedor.

Las 14 regresiones originales de Ronda 1B están en `tests/unit/v85-removal-backup-panels.test.ts`. Conforme a SPEC §V.2, son casos de nivel B ejecutados por el comando `test:unit` en Chromium real con IndexedDB, Web Locks y React. Estos casos focales tienen su propia evidencia en la matriz. `T50-B1` corresponde a las matrices completas de Chromium y WebKit.

## Ronda 3

- `U1.2` verifica por separado el rechazo del MP4 inválido y el máximo de cinco llamadas a `Blob.slice`, tanto para el archivo válido como para el inválido.
- `U2.8` lee 2 001 alias existentes con cursor y verifica que crear otro alias respeta el límite de escritura. `U2.9` conserva el historial de ambos recibos al retroceder el cursor y comprueba una interrupción tras un rechazo real. El siguiente intento excluye el candidato que ya falló.
- `U2.13` comprueba el reemplazo durante la preparación de bytes y durante la transacción de portadas. Una caché nueva comprueba el estado persistido. Una portada de compilación inválida permite usar el resultado nuevo del proveedor.
- `U3.15` conserva una generación de audio sustituida después del commit de metadatos. `U3.17` exige que la vista previa rechace la fila sobredimensionada. `U3.18` recalcula el resumen con las referencias actuales y rechaza una continuación si cambian las referencias pertinentes tras la inspección. Una edición ajena permite continuar.
- `U3.20` liquida recibos terminales desde el controlador bajo la reserva y conserva el seguimiento si se deniega el lock de confirmación. `U4.27` conserva la primera referencia persistida y continúa y liquida el segundo journal real. `U4.28` exige una actualización de Biblioteca después de un commit confirmado que pierde `canWrite`.

### Batería local `T50-B1`

- `npm run check` pasó typecheck, lint, 1 269/1 269 casos de `test:unit`, 91/91 casos de `test:cloudflare` y 10/10 casos de `test:py`. Los dos runners Node registraron cero fallos y cero omisiones.
- `npm run typecheck:tests`, `npm run build`, `npm run build:cloudflare` y `npm run test:browser` pasaron. El candidato local de Cloudflare contiene 55 archivos y apunta a `/releases/7392bbceb1cadc74.html`.
- `npm run test:browser:run` pasó 16/16 casos en Chromium 154.0.8037.57 y 16/16 en WebKit 27.2. Ambos motores registraron cero errores de página y cero solicitudes externas.
- `git diff --check` pasó. `T50-CF1` sigue pendiente. Las 16 pruebas `A1–E1` siguen sin ejecutarse en el iPhone físico.

## Ronda 5

| ID | Nivel | Criterio |
|---|---|---|
| `T50-R5.1` | U | Descartar una selección con un marcador de red conserva intactos el recibo aparcado y sus candidatos. Si hay dos recibos `save` distintos, ambos se conservan en sus posiciones originales y se rechaza el descarte. |
| `T50-R5.2` | B focal (Chromium) | Con IndexedDB real, el acuse elimina el journal y se inyecta un fallo al limpiar el seguimiento. Al recrear el controlador, un fallo de lectura mantiene el bloqueo. La ausencia confirmada permite limpiar el seguimiento y desbloquear las mutaciones. |
| `T50-U2.8` | U | La lectura masiva de 2 500 alias visita y retiene solo las primeras 2 000 filas. La escritura sigue respetando el tope. |

- Los tres casos de la ronda pasaron en sus respectivos niveles. `npm run check` pasó typecheck y lint, y se detuvo en `test:unit` con 1 269/1 270 casos y cero omisiones. El único fallo fue `online player lyrics use bounded cache, preserve variants, rate limit and cancel stale work`, en el umbral de 950 ms entre peticiones. El reintento aislado de `tests/unit/player-lyrics-provider.test.ts` pasó 1/1.
- Tras detenerse la cadena se ejecutaron por separado `npm run test:cloudflare` (91/91, cero omisiones) y `npm run test:py` (10/10).
- Pasaron `npm run typecheck:tests`, `npm run build`, `npm run build:cloudflare` (55 archivos en el candidato local) y `git diff --check`. `T50-CF1` sigue PENDIENTE y las 16 pruebas de `A1–E1` siguen PENDIENTES / NO EJECUTADAS.

## Ronda 7

| ID | Nivel | Evidencia local |
|---|---|---|
| `T50-R7.1` | B focal (Chromium, IndexedDB) | Dos álbumes guardados comparten una copia mediante un alias en la fila 2 001. Con 25 000 filas ajenas, la vista previa y la confirmación leen dos claves exactas cada una. La vista previa ofrece cero copias retirables y la confirmación conserva la pertenencia a Biblioteca. Las filas coincidentes se cargan una a una y se contabilizan en el presupuesto de metadatos. |
| `T50-R7.2` | B focal (Chromium, React) | Al pulsar «Descartar selección pendiente» con dos recibos de guardado distintos, se preservan la entrada en cola y ambos recibos. En Ronda 7 el aviso comunicaba el rechazo y el control de descarte seguía disponible. La comprobación vigente del aviso está en `T50-R9.1`. |

- La ejecución focal de `v85-removal-backup-panels.test.ts` pasó 19/19 casos.
- `npm run check` pasó typecheck, lint y las suites unitaria (1 272/1 272), de Cloudflare (91/91) y de Python (10/10). Los runners Node registraron cero omisiones.
- Pasaron `npm run typecheck:tests`, `npm run build`, `npm run build:cloudflare` y `git diff --check`. La compilación aislada de Cloudflare exigió confirmar primero los cambios de código para generar el archivo de fuentes desde Git. El candidato local generó 55 archivos y apuntó a `/releases/6bdba355d0c053bd.html`.
- `T50-CF1` sigue PENDIENTE y las 16 pruebas `A1–E1` siguen PENDIENTES / NO EJECUTADAS.

## Ronda 9

| ID | Nivel (SPEC §V.2) | Criterio |
|---|---|---|
| `T50-R9.1` | B focal (Chromium, React) | «Descartar selección pendiente» detecta los recibos en conflicto antes de intentar escribir la cola. Conserva la entrada en cola, el checkpoint, ambos recibos y el aviso pendiente. |
| `T50-R9.2` | B focal (Chromium, React) | «Descartar selección pendiente» encuentra un fallo de escritura inyectado en la cola. Conserva la entrada en cola, el checkpoint con cursor 1 y el aviso pendiente. |

- La ejecución focal de `v85-removal-backup-panels.test.ts` pasó 20/20 casos, sin omisiones.
- `npm run check` pasó typecheck, lint, 1 273/1 273 casos de `test:unit`, 91/91 de Cloudflare y 10/10 de Python. Los runners Node registraron cero omisiones.
- Pasaron `npm run typecheck:tests`, `npm run build`, `npm run build:cloudflare` y `git diff --check`. El candidato local generó 55 archivos y apuntó a `/releases/a8a07bde5d442d1e.html`.
- `T50-CF1` sigue PENDIENTE y las 16 pruebas `A1–E1` siguen PENDIENTES / NO EJECUTADAS.

## 2026-12-03 · Publicación de v85

Cloudflare Workers Free (USD 0) sirve [v85](https://pulso-web.pruebassoftware.workers.dev/releases/a8a07bde5d442d1e.html), código `fbff62097c2d8257fa637161cb483a0b6b6f8c0a`, deployment `587f08dd-6622-434e-b059-dfe14a1caa07`, versión `cb969549-a297-475d-92d8-a760196a4e83` (89), tráfico 100 %. MCP confirmó 14 bindings, 15 reglas y configuración conservada. La primera verificación tras el PUT recibió 404 en el HTML canónico; una repetición de solo lectura pasó 52/52 rutas por bytes/SHA, latest, 307/200, meta, CSP, Turnstile y 401 anónimo. Chromium público en escritorio y móvil confirmó el meta, registro del service worker y cero errores de consola/página. Manifiesto promovido: 9.893 bytes, SHA-256 `a15eb9e333550c3d52bff930761a64bbfd3ddc7c74edd3c9d6780663b94bc197`; recibos en `.local/test-evidence/publish-v85/`. Las 16 pruebas físicas de iPhone siguen PENDIENTES / NO EJECUTADAS; P0-W permanece abierto.
