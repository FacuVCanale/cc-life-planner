# Áreas, proyectos y prioridades

El planner organiza el trabajo de Facu en áreas, proyectos y tareas, y contesta dos preguntas distintas: qué tiene que hacer y qué puede adelantar. Lo decidió Facu el 2026-11-04. Diagnóstico y caso en `~/second-brain/Brain/Lessons/un-planner-de-tareas-sin-proyectos-ni-prioridad-solo-crece.md`.

## Modelo

- **Área.** Agrupa proyectos y no termina. Son las carpetas de `~/second-brain/Projects/`: Alethia, Edimburgo, Universidad, Carrera, Personal, Costea y GS-VTO. Un área nueva es una carpeta nueva del vault.
- **Proyecto.** Un resultado que termina: una entrega, un paper enviado, un puerto cerrado. Tiene id, prioridad, estado, fecha dura si la hay, nota del vault si la hay, una próxima acción y sus tareas.
- **Tarea.** Un renglón dentro de un proyecto. No hay tareas sueltas: lo que llega sin proyecto va a la `## Bandeja` del final de `state/tasks.md` y se reparte en la captura siguiente o en la revisión semanal.
- **Prioridad.** `tengo que` · `debería` · `puedo adelantar`. Hay un tope de **6 proyectos `tengo que`**: para que entre uno, otro baja, y eso lo decide Facu.
- **Estado.** `activo` · `esperando a <quién> (<qué>) desde YYYY-MM-DD` · `pausado` · `cerrado`. Capturador y archivador escriben la fecha al pasar a espera; si falta, la vista muestra `desde: sin dato` y no la inventa. Un proyecto pausado vive en `state/tasks-pausadas.md`, y uno cerrado se archiva en `state/tasks-archive.md`.
- **Historia.** No va en `state/tasks.md`. El detalle y lo que pasó van a la nota del vault del proyecto. El planner guarda sólo el renglón vigente. El texto completo de las tareas al migrar quedó en `state/tasks-archive.md`, bajo «Texto completo de las tareas al pasar a proyectos (2026-11-04)», y se busca por id.

## Formato de `state/tasks.md`

```markdown
# Proyectos

## Alethia

### Paper de San Joaquín (id: proy-paper-sj)
prioridad: tengo que · estado: esperando a AdecoAgro (fecha de siembra oficial) desde 2026-11-04 · vence: — · nota: [[paper-san-joaquin-arroz-torre-ch4]]
próxima: con la fecha, cortar el ciclo 2 y regenerar lo marcado `\upd`
- [ ] Cortar el ciclo 2 en la siembra 2026/27 y regenerar números, tablas y figuras (id: alethia-paper-sj-numeros-2809)

## Bandeja
- _vacía_
```

- El encabezado `##` es el área y el `###` es el proyecto, con su id `proy-<slug>`.
- Debajo del proyecto van dos líneas fijas:
  - `prioridad: … · estado: … · vence: YYYY-MM-DD|— · nota: [[slug]]|—`
  - `próxima: <una acción concreta>`
- Una tarea se escribe `- [ ] <qué hacer, una línea> (id: <id>)`, y le puede seguir ` — vence YYYY-MM-DD`, ` — est Nh` o ` — depende: <id>`, sólo cuando se conocen. No lleva notas, historial con fechas ni campo de energía, y no pasa de unos 200 caracteres.
- Los proyectos de un área van ordenados por prioridad y, dentro de la misma prioridad, por fecha.

## Las dos preguntas

- **«¿Qué tengo que hacer?»** Es el `/plan-hoy` por defecto. Trae las próximas acciones de los proyectos `tengo que` en estado `activo` y toda tarea o proyecto con fecha dura en los próximos 7 días, de cualquier prioridad. Va ordenado por fecha. Los `tengo que` en espera van aparte, en una línea cada uno: a quién se espera y desde cuándo. Nunca se completa con `debería` ni con `puedo adelantar`.
- Un vencimiento atrasado entra en MUST-DO y lleva alerta. Si el proyecto o la acción está en espera o bloqueado, va sólo una alerta accionable (a quién reclamar); no se recomienda una acción imposible.
- **«¿Qué puedo adelantar?»** Responde a un pedido explícito (por ejemplo `/plan-hoy adelantar`, o «no tengo nada urgente, qué puedo tocar»). Trae `debería` primero y después `puedo adelantar`, sin repetir lo de la primera pregunta.

## Captura

- Toda captura cae en un proyecto que ya existe, o crea uno con área, prioridad y estado. Si Facu no dice la prioridad, el capturador propone una y Facu la confirma. Un proyecto nuevo no entra como `tengo que` sin su sí.
- Si crear, promover o reactivar un proyecto lo convertiría en el séptimo `tengo que`, se pregunta cuál baja. Agregar o editar tareas dentro de un proyecto existente no consume otro lugar.
- Lo que sale de una reunión va a la nota del vault del proyecto. Sólo entra al planner lo que es una acción de Facu.

## Cierre y vistas del vault

- Una tarea hecha se archiva con su línea. Un proyecto sin tareas abiertas lleva a una pregunta: ¿se cierra o tiene una próxima acción nueva? Un proyecto cerrado se archiva entero, con encabezado y metadata.
- La sección `## Tasks activas` de cada nota del vault se regenera desde los proyectos cuya `nota:` apunta a esa nota: un renglón por proyecto (nombre, prioridad, estado) y sus tareas abiertas debajo.
