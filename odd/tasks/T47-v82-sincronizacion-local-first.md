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
| T47-U5 | Unidad | Un perfil recordado requiere una sesión en vivo y la confirmación de un perfil idéntico notifica. Cubre fallo de red, invalidación, recuperación inmediata del 401 y respeto de `Retry-After`. |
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

Las pruebas de navegador usan una cuenta de fixture, un servidor de loopback y audio sintético del repositorio. La ronda de implementación queda pendiente de revisión independiente y de la batería de publicación.

## Aceptación física en iPhone

Las 16 pruebas siguen **PENDIENTES / NO EJECUTADAS** para v82. A1, A2, B1, B2, C1, C2, C3, C4, C5, C6, C7, D1, D2, D3, D4 y E1. Los resultados que reporte el propietario se registran en [T3](T3-gate-fisico.md), según el [protocolo de aceptación](../../docs/guides/IPHONE-ACEPTACION.md).
