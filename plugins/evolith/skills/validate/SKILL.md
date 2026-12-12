---
name: validate
description: Evalúa el repositorio contra las reglas Evolith de su fase y topología — probes deterministas más juicio de Claude — y emite un veredicto PASSED/BLOCKED con evidencia, reportando también lo que no pudo evaluar. Úsala cuando el usuario pida validar, auditar o revisar la conformidad de arquitectura, o antes de un PR en un repo con evolith.lite.yaml.
argument-hint: "[fase]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/evolith.mjs" *) Bash(git ls-files *) Bash(git log *) Read Glob Grep Write
---

# /evolith:validate

Fase a evaluar: `$ARGUMENTS` (vacío = la fase actual del manifiesto).

## 1. Plan

Ejecuta `node "${CLAUDE_PLUGIN_ROOT}/scripts/evolith.mjs" plan` (añade `--phase <fase>` si se indicó). Si falla con exit 2, el manifiesto es inválido: muestra los errores y para.

Cada regla del plan trae `mode`:
- `probe`: el script ya decidió. No la reevalúes.
- `probe+check`: el probe pasó; confirma con el `check` que el contenido es correcto.
- `check`: solo juicio. Evalúala tú.
- Con `waiver` vigente: se marca `waived` sola. No la evalúes.

## 2. Evaluación

Para cada regla `check` o `probe+check`, sigue el método de la skill `evolith-core`: evidencia concreta con fichero y línea, `passed` solo con evidencia positiva, `skipped` si no se puede saber. Si hay más de ~10 reglas de juicio o el repo es grande, delega en el agente `evolith-auditor` pasándole el JSON del plan; si no, hazlo tú.

## 3. Veredicto

Escribe los resultados en `.evolith/last-results.json` como lista `[{ "id": "EVL-…", "verdict": "passed|failed|skipped", "evidence": "fichero:línea — qué viste" }]` (solo reglas que evaluaste; el resto lo completa el script) y ejecuta:

`node "${CLAUDE_PLUGIN_ROOT}/scripts/evolith.mjs" verdict .evolith/last-results.json --report` (con `--phase` si aplica).

El script aplica las reglas del veredicto: un probe fallido no se puede convertir en passed, y toda regla sin resultado queda `skipped` (bloquea si es MUST).

## 4. Respuesta

- Primera línea: `PASSED` o `BLOCKED` y los conteos.
- Bloqueantes: id, por qué y la acción concreta para resolverlo.
- Las SHOULD fallidas como avisos, en una lista corta.
- Ruta del informe guardado en `.evolith/reports/`.
- Si algo bloquea por `skipped`, explica qué haría falta para poder evaluarlo.

No corrijas nada sin que te lo pidan; ofrece corregir los bloqueantes en una línea.
