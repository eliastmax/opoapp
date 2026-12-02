# Publicación y reversión del banco V6 de Auxiliar SMS

ELI-102. La migración instala el mecanismo de mantenimiento. Cargar el banco es una operación posterior, reservada a `postgres`, con autorización expresa de Dirección y copia recuperable. La migración y el repositorio contienen el procedimiento y las pruebas. El ZIP aprobado, el CSV, los datos de ensayo y los informes con respuestas se custodian fuera del repositorio.

El programa examinable corresponde al [BORM de 7/10/2021, anuncio 6104](https://www.borm.es/services/anuncio/ano/2021/numero/6104/pdf). La [convocatoria de 18/12/2025, anuncio 6133](https://www.borm.es/services/anuncio/ano/2025/numero/6133/pdf) remite a ese programa y su base 10 exige los textos y la normativa vigentes al realizar el examen. El procedimiento carga las decisiones editoriales aprobadas con su contenido y sus referencias.

## Ensayo aislado

Partir de dos bases PostgreSQL 17 desechables con el esquema pre-V6 del proyecto y las funciones y ACL equivalentes a producción. La primera sirve para la publicación y reversión completas. La segunda permite ensayar sesiones concurrentes. Desde una carpeta privada, con `PG*` apuntando a la base aislada correspondiente, generar el CSV e importar el catálogo y los usuarios de prueba.

```bash
umask 077
python3 "${REPO}/supabase/audits/eli102/prepare_bundle.py" "${ARCHIVO_APROBADO}" bundle.csv
python3 "${REPO}/supabase/audits/eli102/prepare_rehearsal.py" "${ARCHIVO_APROBADO}" rehearsal.csv
psql -X -v ON_ERROR_STOP=1 -f "${REPO}/supabase/audits/eli102/seed_rehearsal.sql"
psql -X -1 -v ON_ERROR_STOP=1 -f "${REPO}/supabase/migrations/20261201161814_eli102_auxiliar_v6_catalog_release.sql"
```

Ejecutar `psql -X -f "${REPO}/supabase/audits/eli102/verify_release.sql"` en la primera base y `python3 "${REPO}/supabase/audits/eli102/verify_concurrency.py"` en la segunda. Ambas deben partir del catálogo recién cargado. La prueba utiliza las 4.437 preguntas del registro aprobado, los 24 temas, las relaciones pedagógicas aprobadas, usuarios e intentos ficticios y un catálogo de control de Celador. Los resultados incluyen recuentos y nombres de comprobaciones.

### Resultado del ensayo

Ejecución en PostgreSQL 17.12 con las definiciones relevantes comprobadas contra producción. Se utilizaron usuarios e intentos ficticios y se reprodujo el contrato de acceso con los roles del proyecto.

| Escenario | Resultado |
| --- | --- |
| Catálogo sin nueva exposición | 829 sucesores, 51 cambios ELI-45 en el mismo registro y una retirada |
| Un intento abierto nuevo | 830 sucesores, 50 cambios ELI-45 en el mismo registro y una retirada |
| Publicación y reversión con uso posterior | 4.437 → 4.436 → 4.437 activas. Una edición ya utilizada requirió versión de restauración |
| Historial, selección y progreso | 41 comprobaciones correctas, incluida la corrección histórica, la selección real, el repaso, V4, tests-first y el control Celador |
| Dos sesiones concurrentes | 4 comprobaciones correctas, incluido el rechazo de una selección obsoleta en READ COMMITTED y REPEATABLE READ |

## Preparación de la futura publicación

1. Asociar la migración revisada y el ZIP aprobado a ELI-102. Custodiar una copia recuperable y verificar la restauración en aislamiento. Conservar, como mínimo, catálogo activo e inactivo de Auxiliar, mappings, intentos, selecciones, estadísticas y estado de aprendizaje, con hora y punto de recuperación. Instalar la migración solo después de la autorización expresa. Usar una sesión PostgreSQL directa y privada.
2. Generar `bundle.csv` desde el archivo aprobado. El preparador comprueba el SHA-256 del archivo y conserva los cuatro paquetes de ELI-45. Mantener el fichero con permisos privados. Registrar el SHA-256 calculado por PostgreSQL de la representación JSONB. Usar ese valor explícito como `approved_sha256` en la publicación y en la reversión.
3. En una sesión de `psql`, con registro de parámetros sensibles desactivado, importar el fichero en una tabla temporal y comprobar el plan. El campo `new_grades_requiring_review` identifica únicamente preguntas ya señaladas en el cierre editorial que han adquirido calificaciones nuevas y carecen de un criterio de adjudicación aprobado. Resolver solo esas diferencias. Un archivo privado opcional para `--reconciliation` indexa los códigos afectados y contiene `grades` (los recuentos devueltos en el preflight), `proof` (referencia del dictamen) y, cuando se ha demostrado el error, `valid_answers` (letras válidas en el orden del catálogo archivado). Una lista vacía se reserva a preguntas sin ninguna opción válida. Aprovechar el registro aprobado para las 15 adjudicaciones existentes.
4. Vincular a ELI-102 la copia recuperable, la huella y la autorización final. La exposición se vuelve a leer durante la operación, por lo que el reparto entre edición en el mismo registro y sucesor puede cambiar desde el preflight. Una calificación material nueva sin resolución, una huella distinta o una colisión abortan la transacción.

```sql
\set ON_ERROR_STOP on
CREATE TEMP TABLE v6_input (payload jsonb);
\copy v6_input FROM 'bundle.csv' WITH (FORMAT csv)

BEGIN READ ONLY;
SELECT catalog_maintenance_private.v6_bundle_fingerprint(payload) FROM v6_input;
SELECT catalog_maintenance_private.auxiliar_v6_apply(payload,
  catalog_maintenance_private.v6_bundle_fingerprint(payload), false) FROM v6_input;
COMMIT;
```

### Aplicación autorizada

Con el mismo fichero cargado, introducir la huella aprobada como variable de `psql` y ejecutar las siguientes sentencias como un solo bloque.

```sql
BEGIN ISOLATION LEVEL READ COMMITTED;
SELECT catalog_maintenance_private.auxiliar_v6_apply(payload, :'approved_sha256', true)
FROM v6_input;
COMMIT;
```

La función lee respuestas y asignaciones, incluidas las abiertas, bajo un bloqueo de escritura breve. Si otra transacción ya está asignando o cerrando un test, falla con `55P03` y puede reintentarse desde una nueva transacción. Durante la operación las escrituras sobre esas tablas compartidas esperan. Los registros de Celador conservan sus datos y sus relaciones. Una selección que cruza el corte y pretende asignar un identificador retirado recibe `40001` y puede iniciarse de nuevo. Los intentos ya registrados siguen leyendo y calificándose con la versión que se les asignó.

Validar el resumen de la operación y la cobertura exacta. La suma de los cambios ELI-45 conservados en el mismo registro y los reconvertidos debe ser 51. El total activo esperado es 4.436, con un único duplicado retirado, 24 temas y sin pérdidas respecto al mínimo previo de seis preguntas por conocimiento. Comprobar el resultado, una selección nueva y, si existe, la lectura de un intento histórico de prueba. Registrar el resultado privado de `catalog_maintenance_private.auxiliar_v6_release` en ELI-102. Las claves antiguas y los resultados almacenados siguen disponibles. Solo el motor pedagógico omite calificaciones incompatibles con una adjudicación documentada.

### Reversión

Con autorización de reversión y la misma huella, ejecutar:

```sql
BEGIN ISOLATION LEVEL READ COMMITTED;
SELECT catalog_maintenance_private.auxiliar_v6_revert(:'approved_sha256');
COMMIT;
```

La reversión contrasta el estado publicado con el registro privado. Recupera el contenido anterior y las asignaciones pedagógicas. Si un registro editado por ELI-45 se ha asignado desde la publicación, recupera su contenido anterior con otro identificador y archiva el que vio el alumno. Archiva los sucesores y conserva las correcciones y resultados que los referencian. Verificar de nuevo las 4.437 preguntas activas, la cobertura anterior y el acceso a un intento V6. La reversión es una transición del catálogo. La migración y el registro de versiones deben permanecer instalados mientras existan referencias históricas.
