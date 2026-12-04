<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

# AGENTS.md — Protocolo común de OpoNexus

Reglas para cualquier agente de IA que trabaje en este repositorio, sea cual sea el proveedor. Este protocolo no depende de ninguna herramienta concreta: los archivos por herramienta (p. ej. `CLAUDE.md`) solo lo referencian. Si una instrucción de chat contradice este archivo, manda este archivo, salvo autorización expresa del propietario.

Fuentes de verdad: **código e historial → GitHub (`main`)** · **tareas, decisiones y estado → Linear (ELI-NN)** · **datos → Supabase** · **producción → el despliegue real, comprobado**. Una conversación antigua no prevalece sobre una comprobación actual.

## 1. Proyecto y comandos

- Repo `eliastmax/opoapp`. TanStack Start + React 19 + Supabase, con Bun.
- Proyecto Supabase correcto: `kimswvynzehmilqydcgz`. Existen proyectos antiguos descartados: no usarlos.
- Celador está congelado: no ampliarlo, pero conservar su catálogo e historiales.

```
bun install --frozen-lockfile
bun test
bun run typecheck      # tsc --noEmit
bun run check          # test + typecheck + build; es lo que ejecuta el CI
bun run lint           # informativo: aún no es obligatorio en el CI
```

## 2. Ejecutar una tarea ("Ejecuta ELI-NN")

Ejecutar una tarea por su identificador **no autoriza** fusionar, publicar, migrar ni activar cobros (§4).

1. Lee la tarea en Linear: objetivo, alcance, invariantes, criterios, nivel (§3) y autorizaciones.
2. Si falta información, consulta antes las fuentes existentes (Linear, repo, `docs/`, PR anteriores) y resuelve con autonomía las decisiones ordinarias, anotando el supuesto. Detente solo ante una ambigüedad **material** de alcance, seguridad, autorización o aceptación.
3. Preflight (solo lectura): SHA de `main`, ramas y PR existentes del ELI (reutilízalas) y migraciones recientes. Verifica el identificador del proyecto Supabase antes de cualquier actuación sobre su base de datos. Si hay diferencias materiales con la tarea, comunícalas antes de actuar.
4. **Si la tarea modifica el repositorio**: rama `eli-NN/<slug>` desde `main` (las ramas existentes no se renombran), implementación con pruebas, `bun run check`, PR (borrador en nivel 3) y tarea en In Review.
5. **Si no lo modifica** (investigación, producción académica local, revisión, diagnóstico de lectura): sin rama ni PR. Registra el entregable y sus evidencias en Linear para su aceptación.
6. Deja el handoff (§8) y detente.

Plantilla mínima de tarea en Linear (nivel 1 solo necesita objetivo, criterio y nivel):

```
Objetivo:
Nivel: 1 | 2 | 3
Alcance (incluido / excluido):
Invariantes:
Criterios de aceptación:
Autorizaciones: investigar / implementar / PR / fusionar / migrar / publicar
```

## 3. Niveles de control

El nivel es el **más alto que aplique**. En duda, sube de nivel. Es nivel 3 siempre: migraciones, RLS o grants, pagos, autenticación, intervención manual sobre datos reales de producción, operaciones gobernadas sobre datos de producción (importar o publicar bancos, hardening), borrado fuera del DML ordinario acotado en prueba y cambios en el acceso comercial. Cambiar las barreras del CI es nivel 2 o superior según su impacto.

| | Nivel 1 — pequeño | Nivel 2 — medio | Nivel 3 — crítico |
|---|---|---|---|
| Ejemplos | Texto, estilo, arreglo trivial | Pantalla, flujo, lógica local, DML ordinario acotado en prueba | Stripe, migración, auth, intervención manual sobre datos reales en producción |
| Tarea Linear | Objetivo y criterio | Completa | Completa, con invariantes y reversión |
| Si modifica el repo | Rama, PR y Quality | Rama, PR y Quality | Rama, PR en borrador y Quality |
| Pruebas | Básicas | Funcionales y regresión relacionada | Integrales; entorno aislado obligatorio |
| Revisión | Breve | Específica | Exhaustiva e independiente de la sesión ejecutora |
| Reversión | `git revert` | Documentada en la PR | Verificada; copia previa si afecta a datos |
| Fusión y publicación | Solo si la tarea lo autoriza expresamente | Solo si la tarea lo autoriza expresamente | Autorización expresa del propietario |

## 4. Permisos

Una autorización no implica la siguiente: investigar ≠ implementar ≠ preparar PR ≠ fusionar ≠ migrar ≠ publicar ≠ activar cobros. Dentro del alcance aprobado, resuelve con autonomía las decisiones ordinarias de implementación. El ejecutor no puede concederse autorizaciones ni bajar el nivel de una tarea modificándola en Linear.

Sin autorización expresa **no** puedes: fusionar una PR; aplicar migraciones o escribir en producción; publicar o activar cobros; contratar servicios de pago; borrar datos; cambiar ajustes del repositorio (visibilidad, protección de ramas, secretos); tocar otros proyectos; añadir paquetes a `minimumReleaseAgeExcludes` en `bunfig.toml`.

## 5. Git

- Nunca: `force push`, rebase, amend o squash de commits ya publicados, `reset --hard` como recuperación, commits directos a `main`.
- Si algo falla: commit correctivo en la misma rama, sin cerrar la PR ni borrar la rama. Rama atrasada: merge de `main` conservando el historial.
- El mensaje del commit incluye el ELI-NN. Toda rama sincronizada con Lovable debe quedar funcional.

## 6. Seguridad, datos y custodia

- **Secretos**: se permiten variables privadas en el entorno del servidor (p. ej. `SUPABASE_SERVICE_ROLE_KEY`) y archivos locales protegidos y excluidos de Git. Está prohibido exponerlos en código cliente, repositorio, conversaciones, logs y evidencias. El `.env` versionado solo contiene valores públicos.
- **Seguridad en servidor**: límites y derechos de acceso se comprueban en servidor (RPC y RLS), no solo en la interfaz. La interfaz no fabrica datos que el backend no proporciona.
- **RLS** en toda tabla nueva, con grants mínimos. Aislamiento por usuario (`auth.uid()`) y por oposición (`opposition_id`). Identidad de un tema: `opposition_id + subjectName + officialTopicNumber`, nunca `numero_tema` solo. El catálogo compartido no pertenece al alumno.
- **Preguntas ya contestadas**: no se edita en sitio enunciado, opciones ni clave si hubo exposición; se crea sucesor o versión. Los códigos de pregunta no se reutilizan.
- **DML**. DML ordinario acotado en entornos de prueba: nivel 2. Intervención manual sobre datos reales de producción: nivel 3. Ejecuta el DML ordinario por SQL. Las escrituras en producción requieren autorización expresa (§4).
- **Operaciones gobernadas y migraciones**. Las operaciones gobernadas son de nivel 3 y siguen su procedimiento específico. Las migraciones justificadas en la PR también son de nivel 3 y pueden incluir cambios de datos. `docs/governance/work-supabase-write-preflight.md` se aplica únicamente al trabajo gobernado de Celador para el que se creó. La escritura requiere su autorización correspondiente. Clasifica los scripts `bun run maintenance:*` según la operación que realizan. Para ejecutarlos, comprueba que la tarea autoriza expresamente esa operación.
- No edites a mano archivos marcados como generados (p. ej. `src/integrations/supabase/client.server.ts`). Mientras se use `@lovable.dev/vite-tanstack-config`, no añadas en `vite.config.ts` plugins que ya incluye.
- **Custodia**. GitHub privado es el destino del código y la documentación técnica. Linear registra decisiones y estado. Los expedientes académicos y los bancos se guardan en almacenamiento privado controlado. Las copias de seguridad se guardan cifradas. Queda prohibido subir a GitHub datos personales, secretos o copias de producción y añadir activos académicos sensibles al repositorio público.

## 7. Validación y aceptación

- Valida lo nuevo y las regresiones relacionadas (tests, sesión, historial, aislamiento entre usuarios y oposiciones), de forma proporcional al nivel.
- Toda evidencia indica **SHA, entorno** (local, aislado, preview o producción) y **qué se ejecutó y qué no**. Nunca declares PASS sobre lo no ejecutado: escribe "no verificado".
- Un bug se reproduce antes de corregirlo, y se corrige con el parche mínimo.
- Si se modificó el repo, Quality debe estar en verde **sobre el último commit** de la PR.
- Grados: diseñado → implementado → validado → aceptado → integrado → publicado → verificado en producción. Informa siempre en cuál estás.
- **Aceptación**. Dirección o el propietario comprueba directamente la tarea en Linear, el diff, el SHA, el CI de ese SHA, las evidencias, las dependencias con otras tareas y las limitaciones declaradas, según proceda. El informe del ejecutor es evidencia comunicada y requiere verificación directa. En nivel 3, la revisión la hace una sesión distinta de la ejecutora.
- Si la tarea no modificó el repositorio, se acepta por sus entregables y evidencias, sin exigir diff ni CI.

## 8. Handoff (comentario en la tarea de Linear al terminar o pausar)

```
HANDOFF ELI-NN
Estado: In Progress | In Review | Bloqueado
Rama / PR / SHA (si procede):
Checkpoint / lote / ubicación del expediente (trabajo académico sin PR):
Hecho:
Siguiente paso:
Pruebas: ejecutadas (entorno, SHA) · no ejecutadas
Decisiones tomadas:
Bloqueos (causa exacta, evidencia sin secretos, mínima actuación necesaria):
```

Una tarea no se cierra porque el agente haya terminado su intervención: se cierra cuando se cumplen sus condiciones de cierre.

## 9. Condiciones de parada

| Situación | Actuación |
|---|---|
| Falta información menor | Consultar las fuentes, resolver y anotar el supuesto |
| Decisión ordinaria de implementación | Resolverla; documentarla si importa |
| Siguiente bloque ya autorizado | Continuar |
| Ambigüedad material de alcance, seguridad, autorización o aceptación | Detenerse y preguntar |
| Necesidad fuera de alcance | Detenerse en esa parte y proponerla como tarea aparte |
| Problema sistemático que invalida el resultado | Detener la parte afectada e informar |
| Necesidad de credenciales privadas | Pedir la mínima intervención segura |
| Falla un procedimiento de escritura gobernado | STOP, sin reintentos en bucle; informar causa y evidencia |
| Trabajo completo | Entregar y detenerse. No iniciar auditorías ni mejoras nuevas |

No reabras trabajo aceptado salvo nueva evidencia material: cambio normativo, error demostrado, vulnerabilidad, pérdida de datos o defecto sistemático en usuarios reales.

## 10. Qué es instrucción y qué es barrera técnica

Este archivo contiene **instrucciones**, no barreras. Las restricciones fundamentales deben vivir también en GitHub y en los permisos reales. Se mantiene el CI actual (`bun run check`). Actualiza esta tabla cuando cambie el estado.

| Regla | Barrera técnica deseada | Estado |
|---|---|---|
| Nada directo a `main`, sin force push | Protección de ramas en GitHub | Pendiente. Verificado el 02/12/2026 |
| No fusionar código defectuoso | Quality como check obligatorio | Quality existe y está pendiente de hacerse obligatorio en `main`. Verificado el 02/12/2026 |
| Lint y formato | Medir el baseline antes de hacerlos obligatorios; sin correcciones masivas ni PR bloqueadas por deuda heredada | Pendiente |
| Sin secretos expuestos | Secret scanning y push protection | Por verificar |
| PR documentada | `.github/pull_request_template.md` | Plantilla versionada en el repositorio |
| Publicación crítica con permiso | Aprobaciones en el despliegue | Pendiente (depende del hosting) |
| Comandos git destructivos por parte del agente | Permisos o hooks de la herramienta | Opcional; no sustituye lo anterior |
