#!/usr/bin/env node
// CLI determinista de Evolith Lite. Sin dependencias; Node >= 18.
// Códigos de salida: 0 pasa · 1 la herramienta falló · 2 la puerta bloqueó · 3 invocación inválida.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import {
  API_VERSION, EXIT, MANIFEST_FILE, TOPOLOGIES, buildPlan, computeVerdict, defaultRulesets,
  detectCoreManifest, evaluateGate, loadAndValidate, loadPacks, loadPhases,
} from './lib/core.mjs';

const USAGE = `uso: evolith.mjs <comando> [opciones]

  status                 resumen del producto (fase, topología, packs)
  check-manifest         valida ${MANIFEST_FILE}
  rules                  catálogo de packs y reglas
  plan [--phase F]       reglas aplicables con el resultado de sus probes (JSON)
  verdict <results.json> combina el plan con los resultados de Claude y calcula el veredicto
                         [--phase F] [--report] guarda el informe en .evolith/reports/
  gate [--phase F]       artefactos de salida de la fase y reglas MUST (JSON)
  init --name N --topology T [--phase F] [--languages a,b] [--docs D] [--adr A] [--force]
  hook-session           (hook SessionStart) contexto para Claude
  hook-post-edit         (hook PostToolUse) valida ${MANIFEST_FILE} si se acaba de editar

opciones comunes: --cwd <dir> (por defecto CLAUDE_PROJECT_DIR o el directorio actual)`;

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) args[key] = true;
      else { args[key] = next; i++; }
    } else {
      args._.push(a);
    }
  }
  return args;
}

const out = (obj) => process.stdout.write(`${JSON.stringify(obj, null, 2)}\n`);
const fail = (msg, code = EXIT.INVALID) => { process.stderr.write(`evolith: ${msg}\n`); process.exit(code); };

function readStdin() {
  try { return readFileSync(0, 'utf8'); } catch { return ''; }
}

// ---------------------------------------------------------------- comandos

function cmdStatus(cwd) {
  const v = loadAndValidate(cwd);
  if (!v.exists) {
    if (v.core) {
      console.log(`Este repositorio usa Evolith Core (${v.core.file}, ${v.core.apiVersion ?? 'apiVersion desconocida'}) pero no tiene ${MANIFEST_FILE}. Usa /evolith:init para añadir Evolith Lite junto al manifiesto de Core.`);
    } else {
      console.log(`Sin ${MANIFEST_FILE}: este repositorio no está gobernado por Evolith Lite. Usa /evolith:init.`);
    }
    return EXIT.PASS;
  }
  if (!v.manifest) {
    console.log(`${MANIFEST_FILE} inválido:\n- ${v.errors.join('\n- ')}`);
    return EXIT.BLOCKED;
  }
  const m = v.manifest;
  const phases = loadPhases();
  const idx = phases.order.indexOf(m.phase);
  const pipeline = phases.order.map((p, i) => (i < idx ? `✓ ${p}` : i === idx ? `▶ ${p}` : `· ${p}`)).join('  ');
  const lines = [
    `Producto: ${m.name}${m.description ? ` — ${m.description}` : ''}`,
    `Topología: ${m.topology} · Stack: ${m.languages.join(', ')}`,
    `Fase: ${pipeline}`,
    `Packs: ${m.rulesets.join(', ')}`,
  ];
  if (m.waivers.length) lines.push(`Excepciones: ${m.waivers.map((w) => `${w.rule} (hasta ${w.until})`).join(', ')}`);
  if (v.errors.length) lines.push(`Errores del manifiesto: ${v.errors.join('; ')}`);
  if (v.warnings.length) lines.push(`Avisos: ${v.warnings.join('; ')}`);
  console.log(lines.join('\n'));
  return v.errors.length ? EXIT.BLOCKED : EXIT.PASS;
}

function cmdCheckManifest(cwd) {
  const v = loadAndValidate(cwd);
  if (!v.exists) fail(v.errors[0]);
  if (v.errors.length) {
    console.log(`✗ ${MANIFEST_FILE} inválido\n- ${v.errors.join('\n- ')}`);
    for (const w of v.warnings) console.log(`! ${w}`);
    return EXIT.BLOCKED;
  }
  console.log(`✓ ${MANIFEST_FILE} válido`);
  for (const w of v.warnings) console.log(`! ${w}`);
  return EXIT.PASS;
}

function cmdRules() {
  out(loadPacks().map((p) => ({
    pack: p.pack, title: p.title, stack: p.stack ?? null,
    rules: p.rules.map((r) => ({ id: r.id, priority: r.priority, title: r.title, phases: r.phases, topologies: r.topologies ?? ['*'], kind: r.probe ? (r.check ? 'probe+check' : 'probe') : 'check' })),
  })));
  return EXIT.PASS;
}

function cmdPlan(cwd, args) {
  const plan = buildPlan(cwd, { phase: typeof args.phase === 'string' ? args.phase : undefined });
  if (!plan.ok) fail(`manifiesto inválido: ${plan.validation.errors.join('; ')}`, EXIT.BLOCKED);
  out(plan);
  return EXIT.PASS;
}

function renderReport(v) {
  const icon = { passed: '✓', failed: '✗', skipped: '?', waived: '~' };
  const lines = [
    `# Evolith · ${v.product} · fase ${v.phase}`,
    '',
    `Estado: **${v.status}** — ${v.summary.passed} passed · ${v.summary.failed} failed · ${v.summary.skipped} skipped · ${v.summary.waived} waived · ${v.summary.blocking} bloqueantes`,
    '',
    '| | Regla | Prioridad | Veredicto | Evidencia |',
    '|---|---|---|---|---|',
    ...v.rows.map((r) => `| ${icon[r.verdict]}${r.blocking ? ' ⛔' : ''} | ${r.id} ${r.title} | ${r.priority} | ${r.verdict} | ${String(r.evidence).replace(/\|/g, '\\|').replace(/\n/g, ' ')} |`),
  ];
  const todo = v.rows.filter((r) => r.blocking && r.remediation);
  if (todo.length) lines.push('', '## Para desbloquear', '', ...todo.map((r) => `- **${r.id}**: ${r.remediation}`));
  if (v.unknownResults.length) lines.push('', `Resultados ignorados (reglas no aplicables): ${v.unknownResults.join(', ')}`);
  return `${lines.join('\n')}\n`;
}

function cmdVerdict(cwd, args) {
  const file = args._[1];
  let results = [];
  if (file) {
    const path = resolve(cwd, file);
    if (!existsSync(path)) fail(`no existe ${file}`);
    try { results = JSON.parse(readFileSync(path, 'utf8')); } catch (e) { fail(`JSON inválido en ${file}: ${e.message}`); }
    if (!Array.isArray(results)) fail('el fichero de resultados debe ser una lista [{ id, verdict, evidence }]');
  }
  const plan = buildPlan(cwd, { phase: typeof args.phase === 'string' ? args.phase : undefined });
  if (!plan.ok) fail(`manifiesto inválido: ${plan.validation.errors.join('; ')}`, EXIT.BLOCKED);
  const verdict = computeVerdict(plan, results);
  const report = renderReport(verdict);
  if (args.report) {
    const dir = join(cwd, '.evolith', 'reports');
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:]/g, '').slice(0, 15);
    const path = join(dir, `${stamp}-validate-${verdict.phase}.md`);
    writeFileSync(path, report);
    verdict.reportPath = path;
  }
  if (args.json) out(verdict);
  else process.stdout.write(report + (verdict.reportPath ? `\nInforme: ${verdict.reportPath}\n` : ''));
  return verdict.exitCode;
}

function cmdGate(cwd, args) {
  const gate = evaluateGate(cwd, { phase: typeof args.phase === 'string' ? args.phase : undefined });
  if (!gate.ok) fail(gate.validation.errors.join('; '), EXIT.BLOCKED);
  out(gate);
  return gate.missing.length ? EXIT.BLOCKED : EXIT.PASS;
}

function yamlList(items) {
  return `[${items.join(', ')}]`;
}

function cmdInit(cwd, args) {
  const file = join(cwd, MANIFEST_FILE);
  if (existsSync(file) && !args.force) fail(`${MANIFEST_FILE} ya existe; usa --force para sobrescribirlo`);
  const coreName = detectCoreManifest(cwd)?.name;
  const name = typeof args.name === 'string' ? args.name : (coreName && /^[a-z0-9-]+$/.test(coreName)) ? coreName : basename(cwd).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const topology = typeof args.topology === 'string' ? args.topology : 'modular-monolith';
  const phase = typeof args.phase === 'string' ? args.phase : 'discovery';
  const languages = typeof args.languages === 'string' ? args.languages.split(',').map((s) => s.trim()).filter(Boolean) : ['typescript'];
  if (!TOPOLOGIES.includes(topology)) fail(`topología inválida: ${topology}`);
  if (!loadPhases().order.includes(phase)) fail(`fase inválida: ${phase}`);
  const description = typeof args.description === 'string' ? args.description : '';
  const docsPath = typeof args.docs === 'string' ? args.docs : 'docs';
  const adrPath = typeof args.adr === 'string' ? args.adr : `${docsPath}/adr`;
  const content = `# Evolith Lite — manifiesto del producto (convive con evolith.yaml de Evolith Core si existe). Lo valida el hook del plugin al editarlo.
apiVersion: ${API_VERSION}
kind: Product

metadata:
  name: ${name}
  description: ${JSON.stringify(description)}

spec:
  # ${TOPOLOGIES.join(' | ')}
  topology: ${topology}
  # discovery → design → construction → qa → delivery (avanza con /evolith:gate)
  phase: ${phase}
  stack:
    languages: ${yamlList(languages)}
  # Packs activos. Lista completa: /evolith:status o "evolith.mjs rules".
  rulesets: ${yamlList(defaultRulesets(languages))}
  paths:
    docs: ${docsPath}
    adr: ${adrPath}
  # Excepciones temporales: una regla con excepción vigente no bloquea.
  # - rule: EVL-CI-001
  #   reason: "Pipeline en construcción, ver ADR-0003"
  #   until: 2027-01-31
  waivers: []
`;
  const v = (() => {
    writeFileSync(file, content);
    return loadAndValidate(cwd);
  })();
  if (v.errors.length) {
    console.log(`✗ manifiesto generado pero inválido:\n- ${v.errors.join('\n- ')}`);
    return EXIT.BLOCKED;
  }
  console.log(`✓ ${MANIFEST_FILE} creado para "${name}" (${topology}, fase ${phase})`);
  return EXIT.PASS;
}

function cmdHookSession(cwd) {
  const v = loadAndValidate(cwd);
  if (!v.exists) {
    if (!v.core) return EXIT.PASS; // repo no gobernado: silencio
    const text = `Este repositorio está gobernado por Evolith Core (${MANIFEST_FILE.replace('.lite', '')}, ${v.core.apiVersion ?? 'apiVersion desconocida'}). Sus reglas las evalúa la CLI de Evolith (npx @beyondnet/evolith-cli validate). El plugin Evolith Lite puede convivir con él si se crea ${MANIFEST_FILE} con /evolith:init.`;
    out({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } });
    return EXIT.PASS;
  }
  let text;
  if (!v.manifest) {
    text = `Evolith: ${MANIFEST_FILE} inválido (${v.errors.join('; ')}). Sugiere corregirlo con /evolith:init.`;
  } else {
    const m = v.manifest;
    text = [
      `Este repositorio está gobernado por Evolith Lite (plugin evolith).`,
      `Producto ${m.name} · topología ${m.topology} · fase ${m.phase} · stack ${m.languages.join(', ')} · packs ${m.rulesets.join(', ')}.`,
      `Antes de cambios estructurales respeta las reglas MUST de la fase; para decisiones de arquitectura propone un ADR (/evolith:adr).`,
      `Comandos: /evolith:status, /evolith:validate, /evolith:gate, /evolith:adr.`,
      v.errors.length ? `Errores del manifiesto: ${v.errors.join('; ')}` : '',
    ].filter(Boolean).join('\n');
  }
  out({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } });
  return EXIT.PASS;
}

function cmdHookPostEdit(cwd) {
  let input = {};
  try { input = JSON.parse(readStdin() || '{}'); } catch { return EXIT.PASS; }
  const path = input?.tool_input?.file_path ?? input?.tool_input?.path ?? '';
  if (basename(String(path)) !== MANIFEST_FILE) return EXIT.PASS;
  const root = input.cwd && existsSync(join(input.cwd, MANIFEST_FILE)) ? input.cwd : cwd;
  const v = loadAndValidate(root);
  if (v.errors.length) {
    process.stderr.write(`Evolith: ${MANIFEST_FILE} quedó inválido tras la edición:\n- ${v.errors.join('\n- ')}\nCorrígelo antes de continuar.\n`);
    return EXIT.BLOCKED; // PostToolUse: exit 2 devuelve stderr a Claude
  }
  return EXIT.PASS;
}

// ---------------------------------------------------------------- main

function main() {
  const args = parseArgs(process.argv.slice(2));
  const cwd = resolve(typeof args.cwd === 'string' ? args.cwd : process.env.CLAUDE_PROJECT_DIR || process.cwd());
  const cmd = args._[0];
  const commands = {
    status: () => cmdStatus(cwd),
    'check-manifest': () => cmdCheckManifest(cwd),
    rules: () => cmdRules(),
    plan: () => cmdPlan(cwd, args),
    verdict: () => cmdVerdict(cwd, args),
    gate: () => cmdGate(cwd, args),
    init: () => cmdInit(cwd, args),
    'hook-session': () => cmdHookSession(cwd),
    'hook-post-edit': () => cmdHookPostEdit(cwd),
  };
  if (!cmd || args.help || !commands[cmd]) {
    process.stdout.write(`${USAGE}\n`);
    process.exit(cmd && !commands[cmd] ? EXIT.INVALID : EXIT.PASS);
  }
  try {
    process.exit(commands[cmd]());
  } catch (err) {
    // Hooks: un fallo interno no debe bloquear la sesión del usuario.
    if (cmd.startsWith('hook-')) process.exit(EXIT.PASS);
    fail(err.stack || String(err), EXIT.TOOL_ERROR);
  }
}

main();
