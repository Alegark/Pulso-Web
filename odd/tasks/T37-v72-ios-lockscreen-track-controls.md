# T37 · Estabilidad de controles de pista en pantalla bloqueada de iOS (v72)

Estado: **EN CURSO**. Implementación y validación de navegador local. Aceptación física en iPhone, D1/D2/D3: **PENDIENTE / NO EJECUTADA**; solo puede reportarla el propietario.

## Origen y diagnóstico

El propietario informó el 2026-11-29 que, en ocasiones, los botones de pista `⏮/⏭` de la pantalla bloqueada o del centro de notificaciones aparecen como saltos de ±15 s aunque exista cola. No confirmó si el teléfono ya había recargado v71 o aún ejecutaba v70. La observación se transcribe en [T3-gate-fisico](T3-gate-fisico.md#observacion-fisica-adicional-del-propietario--2026-11-29--controles-15-s).

La cola y los comandos `nexttrack`/`previoustrack` siguen presentes en Pulso; la aplicación tampoco registra `seekbackward`/`seekforward`. El diagnóstico es que el fallback nativo de Safari/WebKit puede reflejar el `MPRemoteCommandCenter` cuando los comandos de pista del elemento `<audio>` no están vigentes al actualizarse la sesión. La causa interna exacta de iOS/WebKit no es observable desde la Web API y este cambio no garantiza control exclusivo sobre sus decisiones.

En v71 quedaron cinco huecos de sincronización que se atienden aquí: `setQueue` podía publicar un estado vacío entre la cola nueva y su selección; `durationchange` no publicaba cambios de duración; las reinstalaciones podían ocurrir antes de sincronizar estado/posición; una portada asíncrona podía cambiar metadata sin reinstalar handlers; y el regreso visible reinstalaba handlers solo durante reproducción. Además, el hallazgo `[Bajo]` de v71 en `src/main.tsx:192` aceptaba una respuesta 200 de prewarm como disponible, aunque solo se debe aceptar el rango 206 validado.

## Requisitos

- **U-V72-01 · Orden de Media Session:** desactivar `seekbackward` y `seekforward` antes de registrar `play`, `pause`, `nexttrack`, `previoustrack` y `seekto`. Cada operación de posición devuelve si publicó una duración válida. Metadata, `playbackState` y `setPositionState` quedan sincronizados antes de reinstalar handlers.
- **U-V72-02 · Duración observable:** `Player` recuerda la última duración positiva finita de la selección, la reinicia al invalidarla y emite `state` si un `durationchange` presenta una duración positiva nueva. Valores inválidos, repetidos y callbacks viejos no cambian la intención ni inician reproducción. Un cambio válido de duración invalida el throttle de Media Session y puede reinstalar handlers.
- **U-V72-03 · Reemplazo de selección sin estado intermedio:** al construir una cola nueva con selección, los observers no publican el estado transitorio de `setQueue`; se selecciona la ocurrencia nueva y luego se publica su estado de Media Session. Una selección guardada nula descarga primero el elemento anterior.
- **U-V72-04 · Reafirmación sin autoplay:** reinstalar handlers después de pausa, restauración visible y llegada asíncrona de portada no llama `audio.play()`. Una respuesta 200 del prewarm cancela su cuerpo, se rechaza y no se reutiliza al recibir `ended`.

## Invariantes y límites

- Se conserva un único `<audio>`, su generación, owner, cola por ocurrencia, intención, protección de fuente y orden de carga definidos en SPEC §I.player.
- Solo una duración positiva finita se publica como posición. Si todavía no está disponible, se limpia `setPositionState`; ese fallo no retiene el throttle para la posterior `loadedmetadata` o `durationchange`.
- El prewarm acepta únicamente 206 con rango acotado y longitud entera de 1 a 64 bytes. Una respuesta distinta cancela el cuerpo y devuelve `false`.
- `visibilitychange` visible, `pause` y cambios de presentación reinstalan controles, sin autoplay, audio silencioso, `loop+timeupdate`, wakelock, bucles de foco ni timers de fondo.
- Chromium y WebKit en Linux instrumentan `MediaSession` y eventos de duración; no simulan el sistema remoto de iOS ni sustituyen la aceptación física.
- D1/D2/D3 y las 16 pruebas físicas siguen **PENDIENTES / NO EJECUTADAS** hasta que el propietario registre su resultado en la página privada indicada en [IPHONE-ACEPTACION.md](../../docs/guides/IPHONE-ACEPTACION.md).

## Matriz de trazabilidad

| Requisito | Unitarias | Integración web | iPhone v72 |
|---|---|---|---|
| U-V72-01 | `tests/unit/media-session.test.ts`: retorno de posición, limpieza, errores y orden independiente de handlers | `check-v72-lockscreen-track-controls.mjs`: orden de escrituras y binds, `seekbackward`/`seekforward` nulos antes de acciones de pista | D2: **PENDIENTE / NO EJECUTADA** |
| U-V72-02 | `tests/unit/player.test.ts`: duración nueva, inválida, repetida, metadata previa, generación antigua y suspensión | `check-v72-lockscreen-track-controls.mjs`: duración guardada 0, `audio.duration` inicialmente NaN y cambio dentro del throttle | D1/D2: **PENDIENTE / NO EJECUTADA** |
| U-V72-03 | — | `check-v72-lockscreen-track-controls.mjs`: reemplazo activo sin metadata nula, playback `none` ni posición vacía intermedia | D2: **PENDIENTE / NO EJECUTADA** |
| U-V72-04 | — | `check-v72-lockscreen-track-controls.mjs`: portada asíncrona, pausa, retorno visible sin play; 200 prewarm cancelado y descartado en `ended` | D1/D2/D3: **PENDIENTE / NO EJECUTADA** |

## Validación focal local · Ronda 1

| Comprobación | Resultado observado |
|---|---|
| `npm run check` | PASS · typecheck y lint; unitarias 1108/1108, Cloudflare 88/88, Python 10/10 |
| `npm run typecheck:tests` | PASS |
| `npm run build` | PASS · build de Vite y service worker |
| `git diff --check` | PASS |
| 3 ejecuciones consecutivas `check-v72-lockscreen-track-controls.mjs` | PASS · 3/3 ejecuciones; Chromium 3/3 y WebKit 3/3 (6/6 motores). En cada una: reemplazo sin flash, posición antes de reinstalar handlers, duración nueva sin freno de throttle, portada IDB asíncrona después de `playing`, pausa/visible sin autoplay y rechazo/cancelación de prewarm 200. MediaSession y duración instrumentados en Linux; no sustituye iOS físico. |
| `check-v71-lockscreen-continuity.mjs` | PASS · Chromium 1/1 y WebKit 1/1 (2/2) |
| `check-sw-media-ranges.mjs` | PASS · IDB 1/1 y OPFS 1/1 (2/2) |
| `check-local-playback.mjs head=dist` · integrity / playlist | PASS · integrity 28/28; playlist 4/4 |
| `check-v68-continuous-and-album.mjs` | PASS · Chromium 12/12 y WebKit 12/12 (24/24) |

El harness informa que su `MediaSession` y los cambios sintéticos de duración se instrumentan en navegador Linux; esos resultados no sustituyen la aceptación D1/D2/D3 en iPhone. La aceptación D1/D2/D3 y las 16 pruebas físicas siguen **PENDIENTES / NO EJECUTADAS** hasta que el propietario las marque.
