# OpoTest · Monetización V1

Auxiliar Administrativo SMS es la única oposición comercial. Las cuentas ya inscritas en Celador conservan su acceso y sus entrenamientos. Las nuevas altas de Celador se cierran con una migración independiente.

## Planes y permisos

| Plan de Auxiliar | Asignación de preguntas | Simulacro | Progreso y corrección |
| --- | --- | --- | --- |
| Free | 15 al día, 24 temas, tres niveles, entrenamiento recomendado, manual y repasos | Acceso Premium | Mapa, estado básico por conocimiento, historial y correcciones completas |
| Premium activo | Ilimitada durante los 90 días posteriores a la activación | Incluido | Incluye número de sesiones, dudas, acierto con muestra suficiente y fecha de próxima comprobación |
| Premium expirado | Vuelve a Free | Los simulacros existentes siguen disponibles | Conserva progreso, resultados y correcciones |
| Temporal | Equivale al acceso Premium hasta su vencimiento | Incluido | La concesión solo se administra en base de datos |

El día cambia a las 00:00 en `Europe/Madrid`, incluidos los cambios de hora. Cada fila de pregunta asignada en un intento nuevo cuenta, incluidos fallos y dudas que se repiten. Si quedan menos que las solicitadas, se usan las disponibles dentro del cupo. Un formato con mínimos propios conserva esos mínimos y puede requerir reducir la selección. Las preguntas creadas durante acceso Premium o temporal quedan fuera del cupo Free. Se empieza a contar al aplicar la migración. El sistema no vuelve a contabilizar intentos previos.

`start_commercial_training` verifica el usuario autenticado y la oposición activa. Una misma clave, cuenta y petición devuelve el mismo test. Una escritura cancelada no consume cupo. El bloqueo de transacción por usuario serializa nuevas asignaciones y cambios de derechos. El trigger de inserción cobra las filas reales en la misma transacción. La cuota vive fuera de tests y respuestas. Borrar el historial o reiniciar el aprendizaje no la repone. La clave de reintento que conserva el navegador sirve únicamente para volver a enviar la misma solicitud.

PostgREST puede leer metadatos de catálogo y datos propios. Los enunciados y opciones se sirven mediante la sesión o la corrección de un test propio y por la vía de administración ya autenticada. Las escrituras directas de nuevas asignaciones y las antiguas RPC de creación están cerradas a cuentas de alumno. Los borradores, confirmaciones y correcciones usan su contrato previo. La proyección detallada queda en un esquema privado. La proyección básica conserva el orden pedagógico mediante un rango calculado a partir de los mismos datos. El historial del alumno sigue siendo consultable y exportable.

Una persona con acceso administrativo puede añadir una fila a `commercial.access_grants` con origen `temporary`, referencia única, usuario, fecha de inicio y fin. Para revocarla, establece `revoked_at`. Hacer cada operación en una transacción que tome primero `commercial.lock_user(user_id)`. Sin escrituras de concesiones desde cuentas de alumno.

## Checkout y separación de entornos

Pago único de **9,99 €**, precio fijado en el servidor, duración exacta de 90 × 24 horas desde la activación y sin renovación. La cuenta sale de la sesión validada por Supabase. La sesión y su PaymentIntent llevan la referencia de pedido y cuenta. La URL de retorno solo consulta el estado de ese pedido, visible para su titular.

El webhook verifica la firma del cuerpo y acepta exclusivamente objetos y eventos del modo configurado. Para activar, coteja la sesión con el PaymentIntent confirmado, importe, moneda, producto, pedido y usuario. Las entregas duplicadas no renuevan la duración. Un pago fallido o caducado no concede acceso. El botón de cancelación de Stripe permite volver a Ajustes y retomar la sesión si sigue abierta. Un reembolso total confirmado revoca el acceso. Un reembolso parcial no cambia la concesión. Una disputa abierta suspende la concesión, una perdida la mantiene revocada y una ganada recupera la fecha de vencimiento original. Ni los eventos de pago ni las disputas borran el historial.

Checkout arranca deshabilitado. Edge utiliza `OPOTEST_PAYMENTS_MODE` y la base de datos, de forma independiente, `commercial.payment_config`. Los pedidos, eventos y disputas tienen una clave de modo y las concesiones Stripe solo se leen en el modo activo. Las sesiones, los eventos, los PaymentIntents y los metadatos deben corresponder al modo que procesa el backend. Las claves y secretos se configuran con nombres distintos para prueba y real. Modo prueba rechaza el origen y el proyecto productivos. No se almacena información de tarjetas. Los pedidos conservan identificadores y estado de pago. Ajustes y la pantalla de pago muestran el estado que devuelve Supabase.

## Verificación

- `bun run check` valida tests, tipos y compilación. Las pruebas de Checkout ejecutan el código de las funciones con peticiones y firmas sintéticas.
- Ejecutar `supabase/audits/eli25_eli100_commercial_smoke.sql` con `psql -v ON_ERROR_STOP=1` en una base aislada y desechable, después de las migraciones. Usa datos sintéticos, los roles de la API y una transacción que revierte. Comprueba cupo, reintento, correcciones, vencimiento, reembolsos, disputas, permisos, aislamiento, admisión y reapertura de Celador. La ejecución usa PostgreSQL 17 en local con los roles y permisos de la API, incluida la concesión anónima efectiva de producción antes de revocarla. Se aplicaron los contratos de esquema y se omitieron migraciones editoriales históricas que requieren su catálogo original. El orden de dos migraciones históricas de incidencias se ajustó en el banco de pruebas por su dependencia.
- Para ejecutar Playwright, instala Chromium y Playwright en un directorio temporal y arranca Vite en `127.0.0.1:4177` con `VITE_SUPABASE_URL=http://127.0.0.1:45321` y `VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_fixture`. Ejecuta `node artifacts/commercial-v1/mobile-check.mjs` e indica el `package.json` de Playwright en `OPOTEST_PLAYWRIGHT_PACKAGE` si se instaló fuera del repositorio. Las respuestas se interceptan y las capturas usan datos sintéticos.
- Queda pendiente la recepción de eventos desde una cuenta Stripe de prueba, incluida tarjeta aceptada, rechazada, cancelación, reenvío del mismo evento y reembolso.

## Compatibilidad comprobada en producción

Consulta de metadatos, permisos y RLS del proyecto gobernado Supabase en lectura. Ninguna de las tres migraciones comerciales consta aplicada. El catálogo de Celador sigue publicado y había seis inscripciones en la consulta.

- Las tablas de tests y respuestas tenían permisos directos de escritura. La migración los retira, conservando solo los dos campos de borrador de respuesta para el usuario autenticado. Los creadores públicos antiguos y los creadores V4 del esquema privado pierden el permiso de ejecución del usuario.
- El rol anónimo tenía `SELECT` sobre toda la tabla de preguntas aunque RLS le impedía acceder a filas. La migración elimina ese permiso de tabla y reconstruye la lista explícita de columnas para usuarios autenticados. No se detectaron vistas públicas seleccionables con enunciados, opciones o respuestas correctas.
- La función de preparación desplegada coincide con el fragmento que modifica ELI-100. Los perfiles técnicos de Factory presentes en producción no se heredan por los roles anónimo o autenticado. La protección del borrador se probó sin modificar las políticas de estos roles técnicos.
- El historial hospedado usa versiones distintas de los nombres del repositorio. Ejemplos relevantes: selector de catálogo compartido `20260822094446`, ELI-37 `20260909162551` y ELI-98 `20260911095907`. Además existen entradas operativas de Factory fuera de esta PR. Seleccionar solo los tres cambios aprobados y conciliar el registro por separado. Evitar un `db push` general.

## Activación futura y reversión

1. Antes de producción, verificar una restauración de ELI-23, cerrar privacidad y soporte, obtener la aprobación académica V6 y la autorización expresa de Dirección. Comparar el historial real de Supabase con el repositorio y seleccionar solo las tres migraciones autorizadas. Coordinar frontend y migraciones en una misma ventana, en orden admisión → acceso → Checkout, refrescando el esquema de PostgREST. Un cliente del frontend anterior deberá recargar.
2. Completar primero el ensayo [Stripe sandbox local](stripe-sandbox-local.md). En producción, una vez autorizado, preparar en **Supabase Dashboard → Edge Functions → Secrets**: `OPOTEST_APP_ORIGIN=https://opoapp.lovable.app`, `OPOTEST_PAYMENTS_MODE=live`, `OPOTEST_STRIPE_LIVE_KEY` y `OPOTEST_STRIPE_LIVE_WEBHOOK_SECRET`. La URL Supabase gobernada y la credencial de servicio las inyecta Supabase. Mantener `OPOTEST_STRIPE_LIVE_CHECKOUT_ENABLED=false` al preparar. El código exige el origen oficial y el proyecto gobernado para el modo real.
3. En Stripe Workbench del modo real, registrar `https://kimswvynzehmilqydcgz.supabase.co/functions/v1/stripe-webhook` con los eventos enumerados en la guía local. Usar el secreto de firma de ese destino, separado del secreto del sandbox. Publicar las Edge Functions de este commit cuando proceda. En base de datos, dejar inicialmente `UPDATE commercial.payment_config SET mode = 'live', checkout_enabled = false WHERE singleton;` y verificar que el inicio de cobros sigue cerrado.
4. Para abrir cobros tras la autorización de lanzamiento, fijar `OPOTEST_STRIPE_LIVE_CHECKOUT_ENABLED=true` en Edge Functions y después `UPDATE commercial.payment_config SET checkout_enabled = true WHERE singleton AND mode = 'live';`. Confirmar que Ajustes muestra el pago normal solo para la oposición comercial. El importe y la duración siguen fijados por el backend.
5. Para pausar ventas, apagar primero `checkout_enabled` en base de datos y después la bandera de Edge. Mantener el modo `live`, el webhook y sus secretos para liquidar compras ya abiertas y mantener derechos adquiridos. Si también se decide detener cobros en sesiones pendientes, caducar en Stripe solo las sesiones que sigan abiertas. El webhook registra ese estado. Reabrir con ambas banderas, cuando proceda.
6. Para revertir la admisión sin borrar inscripciones, activar `enrollment_open` de Celador en una transacción. Para revertir por completo la cuota, restaurar el frontend anterior y los permisos, funciones y modo de seguridad del commit base en la misma ventana. Retirar el trigger `commercial_charge_assignments` en la transacción que restaura las rutas anteriores. Conservar los registros privados de pedidos, eventos, concesiones y cuota, así como todo el historial de aprendizaje.

La prueba con el proveedor y la activación real siguen pendientes. No se han cargado credenciales reales.

[Stripe Checkout](https://docs.stripe.com/checkout/fulfillment) · [Webhooks](https://docs.stripe.com/webhooks) · [Migraciones Supabase](https://supabase.com/docs/guides/deployment/database-migrations)
