/**
 * offline-degradation.test.js — verifies the contract in
 * .pb/design/shared-traceability-and-approval-protocol.md §7 (StarRod repo)
 * and doc/design-traceability-and-control-center.md §2.8:
 *
 *   "StarWatch unreachable ⇒ starwatch-reporter.mjs failures must never be
 *    able to break ralph-loop.mjs (which itself makes zero network calls)."
 *
 * tests/starwatch-reporter.test.js already proves `starwatch-reporter.mjs
 * sync` itself exits 0 against an unreachable URL. This file closes the
 * remaining gap (T01-02): proving the *mechanism* is process isolation, not
 * a shared try/catch — ralph-loop.mjs's own exit code, for both `once` and
 * `loop`, is determined solely by ticket execution outcome and is completely
 * unaffected by STARWATCH_URL being set to an unreachable address. ralph-
 * loop.mjs never spawns starwatch-reporter.mjs itself (confirmed by grep —
 * there is no reference to that file anywhere in ralph-loop.mjs); the two
 * are wired together only by a human/cron running them as separate
 * processes. This test exercises ralph-loop.mjs directly with
 * STARWATCH_URL set, without ever invoking starwatch-reporter.mjs, to prove
 * the env var alone has zero effect on ralph-loop.mjs's own behaviour.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const cli = join(root, 'bin', 'ralph-loop.mjs');

// Deliberately unreachable: port 1 requires privileges and nothing listens
// there, so any attempted connection fails fast rather than timing out slowly.
const UNREACHABLE_URL = 'http://127.0.0.1:1';

function makeWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), 'ralph-offline-'));
  const ticketsDir = join(dir, 'tickets');
  mkdirSync(ticketsDir, { recursive: true });
  return { dir, ticketsDir, auditLog: join(dir, 'audit.jsonl') };
}

function runCLI(args, ws, extraEnv = {}) {
  return spawnSync('node', [cli, ...args], {
    encoding: 'utf8',
    cwd: root,
    env: {
      ...process.env,
      RALPH_TICKETS_DIR: ws.ticketsDir,
      RALPH_AUDIT_LOG: ws.auditLog,
      STARWATCH_URL: UNREACHABLE_URL, // present but never dereferenced by ralph-loop.mjs
      ...extraEnv,
    },
  });
}

describe('ralph-loop.mjs never touches the network — STARWATCH_URL is a no-op for it', () => {
  it('status --json is identical whether STARWATCH_URL is set to an unreachable host or unset', () => {
    const ws = makeWorkspace();
    writeFileSync(join(ws.ticketsDir, '001-normal.md'), '---\nid: 001\nstatus: open\npriority: 10\n---\n# Normal\n');

    const withUrl = spawnSync('node', [cli, 'status', '--json'], {
      encoding: 'utf8',
      cwd: root,
      env: { ...process.env, RALPH_TICKETS_DIR: ws.ticketsDir, RALPH_AUDIT_LOG: ws.auditLog, STARWATCH_URL: UNREACHABLE_URL },
    });
    const withoutUrl = spawnSync('node', [cli, 'status', '--json'], {
      encoding: 'utf8',
      cwd: root,
      env: { ...process.env, RALPH_TICKETS_DIR: ws.ticketsDir, RALPH_AUDIT_LOG: ws.auditLog, STARWATCH_URL: undefined },
    });

    assert.equal(withUrl.status, 0, `stderr: ${withUrl.stderr}`);
    assert.equal(withoutUrl.status, 0, `stderr: ${withoutUrl.stderr}`);
    assert.equal(withUrl.stdout, withoutUrl.stdout, 'an unreachable STARWATCH_URL must not change ralph-loop.mjs output at all');

    rmSync(ws.dir, { recursive: true, force: true });
  });

  it('next-ticket --json is unaffected by an unreachable STARWATCH_URL', () => {
    const ws = makeWorkspace();
    writeFileSync(join(ws.ticketsDir, '001-normal.md'), '---\nid: 001\nstatus: open\npriority: 10\n---\n# Normal\n');

    const result = runCLI(['next-ticket', '--json'], ws);
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.found, true);
    assert.equal(parsed.id, '001');

    rmSync(ws.dir, { recursive: true, force: true });
  });

  it('once --dry-run exit code depends only on queue state, not on STARWATCH_URL reachability', () => {
    const ws = makeWorkspace();
    writeFileSync(join(ws.ticketsDir, '001-normal.md'), '---\nid: 001\nstatus: open\npriority: 10\n---\n# Normal\n');

    const result = runCLI(['once', '--dry-run'], ws);
    // exit 0 = a ticket was found and (dry-run) "executed"; this must hold
    // even though STARWATCH_URL points nowhere reachable — ralph-loop.mjs
    // never attempted to resolve or connect to it.
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.match(result.stdout, /001-normal\.md/);

    rmSync(ws.dir, { recursive: true, force: true });
  });

  it('an empty queue produces the exact same (dry-run) output whether STARWATCH_URL is set or not', () => {
    const ws = makeWorkspace(); // no tickets written at all

    const withUrl = runCLI(['once', '--dry-run'], ws);
    const withoutUrl = spawnSync('node', [cli, 'once', '--dry-run'], {
      encoding: 'utf8',
      cwd: root,
      env: { ...process.env, RALPH_TICKETS_DIR: ws.ticketsDir, RALPH_AUDIT_LOG: ws.auditLog, STARWATCH_URL: undefined },
    });

    assert.equal(withUrl.status, 0, `stderr: ${withUrl.stderr}`);
    assert.equal(withoutUrl.status, 0, `stderr: ${withoutUrl.stderr}`);
    // Only the traceId (randomly generated per run) may differ; strip it before comparing.
    const strip = (s) => s.replace(/traceId: \S+/, 'traceId: <redacted>');
    assert.equal(strip(withUrl.stdout), strip(withoutUrl.stdout), 'an unreachable STARWATCH_URL must not change ralph-loop.mjs behaviour on an empty queue either');
    assert.doesNotMatch(withUrl.stderr, /starwatch|STARWATCH/i, 'ralph-loop.mjs must never even mention StarWatch — it has zero awareness of it');

    rmSync(ws.dir, { recursive: true, force: true });
  });

  it('loop with maxRuns=1 completes normally against an unreachable STARWATCH_URL', () => {
    const ws = makeWorkspace();
    writeFileSync(join(ws.ticketsDir, '001-normal.md'), '---\nid: 001\nstatus: open\npriority: 10\n---\n# Normal\n');

    const result = runCLI(['loop', '--max-runs=1', '--dry-run'], ws);
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.match(result.stdout, /Ralph loop run 1\/1/);

    rmSync(ws.dir, { recursive: true, force: true });
  });

  it('ralph-loop.mjs never spawns/imports starwatch-reporter.mjs and makes zero fetch() calls of its own', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(join(root, 'bin', 'ralph-loop.mjs'), 'utf8');
    // The doc comment at the approval-gate section legitimately *mentions*
    // starwatch-reporter.mjs by name (explaining who writes the cache file
    // this module reads) — that's fine. What must never appear is an actual
    // reference to invoke/import/require it as a module or child process.
    assert.doesNotMatch(
      source,
      /(spawnSync|spawn|import|require)\([^)]*starwatch-reporter/,
      'ralph-loop.mjs must never spawn or import starwatch-reporter.mjs directly (mentioning it in a comment is fine)',
    );
    assert.doesNotMatch(source, /\bfetch\s*\(/, 'ralph-loop.mjs must make zero network calls of its own');
  });
});
