import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { readAuditLog, summariseEntries } from '../bin/audit-summary.mjs';

const root = process.cwd();

// Fixture log written once; cleaned at the end of the suite via after() if needed.
const FIXTURE_LOG_DIR = join(root, 'logs', '.test-audit-summary-tmp');
const FIXTURE_LOG = join(FIXTURE_LOG_DIR, 'audit.jsonl');

function ensureFixtureLog() {
  if (existsSync(FIXTURE_LOG)) return;
  mkdirSync(FIXTURE_LOG_DIR, { recursive: true });
  const entries = [
    { at: '2026-01-01T00:00:00Z', event: 'claude-start',  ticketId: '001', selectedTicket: 'doc/tickets/001.md' },
    { at: '2026-01-01T00:01:00Z', event: 'claude-finish', ticketId: '001', selectedTicket: 'doc/tickets/001.md', exitCode: 0 },
  ];
  writeFileSync(FIXTURE_LOG, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
}

describe('audit-summary CLI', () => {
  it('audit-summary.mjs exists and is readable', () => {
    assert.equal(existsSync(join(root, 'bin', 'audit-summary.mjs')), true);
  });

  it('readAuditLog returns empty array for missing file', () => {
    const result = readAuditLog('/tmp/nonexistent-audit-log.jsonl');
    assert.deepEqual(result, []);
  });

  it('readAuditLog parses JSONL entries', () => {
    const tmpDir = join(root, 'logs', '.test-tmp');
    mkdirSync(tmpDir, { recursive: true });
    const tmpLog = join(tmpDir, 'test.audit.jsonl');
    const entries = [
      { at: '2026-01-01T00:00:00Z', event: 'claude-start', ticketId: '001', selectedTicket: 'doc/tickets/001.md' },
      { at: '2026-01-01T00:01:00Z', event: 'claude-finish', ticketId: '001', selectedTicket: 'doc/tickets/001.md', exitCode: 0 },
    ];
    writeFileSync(tmpLog, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
    const result = readAuditLog(tmpLog);
    assert.equal(result.length, 2);
    assert.equal(result[0].event, 'claude-start');
    assert.equal(result[1].exitCode, 0);
    rmSync(tmpDir, { recursive: true });
  });

  it('summariseEntries projects only the expected fields', () => {
    const raw = [
      { at: '2026-01-01T00:00:00Z', event: 'claude-start', ticketId: '008', selectedTicket: 'doc/tickets/008.md', claudeVersion: '2.1.0', command: 'x' },
    ];
    const summary = summariseEntries(raw);
    assert.deepEqual(Object.keys(summary[0]).sort(), ['at', 'event', 'exitCode', 'selectedTicket', 'ticketId']);
    assert.equal(summary[0].exitCode, null);
  });

  it('CLI --last=1 prints exactly one line to stdout', () => {
    ensureFixtureLog();
    const result = spawnSync('node', [join(root, 'bin', 'audit-summary.mjs'), '--last=1'], {
      encoding: 'utf8',
      cwd: root,
      env: { ...process.env, RALPH_AUDIT_LOG: FIXTURE_LOG },
    });
    assert.equal(result.status, 0, `CLI exited ${result.status}: ${result.stderr}`);
    const lines = result.stdout.trim().split('\n').filter(Boolean);
    assert.equal(lines.length, 1, `expected 1 line, got: ${result.stdout}`);
  });

  it('CLI --event=claude-finish shows only claude-finish lines', () => {
    ensureFixtureLog();
    const result = spawnSync('node', [join(root, 'bin', 'audit-summary.mjs'), '--event=claude-finish', '--last=50'], {
      encoding: 'utf8',
      cwd: root,
      env: { ...process.env, RALPH_AUDIT_LOG: FIXTURE_LOG },
    });
    assert.equal(result.status, 0, `CLI exited ${result.status}: ${result.stderr}`);
    for (const line of result.stdout.trim().split('\n').filter(Boolean)) {
      assert.ok(line.includes('claude-finish'), `unexpected non-finish line: ${line}`);
    }
  });

  it('CLI --json emits a single-line JSON object with schemaVersion and entries', () => {
    ensureFixtureLog();
    const result = spawnSync('node', [join(root, 'bin', 'audit-summary.mjs'), '--json', '--last=50'], {
      encoding: 'utf8',
      cwd: root,
      env: { ...process.env, RALPH_AUDIT_LOG: FIXTURE_LOG },
    });
    assert.equal(result.status, 0, `CLI exited ${result.status}: ${result.stderr}`);
    const lines = result.stdout.trim().split('\n');
    assert.equal(lines.length, 1, '--json output must be a single line');
    const parsed = JSON.parse(lines[0]);
    assert.equal(parsed.schemaVersion, '1');
    assert.ok(Array.isArray(parsed.entries));
    assert.ok(parsed.entries.length > 0);
  });

  it('CLI --json --event filters entries the same way as text mode', () => {
    ensureFixtureLog();
    const result = spawnSync('node', [join(root, 'bin', 'audit-summary.mjs'), '--json', '--event=claude-finish', '--last=50'], {
      encoding: 'utf8',
      cwd: root,
      env: { ...process.env, RALPH_AUDIT_LOG: FIXTURE_LOG },
    });
    assert.equal(result.status, 0, `CLI exited ${result.status}: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout.trim());
    for (const entry of parsed.entries) {
      assert.equal(entry.event, 'claude-finish');
    }
  });
});
