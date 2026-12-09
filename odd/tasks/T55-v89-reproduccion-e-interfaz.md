# T55 — v89-B: reproducción de colecciones, aleatorio, avisos visibles y detalles de interfaz

- **Estado:** implementada en rama; no publicada. Aceptación física en iPhone **NO EJECUTADA**.
- **Rama:** `fix/v89-reproduccion-ui` (base: `711e9fe`, v88 publicada).
- **Problema (auditoría, verificada contra el código de `711e9fe`):**
  1. En una playlist con canciones sin descargar, `planInitialCollectionQueue` corta la cola en la primera canción ausente y `collectionQueueMatches` exigía que la cola coincidiera entera con la colección. La app no reconocía que la playlist sonaba: el botón no pasaba a Pausa, Aleatorio quedaba desactivado y pulsar Reproducir reiniciaba la playlist.
  2. El botón «Aleatorio» del álbum siempre empezaba por la pista 1 y el de la playlist solo activaba el modo.
  3. Los avisos generales y el estado del reproductor existían solo para lectores de pantalla: el usuario no veía «Toca Reproducir para continuar» ni los fallos al preparar una cola, que además pausan la música.
  4. Textos, plurales, etiquetas y detalles de interfaz obsoletos o técnicos.

## Requisitos

- **B1.** Una colección «está sonando» cuando su contexto de reproducción posee la cola y la canción actual es suya. El botón alterna Pausa/Reanudar sin reiniciar; Aleatorio está activo si hay al menos una canción disponible. No cambia el avance continuo ni las descargas en cola.
- **B2.** En álbum y playlist, si la colección no suena, Aleatorio empieza en modo aleatorio desde una canción disponible al azar y encola todas las disponibles; si ya suena, alterna el modo sin cortar la canción actual.
- **B3.** Aviso visible, discreto y temporal (se cierra solo a los 8 s o al tocarlo, sobre el reproductor sin taparlo) reutilizando `ErrorBubble`. Solo para errores que detienen la reproducción o la preparación de una cola o canción, y para «Toca Reproducir para continuar». Ningún mensaje informativo ni nada encima del reproductor al entrar. Las regiones `role="status"` se conservan.
- **B4.** Plurales («1 canción»); textos técnicos u obsoletos en lenguaje llano; panel «Otras fuentes de Telegram» oculto; «esta app» en modo instalado; estado vacío con filtro; confirmación al vaciar la cola; etiquetas naturales del minirreproductor y artista en `aria-label` de filas; atajos de «Explora tu música»; sin menú de imagen del sistema en iOS (`-webkit-touch-callout`, `user-select`).

## Invariantes

- No se cambia la lógica de descargas, bots, sincronización, service worker ni temas. El controlador de avance continuo (`createContinuousCollectionController`) no se modifica.
- Preferencias del propietario: nada informativo sobre el reproductor al entrar; sin barra «Preparando canción…» en las filas; interfaz mínima.
- USD 0; sin Telegram real; sin publicar.

## Matriz de pruebas (base `711e9fe` → head)

| Caso | Nivel | Qué verifica | Base → head |
| :--- | :--- | :--- | :--- |
| `T55-U1` | Unitaria `collection-playing-v89.test.ts` | `isCollectionCurrent` reconoce la colección con una canción ausente; rechaza otra cola, otra colección o canción ajena | FAIL (el módulo no existe) → PASS |
| `T55-U2` | Unitaria `collection-playing-v89.test.ts` | `chooseShuffleStart` con aleatoriedad simulada: empieza donde toca; con `random=0` la 1.ª | FAIL → PASS |
| `T55-U3` | Unitaria `playback-notice-v89.test.tsx` | Fallo de cola y «Toca Reproducir…» visibles; «Cola lista y pausada» y estados de arranque nunca visibles | FAIL → PASS |
| `T55-U4` | Unitaria `ui-wording-v89.test.tsx` | Plurales, «esta app» en modo instalado, etiquetas del minirreproductor, panel de fuentes ausente, mensaje de filtro | FAIL → PASS |
| `T55-B1` | Navegador Chromium + WebKit, `playlist-detail-cases.mjs` | Playlist de 4 con la 3.ª sin descargar: Reproducir → Pausa; Pausa → Reanudar en la misma canción y posición; Aleatorio habilitado y alterna sin cortar | FAIL → PASS en ambos motores |
| `T55-B2` | Navegador Chromium + WebKit, `playlist-detail-cases.mjs` | Aleatorio con la colección parada empieza en la canción al azar elegida (aleatoriedad fijada) y en modo aleatorio | FAIL → PASS en ambos motores |
| `T55-B4` | Navegador Chromium + WebKit, `playlist-detail-cases.mjs` | Etiquetas «Pausar/Reproducir/Abrir reproductor/Ampliar reproductor», artista en «Escuchar …», atajo de «Explora tu música» con foco, sin menú de sistema en filas | FAIL → PASS en ambos motores |
| `A1–E1` | iPhone físico (propietario) | 16 pruebas de `docs/guides/IPHONE-ACEPTACION.md` | **NO EJECUTADAS** |

Notas de método: las pruebas de navegador se ejecutaron con `check-interface-main.mjs` (`INTERFACE_GO=1`, `PLAYLIST_ONLY=1`, `PLAYLIST_DETAIL=1`) sobre instantáneas congeladas de `711e9fe` (base) y del árbol de trabajo (head), con las mismas pruebas.
