# Evolith Lite · plugin de Claude Code

**Tus reglas de arquitectura, evaluadas por Claude mientras trabajas.**

Evolith Lite es una versión reducida de [Evolith](https://github.com/beyondnetcode/evolith_arch32) que vive entera dentro de Claude Code: sin CLI, sin servidor, sin base de datos. Un script determinista resuelve lo que se puede comprobar sin juicio (ficheros, patrones, manifiesto) y Claude evalúa el resto leyendo tu repositorio.

Conserva las ideas centrales de Evolith:

- **Reglas** `MUST` / `SHOULD` / `COULD` agrupadas en **packs**, filtradas por **topología** y **fase**.
- **Reporta lo que no evaluó.** Una regla sin evaluar es `skipped`, y una `MUST` en `skipped` bloquea igual que una `failed`.
- **Compuertas de fase**: Discovery → Design → Construction → QA → Delivery. No se avanza sin los artefactos de salida y las reglas MUST en verde, y cada avance queda registrado.
- **ADRs** como fuente de las decisiones y de reglas nuevas.

## Instalación

```text
/plugin marketplace add beyondnetcode/evolith_claude_plugin
/plugin install evolith@evolith
```

Para desarrollar el plugin en local:

```bash
claude --plugin-dir ./plugins/evolith
```

Requisitos: Node ≥ 18 (lo usan los hooks y el script; sin dependencias npm).

## Uso

| Comando | Qué hace |
|---|---|
| `/evolith:init` | Crea `evolith.lite.yaml` deduciendo stack, topología y fase del repo |
| `/evolith:status` | Producto, fase, packs, excepciones y último informe |
| `/evolith:validate [fase]` | Evalúa las reglas de la fase y emite `PASSED` / `BLOCKED` con evidencia; guarda el informe en `.evolith/reports/` |
| `/evolith:gate [evaluate\|advance]` | Evalúa la compuerta de salida de la fase y, si pasa y lo confirmas, avanza registrándolo en `.evolith/history.md` |
| `/evolith:adr <decisión>` | Redacta un ADR numerado con opciones, consecuencias y cómo se verificará |

Además:

- **Skill `evolith-core`**: Claude la carga sola cuando hablas de gobernanza o haces cambios estructurales en un repo gobernado.
- **Agentes**: `evolith-auditor` (solo lectura, evalúa reglas en repos grandes) y `evolith-architect` (diseño TS/.NET con ADRs).
- **Hooks**: al abrir sesión, Claude recibe el contexto del producto; al editar `evolith.lite.yaml`, se valida y Claude ve los errores.

## Manifiesto

```yaml
apiVersion: evolith.dev/lite-v1
kind: Product
metadata:
  name: mi-producto
spec:
  topology: modular-monolith      # microservices, event-driven, serverless…
  phase: construction             # discovery | design | construction | qa | delivery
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

Convive con el `evolith.yaml` de Evolith Core: si un repo ya lo tiene, Lite no lo toca y usa su propio fichero.

## Catálogo

| Pack | Reglas | Foco |
|---|---|---|
| `core` | EVL-CORE-001…006 | Manifiesto, README, licencia, registro de ADRs |
| `architecture` | EVL-ARCH-001…006 | Topología, dirección de dependencias, ciclos, ACL, contratos, BD por servicio |
| `security` | EVL-SEC-001…005 | Secretos, `.gitignore`, lockfiles, política de seguridad, dependencias |
| `ci` | EVL-CI-001…004 | Pipeline, pruebas y lint en CI, protección de rama |
| `typescript` | EVL-TS-001…004 | `strict`, linter, versión de Node, `any` en dominio |
| `dotnet` | EVL-NET-001…005 | Nullable, warnings como errores, CPM, pruebas de arquitectura, `global.json` |

Las reglas viven en [`plugins/evolith/core/rules/`](plugins/evolith/core/rules/) y las fases en [`plugins/evolith/core/phases.json`](plugins/evolith/core/phases.json). Una regla tiene `probe` (lo decide el script), `check` (lo decide Claude) o ambos.

## Estructura

```text
.claude-plugin/marketplace.json     # marketplace "evolith"
plugins/evolith/
├── .claude-plugin/plugin.json
├── skills/                         # init, status, validate, gate, adr, evolith-core
├── agents/                         # evolith-auditor, evolith-architect
├── hooks/hooks.json                # SessionStart + PostToolUse
├── scripts/evolith.mjs             # motor determinista (plan, verdict, gate, init…)
└── core/                           # fases, packs de reglas y plantilla de ADR
tests/                              # node --test
```

## Desarrollo

```bash
npm test
```

```bash
claude plugin validate .
```

Códigos de salida del script, como en Evolith: `0` pasa · `1` fallo de la herramienta · `2` bloqueado · `3` invocación inválida.

## Licencia

MIT
