import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseYaml, YamlError } from '../plugins/evolith/scripts/lib/yaml.mjs';
import {
  buildPlan, computeVerdict, evaluateGate, globToRegExp, loadPacks, loadPhases, validateManifest,
} from '../plugins/evolith/scripts/lib/core.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(ROOT, 'plugins/evolith/scripts/evolith.mjs');
const tmpDirs = [];
after(() => tmpDirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function repo(files) {
  const dir = mkdtempSync(join(tmpdir(), 'evolith-'));
  tmpDirs.push(dir);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

const MANIFEST = (overrides = '') => `apiVersion: evolith.dev/lite-v1
kind: Product
metadata:
  name: demo
spec:
  topology: modular-monolith
  phase: construction
  stack:
    languages: [typescript]
  rulesets: [core, security, ci, typescript]
${overrides}`;

describe('yaml', () => {
  test('mapas, listas, comentarios y escalares', () => {
    const doc = parseYaml(`# cabecera
a: 1
b: "hola # no es comentario"
c: [x, 'y z', 3]
d:
  e: true
  f: null
g:
  - uno
  - k: v
    w: 2
h:
- suelto
`);
    assert.deepEqual(doc, {
      a: 1, b: 'hola # no es comentario', c: ['x', 'y z', 3],
      d: { e: true, f: null }, g: ['uno', { k: 'v', w: 2 }], h: ['suelto'],
    });
  });

  test('rechaza lo no soportado con número de línea', () => {
    assert.throws(() => parseYaml('a: {b: 1}'), YamlError);
    assert.throws(() => parseYaml('a: 1\na: 2'), /línea 2: clave duplicada/);
    assert.throws(() => parseYaml('a: |\n  texto'), /bloques/);
  });
});

describe('catálogo', () => {
  test('ids únicos, prioridades y fases válidas', () => {
    const phases = loadPhases().order;
    const ids = new Set();
    for (const pack of loadPacks()) {
      for (const r of pack.rules) {
        assert.ok(!ids.has(r.id), `id duplicado ${r.id}`);
        ids.add(r.id);
        assert.ok(['MUST', 'SHOULD', 'COULD'].includes(r.priority), r.id);
        assert.ok(r.probe || r.check, `${r.id} necesita probe o check`);
        for (const p of r.phases) assert.ok(p === '*' || phases.includes(p), `${r.id}: fase ${p}`);
      }
    }
  });
});

describe('manifiesto', () => {
  test('válido con valores por defecto', () => {
    const { errors, manifest } = validateManifest(parseYaml(MANIFEST()));
    assert.deepEqual(errors, []);
    assert.equal(manifest.paths.adr, 'docs/adr');
  });

  test('reporta topología, fase y pack inválidos', () => {
    const { errors } = validateManifest(parseYaml(MANIFEST().replace('modular-monolith', 'spaghetti').replace('phase: construction', 'phase: x').replace('ci, typescript]', 'ci, typescript, nope]')));
    assert.ok(errors.some((e) => e.includes('spec.topology')));
    assert.ok(errors.some((e) => e.includes('spec.phase')));
    assert.ok(errors.some((e) => e.includes('"nope"')));
  });

  test('las excepciones exigen regla existente, motivo y fecha', () => {
    const { errors, warnings } = validateManifest(parseYaml(MANIFEST(`  waivers:
    - rule: EVL-NOPE-1
      reason: corto
      until: mañana
    - rule: EVL-CI-001
      reason: "Pipeline en construcción"
      until: 2020-01-01
`)), { today: '2026-12-12' });
    assert.equal(errors.length, 3);
    assert.ok(warnings.some((w) => w.includes('venció')));
  });
});

describe('globs', () => {
  test('*, ** y extensiones', () => {
    assert.ok(globToRegExp('**/*.csproj').test('src/A/A.csproj'));
    assert.ok(globToRegExp('**/*.csproj').test('A.csproj'));
    assert.ok(globToRegExp('docs/adr/0001-*.md').test('docs/adr/0001-topologia.md'));
    assert.ok(!globToRegExp('docs/adr/*.md').test('docs/adr/sub/x.md'));
    assert.ok(globToRegExp('contracts/**').test('contracts/v1/orders.yaml'));
  });
});

describe('plan y veredicto', () => {
  const dir = repo({
    'evolith.lite.yaml': MANIFEST(),
    'README.md': '# demo',
    '.gitignore': 'node_modules\n.env\n',
    'package-lock.json': '{}',
    'tsconfig.json': '{ "compilerOptions": { "strict": true } }',
  });

  test('los probes deciden lo determinista', () => {
    const plan = buildPlan(dir);
    assert.ok(plan.ok);
    const byId = Object.fromEntries(plan.rules.map((r) => [r.id, r]));
    assert.equal(byId['EVL-CORE-001'].probe.verdict, 'passed');
    assert.equal(byId['EVL-SEC-002'].probe.verdict, 'passed');
    assert.equal(byId['EVL-TS-001'].mode, 'probe+check');
    assert.equal(byId['EVL-CI-001'].probe.verdict, 'failed');
    assert.equal(byId['EVL-SEC-001'].mode, 'check');
    assert.ok(!byId['EVL-ARCH-001'], 'el pack architecture no está activo');
  });

  test('MUST sin evaluar bloquea; un probe fallido no se puede aprobar', () => {
    const plan = buildPlan(dir);
    const v = computeVerdict(plan, [{ id: 'EVL-CI-001', verdict: 'passed', evidence: 'confía en mí' }]);
    const row = (id) => v.rows.find((r) => r.id === id);
    assert.equal(row('EVL-CI-001').verdict, 'failed');
    assert.equal(row('EVL-SEC-001').verdict, 'skipped');
    assert.equal(row('EVL-SEC-001').blocking, true);
    assert.equal(v.status, 'BLOCKED');
    assert.equal(v.exitCode, 2);
  });

  test('con todo evaluado y excepción vigente pasa', () => {
    const d = repo({
      'evolith.lite.yaml': MANIFEST(`  waivers:
    - rule: EVL-CI-001
      reason: "Pipeline en construcción, ver ADR-0003"
      until: 2999-01-01
`),
      'README.md': '# demo', '.gitignore': '.env\n', 'package-lock.json': '{}',
      'tsconfig.json': '{ "compilerOptions": { "strict": true } }',
      'docs/adr/0001-topologia.md': '# ADR-0001',
    });
    const plan = buildPlan(d);
    const results = plan.rules.filter((r) => r.mode !== 'probe' && !r.waiver).map((r) => ({ id: r.id, verdict: 'passed', evidence: 'ok' }));
    const v = computeVerdict(plan, results);
    assert.equal(v.rows.find((r) => r.id === 'EVL-CI-001').verdict, 'waived');
    assert.equal(v.status, 'PASSED', JSON.stringify(v.rows.filter((r) => r.blocking)));
  });
});

describe('compuerta', () => {
  test('discovery bloquea sin artefactos y pasa con ellos', () => {
    const base = { 'evolith.lite.yaml': MANIFEST().replace('phase: construction', 'phase: discovery') };
    const empty = evaluateGate(repo(base));
    assert.deepEqual(empty.missing, ['vision', 'risks', 'topology-adr']);
    assert.equal(empty.next, 'design');
    const full = evaluateGate(repo({
      ...base,
      'docs/product/vision.md': 'x', 'docs/product/risks.md': 'x', 'docs/adr/0001-topologia.md': 'x',
    }));
    assert.deepEqual(full.missing, []);
  });
});

describe('CLI', () => {
  const run = (args, opts = {}) => spawnSync('node', [CLI, ...args], { encoding: 'utf8', ...opts });

  test('init crea un manifiesto válido y no sobrescribe', () => {
    const dir = repo({});
    const r = run(['init', '--cwd', dir, '--name', 'mi-api', '--topology', 'microservices', '--languages', 'csharp,typescript']);
    assert.equal(r.status, 0, r.stderr);
    const yaml = parseYaml(readFileSync(join(dir, 'evolith.lite.yaml'), 'utf8'));
    assert.deepEqual(yaml.spec.rulesets, ['core', 'architecture', 'security', 'ci', 'dotnet', 'typescript']);
    assert.equal(run(['init', '--cwd', dir]).status, 3);
    assert.equal(run(['check-manifest', '--cwd', dir]).status, 0);
  });

  test('hook de sesión: silencio sin manifiesto, contexto con él', () => {
    assert.equal(run(['hook-session', '--cwd', repo({})]).stdout, '');
    const out = JSON.parse(run(['hook-session', '--cwd', repo({ 'evolith.lite.yaml': MANIFEST() })]).stdout);
    assert.match(out.hookSpecificOutput.additionalContext, /fase construction/);
  });

  test('detecta un repo gobernado por Evolith Core sin manifiesto Lite', () => {
    const dir = repo({ 'evolith.yaml': 'apiVersion: evolith.dev/v1\nkind: Satellite\nmetadata:\n  name: tracker\nspec:\n  gates: {}\n' });
    const out = JSON.parse(run(['hook-session', '--cwd', dir]).stdout);
    assert.match(out.hookSpecificOutput.additionalContext, /Evolith Core/);
    assert.equal(run(['init', '--cwd', dir, '--languages', 'csharp']).status, 0);
    assert.match(readFileSync(join(dir, 'evolith.lite.yaml'), 'utf8'), /name: tracker/);
  });

  test('hook post-edición: bloquea un manifiesto roto e ignora otros ficheros', () => {
    const dir = repo({ 'evolith.lite.yaml': MANIFEST().replace('phase: construction', 'phase: nope') });
    const input = (file) => JSON.stringify({ cwd: dir, tool_name: 'Edit', tool_input: { file_path: join(dir, file) } });
    const bad = run(['hook-post-edit', '--cwd', dir], { input: input('evolith.lite.yaml') });
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /spec.phase/);
    assert.equal(run(['hook-post-edit', '--cwd', dir], { input: input('src/x.ts') }).status, 0);
  });

  test('verdict guarda el informe y sale con 2 si bloquea', () => {
    const dir = repo({ 'evolith.lite.yaml': MANIFEST(), 'README.md': '# x' });
    const r = run(['verdict', '--cwd', dir, '--report']);
    assert.equal(r.status, 2);
    assert.match(r.stdout, /BLOCKED/);
    assert.match(r.stdout, /\.evolith\/reports\//);
  });

  test('comando desconocido es invocación inválida', () => {
    assert.equal(run(['nope']).status, 3);
  });
});

test('plugin.json y marketplace.json son coherentes', () => {
  const plugin = JSON.parse(readFileSync(join(ROOT, 'plugins/evolith/.claude-plugin/plugin.json'), 'utf8'));
  const market = JSON.parse(readFileSync(join(ROOT, '.claude-plugin/marketplace.json'), 'utf8'));
  const entry = market.plugins.find((p) => p.name === plugin.name);
  assert.ok(entry);
  assert.equal(entry.version, plugin.version);
  assert.equal(execFileSync('node', [CLI, 'rules']).toString().length > 0, true);
});
