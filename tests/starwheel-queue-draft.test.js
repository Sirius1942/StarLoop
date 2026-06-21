import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, unlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';

import {
  deriveQueueName,
  buildSafetyNotes,
  buildInitialTickets,
  buildDraft,
  buildMarkdownExport,
  loadRecommendations,
  selectRecommendation,
} from '../bin/starwheel-queue-draft.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root      = join(__dirname, '..');

const FIXTURE_MIXED = join(__dirname, 'fixtures', 'scanner-report-mixed.json');
const FIXTURE_P002  = join(__dirname, 'fixtures', 'scanner-report-with-p002.json');

// ── deriveQueueName ───────────────────────────────────────────────────────────

describe('deriveQueueName', () => {
  it('appends -starwheel to a simple lowercase name', () => {
    assert.equal(deriveQueueName('alpha'), 'alpha-starwheel');
  });

  it('converts uppercase to lowercase', () => {
    assert.equal(deriveQueueName('MyProject'), 'myproject-starwheel');
  });

  it('replaces spaces and special chars with hyphens', () => {
    assert.equal(deriveQueueName('My Cool Project'), 'my-cool-project-starwheel');
  });

  it('strips leading/trailing hyphens', () => {
    const result = deriveQueueName('  alpha  ');
    assert.ok(!result.startsWith('-'), `should not start with hyphen: ${result}`);
    assert.ok(result.endsWith('-starwheel'), `should end with -starwheel: ${result}`);
  });
});

// ── buildSafetyNotes ──────────────────────────────────────────────────────────

describe('buildSafetyNotes', () => {
  it('good category emits a low-risk note', () => {
    const notes = buildSafetyNotes({ category: 'good', warnings: [] });
    assert.ok(notes.some((n) => /strong|low.?risk/i.test(n)), `expected low-risk note: ${notes}`);
  });

  it('caution category emits an attention note and lists warnings', () => {
    const notes = buildSafetyNotes({
      category: 'caution',
      warnings: ['not a git repository', 'no package manifest'],
    });
    assert.ok(notes.some((n) => /attention/i.test(n)), `expected attention note: ${notes}`);
    assert.ok(notes.some((n) => n.includes('not a git repository')), `expected warning: ${notes}`);
  });

  it('avoid category emits a not-recommended note', () => {
    const notes = buildSafetyNotes({ category: 'avoid', warnings: ['empty directory'] });
    assert.ok(notes.some((n) => /not recommended/i.test(n)), `expected not-recommended: ${notes}`);
  });

  it('always includes a draft-only note', () => {
    const notes = buildSafetyNotes({ category: 'good', warnings: [] });
    assert.ok(notes.some((n) => /draft/i.test(n)), `expected draft note: ${notes}`);
  });
});

// ── buildInitialTickets ───────────────────────────────────────────────────────

describe('buildInitialTickets', () => {
  it('returns 1–3 tickets', () => {
    const tickets = buildInitialTickets({
      project: 'myproj',
      suggestedTicket: 'Add README.md to myproj',
      signals: [],
      warnings: ['no README'],
    });
    assert.ok(tickets.length >= 1 && tickets.length <= 3, `expected 1–3 tickets, got ${tickets.length}`);
  });

  it('uses suggestedTicket as the first ticket when present', () => {
    const tickets = buildInitialTickets({
      project: 'myproj',
      suggestedTicket: 'Add README.md to myproj',
      signals: [],
      warnings: [],
    });
    assert.equal(tickets[0], 'Add README.md to myproj');
  });

  it('does not include P002 in ticket titles', () => {
    const tickets = buildInitialTickets({
      project: 'safe-project',
      suggestedTicket: null,
      signals: ['has README', 'has CLAUDE.md', 'has package.json', 'has test directory'],
      warnings: [],
    });
    for (const t of tickets) {
      assert.ok(!/\bP002\b/.test(t), `ticket must not reference P002: "${t}"`);
    }
  });

  it('does not include deploy/outreach tickets', () => {
    const tickets = buildInitialTickets({
      project: 'myproj',
      suggestedTicket: null,
      signals: [],
      warnings: [],
    });
    for (const t of tickets) {
      assert.ok(!/deploy|outreach|business launch/i.test(t), `unexpected external ticket: "${t}"`);
    }
  });
});

// ── buildDraft ────────────────────────────────────────────────────────────────

describe('buildDraft', () => {
  const goodRec = {
    rank: 1,
    project: 'alpha',
    category: 'good',
    score: 11,
    rationale: 'Strong candidate (score 11): has README.',
    suggestedTicket: 'Audit and improve code quality in alpha',
    signals: ['has README', 'has CLAUDE.md', 'has package.json', 'has test directory'],
    warnings: [],
    dir: '/fake/projects/alpha',
  };

  it('returns an object with all required fields', () => {
    const draft = buildDraft(goodRec);
    const required = ['project', 'queueDirectoryName', 'targetProjectPath',
                      'safetyNotes', 'initialTickets', 'verificationCommands',
                      'category', 'score', 'rationale'];
    for (const key of required) {
      assert.ok(key in draft, `missing field: ${key}`);
    }
  });

  it('queueDirectoryName ends with -starwheel', () => {
    const draft = buildDraft(goodRec);
    assert.ok(draft.queueDirectoryName.endsWith('-starwheel'), draft.queueDirectoryName);
  });

  it('targetProjectPath matches dir from record', () => {
    const draft = buildDraft(goodRec);
    assert.equal(draft.targetProjectPath, '/fake/projects/alpha');
  });

  it('safetyNotes is a non-empty array of strings', () => {
    const draft = buildDraft(goodRec);
    assert.ok(Array.isArray(draft.safetyNotes) && draft.safetyNotes.length > 0);
    for (const n of draft.safetyNotes) {
      assert.equal(typeof n, 'string');
    }
  });

  it('initialTickets is 1–3 safe strings', () => {
    const draft = buildDraft(goodRec);
    assert.ok(draft.initialTickets.length >= 1 && draft.initialTickets.length <= 3);
    for (const t of draft.initialTickets) {
      assert.ok(!/\bP002\b|deploy|outreach/i.test(t), `unsafe ticket: "${t}"`);
    }
  });

  it('verificationCommands is a non-empty array of strings', () => {
    const draft = buildDraft(goodRec);
    assert.ok(Array.isArray(draft.verificationCommands) && draft.verificationCommands.length > 0);
  });

  it('uses placeholder path when dir is missing', () => {
    const rec = { ...goodRec, dir: undefined };
    const draft = buildDraft(rec);
    assert.ok(draft.targetProjectPath.includes('alpha'), draft.targetProjectPath);
  });
});

// ── loadRecommendations ───────────────────────────────────────────────────────

describe('loadRecommendations — from recommendation fixture', () => {
  // The mixed fixture is a scanner report; loadRecommendations converts it
  it('loads and returns an array', () => {
    const recs = loadRecommendations({ inputPath: FIXTURE_MIXED });
    assert.ok(Array.isArray(recs), 'should return an array');
    assert.ok(recs.length > 0, 'array must not be empty');
  });

  it('each item has rank, project, category, score, rationale', () => {
    const recs = loadRecommendations({ inputPath: FIXTURE_MIXED });
    for (const r of recs) {
      assert.ok('rank' in r,      `missing rank`);
      assert.ok('project' in r,   `missing project`);
      assert.ok('category' in r,  `missing category`);
      assert.ok('score' in r,     `missing score`);
      assert.ok('rationale' in r, `missing rationale`);
    }
  });
});

// ── selectRecommendation ──────────────────────────────────────────────────────

describe('selectRecommendation', () => {
  const recs = [
    { rank: 1, project: 'alpha', category: 'good',    score: 11, rationale: '', suggestedTicket: 'x', signals: [], warnings: [] },
    { rank: 2, project: 'beta',  category: 'caution', score: 5,  rationale: '', suggestedTicket: 'y', signals: [], warnings: [] },
    { rank: 3, project: 'delta', category: 'avoid',   score: -6, rationale: '', suggestedTicket: null, signals: [], warnings: [] },
  ];

  it('defaults to highest-ranked safe candidate', () => {
    const sel = selectRecommendation(recs, null);
    assert.equal(sel.project, 'alpha');
  });

  it('selects by explicit project name', () => {
    const sel = selectRecommendation(recs, 'beta');
    assert.equal(sel.project, 'beta');
  });

  it('returns null for unknown project name', () => {
    const sel = selectRecommendation(recs, 'nonexistent');
    assert.equal(sel, null);
  });

  it('excludes P002 from default selection', () => {
    const withP002 = [
      { rank: 1, project: 'P002',  category: 'good',    score: 15, rationale: '', suggestedTicket: 'x', signals: [], warnings: [] },
      { rank: 2, project: 'alpha', category: 'good',    score: 11, rationale: '', suggestedTicket: 'y', signals: [], warnings: [] },
    ];
    const sel = selectRecommendation(withP002, null);
    assert.equal(sel.project, 'alpha');
  });

  it('excludes P002 even when explicitly requested', () => {
    const withP002 = [
      { rank: 1, project: 'P002',  category: 'good',    score: 15, rationale: '', suggestedTicket: 'x', signals: [], warnings: [] },
      { rank: 2, project: 'alpha', category: 'good',    score: 11, rationale: '', suggestedTicket: 'y', signals: [], warnings: [] },
    ];
    const sel = selectRecommendation(withP002, 'P002');
    assert.equal(sel, null);
  });

  it('does not default to avoid projects', () => {
    const avoidOnly = [
      { rank: 1, project: 'delta', category: 'avoid', score: -6, rationale: '', suggestedTicket: null, signals: [], warnings: [] },
    ];
    const sel = selectRecommendation(avoidOnly, null);
    assert.equal(sel, null);
  });
});

// ── CLI smoke tests ───────────────────────────────────────────────────────────

describe('starwheel-queue-draft CLI', () => {
  it('exits 0 and prints header for --input text mode', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-queue-draft.mjs'), `--input=${FIXTURE_MIXED}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('[starwheel-queue-draft]'), `stdout: ${result.stdout}`);
    assert.ok(result.stdout.includes('-starwheel'), `should contain queue name: ${result.stdout}`);
  });

  it('exits 1 for a nonexistent input file', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-queue-draft.mjs'), '--input=/tmp/__no_such_draft_input__.json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 1, `expected exit 1, got ${result.status}`);
  });

  it('--json emits a valid JSON object with required keys', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-queue-draft.mjs'), `--input=${FIXTURE_MIXED}`, '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);

    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `stdout must be JSON: ${result.stdout}`);

    const required = ['project', 'queueDirectoryName', 'targetProjectPath',
                      'safetyNotes', 'initialTickets', 'verificationCommands',
                      'category', 'score', 'rationale'];
    for (const key of required) {
      assert.ok(key in parsed, `missing key in output: ${key}`);
    }
  });

  it('--project selects the right project', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-queue-draft.mjs'), `--input=${FIXTURE_MIXED}`, '--project=beta', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.project, 'beta');
  });

  it('default selection chooses highest-ranked safe project', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-queue-draft.mjs'), `--input=${FIXTURE_MIXED}`, '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.project, 'alpha');
  });

  it('P002 is excluded from output', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-queue-draft.mjs'), `--input=${FIXTURE_P002}`, '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok(parsed.project !== 'P002', `P002 must not be selected: ${parsed.project}`);
  });

  it('JSON output initialTickets are safe (no deploy/outreach/P002)', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-queue-draft.mjs'), `--input=${FIXTURE_MIXED}`, '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    for (const t of parsed.initialTickets) {
      assert.ok(!/\bP002\b|deploy|outreach|business launch/i.test(t), `unsafe ticket: "${t}"`);
    }
  });

  it('text output includes safety notes section', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-queue-draft.mjs'), `--input=${FIXTURE_MIXED}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('Safety Notes'), `should have Safety Notes: ${result.stdout}`);
  });

  it('text output includes verification commands section', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-queue-draft.mjs'), `--input=${FIXTURE_MIXED}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('Verification'), `should have Verification: ${result.stdout}`);
  });
});

// ── buildMarkdownExport (unit) ────────────────────────────────────────────────

describe('buildMarkdownExport', () => {
  const goodRec = {
    rank: 1,
    project: 'alpha',
    category: 'good',
    score: 11,
    rationale: 'Strong candidate.',
    suggestedTicket: 'Audit alpha',
    signals: ['has README', 'has CLAUDE.md', 'has package.json', 'has test directory'],
    warnings: [],
    dir: '/fake/projects/alpha',
  };

  it('returns a string starting with a Markdown H1', () => {
    const md = buildMarkdownExport(buildDraft(goodRec));
    assert.ok(typeof md === 'string', 'should return a string');
    assert.ok(md.startsWith('# Starwheel Queue Draft'), `first line should be H1: ${md.slice(0, 80)}`);
  });

  it('includes all required sections', () => {
    const md = buildMarkdownExport(buildDraft(goodRec));
    for (const section of ['## Target Project', '## Proposed Queue Directory Name',
                           '## Rationale', '## Safety Notes',
                           '## Initial Ticket Titles', '## Verification Commands']) {
      assert.ok(md.includes(section), `missing section: ${section}`);
    }
  });

  it('embeds target project path', () => {
    const md = buildMarkdownExport(buildDraft(goodRec));
    assert.ok(md.includes('/fake/projects/alpha'), `should contain target path: ${md}`);
  });

  it('embeds queue directory name', () => {
    const md = buildMarkdownExport(buildDraft(goodRec));
    assert.ok(md.includes('alpha-starwheel'), `should contain queue name: ${md}`);
  });

  it('ends with a draft-only disclaimer', () => {
    const md = buildMarkdownExport(buildDraft(goodRec));
    assert.ok(md.includes('draft only'), `should contain draft disclaimer: ${md.slice(-200)}`);
  });
});

// ── --output CLI flag ─────────────────────────────────────────────────────────

describe('starwheel-queue-draft --output flag', () => {
  const outFile = join(tmpdir(), `sqd-test-output-${Date.now()}.md`);

  after(() => {
    // clean up temp file if it exists
    if (existsSync(outFile)) unlinkSync(outFile);
  });

  it('writes Markdown to the specified file and exits 0', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-queue-draft.mjs'), `--input=${FIXTURE_MIXED}`, `--output=${outFile}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(existsSync(outFile), 'output file should exist');
    const content = readFileSync(outFile, 'utf8');
    assert.ok(content.startsWith('# Starwheel Queue Draft'), `file should start with H1: ${content.slice(0, 80)}`);
  });

  it('Markdown file contains all required sections', () => {
    // File should already exist from previous test; if not, create it
    if (!existsSync(outFile)) {
      spawnSync('node',
        [join(root, 'bin', 'starwheel-queue-draft.mjs'), `--input=${FIXTURE_MIXED}`, `--output=${outFile}`],
        { encoding: 'utf8', cwd: root });
    }
    const content = readFileSync(outFile, 'utf8');
    for (const section of ['## Target Project', '## Rationale', '## Safety Notes',
                           '## Initial Ticket Titles', '## Verification Commands']) {
      assert.ok(content.includes(section), `missing section in file: ${section}`);
    }
  });

  it('stdout does not contain Markdown content when --output is used', () => {
    const tmpOut = join(tmpdir(), `sqd-stdout-check-${Date.now()}.md`);
    try {
      const result = spawnSync(
        'node',
        [join(root, 'bin', 'starwheel-queue-draft.mjs'), `--input=${FIXTURE_MIXED}`, `--output=${tmpOut}`],
        { encoding: 'utf8', cwd: root },
      );
      assert.equal(result.status, 0, `stderr: ${result.stderr}`);
      // stdout should be the short confirmation message, not the full Markdown body
      assert.ok(!result.stdout.includes('## Target Project'),
        `stdout must not contain Markdown sections: ${result.stdout}`);
      assert.ok(result.stdout.includes('written to'),
        `stdout should confirm write: ${result.stdout}`);
    } finally {
      if (existsSync(tmpOut)) unlinkSync(tmpOut);
    }
  });

  it('--output does not mix Markdown into --json output', () => {
    const tmpJson = join(tmpdir(), `sqd-json-check-${Date.now()}.md`);
    try {
      const result = spawnSync(
        'node',
        [join(root, 'bin', 'starwheel-queue-draft.mjs'), `--input=${FIXTURE_MIXED}`, '--json', `--output=${tmpJson}`],
        { encoding: 'utf8', cwd: root },
      );
      assert.equal(result.status, 0, `stderr: ${result.stderr}`);
      // --json takes precedence; stdout must still be valid JSON
      assert.doesNotThrow(() => JSON.parse(result.stdout), `stdout must be JSON: ${result.stdout}`);
    } finally {
      if (existsSync(tmpJson)) unlinkSync(tmpJson);
    }
  });

  it('does not create queue directories or modify target projects', () => {
    const tmpOut2 = join(tmpdir(), `sqd-nomutate-${Date.now()}.md`);
    try {
      const result = spawnSync(
        'node',
        [join(root, 'bin', 'starwheel-queue-draft.mjs'), `--input=${FIXTURE_MIXED}`, `--output=${tmpOut2}`],
        { encoding: 'utf8', cwd: root },
      );
      assert.equal(result.status, 0, `stderr: ${result.stderr}`);
      // The only new path created should be the output file itself
      assert.ok(existsSync(tmpOut2), 'output file should exist');
      const content = readFileSync(tmpOut2, 'utf8');
      assert.ok(content.includes('draft only'), 'should include draft-only disclaimer');
      // No queue directory should be created inside the project root
      const queueDirInRoot = join(root, 'alpha-starwheel');
      assert.ok(!existsSync(queueDirInRoot), 'must not create queue directory in repo root');
    } finally {
      if (existsSync(tmpOut2)) unlinkSync(tmpOut2);
    }
  });
});
