# ELI-24 · Evaluación → registro → Hoy

Ensayo local de Chromium a 390 px con la compilación real, PostgreSQL 17 desechable y confirmación de cuenta simulada. Se reutiliza el SQL del ensayo previamente acreditado: `fixture-schema.sql` es un soporte de prueba, no una migración ni un permiso de despliegue. Sin preguntas, cuentas, llaves ni correos reales.

Verifica que se mantienen los 7 aciertos de 10 en la cuenta confirmada y se muestran una vez tanto en Hoy como en Historial, también tras recargar. El servidor de prueba guarda la transferencia pero devuelve un error la primera vez; se reintenta por la entrada normal de autenticación con la misma cuenta. Las dos solicitudes resultan en una única fila, del titular confirmado, con resultado 7/10. No se asignaron preguntas autenticadas ni se creó un test ni una prueba Premium en la base aislada. El cupo nuevo no se consume al no existir asignaciones. Los indicadores de cupo, prueba Premium y documentos legales permanecen desactivados en esta compilación; no es prueba de Stripe, de correo real ni de un despliegue con esos indicadores activos.

## Reproducción

Desde la raíz, con las dependencias del repositorio ya instaladas y Chromium, Playwright, Node 24, OpenSSL y el PostgreSQL de ensayos disponible:

```sh
VITE_SUPABASE_URL=https://127.0.0.1:17943 \
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_isolated_fixture \
VITE_OPONEXUS_GUEST_UI=enabled VITE_OPONEXUS_LEGAL_RELEASE=disabled \
VITE_OPONEXUS_TRIAL_RELEASE=disabled VITE_OPONEXUS_FREE_QUOTA=disabled \
NITRO_PRESET=netlify node node_modules/vite/bin/vite.js build
ELI25_PG_TEST_DEPS=<dependencias locales de PostgreSQL> ELI24_CHROMIUM=<binario local> \
node docs/review/eli24-landing-compact/continuity/guest-transfer-db.mjs
```

El ensayo crea un certificado efímero y lo elimina junto con la base. Para grabar, definir `ELI24_RECORD_FRAMES` con un directorio autorizado vacío e interpretar el `timeline.txt` como entrada concat de FFmpeg. La grabación muestra exclusivamente datos ficticios.

Se corrigió un estado contradictorio detectado en la primera grabación: cuando hay una evaluación pero todavía no hay entrenamientos, Historial muestra «Aún no tienes entrenamientos», no «Tu historial está vacío». La prueba cubre esta distinción.

## Continuidad visual del registro

El formulario reutiliza la marca de la portada y muestra la continuidad solo en el alta procedente de la evaluación. No cambia la confirmación, las condiciones legales ni las reglas de guardado. Para comprobar alta normal y desde evaluación, entrada y recuperación, sirve la misma compilación con `node docs/review/eli25-premium-recap/serve-netlify-review.mjs "$PWD"` y ejecuta `ELI24_CHROMIUM=<binario local> python docs/review/eli24-landing-compact/continuity/check-auth-identity.py` desde la raíz. Verifica los tres tamaños, foco visible, CTA Digital Violet y ausencia de desbordamiento en alta. No envía correos.

## Separación de datos de dos cuentas

Ejecutar el mismo script de PostgreSQL con `--account-isolation` (sin compilar ni abrir el navegador). Monta en PostgreSQL desechable las políticas SQL del repositorio para el historial de tests y la personalización, más el contrato de evaluación de revisión. Cada cuenta ficticia del mismo catálogo obtiene solo sus propios datos, y el guardado de una valoración no altera la de la otra. Se comprueba que las cuentas no tienen acceso directo al almacenamiento privado de evaluaciones y que el servicio de revisión devuelve solo el historial del titular autenticado. No acredita configuración de producción ni cambia permisos de despliegue.

## Comprobación integrada del servidor de Netlify

El ensayo del navegador usa el servidor generado para Netlify de la misma compilación que la interfaz; no sustituye la ruta de evaluación por una llamada directa al módulo. Un transporte de prueba intercepta exclusivamente el origen sintético del backend en el proceso Node: el RPC se ejecuta en PostgreSQL desechable y Auth sigue simulado. No se resuelve ese origen por DNS ni se accede a servicios externos. La configuración de prueba tiene forma válida para el servidor real sin cambiar sus controles: con la evaluación apagada se recibe 503 y no hay llamadas al backend; con ella activa se verifica el camino normal desde la portada hasta Hoy e Historial. La pérdida de respuesta de la primera transferencia continúa simulándose después de que se guarda en la base.

Esta integración acredita compilación, servidor y esquema de revisión juntos. No demuestra que exista un backend de revisión alojado ni convierte el SQL de ensayo en migración. Free 20, la prueba Premium y documentos legales permanecen apagados en este ensayo; no es la vista privada final.

## Comprobar que los mecanismos de prueba no viajan con la compilación

Compila para Netlify con los indicadores de revisión, legales y comerciales apagados, sin variables del servidor de evaluación y con URL y clave pública de prueba sin acceso remoto. Desde la raíz, ejecuta `bash docs/review/eli24-landing-compact/continuity/check-no-fixture.sh`. Este control inspecciona el resultado compilado, incluidas las funciones: verifica marcadores conocidos de datos y adaptadores ficticios, arranque de la portada, evaluación cerrada sin configuración y ausencia de la ruta de confirmación simulada. Impide llamadas externas. Debe ejecutarse de nuevo sobre el artefacto exacto que se pretenda entregar; el control local no es una autorización de publicación.

## Cobertura de la muestra de evaluación

`guest-transfer-db.mjs --pool-coverage` instala en PostgreSQL desechable la base mínima sin filas (`fixture-base.sql`), la estructura y permisos de las tablas privadas V6 extraídos de su migración, y el esquema de evaluación de revisión (`fixture-schema.sql`). Los datos sintéticos se cargan aparte en el ejecutor. No se aplica la publicación V6.

La muestra vacía no ofrece evaluación. Un tema con diez preguntas elegibles puede empezar y genera diez posiciones; otro con nueve no puede rellenarse con preguntas sin fila de versión, retiradas o con datos que ya no coinciden con la huella aprobada. No se crea sesión vacía, el otro catálogo queda fuera y el estado de versión revertida cierra la disponibilidad. El requisito de versión es deliberadamente estricto en este candidato: la tabla de versiones refleja cambios, no todas las preguntas conservadas en V6. La cobertura de temas real exige un conjunto expresamente autorizado o una decisión sobre el criterio; no se presume a partir de este ensayo.

## Comprobar el selector y su alternativa cuando no hay muestra

Con la misma compilación habilitada para el ensayo de continuidad, ejecuta `guest-transfer-db.mjs --selector-browser` y las mismas variables locales de Chromium y PostgreSQL. Chromium a 390 px comprueba que únicamente se puede seleccionar e iniciar el tema con diez preguntas aptas que devuelve el servidor compilado; el tema insuficiente queda deshabilitado. En una segunda sesión sin temas habilitados, la portada no ofrece iniciar la evaluación y enlaza al registro normal, sin sugerir que se vaya a guardar una evaluación. No se repite el recorrido de alta y transferencia ni se usa ningún dato real.

## Combinación de portada comercial y evaluación

`bash docs/review/eli24-landing-compact/continuity/run-landing-integration.sh` (con las variables locales de Chromium y PostgreSQL anteriores) compila una única versión de Netlify con evaluación y oferta informativa visibles, sin cupo nuevo, activación Premium ni contratación. Chromium 390 px comprueba que la oferta solo aparece en la portada, que entrar al entrenamiento no arrastra publicidad y que salir y volver conserva la primera pregunta. Sin temas habilitados, la oferta sigue siendo informativa y la alternativa de la evaluación lleva al alta normal. El ensayo no usa alojamiento externo ni datos reales; no es una vista privada alojada ni el ensayo final de lanzamiento.

## Primer entrenamiento recomendado en Hoy

La evaluación guardada orienta el siguiente paso sin entrar en el motor ni en sus métricas. Si hay fallos observados y aún no consta un entrenamiento autenticado completado, se ofrece abrir Crear con el tema comprobado, siempre editable. No se asignan preguntas automáticamente, no se usan los fallos de invitado para la cola de repaso y un 10/10 no se presenta como dominio. Con actividad autenticada completada, desaparece la sugerencia inicial y prevalece la recomendación normal; el resultado de invitado sigue visible una sola vez. Un test abierto conserva su acción de continuar.

Tras compilar para el ensayo de continuidad, definir `ELI24_CHECK_STARTER=1` al ejecutar `guest-transfer-db.mjs`: la transferencia usa el servidor compilado y la base aislada; la evidencia posterior de actividad y progreso autenticados se simula en el navegador para comprobar el cambio de recomendación, no es otro ensayo de corrección ni de cálculo del motor. El cambio no toca V6.

## Una compilación local y una única cuenta de principio a fin

Ejecuta `bash docs/review/eli24-landing-compact/continuity/run-unified-local-review.sh` con las dependencias de navegador y PostgreSQL anteriores. El recorrido abre la oferta en portada, realiza las diez preguntas anónimas, confirma de forma simulada la cuenta nueva y entra en Hoy. Desde la navegación real recorre Personalización, Entrenar, Progreso, Ajustes/Premium e Historial. Confirma la evaluación en una sola fila y verifica que tras importar todavía no hay una prueba activa. No activa Free 20 ni crea un test autenticado.

La interfaz, el servidor Netlify y los SQL salen del mismo árbol. El servidor usa PostgreSQL desechable y el navegador remite todas las solicitudes del origen de la base a HTTPS local, con Auth simulado y sin conexiones a la cuenta real. El recorrido anterior de reintento tras pérdida de respuesta se mantiene como modo independiente; en este recorrido conjunto no se inyecta ese fallo. Es evidencia local, no una vista alojada. Antes de alojar el candidato se necesitan un entorno de datos aislado y un alcance de la vista privada aprobado; el soporte de ensayo nunca se envía en el paquete desplegado.

### Abrir la revisión manual

Desde un escritorio gráfico con las dependencias de este ensayo ya disponibles, ejecuta el mismo comando con `ELI24_REVIEW_INTERACTIVE=1`. Chromium abre la copia local en un perfil temporal. Tras preparar la cuenta ficticia mediante el recorrido anterior, se queda en **Hoy** para navegar por las pantallas autenticadas. Cierra la pestaña para finalizar y eliminar la base desechable. La alternativa sin escritorio es el recorrido automatizado, sin la opción interactiva.

La cuenta parte de una evaluación ficticia guardada de 7/10, sin Premium activo. Esta sesión permite revisar la interfaz y la continuidad; no valida un correo, un cobro ni una prueba real de Premium. No copies el enlace local a un navegador normal: el aislamiento está en el contexto de Chromium que abre el ejecutor y que redirige únicamente al servidor local; también bloquea los service workers. No se debe publicar la compilación ni el servidor de ensayo.

### Windows con Docker Desktop ya disponible

Usa una copia separada del repositorio. Requisitos probados: Windows x64, PowerShell, Node 24, Chrome, OpenSSL de Git para Windows, Python 3.12 y Docker Desktop en modo Linux con la imagen local `postgres:17.12-bookworm`. El ejecutor no descarga imágenes, no configura Docker y no usa WSL directamente. El módulo `pg` y Playwright se alojan solo en la copia de revisión, sin instalar otro navegador:

```powershell
bun install --frozen-lockfile --ignore-scripts
python -m pip install --target .review-python 'playwright==1.56.0'
New-Item -ItemType Directory -Path .review-node
Push-Location .review-node
try {
  Set-Content -LiteralPath package.json -Value '{"name":"oponexus-review-local","private":true}'
  bun add 'pg@8.16.3' --exact --ignore-scripts
} finally {
  Pop-Location
}
& .\docs\review\eli24-landing-compact\continuity\run-unified-local-review-windows.ps1 -BuildOnly
& .\docs\review\eli24-landing-compact\continuity\run-unified-local-review-windows.ps1
```

Para comprobar en modo automático sobre la compilación ya hecha, usa `-VerifyOnly`. El modo gráfico deja Hoy abierto con una cuenta ficticia. El contenedor nuevo tiene un nombre aleatorio, no monta datos del equipo, solo publica PostgreSQL en 127.0.0.1 y se elimina al cerrar normalmente la revisión. No abras otra sesión de ensayo mientras la primera esté en marcha. No se toca la aplicación publicada, los cobros ni el banco real.
