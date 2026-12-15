# cc-life-planner

Sistema de planning personal con Claude Code. Organiza proyectos, milestones con resultado finito y sus tareas, y distingue lo obligatorio de lo que podés adelantar. El modelo y el formato de `state/tasks.md` están en [docs/PROYECTOS.md](docs/PROYECTOS.md).

Incluye un viewer web local que muestra el plan del día como timeline tipo Google Calendar, permite cargar tiempos reales por tarea, y muestra estadísticas de los últimos 30 días (planificado vs real, por categoría, por día de la semana).

## Cómo funciona

1. Vos mantenés tres archivos en `state/`: `tasks.md` (proyectos, milestones y tareas; Bandeja al final), `goals.md` y `context.md`. Cada milestone tiene prioridad: `tengo que`, `debería` o `puedo adelantar`. Hay un tope de 6 milestones `tengo que`, incluidos los que están en espera; vos decidís cuál baja si necesitás agregar otro.
2. A la mañana corrés `/plan-hoy` → genera `plans/YYYY-MM-DD.{md,json}` con próximas acciones de `tengo que` activos y vencimientos duros de los próximos 7 días o atrasados. También trae todos los hábitos diarios de `context.md` como MUST-DO marcados `[Hábito]`, incluso sin milestones obligatorios: no son tareas ni consumen el tope de 6. Las esperas/bloqueos van a alertas con responsable y fecha de inicio. `/plan-hoy adelantar` agrega acciones de `debería` y después `puedo adelantar`, sin repetir lo obligatorio y conservando los hábitos.
3. Durante el día, abrís `localhost:5173` (viewer) o usás `/log` desde el chat para registrar cuánto tardaste en cada tarea.
4. La revisión compara estimaciones con tiempos reales cuando hay datos suficientes por categoría; no inventa una duración para cada acción.
5. Una vez por semana corrés `/revisar-semana`; una vez por mes `/revisar-objetivos`.

## Setup

```bash
gh repo clone <tu-fork-o-este-repo> cc-life-planner
cd cc-life-planner
claude
```

Adentro de Claude Code, corré:

```
/onboarding
```

Te lleva paso a paso por las preguntas necesarias para poblar `state/context.md`, `state/goals.md` y `state/tasks.md`. ~10 minutos. Después corré `/plan-hoy` y ya tenés tu primer plan.

Para el viewer (en otra terminal):

```bash
node viewer/serve.js
# abrí http://localhost:5173
```

### Setup manual (alternativa)

Si preferís editar los archivos vos:

```bash
cp examples/tasks.example.md state/tasks.md
cp examples/goals.example.md state/goals.md
cp examples/context.example.md state/context.md
# editá cada uno con tu data real
```

## Comandos

| Comando | Qué hace |
|---|---|
| `/onboarding` | Guía interactiva paso a paso para poblar `state/` desde cero. Empezá por acá. |
| `/plan-hoy [adelantar] [YYYY-MM-DD]` | Contesta qué tenés que hacer; con `adelantar`, agrega qué podés adelantar. Escribe `plans/*.md` y `plans/*.json`. |
| `/capturar <texto>` | Ubica la acción en un milestone; confirma prioridades propuestas y respeta el tope. Lo que falta ubicar queda en `## Bandeja` de `tasks.md`. |
| `/archivar` | Archiva tareas hechas; pregunta si un milestone sin tareas se cierra o tiene próxima acción nueva. |
| `/log [texto]` | Registra avance del día en `log/YYYY-MM-DD.json`. |
| `/revisar-semana` | Revisión semanal: avance vs objetivos, sugerencias para la semana siguiente. |
| `/revisar-objetivos` | Revisión mensual/trimestral de `goals.md`. |

## Skills

Las skills viven en `.claude/skills/` y contienen la metodología que Claude Code usa cuando se invoca cada comando. El formato del plan está en [plan-schema.md](.claude/skills/planner-diario/references/plan-schema.md). El tablero conserva cinco secciones: fijos con hora, MUST-DO sin hora, carriles (vacíos salvo pedido de adelantar), alertas y próximos anclas.

Las tareas hechas se guardan con su línea en `state/tasks-archive.md`; los milestones cerrados, con encabezado y metadata completos. Los milestones pausados viven en `state/tasks-pausadas.md`. El detalle y la historia van a la nota del vault vinculada por `nota:`; su sección `## Tasks activas` se deriva de los milestones que la referencian. `task-module-map.json` es histórico y no interviene en las skills.

## Control y limpieza de tareas

- `python3 scripts/control-tareas.py` marca lo que quedó viejo en `state/tasks.md`: issues cerrados, PRs que nombran una tarea, `depende:` rotos, vencidas, esperas largas y milestones sin `cierra cuando:`. No usa LLM ni escribe nada. `/plan-hoy` lo corre al empezar.
- `scripts/limpieza-semanal.sh` corre los domingos a las 06:00 de Londres y deja `reviews/limpieza-semanal-YYYY-MM-DD.md` para aprobar (skill `limpieza-semanal`). `--dry-run` dice qué decidiría ahora. Se instala copiando `scripts/launchd/com.facu.planner-limpieza-semanal.plist` a `~/Library/LaunchAgents/` y corriendo `launchctl bootstrap gui/$(id -u)` con esa ruta. Log en `~/Library/Logs/planner-limpieza-semanal.log`.
- Tests: `python3 -m unittest discover -s scripts/tests`.

## Integración Google Calendar

`/plan-hoy` lee tus eventos del día vía MCP de Google Calendar (si está configurado) y los respeta como bloques inamovibles. La primera vez que corrás, te va a pedir autenticar.

## Estructura

```
state/      tasks.md, goals.md, context.md,            (gitignored)
            tasks-archive.md, tasks-pausadas.md
plans/      YYYY-MM-DD.{md,json}                        (gitignored)
log/        YYYY-MM-DD.{json,md}                        (gitignored)
reviews/    YYYY-WW.md                                  (gitignored)
examples/   templates con data falsa                    (commiteado)
viewer/     server Node + frontend vanilla              (commiteado)
.claude/    commands + skills                           (commiteado)
```

## Privacidad

Todos los archivos con tu data personal (`state/`, `plans/`, `log/`, `reviews/`) están en `.gitignore`. El repo es público pero tu data nunca se sube. Sólo se commitean templates, código del viewer, y skills.

## Sync entre dispositivos (opcional)

La data operacional sincroniza por Google Drive vía rclone: `./scripts/drive-sync.sh pull` al empezar un workflow y `./scripts/drive-sync.sh push` al terminar. Las notas del vault viven en el vault; no hace falta mover la data operacional. Ver [`docs/SYNC.md`](docs/SYNC.md).
