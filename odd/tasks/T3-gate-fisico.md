# T3 · Transporte mínimo y gate físico · EN CURSO

Objetivo: AC04/AC06/AC10 preliminares; V8,V17,V19,V30. Depende del piloto T2. No avanzar a UI completa antes de resolver la frontera móvil.

Implementado: fixtures MP3 A/C y AAC-LC/M4A B, propias/sintéticas; fallback IDB por chunks con hash incremental @noble/hashes; staging con operación, relectura integral antes de commit y revisión esperada; publicación tras commit; fallo incierto preserva staging. No cleanup destructivo automático. Store limitado a fixtures, aún sin OPFS ni importación general.

SW de producción: shell versionado separado, sin skipWaiting; tickets opacos por owner y generación, namespace local, validación antes de bytes; propietario probado con Web Locks + capacidad aleatoria; ranges y HEAD. Restaura selección/posición pausada y crea tickets nuevos, sin Object URLs persistidas.

PASS Chromium 154 Linux en preview de T3: A→B→C WAV; después MP3→AAC→MP3 mediante ruta SW. Servidor 4173 apagado, reabrir `/` desde shell, restaurar B pausada y luego reproducir A→B→C. No demuestra audibilidad física. Segunda pestaña bloqueada sin takeover. PASS 9 checks HTTP: cerrado/abierto/sufijo/416/multipart 200/HEAD/ticket inválido/GET-MIME y ticket publicado. PASS 6 casos IDB reales en runner aislado por origen 4174. PASS 8 unitarias locales. Evidencia resumida en docs/evidence-*.json y DEVICE-MATRIX.md.

Fallos observados y corregidos: IDs de Web Locks no iguales a IDs de Clients SW; cursor de revocación borraba tickets recién creados; Vary: Origin del servidor preview impedía recuperar módulos offline. Véase docs/DEFECTS.md. No se modificó SPEC original.

Límites: SW forzado a terminar/reiniciar NO EJECUTADO; cierre completo del navegador NO EJECUTADO; cuota/cortes exhaustivos NO EJECUTADOS; iPhone/Safari/Chrome/Inicio NO EJECUTADOS. No descargar/importar música del propietario todavía. FixtureStore no es T6 completo.

Siguiente: origen HTTPS dedicado autorizado e intervención física con docs/IPHONE-GATE-T3.md. Continuar preflight SDK público T4 sin autenticar ni prometer gate aprobado. Objetivo P0-W ACTIVO y sin aceptación completa.

Refuerzo posterior del mismo gate: validación de manifiesto/huella antes de servir audio, clientId obligatorio y proof lock ligado al titular global. PASS 9 unitarias locales; PASS 11 casos de IDB real (incluyen 5 nuevos cortes/corrupción); cuota simulada mediante excepción de IDB, no agotamiento real del disco. PASS 5 checks de integridad/revocación y otra pestaña 403 sin bytes. Repetición A→B→C y reapertura con servidor apagado PASS Chromium tras los cambios. Evidencia evidence-storage-cuts.json, evidence-media-integrity.json y evidence-cross-tab.json. No se ejecutó iPhone ni terminación forzada del SW. T3 permanece EN CURSO; no expandir UI para eludir ese gate.

Cambio expreso posterior del propietario: gate físico APLAZADO/PENDIENTE durante la fase WEB. Ya no bloquea T6 y posteriores que puedan probarse independientemente en web. Sus resultados locales no prueban Safari/iPhone ni pantalla bloqueada. Se conserva este historial y la aceptación física final, sin nuevas peticiones de teléfono en esta fase.

## Primera observación física aportada por el propietario

Tras recuperar el servidor, el propietario informó: «Funciona bien aún con bloqueo». Contexto declarado anteriormente: iPhone 13/iOS 27; captura muestra Safari, sin versión del navegador verificada. Registrar observación positiva preliminar de reproducción bloqueada, duración y transición entre archivos DESCONOCIDAS. Se preguntó únicamente si siguió la misma pista o avanzó a otra para distinguir AC04; no se declara AC04 completo, ni 10 pistas/30 minutos, remoto, offline o modo Inicio.

La captura anterior de «Nothing is listening on this port in the sandbox» y la ausencia de listener/handle confirmaron caída del servidor temporal, recuperado como servicio de usuario propio de Pulso. HTTPS y archivo sintético vuelven a 200; enlace privado conservado, sin tocar servicios ajenos. Mientras la VM corra, el proceso ya no depende de la sesión de la herramienta. No se promete servicio después de detener la VM.

Aclaración posterior del propietario a la pregunta de avance: «Todavía no lo comprobé». La transición automática entre pistas con pantalla bloqueada queda explícitamente NO EJECUTADA/PENDIENTE. La observación previa solo aporta continuidad de reproducción bloqueada, sin duración medida. No elevarla a AC04 completo ni repetir preguntas como si faltara una respuesta.

El propietario respondió «Funciona bien» tras recibir el enlace directo a /samples.html con tres muestras visibles. Registrar conformidad funcional preliminar de esa página en su contexto de teléfono, no asumir que observó las tres transiciones ni que hizo la prueba bloqueada: esos detalles no fueron especificados. No volver a pedir ahora la misma comprobación. Se conserva la aceptación completa pendiente y la prioridad de continuar implementación web.

## Instrucciones físicas solicitadas por el propietario

Tras entregar recuperación web, el propietario preguntó qué probar en iPhone. Se dio protocolo corto para candidato privado416c4e0dbc97cfca: Safari, Cargar música de prueba (Aurora/Brisa/Camino), repetición desactivada/aleatorio apagado, reproducir Aurora y bloquear un minuto, informar si avanzó sola a Brisa y Camino. No se pidió nuevamente modelo/iOS ni acceso, no se alteró almacenamiento. Esta interacción prepara observación física, no la sustituye: resultado todavía PENDIENTE; las aceptaciones restantes siguen APLAZADAS/PENDIENTES. docs/IPHONE-GATE-T3.md añade protocolo vigente conservando el diagnóstico histórico.

## Aceptación física vigente · 2026-11-25 · PENDIENTE

El propietario pidió dejar preparada y anotada la prueba en su iPhone real, con Telegram, para cuando la pueda hacer. El protocolo vigente es `docs/IPHONE-ACEPTACION.md`. Tiene 16 pruebas en cinco bloques:

- instalación;
- búsqueda y guardado de álbumes;
- descargas, incluida la cola, bloqueo de 30 s y 5 min, cambio de wifi a datos y cierre a mitad;
- reproducción bloqueada, offline y escucha larga;
- persistencia al día siguiente.

Sustituye al protocolo corto de tonos como guía actual y conserva este historial. B1, B2 y C3 esperan a la v60.

El propietario marca los resultados en la página privada https://claude.ai/artifact/73vnYbLnwJ2NesjKX3euBp. Al publicarla, su colección `pruebas` estaba vacía. Resultado de las 16 pruebas: NO EJECUTADO.

Cada resultado que reporte se añade debajo como observación física, con versión, fecha, prueba, resultado y nota, sin datos privados. No se deduce PASS de pruebas de navegador ni de una prueba sin marcar.

## Observación física del propietario · 2026-11-29 · v70 · FALLA

Versión reportada: v70, `/releases/8343797dc7910080.html`. En D1, D2 y D3 el propietario reporta **FALLA**: la reproducción se detiene y queda en pausa tras aproximadamente dos canciones / 5–6 minutos con la pantalla bloqueada; «Reproducir» desde la pantalla bloqueada no responde y requiere entrar a la app; después de reproducir audio externo tampoco retoma. El resto de las pruebas permanece **NO EJECUTADO**.

Esta observación describe v70 y no se convierte en resultado de v71 ni en PASS de navegador. La prueba física de v71 sigue pendiente y corresponde al propietario.

## Observación física adicional del propietario · 2026-11-29 · Controles ±15 s

El propietario informó de sustituciones intermitentes de `⏮/⏭` por botones de saltos ±15 s en la pantalla bloqueada y el centro de notificaciones, incluso con una cola existente. No confirmó si la sesión del teléfono ya había recargado v71 o seguía en v70. D1/D2/D3 y las 16 pruebas físicas permanecen **PENDIENTES / NO EJECUTADAS**; la instrumentación de Chromium/WebKit no se atribuye al iPhone.
