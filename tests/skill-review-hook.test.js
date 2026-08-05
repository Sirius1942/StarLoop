/**
 * skill-review-hook.test.js — verify that ralph-loop once emits a
 * skill-review-start audit event after a successful claude execution.
 *
 * Strategy: run `node bin/ralph-loop.mjs once --dry-run` against a minimal
 * ticket queue, then assert the audit log contains expected events.
 *
 * The --dry-run flag makes ralph-loop write a `dry-run` audit entry without
 * actually spawning claude, so the skill-review hook is NOT triggered in
 * dry-run mode.  To test the hook itself we use a fake `claude` shim that
 * exits 0, and point PATH at a temp bin/ directory that contains it.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  readFileSync,
  chmodSync,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root      = join(__dirname, '..');
const cli       = join(root, 'bin', 'ralph-loop.mjs');
const tmpBase   = join(root, 'logs', '.test-skill-review-hook');

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeDir(name) {
  const p = join(tmpBase, name);
  mkdirSync(p, { recursive: true });
  return p;
}

/**
 * Write a minimal open ticket and return its directory path.
 */
function makeTicketsDir(base) {
  const dir = join(base, 'tickets');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, '001-hook-test.md'),
    '---\nid: 001\nstatus: open\npriority: 10\n---\n# Hook test ticket\n\n## Requirements\n\nTest hook wiring.\n',
    'utf8',
  );
  return dir;
}

/**
 * Create a fake `claude` shim script that exits 0 (or with a given code)
 * for a `-p <prompt>` invocation. Any other invocation (notably `--version`,
 * which resolveEngine()/isEngineAvailable() use to probe availability) always
 * succeeds — otherwise an exitCode=1 shim makes claude-code look unavailable
 * and ralph-loop.mjs falls through to the next engine in ENGINE_PREFERENCE,
 * which can end up spawning a REAL installed CLI (codex/codebuddy) against
 * this test's temp ticket. Returns the directory containing the shim —
 * prepend it to PATH.
 */
function makeFakeClaude(base, { exitCode = 0 } = {}) {
  const binDir = join(base, 'fake-bin');
  mkdirSync(binDir, { recursive: true });
  const shimPath = join(binDir, 'claude');
  writeFileSync(
    shimPath,
    `#!/bin/sh\nif [ "$1" != "-p" ]; then echo "fake-claude 0.0.0"; exit 0; fi\nexit ${exitCode}\n`,
    'utf8',
  );
  chmodSync(shimPath, 0o755);
  return binDir;
}

/**
 * Read audit entries from a JSONL file; return parsed array.
 */
function readAudit(logPath) {
  if (!existsSync(logPath)) return [];
  return readFileSync(logPath, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => { try { return JSON.parse(line); } catch { return null; } })
    .filter(Boolean);
}

// ── Setup / teardown ──────────────────────────────────────────────────────────

before(() => mkdirSync(tmpBase, { recursive: true }));
after(() => {
  if (existsSync(tmpBase)) rmSync(tmpBase, { recursive: true });
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('skill-review-hook', () => {
  describe('audit events after successful claude run', () => {
    it('audit log contains skill-review-start after exit-0 claude', () => {
      const base       = makeDir('hook-success');
      const tDir       = makeTicketsDir(base);
      const logsDir    = join(base, 'logs');
      const auditLog   = join(logsDir, 'ralph-loop.audit.jsonl');
      const fakeBinDir = makeFakeClaude(base, { exitCode: 0 });

      mkdirSync(logsDir, { recursive: true });

      // Run once against our temp ticket dir, using fake claude that exits 0.
      const result = spawnSync(
        'node',
        [cli, 'once'],
        {
          encoding: 'utf8',
          cwd: root,
          env: {
            ...process.env,
            // Redirect tickets, audit log, and skills dir to temp locations
            RALPH_TICKETS_DIR:  tDir,
            RALPH_AUDIT_LOG:    auditLog,
            RALPH_SKILLS_DIR:   join(base, 'skills'),
            // Prepend fake claude to PATH so our shim is found first
            PATH: `${fakeBinDir}:${process.env.PATH}`,
          },
        },
      );

      // The process itself should exit 0 (fake claude succeeded)
      assert.equal(
        result.status,
        0,
        `ralph-loop once exited ${result.status}:\nstdout: ${result.stdout}\nstderr: ${result.stderr}`,
      );

      // Audit log must exist
      assert.ok(existsSync(auditLog), 'audit log must be written');

      const entries = readAudit(auditLog);
      const events  = entries.map((e) => e.event);

      // Must have a claude-start entry
      assert.ok(events.includes('claude-start'), `expected claude-start; got: ${JSON.stringify(events)}`);

      // Must have a claude-finish entry with exitCode 0
      const finish = entries.find((e) => e.event === 'claude-finish');
      assert.ok(finish, 'claude-finish entry must exist');
      assert.equal(finish.exitCode, 0, 'claude-finish.exitCode must be 0');

      // ── Core assertion: skill-review-start must follow claude-finish ──────
      assert.ok(
        events.includes('skill-review-start'),
        `expected skill-review-start in audit; got: ${JSON.stringify(events)}`,
      );

      const srStart = entries.find((e) => e.event === 'skill-review-start');
      assert.ok(srStart.ticketId, 'skill-review-start must include ticketId');
    });

    it('audit log contains skill-review-finish after skill-review-start', () => {
      const base       = makeDir('hook-finish');
      const tDir       = makeTicketsDir(base);
      const logsDir    = join(base, 'logs');
      const auditLog   = join(logsDir, 'ralph-loop.audit.jsonl');
      const fakeBinDir = makeFakeClaude(base, { exitCode: 0 });

      mkdirSync(logsDir, { recursive: true });

      spawnSync(
        'node',
        [cli, 'once'],
        {
          encoding: 'utf8',
          cwd: root,
          env: {
            ...process.env,
            RALPH_TICKETS_DIR: tDir,
            RALPH_AUDIT_LOG:   auditLog,
            RALPH_SKILLS_DIR:  join(base, 'skills'),
            PATH: `${fakeBinDir}:${process.env.PATH}`,
          },
        },
      );

      const entries = readAudit(auditLog);
      const events  = entries.map((e) => e.event);

      assert.ok(
        events.includes('skill-review-finish'),
        `expected skill-review-finish; got: ${JSON.stringify(events)}`,
      );

      // skill-review-finish must come after skill-review-start in the log
      const startIdx  = events.lastIndexOf('skill-review-start');
      const finishIdx = events.lastIndexOf('skill-review-finish');
      assert.ok(finishIdx > startIdx, 'skill-review-finish must appear after skill-review-start');

      // skill-review-finish must carry an exitCode field
      const srFinish = entries.find((e) => e.event === 'skill-review-finish');
      assert.ok('exitCode' in srFinish, 'skill-review-finish must include exitCode');
    });
  });

  describe('skill-review-start NOT emitted when claude fails', () => {
    it('no skill-review-start when claude exits non-zero', () => {
      const base       = makeDir('hook-fail');
      const tDir       = makeTicketsDir(base);
      const logsDir    = join(base, 'logs');
      const auditLog   = join(logsDir, 'ralph-loop.audit.jsonl');
      // Fake claude that exits 1 (failure)
      const fakeBinDir = makeFakeClaude(base, { exitCode: 1 });

      mkdirSync(logsDir, { recursive: true });

      const result = spawnSync(
        'node',
        [cli, 'once'],
        {
          encoding: 'utf8',
          cwd: root,
          env: {
            ...process.env,
            RALPH_TICKETS_DIR: tDir,
            RALPH_AUDIT_LOG:   auditLog,
            RALPH_SKILLS_DIR:  join(base, 'skills'),
            PATH: `${fakeBinDir}:${process.env.PATH}`,
          },
        },
      );

      // ralph-loop once propagates claude's non-zero exit
      assert.notEqual(result.status, 0, 'ralph-loop once should exit non-zero when claude fails');

      const entries = readAudit(auditLog);
      const events  = entries.map((e) => e.event);

      assert.ok(
        !events.includes('skill-review-start'),
        `skill-review-start must NOT appear after claude failure; got: ${JSON.stringify(events)}`,
      );
    });
  });
});
