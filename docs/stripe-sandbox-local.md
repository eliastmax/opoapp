# Stripe sandbox de OpoTest

El ensayo usa Checkout alojado en Stripe, las mismas funciones de OpoTest y PostgreSQL 17 desechable en loopback. El adaptador local reproduce únicamente las operaciones Auth y PostgREST que usan el pago, Ajustes, Historial y Resultados. Las consultas se ejecutan con los roles de PostgreSQL. La pasarela gestionada de Supabase queda fuera de la prueba local. Los datos y la cuenta son sintéticos. El proyecto Supabase alojado queda fuera del ensayo.

## Única intervención del propietario

Usa un sandbox existente en el selector de cuenta del [Dashboard de Stripe](https://dashboard.stripe.com/sandboxes). Autoriza el Stripe CLI con `stripe login` en un terminal privado con permiso para ese sandbox. Ejecuta el listener en ese mismo terminal, sin `--live`:

```bash
stripe listen --forward-to http://127.0.0.1:45321/functions/v1/stripe-webhook \
  --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,checkout.session.expired,charge.refunded,refund.created,refund.updated,charge.dispute.created,charge.dispute.updated,charge.dispute.closed
```

En un segundo terminal privado, desde la raíz del repositorio, carga la clave de API **del mismo sandbox** en `OPOTEST_STRIPE_TEST_KEY` y el secreto de firma que muestra **ese listener** en `OPOTEST_STRIPE_TEST_WEBHOOK_SECRET`. El proceso local lee ambos del entorno. Usa el gestor de secretos o, en Bash, entrada sin eco:

```bash
read -rsp 'Clave de API del sandbox: ' OPOTEST_STRIPE_TEST_KEY
printf '\n'
read -rsp 'Secreto de firma del listener local: ' OPOTEST_STRIPE_TEST_WEBHOOK_SECRET
printf '\n'
export OPOTEST_STRIPE_TEST_KEY OPOTEST_STRIPE_TEST_WEBHOOK_SECRET
```

Una clave restringida de prueba necesita crear y leer sesiones de Checkout y leer PaymentIntents, reembolsos y disputas. La devolución se ordena desde el Dashboard de Stripe en el sandbox. La configuración no necesita claves de Supabase alojado. Mantén ambos secretos fuera del chat, archivos del repositorio y capturas.

## Arranque local

Requiere Node 24, Bun 1.3.14 y Stripe CLI. Ejecutar como usuario normal, con los puertos 4177, 45321 y 45439 libres. Instalar las dependencias del repositorio con `bun install --frozen-lockfile`.

En el terminal privado que tiene los dos secretos:

```bash
qa_deps="$(mktemp -d)"
npm install --prefix "$qa_deps" --no-fund --no-audit embedded-postgres@17.12.0-beta.19
OPOTEST_QA_DEPENDENCIES="$qa_deps/package.json" node artifacts/commercial-v1/stripe-local.mjs
```

Aparecerán el correo y la contraseña generados para la cuenta QA local. El directorio de PostgreSQL es temporal y se elimina al interrumpir el proceso. El modo `--check` ejecuta las pruebas SQL y sale sin levantar el servidor HTTP. La reproducción excluye migraciones editoriales que requieren el corpus histórico y ajusta el orden de dos migraciones antiguas de incidencias según su dependencia.

En un terminal sin secretos de Stripe, arranca el frontend:

```bash
VITE_SUPABASE_URL=http://127.0.0.1:45321 \
  VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_fixture \
  SUPABASE_URL=http://127.0.0.1:45321 \
  SUPABASE_PUBLISHABLE_KEY=sb_publishable_fixture \
  bun run dev --host 127.0.0.1 --port 4177
```

## Recorrido y evidencia

1. Inicia sesión en [OpoTest local](http://127.0.0.1:4177/auth?mode=login) con la cuenta que muestra el proceso. [Historial](http://127.0.0.1:4177/historial) debe contener un test completado antes de comprar. La consulta [estado local](http://127.0.0.1:45321/__qa/state) devuelve plan, hora de activación y caducidad, número de concesiones, eventos e identificadores del pedido y del historial. Conserva el identificador inicial del test.
2. En [Ajustes](http://127.0.0.1:4177/ajustes#plan), abre el Checkout. Usa la [tarjeta de rechazo publicada por Stripe](https://docs.stripe.com/testing#declined-payments), una fecha futura y cualquier CVC válido. Verifica el rechazo en Checkout y plan Free. Un rechazo de tarjeta mantiene abierta la sesión de Stripe mientras el comprador pueda corregirla.
3. Pulsa volver desde Checkout. Verifica el mensaje de cancelación y plan Free. Reabre Checkout desde Ajustes.
4. Completa los 9,99 € con la [tarjeta Visa de prueba de Stripe](https://docs.stripe.com/testing#cards). Comprueba que la confirmación pasa a «Pago confirmado» y Ajustes a «Premium activo». En estado local debe haber una sola concesión y 90 días entre su inicio y su fin.
5. En los siguientes cinco minutos, ejecuta `curl -fsS -X POST http://127.0.0.1:45321/__qa/replay`. El proceso vuelve a entregar al mismo handler el evento de pago auténtico recibido del Stripe CLI, con el cuerpo y la firma originales guardados temporalmente en memoria. Verifica que la concesión sigue siendo única y que ambas fechas siguen iguales.
6. En el Dashboard del sandbox, usa el `payment_intent_id` del estado local para reembolsar el importe completo. Espera al evento y comprueba `fully_refunded`, `revoked_at` y plan `expired`.
7. Abre Historial y la corrección y comprueba que mantienen el mismo test anterior al pago. Registra estados, recuentos y referencias de prueba sin incluir claves ni payloads de Stripe.

Sin credenciales solo se puede comprobar el arranque y el rechazo seguro del Checkout. El pago, el rechazo por Stripe, la cancelación desde su pantalla, el reenvío firmado y el reembolso de un cargo real de sandbox requieren la autorización del propietario.
