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

## Checkout de prueba

Pago único de **9,99 €**, precio fijado en el servidor, duración exacta de 90 × 24 horas desde la activación y sin renovación. La cuenta sale de la sesión validada por Supabase. La sesión y su PaymentIntent llevan la referencia de pedido y cuenta. La URL de retorno solo consulta el estado de ese pedido, visible para su titular.

El webhook verifica la firma del cuerpo y exige un evento de prueba. Para activar, coteja la sesión con el PaymentIntent confirmado, importe, moneda, producto, pedido y usuario. Las entregas duplicadas no renuevan la duración. Un pago fallido o caducado no concede acceso. El botón de cancelación de Stripe permite volver a Ajustes y retomar la sesión si sigue abierta. Un reembolso total confirmado revoca el acceso. Un reembolso parcial no cambia la concesión. Una disputa abierta suspende la concesión, una perdida la mantiene revocada y una ganada recupera la fecha de vencimiento original. Ni los eventos de pago ni las disputas borran el historial.

El modo de prueba exige una clave Stripe de prueba y rechaza el proyecto Supabase de producción. No se almacena información de tarjetas. Los pedidos conservan identificadores y estado de pago. Ajustes y la pantalla de pago muestran el estado que devuelve Supabase.

## Verificación

- `bun run check` valida tests, tipos y compilación. Las pruebas de Checkout ejecutan el código de las funciones con peticiones y firmas sintéticas.
- Ejecutar `supabase/audits/eli25_eli100_commercial_smoke.sql` con `psql -v ON_ERROR_STOP=1` en una base aislada y desechable, después de las migraciones. Usa datos sintéticos, los roles de la API y una transacción que revierte. Comprueba cupo, reintento, correcciones, vencimiento, reembolsos, disputas, permisos, aislamiento, admisión y reapertura de Celador. La ejecución de este PR usó PostgreSQL embebido con roles Supabase emulados. Se aplicaron los contratos de esquema y se omitieron migraciones editoriales históricas que requieren su catálogo original. El orden de dos migraciones históricas de incidencias se ajustó en el banco de pruebas por su dependencia.
- Para ejecutar Playwright, instala Chromium y Playwright en un directorio temporal y arranca Vite en `127.0.0.1:4177` con `VITE_SUPABASE_URL=http://127.0.0.1:45321` y `VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_fixture`. Ejecuta `node artifacts/commercial-v1/mobile-check.mjs` e indica el `package.json` de Playwright en `OPOTEST_PLAYWRIGHT_PACKAGE` si se instaló fuera del repositorio. Las respuestas se interceptan y las capturas usan datos sintéticos.
- Queda pendiente la recepción de eventos desde una cuenta Stripe de prueba, incluida tarjeta aceptada, rechazada, cancelación, reenvío del mismo evento y reembolso.

## Despliegue y reversión

1. Antes de producción, verificar la restauración de la copia de ELI-23 y obtener la autorización expresa de Dirección. Comparar el historial real de Supabase con el repositorio y seleccionar solo las migraciones autorizadas.
2. Validar primero las tres migraciones en un entorno aislado. Configurar exclusivamente allí `OPOTEST_APP_ORIGIN`, `OPOTEST_STRIPE_TEST_KEY` y `OPOTEST_STRIPE_TEST_WEBHOOK_SECRET` mediante secretos del entorno. Supabase proporciona la URL y la credencial de servicio de las Edge Functions. Publicar las funciones `premium-checkout` y `stripe-test-webhook` en ese entorno y dar de alta el webhook de prueba. Eventos requeridos: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`, `refund.created`, `refund.updated`, `charge.dispute.created`, `charge.dispute.updated` y `charge.dispute.closed`.
3. Tras superar la prueba de Stripe, coordinar el cambio de frontend y las migraciones en una misma ventana. Aplicar en orden admisión → acceso → Checkout, recargar el esquema de la API y publicar el frontend correspondiente. Un cliente antiguo deberá recargar para usar el nuevo contrato de asignación.
4. Si hay que detener el cobro, deshabilitar solo la función que abre nuevos Checkouts y mantener el webhook para conciliar pedidos pendientes. Para revertir la admisión sin perder inscripciones, activar `enrollment_open` de Celador en una transacción.
5. Para revertir completamente la cuota, restaurar en una ventana coordinada el frontend anterior y las definiciones de RPC, los permisos y los modos de seguridad del commit base. Quitar el trigger `commercial_charge_assignments` en la misma transacción que restaura las antiguas vías. Conservar las tablas de pedidos, conciliación y concesiones privadas. Mantener los registros de cuotas e historial para verificar y recuperar el servicio. La copia restaurada se reserva para un fallo de datos y no se usa como sustituto de una reversión de código.

Intervención del propietario para la prueba de pago: habilitar un sandbox Stripe y cargar la clave de prueba y el secreto de firma en el entorno aislado. Las credenciales se cargan por un canal seguro. La publicación comercial conserva los pendientes de copia, privacidad y soporte de ELI-23.

[Stripe Checkout](https://docs.stripe.com/checkout/fulfillment) · [Webhooks](https://docs.stripe.com/webhooks) · [Migraciones Supabase](https://supabase.com/docs/guides/deployment/database-migrations)
