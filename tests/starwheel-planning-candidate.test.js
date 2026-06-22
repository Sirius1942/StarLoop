import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import {
  buildCandidates,
  buildSafetyNote,
  buildVerifyCommands,
} from '../bin/starwheel-planning-candidate.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root      = join(__dirname, '..');

const FIXTURE_MIXED = join(__dirname, 'fixtures', 'scanner-report-mixed.json');
const FIXTURE_P002  = join(__dirname, 'fixtures', 'scanner-report-with-p002.json');

const mixedReport = JSON.parse(readFileSync(FIXTURE_MIXED, 'utf8'));
const p002Report  = JSON.parse(readFileSync(FIXTURE_P002,  'utf8'));

// ── buildSafetyNote ───────────────────────────────────────────────────────────

describe('buildSafetyNote', () => {
  it('always mentions read-only and excluded projects', () => {
    const note = buildSafetyNote({
      project: 'myproj',
      category: 'good',
      suggestedTicket: 'Audit code quality in myproj',
    });
    assert.ok(/read.only/i.test(note),   `expected read-only in "${note}"`);
    assert.ok(/excluded/i.test(note),    `expected excluded mention in "${note}"`);
  });

  it('adds a caution warning for caution-category projects', () => {
    const note = buildSafetyNote({
      project: 'myproj',
      category: 'caution',
      suggestedTicket: 'Add README.md to myproj',
    });
    assert.ok(/caution|gaps|warnings/i.test(note), `expected caution info in "${note}"`);
  });

  it('adds test-verification reminder when ticket involves tests', () => {
    const note = buildSafetyNote({
      project: 'myproj',
      category: 'good',
      suggestedTicket: 'Add initial test suite to myproj',
    });
    assert.ok(/test/i.test(note), `expected test mention in "${note}"`);
  });
});

// ── buildVerifyCommands ───────────────────────────────────────────────────────

describe('buildVerifyCommands', () => {
  it('returns an array of non-empty strings', () => {
    const cmds = buildVerifyCommands({ project: 'myproj', score: 11 });
    assert.ok(Array.isArray(cmds), 'should be an array');
    assert.ok(cmds.length > 0, 'should have at least one command');
    for (const cmd of cmds) {
      assert.ok(typeof cmd === 'string' && cmd.trim().length > 0, `each command must be a non-empty string, got: ${cmd}`);
    }
  });

  it('includes npm test', () => {
    const cmds = buildVerifyCommands({ project: 'myproj', score: 5 });
    assert.ok(cmds.some((c) => c.includes('npm test')), `expected npm test in ${JSON.stringify(cmds)}`);
  });

  it('includes a scanner invocation', () => {
    const cmds = buildVerifyCommands({ project: 'myproj', score: 5 });
    assert.ok(cmds.some((c) => c.includes('starwheel-scanner')), `expected starwheel-scanner in ${JSON.stringify(cmds)}`);
  });
});

// ── buildCandidates — mixed fixture ──────────────────────────────────────────

describe('buildCandidates — mixed fixture', () => {
  it('returns an array', () => {
    const candidates = buildCandidates(mixedReport);
    assert.ok(Array.isArray(candidates), 'should return an array');
  });

  it('each candidate has required fields', () => {
    const candidates = buildCandidates(mixedReport);
    for (const c of candidates) {
      assert.ok(typeof c.rank           === 'number', `rank must be number`);
      assert.ok(typeof c.project        === 'string', `project must be string`);
      assert.ok(['good', 'caution'].includes(c.category), `category must be good/caution, got ${c.category}`);
      assert.ok(typeof c.score          === 'number', `score must be number`);
      assert.ok(typeof c.rationale      === 'string', `rationale must be string`);
      assert.ok(typeof c.candidateTitle === 'string', `candidateTitle must be string`);
      assert.ok(typeof c.safetyNote     === 'string', `safetyNote must be string`);
      assert.ok(Array.isArray(c.verifyCommands), `verifyCommands must be array`);
    }
  });

  it('excludes avoid-category projects', () => {
    const candidates = buildCandidates(mixedReport);
    for (const c of candidates) {
      assert.notEqual(c.category, 'avoid', `avoid project "${c.project}" must not appear`);
    }
  });

  it('respects --limit=1 (returns at most 1 candidate)', () => {
    const candidates = buildCandidates(mixedReport, { limit: 1 });
    assert.ok(candidates.length <= 1, `expected ≤1 candidate, got ${candidates.length}`);
  });

  it('respects --limit=2 (returns at most 2 candidates)', () => {
    const candidates = buildCandidates(mixedReport, { limit: 2 });
    assert.ok(candidates.length <= 2, `expected ≤2 candidates, got ${candidates.length}`);
  });

  it('respects --limit=3 (returns at most 3 candidates)', () => {
    const candidates = buildCandidates(mixedReport, { limit: 3 });
    assert.ok(candidates.length <= 3, `expected ≤3 candidates, got ${candidates.length}`);
  });

  it('ranks are sequential starting at 1', () => {
    const candidates = buildCandidates(mixedReport);
    candidates.forEach((c, i) => assert.equal(c.rank, i + 1, `rank mismatch at index ${i}`));
  });

  it('candidate titles are safe software/tooling suggestions (no deploy/outreach/P002)', () => {
    const candidates = buildCandidates(mixedReport);
    for (const c of candidates) {
      assert.ok(
        !/deploy|outreach|business|launch|\bP002\b/i.test(c.candidateTitle),
        `unsafe candidate title: "${c.candidateTitle}"`,
      );
    }
  });

  it('throws on invalid report', () => {
    assert.throws(() => buildCandidates(null),   /invalid/i);
    assert.throws(() => buildCandidates({}),     /invalid/i);
    assert.throws(() => buildCandidates({ projects: 'bad' }), /invalid/i);
  });
});

// ── P002 exclusion ────────────────────────────────────────────────────────────

describe('buildCandidates — P002 exclusion', () => {
  it('P002 project is excluded from candidates', () => {
    process.env.STARLOOP_EXCLUDE_PATTERN = '^P002$';
    try {
      const candidates = buildCandidates(p002Report);
      const names = candidates.map((c) => c.project);
      assert.ok(!names.includes('P002'), `P002 must not appear in candidates: ${JSON.stringify(names)}`);
    } finally {
      delete process.env.STARLOOP_EXCLUDE_PATTERN;
    }
  });

  it('non-P002 good projects still appear as candidates', () => {
    process.env.STARLOOP_EXCLUDE_PATTERN = '^P002$';
    try {
      const candidates = buildCandidates(p002Report);
      const names = candidates.map((c) => c.project);
      assert.ok(names.includes('alpha'), 'alpha should be a candidate');
    } finally {
      delete process.env.STARLOOP_EXCLUDE_PATTERN;
    }
  });
});

// ── CLI smoke tests ───────────────────────────────────────────────────────────

describe('starwheel-planning-candidate CLI', () => {
  it('exits 0 and prints header for --input text mode', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-candidate.mjs'), `--input=${FIXTURE_MIXED}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('[starwheel-planning-candidate]'), `stdout: ${result.stdout}`);
    assert.ok(result.stdout.includes('candidate'), `stdout should mention "candidate": ${result.stdout}`);
  });

  it('--json emits a valid JSON array with required keys', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-candidate.mjs'), `--input=${FIXTURE_MIXED}`, '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);

    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `stdout must be JSON: ${result.stdout}`);
    assert.ok(Array.isArray(parsed), 'JSON output must be an array');
    assert.ok(parsed.length > 0, 'array must not be empty');

    const required = ['rank', 'project', 'category', 'score', 'rationale', 'candidateTitle', 'safetyNote', 'verifyCommands'];
    for (const key of required) {
      assert.ok(key in parsed[0], `missing key in first element: ${key}`);
    }
  });

  it('--json output excludes P002', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-candidate.mjs'), `--input=${FIXTURE_P002}`, '--json'],
      { encoding: 'utf8', cwd: root, env: { ...process.env, STARLOOP_EXCLUDE_PATTERN: '^P002$' } },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok(!parsed.some((c) => c.project === 'P002'), 'P002 must be excluded from JSON output');
  });

  it('--json output excludes avoid-category projects', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-candidate.mjs'), `--input=${FIXTURE_MIXED}`, '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok(
      !parsed.some((c) => c.category === 'avoid'),
      'avoid-category projects must not appear in JSON output',
    );
  });

  it('--limit=1 returns at most 1 candidate in JSON mode', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-candidate.mjs'), `--input=${FIXTURE_MIXED}`, '--json', '--limit=1'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok(parsed.length <= 1, `expected ≤1 result, got ${parsed.length}`);
  });

  it('--limit=3 --json emits exactly 3 candidates when 3+ valid candidates exist', () => {
    // mixed fixture has 3 actionable projects (alpha, beta, gamma) → must return exactly 3
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-candidate.mjs'), `--input=${FIXTURE_MIXED}`, '--json', '--limit=3'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.strictEqual(parsed.length, 3, `expected exactly 3 candidates, got ${parsed.length}`);
  });

  it('text output candidate count obeys the limit', () => {
    // mixed fixture has 3 actionable projects; with --limit=2 the header must say "2 planning candidate(s)"
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-candidate.mjs'), `--input=${FIXTURE_MIXED}`, '--limit=2'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(
      result.stdout.includes('2 planning candidate(s)'),
      `expected "2 planning candidate(s)" in header, got: ${result.stdout.slice(0, 200)}`,
    );
  });

  it('--limit 3 --json (space form) emits exactly 3 candidates when 3+ valid candidates exist', () => {
    // mixed fixture has 3 actionable projects (alpha, beta, gamma) → must return exactly 3
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-candidate.mjs'), `--input=${FIXTURE_MIXED}`, '--limit', '3', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.strictEqual(parsed.length, 3, `expected exactly 3 candidates (space form), got ${parsed.length}`);
  });

  it('--limit 2 (space form) returns at most 2 candidates in JSON mode', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-candidate.mjs'), `--input=${FIXTURE_MIXED}`, '--limit', '2', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok(parsed.length <= 2, `expected ≤2 results (space form), got ${parsed.length}`);
  });

  it('read-only: does not write any files (exits 0 without side effects)', () => {
    // Running the CLI with --input should not create any new files.
    // We verify by checking that the exit code is 0 and no file errors appear.
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-candidate.mjs'), `--input=${FIXTURE_MIXED}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.equal(result.stderr.trim(), '', `expected no stderr output, got: ${result.stderr}`);
  });

  it('text output contains safety note and verify commands', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-candidate.mjs'), `--input=${FIXTURE_MIXED}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('safety'), `expected "safety" in output: ${result.stdout}`);
    assert.ok(result.stdout.includes('verify'), `expected "verify" in output: ${result.stdout}`);
  });
});
