// Núcleo determinista de Evolith Lite: manifiesto, packs de reglas, probes, veredicto y compuertas.
// Claude aporta el juicio (reglas con "check"); este módulo aporta lo que puede comprobarse sin juicio.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseYaml, YamlError } from './yaml.mjs';

export const PLUGIN_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CORE_DIR = join(PLUGIN_ROOT, 'core');
export const MANIFEST_FILE = 'evolith.lite.yaml';
// Manifiesto de Evolith Core (CLI completa). Convive con el de Lite: no se valida aquí, solo se detecta.
export const CORE_MANIFEST_FILE = 'evolith.yaml';
export const API_VERSION = 'evolith.dev/lite-v1';

export const TOPOLOGIES = [
  'modular-monolith', 'distributed-modules', 'microservices', 'event-driven',
  'serverless', 'edge-computing', 'data-mesh', 'agentic-ai',
];
export const PRIORITIES = ['MUST', 'SHOULD', 'COULD'];
export const VERDICTS = ['passed', 'failed', 'skipped', 'waived'];
export const EXIT = { PASS: 0, TOOL_ERROR: 1, BLOCKED: 2, INVALID: 3 };
export const KNOWN_LANGUAGES = ['typescript', 'javascript', 'csharp', 'python', 'java', 'go', 'other'];

// ---------------------------------------------------------------- catálogo

export function loadPhases() {
  return JSON.parse(readFileSync(join(CORE_DIR, 'phases.json'), 'utf8'));
}

export function loadPacks() {
  const dir = join(CORE_DIR, 'rules');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.rules.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
}

export function defaultRulesets(languages = []) {
  const base = ['core', 'architecture', 'security', 'ci'];
  for (const pack of loadPacks()) {
    if (pack.stack && pack.stack.some((s) => languages.includes(s))) base.push(pack.pack);
  }
  return base;
}

// ---------------------------------------------------------------- manifiesto

export function readManifest(cwd) {
  const file = join(cwd, MANIFEST_FILE);
  if (!existsSync(file)) return { exists: false, file };
  const source = readFileSync(file, 'utf8');
  try {
    return { exists: true, file, data: parseYaml(source) };
  } catch (err) {
    if (err instanceof YamlError) return { exists: true, file, parseError: err.message };
    throw err;
  }
}

const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Valida el manifiesto y devuelve { errors, warnings, manifest } con valores por defecto aplicados. */
export function validateManifest(data, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const errors = [];
  const warnings = [];
  const phases = loadPhases();
  const packs = loadPacks();
  const ruleIds = new Set(packs.flatMap((p) => p.rules.map((r) => r.id)));

  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return { errors: ['el manifiesto debe ser un mapa YAML'], warnings, manifest: null };
  }
  if (data.apiVersion !== API_VERSION) errors.push(`apiVersion debe ser "${API_VERSION}"`);
  if (data.kind !== 'Product') errors.push('kind debe ser "Product"');

  const metadata = data.metadata ?? {};
  if (typeof metadata.name !== 'string' || !KEBAB.test(metadata.name)) {
    errors.push('metadata.name es obligatorio y va en kebab-case (p. ej. "mi-producto")');
  }

  const spec = data.spec ?? {};
  if (!TOPOLOGIES.includes(spec.topology)) {
    errors.push(`spec.topology debe ser uno de: ${TOPOLOGIES.join(', ')}`);
  }
  if (!phases.order.includes(spec.phase)) {
    errors.push(`spec.phase debe ser uno de: ${phases.order.join(', ')}`);
  }

  const stack = spec.stack ?? {};
  const languages = stack.languages ?? [];
  if (!Array.isArray(languages) || languages.length === 0) {
    errors.push('spec.stack.languages debe listar al menos un lenguaje');
  } else {
    for (const lang of languages) {
      if (!KNOWN_LANGUAGES.includes(lang)) warnings.push(`lenguaje desconocido "${lang}": ningún pack de stack lo cubre`);
    }
  }

  const packNames = packs.map((p) => p.pack);
  let rulesets = spec.rulesets;
  if (rulesets === undefined || rulesets === null) {
    rulesets = defaultRulesets(Array.isArray(languages) ? languages : []);
  } else if (!Array.isArray(rulesets)) {
    errors.push('spec.rulesets debe ser una lista');
    rulesets = [];
  } else {
    for (const r of rulesets) if (!packNames.includes(r)) errors.push(`pack desconocido en spec.rulesets: "${r}" (disponibles: ${packNames.join(', ')})`);
    if (!rulesets.includes('core')) warnings.push('el pack "core" no está activo: EVL-CORE-001 no se evaluará');
  }

  const paths = { docs: 'docs', adr: 'docs/adr', ...(spec.paths ?? {}) };
  for (const [k, v] of Object.entries(paths)) {
    if (typeof v !== 'string' || v.startsWith('/') || v.includes('..')) errors.push(`spec.paths.${k} debe ser una ruta relativa dentro del repo`);
  }

  const waivers = spec.waivers ?? [];
  if (!Array.isArray(waivers)) {
    errors.push('spec.waivers debe ser una lista');
  } else {
    waivers.forEach((w, i) => {
      const at = `spec.waivers[${i}]`;
      if (!w || typeof w !== 'object') return errors.push(`${at} debe ser un mapa con rule, reason y until`);
      if (!ruleIds.has(w.rule)) errors.push(`${at}.rule "${w.rule}" no existe en el catálogo`);
      if (typeof w.reason !== 'string' || w.reason.trim().length < 10) errors.push(`${at}.reason debe justificar la excepción (mín. 10 caracteres)`);
      if (typeof w.until !== 'string' || !DATE.test(w.until)) errors.push(`${at}.until debe ser una fecha YYYY-MM-DD`);
      else if (w.until < today) warnings.push(`${at} (${w.rule}) venció el ${w.until}: ya no se aplica`);
    });
  }

  const manifest = {
    name: metadata.name,
    description: metadata.description ?? '',
    topology: spec.topology,
    phase: spec.phase,
    languages: Array.isArray(languages) ? languages : [],
    rulesets: Array.isArray(rulesets) ? rulesets : [],
    paths,
    waivers: Array.isArray(waivers) ? waivers : [],
  };
  return { errors, warnings, manifest };
}

/** ¿El repo está gobernado por Evolith Core (evolith.yaml con apiVersion evolith.dev/v1)? */
export function detectCoreManifest(cwd) {
  const file = join(cwd, CORE_MANIFEST_FILE);
  if (!existsSync(file)) return null;
  const text = readFileSync(file, 'utf8');
  const api = /^apiVersion:\s*(\S+)/m.exec(text)?.[1] ?? null;
  const name = /^\s+name:\s*(\S+)/m.exec(text)?.[1] ?? null;
  return { file, apiVersion: api, name };
}

export function loadAndValidate(cwd) {
  const read = readManifest(cwd);
  if (!read.exists) return { exists: false, core: detectCoreManifest(cwd), errors: [`no existe ${MANIFEST_FILE} en ${cwd}`], warnings: [] };
  if (read.parseError) return { exists: true, errors: [`YAML inválido: ${read.parseError}`], warnings: [] };
  return { exists: true, ...validateManifest(read.data) };
}

// ---------------------------------------------------------------- ficheros y globs

const SKIP_DIRS = new Set(['.git', 'node_modules', 'bin', 'obj', 'dist', 'build', 'coverage', '.next', '.turbo', '.venv']);

export function listFiles(cwd) {
  try {
    const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
      cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024,
    });
    return out.split('\0').filter(Boolean).filter((f) => existsSync(join(cwd, f)));
  } catch {
    const files = [];
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          if (!SKIP_DIRS.has(entry.name)) walk(join(dir, entry.name));
        } else if (entry.isFile()) {
          files.push(relative(cwd, join(dir, entry.name)).split(sep).join('/'));
        }
      }
    };
    walk(cwd);
    return files;
  }
}

export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') { re += '(?:.*/)?'; i += 2; } else { re += '.*'; i += 1; }
    } else if (c === '*') {
      re += '[^/]*';
    } else if (c === '?') {
      re += '[^/]';
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`);
}

export function expandPath(pattern, paths) {
  return pattern.replace(/\{(\w+)\}/g, (_, k) => (paths[k] ?? `{${k}}`).replace(/\/+$/, ''));
}

export function matchFiles(files, patterns, paths) {
  const regs = patterns.map((p) => globToRegExp(expandPath(p, paths)));
  return files.filter((f) => regs.some((r) => r.test(f)));
}

// ---------------------------------------------------------------- reglas aplicables y probes

export function applicableRules(manifest, phase = manifest.phase) {
  const out = [];
  for (const pack of loadPacks()) {
    if (!manifest.rulesets.includes(pack.pack)) continue;
    for (const rule of pack.rules) {
      const phaseOk = rule.phases.includes('*') || rule.phases.includes(phase);
      const topoOk = !rule.topologies || rule.topologies.includes(manifest.topology);
      if (phaseOk && topoOk) out.push({ ...rule, pack: pack.pack });
    }
  }
  return out;
}

/** Ejecuta el probe de una regla. Devuelve { verdict, evidence } o null si la regla no tiene probe. */
export function runProbe(rule, ctx) {
  const probe = rule.probe;
  if (!probe) return null;
  switch (probe.type) {
    case 'manifest': {
      const { errors } = ctx.validation;
      return errors.length === 0
        ? { verdict: 'passed', evidence: `${MANIFEST_FILE} válido` }
        : { verdict: 'failed', evidence: errors.join('; ') };
    }
    case 'exists': {
      const hits = matchFiles(ctx.files, probe.paths, ctx.manifest.paths);
      return hits.length > 0
        ? { verdict: 'passed', evidence: `encontrado: ${hits.slice(0, 5).join(', ')}${hits.length > 5 ? ` (+${hits.length - 5})` : ''}` }
        : { verdict: 'failed', evidence: `no existe ninguno de: ${probe.paths.map((p) => expandPath(p, ctx.manifest.paths)).join(', ')}` };
    }
    case 'contains': {
      const hits = matchFiles(ctx.files, probe.paths, ctx.manifest.paths);
      if (hits.length === 0) {
        return { verdict: 'failed', evidence: `no existe ninguno de: ${probe.paths.join(', ')}` };
      }
      const re = new RegExp(probe.pattern, 'm');
      const matching = hits.filter((f) => {
        try { return re.test(readFileSync(join(ctx.cwd, f), 'utf8')); } catch { return false; }
      });
      return matching.length > 0
        ? { verdict: 'passed', evidence: `patrón presente en: ${matching.slice(0, 5).join(', ')}` }
        : { verdict: 'failed', evidence: `patrón ausente en: ${hits.slice(0, 5).join(', ')}` };
    }
    default:
      return { verdict: 'skipped', evidence: `tipo de probe desconocido "${probe.type}"` };
  }
}

function activeWaiver(manifest, ruleId, today) {
  return manifest.waivers.find((w) => w.rule === ruleId && typeof w.until === 'string' && w.until >= today);
}

/**
 * Plan de evaluación: reglas aplicables con el resultado de su probe.
 * mode "probe": el probe decide. mode "probe+check": el probe pasa y además Claude revisa el check.
 * mode "check": solo juicio de Claude.
 */
export function buildPlan(cwd, { phase, today = new Date().toISOString().slice(0, 10) } = {}) {
  const validation = loadAndValidate(cwd);
  if (!validation.manifest) return { ok: false, validation };
  const manifest = validation.manifest;
  const ctx = { cwd, files: listFiles(cwd), manifest, validation };
  const rules = applicableRules(manifest, phase ?? manifest.phase).map((rule) => {
    const probe = runProbe(rule, ctx);
    const waiver = activeWaiver(manifest, rule.id, today);
    let mode = 'check';
    if (probe && rule.check) mode = probe.verdict === 'passed' ? 'probe+check' : 'probe';
    else if (probe) mode = 'probe';
    return {
      id: rule.id, pack: rule.pack, title: rule.title, priority: rule.priority, mode,
      probe, check: rule.check ?? null, remediation: rule.remediation ?? null,
      waiver: waiver ? { reason: waiver.reason, until: waiver.until } : null,
    };
  });
  return { ok: true, manifest, phase: phase ?? manifest.phase, warnings: validation.warnings, rules };
}

// ---------------------------------------------------------------- veredicto

/**
 * Combina el plan con los resultados de Claude y calcula el veredicto.
 * Principio Evolith: una regla sin resultado es "skipped", y una MUST skipped bloquea igual que una failed.
 */
export function computeVerdict(plan, results = []) {
  const byId = new Map(results.map((r) => [r.id, r]));
  const unknown = results.filter((r) => !plan.rules.some((p) => p.id === r.id)).map((r) => r.id);
  const rows = plan.rules.map((rule) => {
    const given = byId.get(rule.id);
    let verdict;
    let evidence;
    if (rule.waiver) {
      verdict = 'waived';
      evidence = `excepción hasta ${rule.waiver.until}: ${rule.waiver.reason}`;
    } else if (given && VERDICTS.includes(given.verdict) && given.verdict !== 'waived') {
      verdict = given.verdict;
      evidence = given.evidence ?? '';
      // Claude no puede convertir en passed un probe determinista que falló.
      if (rule.probe?.verdict === 'failed' && verdict === 'passed') {
        verdict = 'failed';
        evidence = `probe: ${rule.probe.evidence}`;
      }
    } else if (rule.mode === 'probe') {
      verdict = rule.probe.verdict;
      evidence = rule.probe.evidence;
    } else {
      verdict = 'skipped';
      evidence = 'no evaluada';
    }
    const blocking = rule.priority === 'MUST' && (verdict === 'failed' || verdict === 'skipped');
    return { id: rule.id, pack: rule.pack, title: rule.title, priority: rule.priority, verdict, blocking, evidence, remediation: rule.remediation };
  });
  const count = (v) => rows.filter((r) => r.verdict === v).length;
  const blocking = rows.filter((r) => r.blocking);
  return {
    product: plan.manifest.name,
    phase: plan.phase,
    summary: {
      total: rows.length, passed: count('passed'), failed: count('failed'),
      skipped: count('skipped'), waived: count('waived'), blocking: blocking.length,
    },
    status: blocking.length === 0 ? 'PASSED' : 'BLOCKED',
    exitCode: blocking.length === 0 ? EXIT.PASS : EXIT.BLOCKED,
    unknownResults: unknown,
    rows,
  };
}

// ---------------------------------------------------------------- compuertas de fase

export function evaluateGate(cwd, { phase } = {}) {
  const validation = loadAndValidate(cwd);
  if (!validation.manifest) return { ok: false, validation };
  const manifest = validation.manifest;
  const phases = loadPhases();
  const current = phase ?? manifest.phase;
  const def = phases.phases[current];
  if (!def) return { ok: false, validation: { errors: [`fase desconocida "${current}"`], warnings: [] } };
  const idx = phases.order.indexOf(current);
  const next = phases.order[idx + 1] ?? null;
  const files = listFiles(cwd);
  const artifacts = def.exitArtifacts.map((a) => {
    const hits = matchFiles(files, a.paths, manifest.paths);
    return {
      id: a.id, title: a.title, expects: a.expects,
      paths: a.paths.map((p) => expandPath(p, manifest.paths)),
      found: hits.slice(0, 10), present: hits.length > 0,
    };
  });
  const missing = artifacts.filter((a) => !a.present).map((a) => a.id);
  return {
    ok: true, product: manifest.name, phase: current, title: def.title, goal: def.goal, next,
    artifacts, missing,
    mustRules: applicableRules(manifest, current).filter((r) => r.priority === 'MUST').map((r) => r.id),
  };
}

export function isDir(path) {
  try { return statSync(path).isDirectory(); } catch { return false; }
}
