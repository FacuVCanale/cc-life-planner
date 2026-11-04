# Proyectos, milestones y prioridades

El planner organiza el trabajo de Facu en proyectos, milestones y tareas, y contesta dos preguntas distintas: qué tiene que hacer y qué puede adelantar. Lo decidió Facu el 2026-11-04. Diagnóstico y caso en `~/second-brain/Brain/Lessons/un-planner-de-tareas-sin-proyectos-ni-prioridad-solo-crece.md`.

## Modelo

- **Proyecto.** Agrupa milestones y no termina. Son las carpetas de `~/second-brain/Projects/`: Alethia, Edimburgo, Universidad, Carrera, Personal, Costea y GS-VTO. Un proyecto nuevo es una carpeta nueva del vault.
- **Milestone.** Un resultado que termina: una entrega, un paper enviado, un puerto cerrado. Tiene id, prioridad, estado, fecha dura si la hay, nota del vault si la hay, una próxima acción y sus tareas.
- **Nota del vault.** Los archivos dentro de cada carpeta de proyecto (por ejemplo `alethia-app.md` o `edi-cursada.md`) conservan `type: project` en su frontmatter. Son notas a las que un milestone apunta con `nota: [[slug]]`; una nota puede recibir varios milestones. La carpeta identifica el proyecto y la nota guarda conocimiento y estado; el milestone con prioridad y próxima acción vive en el planner.
- **Tarea.** Un renglón dentro de un milestone. No hay tareas sueltas: lo que llega sin milestone va a la `## Bandeja` del final de `state/tasks.md` y se reparte en la captura siguiente o en la revisión semanal.
- **Prioridad.** `tengo que` · `debería` · `puedo adelantar`. Hay un tope de **6 milestones `tengo que`**: para que entre uno, otro baja, y eso lo decide Facu.
- **Estado.** `activo` · `esperando a <quién> (<qué>) desde YYYY-MM-DD` · `pausado` · `cerrado`. Capturador y archivador escriben la fecha al pasar a espera; si falta, la vista muestra `desde: sin dato` y no la inventa. Un milestone pausado vive en `state/tasks-pausadas.md`, y uno cerrado se archiva en `state/tasks-archive.md`.
- **Historia.** No va en `state/tasks.md`. El detalle y lo que pasó van a la nota del vault apuntada por `nota:`. El planner guarda sólo el renglón vigente. El texto completo de las tareas al migrar quedó en `state/tasks-archive.md`, bajo «Texto completo de las tareas al pasar a proyectos (2026-11-04)», y se busca por id.

## Formato de `state/tasks.md`

```markdown
# Proyectos

## Alethia

### Paper de San Joaquín (id: ms-paper-sj)
prioridad: tengo que · estado: esperando a AdecoAgro (fecha de siembra oficial) desde 2026-11-04 · vence: — · nota: [[paper-san-joaquin-arroz-torre-ch4]]
próxima: con la fecha, cortar el ciclo 2 y regenerar lo marcado `\upd`
- [ ] Cortar el ciclo 2 en la siembra 2026/27 y regenerar números, tablas y figuras (id: alethia-paper-sj-numeros-2809)

## Bandeja
- _vacía_
```

- El encabezado `##` es el proyecto y el `###` es el milestone, con su id `ms-<slug>`.
- Debajo del milestone van dos líneas fijas:
  - `prioridad: … · estado: … · vence: YYYY-MM-DD|— · nota: [[slug]]|—`
  - `próxima: <una acción concreta>`
- Una tarea se escribe `- [ ] <qué hacer, una línea> (id: <id>)`, y le puede seguir ` — vence YYYY-MM-DD`, ` — est Nh` o ` — depende: <id>`, sólo cuando se conocen. No lleva notas, historial con fechas ni campo de energía, y no pasa de unos 200 caracteres.
- Los milestones de un proyecto van ordenados por prioridad y, dentro de la misma prioridad, por fecha.

## Las dos preguntas

- **«¿Qué tengo que hacer?»** Es el `/plan-hoy` por defecto. Trae las próximas acciones de los milestones `tengo que` en estado `activo` y toda tarea o milestone con fecha dura en los próximos 7 días, de cualquier prioridad. Va ordenado por fecha. Los `tengo que` en espera van aparte, en una línea cada uno: a quién se espera y desde cuándo. Nunca se completa con `debería` ni con `puedo adelantar`.
- Un vencimiento atrasado entra en MUST-DO y lleva alerta. Si el milestone o la acción está en espera o bloqueado, va sólo una alerta accionable (a quién reclamar); no se recomienda una acción imposible.
- **«¿Qué puedo adelantar?»** Responde a un pedido explícito (por ejemplo `/plan-hoy adelantar`, o «no tengo nada urgente, qué puedo tocar»). Trae `debería` primero y después `puedo adelantar`, sin repetir lo de la primera pregunta.
- **Hábitos diarios.** La lista de `## Hábitos diarios` de `state/context.md` entra todos los días como ítems fijos de MUST-DO, también en modo adelantar y aunque no haya milestones obligatorios. Se marcan `[Hábito]` en el título, sin hora ni ID de tarea. No son tareas ni milestones, no se archivan y no consumen el tope de 6. Por ejemplo: mirar el mail de la universidad.

## Captura

- Toda captura cae en un milestone que ya existe, o crea uno con proyecto, prioridad y estado. Si Facu no dice la prioridad, el capturador propone una y Facu la confirma. Un milestone nuevo no entra como `tengo que` sin su sí.
- Si crear, promover o reactivar un milestone lo convertiría en el séptimo `tengo que`, se pregunta cuál baja. Agregar o editar tareas dentro de un milestone existente no consume otro lugar.
- Lo que sale de una reunión va a la nota del vault apuntada por `nota:`. Sólo entra al planner lo que es una acción de Facu.

## Cierre y vistas del vault

- Una tarea hecha se archiva con su línea. Un milestone sin tareas abiertas lleva a una pregunta: ¿se cierra o tiene una próxima acción nueva? Un milestone cerrado se archiva entero, con encabezado y metadata.
- La sección `## Tasks activas` de cada nota del vault se regenera desde los milestones cuya `nota:` apunta a esa nota: un renglón por milestone (nombre, prioridad, estado) y sus tareas abiertas debajo.
