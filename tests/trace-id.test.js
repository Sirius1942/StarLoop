/**
 * trace-id.test.js — verify the traceId / engine adapter added per
 * doc/design-traceability-and-control-center.md Part 1.
 *
 * Coverage:
 *   1. dry-run audit entry carries a traceId (ULID format) and engine field.
 *   2. claude-start / claude-finish share the SAME traceId for one `once` run.
 *   3. Two separate `once` runs produce DIFFERENT traceIds.
 *   4. thinking-start / thinking-finish share the same traceId.
 *   5. workerId is recorded and honours RALPH_WORKER_ID override.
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
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root      = join(__dirname, '..');
const cli       = join(root, 'bin', 'ralph-loop.mjs');

// ULID: 26 chars, Crockford base32 alphabet (no I, L, O, U).
const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeTicketsDir(base, name = '001-trace-test') {
  const dir = join(base, 'tickets');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `${name}.md`),
    `---\nid: ${name}\nstatus: open\npriority: 10\n---\n# Trace test ticket\n`,
    'utf8',
  );
  return dir;
}

// `--version` always succeeds regardless of exitCode — otherwise a non-zero
// exitCode shim makes isEngineAvailable('claude-code') report unavailable,
// and ralph-loop.mjs falls through to a REAL installed engine (codex/codebuddy)
// against this test's temp ticket. See tests/skill-review-hook.test.js for the
// same fix applied after this was caught in practice.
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

function readAudit(logPath) {
  if (!existsSync(logPath)) return [];
  return readFileSync(logPath, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => { try { return JSON.parse(line); } catch { return null; } })
    .filter(Boolean);
}

function runOnce(base, tDir, auditLog, extraEnv = {}) {
  const fakeBinDir = makeFakeClaude(base, { exitCode: 0 });
  return spawnSync('node', [cli, 'once'], {
    encoding: 'utf8',
    cwd: root,
    env: {
      ...process.env,
      RALPH_TICKETS_DIR: tDir,
      RALPH_AUDIT_LOG: auditLog,
      RALPH_SKILLS_DIR: join(base, 'skills'),
      PATH: `${fakeBinDir}:${process.env.PATH}`,
      ...extraEnv,
    },
  });
}

let tmpBase;
before(() => { tmpBase = mkdtempSync(join(tmpdir(), 'ralph-trace-')); });
after(() => { if (existsSync(tmpBase)) rmSync(tmpBase, { recursive: true, force: true }); });

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('trace-id: dry-run', () => {
  it('dry-run audit entry has a valid ULID traceId and engine field', () => {
    const base = mkdtempSync(join(tmpBase, 'dry-'));
    const tDir = makeTicketsDir(base);
    const auditLog = join(base, 'audit.jsonl');

    const result = spawnSync('node', [cli, 'once', '--dry-run'], {
      encoding: 'utf8',
      cwd: root,
      env: { ...process.env, RALPH_TICKETS_DIR: tDir, RALPH_AUDIT_LOG: auditLog },
    });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);

    const entries = readAudit(auditLog);
    const dryRunEntry = entries.find((e) => e.event === 'dry-run');
    assert.ok(dryRunEntry, 'expected a dry-run audit entry');
    assert.ok(ULID_RE.test(dryRunEntry.traceId), `traceId "${dryRunEntry.traceId}" is not a valid ULID`);
    assert.equal(dryRunEntry.schemaVersion, '1');
    assert.equal(dryRunEntry.engine, 'claude-code');
    assert.ok(dryRunEntry.workerId, 'expected workerId to be set');
  });
});

describe('trace-id: claude-start / claude-finish share traceId', () => {
  it('start and finish entries for the same run carry the same traceId', () => {
    const base = mkdtempSync(join(tmpBase, 'pair-'));
    const tDir = makeTicketsDir(base);
    const auditLog = join(base, 'audit.jsonl');

    const result = runOnce(base, tDir, auditLog);
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);

    const entries = readAudit(auditLog);
    const start = entries.find((e) => e.event === 'claude-start');
    const finish = entries.find((e) => e.event === 'claude-finish');
    assert.ok(start, 'expected claude-start entry');
    assert.ok(finish, 'expected claude-finish entry');
    assert.ok(ULID_RE.test(start.traceId), `start.traceId "${start.traceId}" is not a valid ULID`);
    assert.equal(start.traceId, finish.traceId, 'start and finish traceId must match');
    assert.equal(start.engine, 'claude-code');
    assert.equal(finish.engine, 'claude-code');
  });

  it('two separate once runs produce different traceIds', () => {
    const base = mkdtempSync(join(tmpBase, 'distinct-'));
    const tDir = makeTicketsDir(base);
    const auditLog = join(base, 'audit.jsonl');

    // First ticket gets marked done by nothing (fake claude does nothing to
    // the file), so we give each run its own ticket dir to guarantee a
    // ticket is picked both times regardless of status mutation.
    const r1 = runOnce(base, tDir, auditLog);
    assert.equal(r1.status, 0, `stderr: ${r1.stderr}`);
    const r2 = runOnce(base, tDir, auditLog);
    assert.equal(r2.status, 0, `stderr: ${r2.stderr}`);

    const starts = readAudit(auditLog).filter((e) => e.event === 'claude-start');
    assert.equal(starts.length, 2, `expected 2 claude-start entries, got ${starts.length}`);
    assert.notEqual(starts[0].traceId, starts[1].traceId, 'traceIds across runs must differ');
  });
});

describe('trace-id: workerId override', () => {
  it('RALPH_WORKER_ID overrides the default hostname-based workerId', () => {
    const base = mkdtempSync(join(tmpBase, 'worker-'));
    const tDir = makeTicketsDir(base);
    const auditLog = join(base, 'audit.jsonl');

    const result = runOnce(base, tDir, auditLog, { RALPH_WORKER_ID: 'test-machine-42' });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);

    const entries = readAudit(auditLog);
    const start = entries.find((e) => e.event === 'claude-start');
    assert.ok(start, 'expected claude-start entry');
    assert.equal(start.workerId, 'test-machine-42');
  });
});

describe('trace-id: thinking wheel', () => {
  it('thinking-start and thinking-finish share the same traceId', () => {
    const base = mkdtempSync(join(tmpBase, 'think-'));
    // Empty tickets dir → runClaude still calls claude (with a "no ticket"
    // prompt) and returns ITS exit code. To exercise --auto-think we need
    // that first call to exit 1 (simulating "nothing to do"), then the
    // thinking-wheel's own claude -p call must exit 0 to succeed. A plain
    // fixed-exit-code shim can't tell these two calls apart, so use a
    // call-counter shim: first invocation exits 1, every later one exits 0.
    const tDir = join(base, 'tickets');
    mkdirSync(tDir, { recursive: true });
    const auditLog = join(base, 'audit.jsonl');
    const fakeBinDir = join(base, 'fake-bin');
    mkdirSync(fakeBinDir, { recursive: true });
    const counterFile = join(base, 'call-count');
    writeFileSync(counterFile, '0', 'utf8');
    const shimPath = join(fakeBinDir, 'claude');
    // --version calls (used for the audit log's claudeVersion field) must
    // NOT count towards the "-p" invocation counter below, or the counting
    // gets shifted by one and the exit-code simulation breaks.
    writeFileSync(
      shimPath,
      `#!/bin/sh\n`
      + `if [ "$1" != "-p" ]; then echo "fake-claude 0.0.0"; exit 0; fi\n`
      + `COUNT_FILE="${counterFile}"\n`
      + `N=$(cat "$COUNT_FILE")\n`
      + `N=$((N + 1))\n`
      + `echo "$N" > "$COUNT_FILE"\n`
      + `if [ "$N" -eq 1 ]; then exit 1; else exit 0; fi\n`,
      'utf8',
    );
    chmodSync(shimPath, 0o755);

    const result = spawnSync(
      'node',
      [cli, 'loop', '--max-runs=1', '--auto-think', '--sleep=0'],
      {
        encoding: 'utf8',
        cwd: root,
        env: {
          ...process.env,
          RALPH_TICKETS_DIR: tDir,
          RALPH_AUDIT_LOG: auditLog,
          RALPH_SKILLS_DIR: join(base, 'skills'),
          PATH: `${fakeBinDir}:${process.env.PATH}`,
        },
      },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);

    const entries = readAudit(auditLog);
    const tStart = entries.find((e) => e.event === 'thinking-start');
    const tFinish = entries.find((e) => e.event === 'thinking-finish');
    assert.ok(tStart, 'expected thinking-start entry');
    assert.ok(tFinish, 'expected thinking-finish entry');
    assert.ok(ULID_RE.test(tStart.traceId), `traceId "${tStart.traceId}" is not a valid ULID`);
    assert.equal(tStart.traceId, tFinish.traceId, 'thinking start/finish traceId must match');
    assert.equal(tStart.engine, 'claude-code');
  });
});
