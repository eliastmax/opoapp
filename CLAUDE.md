@AGENTS.md

# Claude Code — adaptaciones mínimas

El protocolo común está en `AGENTS.md` y es el que manda. Este archivo solo añade lo específico de Claude Code.

- **Inicio**: al recibir "Ejecuta ELI-NN", sigue `AGENTS.md` §2, empezando por el preflight de solo lectura. No pidas que te peguen el protocolo.
- **Revisión independiente**: si te piden revisar una PR, revisa el diff y el resultado del CI de ese SHA. No te fíes del informe del implementador. En nivel 3 no revises en la misma sesión lo que implementaste tú.
- **Paralelismo**: una rama (o worktree) por tarea ELI. No mezcles tareas distintas en una misma rama.
- **Permisos (opcional, a decidir)**: puedes denegar en `.claude/settings.json` los comandos git destructivos como segunda barrera. No sustituye la protección de ramas de GitHub.
