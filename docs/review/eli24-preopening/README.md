# Preapertura técnica cerrada en Netlify
Este paquete solo sirve la portada. Está deliberadamente desconectado de Supabase; no permite comprobar una sesión, entrenamiento, cobro ni recibir un webhook. No sustituye a la prueba integral ni modifica la aplicación cuando el indicador está apagado.

En una copia limpia del commit, con las dependencias ya disponibles:
```sh
node docs/review/eli24-preopening/build-netlify-preopening.mjs
node docs/review/eli24-preopening/check-netlify-preopening.mjs
```

El control de compilación rechaza un backend que no sea el origen inerte, Free 20 y otros indicadores activos. El SSR solo permite GET/HEAD de portada y robots; el resto devuelve 404, incluso registro, checkout, funciones, páginas privadas y cualquier POST. Las respuestas SSR no se cachean, no instalan cookies y bloquean conexiones/formularios. Assets y robots llevan exclusión en el paquete. Estos controles no sustituyen el acceso privado al sitio.

Antes de publicar: confirmar en el proyecto Netlify definitivo privacidad para producción y previews, verificar que no hay autopublicación de otra rama, ejecutar el test sobre el artefacto exacto, desplegar solo ahí y comprobar sin sesión la URL predeterminada y la inmutable del despliegue. No cambiar DNS si alguna responde con contenido. Luego archivar valores y TTL web autoritativos de OVH, revisar destino exacto según el panel del sitio, y cambiar solo raíz y www. Verificar HTTPS, alias, denegación sin sesión en ambos, acceso del propietario y que correo y servidores DNS no han cambiado; revertir exclusivamente los registros web en caso de fallo. No añadir una URL de pruebas al Auth de producción; preparar redirecciones concretas para un corte posterior cuando se autorice y valide el flujo. No figuran credenciales ni datos de pruebas en este paquete.
