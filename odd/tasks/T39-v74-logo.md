# T39 — v74: logo aprobado de Pulso Music

Estado: implementación y validación local; publicación y aceptación física pendientes. Base: `origin/fix/v73-background-advance` (v73).

## Requisitos y matriz

| ID | Requisito | Prueba B (Chromium y WebKit) |
|---|---|---|
| G01 | Claro prevalece sobre dispositivo oscuro. | `check-v74-logo.mjs`: tema light, dispositivo dark, logo claro visible. |
| G02 | Oscuro prevalece sobre dispositivo claro. | La misma prueba: tema dark, dispositivo light, logo oscuro visible. |
| G03 | Sistema sigue al dispositivo y sus cambios. | La misma prueba: system, alternar light y dark. |
| G04 | SVG servidos idénticos y logo sin filtros, sombras ni animaciones. | La misma prueba: SHA-256 de respuestas y estilos computados. |
| G05 | La pantalla de entrada muestra el logo del tema. | La misma prueba: diálogo real y ambas variantes. |

Los SVG aprobados se copian sin modificar. Los iconos PNG del sistema y el favicon PNG usan la rasterización del SVG oscuro porque el sistema no sigue el tema de la página; el maskable coloca el SVG completo al 80 % sobre negro, con margen seguro del 10 % por lado. Los textos de marca existentes permanecen como texto.

## Evidencia

La matriz de navegador de la base falla G01–G05 en Chromium y WebKit. La aceptación física en iPhone sigue NO EJECUTADA y corresponde al propietario; no se declara P0-W completo. La entrega de este worker no autoriza publicación.

Ejecución local de `check-v74-logo.mjs`: G01, G02, G03, G04 y G05 fallan en la base y pasan en la rama, cada uno en Chromium y WebKit. SHA-256 servidos: claro `6c8d9d514156504a464ff4e9482d164e2aea17a9a61cb2726067e084a9e92764`; oscuro `0f27fa0abc68bd4c65da89194c09fd87037be2db2b2c20e8a5e058460aadbf98`.
