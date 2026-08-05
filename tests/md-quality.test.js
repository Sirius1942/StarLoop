import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkFile, checkDirectory } from '../bin/md-quality.mjs';

const root = process.cwd();
const TMP = join(root, 'logs', '.test-md-quality-tmp');

// ── fixture helpers ─────────────────────────────────────────────────────────

function fixture(name, content) {
  return join(TMP, name);
}

function write(name, content) {
  writeFileSync(join(TMP, name), content, 'utf8');
}

// ── setup / teardown ────────────────────────────────────────────────────────

before(() => {
  mkdirSync(TMP, { recursive: true });
});

after(() => {
  rmSync(TMP, { recursive: true });
});

// ── checkFile unit tests ────────────────────────────────────────────────────

describe('md-quality checkFile', () => {
  it('reports no issues for a clean file', () => {
    write('clean.md', '# Hello World\n\nSome content.\n');
    const { issues } = checkFile(fixture('clean.md'));
    assert.deepEqual(issues, []);
  });

  it('detects missing trailing newline', () => {
    write('no-newline.md', '# Title\n\nContent');
    const { issues } = checkFile(fixture('no-newline.md'));
    assert.ok(issues.some((i) => i.includes('missing trailing newline')), `issues=${JSON.stringify(issues)}`);
  });

  it('detects missing H1', () => {
    write('no-h1.md', '## Section\n\nContent\n');
    const { issues } = checkFile(fixture('no-h1.md'));
    assert.ok(issues.some((i) => i.includes('no H1 heading')), `issues=${JSON.stringify(issues)}`);
  });

  it('detects empty H1', () => {
    write('empty-h1.md', '#  \n\nContent\n');
    const { issues } = checkFile(fixture('empty-h1.md'));
    assert.ok(issues.some((i) => i.includes('empty H1')), `issues=${JSON.stringify(issues)}`);
  });

  it('detects line exceeding custom limit', () => {
    const longLine = 'x'.repeat(201);
    write('long-line.md', `# Title\n\n${longLine}\n`);
    const { issues } = checkFile(fixture('long-line.md'), 200);
    assert.ok(issues.some((i) => i.includes('exceeds 200')), `issues=${JSON.stringify(issues)}`);
  });

  it('does not flag line at exactly the limit', () => {
    const exactLine = 'x'.repeat(200);
    write('exact-line.md', `# Title\n\n${exactLine}\n`);
    const { issues } = checkFile(fixture('exact-line.md'), 200);
    assert.ok(!issues.some((i) => i.includes('exceeds')), `unexpected issue: ${JSON.stringify(issues)}`);
  });

  it('reports unreadable path', () => {
    const { issues } = checkFile('/tmp/__nonexistent_md_file__.md');
    assert.ok(issues.some((i) => i.startsWith('unreadable:')), `issues=${JSON.stringify(issues)}`);
  });
});

// ── checkDirectory unit tests ───────────────────────────────────────────────

describe('md-quality checkDirectory', () => {
  it('returns error for missing directory', () => {
    const { error } = checkDirectory('/tmp/__nonexistent_dir__');
    assert.ok(error && error.includes('directory not found'));
  });

  it('returns empty results for directory with no .md files', () => {
    mkdirSync(join(TMP, 'empty-dir'), { recursive: true });
    const { results, duplicates } = checkDirectory(join(TMP, 'empty-dir'));
    assert.deepEqual(results, []);
    assert.deepEqual(duplicates, []);
  });

  it('detects duplicate H1 titles across files', () => {
    const dupDir = join(TMP, 'dup-dir');
    mkdirSync(dupDir, { recursive: true });
    writeFileSync(join(dupDir, 'a.md'), '# Shared Title\n\nContent A\n');
    writeFileSync(join(dupDir, 'b.md'), '# Shared Title\n\nContent B\n');
    const { duplicates } = checkDirectory(dupDir);
    assert.ok(duplicates.length > 0, 'expected duplicate H1 finding');
    assert.ok(duplicates[0].includes('Shared Title'));
  });

  it('clean fixture directory passes with no issues', () => {
    const cleanDir = join(TMP, 'clean-dir');
    mkdirSync(cleanDir, { recursive: true });
    writeFileSync(join(cleanDir, 'doc1.md'), '# First Doc\n\nContent\n');
    writeFileSync(join(cleanDir, 'doc2.md'), '# Second Doc\n\nContent\n');
    const { results, duplicates } = checkDirectory(cleanDir);
    const allIssues = [...results.flatMap((r) => r.issues), ...duplicates];
    assert.deepEqual(allIssues, []);
  });
});

// ── CLI smoke tests ─────────────────────────────────────────────────────────

describe('md-quality CLI', () => {
  it('md-quality.mjs exists and is readable', () => {
    assert.equal(existsSync(join(root, 'bin', 'md-quality.mjs')), true);
  });

  it('exits 0 on a clean directory', () => {
    const cleanDir = join(TMP, 'cli-clean-dir');
    mkdirSync(cleanDir, { recursive: true });
    writeFileSync(join(cleanDir, 'good.md'), '# Good\n\nAll fine.\n');
    const result = spawnSync('node', [join(root, 'bin', 'md-quality.mjs'), `--dir=${cleanDir}`], {
      encoding: 'utf8',
      cwd: root,
    });
    assert.equal(result.status, 0, `expected 0, got ${result.status}: ${result.stderr}`);
    assert.ok(result.stdout.includes('Result: PASS'), `stdout: ${result.stdout}`);
  });

  it('exits 1 when issues are found', () => {
    const failDir = join(TMP, 'cli-fail-dir');
    mkdirSync(failDir, { recursive: true });
    writeFileSync(join(failDir, 'bad.md'), '## No H1 here\n\nContent');
    const result = spawnSync('node', [join(root, 'bin', 'md-quality.mjs'), `--dir=${failDir}`], {
      encoding: 'utf8',
      cwd: root,
    });
    assert.equal(result.status, 1, `expected 1, got ${result.status}: ${result.stderr}`);
    assert.ok(result.stdout.includes('Result: FAIL'), `stdout: ${result.stdout}`);
  });

  it('reports issue count in summary line', () => {
    const countDir = join(TMP, 'cli-count-dir');
    mkdirSync(countDir, { recursive: true });
    writeFileSync(join(countDir, 'bad.md'), '## Section\n\nNo trailing newline');
    const result = spawnSync('node', [join(root, 'bin', 'md-quality.mjs'), `--dir=${countDir}`], {
      encoding: 'utf8',
      cwd: root,
    });
    assert.ok(result.stdout.includes('issue(s) found'), `stdout: ${result.stdout}`);
  });

  it('--json on a clean directory emits a single-line JSON object, exits 0', () => {
    const cleanDir = join(TMP, 'cli-json-clean-dir');
    mkdirSync(cleanDir, { recursive: true });
    writeFileSync(join(cleanDir, 'good.md'), '# Good\n\nAll fine.\n');
    const result = spawnSync('node', [join(root, 'bin', 'md-quality.mjs'), `--dir=${cleanDir}`, '--json'], {
      encoding: 'utf8',
      cwd: root,
    });
    assert.equal(result.status, 0, `expected 0, got ${result.status}: ${result.stderr}`);
    const lines = result.stdout.trim().split('\n');
    assert.equal(lines.length, 1, '--json output must be a single line');
    const parsed = JSON.parse(lines[0]);
    assert.equal(parsed.schemaVersion, '1');
    assert.equal(parsed.pass, true);
    assert.equal(parsed.totalIssues, 0);
    assert.ok(Array.isArray(parsed.results));
  });

  it('--json on a directory with issues exits 1 and reports totalIssues', () => {
    const failDir = join(TMP, 'cli-json-fail-dir');
    mkdirSync(failDir, { recursive: true });
    writeFileSync(join(failDir, 'bad.md'), '## No H1 here\n\nContent');
    const result = spawnSync('node', [join(root, 'bin', 'md-quality.mjs'), `--dir=${failDir}`, '--json'], {
      encoding: 'utf8',
      cwd: root,
    });
    assert.equal(result.status, 1, `expected 1, got ${result.status}: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout.trim());
    assert.equal(parsed.pass, false);
    assert.ok(parsed.totalIssues > 0);
  });
});
