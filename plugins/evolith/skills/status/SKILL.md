---
name: status
description: Muestra el estado Evolith del repositorio — producto, topología, fase del SDLC, packs activos, excepciones y último informe de validación.
argument-hint: ""
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/evolith.mjs" *) Bash(ls *) Read
---

# /evolith:status

1. Ejecuta `node "${CLAUDE_PLUGIN_ROOT}/scripts/evolith.mjs" status`.
2. Si existe `.evolith/reports/`, lee el informe más reciente y resume su estado y bloqueantes en una línea, con su fecha.
3. Si existe `.evolith/history.md`, muestra el último cambio de fase.
4. Cierra con la siguiente acción recomendada (una sola): corregir el manifiesto, validar, o evaluar la compuerta.
