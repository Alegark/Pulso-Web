# T49 — v84: Seguridad SW (`CWE-863`), estabilidad iPhone/PWA y pruebas Cloudflare

- **Estado:** Ronda 3 verificada en local y navegador, con dos módulos de Chromium aprobados en repetición aislada. Revisión independiente de la ronda, Cloudflare HTTPS y aceptación física pendientes.
- **Rama:** `fix/v84-seguridad-sw-estabilidad` (base: `fix/v83-bots-kdmusic` / `972f5fc`)
- **Origen:** Evaluación completa del programa con CodeRabbit CLI `0.9.7` (`--agent --deep`, 331/331 archivos, Ola 1) + solicitud expresa del propietario de ejecutar también pruebas en Cloudflare.
- **Restricciones:** USD 0; no modificar servicios ajenos; conservar invariantes W11/I1/I3/`SPEC.md`; las 16 pruebas físicas de iPhone (`A1–E1` en `docs/guides/IPHONE-ACEPTACION.md`) siguen **PENDIENTES / NO EJECUTADAS** hasta que el propietario las reporte.

## Alcance (Ola 1 / v84)

1. **Seguridad P0 (`CWE-863`):** el SW vincula el `Client.id` real con el titular del Web Lock mediante un desafío exclusivo. La emisión comprueba el vínculo y los locks activos. El ticket conserva ambos identificadores para verificar los rangos incluso tras reiniciar el SW.
2. **Service Worker sin pantalla en blanco:**
   - `src/service-worker/sw.ts` — no fallar `install` si falla la migración de cachés legadas tras `addAll(FILES)`.
   - `src/service-worker/shell-updates.ts` — extender el timeout del shell a la lectura del cuerpo HTML (no solo cabeceras) para caer al shell en caché si el cuerpo se cuelga.
   - `src/service-worker/sw.ts` — caer a la red si `caches.open()` o `cache.match()` rechazan para un activo del shell.
3. **Reproducción y propiedad entre pestañas:**
   - `src/playback/continuous-collection.ts` — no reiniciar la reproducción si el usuario pausó durante `insertNextTracks()`.
   - `src/playback/player.ts` — usar la misma representación normalizada de URL para selección y eventos de `HTMLMediaElement`, y aislar excepciones de suscriptores en `insertQueue()`.
   - `src/playback/ownership.ts` — recomprobar disponibilidad del lock cuando ninguna pestaña titular responde a una solicitud de transferencia.
4. **Telegram:**
   - `src/telegram/session.worker.ts` — notificar error de `suspendConnection()` antes de `self.close()`.
   - `src/telegram/temporary-sdk.ts` — no borrar la autorización guardada antes de que Telegram confirme `auth.logOut`.
5. **Cuentas y multi-cuenta:**
   - `src/accounts/account-controller.ts` — limpiar la cuenta local y la caché offline cuando `p.signOut()` tiene éxito aunque falle `provider.session()`.
   - `src/main.tsx` — acotar `unverifiedImportResponses` por cuenta activa.
   - `src/accounts/library-local.ts` — validar la revisión persistida dentro de `WRITER_LOCK`.
6. **Cloudflare Worker relay:**
   - `deployment/cloudflare/relay.mjs` — medir el espaciado de peticiones a MusicBrainz desde el inicio real del `fetch` upstream, manteniendo la reserva durable frente a reinicios.

## Matriz ODD de verificación

| Caso | Nivel | Qué verifica | Estado |
| :--- | :--- | :--- | :--- |
| `T49-U1` | Unitaria | Rechazo de emisión sin vínculo, lectura con identificadores distintos, recuperación de IDB y tolerancia a fallos de caché | PASS local (2/2) |
| `T49-U2` | Unitaria | Timeout del cuerpo con fallback a caché y reconstrucción de HTML gzip con estado, tipo y CSP conservados | PASS local (2/2) |
| `T49-U3` | Unitaria | Pausa real con `Player.pause()`, reanudación rápida sin duplicados, URLs relativas, excepción de suscriptor y respuestas de transferencia ausente o tardía | PASS local (5/5) |
| `T49-U4` | Unitaria | Aviso de suspensión fallida y lease conservado en cierre remoto denegado o interrumpido. Borrado tras confirmación remota | PASS local (1/1, cuatro escenarios) |
| `T49-U5` | Unitaria | Limpieza tras `signOut`, recibo tardío de recuperación después de A→B y A→B→A, revisión protegida por `WRITER_LOCK` | PASS local (3/3) |
| `T49-S1` | Servidor / Cloudflare | Separación desde el inicio real en la instancia activa y reserva durable tras recrear el relay con un checkpoint lento | PASS local (2/2), servidor 91/91 y build Cloudflare de 55 archivos |
| `T49-B1` | Navegador (Chromium + WebKit) | Matriz general, ticket autorizado y reproducción efectiva, rechazo de otra pestaña, rangos IDB y OPFS | Chromium 14/16 en corrida completa y 2/2 en repetición aislada. WebKit 16/16 en corrida completa. Tickets 2/2 y rangos 4/4 |
| `T49-CF1` | Cloudflare vivo (HTTPS) | Verificación post-publicación: despliegue 100 %, bindings/reglas conservados vía Cloudflare MCP, 52 rutas HTTPS y Chromium escritorio/móvil sin errores | PENDIENTE |
| `A1–E1` | iPhone físico (propietario) | 16 pruebas de `docs/guides/IPHONE-ACEPTACION.md` | PENDIENTES / NO EJECUTADAS |

## Ronda 1 · 2026-12-03

- `npm run check` PASS. Typecheck y lint sin errores, 1.231/1.231 unitarias, 90/90 servidor Cloudflare y 10/10 Python. Las nueve pruebas nuevas cubren `T49-U1–U5`.
- `npm run typecheck:tests`, `npm run build` y `git diff --check` PASS.
- `T49-S1` registró inicios del upstream a 10.950 ms y 12.050 ms con un primer checkpoint de 950 ms. La separación fue de 1.100 ms y cada reserva durable se escribió antes de su fetch.
- `npm run build:cloudflare` PASS con 55 archivos candidatos tras confirmar el código en Git, requisito del archivo de fuentes de Telegram.
- La prueba sintética de Telegram verificó la conservación del lease ante un rechazo de `auth.logOut`, la limpieza tras confirmación y el aviso de cierre antes de terminar el worker tras un fallo de suspensión.
- `T49-B1` y `T49-CF1` siguen PENDIENTES. Las 16 pruebas `A1–E1` siguen PENDIENTES / NO EJECUTADAS. Ronda sin publicación, PR ni sincronización de Engram.

## Ronda 3 · 2026-12-03

- `npm run check` PASS con tipos, lint, 1.233/1.233 unitarias, 91/91 servidor y 10/10 Python. Verificación focal de la matriz unitaria final 13/13. `npm run typecheck:tests`, `npm run build`, `npm run build:cloudflare` y `git diff --check` PASS.
- `npm run test:browser` compiló la matriz general. `npm run test:browser:run` dio 14/16 en Chromium, con tiempos agotados en `metadata-rescan` y `organization`. Ambos módulos pasaron al repetirlos juntos de forma aislada (2/2). La corrida general en WebKit pasó 16/16.
- `check-v84-sw-ticket-auth.mjs` pasó en Chromium y WebKit (2/2). El titular obtuvo un ticket, leyó su rango y reprodujo el WAV sintético. Otra pestaña conocía la prueba y el identificador de lock, pero no vinculó su cliente y recibió 403 al solicitar tickets y al leer el del titular. `check-sw-media-ranges.mjs` pasó 4/4 con ambos backends y motores.
- La instancia activa de MusicBrainz separó los inicios 1.100 ms tras un checkpoint inicial de 950 ms. Una instancia recreada aplica la cota durable conservadora del plazo de despacho, con al menos 1.100 ms desde el primer inicio.
- `T49-CF1` sigue PENDIENTE. Las 16 pruebas físicas `A1–E1` siguen PENDIENTES / NO EJECUTADAS.
