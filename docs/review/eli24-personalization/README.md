# ELI-24 · Personalización máxima (rama de revisión)

Recuperación adaptada de la pantalla dedicada y mapa compacto conservados en el parche de refinamiento final. Entrada voluntaria y secundaria desde Hoy, solo para Auxiliar SMS, sin puerta Premium. Conserva el contrato `preparation_profiles` / `topic_self_assessments` / `save_preparation_profile`; no instala tablas, no escribe resultados de tests y no altera el inicio de la prueba.

Al pulsar una valoración se guarda únicamente ese tema, conservando el resto del perfil y las valoraciones previas. Antes se confirma la oposición activa y se lee el perfil actual. El 0 cuenta como una valoración propia; saltar un tema no escribe nada. El 100 anterior se muestra en su opción equivalente sin reescribirlo. El mapa y el contador son declarados por la persona y nunca equivalen al dominio medido. Se muestra el error sin avanzar ni afirmar que se guardó; se puede reintentar o salir. No se inventan días de práctica, tamaño de sesión ni fecha. No se completa automáticamente un perfil que requiere esos datos ni se promete un cambio inmediato en las recomendaciones. La invitación tras un primer entrenamiento y la integración del motor quedan fuera de este bloque.

## Comprobar en aislamiento

`bun test src/lib/__tests__/personalization-review.test.ts src/lib/__tests__/eli99-tests-first-shell.test.ts`; TypeScript y compilación local siguiendo el [ensayo Premium](../eli25-premium-recap/README.md). Dejar sus tres indicadores comerciales apagados y usar `VITE_OPONEXUS_PERSONALIZATION_REVIEW=enabled` solo en la copia de prueba.

Arrancar el servidor local de revisión (puerto 17895) y ejecutar `python docs/review/eli24-personalization/check-mobile.py` con Python Playwright y Chromium disponibles. Con `PERSONALIZATION_SHOT` se guarda una captura local. Repetir con el indicador apagado y `PERSONALIZATION_OFF=1` para comprobar que no se ofrece la pantalla ni se consulta el perfil de preparación. El navegador intercepta la API y bloquea la red externa. El ensayo no acredita permisos de un Supabase real ni sustituye la aceptación integral.

## Regresión editorial de Hoy

Sobre compilación local con comercio apagado, ejecutar el mismo ensayo con `TODAY_EDITORIAL=needs_reinforcement`, `TODAY_EDITORIAL=not_evaluated` y `TODAY_EDITORIAL=mastered`. Cada caso suministra su evidencia sintética a la API; el navegador comprueba el texto contextual y conserva la acción funcional de iniciar o configurar. No se toca el motor ni se exige la opción de personalización.

## Recorrido autenticado integrado

Usa la misma compilación Netlify y el mismo Chrom­ium aislado que el ensayo principal, con `VITE_OPONEXUS_PERSONALIZATION_REVIEW=enabled`, `VITE_OPONEXUS_TRIAL_RELEASE=enabled` y `VITE_OPONEXUS_GUEST_UI=enabled`. Deja `VITE_OPONEXUS_FREE_QUOTA` y todas las opciones de publicación apagadas. Ejecuta `REVIEW_AUTHENTICATED_JOURNEY=1 python docs/review/eli24-personalization/check-mobile.py`. En este modo el navegador intercepta las solicitudes y solo usa una cuenta inventada; no contacta Supabase, Stripe ni correo. No desplegar la compilación.

El itinerario usa la navegación real: Hoy → Entrenar → Progreso → Historial → Hoy → Personalización → Hoy → Ajustes (estado Premium) → Hoy. Comprueba el historial de un entrenamiento, la evaluación importada una sola vez, la recomendación de Hoy a partir de actividad autenticada, la valoración inicial intacta y la prueba simulada activa. Acota Historial a la cuenta y oposición, y Ajustes a la cuenta, también en las claves de caché. Es una comprobación conjunta del cliente con API simulada, no acredita permisos alojados, caducidad contractual ni la vista privada alojada del candidato.

## Invitación después del primer entrenamiento

Con la opción de personalización de revisión activa, el primer resultado autenticado del titular que tiene respuestas reales ofrece un acceso opcional a la valoración. No interrumpe bloques guiados, no se muestra en un resultado posterior o vacío, y no reabre una valoración ya empezada o terminada. Consulta solo el primer identificador elegible de esa cuenta y oposición. El aviso se recuerda al mostrarse por cuenta y navegador; tras omitirlo queda el acceso de Hoy. Si el navegador no puede guardar la marca, el aviso no aparece. No se escribe progreso ni se inicia Premium.

Ejecutar el recorrido autenticado anterior con `CHECK_FIRST_RESULT_INVITE=1`: verifica primer y segundo resultado, enlace voluntario, omisión, recarga y acceso persistente en Hoy. API simulada; no requiere servicios ni credenciales reales.
