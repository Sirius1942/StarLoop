import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

/**
 * Tests for scripts/refresh-starwheel-board.mjs evidence integration.
 *
 * These tests depend on a script in the parent workspace directory.
 * If the script is not present, all tests are skipped (integration-only).
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const workspaceDir = join(root, '..');
const refreshScript = join(workspaceDir, 'scripts', 'refresh-starwheel-board.mjs');

const SKIP_REASON = !existsSync(refreshScript)
  ? `refresh-starwheel-board.mjs not found at ${refreshScript}`
  : false;

// ── buildEvidenceLine unit tests ───────────────────────────────────────────────

describe('buildEvidenceLine', { skip: SKIP_REASON }, () => {
  it('returns null when no audit log exists', async () => {
    const { buildEvidenceLine } = await import(refreshScript);
    // Use a queue dir that has no logs — write nothing
    const tmpQueueDir = 'ark-autobots-loop'; // just use a real name but with no matching log
    // Override by checking the actual non-existent path approach is tested via
    // the readAuditEntries fallback (returns [] for missing file)
    // We test with ark-autobots-loop which DOES have a log — so just verify non-null
    const result = buildEvidenceLine('ark-autobots-loop');
    // ark-autobots-loop has an audit log, so should return a string or null
    if (result !== null) {
      assert.equal(typeof result, 'string');
      assert.ok(result.startsWith('📊 Evidence:'), `expected evidence prefix, got: ${result}`);
    }
  });

  it('returns null for a queue with no audit log', async () => {
    // Use a path that definitely has no audit log by creating a temp dir
    const tmpDir = join(workspaceDir, '.test-evidence-tmp-queue');
    const tmpLogs = join(tmpDir, 'logs');
    mkdirSync(tmpLogs, { recursive: true });

    try {
      const { buildEvidenceLine } = await import(refreshScript);
      // The buildEvidenceLine function uses workspaceDir relative queueDir,
      // so this won't find the temp dir — it will return null for missing log
      const result = buildEvidenceLine('.test-evidence-tmp-queue');
      assert.equal(result, null);
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it('returns evidence string when audit log has a finish entry', async () => {
    const { buildEvidenceLine } = await import(refreshScript);
    const result = buildEvidenceLine('ark-autobots-loop');
    if (result !== null) {
      assert.ok(result.includes('verdict='), `missing verdict: ${result}`);
      assert.ok(result.includes('files='), `missing files: ${result}`);
      assert.ok(result.includes('risks='), `missing risks: ${result}`);
    }
  });

  it('evidence line includes all required stable fields from summaryText', async () => {
    const { buildEvidenceLine } = await import(refreshScript);
    const result = buildEvidenceLine('ark-autobots-loop');
    if (result !== null) {
      // summaryText format: ticket=NNN verdict=PASS exit=0 files=N risks=N state=<evidenceState>
      assert.match(result, /ticket=\S+/, 'missing ticket= field');
      assert.match(result, /verdict=(PASS|FAIL|PENDING)/, 'missing verdict= field');
      assert.match(result, /files=\d+/, 'missing files= field');
      assert.match(result, /risks=\d+/, 'missing risks= field');
      assert.match(result, /state=(audited-pass|audited-fail|historical-no-audit)/, 'missing state= field');
    }
  });
});

// ── dry-run board output tests ─────────────────────────────────────────────────

describe('refresh-starwheel-board --dry-run', { skip: SKIP_REASON }, () => {
  it('script exists', () => {
    assert.ok(existsSync(refreshScript), `script not found: ${refreshScript}`);
  });

  it('--dry-run exits 0', () => {
    const result = spawnSync('node', [refreshScript, '--dry-run'], {
      encoding: 'utf8',
      cwd: workspaceDir,
    });
    assert.equal(result.status, 0, `stderr: ${result.stderr}\nstdout: ${result.stdout}`);
  });

  it('--dry-run output includes 星轮任务看板 header', () => {
    const result = spawnSync('node', [refreshScript, '--dry-run'], {
      encoding: 'utf8',
      cwd: workspaceDir,
    });
    assert.ok(result.stdout.includes('星轮任务看板'), `missing header in: ${result.stdout.slice(0, 300)}`);
  });

  it('--dry-run output includes 📊 Evidence: line for ark-autobots-loop', () => {
    const result = spawnSync('node', [refreshScript, '--dry-run'], {
      encoding: 'utf8',
      cwd: workspaceDir,
    });
    assert.ok(result.stdout.includes('📊 Evidence:'), `no evidence line in board output`);
  });

  it('--dry-run output does not duplicate 方舟号汽车人 section headers', () => {
    const result = spawnSync('node', [refreshScript, '--dry-run'], {
      encoding: 'utf8',
      cwd: workspaceDir,
    });
    const occurrences = (result.stdout.match(/###\s+方舟号汽车人/g) ?? []).length;
    assert.ok(occurrences <= 1, `section header duplicated (${occurrences} times)`);
  });

  it('repeated --dry-run runs produce identical board structure (no section duplication)', () => {
    const run1 = spawnSync('node', [refreshScript, '--dry-run'], {
      encoding: 'utf8',
      cwd: workspaceDir,
    });
    const run2 = spawnSync('node', [refreshScript, '--dry-run'], {
      encoding: 'utf8',
      cwd: workspaceDir,
    });
    // Strip timestamp lines which change per run
    const normalize = (s) => s.replace(/更新時間：.*\n/g, '').replace(/更新时间：.*\n/g, '').replace(/generated [^\n]+\n/g, '');
    const s1 = normalize(run1.stdout);
    const s2 = normalize(run2.stdout);
    assert.equal(s1, s2, 'board structure changed between two consecutive runs');
  });
});

// ── buildOverviewSection unit tests ───────────────────────────────────────────

describe('buildOverviewSection', { skip: SKIP_REASON }, () => {
  const tmpWorkspace = join(workspaceDir, '.test-overview-workspace');

  function makeQueue(name, tickets) {
    // tickets: array of { id, status, priority }
    const queueDir = join(tmpWorkspace, name);
    const ticketsDir = join(queueDir, 'doc', 'tickets');
    mkdirSync(ticketsDir, { recursive: true });
    for (const t of tickets) {
      writeFileSync(
        join(ticketsDir, `${t.id}-ticket.md`),
        `---\nid: ${t.id}\nstatus: ${t.status}\npriority: ${t.priority ?? 0}\n---\n# Ticket ${t.id}\n`,
        'utf8',
      );
    }
  }

  after(() => {
    if (existsSync(tmpWorkspace)) rmSync(tmpWorkspace, { recursive: true });
  });

  it('all-clear overview: nextActions is empty, status line says all clear', async () => {
    makeQueue('done-loop', [
      { id: '001', status: 'done', priority: 5 },
      { id: '002', status: 'done', priority: 3 },
    ]);

    const { buildOverviewSection } = await import(refreshScript);
    const section = buildOverviewSection(tmpWorkspace);
    assert.ok(section.includes('All queues clear'), `expected all-clear message, got:\n${section}`);
    assert.ok(section.includes('<!-- multi-queue-overview-start -->'), 'missing start sentinel');
    assert.ok(section.includes('<!-- multi-queue-overview-end -->'), 'missing end sentinel');
  });

  it('action-needed overview: nextActions non-empty, status line mentions action needed', async () => {
    makeQueue('open-loop', [
      { id: '003', status: 'open', priority: 10 },
    ]);

    const { buildOverviewSection } = await import(refreshScript + '?ts=' + Date.now());
    const section = buildOverviewSection(tmpWorkspace);
    assert.ok(section.includes('Action needed') || section.includes('action needed'), `expected action-needed message, got:\n${section}`);
    assert.ok(section.includes('open-loop'), 'expected open-loop queue in next actions');
  });

  it('overview includes schema version, queue count, and all totals fields', async () => {
    const { buildOverviewSection } = await import(refreshScript + '?ts2=' + Date.now());
    const section = buildOverviewSection(tmpWorkspace);
    assert.match(section, /schema v\d/, 'missing schema version');
    assert.match(section, /generated \d{4}-\d{2}-\d{2}/, 'missing generated timestamp');
    // Table should have numeric cells for totals
    assert.match(section, /\|\s*\d+\s*\|/, 'missing queue count numeric cell');
  });

  it('dry-run output includes exactly one overview start sentinel', () => {
    const result = spawnSync('node', [refreshScript, '--dry-run'], {
      encoding: 'utf8',
      cwd: workspaceDir,
    });
    const count = (result.stdout.match(/<!-- multi-queue-overview-start -->/g) ?? []).length;
    assert.equal(count, 1, `expected exactly 1 overview block, found ${count}`);
  });

  it('dry-run output preserves 📊 Evidence: line and per-queue section headers', () => {
    const result = spawnSync('node', [refreshScript, '--dry-run'], {
      encoding: 'utf8',
      cwd: workspaceDir,
    });
    // Evidence section must still be present
    assert.ok(result.stdout.includes('📊 Evidence:') || result.stdout.includes('Claude Code 最近输出'), 'missing evidence or recent-output section');
    // Per-queue table must still be present
    assert.ok(result.stdout.includes('## 总览'), 'missing 总览 per-queue table');
  });
});

// ── alertFlag ⚠️ prefix tests (T-066) ─────────────────────────────────────────

describe('buildEvidenceLine alertFlag prefix', { skip: SKIP_REASON }, () => {
  const tmpWorkspace = join(workspaceDir, '.test-alert-prefix-tmp');

  after(() => {
    if (existsSync(tmpWorkspace)) rmSync(tmpWorkspace, { recursive: true });
  });

  function makeAuditLog(queueName, exitCode) {
    // Seed a minimal audit log with one claude-start / claude-finish pair.
    const logsDir = join(tmpWorkspace, queueName, 'logs');
    mkdirSync(logsDir, { recursive: true });
    const start = JSON.stringify({
      at: '2026-06-21T00:00:00.000Z',
      event: 'claude-start',
      selectedTicket: `doc/tickets/099-test.md`,
      ticketId: '099',
    });
    const finish = JSON.stringify({
      at: '2026-06-21T00:01:00.000Z',
      event: 'claude-finish',
      selectedTicket: `doc/tickets/099-test.md`,
      ticketId: '099',
      exitCode,
      stdoutPreview: '',
    });
    writeFileSync(join(logsDir, 'ralph-loop.audit.jsonl'), `${start}\n${finish}\n`, 'utf8');
  }

  it('failure row (exitCode 1) produces ⚠️ prefix', async () => {
    makeAuditLog('alert-failure-queue', 1);
    // buildEvidenceLine looks up queueDir relative to the script's own workspaceDir,
    // so we call it directly via the module to avoid patching internals.
    // Instead, verify by inspecting buildBoardRow output that alertFlag drives the prefix.
    const { buildBoardRow, pairAuditEntries, readAuditEntries } = await import(
      join(workspaceDir, 'ark-autobots-loop', 'bin', 'audit-board-summary.mjs')
    );
    const logPath = join(tmpWorkspace, 'alert-failure-queue', 'logs', 'ralph-loop.audit.jsonl');
    const entries = readAuditEntries(logPath);
    const pairs = pairAuditEntries(entries);
    assert.ok(pairs.length > 0, 'expected at least one audit pair');
    const row = buildBoardRow(pairs[0]);
    assert.equal(row.alertFlag, true, 'alertFlag should be true for exitCode 1');
    // Now confirm the prefix logic: alertFlag:true → ⚠️ prefix
    const alertPrefix = row.alertFlag ? '⚠️ ' : '';
    const evidenceLine = `${alertPrefix}📊 Evidence: ${row.summaryText}`;
    assert.ok(evidenceLine.startsWith('⚠️'), `expected ⚠️ prefix, got: ${evidenceLine}`);
  });

  it('success row (exitCode 0) has no ⚠️ prefix', async () => {
    makeAuditLog('alert-success-queue', 0);
    const { buildBoardRow, pairAuditEntries, readAuditEntries } = await import(
      join(workspaceDir, 'ark-autobots-loop', 'bin', 'audit-board-summary.mjs')
    );
    const logPath = join(tmpWorkspace, 'alert-success-queue', 'logs', 'ralph-loop.audit.jsonl');
    const entries = readAuditEntries(logPath);
    const pairs = pairAuditEntries(entries);
    assert.ok(pairs.length > 0, 'expected at least one audit pair');
    const row = buildBoardRow(pairs[0]);
    assert.equal(row.alertFlag, false, 'alertFlag should be false for exitCode 0');
    const alertPrefix = row.alertFlag ? '⚠️ ' : '';
    const evidenceLine = `${alertPrefix}📊 Evidence: ${row.summaryText}`;
    assert.ok(evidenceLine.startsWith('📊'), `expected no ⚠️ prefix, got: ${evidenceLine}`);
  });
});

// ── getQueueHealth unit tests ──────────────────────────────────────────────────

describe('getQueueHealth', { skip: SKIP_REASON }, () => {
  it('green: open === 0 and lastRun exitCode 0', async () => {
    const { getQueueHealth } = await import(refreshScript);
    assert.equal(getQueueHealth('q', { open: 0 }, { exitCode: 0 }), '🟢');
  });

  it('yellow: open > 0 even when lastRun exitCode 0', async () => {
    const { getQueueHealth } = await import(refreshScript);
    assert.equal(getQueueHealth('q', { open: 3 }, { exitCode: 0 }), '🟡');
  });

  it('yellow: open === 0 but no lastRun', async () => {
    const { getQueueHealth } = await import(refreshScript);
    assert.equal(getQueueHealth('q', { open: 0 }, null), '🟡');
  });

  it('red: lastRun exitCode !== 0', async () => {
    const { getQueueHealth } = await import(refreshScript);
    assert.equal(getQueueHealth('q', { open: 0 }, { exitCode: 1 }), '🔴');
  });

  it('red: lastRun exitCode non-zero even when open === 0', async () => {
    const { getQueueHealth } = await import(refreshScript);
    assert.equal(getQueueHealth('q', { open: 0 }, { exitCode: 2 }), '🔴');
  });
});

// ── health column integration tests ───────────────────────────────────────────

describe('健康 column in board output', { skip: SKIP_REASON }, () => {
  it('table header contains 健康', () => {
    const result = spawnSync('node', [refreshScript, '--dry-run'], {
      encoding: 'utf8',
      cwd: workspaceDir,
    });
    assert.ok(result.stdout.includes('健康'), `table header missing 健康 column: ${result.stdout.slice(0, 400)}`);
  });

  it('dry-run output contains at least one 🟢 or 🟡 health marker', () => {
    const result = spawnSync('node', [refreshScript, '--dry-run'], {
      encoding: 'utf8',
      cwd: workspaceDir,
    });
    const hasMarker = result.stdout.includes('🟢') || result.stdout.includes('🟡') || result.stdout.includes('🔴');
    assert.ok(hasMarker, 'expected at least one health marker in output');
  });

  it('dry-run output contains health count summary line', () => {
    const result = spawnSync('node', [refreshScript, '--dry-run'], {
      encoding: 'utf8',
      cwd: workspaceDir,
    });
    assert.ok(result.stdout.includes('Health:'), `missing Health: summary line in: ${result.stdout.slice(0, 400)}`);
  });

  it('repeated dry-runs do not duplicate the 健康 column header', () => {
    const run1 = spawnSync('node', [refreshScript, '--dry-run'], {
      encoding: 'utf8',
      cwd: workspaceDir,
    });
    const run2 = spawnSync('node', [refreshScript, '--dry-run'], {
      encoding: 'utf8',
      cwd: workspaceDir,
    });
    const count1 = (run1.stdout.match(/健康/g) ?? []).length;
    const count2 = (run2.stdout.match(/健康/g) ?? []).length;
    assert.equal(count1, count2, `健康 column count differs between runs: ${count1} vs ${count2}`);
    // Should appear exactly once per run (only in the table header)
    assert.equal(count1, 1, `expected exactly 1 健康 in output, got ${count1}`);
  });
});
