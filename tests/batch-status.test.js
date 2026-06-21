import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  parseFrontMatter,
  scanLoop,
  findLoopDirs,
  buildReport,
  getLatestDoneTicketFile,
  getCompletionEvidence,
} from '../bin/batch-status.mjs';

const root = process.cwd();

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeFixtureLoop(base, name, tickets) {
  const loopDir = join(base, name);
  const ticketsDir = join(loopDir, 'doc', 'tickets');
  mkdirSync(ticketsDir, { recursive: true });
  for (const [file, content] of Object.entries(tickets)) {
    writeFileSync(join(ticketsDir, file), content);
  }
  return loopDir;
}

const tmpBase = join(root, 'logs', '.test-batch-status');

before(() => mkdirSync(tmpBase, { recursive: true }));
after(() => { if (existsSync(tmpBase)) rmSync(tmpBase, { recursive: true }); });

// ---------------------------------------------------------------------------
// Unit: parseFrontMatter
// ---------------------------------------------------------------------------

describe('batch-status', () => {
  describe('parseFrontMatter', () => {
    it('parses status and priority', () => {
      const md = '---\nstatus: open\npriority: 5\n---\n# body';
      const fm = parseFrontMatter(md);
      assert.equal(fm.status, 'open');
      assert.equal(fm.priority, '5');
    });

    it('returns empty object for no front-matter', () => {
      assert.deepEqual(parseFrontMatter('# title\nbody'), {});
    });

    it('handles malformed unclosed front-matter', () => {
      assert.deepEqual(parseFrontMatter('---\nstatus: open\n'), {});
    });
  });

  // -------------------------------------------------------------------------
  // Unit: scanLoop
  // -------------------------------------------------------------------------

  describe('scanLoop', () => {
    it('counts done and open tickets correctly', () => {
      const loopDir = makeFixtureLoop(tmpBase, 'scan-test-loop', {
        '001-alpha.md': '---\nid: 001\nstatus: done\npriority: 1\n---\n# done',
        '002-beta.md': '---\nid: 002\nstatus: open\npriority: 5\n---\n# open high',
        '003-gamma.md': '---\nid: 003\nstatus: open\npriority: 2\n---\n# open low',
      });
      const result = scanLoop(loopDir);
      assert.equal(result.name, 'scan-test-loop');
      assert.equal(result.done, 1);
      assert.equal(result.open, 2);
      assert.equal(result.nextTicket, 'doc/tickets/002-beta.md');
    });

    it('returns null nextTicket when all tickets are done', () => {
      const loopDir = makeFixtureLoop(tmpBase, 'all-done-loop', {
        '001-a.md': '---\nstatus: done\n---\n# done',
      });
      const result = scanLoop(loopDir);
      assert.equal(result.done, 1);
      assert.equal(result.open, 0);
      assert.equal(result.nextTicket, null);
    });

    it('handles loop with no tickets dir', () => {
      const loopDir = join(tmpBase, 'empty-loop');
      mkdirSync(loopDir, { recursive: true });
      const result = scanLoop(loopDir);
      assert.equal(result.done, 0);
      assert.equal(result.open, 0);
      assert.equal(result.nextTicket, null);
    });
  });

  // -------------------------------------------------------------------------
  // Unit: findLoopDirs
  // -------------------------------------------------------------------------

  describe('findLoopDirs', () => {
    it('finds only directories ending in -loop with doc/tickets', () => {
      const ws = join(tmpBase, 'find-ws');
      mkdirSync(join(ws, 'alpha-loop', 'doc', 'tickets'), { recursive: true });
      mkdirSync(join(ws, 'not-a-match'), { recursive: true });
      const dirs = findLoopDirs(ws);
      assert.equal(dirs.length, 1);
      assert.ok(dirs[0].endsWith('alpha-loop'));
    });

    it('returns empty array for missing workspace', () => {
      assert.deepEqual(findLoopDirs('/tmp/nonexistent-workspace-xyz'), []);
    });
  });

  // -------------------------------------------------------------------------
  // Unit: buildReport
  // -------------------------------------------------------------------------

  describe('buildReport', () => {
    it('returns one entry per loop', () => {
      const ws = join(tmpBase, 'report-ws');
      makeFixtureLoop(ws, 'loop-a-loop', { '001.md': '---\nstatus: open\npriority: 1\n---' });
      makeFixtureLoop(ws, 'loop-b-loop', { '001.md': '---\nstatus: done\npriority: 1\n---' });
      const report = buildReport(ws);
      assert.equal(report.length, 2);
      const names = report.map((r) => r.name).sort();
      assert.deepEqual(names, ['loop-a-loop', 'loop-b-loop']);
    });
  });

  // -------------------------------------------------------------------------
  // CLI integration
  // -------------------------------------------------------------------------

  it('CLI --json outputs valid JSON array', () => {
    const ws = join(tmpBase, 'cli-ws');
    makeFixtureLoop(ws, 'cli-test-loop', {
      '001.md': '---\nstatus: open\npriority: 1\n---\n# test',
    });
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'batch-status.mjs'), `--workspace=${ws}`, '--json'],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 0, `CLI exited ${result.status}: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok(Array.isArray(parsed));
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].name, 'cli-test-loop');
    assert.ok(Object.hasOwn(parsed[0], 'done'));
    assert.ok(Object.hasOwn(parsed[0], 'open'));
    assert.ok(Object.hasOwn(parsed[0], 'nextTicket'));
    assert.ok(Object.hasOwn(parsed[0], 'auditLog'));
  });

  it('CLI text output includes queue name, open/done counts, and next', () => {
    const ws = join(tmpBase, 'cli-text-ws');
    makeFixtureLoop(ws, 'text-test-loop', {
      '002.md': '---\nstatus: open\npriority: 3\n---',
    });
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'batch-status.mjs'), `--workspace=${ws}`],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 0, `CLI exited ${result.status}: ${result.stderr}`);
    assert.ok(result.stdout.includes('text-test-loop'), `output: ${result.stdout}`);
    assert.ok(result.stdout.includes('open=1'), `output: ${result.stdout}`);
    assert.ok(result.stdout.includes('done=0'), `output: ${result.stdout}`);
  });

  it('CLI exits 1 when no loops found', () => {
    const ws = join(tmpBase, 'empty-ws');
    mkdirSync(ws, { recursive: true });
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'batch-status.mjs'), `--workspace=${ws}`],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 1, `expected exit 1, got ${result.status}`);
  });

  it('batch-status.mjs exists', () => {
    assert.equal(existsSync(join(root, 'bin', 'batch-status.mjs')), true);
  });

  // -------------------------------------------------------------------------
  // --completion flag: unit helpers
  // -------------------------------------------------------------------------

  describe('getLatestDoneTicketFile', () => {
    it('returns the highest-numbered done ticket filename', () => {
      const ws = join(tmpBase, 'latest-done-ws');
      const ticketsDir = join(ws, 'doc', 'tickets');
      mkdirSync(ticketsDir, { recursive: true });
      writeFileSync(join(ticketsDir, '001-a.md'), '---\nstatus: done\n---');
      writeFileSync(join(ticketsDir, '003-c.md'), '---\nstatus: done\n---');
      writeFileSync(join(ticketsDir, '002-b.md'), '---\nstatus: open\n---');
      const result = getLatestDoneTicketFile(ticketsDir);
      assert.equal(result, '003-c.md');
    });

    it('returns null when no done tickets', () => {
      const ws = join(tmpBase, 'no-done-ws');
      const ticketsDir = join(ws, 'doc', 'tickets');
      mkdirSync(ticketsDir, { recursive: true });
      writeFileSync(join(ticketsDir, '001-a.md'), '---\nstatus: open\n---');
      assert.equal(getLatestDoneTicketFile(ticketsDir), null);
    });

    it('returns null for missing tickets dir', () => {
      assert.equal(getLatestDoneTicketFile('/tmp/nonexistent-dir-xyz'), null);
    });
  });

  describe('getCompletionEvidence', () => {
    it('returns null when no done tickets exist', () => {
      const loopDir = makeFixtureLoop(tmpBase, 'no-done-evidence-loop', {
        '001-open.md': '---\nstatus: open\npriority: 1\n---',
      });
      assert.equal(getCompletionEvidence(loopDir), null);
    });

    it('returns evidence object with ticketId, pass, failedChecks when done ticket exists', () => {
      const loopDir = makeFixtureLoop(tmpBase, 'done-evidence-loop', {
        '007-done.md': '---\nstatus: done\npriority: 1\n---',
      });
      // No audit log → checks will fail but object is returned
      const ev = getCompletionEvidence(loopDir);
      assert.ok(ev !== null, 'expected evidence object');
      assert.equal(ev.ticketId, '007');
      assert.equal(typeof ev.pass, 'boolean');
      assert.ok(Array.isArray(ev.failedChecks));
      // evidenceState must be present (ticket 060)
      assert.ok(typeof ev.evidenceState === 'string', `expected evidenceState string, got ${ev.evidenceState}`);
      // done ticket with no audit → historical-no-audit
      assert.equal(ev.evidenceState, 'historical-no-audit');
    });
  });

  describe('scanLoop with --completion', () => {
    it('omits completion field by default', () => {
      const loopDir = makeFixtureLoop(tmpBase, 'no-completion-default-loop', {
        '001.md': '---\nstatus: done\npriority: 1\n---',
      });
      const result = scanLoop(loopDir);
      assert.ok(!Object.hasOwn(result, 'completion'));
    });

    it('includes completion field when includeCompletion=true', () => {
      const loopDir = makeFixtureLoop(tmpBase, 'with-completion-loop', {
        '001.md': '---\nstatus: done\npriority: 1\n---',
      });
      const result = scanLoop(loopDir, { includeCompletion: true });
      assert.ok(Object.hasOwn(result, 'completion'));
    });

    it('sets completion=null when no done tickets', () => {
      const loopDir = makeFixtureLoop(tmpBase, 'null-completion-loop', {
        '001.md': '---\nstatus: open\npriority: 1\n---',
      });
      const result = scanLoop(loopDir, { includeCompletion: true });
      assert.equal(result.completion, null);
    });
  });

  // -------------------------------------------------------------------------
  // CLI integration: --completion flag
  // -------------------------------------------------------------------------

  it('CLI --json --completion includes completion field in JSON output', () => {
    const ws = join(tmpBase, 'cli-completion-json-ws');
    makeFixtureLoop(ws, 'comp-json-loop', {
      '005-done.md': '---\nstatus: done\npriority: 1\n---',
    });
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'batch-status.mjs'), `--workspace=${ws}`, '--json', '--completion'],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 0, `CLI exited ${result.status}: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok(Array.isArray(parsed));
    assert.ok(Object.hasOwn(parsed[0], 'completion'), 'expected completion key');
    // ticket exists but no audit log → pass should be false
    assert.equal(typeof parsed[0].completion.pass, 'boolean');
    assert.ok(Array.isArray(parsed[0].completion.failedChecks));
  });

  it('CLI --completion text output includes completion status', () => {
    const ws = join(tmpBase, 'cli-completion-text-ws');
    makeFixtureLoop(ws, 'comp-text-loop', {
      '003-done.md': '---\nstatus: done\npriority: 1\n---',
    });
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'batch-status.mjs'), `--workspace=${ws}`, '--completion'],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 0, `CLI exited ${result.status}: ${result.stderr}`);
    assert.ok(result.stdout.includes('completion='), `output should contain completion=: ${result.stdout}`);
  });

  it('CLI --completion text output shows unavailable when no done ticket', () => {
    const ws = join(tmpBase, 'cli-completion-unavail-ws');
    makeFixtureLoop(ws, 'unavail-loop', {
      '001-open.md': '---\nstatus: open\npriority: 1\n---',
    });
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'batch-status.mjs'), `--workspace=${ws}`, '--completion'],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 0, `CLI exited ${result.status}: ${result.stderr}`);
    assert.ok(result.stdout.includes('completion=unavailable'), `output: ${result.stdout}`);
  });

  it('CLI without --completion preserves existing output shape (no completion field)', () => {
    const ws = join(tmpBase, 'cli-no-completion-ws');
    makeFixtureLoop(ws, 'shape-test-loop', {
      '001.md': '---\nstatus: done\npriority: 1\n---',
    });
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'batch-status.mjs'), `--workspace=${ws}`, '--json'],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 0, `CLI exited ${result.status}: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok(!Object.hasOwn(parsed[0], 'completion'), 'completion should be absent without flag');
  });

  // -------------------------------------------------------------------------
  // Cross-queue: completion evidence resolves relative to each queue's own paths
  // -------------------------------------------------------------------------

  describe('cross-queue completion evidence', () => {
    it('batch-status --completion returns PASS for a fixture non-ark queue with matching audit', () => {
      // Build a self-contained fixture workspace with one non-ark loop queue.
      const ws = join(tmpBase, 'cross-queue-ws');
      const loopDir = makeFixtureLoop(ws, 'fixture-nonark-loop', {
        '042-cross-queue-done.md': '---\nid: 042\nstatus: done\npriority: 5\n---\n# done fixture',
      });

      // Write a minimal audit log *inside* that queue (not ark-autobots-loop logs).
      const logsDir = join(loopDir, 'logs');
      mkdirSync(logsDir, { recursive: true });
      const auditLog = join(logsDir, 'ralph-loop.audit.jsonl');
      const startEntry = { at: '2026-06-21T00:00:00Z', event: 'claude-start',  ticketId: '042', selectedTicket: 'doc/tickets/042-cross-queue-done.md' };
      const finishEntry = { at: '2026-06-21T00:01:00Z', event: 'claude-finish', ticketId: '042', selectedTicket: 'doc/tickets/042-cross-queue-done.md', exitCode: 0 };
      writeFileSync(auditLog, [startEntry, finishEntry].map((e) => JSON.stringify(e)).join('\n') + '\n');

      // Run via CLI --json --completion; completion should be PASS.
      const result = spawnSync(
        'node',
        [join(root, 'bin', 'batch-status.mjs'), `--workspace=${ws}`, '--json', '--completion'],
        { encoding: 'utf8' },
      );
      assert.equal(result.status, 0, `CLI exited ${result.status}: ${result.stderr}`);
      const parsed = JSON.parse(result.stdout);
      assert.equal(parsed.length, 1, 'expected one queue entry');
      const ev = parsed[0].completion;
      assert.ok(ev !== null, 'completion should not be null');
      assert.equal(ev.ticketId, '042');
      assert.equal(ev.pass, true, `expected pass=true; failedChecks=${JSON.stringify(ev.failedChecks)}`);
      assert.deepEqual(ev.failedChecks, []);
      assert.equal(ev.evidenceState, 'audited-pass', `expected audited-pass state; got ${ev.evidenceState}`);
    });

    it('getCompletionEvidence uses queue-local tickets dir, not ark-autobots-loop', () => {
      // A fixture loop that shares a ticket id (001) with whatever might exist in ark-autobots-loop.
      const ws = join(tmpBase, 'cross-queue-isolation-ws');
      const loopDir = makeFixtureLoop(ws, 'isolated-nonark-loop', {
        '001-isolated-done.md': '---\nid: 001\nstatus: done\npriority: 1\n---\n# isolated done',
      });

      const logsDir = join(loopDir, 'logs');
      mkdirSync(logsDir, { recursive: true });
      const auditLog = join(logsDir, 'ralph-loop.audit.jsonl');
      const startEntry  = { at: '2026-06-21T00:00:00Z', event: 'claude-start',  ticketId: '001', selectedTicket: 'doc/tickets/001-isolated-done.md' };
      const finishEntry = { at: '2026-06-21T00:01:00Z', event: 'claude-finish', ticketId: '001', selectedTicket: 'doc/tickets/001-isolated-done.md', exitCode: 0 };
      writeFileSync(auditLog, [startEntry, finishEntry].map((e) => JSON.stringify(e)).join('\n') + '\n');

      // getCompletionEvidence must resolve status-done from the fixture queue's tickets dir.
      const ev = getCompletionEvidence(loopDir);
      assert.ok(ev !== null, 'evidence should not be null');
      assert.equal(ev.pass, true, `expected pass=true; failedChecks=${JSON.stringify(ev.failedChecks)}`);
    });
  });
});
