import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { scanProject, scanRoot } from '../bin/starwheel-scanner.mjs';

const root = process.cwd();
const TMP  = join(root, 'logs', '.test-starwheel-scanner-tmp');

// ── setup / teardown ─────────────────────────────────────────────────────────

before(() => {
  mkdirSync(TMP, { recursive: true });
});

after(() => {
  rmSync(TMP, { recursive: true, force: true });
});

// ── scanProject unit tests ───────────────────────────────────────────────────

describe('starwheel-scanner scanProject', () => {
  it('returns correct shape fields', () => {
    const dir = join(TMP, 'shape-test');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'file.txt'), 'hello');

    const result = scanProject(dir);
    assert.ok(typeof result.project    === 'string',  'project must be string');
    assert.ok(typeof result.dir        === 'string',  'dir must be string');
    assert.ok(typeof result.score      === 'number',  'score must be number');
    assert.ok(['good', 'caution', 'avoid'].includes(result.category), 'category must be valid');
    assert.ok(Array.isArray(result.signals),  'signals must be array');
    assert.ok(Array.isArray(result.warnings), 'warnings must be array');
    assert.ok(typeof result.fileCount  === 'number',  'fileCount must be number');
  });

  it('empty directory gets avoid category', () => {
    const dir = join(TMP, 'empty-project');
    mkdirSync(dir, { recursive: true });

    const result = scanProject(dir);
    assert.equal(result.fileCount, 0);
    assert.equal(result.category, 'avoid');
    assert.ok(result.warnings.some((w) => w.includes('empty')));
  });

  it('project with README, package.json, test dir, and CLAUDE.md scores high', () => {
    const dir = join(TMP, 'full-project');
    mkdirSync(dir, { recursive: true });
    mkdirSync(join(dir, 'tests'), { recursive: true });
    writeFileSync(join(dir, 'README.md'),    '# Full Project\n');
    writeFileSync(join(dir, 'CLAUDE.md'),    '# CLAUDE\n');
    writeFileSync(join(dir, 'package.json'), '{"name":"full"}');
    writeFileSync(join(dir, 'tests', 'a.test.js'), '// test\n');

    const result = scanProject(dir);
    assert.ok(result.score >= 7, `expected score >= 7, got ${result.score}`);
    assert.equal(result.category, 'good');
    assert.ok(result.signals.some((s) => s.includes('README')));
    assert.ok(result.signals.some((s) => s.includes('CLAUDE.md')));
    assert.ok(result.signals.some((s) => s.includes('package.json')));
    assert.ok(result.signals.some((s) => s.includes('test directory')));
  });

  it('project with no readme, no manifest, not a git repo scores low', () => {
    const dir = join(TMP, 'minimal-project');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'notes.txt'), 'some note\n');

    const result = scanProject(dir);
    assert.ok(result.score < 7, `expected score < 7, got ${result.score}`);
    assert.ok(result.warnings.some((w) => w.includes('no README')));
    assert.ok(result.warnings.some((w) => w.includes('not a git repository')));
  });

  it('doc-like project name triggers documentation warning', () => {
    const dir = join(TMP, 'docs-only');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.md'), '# Docs\n');

    const result = scanProject(dir);
    assert.ok(result.warnings.some((w) => w.includes('documentation')));
  });

  it('demo-like project name triggers tooling/demo warning', () => {
    const dir = join(TMP, 'my-demo-project');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.js'), '// demo\n');

    const result = scanProject(dir);
    assert.ok(result.warnings.some((w) => w.includes('tooling/demo')));
  });

  it('fileCount reflects actual files under the directory', () => {
    const dir = join(TMP, 'file-count');
    mkdirSync(dir, { recursive: true });
    for (let i = 0; i < 5; i++) {
      writeFileSync(join(dir, `f${i}.txt`), `data${i}\n`);
    }

    const result = scanProject(dir);
    assert.equal(result.fileCount, 5);
  });

  it('results are sorted: good before caution before avoid', () => {
    const scanDir = join(TMP, 'sort-root');
    mkdirSync(scanDir, { recursive: true });

    // avoid-level project: empty
    const emptyDir = join(scanDir, 'zzz-empty');
    mkdirSync(emptyDir, { recursive: true });

    // good-level project: lots of markers
    const goodDir = join(scanDir, 'aaa-good');
    mkdirSync(goodDir, { recursive: true });
    mkdirSync(join(goodDir, 'tests'), { recursive: true });
    writeFileSync(join(goodDir, 'README.md'),    '# Good\n');
    writeFileSync(join(goodDir, 'CLAUDE.md'),    '# CLAUDE\n');
    writeFileSync(join(goodDir, 'package.json'), '{"name":"good"}');
    writeFileSync(join(goodDir, 'tests', 'a.test.js'), '// test\n');

    const results = scanRoot(scanDir);
    assert.ok(results.length >= 2, 'should have at least 2 results');
    const categories = results.map((r) => r.category);
    const goodIdx  = categories.indexOf('good');
    const avoidIdx = categories.lastIndexOf('avoid');
    if (goodIdx !== -1 && avoidIdx !== -1) {
      assert.ok(goodIdx < avoidIdx, 'good must come before avoid in sorted results');
    }
  });
});

// ── CLI smoke tests ──────────────────────────────────────────────────────────

describe('starwheel-scanner CLI', () => {
  it('starwheel-scanner.mjs exists', () => {
    assert.ok(existsSync(join(root, 'bin', 'starwheel-scanner.mjs')));
  });

  it('exits 0 and prints summary for a valid root', () => {
    const cliRoot = join(TMP, 'cli-root');
    const projDir = join(cliRoot, 'my-project');
    mkdirSync(projDir, { recursive: true });
    writeFileSync(join(projDir, 'README.md'), '# My Project\n');

    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-scanner.mjs'), `--root=${cliRoot}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('[starwheel-scanner]'), `stdout: ${result.stdout}`);
    assert.ok(result.stdout.includes('projects:'),           `stdout: ${result.stdout}`);
  });

  it('exits 1 for a nonexistent root', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-scanner.mjs'), '--root=/tmp/__no_such_starwheel_root__'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 1, `expected exit 1, got ${result.status}`);
  });

  it('--json emits valid JSON object with expected top-level keys', () => {
    const jsonRoot = join(TMP, 'json-root');
    const projDir  = join(jsonRoot, 'alpha-project');
    mkdirSync(projDir, { recursive: true });
    writeFileSync(join(projDir, 'README.md'), '# Alpha\n');
    writeFileSync(join(projDir, 'package.json'), '{"name":"alpha"}');

    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-scanner.mjs'), `--root=${jsonRoot}`, '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);

    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); });
    assert.ok(typeof parsed === 'object' && parsed !== null, 'expected JSON object');
    for (const key of ['scannedAt', 'root', 'projects']) {
      assert.ok(key in parsed, `missing key: ${key}`);
    }
    assert.ok(Array.isArray(parsed.projects), 'projects must be array');
    assert.equal(parsed.projects.length, 1);
    const [p] = parsed.projects;
    for (const k of ['project', 'dir', 'score', 'category', 'signals', 'warnings', 'fileCount']) {
      assert.ok(k in p, `missing project key: ${k}`);
    }
  });

  it('JSON output categories are only good/caution/avoid', () => {
    const catRoot = join(TMP, 'category-root');
    const goodDir = join(catRoot, 'well-setup');
    mkdirSync(goodDir, { recursive: true });
    mkdirSync(join(goodDir, 'tests'), { recursive: true });
    writeFileSync(join(goodDir, 'README.md'),    '# Well Setup\n');
    writeFileSync(join(goodDir, 'CLAUDE.md'),    '# CLAUDE\n');
    writeFileSync(join(goodDir, 'package.json'), '{"name":"ws"}');
    writeFileSync(join(goodDir, 'tests', 'x.test.js'), '// t\n');

    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-scanner.mjs'), `--root=${catRoot}`, '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    for (const p of parsed.projects) {
      assert.ok(['good', 'caution', 'avoid'].includes(p.category), `invalid category: ${p.category}`);
    }
  });

  it('--output writes a JSON file and prints a confirmation line to stdout', () => {
    const outRoot   = join(TMP, 'output-root');
    const projDir   = join(outRoot, 'beta-project');
    const outFile   = join(TMP, 'output-report', 'report.json');
    mkdirSync(projDir, { recursive: true });
    writeFileSync(join(projDir, 'README.md'), '# Beta\n');
    writeFileSync(join(projDir, 'package.json'), '{"name":"beta"}');

    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-scanner.mjs'), `--root=${outRoot}`, `--output=${outFile}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('report written to'), `stdout: ${result.stdout}`);
    assert.ok(existsSync(outFile), `expected output file to exist at ${outFile}`);

    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(readFileSync(outFile, 'utf8')); });
    assert.ok(Array.isArray(parsed.projects), 'file content must have projects array');
  });

  it('JSON output has summary counts and groups with grouped order preserved', () => {
    const grpRoot   = join(TMP, 'groups-root');
    const goodDir   = join(grpRoot, 'zz-good');
    const avoidDir  = join(grpRoot, 'aa-avoid');
    mkdirSync(goodDir,  { recursive: true });
    mkdirSync(avoidDir, { recursive: true });
    mkdirSync(join(goodDir, 'tests'), { recursive: true });
    writeFileSync(join(goodDir, 'README.md'),    '# Good\n');
    writeFileSync(join(goodDir, 'CLAUDE.md'),    '# CLAUDE\n');
    writeFileSync(join(goodDir, 'package.json'), '{"name":"good"}');
    writeFileSync(join(goodDir, 'tests', 'a.test.js'), '// test\n');
    // avoidDir intentionally left empty → avoid category

    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-scanner.mjs'), `--root=${grpRoot}`, '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);

    const parsed = JSON.parse(result.stdout);

    // summary counts
    assert.ok('summary' in parsed, 'missing key: summary');
    assert.equal(typeof parsed.summary.total,   'number', 'summary.total must be number');
    assert.equal(typeof parsed.summary.good,    'number', 'summary.good must be number');
    assert.equal(typeof parsed.summary.caution, 'number', 'summary.caution must be number');
    assert.equal(typeof parsed.summary.avoid,   'number', 'summary.avoid must be number');
    assert.equal(parsed.summary.total, parsed.projects.length, 'summary.total must equal projects.length');
    assert.equal(
      parsed.summary.good + parsed.summary.caution + parsed.summary.avoid,
      parsed.summary.total,
      'category counts must sum to total',
    );

    // groups structure
    assert.ok('groups' in parsed, 'missing key: groups');
    assert.ok(Array.isArray(parsed.groups.good),    'groups.good must be array');
    assert.ok(Array.isArray(parsed.groups.caution), 'groups.caution must be array');
    assert.ok(Array.isArray(parsed.groups.avoid),   'groups.avoid must be array');

    // all items in each group have the correct category
    for (const p of parsed.groups.good)    assert.equal(p.category, 'good');
    for (const p of parsed.groups.caution) assert.equal(p.category, 'caution');
    for (const p of parsed.groups.avoid)   assert.equal(p.category, 'avoid');

    // groups.good length matches summary.good
    assert.equal(parsed.groups.good.length,    parsed.summary.good);
    assert.equal(parsed.groups.caution.length, parsed.summary.caution);
    assert.equal(parsed.groups.avoid.length,   parsed.summary.avoid);

    // ranking order within a group: scores must be non-increasing
    for (const cat of ['good', 'caution', 'avoid']) {
      const items = parsed.groups[cat];
      for (let i = 1; i < items.length; i++) {
        assert.ok(
          items[i - 1].score >= items[i].score,
          `groups.${cat} is not sorted by score desc at index ${i}`,
        );
      }
    }

    // backward compat: projects array still present
    assert.ok(Array.isArray(parsed.projects), 'projects must still be an array');
  });

  it('--output file also contains summary and groups', () => {
    const outRoot2  = join(TMP, 'sg-output-root');
    const projDir2  = join(outRoot2, 'delta-project');
    const outFile2  = join(TMP, 'sg-output', 'report.json');
    mkdirSync(projDir2, { recursive: true });
    writeFileSync(join(projDir2, 'README.md'), '# Delta\n');

    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-scanner.mjs'), `--root=${outRoot2}`, `--output=${outFile2}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(readFileSync(outFile2, 'utf8'));
    assert.ok('summary' in parsed, 'file JSON missing summary');
    assert.ok('groups'  in parsed, 'file JSON missing groups');
    assert.ok('projects' in parsed, 'file JSON missing projects (backward compat)');
  });

  it('--output --json writes file AND prints JSON to stdout', () => {
    const comboRoot = join(TMP, 'combo-root');
    const projDir   = join(comboRoot, 'gamma-project');
    const outFile   = join(TMP, 'combo-report', 'report.json');
    mkdirSync(projDir, { recursive: true });
    writeFileSync(join(projDir, 'README.md'), '# Gamma\n');

    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-scanner.mjs'), `--root=${comboRoot}`, `--output=${outFile}`, '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(existsSync(outFile), `expected output file at ${outFile}`);

    // stdout must be parseable JSON (not just a confirmation message)
    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `stdout should be JSON; got: ${result.stdout}`);
    assert.ok('projects' in parsed, 'stdout JSON must have projects key');
  });
});
