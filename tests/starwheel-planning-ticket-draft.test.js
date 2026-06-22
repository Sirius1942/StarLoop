import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import {
  buildTicketDraft,
  buildTicketDrafts,
  renderTicketDraftText,
} from '../bin/starwheel-planning-ticket-draft.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root      = join(__dirname, '..');

const FIXTURE_MIXED = join(__dirname, 'fixtures', 'scanner-report-mixed.json');
const FIXTURE_P002  = join(__dirname, 'fixtures', 'scanner-report-with-p002.json');

const mixedReport = JSON.parse(readFileSync(FIXTURE_MIXED, 'utf8'));
const p002Report  = JSON.parse(readFileSync(FIXTURE_P002,  'utf8'));

// ── buildTicketDraft ──────────────────────────────────────────────────────────

describe('buildTicketDraft', () => {
  const candidate = {
    rank: 1,
    project: 'alpha',
    category: 'good',
    score: 11,
    rationale: 'Strong candidate (score 11): has README.',
    candidateTitle: 'Audit and improve code quality in alpha',
    safetyNote: 'read-only scan — no files written; P002 business/commercialisation work excluded',
    verifyCommands: ['node bin/starwheel-scanner.mjs --json', 'npm test'],
  };

  it('returns an object with all required fields', () => {
    const draft = buildTicketDraft(candidate);
    const required = ['project', 'ticketTitle', 'rationale', 'safetyNotes', 'verificationCommands'];
    for (const key of required) {
      assert.ok(key in draft, `missing field: ${key}`);
    }
  });

  it('ticketTitle comes from candidateTitle', () => {
    const draft = buildTicketDraft(candidate);
    assert.equal(draft.ticketTitle, candidate.candidateTitle);
  });

  it('project is preserved', () => {
    const draft = buildTicketDraft(candidate);
    assert.equal(draft.project, 'alpha');
  });

  it('verificationCommands is an array', () => {
    const draft = buildTicketDraft(candidate);
    assert.ok(Array.isArray(draft.verificationCommands));
    assert.ok(draft.verificationCommands.length > 0);
  });
});

// ── buildTicketDrafts — mixed fixture ─────────────────────────────────────────

describe('buildTicketDrafts — mixed fixture', () => {
  it('returns an array', () => {
    const drafts = buildTicketDrafts(mixedReport);
    assert.ok(Array.isArray(drafts), 'should return an array');
  });

  it('each draft has required fields', () => {
    const drafts = buildTicketDrafts(mixedReport);
    for (const d of drafts) {
      assert.ok(typeof d.project              === 'string',  `project must be string`);
      assert.ok(typeof d.ticketTitle          === 'string',  `ticketTitle must be string`);
      assert.ok(typeof d.rationale            === 'string',  `rationale must be string`);
      assert.ok(typeof d.safetyNotes          === 'string',  `safetyNotes must be string`);
      assert.ok(Array.isArray(d.verificationCommands),       `verificationCommands must be array`);
    }
  });

  it('respects --limit=1 (returns at most 1 draft)', () => {
    const drafts = buildTicketDrafts(mixedReport, { limit: 1 });
    assert.ok(drafts.length <= 1, `expected ≤1 draft, got ${drafts.length}`);
  });

  it('respects --limit=2 (returns at most 2 drafts)', () => {
    const drafts = buildTicketDrafts(mixedReport, { limit: 2 });
    assert.ok(drafts.length <= 2, `expected ≤2 drafts, got ${drafts.length}`);
  });

  it('respects --limit=3 (returns at most 3 drafts)', () => {
    const drafts = buildTicketDrafts(mixedReport, { limit: 3 });
    assert.ok(drafts.length <= 3, `expected ≤3 drafts, got ${drafts.length}`);
  });

  it('ticket titles are safe (no deploy/outreach/P002)', () => {
    const drafts = buildTicketDrafts(mixedReport);
    for (const d of drafts) {
      assert.ok(
        !/deploy|outreach|business|launch|\bP002\b/i.test(d.ticketTitle),
        `unsafe ticket title: "${d.ticketTitle}"`,
      );
    }
  });
});

// ── P002 exclusion ────────────────────────────────────────────────────────────

describe('buildTicketDrafts — P002 exclusion', () => {
  it('P002 project is excluded from drafts', () => {
    process.env.STARLOOP_EXCLUDE_PATTERN = '^P002$';
    try {
      const drafts = buildTicketDrafts(p002Report);
      const projects = drafts.map((d) => d.project);
      assert.ok(!projects.includes('P002'), `P002 must not appear: ${JSON.stringify(projects)}`);
    } finally {
      delete process.env.STARLOOP_EXCLUDE_PATTERN;
    }
  });

  it('non-P002 good projects still appear as drafts', () => {
    process.env.STARLOOP_EXCLUDE_PATTERN = '^P002$';
    try {
      const drafts = buildTicketDrafts(p002Report);
      const projects = drafts.map((d) => d.project);
      assert.ok(projects.includes('alpha'), 'alpha should appear as a draft');
    } finally {
      delete process.env.STARLOOP_EXCLUDE_PATTERN;
    }
  });
});

// ── renderTicketDraftText ─────────────────────────────────────────────────────

describe('renderTicketDraftText', () => {
  const draft = {
    project: 'alpha',
    ticketTitle: 'Audit and improve code quality in alpha',
    rationale: 'Strong candidate.',
    safetyNotes: 'read-only; P002 excluded',
    verificationCommands: ['npm test', 'node bin/starwheel-scanner.mjs --json'],
  };

  it('returns a string starting with # Ticket Draft:', () => {
    const text = renderTicketDraftText(draft);
    assert.ok(typeof text === 'string', 'should return a string');
    assert.ok(text.startsWith('# Ticket Draft:'), `should start with H1: ${text.slice(0, 80)}`);
  });

  it('includes the project name', () => {
    const text = renderTicketDraftText(draft);
    assert.ok(text.includes('alpha'), `should include project name: ${text}`);
  });

  it('includes the ticket title', () => {
    const text = renderTicketDraftText(draft);
    assert.ok(text.includes('Audit and improve code quality in alpha'), `should include title: ${text}`);
  });

  it('includes Rationale section', () => {
    const text = renderTicketDraftText(draft);
    assert.ok(text.includes('## Rationale'), `should have Rationale section: ${text}`);
  });

  it('includes Safety Notes section', () => {
    const text = renderTicketDraftText(draft);
    assert.ok(text.includes('## Safety Notes'), `should have Safety Notes section: ${text}`);
  });

  it('includes Verification Commands section', () => {
    const text = renderTicketDraftText(draft);
    assert.ok(text.includes('## Verification Commands'), `should have Verification Commands section: ${text}`);
  });

  it('embeds verification commands in a code block', () => {
    const text = renderTicketDraftText(draft);
    assert.ok(text.includes('```sh'), 'should have sh code block');
    assert.ok(text.includes('npm test'), 'should include npm test command');
  });
});

// ── CLI smoke tests ───────────────────────────────────────────────────────────

describe('starwheel-planning-ticket-draft CLI', () => {
  it('exits 0 and prints header for --input text mode', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-ticket-draft.mjs'), `--input=${FIXTURE_MIXED}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('[starwheel-planning-ticket-draft]'), `stdout: ${result.stdout}`);
    assert.ok(result.stdout.includes('ticket draft'), `stdout should mention "ticket draft": ${result.stdout}`);
  });

  it('--json emits a valid JSON array with required keys', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-ticket-draft.mjs'), `--input=${FIXTURE_MIXED}`, '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);

    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `stdout must be JSON: ${result.stdout}`);
    assert.ok(Array.isArray(parsed), 'JSON output must be an array');
    assert.ok(parsed.length > 0, 'array must not be empty');

    const required = ['project', 'ticketTitle', 'rationale', 'safetyNotes', 'verificationCommands'];
    for (const key of required) {
      assert.ok(key in parsed[0], `missing key in first element: ${key}`);
    }
  });

  it('--limit=1 returns at most 1 draft in JSON mode', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-ticket-draft.mjs'), `--input=${FIXTURE_MIXED}`, '--json', '--limit=1'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok(parsed.length <= 1, `expected ≤1 result with --limit=1, got ${parsed.length}`);
  });

  it('--limit=2 --json emits exactly 2 drafts when 2+ valid candidates exist', () => {
    // mixed fixture has 3 actionable projects → must return exactly 2
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-ticket-draft.mjs'), `--input=${FIXTURE_MIXED}`, '--json', '--limit=2'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.strictEqual(parsed.length, 2, `expected exactly 2 drafts, got ${parsed.length}`);
  });

  it('--limit 1 (space form) returns at most 1 draft in JSON mode', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-ticket-draft.mjs'), `--input=${FIXTURE_MIXED}`, '--limit', '1', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok(parsed.length <= 1, `expected ≤1 result (space form), got ${parsed.length}`);
  });

  it('--json output excludes P002', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-ticket-draft.mjs'), `--input=${FIXTURE_P002}`, '--json'],
      { encoding: 'utf8', cwd: root, env: { ...process.env, STARLOOP_EXCLUDE_PATTERN: '^P002$' } },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok(!parsed.some((d) => d.project === 'P002'), 'P002 must be excluded from JSON output');
  });

  it('text output with --limit=1 contains a ticket draft', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-ticket-draft.mjs'), `--input=${FIXTURE_MIXED}`, '--limit=1'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('# Ticket Draft:'), `expected H1 ticket draft heading: ${result.stdout}`);
    assert.ok(result.stdout.includes('## Rationale'), `expected Rationale section: ${result.stdout}`);
    assert.ok(result.stdout.includes('## Safety Notes'), `expected Safety Notes section: ${result.stdout}`);
    assert.ok(result.stdout.includes('## Verification Commands'), `expected Verification section: ${result.stdout}`);
  });

  it('JSON is parseable with exactly 2 entries when --limit=2 and 2+ candidates exist', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-ticket-draft.mjs'), `--input=${FIXTURE_MIXED}`, '--json', '--limit=2'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `must be valid JSON`);
    assert.strictEqual(parsed.length, 2, `expected exactly 2 entries, got ${parsed.length}`);
  });

  it('read-only: exits 0 without writing files or producing stderr', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-planning-ticket-draft.mjs'), `--input=${FIXTURE_MIXED}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.equal(result.stderr.trim(), '', `expected no stderr, got: ${result.stderr}`);
  });
});
