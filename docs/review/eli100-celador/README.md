# ELI-100 · Cierre de nuevas altas de Celador (revisión)
No ejecutar en producción desde esta rama. Se custodia únicamente el SQL de admisión por separado del contrato comercial antiguo. La huella Git del SQL coincide con la pieza previamente ensayada en PostgreSQL desechable.

Estado comprobado el 4/12/2026, solo lectura: la interfaz esconde Celador a no inscritos y conserva la selección para inscritos; Supabase aún no tiene enrollment_open y su política de inserción comprueba publicación, no cierre de admisión. La función de guardar preparación conserva el punto de acoplamiento esperado por el SQL existente.

El cambio solo cierra nuevas inserciones; no retira la publicación ni modifica las inscripciones existentes. Antes de ejecutar: aprobación de producción, comprobar proyecto y estado efectivos, verificar un alta rechazada y una inscripción previa preservada con el procedimiento aprobado. El registro de cambio y evidencias pertenece a ELI-100.
