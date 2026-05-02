---
description: Genera el plan del día con justificaciones, escribe plans/*.md y plans/*.json
argument-hint: "[fecha opcional YYYY-MM-DD, default hoy]"
---

Cargá la skill `planner-diario` y generá el plan diario.

**Entrada**: $ARGUMENTS (si está vacío, usá la fecha de hoy del sistema).

**Pasos**:
1. Leé `state/tasks.md`, `state/goals.md`, `state/context.md`.
2. Leé los últimos 7 días de `log/*.json` para calcular el factor de optimismo calibrado.
3. Si la integración de Google Calendar está disponible (MCP `mcp__claude_ai_Google_Calendar__*`), traé los eventos del día.
4. Aplicá la metodología completa definida en `.claude/skills/planner-diario/SKILL.md` (slack-based + alineación a goals + energía + buffers).
5. Mostrá el plan en el chat con el formato del SKILL.
6. Escribí `plans/YYYY-MM-DD.md` (idéntico al chat) y `plans/YYYY-MM-DD.json` (data estructurada según schema).

**Importante**: nunca escribas el plan sin justificación por bloque. Si te falta info para justificar, pedila al usuario antes de generar.
