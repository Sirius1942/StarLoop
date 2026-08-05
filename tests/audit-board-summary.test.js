import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import {
  readAuditEntries,
  pairAuditEntries,
  buildBoardRow,
  countChangedFiles,
  countRiskNotes,
  extractEvidenceKeys,
} from '../bin/audit-board-summary.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const cli = join(root, 'bin', 'audit-board-summary.mjs');

// ── readAuditEntries ──────────────────────────────────────────────────────────

describe('readAuditEntries', () => {
  it('returns empty array for missing file', () => {
    assert.deepEqual(readAuditEntries('/tmp/no-such-audit-board.jsonl'), []);
  });

  it('parses valid JSONL entries', () => {
    const tmpDir = join(root, 'logs', '.test-board-tmp');
    mkdirSync(tmpDir, { recursive: true });
    const tmpLog = join(tmpDir, 'board.audit.jsonl');
    const entries = [
      { at: '2026-01-01T00:00:00Z', event: 'claude-start', selectedTicket: 'doc/tickets/001.md' },
      { at: '2026-01-01T00:01:00Z', event: 'claude-finish', exitCode: 0, selectedTicket: 'doc/tickets/001.md' },
    ];
    writeFileSync(tmpLog, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
    const result = readAuditEntries(tmpLog);
    assert.equal(result.length, 2);
    assert.equal(result[0].event, 'claude-start');
    assert.equal(result[1].exitCode, 0);
    rmSync(tmpDir, { recursive: true });
  });

  it('silently drops invalid JSON lines', () => {
    const tmpDir = join(root, 'logs', '.test-board-tmp2');
    mkdirSync(tmpDir, { recursive: true });
    const tmpLog = join(tmpDir, 'bad.audit.jsonl');
    writeFileSync(tmpLog, '{"event":"claude-start"}\n{not valid}\n{"event":"claude-finish","exitCode":0}\n');
    const result = readAuditEntries(tmpLog);
    assert.equal(result.length, 2);
    rmSync(tmpDir, { recursive: true });
  });
});

// ── pairAuditEntries ──────────────────────────────────────────────────────────

describe('pairAuditEntries', () => {
  it('returns empty array for empty input', () => {
    assert.deepEqual(pairAuditEntries([]), []);
  });

  it('pairs start and finish by selectedTicket', () => {
    const entries = [
      { at: '2026-01-01T00:00:00Z', event: 'claude-start', selectedTicket: 'doc/tickets/001.md' },
      { at: '2026-01-01T00:01:00Z', event: 'claude-finish', exitCode: 0, selectedTicket: 'doc/tickets/001.md' },
    ];
    const pairs = pairAuditEntries(entries);
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0].finish.exitCode, 0);
  });

  it('includes unpaired starts with null finish', () => {
    const entries = [
      { at: '2026-01-01T00:00:00Z', event: 'claude-start', selectedTicket: 'doc/tickets/002.md' },
    ];
    const pairs = pairAuditEntries(entries);
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0].finish, null);
  });

  it('orders pairs newest first', () => {
    const entries = [
      { at: '2026-01-01T00:00:00Z', event: 'claude-start', selectedTicket: 'doc/tickets/001.md' },
      { at: '2026-01-01T00:01:00Z', event: 'claude-finish', exitCode: 0, selectedTicket: 'doc/tickets/001.md' },
      { at: '2026-01-02T00:00:00Z', event: 'claude-start', selectedTicket: 'doc/tickets/002.md' },
      { at: '2026-01-02T00:02:00Z', event: 'claude-finish', exitCode: 0, selectedTicket: 'doc/tickets/002.md' },
    ];
    const pairs = pairAuditEntries(entries);
    assert.equal(pairs.length, 2);
    // Newest finish first: 002 before 001
    const ids = pairs.map((p) => p.finish.selectedTicket);
    assert.ok(ids[0].includes('002'), `expected 002 first, got ${ids[0]}`);
  });
});

// ── buildBoardRow ─────────────────────────────────────────────────────────────

describe('buildBoardRow', () => {
  /** Helper pair factory. */
  function makePair({ exitCode = 0, ticketId = '043', stdoutPreview = '' } = {}) {
    return {
      start: { at: '2026-06-21T00:00:00Z', event: 'claude-start', selectedTicket: `doc/tickets/${ticketId}.md`, ticketId },
      finish: { at: '2026-06-21T00:05:00Z', event: 'claude-finish', exitCode, selectedTicket: `doc/tickets/${ticketId}.md`, ticketId, stdoutPreview },
    };
  }

  it('gateVerdict is PASS for exitCode 0', () => {
    const row = buildBoardRow(makePair({ exitCode: 0 }));
    assert.equal(row.gateVerdict, 'PASS');
  });

  it('gateVerdict is FAIL for exitCode 1', () => {
    const row = buildBoardRow(makePair({ exitCode: 1 }));
    assert.equal(row.gateVerdict, 'FAIL');
  });

  it('gateVerdict is PENDING when no finish entry', () => {
    const pair = { start: { at: '2026-06-21T00:00:00Z', event: 'claude-start', selectedTicket: 'doc/tickets/043.md' }, finish: null };
    const row = buildBoardRow(pair);
    assert.equal(row.gateVerdict, 'PENDING');
    assert.equal(row.claudeExitCode, null);
  });

  it('ticketId is extracted from ticketId field', () => {
    const row = buildBoardRow(makePair({ ticketId: '043' }));
    assert.equal(row.ticketId, '043');
  });

  it('row has all required stable keys', () => {
    const row = buildBoardRow(makePair());
    const required = [
      'ticketId', 'selectedTicket', 'timestamp',
      'exitCode', 'claudeExitCode',
      'gateVerdict', 'evidenceState', 'alertFlag', 'assignee', 'agentId',
      'changedFileCount', 'riskCount',
      'validationEvidenceKeys', 'summaryText',
    ];
    for (const key of required) {
      assert.ok(key in row, `missing key: ${key}`);
    }
  });

  it('exitCode is a stable alias equal to claudeExitCode', () => {
    const row = buildBoardRow(makePair({ exitCode: 0 }));
    assert.equal(row.exitCode, row.claudeExitCode);
    assert.equal(row.exitCode, 0);
  });

  it('exitCode is null when no finish entry', () => {
    const pair = { start: { at: '2026-06-21T00:00:00Z', event: 'claude-start', selectedTicket: 'doc/tickets/043.md' }, finish: null };
    assert.equal(buildBoardRow(pair).exitCode, null);
  });

  it('selectedTicket is the path from the finish entry', () => {
    const row = buildBoardRow(makePair({ ticketId: '043' }));
    assert.equal(row.selectedTicket, 'doc/tickets/043.md');
  });

  it('selectedTicket falls back to start when no finish', () => {
    const pair = {
      start: { at: '2026-06-21T00:00:00Z', event: 'claude-start', selectedTicket: 'doc/tickets/043.md' },
      finish: null,
    };
    assert.equal(buildBoardRow(pair).selectedTicket, 'doc/tickets/043.md');
  });

  it('summaryText is a non-empty string', () => {
    const row = buildBoardRow(makePair());
    assert.equal(typeof row.summaryText, 'string');
    assert.ok(row.summaryText.length > 0);
  });

  it('summaryText contains ticket id and verdict', () => {
    const row = buildBoardRow(makePair({ ticketId: '044', exitCode: 0 }));
    assert.ok(row.summaryText.includes('044'), `summaryText missing ticketId: ${row.summaryText}`);
    assert.ok(row.summaryText.includes('PASS'), `summaryText missing verdict: ${row.summaryText}`);
  });

  it('summaryText includes state= field', () => {
    const row = buildBoardRow(makePair({ exitCode: 0 }));
    assert.match(row.summaryText, /state=\S+/, `summaryText missing state= field: ${row.summaryText}`);
  });

  it('validationEvidenceKeys contains npmTest when preview mentions npm test', () => {
    const row = buildBoardRow(makePair({ stdoutPreview: 'npm test passes, 5 pass' }));
    assert.ok(row.validationEvidenceKeys.includes('npmTest'));
  });

  it('validationEvidenceKeys contains gitDiffCheck when preview mentions git diff --check', () => {
    const row = buildBoardRow(makePair({ stdoutPreview: 'git diff --check exit 0' }));
    assert.ok(row.validationEvidenceKeys.includes('gitDiffCheck'));
  });

  it('timestamp is the finish at when available', () => {
    const row = buildBoardRow(makePair());
    assert.equal(row.timestamp, '2026-06-21T00:05:00Z');
  });

  it('alertFlag is true for a failure entry (exitCode non-zero)', () => {
    const row = buildBoardRow(makePair({ exitCode: 1 }));
    assert.equal(row.alertFlag, true);
  });

  it('alertFlag is false for a successful entry (exitCode 0)', () => {
    const row = buildBoardRow(makePair({ exitCode: 0 }));
    assert.equal(row.alertFlag, false);
  });

  it('alertFlag is false when no finish entry (PENDING)', () => {
    const pair = { start: { at: '2026-06-21T00:00:00Z', event: 'claude-start', selectedTicket: 'doc/tickets/043.md' }, finish: null };
    const row = buildBoardRow(pair);
    assert.equal(row.alertFlag, false);
  });
});

// ── buildBoardRow: evidenceState ──────────────────────────────────────────────

describe('buildBoardRow: evidenceState', () => {
  function makePair({ exitCode = 0, ticketId = '061' } = {}) {
    return {
      start: { at: '2026-06-21T00:00:00Z', event: 'claude-start', selectedTicket: `doc/tickets/${ticketId}.md`, ticketId },
      finish: { at: '2026-06-21T00:05:00Z', event: 'claude-finish', exitCode, selectedTicket: `doc/tickets/${ticketId}.md`, ticketId, stdoutPreview: '' },
    };
  }

  it('evidenceState is audited-pass for exitCode 0', () => {
    const row = buildBoardRow(makePair({ exitCode: 0 }));
    assert.equal(row.evidenceState, 'audited-pass');
  });

  it('evidenceState is audited-fail for non-zero exitCode', () => {
    const row = buildBoardRow(makePair({ exitCode: 1 }));
    assert.equal(row.evidenceState, 'audited-fail');
  });

  it('evidenceState is historical-no-audit when finish is absent', () => {
    const pair = {
      start: { at: '2026-06-21T00:00:00Z', event: 'claude-start', selectedTicket: 'doc/tickets/001.md', ticketId: '001' },
      finish: null,
    };
    const row = buildBoardRow(pair);
    assert.equal(row.evidenceState, 'historical-no-audit');
  });

  it('summaryText includes state=audited-pass for a passing run', () => {
    const row = buildBoardRow(makePair({ exitCode: 0 }));
    assert.ok(row.summaryText.includes('state=audited-pass'), `expected state=audited-pass in: ${row.summaryText}`);
  });

  it('summaryText includes state=historical-no-audit when no finish entry', () => {
    const pair = {
      start: { at: '2026-06-21T00:00:00Z', event: 'claude-start', selectedTicket: 'doc/tickets/001.md', ticketId: '001' },
      finish: null,
    };
    const row = buildBoardRow(pair);
    assert.ok(row.summaryText.includes('state=historical-no-audit'), `expected state=historical-no-audit in: ${row.summaryText}`);
  });
});

// ── buildBoardRow: assignee / agentId identity fields ────────────────────────

describe('buildBoardRow: assignee identity', () => {
  function makePairWithAssignee({ assignee = null, exitCode = 0, ticketId = '048' } = {}) {
    return {
      start: { at: '2026-06-21T00:00:00Z', event: 'claude-start', selectedTicket: `doc/tickets/${ticketId}.md`, ticketId, assignee },
      finish: { at: '2026-06-21T00:05:00Z', event: 'claude-finish', exitCode, selectedTicket: `doc/tickets/${ticketId}.md`, ticketId, stdoutPreview: '', assignee },
    };
  }

  it('assignee is null when not set in finish or start', () => {
    const row = buildBoardRow(makePairWithAssignee({ assignee: null }));
    assert.equal(row.assignee, null);
  });

  it('agentId is null when assignee is absent', () => {
    const row = buildBoardRow(makePairWithAssignee({ assignee: null }));
    assert.equal(row.agentId, null);
  });

  it('assignee is preserved from finish entry', () => {
    const row = buildBoardRow(makePairWithAssignee({ assignee: 'tester' }));
    assert.equal(row.assignee, 'tester');
  });

  it('agentId is a stable alias equal to assignee', () => {
    const row = buildBoardRow(makePairWithAssignee({ assignee: 'tester' }));
    assert.equal(row.agentId, row.assignee);
    assert.equal(row.agentId, 'tester');
  });

  it('assignee falls back to start entry when absent from finish', () => {
    const pair = {
      start:  { at: '2026-06-21T00:00:00Z', event: 'claude-start',  selectedTicket: 'doc/tickets/048.md', ticketId: '048', assignee: 'relay-agent' },
      finish: { at: '2026-06-21T00:05:00Z', event: 'claude-finish', selectedTicket: 'doc/tickets/048.md', ticketId: '048', exitCode: 0, stdoutPreview: '' },
    };
    const row = buildBoardRow(pair);
    assert.equal(row.assignee, 'relay-agent');
  });

  it('summaryText includes assignee when present', () => {
    const row = buildBoardRow(makePairWithAssignee({ assignee: 'tester' }));
    assert.ok(row.summaryText.includes('assignee=tester'), `summaryText missing assignee: ${row.summaryText}`);
  });

  it('summaryText omits assignee when absent', () => {
    const row = buildBoardRow(makePairWithAssignee({ assignee: null }));
    assert.ok(!row.summaryText.includes('assignee='), `summaryText should omit assignee: ${row.summaryText}`);
  });

  it('backward compat: old entry without assignee field → assignee null', () => {
    const pair = {
      start:  { at: '2026-01-01T00:00:00Z', event: 'claude-start',  selectedTicket: 'doc/tickets/001.md', ticketId: '001' },
      finish: { at: '2026-01-01T00:05:00Z', event: 'claude-finish', selectedTicket: 'doc/tickets/001.md', ticketId: '001', exitCode: 0, stdoutPreview: '' },
    };
    const row = buildBoardRow(pair);
    assert.equal(row.assignee, null);
    assert.equal(row.agentId, null);
  });
});

// ── countChangedFiles ─────────────────────────────────────────────────────────

describe('countChangedFiles', () => {
  it('returns 0 for empty string', () => {
    assert.equal(countChangedFiles(''), 0);
  });

  it('returns 0 for null / undefined', () => {
    assert.equal(countChangedFiles(null), 0);
    assert.equal(countChangedFiles(undefined), 0);
  });

  it('counts distinct path-like tokens', () => {
    const text = 'bin/foo.mjs doc/tickets/001.md bin/foo.mjs';
    const count = countChangedFiles(text);
    // at minimum 2 distinct paths
    assert.ok(count >= 2, `expected >= 2, got ${count}`);
  });
});

// ── countRiskNotes ────────────────────────────────────────────────────────────

describe('countRiskNotes', () => {
  it('returns 0 for empty string', () => {
    assert.equal(countRiskNotes(''), 0);
  });

  it('counts mentions of the word risk', () => {
    const count = countRiskNotes('All changes are local (risk: none). See risk notes.');
    assert.ok(count >= 2, `expected >= 2, got ${count}`);
  });
});

// ── extractEvidenceKeys ───────────────────────────────────────────────────────

describe('extractEvidenceKeys', () => {
  it('returns empty array for empty input', () => {
    assert.deepEqual(extractEvidenceKeys(''), []);
  });

  it('extracts npmTest key', () => {
    assert.ok(extractEvidenceKeys('npm test: 5 pass').includes('npmTest'));
  });

  it('extracts gitDiffCheck key', () => {
    assert.ok(extractEvidenceKeys('git diff --check exit 0').includes('gitDiffCheck'));
  });

  it('extracts both keys', () => {
    const keys = extractEvidenceKeys('npm test exit 0. git diff --check clean.');
    assert.ok(keys.includes('npmTest'));
    assert.ok(keys.includes('gitDiffCheck'));
  });

  it('deduplicates keys', () => {
    const keys = extractEvidenceKeys('npm test npm test npm test');
    assert.equal(keys.filter((k) => k === 'npmTest').length, 1);
  });
});

// ── CLI smoke tests ───────────────────────────────────────────────────────────

describe('audit-board-summary CLI', () => {
  it('cli file exists', () => {
    assert.ok(existsSync(cli), `${cli} not found`);
  });

  it('exits 0 with no args', () => {
    const result = spawnSync('node', [cli], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
  });

  it('human output includes [audit-board-summary] header', () => {
    const result = spawnSync('node', [cli], { encoding: 'utf8', cwd: root });
    assert.ok(result.stdout.includes('[audit-board-summary]'), `stdout: ${result.stdout}`);
  });

  it('--json emits valid JSON with rows array', () => {
    const result = spawnSync('node', [cli, '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `must be JSON: ${result.stdout}`);
    assert.ok('rows' in parsed, 'missing rows field');
    assert.ok(Array.isArray(parsed.rows), 'rows must be array');
  });

  it('--json rows have all required stable board summary fields', () => {
    const result = spawnSync('node', [cli, '--json', '--last=5'], { encoding: 'utf8', cwd: root });
    const parsed = JSON.parse(result.stdout);
    if (parsed.rows.length > 0) {
      const row = parsed.rows[0];
      const required = [
        'ticketId', 'selectedTicket', 'timestamp',
        'exitCode', 'claudeExitCode',
        'gateVerdict', 'evidenceState', 'alertFlag', 'assignee', 'agentId',
        'changedFileCount', 'riskCount',
        'validationEvidenceKeys', 'summaryText',
      ];
      for (const key of required) {
        assert.ok(key in row, `row missing key: ${key}`);
      }
    }
  });

  it('--last=1 --json returns at most 1 row', () => {
    const result = spawnSync('node', [cli, '--last=1', '--json'], { encoding: 'utf8', cwd: root });
    const parsed = JSON.parse(result.stdout);
    assert.ok(parsed.rows.length <= 1, `expected <= 1 row, got ${parsed.rows.length}`);
  });

  it('orders rows newest first in --json output', () => {
    const result = spawnSync('node', [cli, '--json', '--last=10'], { encoding: 'utf8', cwd: root });
    const parsed = JSON.parse(result.stdout);
    if (parsed.rows.length >= 2) {
      const ts0 = parsed.rows[0].timestamp;
      const ts1 = parsed.rows[1].timestamp;
      assert.ok(ts0 >= ts1, `expected newest first: ${ts0} >= ${ts1}`);
    }
  });

  it('human output cites cron pipeline reference', () => {
    const result = spawnSync('node', [cli], { encoding: 'utf8', cwd: root });
    assert.ok(result.stdout.includes('package -> gate -> evidence'), `stdout: ${result.stdout}`);
  });

  it('does not write any files (stdout is well-formed when using --json)', () => {
    const result = spawnSync('node', [cli, '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0);
    assert.doesNotThrow(() => JSON.parse(result.stdout));
  });

  it('--json includes schemaVersion "1" with an empty rows array when filtered to no match', () => {
    const result = spawnSync('node', [cli, '--json', '--ticket=__no-such-ticket-id__'], {
      encoding: 'utf8',
      cwd: root,
    });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.schemaVersion, '1');
    assert.deepEqual(parsed.rows, []);
  });

  it('--json includes schemaVersion "1" with real entries', () => {
    const result = spawnSync('node', [cli, '--json', '--last=5'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.schemaVersion, '1');
  });
});
