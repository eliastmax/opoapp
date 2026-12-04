# ELI-25 · Registro Free 20, candidato de revisión
No aplicar en producción. La ubicación fuera de `supabase/migrations` es deliberada.
Este rescate del servidor no contiene el selector, la activación del primer entrenamiento, la capa de acceso pagado ni las vistas Premium.

Ejecutar `node docs/review/eli25-free20/check-free20.mjs` en la copia de revisión, con `embedded-postgres` disponible. Si los módulos de prueba ya están en otra carpeta, proporcionar su raíz absoluta mediante `ELI25_PG_TEST_DEPS`. El ensayo inicia un clúster temporal en loopback y no usa configuración de Supabase ni Stripe. La plantilla `trial-schema-fixture.sql` es exclusivamente sintética.

Pruebas: instalación apagada, 20/21, repetición y mezcla, reversión transaccional, concurrencia, prueba activa/vencida, renovación Madrid y borrado en cascada. La evaluación inicial separada no debita cupo.

Antes de integrar: revisar las escrituras manuales que aún se hacen en varios pasos, el alcance del registro que permanece al borrar solo los tests, el acceso pagado y los constructores reales. Este artefacto no autoriza habilitar el contador.

## Vista del saldo y Champagne Gold en Crear
Candidato de interfaz, no activación. La página consulta saldo únicamente para la cuenta confirmada de Auxiliar, si se autorizaron los tres interruptores esperados: guardado atómico, prueba y cupo. Saldo ausente o desactualizado no se presenta como cero. Las indicaciones doradas se aplican solo a la selección de nuevas que puede superar el saldo; un total mixto o de repaso no se trata como un límite. Si el servidor rechaza la selección, refresca saldo y el aviso solo corresponde a esa selección y a ese día de Madrid. No se ofrece checkout en este cambio.

Pruebas de lectura: `bun test src/lib/__tests__/free-allowance.test.ts`. Para la prueba local con Playwright, compilar con `NITRO_PRESET=netlify`, las tres variables `VITE_OPONEXUS_ATOMIC_MANUAL_PRACTICE`, `VITE_OPONEXUS_FREE_QUOTA` y `VITE_OPONEXUS_TRIAL_RELEASE` en `enabled`, `VITE_SUPABASE_URL` con el origen que espera el guard de compilación y `VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_isolated_fixture`. Ejecutar `node docs/review/eli25-manual-atomic/serve-built.mjs .` y `python docs/review/eli25-free20/check-selector-browser.py`; se interceptan todas las peticiones y se usan respuestas sintéticas. Para el control apagado, compilar con las tres variables deshabilitadas y pasar `off` al script. El servidor de revisión no accede al entorno real. Ninguna de estas compilaciones debe publicarse.

Aún pendiente: contrato de capacidad pagada, integración completa del primer entrenamiento y casos de transición, presentación comercial del resto de prestaciones, compatibilidad del conjunto en entorno alojado y aprobación de activación.
