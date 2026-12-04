# ELI-23 · Alta y recuperación por código (revisión)

La opción `VITE_OPONEXUS_AUTH_EMAIL_CODE_REVIEW=enabled` es exclusivamente para la copia de revisión, con el proveedor de prueba configurado para mandar códigos. Su estado por defecto conserva el recorrido por enlaces, incluidos los enlaces de recuperación ya emitidos. No desplegar la opción activada ni modificar las plantillas reales desde este encargo.

En un backend de Auth aislado, las plantillas de **confirmación de alta** y **recuperación** deben incluir `{{ .Token }}` y no incluir enlaces, URL de confirmación, hash o píxeles. Texto mínimo de ejemplo para el entorno de prueba:

- Alta: «Tu código de confirmación de OpoNexus es: {{ .Token }}».
- Recuperación: «Tu código para cambiar la contraseña de OpoNexus es: {{ .Token }}».

El código se valida exclusivamente con Supabase Auth y nunca se registra. La confirmación de alta continúa por la transferencia existente. El cambio de contraseña utiliza una sesión separada no persistente y vuelve al acceso normal sin autenticar el navegador en la aplicación.

Comprobación de interfaz: compilar para Netlify con `VITE_SUPABASE_URL=https://auth.example.invalid`, una clave pública ficticia, `NITRO_PRESET=netlify` y el indicador activado. Servir en loopback con `node docs/review/eli25-premium-recap/serve-netlify-review.mjs .` y usar `ELI24_CHROMIUM=<binario local> python docs/review/eli23-auth/check-email-code-browser.py`. Repetir con el indicador apagado y `ELI23_AUTH_CODE_CHECK=off`. El navegador intercepta la API y bloquea la red externa. Esto acredita la interfaz y el contrato de llamadas, no la recepción en Brevo ni el comportamiento de proveeduría en el dominio final.

## Resultado en Windows · Auth real y correo local

Candidato `9c2021fdcb8888ed8670a002e382bbf92f440678`, compilado localmente y recorrido en Chromium a 390 px con Supabase Auth v2.199.0, PostgreSQL 17.12 y Mailpit 1.34.1 en red interna desechable. El tráfico de Auth del navegador llegó al servidor aislado; las consultas de datos de aplicación se simularon. Un alta y una recuperación, dos correos en el buzón local. Entrar antes de confirmar se rechazó; el código incorrecto se rechazó, la confirmación se retomó tras recargar, la contraseña nueva funcionó y la anterior no. La sesión de recuperación no se persistió en el navegador. Contenedores y red del ensayo eliminados. No hubo envíos a Brevo, acceso a producción ni cambios en la vista privada.
