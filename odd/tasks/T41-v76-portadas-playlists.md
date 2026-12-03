# T41 · v76 · Portadas de playlists y favoritos sin álbum

En v75 (base `feed226`), la cola descarta las identidades JSON por pista y omite las búsquedas sin álbum o duración. Las importaciones de YouTube empiezan sin ambos datos y la restauración no conserva el álbum ID3. La prioridad se limita a las seis listas de Inicio.

## Requisitos

- **R1.** La precarga comparte con el visor la identidad por pista. Las claves JSON de pistas sueltas se programan como trabajos independientes. Las pistas reclamadas por una tarjeta comparten su portada como alias.
- **R2.** Sin elección exacta y con artista, se busca por título y artista, con álbum y duración opcionales.
- **R3.** Se valida el crédito de pista, se descartan recopilatorios en búsquedas sin álbum cuando hay varias colecciones candidatas y se preservan la tolerancia de ±5 s y el rechazo de resultados truncados. Sin álbum se prefiere la edición más antigua y, en empate, el menor ID. Sin duración se exige que las ediciones candidatas coincidan con la duración elegida dentro de ±5 s. Las consultas por identidad y las consultas con álbum conservan sus reglas.
- **R4.** Se priorizan las primeras cuatro pistas únicas de cada playlist y las filas visibles del detalle.
- **R5.** T26 conserva solo los fallos definitivos del proveedor durante siete días por cuenta y con la firma de la consulta. Se conservan hasta 5.000 entradas recientes aunque la cola sea parcial o se vacíe. Las actualizaciones sin cambios no escriben.
- **R6.** Tras una descarga, la nueva identidad libera la protección de la anterior. La portada local evita la red. Sin portada local se consulta con duración.

## Invariantes

- **I1.** Cero escrituras de precarga en `pulso-web-local-v1` y Spotify excluido.
- **I2.** Metadatos cada 3,1 s como mínimo, hasta dos imágenes, pausa de 60 s ante 429/503 y un intento más tres reintentos. Límites y protección T26 derivados de los trabajos.
- **I3.** Las tarjetas de álbum y los grupos de almacenamiento conservan su agrupación, con cero álbumes de una pista.

## Matriz

| Caso | Nivel | Evidencia |
|---|---|---|
| R1/R2 · trabajos | U | YouTube y restauración usan su propia clave; Spotify excluido y alias JSON para pistas reclamadas. Oráculos de I3. |
| R3 · proveedor | U | Duración nula, título y crédito exactos, recopilatorios, edición original y empate, truncamiento, duración cero, 429 y consulta con álbum. |
| R1/R5/R6 · precarga | U | Escritura y protección por clave, vencimiento tras reapertura, cero escrituras sin cambios, transitorios y descarga con/sin portada. |
| R1–R4 · mosaico | B | Chromium/WebKit, séptima playlist, cuatro imágenes sin abrir canciones, filas T26, S2=S0/H2=H1 y recarga sin conexión. |
| I1–I3 · regresiones | U/B | Bucle, expulsión con claves JSON protegidas, R1/M2/M3 de v75, caché persistente y filas/reproductor. |
| Aceptación física | D | Pruebas del propietario en iPhone. |

## Evidencia local · Primera ronda

| Requisito | Base `feed226` | Rama v76 |
|---|---|---|
| R1/R2 | U omite las pistas de YouTube y restauración. | U construye las consultas con las identidades de fila. B guarda siete filas `provider:[…]` por motor. |
| R3 | U falla con duración nula, ediciones múltiples y crédito de recopilatorio. | U confirma título y artista, duración opcional, publicación original y desempate. B usa la edición de menor ID. |
| R4 | La cola visible usa las seis listas de Inicio y omite las claves de la séptima. | B comprueba las primeras cuatro pistas únicas y muestra las cuatro imágenes, sin interacción. |
| R5 | U no conserva el fallo fuera de la cola. | U conserva el fallo durante siete días, descarta transitorios y poda al cambiar los trabajos. |
| R6 | U no programa la pista original ni su descarga. | U cambia la identidad y la protección. Cero peticiones con portada local y una consulta con duración sin ella. |

La batería focal pasa de 22/29 a 29/29. La copia de la base incluye la extracción mecánica de `sharedArtworkKey` para que el mismo fixture pueda importar la función. Los controles de compatibilidad ya válidos en v75 conservan su contrato.

R1 pasa de 0/2 a 2/2 en Chromium y WebKit. En la base ambos motores obtienen 0 de las 7 identidades por pista esperadas. Cada motor registra 15 lookups, 10 búsquedas aproximadas y 28 imágenes, con concurrencia máxima de 1. Los dos álbumes conservan 6 y 4 pistas, S2=S0 y H2=H1. La recarga con conexión simulada como ausente conserva las cuatro imágenes y realiza cero peticiones de portada. El primer intento falló al reactivar la conexión simulada tras la recarga. Se corrigió la propiedad del fixture y se repitió la prueba completa.

La aceptación física en iPhone sigue **NO EJECUTADA**.

Expulsión pasa en ambos motores. El bucle de 300 portadas mantiene 556 lecturas por motor. B mantiene 227 lecturas en Chromium y 236 en WebKit con 120 tarjetas. La comprobación de arranque hace cero lecturas locales (M2). Al vaciar y reabrir la cola, el límite sigue en 1.000 y la siguiente escritura conserva las 901 filas (M3). Las claves protegidas incluyen `provider:[…]`. La prueba directa de IndexedDB confirma aislamiento por cuenta, poda, caducidad y cero escrituras al releer sin cambios.

La matriz de caché persistente pasa 28/28 en la repetición aislada. C03 cuenta las recargas de las 30 portadas de la playlist, que son cero en ambos motores. La primera ejecución de Chromium había contado también una imagen de la precarga de otras pistas. K05 mantiene iguales las instantáneas de `pulso-web-local-v1`.

`npm run check` pasa con 1.148 unitarias, 88 de servidor y 10 de Python. También pasan `npm run typecheck:tests`, `npm run build` y `git diff --check`. Resultados y registros en `.local/tmp/v76/`.

La matriz de filas y reproductor pasa 12/12 en la repetición aislada. A01 y A02c esperan la portada de Favoritos antes de reproducir y comprueban su reutilización y el aislamiento por cuenta. A02 mide la ausencia de peticiones desde que se simula la desconexión.

Los navegadores cerraron sus perfiles y limpiaron los bundles temporales. Se retiraron además la copia de la base y `dist/` de la validación, que ocupaban 27,5 MiB. Quedaron 5,68 GiB libres en `/data` y se conservaron los registros y recuentos de las pruebas.


## Segunda ronda

Las seis pruebas de regresión pasan de 0/6 sobre `3c82dca` a 6/6 con las correcciones. Los registros de las pruebas unitarias están en `.local/tmp/v76-r2/base.log` y `.local/tmp/v76-r2/focal-final.log`. La selección focal T41 y v75 pasa 56/56.

| Hallazgo | Nivel | Base `3c82dca` → segunda ronda |
|---|---|---|
| Medio 1 · Grabaciones distintas | U | «Intro» sin duración elegía el primer disco → devuelve `null` con 61, 140 y 95 s. Con 95 s elige el tercer disco. Cuando ambas ediciones difieren 5 s, elige la más antigua. |
| Bajo 1 · Firma de consulta | U | El miss sin duración se reutilizaba al cambiar la consulta → una consulta nueva al añadir 200 s. La consulta idéntica mantiene cero peticiones tras reabrir la precarga. |
| Bajo 2 · Miss definitivo | U | HTTP 404 guardaba un miss → cero escrituras. HTTP 200 con resultados vacíos guarda una entrada. |
| Bajo 3 · Cola vacía o parcial | U/B | La cola vacía leía y podaba entradas → conserva el miss y hace cero consultas al reabrir la cola. IndexedDB comprueba caducidad, aislamiento, conservación con lista parcial y límite de 5.000 entradas. |
| Bajo 4 · Alias de tarjeta | U/B | Dos pistas restauradas provocaban tres búsquedas y dos imágenes → una búsqueda y una imagen, con ambos alias de fila y el mismo SHA-256. Una portada de single previa se corrige desde la portada de tarjeta en caché sin consultar de nuevo. El arnés nativo verifica los SHA-256 tras reabrir T26. |
| Bajo 5 · Recopilatorio único | U | La única coincidencia de un recopilatorio daba miss → el proveedor devuelve hit. |

Las entradas antiguas de caché negativa sin firma quedan sujetas a caducidad y al límite de tamaño. Una consulta solo reutiliza entradas firmadas. El intervalo de peticiones del proveedor y los oráculos de agrupación y de Spotify se mantienen.

La repetición final de `check-v75-covers-main.mjs` pasa 2/2 y `check-artwork-eviction-main.mjs` pasa 2/2, en Chromium y WebKit. El primer intento de Chromium agotó el tiempo al esperar la navegación inicial del fixture, con cero consultas. Se conserva `R1-first-report.json`. En la repetición, cada motor hizo 15 lookups y 10 búsquedas, con concurrencia máxima de una imagen y cero solicitudes sin conexión. La prueba nativa de alias hizo una búsqueda y una imagen en cada motor.

`npm run check` pasa con 1.154 unitarias, 88 pruebas de servidor y 10 de Python. Pasan `npm run typecheck:tests`, `npm run build` y `git diff --check`. Los arneses cerraron los navegadores y retiraron sus bundles temporales. Se retiraron 11,3 MiB adicionales de la compilación y copias de trabajo, conservando los registros de verificación. Quedaron 5,70 GiB libres en `/data`. La aceptación física en iPhone sigue **NO EJECUTADA**.

## Tercera ronda

| Caso | Nivel | Base `5d4eb53` → tercera ronda |
|---|---|---|
| R1 · Tarjeta y dos alias `[` con el mismo SHA-256 | U/B | Con las tres filas de T26 accedidas por última vez hace dos horas, la base llama a `touch` tres veces → cero `touch`, cero `put`, cero transacciones `readwrite` y cero peticiones. El arnés de expulsión cuenta las transacciones reales de IndexedDB. |
| R1 · Un alias `[` con SHA-256 distinto | U | La base llama a `touch` en las tres filas y guarda el alias divergente → guarda solo ese alias con el SHA-256 de la tarjeta, con cero `touch` y cero peticiones. |

Las dos pruebas unitarias pasan de 0/2 a 2/2. La precarga compara los SHA-256 de las entradas con álbum vigente en la misma lectura de solo lectura. Cuando necesita reparar un alias, lee la imagen de la tarjeta sin actualizar su último acceso ni poblar la memoria.

**Limitación conocida de R5.** Si hay más de 5.000 misses vigentes, T26 descarta los que caducan antes. Esto puede repetir consultas. La selección de la portada sigue aplicando las mismas reglas y el descarte nunca produce portadas incorrectas.

La selección focal de T41 y v75 pasa 58/58. Pasan `npm run check` (1.156 unitarias, 88 de servidor y 10 de Python), `npm run typecheck:tests`, `npm run build` y `git diff --check`. Los registros de la ronda están en `.local/tmp/v76-r3/`. La aceptación física en iPhone sigue **NO EJECUTADA**.

## Publicación de v76

Cloudflare Workers Free (USD 0) sirve `/releases/7494f1be749fbffa.html` desde `cd5eefd`. Despliegue `34d450bc-c606-403b-ab92-ccaf3e0274fd`, versión `076fc5ab-9b72-478f-b44a-234a04b6b878` (80, 100 %).

La batería local pasó `check` (1.156/1.156 unitarias, 88/88 servidor, 10/10 Python), `typecheck:tests`, `build` y compilación de navegador. Chromium pasó 11/16 módulos y WebKit 4/16, igual que v75; los fallos coinciden caso por caso. Los timeouts WebKit de `metadata-rescan` y `blob-opfs` persistieron aislados, como en v75. Registros en `.local/tmp/v76-publish/`.

El readback MCP confirmó el módulo de 340.080 bytes, SHA-256 `1b7db4b24a78e86b1efbe37b66a8e4144cf4aabd6447f619813a9d91f9589ba8`, 14 bindings, 15 reglas `run_worker_first` y configuración preservada. HTTPS confirmó latest, 307/200 y meta, 52/52 rutas estáticas por bytes y SHA-256, CSP y Turnstile, y 401 anónimo en perfil y biblioteca. `sw.js`: 56.846 bytes, SHA-256 `98ccd3c759454cad6ac9b4be2d35b92b235d0c15c2add16b7ee5bc8247794548`. Chromium publicado en 1280×800 y 390×844 verificó meta v76 y cero errores de consola o página. La primera lectura HTTPS tras el PUT devolvió v75; la repetición de lectura verificó v76 sin otro PUT.

Manifiesto promovido `.local/test-evidence/publish-v76/site-manifest.json`: 9.901 bytes, SHA-256 `e5e55276213e6b04256eb8785d4f5e63c03e279acb806d882ba632bdfd8a0e68`; recibos en el mismo directorio. Prueba autenticada de portadas en Cloudflare: la ejecuta el orquestador. Las 16 pruebas físicas en iPhone siguen **NO EJECUTADAS**.

## 2026-12-01 · Prueba autenticada en Cloudflare (orquestador)

Se probó la v76 publicada, en `/releases/7494f1be749fbffa.html`. La raíz sirve el meta `7494f1be749fbffa`. La prueba usó Chromium con una copia temporal del perfil de prueba autenticado (`/api/account-library` 200). En esa copia se borró `pulso-web-cache-v1` antes de empezar.

**Comparación de la batería.** No aparece ningún caso fallido nuevo frente a v75 en ninguno de los dos motores. El orquestador comparó los nombres de los casos uno por uno.

**Resultado.**
- **Portadas sin abrir canciones:** las 3 tarjetas (Favoritos, 1 playlist y 1 álbum de 9 pistas) muestran portada.
- **T26:** se repobló en 20 s con 2 entradas, 1 de ellas de proveedor (38.614 bytes). Hubo 1 lookup y 2 imágenes.
- **Tarjetas:** 3 al inicio, 3 al final y 3 sin conexión. Hay 1 álbum y 0 álbumes de una sola canción.
- **Sin conexión:** las portadas siguen visibles y no hay ninguna petición.
- **Consola:** aparecen un 404 aislado, como en v75, y los `ERR_INTERNET_DISCONNECTED` esperados en la fase sin conexión.

**Limitación.** La biblioteca de la cuenta de prueba no tiene pistas sin álbum, así que hay 0 filas `provider:[`. La parte nueva de v76 (mosaicos de playlists con pistas sin álbum) queda cubierta solo por las pruebas locales en Chromium y WebKit. Su aceptación real es la del propietario en iPhone: playlists importadas de YouTube y restauradas. Sigue **NO EJECUTADA**.

Se eliminaron la copia del perfil y las capturas. Los recuentos se guardan en `.local/tmp/v76-live-1029/result.json`.
