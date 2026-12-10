# T59 — v92-D: escuchar lo descargado sin conexión tras más de 7 días y no duplicar playlists de Spotify

- **Estado:** implementado en local; sin publicar. Aceptación física en iPhone (D4 sin conexión de `docs/guides/IPHONE-ACEPTACION.md`): **NO EJECUTADA**.
- **Rama:** `fix/v92-sin-conexion-y-duplicados` (base `2b16cb1`, v91 sin publicar).
- **Alcance:** cuenta (`src/accounts/*`), `AccountAccess`, importación de Spotify. No toca `LibraryDownloadController`, `DownloadDock`, `TelegramPanel` ni el prefetcher de Spotify (v90-A).

## Problema

1. La pista de cuenta recordada caduca a `min(expiresAt, ahora + 7 días)`. `offlineSession` solo actúa con `navigator.onLine===false`, poco fiable en iOS. Si la red falla pasados 7 días, la cuenta queda `unavailable` sin usuario, `main.tsx` muestra el inicio de sesión y `accountAvailable()` bloquea la biblioteca aunque las canciones estén descargadas.
2. Importar dos veces la misma playlist de Spotify crea otra: solo se reutiliza si nombre, longitud y pistas coinciden exactamente, y no se guarda de qué playlist viene. Reimportar una lista cambiada, o desde otro dispositivo (los alias son locales), duplica.

## Requisitos

| Id | Requisito |
| :--- | :--- |
| D1 | Estado de cuenta `local`: sin sesión válida (servidor sin respuesta o respondiendo «sin sesión») y con registro `local-owner` de la cuenta activa en IndexedDB (`ACTIVE_LIBRARY_ACCOUNT`), la biblioteca, la cola, lo descargado y las portadas en caché siguen disponibles. Sincronización, Telegram, importaciones y descargas quedan bloqueados con un único aviso «Inicia sesión para sincronizar y descargar» (bajo la cabecera, nunca sobre el reproductor). Al volver la red se reintenta la sesión: válida → `signed-in`; «sin sesión» → sigue `local` y «Iniciar sesión» abre el acceso sin borrar lo local. |
| D2 | El origen se guarda como `['spotify-playlist',1,cuenta,id]` en `settings`. Si falta, se detecta por contenido (≥ 90 % de las pistas de origen en una misma playlist local). La importación devuelve `existing` sin escribir. La interfaz ofrece «Abrir», «Actualizar» (conserva los ids de entrada, como YouTube) o «Importar copia» (única vía de crear una segunda lista). |

## Invariantes de seguridad

- `local-owner` (`localStorage`, `pulso-account:local-owner:v1`) guarda solo `{version,id,name}`: sin correo, sin token, sin sesión. No es autoridad para ninguna petición.
- El modo `local` solo muestra datos ya guardados en este perfil del navegador y exige que la cuenta sea la activa en IndexedDB.
- El servidor sigue exigiendo la cookie de sesión para todo lo demás (`confirmed` es `false` en `local`; la sincronización no arranca).
- Revocar la sesión desde otro dispositivo **no** borra lo local ni el registro `local-owner`: este dispositivo sigue en modo `local` hasta que se cierre sesión aquí.
- Cerrar sesión en este dispositivo (también sin red, en modo `local`) **sí** borra `local-owner`: sin sesión y sin registro no hay acceso local. Las canciones y la biblioteca en disco no se mueven ni se borran (comportamiento previo de `AccountAccess`). Confirmar otra cuenta sustituye al propietario; una cuenta distinta de la activa en IndexedDB nunca entra en `local`.
- El borrado de `local-owner` usa un aviso propio (cierre de sesión explícito), no `confirmed(null)`, que ocurre también con «sin sesión» del servidor.

## Matriz base `2b16cb1` → head

| Req. | Prueba | Nivel | Base | Head |
| :--- | :--- | :--- | :--- | :--- |
| D1 | `tests/unit/account-local-mode.test.ts`: +8 días y sin red → `local` (no `unavailable`); sin correo en `local-owner`; «sin sesión» con red → `local` y vuelve a `signed-in`; una caída posterior no degrada `local`; cerrar sesión borra el registro y otra cuenta no lo hereda | U | FALLA (no existe `localOwnerRecord`) | PASA |
| D1 | `tests/integration/check-v92-offline-expired.mjs` (Chromium y WebKit): perfil con pista vencida (reloj +8 días) y sin red → biblioteca visible, canción descargada suena, sin pantalla de inicio de sesión, aviso único, Telegram, importar y sincronizar bloqueados; con red y «sin sesión» → sigue `local`; sesión de vuelta → sin aviso | B | FALLA (sin `local-owner`) | PASA |
| D2 | `tests/unit/spotify-import.test.ts`: una pista más → `existing` sin escrituras; sin alias (otro dispositivo) → `existing`; lista distinta → nueva y origen guardado; Actualizar conserva ids de entrada y añade la nueva; Copia crea segunda lista sin robar el origen | U | FALLA (5 casos) | PASA |
| Regresión | `check-v82-local-first-sync`, `check-v81-library-sync-startup`, `check-v77-account-and-artwork` (Chromium y WebKit); `npm run check`, `typecheck:tests`, `build` | U/B | PASA | PASA |

## Limitaciones

- YouTube conserva su vínculo solo en `settings` locales (sin detección por contenido desde otro dispositivo): fuera del alcance pedido.
- El hueco de Buscar queda vacío en modo `local` (la búsqueda vive en el panel de Telegram, bloqueado).
- Aceptación física en iPhone: NO EJECUTADA.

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
