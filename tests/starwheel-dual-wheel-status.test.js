import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import {
  thinkingWheelStatus,
  executionWheelStatus,
  buildDualWheelStatus,
} from '../bin/starwheel-dual-wheel-status.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root      = join(__dirname, '..');

// ── thinkingWheelStatus ───────────────────────────────────────────────────────

describe('thinkingWheelStatus', () => {
  it('empty queue recommends scanning', () => {
    const status = thinkingWheelStatus([]);
    assert.equal(status.openCount, 0);
    assert.equal(status.doneCount, 0);
    assert.equal(status.nextTicket, null);
    assert.ok(/scan|generat/i.test(status.recommendation), `unexpected: ${status.recommendation}`);
  });

  it('all-done queue recommends planning next work', () => {
    const tickets = [
      { id: '001', status: 'done', priority: 5, relPath: 'doc/tickets/001.md' },
      { id: '002', status: 'done', priority: 3, relPath: 'doc/tickets/002.md' },
    ];
    const status = thinkingWheelStatus(tickets);
    assert.equal(status.openCount, 0);
    assert.equal(status.doneCount, 2);
    assert.ok(/done|plan/i.test(status.recommendation), `unexpected: ${status.recommendation}`);
  });

  it('open tickets return the highest-priority one as nextTicket', () => {
    const tickets = [
      { id: '002', status: 'open', priority: 3, relPath: 'doc/tickets/002.md' },
      { id: '001', status: 'open', priority: 10, relPath: 'doc/tickets/001.md' },
    ];
    // sorted by priority desc, so 001 (priority 10) should be first
    const sorted = [...tickets].sort((a, b) => b.priority - a.priority);
    const status = thinkingWheelStatus(sorted);
    assert.equal(status.nextTicket, 'doc/tickets/001.md');
    assert.equal(status.openCount, 2);
  });

  it('5+ open tickets recommends execution-only', () => {
    const tickets = Array.from({ length: 6 }, (_, i) => ({
      id: String(i + 1).padStart(3, '0'),
      status: 'open',
      priority: i,
      relPath: `doc/tickets/${String(i + 1).padStart(3, '0')}.md`,
    }));
    const status = thinkingWheelStatus(tickets);
    assert.ok(/execution/i.test(status.recommendation), `unexpected: ${status.recommendation}`);
  });

  it('returns totalTickets count matching input length', () => {
    const tickets = [
      { id: '001', status: 'open', priority: 5, relPath: 'doc/tickets/001.md' },
      { id: '002', status: 'done', priority: 3, relPath: 'doc/tickets/002.md' },
      { id: '003', status: 'done', priority: 2, relPath: 'doc/tickets/003.md' },
    ];
    const status = thinkingWheelStatus(tickets);
    assert.equal(status.totalTickets, 3);
    assert.equal(status.openCount, 1);
    assert.equal(status.doneCount, 2);
  });
});

// ── executionWheelStatus ──────────────────────────────────────────────────────

describe('executionWheelStatus', () => {
  it('no audit entries returns null fields and "no previous execution" recommendation', () => {
    const status = executionWheelStatus([]);
    assert.equal(status.lastRunAt, null);
    assert.equal(status.lastTicketId, null);
    assert.equal(status.lastExitCode, null);
    assert.ok(/no previous/i.test(status.recommendation), `unexpected: ${status.recommendation}`);
  });

  it('successful last run recommends running again', () => {
    const entries = [
      { event: 'claude-start',  at: '2026-06-01T10:00:00.000Z', ticketId: '001' },
      { event: 'claude-finish', at: '2026-06-01T10:02:00.000Z', ticketId: '001', exitCode: 0, durationMs: 120000 },
    ];
    const status = executionWheelStatus(entries);
    assert.equal(status.lastExitCode, 0);
    assert.equal(status.lastTicketId, '001');
    assert.ok(/success|safe to run/i.test(status.recommendation), `unexpected: ${status.recommendation}`);
  });

  it('failed last run recommends reviewing logs', () => {
    const entries = [
      { event: 'claude-start',  at: '2026-06-01T10:00:00.000Z', ticketId: '002' },
      { event: 'claude-finish', at: '2026-06-01T10:02:00.000Z', ticketId: '002', exitCode: 1, durationMs: 30000 },
    ];
    const status = executionWheelStatus(entries);
    assert.equal(status.lastExitCode, 1);
    assert.ok(/review|exited 1/i.test(status.recommendation), `unexpected: ${status.recommendation}`);
  });

  it('in-flight run (start without finish) reports running state', () => {
    const entries = [
      { event: 'claude-finish', at: '2026-06-01T09:00:00.000Z', ticketId: '001', exitCode: 0, durationMs: 100 },
      { event: 'claude-start',  at: '2026-06-01T10:00:00.000Z', ticketId: '002' },
    ];
    const status = executionWheelStatus(entries);
    assert.ok(/running|wait/i.test(status.recommendation), `unexpected: ${status.recommendation}`);
  });

  it('returns lastDurationMs from the finish entry', () => {
    const entries = [
      { event: 'claude-start',  at: '2026-06-01T10:00:00.000Z', ticketId: '003' },
      { event: 'claude-finish', at: '2026-06-01T10:01:00.000Z', ticketId: '003', exitCode: 0, durationMs: 60000 },
    ];
    const status = executionWheelStatus(entries);
    assert.equal(status.lastDurationMs, 60000);
  });
});

// ── buildDualWheelStatus ──────────────────────────────────────────────────────

describe('buildDualWheelStatus', () => {
  it('returns an object with all required top-level fields', () => {
    const status = buildDualWheelStatus();
    for (const key of ['generatedAt', 'thinkingWheel', 'executionWheel', 'schedulingAdvice']) {
      assert.ok(key in status, `missing field: ${key}`);
    }
  });

  it('generatedAt is a valid ISO 8601 timestamp', () => {
    const { generatedAt } = buildDualWheelStatus();
    assert.ok(!Number.isNaN(Date.parse(generatedAt)), `invalid date: ${generatedAt}`);
  });

  it('thinkingWheel has required sub-fields', () => {
    const { thinkingWheel } = buildDualWheelStatus();
    for (const key of ['recommendation', 'totalTickets', 'openCount', 'doneCount', 'nextTicket']) {
      assert.ok(key in thinkingWheel, `missing thinkingWheel.${key}`);
    }
  });

  it('executionWheel has required sub-fields', () => {
    const { executionWheel } = buildDualWheelStatus();
    for (const key of ['lastRunAt', 'lastTicketId', 'lastExitCode', 'lastDurationMs', 'recommendation']) {
      assert.ok(key in executionWheel, `missing executionWheel.${key}`);
    }
  });

  it('schedulingAdvice is a non-empty string', () => {
    const { schedulingAdvice } = buildDualWheelStatus();
    assert.ok(typeof schedulingAdvice === 'string' && schedulingAdvice.length > 0);
  });
});

// ── CLI smoke tests ───────────────────────────────────────────────────────────

describe('starwheel-dual-wheel-status CLI', () => {
  it('exits 0 in text mode and prints header', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-dual-wheel-status.mjs')],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('[starwheel-dual-wheel-status]'), `stdout: ${result.stdout}`);
  });

  it('text output includes both wheel labels', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-dual-wheel-status.mjs')],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('THINKING WHEEL'), `stdout: ${result.stdout}`);
    assert.ok(result.stdout.includes('EXECUTION WHEEL'), `stdout: ${result.stdout}`);
  });

  it('text output includes scheduling advice', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-dual-wheel-status.mjs')],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('SCHEDULING ADVICE'), `stdout: ${result.stdout}`);
  });

  it('--json emits a valid JSON object with all required keys', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-dual-wheel-status.mjs'), '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);

    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `stdout must be JSON: ${result.stdout}`);

    for (const key of ['generatedAt', 'thinkingWheel', 'executionWheel', 'schedulingAdvice']) {
      assert.ok(key in parsed, `missing key in JSON output: ${key}`);
    }
  });

  it('--json thinkingWheel contains openCount and doneCount', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-dual-wheel-status.mjs'), '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok('openCount' in parsed.thinkingWheel, 'missing openCount');
    assert.ok('doneCount' in parsed.thinkingWheel, 'missing doneCount');
    assert.ok(typeof parsed.thinkingWheel.openCount === 'number', 'openCount must be a number');
  });

  it('--json executionWheel contains recommendation string', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starwheel-dual-wheel-status.mjs'), '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok(typeof parsed.executionWheel.recommendation === 'string', 'recommendation must be a string');
    assert.ok(parsed.executionWheel.recommendation.length > 0, 'recommendation must be non-empty');
  });
});
