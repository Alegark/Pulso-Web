# T47 · v82 · Sincronización de biblioteca local-first

## Problema y causa

En el iPhone del propietario, v81 llegó a mostrar «Biblioteca sincronizada con tu cuenta.» mientras faltaban playlists y álbumes organizados. Once descargas se agrupaban en «Otras descargas». Las playlists volvían tras una espera de varios minutos o al recargar la app.

- El punto de control de IndexedDB guardaba el documento sincronizado sin la revisión del servidor. La fusión podía interpretar una respuesta sin revisión o con una revisión anterior como la eliminación de playlists y pertenencias locales.
- El arranque con un perfil recordado permitía consultar la biblioteca mientras se refrescaba la sesión. Un HTTP 401 podía dejar el primer reintento sujeto a la espera exponencial.

## Solución

IndexedDB guarda el documento base y su última revisión confirmada para cada cuenta en la misma transacción. Si existe una base sincronizada, se bloquean las respuestas sin revisión y las anteriores a la revisión guardada. Una revisión más reciente puede reflejar eliminaciones legítimas. Si coinciden las revisiones y la biblioteca local sigue igual a la base, la sincronización confirma el estado sin escribir.

Inicio lee la organización local mientras se comprueba la sesión. Las consultas de biblioteca esperan la confirmación en vivo. Confirmar la sesión permite reintentar de inmediato tras un HTTP 401. Se conservan la espera exponencial para otros fallos y el tiempo indicado por `Retry-After` para HTTP 429.

Configuración muestra el recuento local, la revisión disponible y un aviso ante respuestas vacías o regresivas, HTTP 401, HTTP 5xx o un fallo de conexión. El diagnóstico vive en memoria y muestra datos agregados.

## Matriz ODD

| Caso | Nivel | Evidencia |
| --- | --- | --- |
| T47-U1 | Unidad | Una revisión nula con base numerada o base antigua con playlists produce `unavailable`, cuenta el bloqueo y omite `save` y `apply`. |
| T47-U2 | Unidad | Una revisión 3 frente a una base 5 produce `stale-revision` sin escribir. |
| T47-U3 | Unidad | Una revisión 6 frente a una base 5 puede eliminar una playlist y transmite 6 a `apply`. |
| T47-U4 | Unidad | Con revisión y documento iguales, publica `saved` y `noop` sin escribir. |
| T47-U5 | Unidad | Un perfil recordado requiere una sesión en vivo. Tras HTTP 401, reconfirmar el mismo usuario (`true → true`) emite el evento de confirmación, conserva la deduplicación del estado y reintenta con el reloj congelado. Reconfirmar en `saved` provoca cero consultas adicionales. Cubre fallo de red, invalidación y respeto de `Retry-After`. |
| T47-B1 | Chromium y WebKit | La revisión 2 conserva dos playlists, un álbum local y una descarga agrupada por playlist. Una respuesta nula activa el aviso y mantiene los registros de organización en IndexedDB. Un reintento manual con revisión 3 incorpora la tercera playlist. |
| T47-B2 | Chromium y WebKit | Con la respuesta de sesión retenida al menos 600 ms, Inicio muestra las playlists persistidas en menos de tres segundos y la API de biblioteca recibe cero consultas prematuras. Tras confirmar, la biblioteca sincroniza de inmediato. |

## Validación focal de Ronda 1

| Comando | Resultado |
| --- | --- |
| `npm run check` | PASS · 1205/1205 unitarias, incluidas T47-U1 a U5, 89/89 de servidor y 10/10 de Python |
| `npm run typecheck:tests` | PASS |
| `npm run build` | PASS |
| `node tests/integration/check-v82-local-first-sync.mjs` | PASS · 2/2 Chromium y 2/2 WebKit |
| `node tests/integration/check-v81-library-sync-startup.mjs` | PASS · 2/2 Chromium y 2/2 WebKit |
| `node tests/integration/check-v77-account-and-artwork.mjs` | PASS · 4/4 Chromium y 4/4 WebKit, incluidos I1, I3 y el enfriamiento al volver a primer plano |
| `git diff --check` | PASS |

La comprobación de memoria previa a los cambios verificó 41/41 tareas en modo de solo lectura. T47 queda pendiente de sincronizar con Engram.

La primera ejecución de v81 coincidió con la batería local y WebKit excedió el umbral de 3 s. La repetición aislada con carga inicial inferior a 1,5 pasó en ambos motores.

Las pruebas de navegador usan una cuenta de fixture, un servidor de loopback y audio sintético del repositorio. Al cierre de Ronda 1 quedaban pendientes la revisión independiente y la batería de publicación.

## Cierre de los hallazgos de Ronda 2

- CodeRabbit, `minor`. `subscribeConfirmed` recibe la confirmación de un usuario vivo después de publicar el estado. La biblioteca usa el evento para recuperarse de un HTTP 401 con el mismo usuario. T47-U5 cubre la reconfirmación, la deduplicación del estado y el enfriamiento en `saved`.
- CodeRabbit, `major`. Falso positivo verificado. [El proveedor Neon](../../src/accounts/neon-provider.ts#L43) ya lee el perfil recordado con `initialSession: () => cache.read()`. T47-B1 y B2 pasaron en Chromium y WebKit en la ronda anterior.
- Gemini, `nit`. T47-B2 limpia `waitingForSession` dentro de la ruta, tras resolver `sessionGate` y antes de `route.fallback()`.

La lectura de Engram de Ronda 3 terminó con `KeyError` por falta del recibo de T47. Los otros 41 recibos coinciden con el SHA-256 de sus archivos. T47 queda pendiente de sincronizar.

## Batería completa de Ronda 3 · 2026-12-02

| Comando | Resultado |
| --- | --- |
| `npm run check` | PASS · tipos y lint, 1205/1205 unitarias, 89/89 de servidor y 10/10 de Python |
| `npm run typecheck:tests` | PASS |
| `npm run build` | PASS |
| `npm run test:browser` | PASS · compilación del fixture de navegador |
| `npm run test:browser:run` | PASS · Chromium 16/16 |
| `PULSO_BROWSER_ENGINE=webkit npm run test:browser:run` | PASS · WebKit 16/16 |
| `node tests/integration/check-v82-local-first-sync.mjs` | PASS · 2/2 Chromium y 2/2 WebKit |
| `node tests/integration/check-v81-library-sync-startup.mjs` | PASS · 2/2 Chromium y 2/2 WebKit |
| `node tests/integration/check-v80-original-album-artwork.mjs` | PASS · 2/2 Chromium y 2/2 WebKit |
| `node tests/integration/check-v79-download-uncertain-recovery.mjs` | PASS · 4/4 Chromium y 4/4 WebKit |
| `node tests/integration/check-v78-album-artwork-and-lockscreen.mjs` | PASS · 3/3 Chromium y 3/3 WebKit |
| `node tests/integration/check-v77-account-and-artwork.mjs` | PASS · 4/4 Chromium y 4/4 WebKit, incluidos I1, I3 y el enfriamiento |
| `git diff --check` | PASS |

`/data` tenía 7 667 175 424 bytes libres al inicio y 7 663 263 744 justo antes de limpiar. Se retiraron 16 134 144 bytes asignados en builds, logs y los temporales de las rondas 1–3. Al terminar quedaron 7 679 397 888 bytes libres. Se conservaron los informes locales de v78 y v79, de 2 138 bytes en total, con el desglose por motor.

## Aceptación física en iPhone

Las 16 pruebas siguen **PENDIENTES / NO EJECUTADAS** para v82. A1, A2, B1, B2, C1, C2, C3, C4, C5, C6, C7, D1, D2, D3, D4 y E1. Los resultados que reporte el propietario se registran en [T3](T3-gate-fisico.md), según el [protocolo de aceptación](../../docs/guides/IPHONE-ACEPTACION.md).

## 2026-12-02 · Publicación de v82

Cloudflare Workers Free (USD 0) sirve [v82](https://pulso-web.pruebassoftware.workers.dev/releases/e25ce44e910d052f.html), código `bb9385ad798d5253b6dc9b52b5b0d44d560d778d`, deployment `f3edd875-6f0d-4496-a5c0-f670c143f567`, versión `d47f1368-3a2f-4752-b570-5c4c00bbd3b5` (86), tráfico 100 %. MCP confirmó 14 bindings, 15 reglas, `observability: null` y `logpush: false`; HTTPS verificó 52 rutas, latest, 307/200, meta, CSP, Turnstile y 401 anónimo. Chromium público en escritorio y móvil confirmó el meta y cero errores de consola/página. Manifiesto promovido: 9.893 bytes, SHA-256 `47da90aec740c2022da762294833394a51fda4662f2a098fed7840e8a866fb10`; recibos en `.local/test-evidence/publish-v82/`. Revisión privada CodeRabbit completada; revisión independiente final: seguro publicar, sin hallazgos bloqueantes, altos, medios, bajos ni nits. Las 16 pruebas físicas de iPhone siguen PENDIENTES / NO EJECUTADAS; P0-W permanece abierto.
