---
name: limpieza-semanal
description: Verifica contra PRs, issues, commits, evidencias, reuniones y logs cada tarea de los milestones `tengo que` y `debería`, y deja una lista única para que Facu apruebe qué cerrar, actualizar, fusionar o pasar a espera. La genera sola `scripts/limpieza-semanal.sh` los domingos; en el chat se usa para aprobarla y aplicarla. Usar cuando Facu dice «aprobá la limpieza», «aplicá la limpieza», «qué cierro de la limpieza», «la limpieza del domingo», «limpiá las tareas», «qué tareas ya están hechas».
---

# Limpieza semanal

Dos momentos separados: **generar** la propuesta (sólo lectura, sin Facu) y **aplicarla** (con su sí, en el chat).

El formato de milestones y tareas está en [docs/PROYECTOS.md](../../../docs/PROYECTOS.md).

## Generar la propuesta

La corre `scripts/limpieza-semanal.sh` con `claude -p` en sólo lectura. El encargo trae el alcance (milestones `tengo que` y `debería`, activos y en espera, con todas sus tareas abiertas) y las alertas de `scripts/control-tareas.py`. No edites nada: ni `state/`, ni el vault, ni los repos. El script guarda tu respuesta y sincroniza.

### Dónde mirar

Leé `state/tasks.md` y después, por cada milestone, buscá juntas sus ids, sus títulos y los nombres propios de sus tareas. Una id sola no alcanza: casi nadie la escribe en el PR.

1. **PRs e issues**: `gh pr list --repo <dueño/repo> --state merged --search "<palabras del tema>"`, `gh pr view`, `gh issue view`, `gh search prs`. Los repos están en `state/repo-map.json` y en la nota del milestone; hay repos de Facu que no están en el mapa.
2. **Commits**: `git -C /Users/facu/code/<repo> log --oneline --since=… --grep=…`, con la ruta absoluta escrita así. `cd <repo> && git log` se rechaza.
3. **`.omx/evidence/`** de este repo y de los demás (`ls` y Read; está en `.gitignore`, así que una búsqueda desde la raíz puede no verlo: buscá con esa carpeta como ruta). Ahí dejan su veredicto las tandas de agentes.
4. **Vault** (`/Users/facu/second-brain`): la nota de `nota:` (`## Estado actual`, `## Cierre`), `Meetings/` e `Inbox/yogurt/` desde la última limpieza o los últimos 30 días.
5. **`log/` y `plans/`** recientes, y `state/tasks-archive.md` por si ya se cerró con otra id.

El 15/12/2026 una verificación dio por abiertas tareas con el trabajo hecho en PRs mergeados (Overworld #436 y #440) y en `.omx/evidence/`. Antes de escribir «sin evidencia» hay que haber mirado 1, 2 y 3 para esa tarea.

Un comando rechazado es un límite de permisos: no busques la vuelta, seguí con otra fuente y decilo en «No pude verificar».

### Veredicto por tarea

Uno por cada id del alcance, sin saltear ninguna:

- **cerrar**: lo que pide la tarea está hecho entero y hay una fuente que lo muestra.
- **actualizar**: cambió algo (parte hecha, dato viejo, dependencia muerta, fecha pasada). Va el renglón nuevo completo, listo para pegar.
- **fusionar en `<id>`**: es la misma acción que otra, o un sub-punto suyo.
- **pasar a espera**: lo que sigue lo hace otro. Va `esperando a <quién> (<qué>) desde <fecha>`, con la fecha de la fuente; sin fecha, `desde: sin dato`.
- **sigue**: abierta y bien escrita.

Cada veredicto que no sea «sigue» cita su evidencia: `dueño/repo#N` con fecha, commit, o archivo con su ruta. «Mergeado» no es «hecho»: leé qué pedía la tarea y qué entregó el PR, y si cubre una parte, es actualizar. Un plan o un evento de calendario no prueban que algo se hizo. Lo que Facu declaró hecho está hecho. Ante la duda entre cerrar y seguir, va «sigue», con lo que falta comprobar.

### Veredicto por milestone

Si tiene `cierra cuando:`, decí si se cumplió y con qué evidencia. Si no tiene, proponé uno: una condición que se pueda mirar desde afuera («el PR está enviado», «AdecoAgro entra con su usuario»), no un tema ni una actividad. Si el valor empieza con «—», Facu decidió que por ahora no tiene cierre: no propongas uno ni lo marques como faltante.

### Respuesta

Sólo esto, en este orden. La numeración es corrida de punta a punta, para que Facu conteste «1 a 6 y 9»; una sección vacía dice «Nada.».

```markdown
## Cerrar
1. `<id>` (<milestone>): <qué quedó hecho>. Evidencia: <cita>.
2. Milestone `<ms-id>`: se cumplió «<cierra cuando>». Evidencia: <cita>.

## Fusionar
## Pasar a espera
## Actualizar
7. `<id>`: <qué cambió>. Evidencia: <cita>.
   Queda: `- [ ] <renglón nuevo completo>`

## Milestones sin `cierra cuando:`
9. `<ms-id>` → `cierra cuando: <propuesta>`

## Milestones que siguen
- `<ms-id>`: falta <qué> para «<cierra cuando>».

## Sigue
- `<id>`: <qué se miró, en pocas palabras>

## Alertas del control
- <las del encargo que no quedaron resueltas arriba, una por línea>

## No pude verificar
- <fuente o tarea, y por qué>
```

## Aplicar

En el chat, con Facu:

1. `./scripts/drive-sync.sh pull` y leé el último `reviews/limpieza-semanal-*.md` con `estado: pendiente`. Lo de «Cerrar» con su `cierra cuando:` cumplido se aplica sin preguntar y se cuenta en una línea por tarea. El resto se le muestra en el orden del archivo.
2. Pudo pasar una semana: antes de tocar una tarea, releela en `state/tasks.md`. Si cambió desde la propuesta, manda lo nuevo.
3. Del resto, aplicá sólo lo que aprobó. Los cierres, con `archivador`; lo demás, con `capturador`. Un cambio de prioridad, o cerrar un milestone que no cumplió su `cierra cuando:`, necesita su sí explícito.
4. En el archivo de la limpieza, cambiá `estado: pendiente` por `estado: aplicada` y agregá al final `## Aplicado <fecha>` con los números aprobados y los que no. Lo rechazado también la da por aplicada; si Facu la dejó por la mitad, sigue `pendiente`.
5. `./scripts/drive-sync.sh push`.

Si hay varias pendientes, se aplica la última; las anteriores pasan a `estado: reemplazada por <fecha>`.
