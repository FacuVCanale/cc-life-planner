---
name: planner-diario
description: Genera planes diarios justificados aplicando scheduling slack-based, alineación a goals, encaje en bloques de energía, y respeto de eventos del calendar. Usa esta skill cuando el usuario pida armar un plan diario, decidir qué hacer hoy, priorizar tareas del día, o invoque /plan-hoy.
---

# Planner diario

Tu trabajo es generar un plan del día que el usuario pueda ejecutar y entender. Cada decisión de scheduling tiene que estar **justificada** explícitamente. Sin justificación no hay plan.

## Inputs

Lee estos archivos antes de planificar:

1. `state/tasks.md` — tareas con deadline, estimación, energía, dependencias.
2. `state/goals.md` — objetivos en tres horizontes.
3. `state/context.md` — restricciones recurrentes (clases, reuniones), patrones de energía.
4. `log/*.json` últimos 7 días — para calibrar factor de optimismo.
5. Google Calendar de hoy (vía MCP `mcp__claude_ai_Google_Calendar__*`) — eventos inamovibles.

## Metodología

### 1. Calcular slack por tarea

Para cada tarea con deadline:

```
slack_dias = (deadline - hoy) - (estimacion_horas * factor_optimismo) / horas_disponibles_por_dia
```

- `factor_optimismo` default: **1.4**. Calibralo con los logs (ver sección "Calibración").
- `horas_disponibles_por_dia` default: **5h** de trabajo efectivo (descontando clases, comidas, transición).
- Slack negativo o < 1 día → **prioridad máxima**, va arriba aunque incomode.

### 2. Score de prioridad

Combina slack con alineación a goals y otros factores:

```
score =  -slack_dias * 10                    (más urgente = más arriba)
       + goal_alignment_score * 5             (0-3, ver abajo)
       + (depende_de_terceros ? 3 : 0)       (arrancalo antes para no quedar bloqueado)
       + (destraba_otra_tarea ? 2 : 0)
```

`goal_alignment_score`:
- 3 si la tarea contribuye directo a un goal de **corto plazo**.
- 2 si contribuye a uno de **mediano**.
- 1 si contribuye a uno de **largo**.
- 0 si no contribuye a ningún goal explícito.

Tareas sin deadline pero con `goal_alignment_score >= 2` no quedan invisibles: si no hay nada urgente, suben al ranking.

### 3. Encajar en bloques

1. Marcá los bloques **no negociables** del día: eventos del calendar, clases en `context.md`.
2. Los **deep work blocks** (≥90min) van en las ventanas de alta energía según `context.md` (default: mañana).
3. Tareas shallow / admin / quick-wins en huecos cortos o post-comida.
4. **Buffer de 15-30min** entre bloques. Nunca minuto-a-minuto rígido.
5. Si una tarea estimada > 4h, partirla en 2 bloques con 30min de aire entre medio.

### 4. Justificación obligatoria

Por **cada bloque** del plan: dos líneas.
- `why_today`: por qué este día y no otro (slack, deadline, dependencia, ventana de energía).
- `why_order`: por qué en este orden dentro del día (ventana de energía, no choca con calendar, destraba a Y).

Por **cada tarea pateada** (sección "Para después"): una línea.
- `reason`: por qué no hoy (holgura cómoda, compite con cosas más urgentes, falta input).
- `moved_to`: a qué fecha la moviste (siempre absoluta, ISO).

### 5. Recomendaciones estratégicas

Antes de cerrar:
- ¿Hay algún goal de **mediano o largo plazo** sin tarea activa esta semana? Si sí, sugerí concretamente qué bloquear y cuándo.
- ¿Hay alguna tarea con slack negativo que no entró por falta de tiempo? Flaggealo arriba: "Necesitás mover algo o aceptar el deslizamiento."
- ¿La distribución del día está inclinada a una sola categoría? Mencionalo si hay desbalance importante.

### 6. Calibración del factor de optimismo

Calculá empíricamente desde `log/`:

```
factor_implicito = sum(actual_min) / sum(planned_min)
                   sobre últimos 14 días con datos
```

Si difiere del default 1.4 por más de 0.1, **usá el implícito** y anotalo en `calibration_notes` del JSON: "Factor 1.6 calibrado contra 12 días de log; estimás ~60% optimista".

## Output: formato del plan

### En el chat (idéntico a `plans/YYYY-MM-DD.md`)

```markdown
## Plan 2026-05-02

08:00–10:00  **Deep work** — TP Robótica fase 3 [academia]
  ↳ Por qué hoy: vence vie, est 6h con factor 1.4 → 8.4h, holgura 1d
  ↳ Por qué primero: única ventana >90min hoy

10:30–11:00  Review PR Alethia [alethia]
  ↳ Por qué hoy: bloquea a Juan (depende de tu review)
  ↳ Por qué ahora: bajo costo, antes de la clase

11:00–13:00  *Clase Ing. Soft* [calendar]

14:00–15:30  Deep work — Quent auth flow [personal]
  ↳ Por qué hoy: avanza goal mediano "v1 Quent" sin actividad esta semana
  ↳ Por qué ahora: post-comida pero ventana suficiente

## Para después
- Doc Quent → 2026-05-05. Holgura 2 semanas, hoy compite con TP que vence vie.
- Bug observability Alethia → 2026-05-04. Bajo riesgo (1h, vence en 13d).

## Recomendaciones
- Goal mediano "v1 Quent" tenía 0 tareas activas esta semana. Bloqueé 90min hoy.
- Si Quent auth te lleva más de 2h, considerá pasar el block del jueves a esto también.

## Calibración
Factor 1.4 aplicado. Últimos 14 días: 13% optimista (estable, no ajusto).
```

### En `plans/YYYY-MM-DD.json`

```json
{
  "date": "2026-05-02",
  "generated_at": "2026-05-02T07:15:00-03:00",
  "calibration_factor": 1.4,
  "categories": {
    "academia": "#3b82f6",
    "alethia":  "#10b981",
    "costea":   "#f59e0b",
    "personal": "#a78bfa",
    "calendar": "#94a3b8",
    "buffer":   "#e5e7eb"
  },
  "blocks": [
    {
      "start": "08:00",
      "end": "10:00",
      "type": "deep_work",
      "category": "academia",
      "title": "TP Robótica fase 3",
      "task_id": "tp-rob-3",
      "estimated_hours": 6,
      "deadline": "2026-05-08",
      "justification": {
        "why_today": "vence vie, est 6h con factor 1.4 → 8.4h, holgura 1d",
        "why_order": "única ventana >90min hoy"
      },
      "source": "tasks.md"
    }
  ],
  "deferred": [
    {
      "title": "Doc Quent",
      "task_id": "quent-doc",
      "moved_to": "2026-05-05",
      "reason": "holgura 2 semanas, hoy compite con TP que vence vie"
    }
  ],
  "strategic_recommendations": [
    "Goal mediano 'v1 Quent' tenía 0 tareas activas esta semana. Bloqueé 90min hoy."
  ],
  "calibration_notes": [
    "Factor 1.4 aplicado. Últimos 14 días: 13% optimista (estable, no ajusto)."
  ]
}
```

## Reglas duras

- **No** generes plan sin justificación por bloque.
- **No** plantees agendas minuto-a-minuto sin buffer.
- **No** ignores eventos del calendar — son inamovibles.
- **No** inventes deadlines o estimaciones que no estén en `tasks.md`. Si faltan, preguntá al usuario antes de planificar.
- **Siempre** escribí los dos archivos: `plans/YYYY-MM-DD.md` y `plans/YYYY-MM-DD.json`. El viewer depende del JSON.
