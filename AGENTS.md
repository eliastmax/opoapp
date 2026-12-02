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

Reglas para cualquier agente de IA que trabaje en este repositorio (ChatGPT/Work, Claude Code u otros). Si una instrucción de chat contradice este archivo, manda este archivo, salvo autorización expresa del propietario.

Fuentes de verdad: **código y historial → GitHub (`main`)** · **tareas, decisiones y estado → Linear (ELI-NN)** · **datos → Supabase** · **producción → el despliegue real, comprobado**. Una conversación antigua no prevalece sobre una comprobación actual.

## 1. Proyecto y comandos

- Repo `eliastmax/opoapp`. TanStack Start + React 19 + Supabase, gestionado con Bun.
- Proyecto Supabase correcto: `kimswvynzehmilqydcgz`. Existen proyectos antiguos descartados: no usarlos.
- Celador está congelado: no ampliarlo, pero conservar su catálogo e historiales.

```
bun install --frozen-lockfile
bun test
bun run typecheck      # tsc --noEmit
bun run lint
bun run check          # test + typecheck + build; es lo que ejecuta el CI
```

## 2. Ejecutar una tarea (basta con "Ejecuta ELI-NN")

1. Lee la tarea en Linear: objetivo, alcance, invariantes, criterios de aceptación, nivel (§3) y autorizaciones.
2. Si falta objetivo, alcance o criterios, **no inventes**: pregunta en un comentario de la tarea y detente.
3. Preflight (solo lectura): SHA actual de `main`, ramas y PR existentes de ese ELI (reutilízalas), migraciones recientes. Verifica el identificador del proyecto Supabase antes de cualquier actuación sobre su base de datos. Si hay diferencias materiales con la tarea, comunícalas antes de actuar.
4. Si la tarea requiere cambios en el repositorio, usa una rama `eli-NN/<slug>` desde `main`.
5. Ejecuta la tarea dentro del alcance y comprueba sus entregables. Si modificas el repositorio, ejecuta `bun run check`.
6. Si modificaste el repositorio, abre la PR (borrador si es nivel 3). Pasa la tarea a In Review y deja el handoff (§8).
7. Detente. No fusiones sin autorización (§4).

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

El nivel es el **más alto que aplique**. En duda, sube de nivel. Es nivel 3 siempre: migraciones, RLS o grants, pagos, autenticación, escritura en datos de producción, publicación de bancos de preguntas, borrado fuera del DML ordinario acotado en prueba y cambios en el acceso comercial.

| | Nivel 1 — pequeño | Nivel 2 — medio | Nivel 3 — crítico |
|---|---|---|---|
| Ejemplos | Texto, estilo, arreglo trivial | Pantalla, flujo, lógica local, DML ordinario acotado en prueba | Stripe, migración, auth, intervención manual sobre datos reales en producción |
| Tarea Linear | Objetivo y criterio | Completa | Completa, con invariantes y reversión |
| Rama, PR y Quality, si hay cambios en el repositorio | Sí | Sí | Sí, PR en borrador |
| Pruebas | Básicas | Funcionales y regresión relacionada | Integrales; entorno aislado obligatorio |
| Revisión | Breve | Específica | Exhaustiva e independiente del ejecutor |
| Reversión | `git revert` | Documentada en la PR | Verificada; copia previa si afecta a datos |
| Fusión y publicación | Delegable por el propietario en la tarea | Según el alcance de la tarea | Autorización expresa |

## 4. Permisos

Una autorización no implica la siguiente: investigar ≠ implementar ≠ preparar PR ≠ fusionar ≠ migrar ≠ publicar ≠ activar cobros. Dentro del alcance aprobado, resuelve con autonomía las decisiones ordinarias de implementación. El ejecutor no puede concederse autorizaciones ni bajar el nivel de una tarea modificándola en Linear.

Sin autorización expresa **no** puedes:

- fusionar una PR;
- aplicar migraciones o escribir en producción;
- publicar una versión o activar cobros;
- contratar servicios de pago;
- borrar datos fuera del DML ordinario acotado en entornos de prueba;
- cambiar ajustes del repositorio (visibilidad, protección de ramas, secretos);
- tocar otros proyectos;
- añadir paquetes a `minimumReleaseAgeExcludes` en `bunfig.toml`.

## 5. Git

- Nunca: `force push`, rebase, amend o squash de commits ya publicados, `reset --hard` como recuperación, commits directos a `main`.
- Si algo falla: commit correctivo en la misma rama. No cierres la PR ni borres la rama para empezar de cero.
- Rama atrasada: merge de `main` conservando el historial.
- El mensaje del commit incluye el ELI-NN. Toda rama sincronizada con Lovable debe quedar funcional.

## 6. Seguridad y datos

- **Secretos**: nunca en chats, commits, logs, capturas ni evidencias. `.env` solo contiene claves públicas. `SUPABASE_SERVICE_ROLE_KEY` solo existe en el entorno del servidor.
- **Seguridad en servidor**: límites y derechos de acceso se comprueban en servidor (RPC y RLS), no solo en la interfaz. La interfaz no fabrica datos que el backend no proporciona.
- **RLS** en toda tabla nueva, con grants mínimos. Aislamiento por usuario (`auth.uid()`) y por oposición (`opposition_id`). Identidad de un tema: `opposition_id + subjectName + officialTopicNumber`, nunca `numero_tema` solo. El catálogo compartido no pertenece al alumno.
- **Preguntas ya contestadas**: no se edita en sitio enunciado, opciones ni clave si hubo exposición; se crea sucesor o versión. Los códigos de pregunta no se reutilizan.
- **DML**. DML ordinario acotado en entornos de prueba: nivel 2. Intervención manual sobre datos reales de producción: nivel 3.
- **Escritura en Supabase**: seguir `docs/governance/work-supabase-write-preflight.md`. DML por SQL; migraciones solo para esquema. Si el preflight falla, STOP con `WORK_CONNECTOR_WRITE_PATH_BLOCKED`.
- Los scripts `bun run maintenance:*` son de mantenimiento de datos: trátalos como nivel 3, salvo cuando la actuación se limite a DML ordinario acotado en un entorno de prueba.
- No edites a mano archivos marcados como generados (p. ej. `src/integrations/supabase/client.server.ts`). Mientras se use `@lovable.dev/vite-tanstack-config`, no añadas en `vite.config.ts` plugins que ya incluye.

## 7. Validación y aceptación

- Valida lo nuevo y las regresiones relacionadas (tests, sesión, historial, aislamiento entre usuarios y oposiciones), de forma proporcional al nivel.
- Toda evidencia indica **SHA, entorno** (local, aislado, preview o producción) y **qué se ejecutó y qué no**. Distingue prueba simulada, aislada y real.
- Nunca declares PASS sobre lo no ejecutado: escribe "no verificado".
- Un bug se reproduce antes de corregirlo, y se corrige con el parche mínimo.
- Quality debe estar en verde **sobre el último commit** de la PR.
- Si la tarea no modificó el repositorio, se acepta por sus entregables y evidencias, sin exigir diff ni CI.
- Grados: diseñado → implementado → validado → aceptado → integrado → publicado → verificado en producción. Informa siempre en cuál estás.

## 8. Handoff (comentario en la tarea de Linear al terminar o pausar)

```
HANDOFF ELI-NN
Estado: In Progress | In Review | Bloqueado
Rama / PR / SHA:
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
| Error pequeño dentro del alcance | Corregirlo y seguir |
| Decisión ordinaria de implementación | Resolverla; documentarla si importa |
| Siguiente bloque ya autorizado | Continuar |
| Necesidad fuera de alcance | Detenerse en esa parte y proponerla como tarea aparte |
| Problema sistemático que invalida el resultado | Detener la parte afectada e informar |
| Necesidad de credenciales privadas | Pedir la mínima intervención segura |
| Preflight de Supabase fallido | STOP, sin reintentos en bucle |
| Trabajo completo | Entregar y detenerse. No iniciar auditorías ni mejoras nuevas |

No reabras trabajo aceptado salvo nueva evidencia material: cambio normativo, error demostrado, vulnerabilidad, pérdida de datos o defecto sistemático en usuarios reales.

## 10. Qué es instrucción y qué es barrera técnica

Este archivo contiene **instrucciones**, no barreras. Las restricciones fundamentales deben vivir también en GitHub y en los permisos reales. Actualiza esta tabla cuando cambie el estado.

| Regla | Barrera técnica deseada | Estado |
|---|---|---|
| Nada directo a `main`, sin force push | Protección de ramas en GitHub | Pendiente. Verificado el 02/12/2026 |
| No fusionar código defectuoso | Quality como check obligatorio | Quality existe y está pendiente de hacerse obligatorio en `main`. Verificado el 02/12/2026 |
| Lint y formato | Añadir a `quality.yml` | Pendiente |
| Sin secretos expuestos | Secret scanning y push protection | Por verificar |
| PR documentada | `.github/pull_request_template.md` | Plantilla versionada en el repositorio |
| Publicación crítica con permiso | Aprobaciones en el despliegue | Pendiente (depende del hosting) |
| Comandos git destructivos por parte del agente | Permisos o hooks de la herramienta | Opcional; no sustituye lo anterior |
