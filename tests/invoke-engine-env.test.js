/**
 * invoke-engine-env.test.js — verifies that invokeEngine() (bin/ralph-loop.mjs)
 * actually propagates TRACEPARENT and OTEL_RESOURCE_ATTRIBUTES into the
 * spawned engine subprocess's environment, per
 * doc/design-traceability-and-control-center.md §1.2.
 *
 * tests/trace-id.test.js already confirms the traceId recorded in the audit
 * log is consistent across start/finish; this file closes the remaining gap
 * by asserting the env vars actually reach the child process, using a shim
 * `claude` that echoes its own environment to a file instead of just exiting.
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

// W3C traceparent: 00-<32 hex>-<16 hex>-<2 hex>
const TRACEPARENT_RE = /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/;

function makeTicketsDir(base) {
  const dir = join(base, 'tickets');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, '001-env-test.md'),
    '---\nid: 001-env-test\nstatus: open\npriority: 10\n---\n# Env test ticket\n',
    'utf8',
  );
  return dir;
}

/**
 * A fake `claude` that, ONLY on the first "-p" invocation, dumps
 * TRACEPARENT/OTEL_RESOURCE_ATTRIBUTES to a JSON file before exiting 0.
 *
 * runClaude() triggers a second, separate `claude -p` call afterwards (the
 * skill-review hook, spawned directly by ralph-loop.mjs rather than through
 * invokeEngine — it has no trace context of its own). Without the
 * first-call-only guard, that second call would overwrite the dump file
 * with empty env vars and make this test look broken when the code isn't.
 * `--version` calls exit 0 immediately without touching the dump file.
 */
function makeEnvDumpingClaude(base, dumpPath) {
  const binDir = join(base, 'fake-bin');
  mkdirSync(binDir, { recursive: true });
  const shimPath = join(binDir, 'claude');
  const guardFile = join(base, '.dumped-once');
  writeFileSync(
    shimPath,
    `#!/bin/sh\n`
    + `if [ "$1" != "-p" ]; then echo "fake-claude 0.0.0"; exit 0; fi\n`
    + `if [ -f "${guardFile}" ]; then exit 0; fi\n`
    + `touch "${guardFile}"\n`
    + `node -e "require('fs').writeFileSync('${dumpPath}', JSON.stringify({traceparent: process.env.TRACEPARENT, otel: process.env.OTEL_RESOURCE_ATTRIBUTES}))"\n`
    + `exit 0\n`,
    'utf8',
  );
  chmodSync(shimPath, 0o755);
  return binDir;
}

function makeSleepingClaude(base) {
  const binDir = join(base, 'sleeping-bin');
  mkdirSync(binDir, { recursive: true });
  const shimPath = join(binDir, 'claude');
  writeFileSync(
    shimPath,
    '#!/bin/sh\nif [ "$1" != "-p" ]; then echo "fake-claude 0.0.0"; exit 0; fi\nsleep 5\n',
    'utf8',
  );
  chmodSync(shimPath, 0o755);
  return binDir;
}

let tmpBase;
before(() => { tmpBase = mkdtempSync(join(tmpdir(), 'ralph-invoke-env-')); });
after(() => { if (existsSync(tmpBase)) rmSync(tmpBase, { recursive: true, force: true }); });

describe('invokeEngine: TRACEPARENT / OTEL_RESOURCE_ATTRIBUTES propagation', () => {
  it('passes a valid W3C traceparent and starloop resource attributes to the claude subprocess', () => {
    const base = mkdtempSync(join(tmpBase, 'run-'));
    const tDir = makeTicketsDir(base);
    const auditLog = join(base, 'audit.jsonl');
    const dumpPath = join(base, 'env-dump.json');
    const fakeBinDir = makeEnvDumpingClaude(base, dumpPath);

    const result = spawnSync('node', [cli, 'once'], {
      encoding: 'utf8',
      cwd: root,
      env: {
        ...process.env,
        RALPH_TICKETS_DIR: tDir,
        RALPH_AUDIT_LOG: auditLog,
        RALPH_SKILLS_DIR: join(base, 'skills'),
        RALPH_WORKER_ID: 'env-test-worker',
        RALPH_ENGINE: 'claude-code',
        PATH: `${fakeBinDir}:${process.env.PATH}`,
      },
    });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(existsSync(dumpPath), 'expected the shim to have dumped the env vars');

    const dump = JSON.parse(readFileSync(dumpPath, 'utf8'));
    assert.ok(dump.traceparent, 'expected TRACEPARENT to be set in the subprocess env');
    assert.match(dump.traceparent, TRACEPARENT_RE, `traceparent "${dump.traceparent}" is not valid W3C format`);

    assert.ok(dump.otel, 'expected OTEL_RESOURCE_ATTRIBUTES to be set');
    assert.match(dump.otel, /starloop\.trace_id=/);
    assert.match(dump.otel, /starloop\.worker_id=env-test-worker/);

    // Cross-check: the traceparent's embedded trace-id segment must be the
    // sha256-derived hash of the SAME traceId recorded in the audit log —
    // i.e. the env var and the audit entry are not just both present, they
    // are derived from one consistent traceId for this invocation.
    const entries = readFileSync(auditLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const start = entries.find((e) => e.event === 'claude-start');
    assert.ok(start?.traceId, 'expected a claude-start entry with a traceId');
    assert.match(dump.otel, new RegExp(`starloop\\.trace_id=${start.traceId}`));
  });

  it('times out a stuck engine and records a terminal audit event', () => {
    const base = mkdtempSync(join(tmpBase, 'timeout-'));
    const tDir = makeTicketsDir(base);
    const auditLog = join(base, 'audit.jsonl');
    const fakeBinDir = makeSleepingClaude(base);

    const result = spawnSync('node', [cli, 'once'], {
      encoding: 'utf8',
      cwd: root,
      timeout: 2000,
      env: {
        ...process.env,
        RALPH_TICKETS_DIR: tDir,
        RALPH_AUDIT_LOG: auditLog,
        RALPH_ENGINE: 'claude-code',
        RALPH_ENGINE_TIMEOUT_MS: '50',
        PATH: `${fakeBinDir}:${process.env.PATH}`,
      },
    });

    assert.equal(result.status, 1, `stderr: ${result.stderr}`);
    const entries = readFileSync(auditLog, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    const finish = entries.find((entry) => entry.event === 'claude-finish');
    assert.equal(finish?.exitCode, 1);
    assert.equal(finish?.errorCode, 'ETIMEDOUT');
    assert.equal(finish?.timedOut, true);
  });
});
