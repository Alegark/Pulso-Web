# T41 · v76 · Portadas de playlists y favoritos sin álbum

En v75 (base `feed226`), la cola descarta las identidades JSON por pista y omite las búsquedas sin álbum o duración. Las importaciones de YouTube empiezan sin ambos datos y la restauración no conserva el álbum ID3. La prioridad se limita a las seis listas de Inicio.

## Requisitos

- **R1.** La precarga comparte con el visor la identidad por pista. Las claves JSON se pueden programar como trabajos independientes. Los alias de tarjeta siguen excluyéndolas.
- **R2.** Sin elección exacta y con artista, se busca por título y artista, con álbum y duración opcionales.
- **R3.** Se valida el crédito de pista, se descartan recopilatorios en búsquedas sin álbum y se preservan la tolerancia de ±5 s y el rechazo de resultados truncados. Sin álbum se prefiere la edición más antigua y, en empate, el menor ID. Las consultas por identidad y las consultas con álbum conservan sus reglas.
- **R4.** Se priorizan las primeras cuatro pistas únicas de cada playlist y las filas visibles del detalle.
- **R5.** T26 conserva solo los fallos definitivos del proveedor durante siete días por cuenta, limitados a los trabajos vigentes. Las actualizaciones sin cambios no escriben.
- **R6.** Tras una descarga, la nueva identidad libera la protección de la anterior. La portada local evita la red. Sin portada local se consulta con duración.

## Invariantes

- **I1.** Cero escrituras de precarga en `pulso-web-local-v1` y Spotify excluido.
- **I2.** Metadatos cada 3,1 s como mínimo, hasta dos imágenes, pausa de 60 s ante 429/503 y un intento más tres reintentos. Límites y protección T26 derivados de los trabajos.
- **I3.** Las tarjetas de álbum y los grupos de almacenamiento conservan su agrupación, con cero álbumes de una pista.

## Matriz

| Caso | Nivel | Evidencia |
|---|---|---|
| R1/R2 · trabajos | U | YouTube y restauración usan su propia clave; Spotify excluido y alias sin JSON. Oráculos de I3. |
| R3 · proveedor | U | Duración nula, título y crédito exactos, recopilatorios, edición original y empate, truncamiento, duración cero, 429 y consulta con álbum. |
| R1/R5/R6 · precarga | U | Escritura y protección por clave, vencimiento tras reapertura, cero escrituras sin cambios, transitorios y descarga con/sin portada. |
| R1–R4 · mosaico | B | Chromium/WebKit, séptima playlist, cuatro imágenes sin abrir canciones, filas T26, S2=S0/H2=H1 y recarga sin conexión. |
| I1–I3 · regresiones | U/B | Bucle, expulsión con claves JSON protegidas, R1/M2/M3 de v75, caché persistente y filas/reproductor. |
| Aceptación física | D | Pruebas del propietario en iPhone. |

## Evidencia local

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
