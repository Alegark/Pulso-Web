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
| `T50-U1` | Unitaria | Importaciones y almacenamiento (puntos 1–7): reintento en `publishing`, `stsd` acotado, duplicado sellado, lectores liberados tras cancelación, buffer de 64 KiB y política viva en revalidación | PASS local · Ronda 1A · 7/7 |
| `T50-U2` | Unitaria | Biblioteca, descargas y portadas (puntos 8–14): límite de alias, historial durable de candidatos, admisión y coordinador ante excepción, cooldown iTunes 429, identidad y reemplazo de trabajos en `artwork-prefetch` | PASS local · Ronda 1A · 8/8 |
| `T50-U3` | Unitaria | Retirada de copias y colecciones (puntos 15–21): elegibilidad de preview, error vs ausencia de recibo, cursor acotado, recuperación ante edición ajena, retry de `ack` sin lock, `ack` de recibos conciliados, `buffer.byteLength` | PASS local · Ronda 1B · 7/7 |
| `T50-U4` | Unitaria | Respaldo y paneles de gestión (puntos 22–28): presupuesto 24 MiB, duración `0` / `fingerprint` / duración conocida, aislamiento de recibos por UUID, checkpoint preservado si falla borrado de cola, rotación de referencias pendientes y salida de `applying` en `OrganizationPanel` | PASS local · Ronda 1B · 7/7 |
| `T50-B1` | Navegador (Chromium + WebKit) | Batería completa de publicación (`npm run test:browser` + `npm run test:browser:run`) | PENDIENTE |
| `T50-CF1` | Cloudflare vivo (HTTPS) | Despliegue v85 (USD 0), verificación de bindings/reglas, 52/52 rutas HTTPS y Chromium escritorio/móvil sin errores | PENDIENTE |
| `A1–E1` | iPhone físico (propietario) | 16 pruebas de `docs/guides/IPHONE-ACEPTACION.md` | PENDIENTES / NO EJECUTADAS |

Las 15 regresiones de Ronda 1A están en `tests/unit/v85-storage-library-integrity.test.ts`. El reemplazo de trabajos de portada se prueba por separado para catálogo y proveedor.

Las 14 regresiones de Ronda 1B están en `tests/unit/v85-removal-backup-panels.test.ts`. El runner unitario ejecuta estos casos focales en Chromium local sobre IndexedDB, Web Locks y React, con almacenamiento aislado por caso y fallos inyectados en las operaciones correspondientes.
