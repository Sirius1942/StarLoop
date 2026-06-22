/**
 * Tests for ticket 056: tryCompactStatus in refresh-starwheel-board.mjs
 *
 * Covers:
 *   1. tryCompactStatus returns a valid stats object for ark-autobots-loop (compact path)
 *   2. tryCompactStatus returns null for a queue without ralph-loop.mjs (fallback)
 *   3. Board --dry-run still produces correct board structure when tryCompactStatus is used
 */
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const workspaceDir = join(root, '..');
const refreshScript = join(workspaceDir, 'scripts', 'refresh-starwheel-board.mjs');

const SKIP_REASON = !existsSync(refreshScript)
  ? `refresh-starwheel-board.mjs not found at ${refreshScript}`
  : false;

describe('tryCompactStatus', { skip: SKIP_REASON }, () => {
  it('returns a stats object for ark-autobots-loop (queue has ralph-loop.mjs)', async () => {
    const { tryCompactStatus } = await import(refreshScript);
    const stats = tryCompactStatus('ark-autobots-loop', workspaceDir);
    // ark-autobots-loop has bin/ralph-loop.mjs, so compact path should succeed
    assert.ok(stats !== null, 'expected non-null stats for ark-autobots-loop');
    assert.equal(typeof stats.total, 'number', 'stats.total should be a number');
    assert.equal(typeof stats.done, 'number', 'stats.done should be a number');
    assert.equal(typeof stats.open, 'number', 'stats.open should be a number');
    assert.equal(typeof stats.nextOpen, 'string', 'stats.nextOpen should be a string');
  });

  it('counts are self-consistent: done + open <= total', async () => {
    const { tryCompactStatus } = await import(refreshScript);
    const stats = tryCompactStatus('ark-autobots-loop', workspaceDir);
    assert.ok(stats !== null, 'expected non-null stats');
    assert.ok(stats.done + stats.open <= stats.total, `done(${stats.done}) + open(${stats.open}) should be <= total(${stats.total})`);
  });

  it('returns null for a queue directory without ralph-loop.mjs (fallback path)', async () => {
    const tmpQueue = join(workspaceDir, '.test-no-ralph-loop-tmp');
    const ticketsDir = join(tmpQueue, 'doc', 'tickets');
    mkdirSync(ticketsDir, { recursive: true });

    try {
      const { tryCompactStatus } = await import(refreshScript + '?t=' + Date.now());
      // No bin/ralph-loop.mjs in this temp dir → should return null
      const stats = tryCompactStatus('.test-no-ralph-loop-tmp', workspaceDir);
      assert.equal(stats, null, 'expected null for queue without ralph-loop.mjs');
    } finally {
      rmSync(tmpQueue, { recursive: true });
    }
  });
});

describe('board refresh with compact status integration', { skip: SKIP_REASON }, () => {
  it('--dry-run exits 0 with tryCompactStatus in place', () => {
    const result = spawnSync('node', [refreshScript, '--dry-run'], {
      encoding: 'utf8',
      cwd: workspaceDir,
    });
    assert.equal(result.status, 0, `stderr: ${result.stderr}\nstdout: ${result.stdout.slice(0, 300)}`);
  });

  it('--dry-run output still includes 星轮任务看板 header', () => {
    const result = spawnSync('node', [refreshScript, '--dry-run'], {
      encoding: 'utf8',
      cwd: workspaceDir,
    });
    assert.ok(result.stdout.includes('星轮任务看板'), 'missing 星轮任务看板 header');
  });

  it('--dry-run output still includes ## 总览 table', () => {
    const result = spawnSync('node', [refreshScript, '--dry-run'], {
      encoding: 'utf8',
      cwd: workspaceDir,
    });
    assert.ok(result.stdout.includes('## 总览'), 'missing 总览 section');
  });

  it('--dry-run table row for 方舟号汽车人 is present', () => {
    const result = spawnSync('node', [refreshScript, '--dry-run'], {
      encoding: 'utf8',
      cwd: workspaceDir,
    });
    assert.ok(result.stdout.includes('方舟号汽车人'), 'missing 方舟号汽车人 row in board');
  });
});
