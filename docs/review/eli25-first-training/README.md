# ELI-25 · El primer entrenamiento inicia la prueba (solo revisión)

Este cambio añade SQL de revisión, no migraciones de despliegue. Recupera la consulta existente de estado y el análisis de simulacros del paquete de prueba, pero no instala ni expone su antigua activación manual. La marca de activación en servidor se instala apagada, separada del cupo Free 20, también apagado por defecto.

Con el indicador activado en una base aislada, se inicia una sola prueba de 168 horas en la misma transacción que guarda una asignación completa de preguntas del primer entrenamiento elegible. No se inicia con el alta, la importación de la evaluación, las lecturas, un test sin preguntas, una asignación parcial ni una respuesta a un test ya existente. Si la transacción falla, se revierten las dos cosas. Dos primeras prácticas concurrentes conservan la misma activación. La activación precede el control de cupo en esa transacción, por lo que un primer test válido de más de 20 no se rechaza por Free. Los repasos explícitos y las comprobaciones guiadas con preguntas sí son entrenamiento; preparar una sesión o abrir material de estudio no lo son.

El contrato mantiene activa la prueba hasta el instante de vencimiento, sin tarjeta, sin acceso a Stripe y sin poder reiniciarse tras vencer. La consulta preserva el inicio y fin para el resumen aunque ya haya vencido. El estado histórico de cuentas anteriores a la apertura no se usa para inferir una fecha retroactiva: si no hay prueba registrada, el candidato inicia al guardar su primera práctica elegible tras habilitación.

## Reproducción

Ejecutar `ELI25_PG_TEST_DEPS=<directorio local con embedded-postgres y pg> node docs/review/eli25-first-training/check-first-training.mjs`. No requiere credenciales, servicios ni datos reales. El ensayo levanta PostgreSQL local desechable y limpia al salir. Incorpora el SQL del candidato de guardado manual y las definiciones del repositorio de Hoy por concepto, inteligente, por nivel, multitema, niveles mezclados de uno y varios temas, simulacro de 120, y comprobaciones guiadas estándar y limitadas por fuente. Hay datos sintéticos de catálogo, permisos y aprendizaje, incluidos puntos de partida de dominio que permiten probar los constructores sin volver a validar el motor.

Cubierto: instalación apagada, sin API de activación directa, acceso por cuenta, usuarios no confirmados o anónimos, oposición distinta, importación de evaluación, cabecera o lote parcial, solicitud inválida, rollback, primer lote manual de 31, reintento, carreras, análisis aislado y retorno a cupo Free tras vencimiento sin reactivar la prueba.

**No desplegar.** Falta validar en la copia final y con permisos reales de ensayo: orden de instalación y coexistencia con cualquier función ya desplegada, navegador con Supabase de prueba, acceso pagado y tarifa de invitación, y aceptación unificada. No se activa ningún indicador con este cambio.

## Aviso antes del primer entrenamiento

En el candidato, Crear solo anuncia el inicio de los siete días si el servidor confirma que el usuario puede empezar y ha devuelto un saldo vigente. Con el interruptor de inicio apagado, un usuario que no haya tenido prueba recibe `can_start: false`; la app no promete la prueba. Si el servidor devuelve un rechazo de cupo, prevalece el rechazo. La pantalla no activa nada: la transacción de guardado sigue siendo el único origen de la activación.

En la compilación local descrita en la [evidencia de descubrimiento](../eli25-premium-recap/README.md), ejecutar `PREMIUM_FIRST_OFFER=1 python docs/review/eli25-premium-recap/check-mobile.py` para comprobar los dos estados en 390 px con la API simulada. La prueba de vencimiento y el acceso al resumen se vuelven a ensayar al cambiar la lectura compartida del estado.
