---
name: gate
description: Evalúa la compuerta de salida de la fase actual del SDLC (artefactos + reglas MUST) y, si pasa y el usuario lo confirma, avanza el producto a la fase siguiente registrando la decisión.
disable-model-invocation: true
argument-hint: "[evaluate|advance]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/evolith.mjs" *) Read Glob Grep Write Edit
---

# /evolith:gate

Acción: `$ARGUMENTS` (vacío o `evaluate` = solo evaluar; `advance` = evaluar y, si pasa, avanzar).

## 1. Artefactos

Ejecuta `node "${CLAUDE_PLUGIN_ROOT}/scripts/evolith.mjs" gate`. Para cada artefacto:
- Ausente → bloquea. Ofrece crearlo como borrador con las secciones de `expects`.
- Presente → léelo y comprueba que cubre cada punto de `expects`. Un fichero vacío o con plantilla sin rellenar cuenta como **incompleto** y bloquea.

## 2. Reglas MUST de la fase

Evalúa las reglas listadas en `mustRules` igual que `/evolith:validate` (plan → juicio → `verdict --report`). Cualquier MUST `failed` o `skipped` sin excepción bloquea la compuerta.

## 3. Decisión

Presenta una tabla corta: artefacto/regla · estado · evidencia. Concluye con **RECOMMENDED** (todo pasa) o **NOT RECOMMENDED** (lista de bloqueantes).

## 4. Avanzar (solo con `advance`)

- Si es NOT RECOMMENDED, no avances. Si el usuario insiste explícitamente, avanza solo tras pedirle una justificación y regístrala como `forzado`.
- Si es RECOMMENDED, confirma con el usuario antes de tocar nada.
- Para avanzar: cambia `spec.phase` en `evolith.lite.yaml` a `next` (el hook validará el fichero) y añade al final de `.evolith/history.md` (créalo si no existe):

```markdown
## <fecha ISO> · <fase> → <siguiente> · <RECOMMENDED|forzado>
- Artefactos: <ids presentes>
- Reglas MUST: <passed>/<total> · informe: <ruta del informe>
- Decisor: <quién confirmó> · Justificación: <si fue forzado>
```

`delivery` es la última fase: su compuerta certifica que el producto está listo para operar; no hay fase siguiente.
