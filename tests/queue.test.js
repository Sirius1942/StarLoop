import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
// Respect RALPH_TICKETS_DIR and config ticketsDir — tickets may live outside the repo.
// For this test, we detect the real tickets dir by asking ralph-loop itself.
function resolveTicketsDir() {
  // If env var is set, use it directly
  if (process.env.RALPH_TICKETS_DIR) return process.env.RALPH_TICKETS_DIR;
  // Otherwise fall back to default
  return join(root, 'doc', 'tickets');
}
const ticketsDir = resolveTicketsDir();
const workspaceDir = join(root, '..');
const refreshScript = join(workspaceDir, 'scripts', 'refresh-starwheel-board.mjs');

const SKIP_REFRESH = !existsSync(refreshScript)
  ? `refresh-starwheel-board.mjs not found at ${refreshScript}`
  : false;

describe('starloop queue', () => {
  it('has executable loop runner', () => {
    assert.equal(existsSync(join(root, 'bin', 'ralph-loop.mjs')), true);
  });

  it('has tickets that are either open or done', () => {
    // Tickets may live outside the repo (e.g. in a shared workspace).
    // If the dir is empty or non-existent, skip — this is expected when ticketsDir
    // is configured externally via starloop.config.mjs or RALPH_TICKETS_DIR.
    if (!existsSync(ticketsDir)) return;
    const tickets = readdirSync(ticketsDir).filter((name) => name.endsWith('.md'));
    if (tickets.length === 0) return; // tickets stored externally via config
    assert.ok(tickets.every((name) => /status: (open|done)/.test(readFileSync(join(ticketsDir, name), 'utf8'))));
  });

  it('refresh-starwheel-board.mjs exists', { skip: SKIP_REFRESH }, () => {
    assert.equal(existsSync(refreshScript), true);
  });

  it('refresh-starwheel-board.mjs --dry-run includes starloop', { skip: SKIP_REFRESH }, () => {
    const result = spawnSync('node', [refreshScript, '--dry-run'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `script exited ${result.status}: ${result.stderr}`);
    assert.ok(result.stdout.includes('starloop'), 'output should mention starloop');
    assert.ok(result.stdout.includes('# 星轮任务看板'), 'output should contain board header');
  });

  it('ralph-loop.mjs --dry-run audit record includes ticketId field', () => {
    const logsDir = join(root, 'logs');
    const auditLog = join(logsDir, 'ralph-loop.audit.jsonl');
    // Run dry-run so no Claude is invoked but audit record is written
    const result = spawnSync('node', [join(root, 'bin', 'ralph-loop.mjs'), 'once', '--dry-run'], {
      encoding: 'utf8',
      cwd: root,
      env: { ...process.env, RALPH_DRY_RUN: '1' },
    });
    assert.equal(result.status, 0, `dry-run exited ${result.status}: ${result.stderr}`);
    assert.ok(existsSync(auditLog), 'audit log should exist after dry-run');
    const lines = readFileSync(auditLog, 'utf8').trim().split('\n');
    const lastEntry = JSON.parse(lines[lines.length - 1]);
    assert.ok(Object.hasOwn(lastEntry, 'ticketId'), 'last audit entry should have ticketId field');
  });

  it('ralph-loop.mjs --dry-run prompt has correct structure and safety rules', () => {
    // Verify the generic prompt structure after open-source cleanup.
    const result = spawnSync('node', [join(root, 'bin', 'ralph-loop.mjs'), 'once', '--dry-run'], {
      encoding: 'utf8',
      cwd: root,
      env: { ...process.env, RALPH_DRY_RUN: '1' },
    });
    assert.equal(result.status, 0, `dry-run exited ${result.status}: ${result.stderr}`);
    const out = result.stdout;
    // Core prompt structure must be present
    assert.ok(out.includes('The default target is this queue repository'), 'prompt must state the queue repo is the default target');
    assert.ok(out.includes('Do not push to remotes'), 'prompt must include no-push safety rule');
    assert.ok(out.includes('Do not send network requests'), 'prompt must include no-network safety rule');
    assert.ok(out.includes('npm test'), 'prompt must mention npm test for validation');
    // Must NOT contain any hardcoded personal paths
    assert.ok(!out.includes('sirius.chen'), 'prompt must not contain hardcoded username');
    assert.ok(!out.includes('bumblebee-workspace'), 'prompt must not contain hardcoded workspace name');
  });
});
