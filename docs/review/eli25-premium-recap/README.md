# ELI-25 · Resumen de prueba (solo revisión)

Este bloque no es una recuperación literal de la última copia de diseño: las evidencias visuales sí se conservan, pero no se encontró su fuente. Reutiliza el contrato de lectura de la prueba y las mismas tablas y criterios de actividad comprobable de Hoy. No migra datos, no inicia una prueba, no habilita Free 20 ni llama a Stripe. La vista solo aparece con el indicador de compilación de la prueba habilitado, para Auxiliar SMS y cuenta confirmada.

Invitación no modal en Hoy y tras un test terminado, a partir de las últimas 24 horas. No aparece si todavía queda por continuar un bloque de sesión guiada. Pantalla dedicada con navegación, actividad parcial o final, opción de omitir y cierre a Hoy. El visto se conserva por cuenta y ciclo **en ese navegador**; no se sincroniza entre dispositivos. No cambia la vigencia del plan. La comparación es informativa; se omiten contratación y tarifa personalizada hasta disponer del contrato de acceso y precio verificable.

Se contabilizan exclusivamente respuestas marcadas en tests completados cuyo inicio y fin caen en la ventana de prueba. Los días usan la fecha de finalización en Europe/Madrid. Un simulacro terminado se declara actividad, no uso demostrado de una ventaja Premium. No se infiere dominio, retención, mejora ni recuperación de errores. Queda pendiente integrar las métricas que tengan fuente suficiente, el almacenamiento entre dispositivos si procede y la aceptación del recorrido comercial completo con backend de revisión.

## Reproducción local

En la raíz del candidato, con las dependencias del bloqueo de versiones ya instaladas:

```sh
bun test src/lib/__tests__/premium-recap.test.ts
node node_modules/typescript/bin/tsc --noEmit
VITE_SUPABASE_URL=https://kimswvynzehmilqydcgz.supabase.co \
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_isolated_fixture \
VITE_OPONEXUS_TRIAL_RELEASE=enabled VITE_OPONEXUS_LEGAL_RELEASE=disabled \
VITE_OPONEXUS_FREE_QUOTA=disabled NITRO_PRESET=netlify node node_modules/vite/bin/vite.js build
node docs/review/eli25-premium-recap/serve-netlify-review.mjs "$PWD"
```

En otra consola, con Python Playwright y Chromium disponibles:

```sh
python docs/review/eli25-premium-recap/check-mobile.py
```

El ensayo usa un usuario sintético, finge respuestas en el navegador y bloquea la red externa. Con `RECAP_RESULTS=1` verifica el recorrido desde Resultados, la ausencia durante una sesión guiada que debe continuar y que omitirlo también lo oculta al volver. Puede usarse `CHROMIUM_BIN` para un navegador existente y `RECAP_SHOTS` para guardar capturas. Repetir exclusivamente la compilación con `VITE_OPONEXUS_TRIAL_RELEASE=disabled` y el recorrido con `RECAP_OFF=1` para comprobar ausencia de lecturas del resumen. No apuntar esta compilación a un despliegue ni utilizar credenciales reales.

## Descubrimiento contextual

El selector explica el dorado una sola vez cuando el usuario elige una cantidad de preguntas nuevas superior a 20 y el servidor confirma que no tiene límite. En Ajustes se identifica el análisis de simulacros que ya sirve el RPC; el aviso aparece solo cuando el usuario lo solicita y llegan resultados. Los avisos se recuerdan por ventaja y cuenta en ese navegador. No se etiquetan como Premium la personalización gratuita ni los simulacros base, y no se introducen nuevos permisos o una oferta de compra.

Pruebas: `bun test src/lib/__tests__/premium-discovery.test.ts`. Para el ensayo móvil aislado, habilitar en esa compilación de revisión `VITE_OPONEXUS_ATOMIC_MANUAL_PRACTICE=enabled` y `VITE_OPONEXUS_FREE_QUOTA=enabled` en la prueba local sin conectar al backend real. Ejecutar `PREMIUM_DISCOVERY=1 python docs/review/eli25-premium-recap/check-mobile.py`. Comprueba primera selección, ausencia de avisos antes de actuar, recarga, segunda visita y análisis tras pulsar. Los indicadores de compilación deben permanecer deshabilitados en cualquier despliegue no autorizado.

## Recorrido móvil: vencimiento durante un test

Con la compilación local con prueba, guardado atómico y cupo habilitados exclusivamente para el ensayo, ejecutar `PREMIUM_OPEN_EXPIRY=1 python docs/review/eli25-premium-recap/check-mobile.py`. Chromium a 390 px: responde la primera pregunta, vence la prueba, responde la segunda, corrige sin recargar, encuentra ambos tests en Historial una sola vez y consulta el saldo Free en Crear. Las respuestas API son ficticias; el comportamiento del servidor y el guardado concurrente tienen [su propia prueba PostgreSQL](../eli25-first-training/README.md). La comprobación no valida Stripe, el permiso de nuevos simulacros completos ni la infraestructura real.

Para grabar esta misma ejecución (opcional), definir `OPEN_EXPIRY_FRAMES` con un directorio autorizado vacío. Chromium guarda los fotogramas y tiempos del recorrido; si el entorno ya dispone de FFmpeg, convertir con `ffmpeg -f concat -safe 1 -i <directorio>/timeline.txt -vf 'fps=24,format=yuv420p' -c:v libx264 <archivo.mp4>`. No incluye preguntas, cuentas ni servicios reales.
