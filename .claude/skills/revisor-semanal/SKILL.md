---
name: revisor-semanal
description: Revisa una semana cerrada del planner y propone ajustes basados en logs y avance verificable.
---

# Revisor semanal

Generá `reviews/YYYY-WW.md` con una lectura honesta de ejecución, goals y cierre de proyectos.

Leé [docs/PROYECTOS.md](../../../docs/PROYECTOS.md) para interpretar áreas, proyectos, prioridades y estados.

## Fuentes

Ejecutá `./scripts/drive-sync.sh pull`. Leé los siete días de `plans/*.json` y `log/*.json`, tasks/goals vigentes y las notas relacionadas mediante el slug de `nota:` y `viewer/vault-extractor.js`. Consultá el archivo de tareas para resolver IDs completados.

## Métricas con cobertura explícita

Desde el tablero, `blocks[]` contiene sólo Calendar/buffers. El trabajo planeado vive en `must_dos[]` y `carriles[]` sin duración. Por eso:

- `completion_rate`: calculalo sólo sobre ítems planeados con `task_id` que puedan vincularse inequívocamente con logs. Informá numerador, denominador y cobertura. Sin cobertura suficiente, no publiques un porcentaje total.
- `plan vs real`: compará minutos sólo donde exista una estimación válida. No derives `planned_min` de Calendar ni inventes duración para carriles.
- Calibración: informá por categoría cuando haya pares estimado/real; no recomiendes un factor escalar global.
- Calendar prueba compromisos, no tasks cumplidas.

El log real, la actividad vinculada a goals y el avance en `## Cierre` son las señales principales.

## Análisis

- Revisá toda `## Bandeja` y proponé su reparto en proyectos existentes o nuevos con área, prioridad y estado. Facu confirma prioridades propuestas y cualquier nuevo `tengo que`. No escribas esos cambios desde esta skill: dejá las propuestas listas para `capturador`.
- Contá proyectos `tengo que` activos y en espera: tope 6. Si está excedido o se propone agregar uno sin lugar, pedí a Facu cuál baja; no lo decidas por actividad, carga o goal.
- Revisá proyectos en espera de cualquier prioridad: con más de 14 días desde la fecha de metadata, señalá quién/qué falta y proponé un reclamo o decisión. Si falta fecha, reportá `desde: sin dato`, sin inferir antigüedad. Los bloqueos con fecha dura merecen alerta aunque tengan menos de dos semanas.
- Horas y resultados por goal con vínculo verificable; declaralos sin actividad cuando corresponda.
- Distribución por día/categoría sólo si el patrón tiene base suficiente.
- Para cada proyecto cerrable: ítems que avanzaron, mínimo restante y posible scope creep.
- Un proyecto sin tareas abiertas requiere decidir cierre o próxima acción nueva; proponé resolverlo con `archivador`, sin cerrarlo por ausencia de tareas.
- Una corrección del usuario prevalece. No resucites trabajo declarado hecho ni conviertas planes en logros.

## Output

Usá frontmatter `tipo: review`, `capa: fecha`, período ISO, hallazgos cuantificados con sus límites y sugerencias accionables. Wikilinks sólo a módulos/temas/goals existentes; nunca a tasks o fechas. Footer: `**Módulos tocados:**` con módulos únicos derivados de planes/logs vinculados.

No edites goals ni tasks desde esta skill. Ejecutá `./scripts/drive-sync.sh push` después de escribir la review.
