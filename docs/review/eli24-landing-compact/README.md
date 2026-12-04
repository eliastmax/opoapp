# ELI-24 · Portada compacta Digital Violet

Revisión de la cabecera, evaluación de acceso y método, no una publicación comercial. Se conserva el servicio de evaluación existente: un selector, un botón, una única sesión de diez preguntas. Desaparece el bloque duplicado. El método tiene tres desplegables exclusivos, navegables con teclado, con ejemplos identificados como ilustrativos y sin porcentajes inventados. La portada emplea los colores aprobados y transiciones de 210 ms, desactivadas con la preferencia del dispositivo.

La rama no incluía los archivos de imagen que referenciaba la portada. Mientras se recupera el logotipo oficial, se muestra un nombre tipográfico de respaldo; no se ha rediseñado el monograma ON. No hay fuentes externas nuevas. La oferta, la comparación y el enlace Planes no se anuncian antes de integrar el contrato validado. La navegación dedicada de evaluación y sus resultados aún se validarán en conjunto con el candidato final. Se conserva el control legal existente.

## Evidencia reproducible

1. Compilar el candidato Netlify con Supabase de prueba e indicadores de publicación apagados. Arrancar `node docs/review/eli25-premium-recap/serve-netlify-review.mjs "$PWD"` en el mismo entorno local que la prueba.
2. Ejecutar `CHROMIUM_BIN=<binario local> python docs/review/eli24-landing-compact/check-browser.py`. Opcionalmente, definir `ELI24_LANDING_CAPTURE` a un directorio autorizado para guardar capturas con datos ficticios.
3. Comprobados Chromium a 320, 390 y 1280 px, modo de movimiento reducido y evaluación no disponible. Verificados teclado, ausencia de desbordamiento, selector dentro de la primera pantalla, formulario único, una sola petición de inicio y foco en la primera pregunta. Sin servicios reales ni datos de usuarios. TypeScript y compilación Netlify correctos.

## Evaluación en pantalla dedicada

Comenzar desde el selector abre `/evaluacion` una vez que el servicio confirma que existe sesión. La pantalla no muestra la landing, promociones ni solicitudes de registro mientras se responde. Salir no elimina nada: al volver a la portada aparece «Retomar mi evaluación»; la propia ruta recupera el estado al recargar. No se guarda el banco en el navegador ni se cambia el contrato de sesión o transferencia. «Volver a elegir tema» es el único acceso si la sesión ya no existe. En Resultados se conserva el desglose de conocimientos y el registro sigue después de mostrar la evidencia; cifras y voz dependen de los aciertos observados.

El ensayo de esta misma carpeta recorre las diez preguntas a 390 px, saliendo y retomando la primera corrección y comprobando la recarga, ausencia de bloques comerciales, estados de 10/10, 5/10, 3/10, 0/10 y un único inicio. También comprueba entrada y foco en móvil pequeño y escritorio, y que una evaluación indisponible no muestra registro en la ruta dedicada. No se conecta a servicios reales. Sin cambios en selección V6, protección del banco, duración de sesión o transferencia. No se muestra una referencia normativa separada si el servicio no la aporta como dato comprobado.

## Logotipo aprobado

Se recuperó el WebP aprobado en AUX APP. La copia de `public/brand/oponexus-original.webp` conserva los bytes del archivo de partida (SHA-256 `96f1f06283f426fc86fbc7636433119e168a84fb393ac931f6423d6b14f7fe9f`). Portada y evaluación comparten el mismo componente. Recorta únicamente margen transparente a efectos de presentación y convierte los dos tonos a ciruela y violeta mediante un filtro del navegador; preserva la geometría y la transparencia del monograma. No se generó otro símbolo. Se verificaron ambos encabezados en Chromium.
