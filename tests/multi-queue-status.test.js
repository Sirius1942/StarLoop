import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync, rmSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  parseFrontMatter,
  readLatestEvidence,
  scanQueue,
  discoverQueuePaths,
  buildSummary,
} from '../bin/multi-queue-status.mjs';

const root = process.cwd();
const tmpBase = join(root, 'logs', '.test-multi-queue-status');

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeQueue(base, name, tickets = {}, auditLines = []) {
  const queueDir = join(base, name);
  const ticketsDir = join(queueDir, 'doc', 'tickets');
  mkdirSync(ticketsDir, { recursive: true });
  for (const [file, content] of Object.entries(tickets)) {
    writeFileSync(join(ticketsDir, file), content);
  }
  if (auditLines.length > 0) {
    const logsDir = join(queueDir, 'logs');
    mkdirSync(logsDir, { recursive: true });
    const auditLog = join(logsDir, 'ralph-loop.audit.jsonl');
    for (const line of auditLines) {
      appendFileSync(auditLog, JSON.stringify(line) + '\n');
    }
  }
  return queueDir;
}

before(() => mkdirSync(tmpBase, { recursive: true }));
after(() => { if (existsSync(tmpBase)) rmSync(tmpBase, { recursive: true }); });

// ---------------------------------------------------------------------------
// Unit: parseFrontMatter
// ---------------------------------------------------------------------------

describe('multi-queue-status', () => {
  describe('parseFrontMatter', () => {
    it('parses status and priority', () => {
      const md = '---\nstatus: open\npriority: 7\n---\n# body';
      const fm = parseFrontMatter(md);
      assert.equal(fm.status, 'open');
      assert.equal(fm.priority, '7');
    });

    it('returns empty object for missing front-matter', () => {
      assert.deepEqual(parseFrontMatter('# no front-matter'), {});
    });
  });

  // -------------------------------------------------------------------------
  // Unit: readLatestEvidence
  // -------------------------------------------------------------------------

  describe('readLatestEvidence', () => {
    it('returns null for missing audit log', () => {
      const dir = join(tmpBase, 'no-audit-queue');
      mkdirSync(join(dir, 'doc', 'tickets'), { recursive: true });
      assert.equal(readLatestEvidence(dir), null);
    });

    it('returns last JSONL entry', () => {
      const dir = join(tmpBase, 'audit-queue');
      const logsDir = join(dir, 'logs');
      mkdirSync(logsDir, { recursive: true });
      mkdirSync(join(dir, 'doc', 'tickets'), { recursive: true });
      const logPath = join(logsDir, 'ralph-loop.audit.jsonl');
      appendFileSync(logPath, JSON.stringify({ event: 'claude-start', ticket: '001' }) + '\n');
      appendFileSync(logPath, JSON.stringify({ event: 'claude-finish', exitCode: 0 }) + '\n');
      const evidence = readLatestEvidence(dir);
      assert.equal(evidence.event, 'claude-finish');
      assert.equal(evidence.exitCode, 0);
    });
  });

  // -------------------------------------------------------------------------
  // Unit: scanQueue
  // -------------------------------------------------------------------------

  describe('scanQueue', () => {
    it('returns health=missing for non-existent path', () => {
      const result = scanQueue(join(tmpBase, 'does-not-exist-loop'));
      assert.equal(result.health, 'missing');
      assert.deepEqual(result.counts, { total: 0, open: 0, done: 0, other: 0 });
      assert.equal(result.nextTicket, null);
      assert.equal(result.latestEvidence, null);
    });

    it('counts open and done tickets', () => {
      const dir = makeQueue(tmpBase, 'scan-loop', {
        '001-alpha.md': '---\nstatus: open\npriority: 5\n---\n# alpha',
        '002-beta.md': '---\nstatus: done\npriority: 3\n---\n# beta',
        '003-gamma.md': '---\nstatus: open\npriority: 8\n---\n# gamma',
      });
      const result = scanQueue(dir);
      assert.equal(result.counts.total, 3);
      assert.equal(result.counts.open, 2);
      assert.equal(result.counts.done, 1);
      assert.equal(result.counts.other, 0);
      assert.equal(result.health, 'has_open');
      // highest priority open ticket is 003-gamma (priority 8)
      assert.equal(result.nextTicket, 'doc/tickets/003-gamma.md');
    });

    it('health=ok when all tickets are done', () => {
      const dir = makeQueue(tmpBase, 'done-loop', {
        '001.md': '---\nstatus: done\npriority: 5\n---\n',
      });
      const result = scanQueue(dir);
      assert.equal(result.health, 'ok');
      assert.equal(result.nextTicket, null);
    });

    it('exposes latestEvidence from audit log', () => {
      const dir = makeQueue(
        tmpBase,
        'evidence-loop',
        { '001.md': '---\nstatus: open\npriority: 5\n---\n' },
        [{ event: 'claude-finish', exitCode: 0 }],
      );
      const result = scanQueue(dir);
      assert.ok(result.latestEvidence !== null);
      assert.equal(result.latestEvidence.event, 'claude-finish');
    });
  });

  // -------------------------------------------------------------------------
  // Unit: buildSummary
  // -------------------------------------------------------------------------

  describe('buildSummary', () => {
    it('stable top-level keys are always present', () => {
      const summary = buildSummary([]);
      const required = ['schemaVersion', 'generatedAt', 'rootDir', 'queues', 'totals', 'nextActions'];
      for (const key of required) {
        assert.ok(Object.hasOwn(summary, key), `missing key: ${key}`);
      }
    });

    it('totals aggregation across queues', () => {
      const q1 = makeQueue(tmpBase, 'agg1-loop', {
        '001.md': '---\nstatus: open\npriority: 5\n---\n',
        '002.md': '---\nstatus: done\npriority: 3\n---\n',
      });
      const q2 = makeQueue(tmpBase, 'agg2-loop', {
        '001.md': '---\nstatus: done\npriority: 2\n---\n',
        '002.md': '---\nstatus: done\npriority: 1\n---\n',
      });
      const summary = buildSummary([q1, q2]);
      assert.equal(summary.totals.total, 4);
      assert.equal(summary.totals.open, 1);
      assert.equal(summary.totals.done, 3);
      assert.equal(summary.totals.other, 0);
    });

    it('nextActions is empty when no open tickets', () => {
      const q = makeQueue(tmpBase, 'clear-loop', {
        '001.md': '---\nstatus: done\npriority: 5\n---\n',
      });
      const summary = buildSummary([q]);
      assert.deepEqual(summary.nextActions, []);
    });

    it('nextActions lists queues with open tickets in priority order', () => {
      const lo = makeQueue(tmpBase, 'lo-loop', {
        '001.md': '---\nstatus: open\npriority: 2\n---\n',
      });
      const hi = makeQueue(tmpBase, 'hi-loop', {
        '001.md': '---\nstatus: open\npriority: 9\n---\n',
      });
      const summary = buildSummary([lo, hi]);
      assert.equal(summary.nextActions.length, 2);
      assert.equal(summary.nextActions[0].name, 'hi-loop');
    });

    it('each queue row has required fields', () => {
      const q = makeQueue(tmpBase, 'row-loop', {
        '001.md': '---\nstatus: open\npriority: 5\n---\n',
      });
      const summary = buildSummary([q]);
      const row = summary.queues[0];
      for (const field of ['name', 'path', 'counts', 'nextTicket', 'latestEvidence', 'health']) {
        assert.ok(Object.hasOwn(row, field), `queue row missing field: ${field}`);
      }
    });

    it('missing queue path yields health=missing in queues array', () => {
      const missing = join(tmpBase, 'ghost-loop');
      const summary = buildSummary([missing]);
      assert.equal(summary.queues[0].health, 'missing');
    });

    it('JSON shape is stable across two calls (same inputs)', () => {
      const q = makeQueue(tmpBase, 'stable-loop', {
        '001.md': '---\nstatus: done\npriority: 5\n---\n',
      });
      const s1 = buildSummary([q]);
      const s2 = buildSummary([q]);
      // generatedAt will differ; compare structural shape only
      const strip = (s) => {
        const copy = JSON.parse(JSON.stringify(s));
        delete copy.generatedAt;
        for (const row of copy.queues) delete row.latestEvidence;
        return copy;
      };
      assert.deepEqual(strip(s1), strip(s2));
    });
  });

  // -------------------------------------------------------------------------
  // CLI integration: --json flag
  // -------------------------------------------------------------------------

  describe('CLI --json output', () => {
    it('outputs valid JSON with stable top-level keys', () => {
      const q = makeQueue(tmpBase, 'cli-loop', {
        '001.md': '---\nstatus: open\npriority: 5\n---\n',
      });
      const script = join(root, 'bin', 'multi-queue-status.mjs');
      const result = spawnSync(
        'node',
        [script, `--queues=${q}`, '--json'],
        { encoding: 'utf8', cwd: root },
      );
      assert.equal(result.status, 0, `CLI exited ${result.status}: ${result.stderr}`);
      const parsed = JSON.parse(result.stdout);
      for (const key of ['schemaVersion', 'generatedAt', 'rootDir', 'queues', 'totals', 'nextActions']) {
        assert.ok(Object.hasOwn(parsed, key), `missing key: ${key}`);
      }
    });

    it('human output (no --json) contains queue name', () => {
      const q = makeQueue(tmpBase, 'human-loop', {
        '001.md': '---\nstatus: done\npriority: 5\n---\n',
      });
      const script = join(root, 'bin', 'multi-queue-status.mjs');
      const result = spawnSync('node', [script, `--queues=${q}`], { encoding: 'utf8', cwd: root });
      assert.equal(result.status, 0);
      assert.ok(result.stdout.includes('human-loop'), 'queue name not in human output');
    });
  });

  // -------------------------------------------------------------------------
  // discoverQueuePaths
  // -------------------------------------------------------------------------

  describe('discoverQueuePaths', () => {
    it('finds -loop directories that have doc/tickets', () => {
      const ws = join(tmpBase, 'workspace');
      makeQueue(ws, 'alpha-loop', { '001.md': '---\nstatus: open\npriority: 1\n---\n' });
      makeQueue(ws, 'beta-loop', {});
      // non-loop dir should be ignored (name does NOT end with '-loop')
      mkdirSync(join(ws, 'just-a-queue', 'doc', 'tickets'), { recursive: true });
      const paths = discoverQueuePaths(ws);
      assert.ok(paths.some((p) => p.endsWith('alpha-loop')));
      assert.ok(paths.some((p) => p.endsWith('beta-loop')));
      assert.ok(!paths.some((p) => p.endsWith('just-a-queue')));
    });

    it('returns empty array for non-existent workspace', () => {
      assert.deepEqual(discoverQueuePaths(join(tmpBase, 'no-such-ws')), []);
    });
  });
});
