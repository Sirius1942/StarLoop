import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const ticketsDir = join(root, 'doc', 'tickets');
const workspaceDir = join(root, '..');
const refreshScript = join(workspaceDir, 'scripts', 'refresh-starwheel-board.mjs');

describe('ark autobots loop queue', () => {
  it('has executable loop runner', () => {
    assert.equal(existsSync(join(root, 'bin', 'ralph-loop.mjs')), true);
  });

  it('has tickets that are either open or done', () => {
    const tickets = readdirSync(ticketsDir).filter((name) => name.endsWith('.md'));
    assert.ok(tickets.length >= 3);
    assert.ok(tickets.every((name) => /status: (open|done)/.test(readFileSync(join(ticketsDir, name), 'utf8'))));
  });

  it('refresh-starwheel-board.mjs exists', () => {
    assert.equal(existsSync(refreshScript), true);
  });

  it('refresh-starwheel-board.mjs --dry-run includes ark-autobots-loop', () => {
    const result = spawnSync('node', [refreshScript, '--dry-run'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `script exited ${result.status}: ${result.stderr}`);
    assert.ok(result.stdout.includes('ark-autobots-loop'), 'output should mention ark-autobots-loop');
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

  it('ralph-loop.mjs --dry-run prompt includes Starwheel workspace targets and conditional Ark rule', () => {
    // Ticket 052: prompt must explicitly list the local Starwheel/control-plane targets
    // and must NOT treat the Ark repo as the unconditional default.
    const result = spawnSync('node', [join(root, 'bin', 'ralph-loop.mjs'), 'once', '--dry-run'], {
      encoding: 'utf8',
      cwd: root,
      env: { ...process.env, RALPH_DRY_RUN: '1' },
    });
    assert.equal(result.status, 0, `dry-run exited ${result.status}: ${result.stderr}`);
    const out = result.stdout;
    // Starwheel board targets must appear
    assert.ok(out.includes('STARWHEEL_BOARD.md'), 'prompt must list STARWHEEL_BOARD.md as an allowed target');
    assert.ok(out.includes('refresh-starwheel-board.mjs'), 'prompt must list refresh-starwheel-board.mjs as an allowed target');
    // Ark project must be conditional, not the default
    assert.ok(out.includes('Only touch') && out.includes('方舟号'), 'prompt must mark Ark as conditional (Only touch ... 方舟号)');
    // The default target is the queue repo, not Ark
    assert.ok(out.includes('The default target is this queue repository'), 'prompt must state the queue repo is the default target');
  });
});
