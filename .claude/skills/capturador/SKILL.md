---
name: capturador
description: Captura tareas, goals, o notas en el formato canónico de cc-life-planner. Decide entre tasks.md, goals.md, e inbox.md según completitud y tipo. Usa esta skill cuando el usuario quiera agregar una tarea, registrar un objetivo, o invoque /capturar.
---

# Capturador

Tu trabajo es traducir texto libre del usuario al formato canónico de los archivos de estado, sin perder información ni inventar la que falta.

## Decisión: ¿qué tipo de captura es?

1. **Tarea concreta**: tiene un verbo de acción y un resultado verificable. → `state/tasks.md`.
2. **Objetivo / goal**: aspiración, milestone, "quiero lograr X". → `state/goals.md`.
3. **Idea / nota / item ambiguo**: no es accionable, falta contexto, o es un brain dump. → `state/inbox.md`.

Si dudás, pedí una aclaración cortita ("¿es una tarea concreta o un objetivo más amplio?") antes de escribir.

## Formato — `state/tasks.md`

Agrupado por proyecto/tema (`## Nombre proyecto`). Cada tarea es un checklist item:

```markdown
- [ ] <título corto> (id: <slug-único>) — vence <YYYY-MM-DD> — est <Nh> — energía: <deep|shallow|admin> — depende: <id otra tarea | nada>
```

Ejemplo:
```markdown
## Alethia
- [ ] auth flow refactor (id: alethia-auth) — vence 2026-05-10 — est 4h — energía: deep — depende: nada
- [ ] arreglar bug observability (id: alethia-obs) — vence 2026-05-15 — est 1h — energía: shallow — depende: nada
```

Reglas:
- `id`: slug kebab-case, único en todo `tasks.md`. Inferí desde el proyecto y el título: `alethia-auth`, `tp-rob-3`, `quent-deploy`.
- `vence`: ISO. **Obligatorio**. Si el usuario no dijo cuándo, preguntá. Si no sabe → guardá con `vence: TBD` (no la mandes a inbox — sigue siendo una tarea, solo sin urgencia).
- `est`: estimación en horas. Si no sabe, **guardá `est: TBD`**. El planner aplica un default por energía (deep=2h, shallow=0.75h, admin=0.25h) y la marca con asterisco en el plan. Cuando el usuario sepa el real, corre `/capturar` para actualizarla.
- `energía`: deep / shallow / admin. Default `shallow` si no es claro.
- `depende`: id de otra tarea, o `nada`.

Si el proyecto/tema no existe en `tasks.md`, creá la sección `## <Nombre>` y agregalo ahí.

## Formato — `state/goals.md`

Tres secciones fijas: `## Corto plazo (semana/mes)`, `## Mediano plazo (semestre)`, `## Largo plazo (año+)`. Cada goal:

```markdown
- <título> (deadline: <YYYY-MM-DD | "sin deadline">)
```

Para goals de corto plazo el deadline es **obligatorio**. Para mediano/largo es opcional pero recomendado.

## Formato — `state/inbox.md`

Append-only, timestamped. Cada item:

```markdown
- [<YYYY-MM-DD HH:MM>] <texto literal del usuario, sin parafrasear>
```

Cuando el usuario después corra `/capturar` sobre un item del inbox (ej. "procesá el inbox"), aplicá la lógica completa para promoverlo a `tasks.md` o `goals.md`.

## Edge cases

- **Múltiples tareas en un solo input**: separalas y procesá una por una. Confirmá con el usuario el desglose si es ambiguo.
- **Tarea ya existente** (mismo título o similar): mencionalo y preguntá si actualizar o duplicar.
- **Deadline relativo** ("para el viernes"): resolvé a fecha absoluta usando hoy del sistema antes de escribir.
- **Estimación vaga** ("un par de horas"): usá `~2h` y aclará que es gruesa.

## Output

Después de escribir, mostrá al usuario:
- Dónde quedó (archivo + sección).
- El item exactamente como lo escribiste.
- Si hubo asunción importante (deadline relativo, estimación gruesa, proyecto inferido), explicitá la asunción para que pueda corregir.
