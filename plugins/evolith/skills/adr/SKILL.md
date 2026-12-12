---
name: adr
description: Redacta un ADR (Architecture Decision Record) numerado en el registro del producto, con opciones, decisión, consecuencias y cómo se verificará; puede proponer una regla Evolith derivada. Úsala cuando haya que tomar o documentar una decisión de arquitectura, o cuando un cambio contradiga una regla o un ADR aceptado.
argument-hint: "<título o decisión a documentar>"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/evolith.mjs" *) Read Glob Grep Write
---

# /evolith:adr

Decisión: `$ARGUMENTS`

1. Lee `evolith.lite.yaml` con `node "${CLAUDE_PLUGIN_ROOT}/scripts/evolith.mjs" status` para conocer fase, topología y `spec.paths.adr` (por defecto `docs/adr`). Sin manifiesto, usa `docs/adr` y sugiere `/evolith:init` al final.
2. Lista los ADRs existentes: el número nuevo es el siguiente correlativo con 4 dígitos (`0001`, `0002`…). Detecta si la decisión **reemplaza** a uno aceptado.
3. Si falta contexto esencial (problema, restricciones, opciones), pregunta una sola vez lo imprescindible; lo demás dedúcelo del código y los docs.
4. Escribe `<adr>/<NNNN>-<titulo-en-kebab-case>.md` a partir de `${CLAUDE_PLUGIN_ROOT}/core/templates/adr.md`:
   - Estado `Propuesto`, salvo que el usuario diga que ya está aceptada.
   - Al menos dos opciones reales con pros y contras.
   - Consecuencias negativas explícitas: toda decisión tiene coste.
   - "Cómo verificaremos": una regla Evolith existente (`evolith.mjs rules`) o una regla nueva propuesta.
5. Si reemplaza a otro ADR, actualiza el anterior: `Estado: Reemplazado por ADR-NNNN`.
6. Si propones una regla nueva, muéstrala en formato de pack (`id`, `title`, `priority`, `phases`, `check`) y pregunta si se añade; no edites el catálogo del plugin.

Responde con la ruta del ADR y su decisión en una línea.
