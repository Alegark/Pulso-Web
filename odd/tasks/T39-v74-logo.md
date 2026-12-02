# T39 — v74: logo aprobado de Pulso Music

Estado: publicada; aceptación física pendiente. Base: `origin/fix/v73-background-advance` (v73).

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

La matriz de navegador de la base falla G01–G05 en Chromium y WebKit. La aceptación física en iPhone sigue NO EJECUTADA y corresponde al propietario; no se declara P0-W completo. La validación local original no autorizaba por sí sola la publicación.

Ejecución local de `check-v74-logo.mjs`: G01, G02, G03, G04 y G05 fallan en la base y pasan en la rama, cada uno en Chromium y WebKit. SHA-256 servidos: claro `6c8d9d514156504a464ff4e9482d164e2aea17a9a61cb2726067e084a9e92764`; oscuro `0f27fa0abc68bd4c65da89194c09fd87037be2db2b2c20e8a5e058460aadbf98`.

## 2026-11-30 · Publicación de v74

Publicada desde `4d0c91b` en Cloudflare Workers Free (USD 0), entrada `/releases/d7e630ace728639b.html`, despliegue `bc5912fa-f9db-4701-8ef8-b0259bd7f65f` y versión `8d4dc223-1a41-409f-955f-708cea354eea` al 100 %. Los iconos de aplicación usan el SVG oscuro; los iconos `any` conservan esquinas transparentes.

La matriz G01–G05 pasó en Chromium y WebKit; G06 verifica transparencia. La batería general conserva fallos heredados de v73 (`.local/tmp/v74-compare.md`); revisión independiente Claude Opus: seguro publicar, 0 bloqueantes y 0 altos. Quedan dos hallazgos bajos: alt del logo de carga y falta de cobertura del selector Apariencia.

MCP confirmó módulo de 340.080 bytes SHA-256 `1b7db4b24a78e86b1efbe37b66a8e4144cf4aabd6447f619813a9d91f9589ba8`, 14 bindings, 15 reglas y configuración preservada. HTTPS verificó latest, 307/200, meta, 52 rutas estáticas por bytes/SHA, CSP, Turnstile y 401 anónimo de perfil y biblioteca; `sw.js` tiene 56.837 bytes y SHA-256 `a4f347189c22693b8f5fa3ef48c78fb99598bd7c23d054b18a2e1f5fce08fd5f`. Tras el PUT hubo propagación temporal del puntero anterior; la verificación posterior pasó.

Chromium publicado en 1280×800 y 390×844: meta v74, logo visible en entrada, biblioteca autenticada HTTP 200, audio conectado al body, oculto y con `playsinline`, 0 errores de consola o página. Manifiesto promovido: 9.901 bytes, SHA-256 `07eb47a3d5d2a108132fbadfa1bc83a39e0418e11aa2e68de28e54965c633034`; recibos privados en `.local/test-evidence/publish-v74/`. D1/D2/D3 y las 16 pruebas físicas en iPhone siguen PENDIENTES / NO EJECUTADAS.
