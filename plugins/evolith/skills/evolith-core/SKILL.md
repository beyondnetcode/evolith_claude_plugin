---
name: evolith-core
description: Conceptos y método de Evolith Lite (regla, pack, topología, fase, compuerta, ADR, excepción) y cómo aplicarlos al trabajar en un repositorio con evolith.lite.yaml. Úsala cuando el usuario hable de gobernanza de arquitectura, reglas MUST/SHOULD/COULD, fases del SDLC, compuertas de fase, conformidad del repositorio o Evolith, o cuando vayas a hacer un cambio estructural en un repo gobernado por Evolith.
user-invocable: false
---

# Evolith Lite

Evolith convierte decisiones de arquitectura en reglas que se comprueban. En este plugin **Claude es el motor**: un script determinista resuelve lo comprobable sin juicio (existencia de ficheros, patrones, manifiesto) y Claude evalúa el resto leyendo el repositorio.

## Cinco términos

- **Regla**: chequeo con id (`EVL-<PACK>-NNN`), prioridad `MUST` / `SHOULD` / `COULD` y veredicto `passed`, `failed`, `skipped` (no se pudo evaluar) o `waived` (excepción vigente).
- **Pack**: grupo de reglas por tema (`core`, `architecture`, `security`, `ci`, `typescript`, `dotnet`). Se activan en `spec.rulesets`.
- **Topología**: estilo declarado en `spec.topology` (`modular-monolith`, `microservices`, `event-driven`…). Algunas reglas solo aplican a ciertas topologías.
- **Fase**: `discovery → design → construction → qa → delivery`. Cada regla declara en qué fases aplica; cada fase tiene artefactos de salida.
- **Compuerta (gate)**: para salir de una fase deben existir sus artefactos y pasar sus reglas MUST.

Un **ADR** registra una decisión de arquitectura; muchas reglas nacen de ADRs.

## El principio que no se negocia

**Reporta lo que no evaluaste.** Una regla que no pudiste comprobar es `skipped`, nunca `passed`. Una `MUST` en `skipped` bloquea igual que una `failed`. "Todo en verde" debe significar "todo revisado".

## Cómo evaluar una regla con `check`

1. Busca evidencia concreta en el repo (Grep, Glob, Read, `git ls-files`). Cita fichero y línea.
2. `passed` solo con evidencia positiva. `failed` con evidencia del incumplimiento. `skipped` si no hay forma de saberlo (dilo y por qué).
3. Si la regla tiene probe y el probe falló, el veredicto es `failed`: no lo contradigas.
4. Nunca copies secretos en la evidencia: solo fichero y línea.

## Manifiesto `evolith.lite.yaml`

```yaml
apiVersion: evolith.dev/lite-v1
kind: Product
metadata: { name: mi-producto }   # en el fichero real, usa bloques, no mapas en línea
spec:
  topology: modular-monolith
  phase: construction
  stack:
    languages: [typescript, csharp]
  rulesets: [core, architecture, security, ci, typescript, dotnet]
  paths:
    docs: docs
    adr: docs/adr
  waivers:
    - rule: EVL-CI-001
      reason: "Pipeline en construcción, ver ADR-0003"
      until: 2027-01-31
```

El parser admite un subconjunto de YAML: mapas por indentación, listas `-`, listas en línea `[a, b]`, comillas y comentarios. No uses mapas en línea `{}`, anclas ni bloques `|`/`>`.

## Herramienta determinista

`node "${CLAUDE_PLUGIN_ROOT}/scripts/evolith.mjs" <comando>`: `status`, `check-manifest`, `rules`, `plan`, `verdict`, `gate`, `init`. Salidas: `0` pasa · `1` fallo de la herramienta · `2` bloqueado · `3` invocación inválida. Un `1` o `3` significa **no evaluado**, no "casi conforme".

## Al trabajar en un repo gobernado

- Antes de un cambio estructural (nueva capa, dependencia entre módulos, integración externa), revisa las reglas MUST de la fase actual con `plan`.
- Si el cambio contradice una regla o un ADR aceptado, no lo hagas en silencio: propón un ADR nuevo (`/evolith:adr`).
- No avances `spec.phase` editando el YAML a mano: eso es trabajo de `/evolith:gate`.
