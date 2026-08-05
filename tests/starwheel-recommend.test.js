import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import { suggestTicket, buildRationale, buildRecommendations } from '../bin/starwheel-recommend.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root      = join(__dirname, '..');

const FIXTURE_MIXED  = join(__dirname, 'fixtures', 'scanner-report-mixed.json');
const FIXTURE_P002   = join(__dirname, 'fixtures', 'scanner-report-with-p002.json');

const mixedReport = JSON.parse(readFileSync(FIXTURE_MIXED,  'utf8'));
const p002Report  = JSON.parse(readFileSync(FIXTURE_P002,   'utf8'));

// ── suggestTicket unit tests ──────────────────────────────────────────────────

describe('suggestTicket', () => {
  it('suggests README when none exists', () => {
    const ticket = suggestTicket({
      project: 'myproj',
      category: 'caution',
      signals: ['has package.json'],
      warnings: ['no README', 'not a git repository'],
    });
    assert.ok(ticket.toLowerCase().includes('readme'), `expected README in "${ticket}"`);
  });

  it('suggests manifest when none exists (and has README)', () => {
    const ticket = suggestTicket({
      project: 'myproj',
      category: 'caution',
      signals: ['has README'],
      warnings: ['no package manifest'],
    });
    assert.ok(
      /manifest|package|清单/i.test(ticket),
      `expected manifest/package/清单 in "${ticket}"`,
    );
  });

  it('suggests CLAUDE.md when missing but other signals are good', () => {
    const ticket = suggestTicket({
      project: 'myproj',
      category: 'good',
      signals: ['has README', 'has package.json', 'has test directory', 'git working tree is clean'],
      warnings: [],
    });
    assert.ok(/claude/i.test(ticket), `expected CLAUDE.md in "${ticket}"`);
  });

  it('suggests test suite when missing but repo is otherwise healthy', () => {
    const ticket = suggestTicket({
      project: 'myproj',
      category: 'good',
      signals: ['has README', 'has CLAUDE.md', 'has package.json', 'git working tree is clean'],
      warnings: [],
    });
    assert.ok(/test|测试/i.test(ticket), `expected "test"/测试 in "${ticket}"`);
  });

  it('suggests quality audit for fully-equipped projects', () => {
    const ticket = suggestTicket({
      project: 'myproj',
      category: 'good',
      signals: ['has README', 'has CLAUDE.md', 'has package.json', 'has test directory', 'git working tree is clean'],
      warnings: [],
    });
    assert.ok(
      /audit|quality|improve|审计|改进|质量/i.test(ticket),
      `expected audit/quality/improve/审计/改进/质量 in "${ticket}"`,
    );
  });

  it('never suggests P002 work', () => {
    // P002 is excluded at the buildRecommendations layer, but suggestTicket
    // itself should not produce a ticket referencing P002 deployment work.
    const ticket = suggestTicket({
      project: 'someproj',
      category: 'good',
      signals: ['has README', 'has CLAUDE.md', 'has package.json', 'has test directory'],
      warnings: [],
    });
    assert.ok(!/\bP002\b/.test(ticket), `ticket must not reference P002: "${ticket}"`);
    assert.ok(!/deploy|outreach|business/i.test(ticket), `ticket must not be external/deploy: "${ticket}"`);
  });
});

// ── buildRationale unit tests ─────────────────────────────────────────────────

describe('buildRationale', () => {
  it('good category mentions score and a positive signal', () => {
    const rationale = buildRationale({
      category: 'good',
      signals: ['has README', 'has CLAUDE.md', 'git working tree is clean'],
      warnings: [],
      score: 11,
    });
    assert.ok(rationale.includes('11'), `expected score 11 in "${rationale}"`);
    assert.ok(/strong|candidate/i.test(rationale), `expected "Strong candidate" in "${rationale}"`);
  });

  it('caution category mentions score and a warning', () => {
    const rationale = buildRationale({
      category: 'caution',
      signals: ['has README'],
      warnings: ['not a git repository'],
      score: 5,
    });
    assert.ok(rationale.includes('5'), `expected score 5 in "${rationale}"`);
    assert.ok(/attention|usable/i.test(rationale), `expected usable/attention in "${rationale}"`);
  });

  it('avoid category communicates not recommended', () => {
    const rationale = buildRationale({
      category: 'avoid',
      signals: [],
      warnings: ['empty directory', 'not a git repository'],
      score: -6,
    });
    assert.ok(/not recommended|avoid/i.test(rationale), `expected "not recommended" in "${rationale}"`);
  });
});

// ── buildRecommendations unit tests ──────────────────────────────────────────

describe('buildRecommendations — mixed fixture', () => {
  it('returns an array', () => {
    const recs = buildRecommendations(mixedReport);
    assert.ok(Array.isArray(recs), 'should return an array');
  });

  it('each recommendation has required fields', () => {
    const recs = buildRecommendations(mixedReport);
    for (const r of recs) {
      assert.ok(typeof r.rank            === 'number',  `rank must be number, got ${typeof r.rank}`);
      assert.ok(typeof r.project         === 'string',  `project must be string`);
      assert.ok(['good','caution','avoid'].includes(r.category), `invalid category ${r.category}`);
      assert.ok(typeof r.score           === 'number',  `score must be number`);
      assert.ok(typeof r.rationale       === 'string',  `rationale must be string`);
      // suggestedTicket is string for good/caution, null for avoid
      if (r.category !== 'avoid') {
        assert.ok(typeof r.suggestedTicket === 'string', `suggestedTicket must be string for ${r.category}`);
      } else {
        assert.equal(r.suggestedTicket, null, 'avoid projects have null suggestedTicket');
      }
    }
  });

  it('ranking is sorted: good before caution before avoid', () => {
    const recs = buildRecommendations(mixedReport);
    const ORDER = { good: 0, caution: 1, avoid: 2 };
    for (let i = 1; i < recs.length; i++) {
      assert.ok(
        ORDER[recs[i - 1].category] <= ORDER[recs[i].category],
        `out of order at [${i-1}]=${recs[i-1].category} [${i}]=${recs[i].category}`,
      );
    }
  });

  it('ranks are sequential starting at 1', () => {
    const recs = buildRecommendations(mixedReport);
    recs.forEach((r, i) => assert.equal(r.rank, i + 1, `rank mismatch at index ${i}`));
  });

  it('suggested tickets are safe software/tooling suggestions (no deploy/outreach)', () => {
    const recs = buildRecommendations(mixedReport);
    for (const r of recs) {
      if (!r.suggestedTicket) continue;
      assert.ok(
        !/deploy|outreach|business|launch|P002/i.test(r.suggestedTicket),
        `unsafe suggestion: "${r.suggestedTicket}"`,
      );
    }
  });

  it('throws on invalid report input', () => {
    assert.throws(() => buildRecommendations(null),   /invalid/i);
    assert.throws(() => buildRecommendations({}),     /invalid/i);
    assert.throws(() => buildRecommendations({ projects: 'nope' }), /invalid/i);
  });
});

describe('buildRecommendations — P002 exclusion fixture', () => {
  it('P002 project is excluded from recommendations', () => {
    process.env.STARLOOP_EXCLUDE_PATTERN = '^P002$';
    try {
      const recs = buildRecommendations(p002Report);
      const names = recs.map((r) => r.project);
      assert.ok(!names.includes('P002'), `P002 must not appear in recommendations: ${JSON.stringify(names)}`);
    } finally {
      delete process.env.STARLOOP_EXCLUDE_PATTERN;
    }
  });

  it('non-P002 projects still appear', () => {
    process.env.STARLOOP_EXCLUDE_PATTERN = '^P002$';
    try {
      const recs = buildRecommendations(p002Report);
      const names = recs.map((r) => r.project);
      assert.ok(names.includes('alpha'), 'alpha should be present');
      assert.ok(names.includes('beta'),  'beta should be present');
    } finally {
      delete process.env.STARLOOP_EXCLUDE_PATTERN;
    }
  });
});

// ── CLI smoke tests ───────────────────────────────────────────────────────────

describe('starwheel-recommend CLI', () => {
  it('exits 0 and prints header for --input text mode', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-recommend.mjs'), `--input=${FIXTURE_MIXED}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('[starwheel-recommend]'), `stdout: ${result.stdout}`);
    assert.ok(result.stdout.includes('ranked'), `stdout should mention "ranked": ${result.stdout}`);
  });

  it('exits 1 for a nonexistent input file', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-recommend.mjs'), '--input=/tmp/__no_such_recommend_input__.json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 1, `expected exit 1, got ${result.status}`);
  });

  it('--json emits a valid JSON array with required keys', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-recommend.mjs'), `--input=${FIXTURE_MIXED}`, '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);

    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `stdout must be JSON: ${result.stdout}`);
    assert.ok(Array.isArray(parsed), 'JSON output must be an array');
    assert.ok(parsed.length > 0, 'array must not be empty');

    const required = ['rank', 'project', 'category', 'score', 'rationale', 'suggestedTicket'];
    for (const key of required) {
      assert.ok(key in parsed[0], `missing key in first element: ${key}`);
    }
  });

  it('--json output excludes P002', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-recommend.mjs'), `--input=${FIXTURE_P002}`, '--json'],
      { encoding: 'utf8', cwd: root, env: { ...process.env, STARLOOP_EXCLUDE_PATTERN: '^P002$' } },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok(!parsed.some((r) => r.project === 'P002'), 'P002 must be excluded from JSON output');
  });

  it('text output excludes P002 and mentions exclusion', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-recommend.mjs'), `--input=${FIXTURE_P002}`],
      { encoding: 'utf8', cwd: root, env: { ...process.env, STARLOOP_EXCLUDE_PATTERN: '^P002$' } },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(!result.stdout.includes('P002'), `P002 must not appear in text output: ${result.stdout}`);
    assert.ok(result.stdout.includes('excluded'), `should mention P002 excluded: ${result.stdout}`);
  });

  it('--json output is ranked with good before caution before avoid', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-recommend.mjs'), `--input=${FIXTURE_MIXED}`, '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    const ORDER = { good: 0, caution: 1, avoid: 2 };
    for (let i = 1; i < parsed.length; i++) {
      assert.ok(
        ORDER[parsed[i - 1].category] <= ORDER[parsed[i].category],
        `JSON array out of order at [${i-1}]=${parsed[i-1].category} [${i}]=${parsed[i].category}`,
      );
    }
  });

  it('suggested tickets in text output are safe (no deploy/outreach)', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-recommend.mjs'), `--input=${FIXTURE_MIXED}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(
      !/deploy|outreach|business launch/i.test(result.stdout),
      `text output must not contain deploy/outreach: ${result.stdout}`,
    );
  });
});
