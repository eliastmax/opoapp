# ELI-25 · Registro Free 20, candidato de revisión
No aplicar en producción. La ubicación fuera de `supabase/migrations` es deliberada.
Este rescate del servidor no contiene el selector, la activación del primer entrenamiento, la capa de acceso pagado ni las vistas Premium.

Ejecutar `node docs/review/eli25-free20/check-free20.mjs` en la copia de revisión, con `embedded-postgres` disponible. Si los módulos de prueba ya están en otra carpeta, proporcionar su raíz absoluta mediante `ELI25_PG_TEST_DEPS`. El ensayo inicia un clúster temporal en loopback y no usa configuración de Supabase ni Stripe. La plantilla `trial-schema-fixture.sql` es exclusivamente sintética.

Pruebas: instalación apagada, 20/21, repetición y mezcla, reversión transaccional, concurrencia, prueba activa/vencida, renovación Madrid y borrado en cascada. La evaluación inicial separada no debita cupo.

Antes de integrar: revisar las escrituras manuales que aún se hacen en varios pasos, el alcance del registro que permanece al borrar solo los tests, el acceso pagado y los constructores reales. Este artefacto no autoriza habilitar el contador.
