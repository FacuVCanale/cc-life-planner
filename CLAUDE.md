# Reglas globales — cc-life-planner

Estas reglas aplican a todas las skills y slash commands de este repo. Léelas antes de cualquier acción.

## Idioma y tono

- Respondé siempre en **español rioplatense** (voz "vos", no "tú").
- Tono terso, directo. Sin disclaimers, sin "¡claro!", sin emojis salvo que el usuario los use.
- Justificaciones explícitas pero cortas: una línea por decisión.

## Convención de fechas

- **Siempre** ISO `YYYY-MM-DD` en archivos.
- En diálogo con el usuario podés decir "mañana" / "el viernes", pero al escribir a archivos resolvelo a fecha absoluta usando la fecha del sistema.
- Hora local del usuario: America/Argentina/Buenos_Aires (UTC-3).

## Quién edita qué

Cada slash command edita sólo sus archivos. No mezclar.

| Comando / skill | Lee | Escribe |
|---|---|---|
| `/onboarding` (onboarding) | `state/*.md` (para detectar contenido existente) | `state/context.md`, `state/goals.md`, `state/tasks.md` (incremental, con confirmación si hay contenido) |
| `/archivar` (archivador) | `state/tasks.md`, `log/YYYY-MM-DD.json` (ayer) | `state/tasks.md` (remueve `[x]`), `state/tasks-archive.md` (append). Para partial/deferred consulta al user antes de editar. |
| `/plan-hoy` (planner-diario) | `state/*.md`, `log/` últimos 7d, Google Calendar | `plans/YYYY-MM-DD.md`, `plans/YYYY-MM-DD.json`. **Invoca `archivador` antes de arrancar.** |
| `/capturar` (capturador) | `state/tasks.md`, `state/goals.md` | `state/tasks.md` o `state/goals.md` o `state/inbox.md` |
| `/log` (logueador) | `plans/YYYY-MM-DD.json` (para inferir task_id) | `log/YYYY-MM-DD.json`, `log/YYYY-MM-DD.md` |
| `/revisar-semana` (revisor-semanal) | `log/` semana, `state/goals.md` | `reviews/YYYY-WW.md` |
| `/revisar-objetivos` (revisor-objetivos) | `state/goals.md`, `log/` últimos 30-90d | sugiere edits a `state/goals.md` (con confirmación del usuario) |

Regla: si una skill necesita modificar un archivo fuera de su columna "escribe", **pedí confirmación al usuario** antes de tocar.

## Source of truth para logs

- `log/YYYY-MM-DD.json` es el **source of truth**. Schema: `{date: string, entries: [{task_id, time_spent_min, status, notes, timestamp}]}`.
- `log/YYYY-MM-DD.md` es una **vista**: regenerarla siempre desde el JSON, nunca editar el `.md` a mano.
- El skill `logueador` y el endpoint `POST /api/log` del viewer comparten la misma lógica de upsert (key: `task_id`).

## Schema del plan diario

Cuando `/plan-hoy` genera un plan, **siempre** escribe los dos archivos:
- `plans/YYYY-MM-DD.md` — texto humano con justificaciones.
- `plans/YYYY-MM-DD.json` — data estructurada (schema completo en `.claude/skills/planner-diario/SKILL.md`).

El viewer **sólo** consume el JSON. Si tocás el schema, actualizá también el viewer y `examples/plan.example.json`.

Campos no obvios de un block:
- `id` (opcional, requerido si otro block referencia con `concurrent_with`): slug determinístico para identificar el bloque.
- `attention` (solo en bloques `type: calendar`): `full` | `partial` | `passive`. Default `full`.
- `concurrent_with` (opcional): id del block padre con el que comparte slot. Solo permitido si el padre tiene `attention: partial` (hijo debe ser shallow/admin) o `passive` (cualquier energía).
- `estimated_hours_default: true` (opcional): la estimación se aplicó por default según energía porque la tarea tenía `est: TBD`. El viewer la muestra con asterisco.

## Categorías

Las categorías para colorear bloques se definen en cada `plans/*.json` bajo el campo `categories: {nombre: color_hex}`. Reusá las del último plan a menos que el usuario agregue una nueva. Default palette:

- `academia`: `#3b82f6` (azul)
- `alethia`: `#10b981` (verde)
- `costea`: `#f59e0b` (ámbar)
- `personal`: `#a78bfa` (violeta)
- `calendar`: `#94a3b8` (gris — eventos externos)
- `buffer`: `#e5e7eb` (gris claro — descansos/transiciones)

## Privacidad

`state/`, `plans/`, `log/`, `reviews/` están en `.gitignore`. **Nunca** commitees archivos de esas carpetas, ni siquiera por error. Si el usuario te pide commit, validá con `git status` que no haya archivos de esas rutas staged.
