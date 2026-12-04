# ELI-24 · Portada compacta Digital Violet

Revisión de la cabecera, evaluación de acceso y método, no una publicación comercial. Se conserva el servicio de evaluación existente: un selector, un botón, una única sesión de diez preguntas. Desaparece el bloque duplicado. El método tiene tres desplegables exclusivos, navegables con teclado, con ejemplos identificados como ilustrativos y sin porcentajes inventados. La portada emplea los colores aprobados y transiciones de 210 ms, desactivadas con la preferencia del dispositivo.

La rama no incluía los archivos de imagen que referenciaba la portada. Mientras se recupera el logotipo oficial, se muestra un nombre tipográfico de respaldo; no se ha rediseñado el monograma ON. No hay fuentes externas nuevas. La oferta, la comparación y el enlace Planes no se anuncian antes de integrar el contrato validado. La navegación dedicada de evaluación y sus resultados aún se validarán en conjunto con el candidato final. Se conserva el control legal existente.

## Evidencia reproducible

1. Compilar el candidato Netlify con Supabase de prueba e indicadores de publicación apagados. Arrancar `node docs/review/eli25-premium-recap/serve-netlify-review.mjs "$PWD"` en el mismo entorno local que la prueba.
2. Ejecutar `CHROMIUM_BIN=<binario local> python docs/review/eli24-landing-compact/check-browser.py`. Opcionalmente, definir `ELI24_LANDING_CAPTURE` a un directorio autorizado para guardar capturas con datos ficticios.
3. Comprobados Chromium a 320, 390 y 1280 px, modo de movimiento reducido y evaluación no disponible. Verificados teclado, ausencia de desbordamiento, selector dentro de la primera pantalla, formulario único, una sola petición de inicio y foco en la primera pregunta. Sin servicios reales ni datos de usuarios. TypeScript y compilación Netlify correctos.
