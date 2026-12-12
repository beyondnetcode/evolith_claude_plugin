---
name: init
description: Inicializa Evolith Lite en el repositorio actual creando evolith.lite.yaml con nombre, topología, fase y stack.
disable-model-invocation: true
argument-hint: "[nombre] [topología] [fase]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/evolith.mjs" *) Read Glob Grep
---

# /evolith:init

Argumentos: `$ARGUMENTS`

1. Si existe `evolith.yaml` de Evolith Core, no lo toques: Lite usa su propio `evolith.lite.yaml` y convive con él.
2. Si ya existe `evolith.lite.yaml`, muéstralo con `node "${CLAUDE_PLUGIN_ROOT}/scripts/evolith.mjs" status` y pregunta si se quiere regenerar (solo entonces usa `--force`).
3. Deduce lo que falte inspeccionando el repo, sin preguntar lo que puedas ver:
   - **Lenguajes**: `tsconfig.json`/`package.json` → `typescript` o `javascript`; `*.csproj`/`*.sln` → `csharp`.
   - **Topología**: varios desplegables independientes (varios Dockerfile/servicios con su propia BD) → `microservices`; un desplegable con módulos → `modular-monolith`; brokers y contratos de eventos dominantes → `event-driven`. Si dudas, `modular-monolith`.
   - **Fase**: repo sin código → `discovery`; con docs de arquitectura y sin código → `design`; con código → `construction`.
   - **Nombre**: el del directorio en kebab-case (si hay un `evolith.yaml` de Evolith Core, el script toma su `metadata.name`).
   - **Rutas**: si ya hay ADRs (ficheros `ADR-*.md`, `adr-*.md` o un directorio `adr`/`decisions`), usa ese directorio con `--adr`; si la documentación vive fuera de `docs/`, pásala con `--docs`.
4. Muestra en una línea lo que vas a crear y ejecuta:
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/evolith.mjs" init --name <n> --topology <t> --phase <f> --languages <a,b> [--docs <dir>] [--adr <dir>] [--description "<d>"]`
5. Ejecuta `status` y termina sugiriendo `/evolith:validate` (y `/evolith:gate` si la fase es discovery).
