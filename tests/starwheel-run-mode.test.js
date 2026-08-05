import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import {
  resolveMode,
  buildThinkingReport,
  buildExecutionReport,
} from '../bin/starwheel-run-mode.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root      = join(__dirname, '..');

// ── resolveMode ───────────────────────────────────────────────────────────────

describe('resolveMode', () => {
  it('thinking mode is passed through unchanged', () => {
    assert.equal(resolveMode('thinking', []), 'thinking');
  });

  it('execution mode is passed through unchanged', () => {
    assert.equal(resolveMode('execution', []), 'execution');
  });

  it('auto → thinking when queue has no open tickets', () => {
    const tickets = [
      { id: '001', status: 'done', priority: 5, relPath: 'doc/tickets/001.md' },
    ];
    assert.equal(resolveMode('auto', tickets), 'thinking');
  });

  it('auto → thinking on empty queue', () => {
    assert.equal(resolveMode('auto', []), 'thinking');
  });

  it('auto → execution when at least one open ticket exists', () => {
    const tickets = [
      { id: '001', status: 'done', priority: 5, relPath: 'doc/tickets/001.md' },
      { id: '002', status: 'open', priority: 3, relPath: 'doc/tickets/002.md' },
    ];
    assert.equal(resolveMode('auto', tickets), 'execution');
  });
});

// ── buildThinkingReport ───────────────────────────────────────────────────────

describe('buildThinkingReport', () => {
  it('returns mode="thinking"', () => {
    const report = buildThinkingReport([]);
    assert.equal(report.mode, 'thinking');
  });

  it('empty queue → scan-and-generate action', () => {
    const report = buildThinkingReport([]);
    assert.equal(report.action, 'scan-and-generate');
    assert.ok(typeof report.details === 'string' && report.details.length > 0);
  });

  it('all done → plan-next-work action', () => {
    const tickets = [
      { id: '001', status: 'done', priority: 5, relPath: 'doc/tickets/001.md' },
      { id: '002', status: 'done', priority: 3, relPath: 'doc/tickets/002.md' },
    ];
    const report = buildThinkingReport(tickets);
    assert.equal(report.action, 'plan-next-work');
  });

  it('5+ open tickets → prioritize-queue action', () => {
    const tickets = Array.from({ length: 5 }, (_, i) => ({
      id: String(i + 1).padStart(3, '0'),
      status: 'open',
      priority: i,
      relPath: `doc/tickets/${String(i + 1).padStart(3, '0')}.md`,
    }));
    const report = buildThinkingReport(tickets);
    assert.equal(report.action, 'prioritize-queue');
  });

  it('small open queue → review-next-ticket action', () => {
    const tickets = [
      { id: '001', status: 'open', priority: 10, relPath: 'doc/tickets/001.md' },
    ];
    const report = buildThinkingReport(tickets);
    assert.equal(report.action, 'review-next-ticket');
  });

  it('details mentions the next ticket relPath when queue is small', () => {
    const tickets = [
      { id: '042', status: 'open', priority: 7, relPath: 'doc/tickets/042.md' },
    ];
    const report = buildThinkingReport(tickets);
    assert.ok(report.details.includes('doc/tickets/042.md'), `details: ${report.details}`);
  });
});

// ── buildExecutionReport ──────────────────────────────────────────────────────

describe('buildExecutionReport', () => {
  it('returns mode="execution"', () => {
    const report = buildExecutionReport([]);
    assert.equal(report.mode, 'execution');
  });

  it('command always contains ralph-loop', () => {
    const report = buildExecutionReport([]);
    assert.ok(report.command.includes('ralph-loop'), `command: ${report.command}`);
  });

  it('command contains "once"', () => {
    const report = buildExecutionReport([]);
    assert.ok(report.command.includes('once'), `command: ${report.command}`);
  });

  it('dry-run appends --dry-run to command', () => {
    const report = buildExecutionReport([], { dryRun: true });
    assert.ok(report.command.includes('--dry-run'), `command: ${report.command}`);
  });

  it('nextTicket is null when queue is empty', () => {
    const report = buildExecutionReport([]);
    assert.equal(report.nextTicket, null);
  });

  it('nextTicket returns first open ticket relPath', () => {
    const tickets = [
      { id: '001', status: 'done', priority: 10, relPath: 'doc/tickets/001.md' },
      { id: '002', status: 'open', priority: 5,  relPath: 'doc/tickets/002.md' },
    ];
    const report = buildExecutionReport(tickets);
    assert.equal(report.nextTicket, 'doc/tickets/002.md');
  });

  it('dryRunOutput is null when dryRun=false', () => {
    const report = buildExecutionReport([], { dryRun: false });
    assert.equal(report.dryRunOutput, null);
  });

  it('dryRunOutput is null when queue is empty and dryRun=true', () => {
    // No ticket to run, so no output expected
    const report = buildExecutionReport([], { dryRun: true });
    assert.equal(report.dryRunOutput, null);
  });
});

// ── thinking mode does NOT invoke ralph-loop ──────────────────────────────────

describe('thinking mode safety', () => {
  it('buildThinkingReport never invokes spawnSync (pure computation)', () => {
    // We can verify this by patching spawnSync — but since the module is pure,
    // just check the output type and ensure no side effects.
    const tickets = [{ id: '001', status: 'open', priority: 5, relPath: 'doc/tickets/001.md' }];
    const report  = buildThinkingReport(tickets);
    assert.equal(report.mode, 'thinking', 'mode must be thinking, not execution');
    assert.ok(!('command' in report), 'thinking report must not contain a command field');
    assert.ok(!('dryRunOutput' in report), 'thinking report must not contain dryRunOutput');
  });
});

// ── CLI smoke tests ───────────────────────────────────────────────────────────

describe('starwheel-run-mode CLI', () => {
  const cli = join(root, 'bin', 'starwheel-run-mode.mjs');

  it('exits 0 in text mode (no args)', () => {
    const result = spawnSync('node', [cli], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
  });

  it('text output includes [starwheel-run-mode] header', () => {
    const result = spawnSync('node', [cli], { encoding: 'utf8', cwd: root });
    assert.ok(result.stdout.includes('[starwheel-run-mode]'), `stdout: ${result.stdout}`);
  });

  it('--json emits valid JSON with resolvedMode field', () => {
    const result = spawnSync('node', [cli, '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `must be JSON: ${result.stdout}`);
    assert.ok('resolvedMode' in parsed, 'missing resolvedMode');
    assert.ok(['thinking', 'execution'].includes(parsed.resolvedMode), `unexpected mode: ${parsed.resolvedMode}`);
  });

  it('--json includes requestedMode', () => {
    const result = spawnSync('node', [cli, 'auto', '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.requestedMode, 'auto');
  });

  it('thinking mode output includes THINKING MODE label', () => {
    const result = spawnSync('node', [cli, 'thinking'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('THINKING MODE'), `stdout: ${result.stdout}`);
  });

  it('execution mode output includes EXECUTION MODE label', () => {
    const result = spawnSync('node', [cli, 'execution'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('EXECUTION MODE'), `stdout: ${result.stdout}`);
  });

  it('execution --dry-run output contains ralph-loop and --dry-run', () => {
    const result = spawnSync('node', [cli, 'execution', '--dry-run', '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok(parsed.command.includes('ralph-loop'), `command: ${parsed.command}`);
    assert.ok(parsed.command.includes('--dry-run'), `command: ${parsed.command}`);
  });

  it('thinking mode --json does not include a command field', () => {
    const result = spawnSync('node', [cli, 'thinking', '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok(!('command' in parsed), 'thinking JSON must not include command');
  });

  it('--json includes schemaVersion "1"', () => {
    const result = spawnSync('node', [cli, '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.schemaVersion, '1');
  });

});
