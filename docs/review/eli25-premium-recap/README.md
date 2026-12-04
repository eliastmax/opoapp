# ELI-25 · Resumen de prueba (solo revisión)

Este bloque no es una recuperación literal de la última copia de diseño: las evidencias visuales sí se conservan, pero no se encontró su fuente. Reutiliza el contrato de lectura de la prueba y las mismas tablas y criterios de actividad comprobable de Hoy. No migra datos, no inicia una prueba, no habilita Free 20 ni llama a Stripe. La vista solo aparece con el indicador de compilación de la prueba habilitado, para Auxiliar SMS y cuenta confirmada.

Invitación no modal en Hoy, a partir de las últimas 24 horas. Pantalla dedicada con navegación, actividad parcial o final, opción de omitir y cierre a Hoy. El visto se conserva por cuenta y ciclo **en ese navegador**; no se sincroniza entre dispositivos. No cambia la vigencia del plan. La comparación es informativa; se omiten contratación y tarifa personalizada hasta disponer del contrato de acceso y precio verificable.

Se contabilizan exclusivamente respuestas marcadas en tests completados cuyo inicio y fin caen en la ventana de prueba. Los días usan la fecha de finalización en Europe/Madrid. Un simulacro terminado se declara actividad, no uso demostrado de una ventaja Premium. No se infiere dominio, retención, mejora ni recuperación de errores. Queda pendiente integrar el acceso desde resultados, las métricas que tengan fuente suficiente, el almacenamiento entre dispositivos si procede y la aceptación del recorrido comercial completo con backend de revisión.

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

El ensayo usa un usuario sintético, finge respuestas en el navegador y bloquea la red externa. Puede usarse `CHROMIUM_BIN` para un navegador existente y `RECAP_SHOTS` para guardar capturas. Repetir exclusivamente la compilación con `VITE_OPONEXUS_TRIAL_RELEASE=disabled` y el recorrido con `RECAP_OFF=1` para comprobar ausencia de lecturas del resumen. No apuntar esta compilación a un despliegue ni utilizar credenciales reales.
