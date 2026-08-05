/**
 * starwatch-reporter.test.js — tests for bin/starwatch-reporter.mjs.
 *
 * Coverage:
 *   1. Without STARWATCH_URL, register/sync are silent no-ops (exit 0).
 *   2. sync --dry-run makes no network calls and exits 0 even with a
 *      configured (and unreachable) URL.
 *   3. Full happy path against a REAL starwatch-server child process:
 *      register → sync submits a requiresApproval ticket → server approves
 *      it → next sync writes the decision into the local approvals cache
 *      → ralph-loop's next-ticket gate reflects it.
 *   4. sync against an unreachable URL is non-fatal (exits 0, no crash).
 *
 * Tests that need a live StarWatch server spawn the real
 * StarWatch/server/bin/starwatch-server.mjs as a child process. If that repo
 * isn't checked out as a sibling directory (../StarWatch relative to this
 * repo), those tests are skipped rather than failed — this repo (StarLoop)
 * must be testable standalone.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { readTicketContentForApproval } from '../bin/starwatch-reporter.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const reporterBin = join(root, 'bin', 'starwatch-reporter.mjs');
const ralphLoopBin = join(root, 'bin', 'ralph-loop.mjs');
const starwatchServerBin = resolve(root, '..', 'StarWatch', 'server', 'bin', 'starwatch-server.mjs');
const starwatchAvailable = existsSync(starwatchServerBin);

function runReporter(args, env) {
  return spawnSync('node', [reporterBin, ...args], { encoding: 'utf8', cwd: root, env: { ...process.env, ...env } });
}

function runRalphLoop(args, env) {
  return spawnSync('node', [ralphLoopBin, ...args], { encoding: 'utf8', cwd: root, env: { ...process.env, ...env } });
}

function makeWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), 'starwatch-reporter-'));
  const ticketsDir = join(dir, 'tickets');
  mkdirSync(ticketsDir, { recursive: true });
  return {
    dir,
    ticketsDir,
    stateDir: join(dir, '.starwatch'),
    approvalsCache: join(dir, '.starwatch', 'approvals-cache.json'),
    auditLog: join(dir, 'audit.jsonl'),
  };
}

// ── readTicketContentForApproval unit tests (T02-01) ─────────────────────────
// This must never throw and must degrade gracefully on malformed input —
// a thinner approval payload is fine, a broken sync is not.

describe('readTicketContentForApproval', () => {
  let ws;

  before(() => { ws = makeWorkspace(); });
  after(() => { rmSync(ws.dir, { recursive: true, force: true }); });

  it('extracts the title and Requirements body from a well-formed ticket', () => {
    const path = join(ws.ticketsDir, 'ok.md');
    writeFileSync(
      path,
      '---\nid: ok\nstatus: open\npriority: 10\n---\n# 部署到生产环境\n\n## Requirements\n\n第一步。\n第二步。\n\n## Completion Evidence\n\nnpm test 通过。\n',
    );
    const result = readTicketContentForApproval(path);
    assert.equal(result.ticketTitle, '部署到生产环境');
    assert.equal(result.ticketBody, '第一步。\n第二步。');
  });

  it('supports the Chinese "## 需求" heading as well as "## Requirements"', () => {
    const path = join(ws.ticketsDir, 'zh-heading.md');
    writeFileSync(
      path,
      '---\nid: zh\nstatus: open\npriority: 10\n---\n# 中文标题\n\n## 需求\n\n中文正文内容。\n\n## 完成证据\n\n验收条件。\n',
    );
    const result = readTicketContentForApproval(path);
    assert.equal(result.ticketTitle, '中文标题');
    assert.equal(result.ticketBody, '中文正文内容。');
  });

  it('omits ticketTitle when there is no "# Title" heading', () => {
    const path = join(ws.ticketsDir, 'no-title.md');
    writeFileSync(path, '---\nid: no-title\nstatus: open\npriority: 10\n---\n## Requirements\n\nSome text.\n');
    const result = readTicketContentForApproval(path);
    assert.equal(result.ticketTitle, undefined);
    assert.equal(result.ticketBody, 'Some text.');
  });

  it('omits ticketBody when there is no Requirements section', () => {
    const path = join(ws.ticketsDir, 'no-requirements.md');
    writeFileSync(path, '---\nid: no-req\nstatus: open\npriority: 10\n---\n# Just a title\n\nSome free text, no section headers.\n');
    const result = readTicketContentForApproval(path);
    assert.equal(result.ticketTitle, 'Just a title');
    assert.equal(result.ticketBody, undefined);
  });

  it('returns an empty object without throwing when the file does not exist', () => {
    const result = readTicketContentForApproval(join(ws.ticketsDir, 'missing.md'));
    assert.deepEqual(result, {});
  });
});

describe('starwatch-reporter: no STARWATCH_URL configured', () => {
  it('register is a silent no-op that exits 0', () => {
    const ws = makeWorkspace();
    const result = runReporter(['register'], { STARWATCH_STATE_DIR: ws.stateDir });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.match(result.stdout, /not configured/);
    assert.equal(existsSync(join(ws.stateDir, 'state.json')), false, 'no state file should be written');
    rmSync(ws.dir, { recursive: true, force: true });
  });

  it('sync is a silent no-op that exits 0', () => {
    const ws = makeWorkspace();
    const result = runReporter(['sync'], { STARWATCH_STATE_DIR: ws.stateDir, RALPH_TICKETS_DIR: ws.ticketsDir });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.match(result.stdout, /not configured/);
    rmSync(ws.dir, { recursive: true, force: true });
  });
});

describe('starwatch-reporter: sync --dry-run', () => {
  it('makes no network calls (unreachable URL still exits 0, prints dry-run plan)', () => {
    const ws = makeWorkspace();
    writeFileSync(
      join(ws.ticketsDir, '001-gated.md'),
      '---\nid: 001-gated\nstatus: open\npriority: 10\nrequiresApproval: true\n---\n# Gated\n',
    );
    // First register against a real-looking but bogus state so sync has a token to use.
    mkdirSync(ws.stateDir, { recursive: true });
    writeFileSync(join(ws.stateDir, 'state.json'), JSON.stringify({
      workerId: 'w1', token: 'fake-token', lastAuditOffset: 0, submittedApprovals: {},
    }));

    const result = runReporter(['sync', '--dry-run'], {
      STARWATCH_URL: 'http://127.0.0.1:1', // deliberately unreachable
      STARWATCH_STATE_DIR: ws.stateDir,
      RALPH_TICKETS_DIR: ws.ticketsDir,
      RALPH_AUDIT_LOG: ws.auditLog,
    });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.match(result.stdout, /dry-run/);
    assert.match(result.stdout, /001-gated/, `expected the gated ticket to be listed; stdout: ${result.stdout}`);
    rmSync(ws.dir, { recursive: true, force: true });
  });

  it('--json emits a single-line JSON object with schemaVersion and the gated ticket id', () => {
    const ws = makeWorkspace();
    writeFileSync(
      join(ws.ticketsDir, '001-gated.md'),
      '---\nid: 001-gated\nstatus: open\npriority: 10\nrequiresApproval: true\n---\n# Gated\n',
    );
    mkdirSync(ws.stateDir, { recursive: true });
    writeFileSync(join(ws.stateDir, 'state.json'), JSON.stringify({
      workerId: 'w1', token: 'fake-token', lastAuditOffset: 0, submittedApprovals: {},
    }));

    const result = runReporter(['sync', '--dry-run', '--json'], {
      STARWATCH_URL: 'http://127.0.0.1:1',
      STARWATCH_STATE_DIR: ws.stateDir,
      RALPH_TICKETS_DIR: ws.ticketsDir,
      RALPH_AUDIT_LOG: ws.auditLog,
    });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const lines = result.stdout.trim().split('\n');
    assert.equal(lines.length, 1, '--json output must be a single line');
    const parsed = JSON.parse(lines[0]);
    assert.equal(parsed.schemaVersion, '1');
    assert.equal(parsed.dryRun, true);
    assert.ok(parsed.newApprovalRequests.includes('001-gated'));
    rmSync(ws.dir, { recursive: true, force: true });
  });
});

describe('starwatch-reporter: sync against an unreachable server (non-dry-run)', () => {
  it('logs a warning and exits 0 without crashing', () => {
    const ws = makeWorkspace();
    mkdirSync(ws.stateDir, { recursive: true });
    writeFileSync(join(ws.stateDir, 'state.json'), JSON.stringify({
      workerId: 'w1', token: 'fake-token', lastAuditOffset: 0, submittedApprovals: {},
    }));

    const result = runReporter(['sync'], {
      STARWATCH_URL: 'http://127.0.0.1:1',
      STARWATCH_STATE_DIR: ws.stateDir,
      RALPH_TICKETS_DIR: ws.ticketsDir,
      RALPH_AUDIT_LOG: ws.auditLog,
    });
    assert.equal(result.status, 0, `expected non-fatal exit 0, got ${result.status}. stderr: ${result.stderr}`);
    assert.match(result.stderr, /sync failed \(non-fatal\)/);
    rmSync(ws.dir, { recursive: true, force: true });
  });
});

// ── Full happy path against a real StarWatch server ────────────────────────────

describe('starwatch-reporter: full happy path against a live StarWatch server', { skip: !starwatchAvailable }, () => {
  let serverProc;
  let serverDataDir;
  let baseUrl;
  let ws;

  before(async () => {
    serverDataDir = mkdtempSync(join(tmpdir(), 'starwatch-srv-'));
    const port = 4310 + Math.floor(Math.random() * 50);
    baseUrl = `http://127.0.0.1:${port}`;
    serverProc = spawn('node', [starwatchServerBin, `--port=${port}`, `--data-dir=${serverDataDir}`], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      try {
        await fetch(`${baseUrl}/console`);
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 50));
      }
    }

    ws = makeWorkspace();
    writeFileSync(
      join(ws.ticketsDir, '001-deploy-prod.md'),
      '---\nid: 001-deploy-prod\nstatus: open\npriority: 50\nrequiresApproval: true\n---\n# Deploy to prod\n\n## Requirements\n\n把 v2.3.0 部署到生产环境，需要人工确认后才能执行。\n\n## Completion Evidence\n\nThis ticket is complete only if deployment succeeds.\n',
    );
    writeFileSync(
      join(ws.ticketsDir, '002-normal.md'),
      '---\nid: 002-normal\nstatus: open\npriority: 5\n---\n# Normal task\n',
    );
  });

  after(() => {
    serverProc.kill();
    rmSync(serverDataDir, { recursive: true, force: true });
    rmSync(ws.dir, { recursive: true, force: true });
  });

  const env = () => ({
    STARWATCH_URL: baseUrl,
    STARWATCH_STATE_DIR: ws.stateDir,
    STARWATCH_WORKER_ID: 'test-worker',
    RALPH_TICKETS_DIR: ws.ticketsDir,
    RALPH_AUDIT_LOG: ws.auditLog,
    STARWATCH_APPROVALS_CACHE: ws.approvalsCache,
  });

  it('next-ticket initially skips the gated ticket (no cache yet)', () => {
    const result = runRalphLoop(['next-ticket', '--json'], env());
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.id, '002-normal', `expected the ungated ticket, got ${parsed.id}`);
  });

  it('register succeeds against the live server', () => {
    const result = runReporter(['register'], env());
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.match(result.stdout, /registered as "test-worker"/);
    assert.ok(existsSync(join(ws.stateDir, 'state.json')));
  });

  it('sync submits an approval request for the gated ticket', () => {
    const result = runReporter(['sync'], env());
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.match(result.stdout, /submitted approval request for 001-deploy-prod/);
    const state = JSON.parse(readFileSync(join(ws.stateDir, 'state.json'), 'utf8'));
    assert.ok(state.submittedApprovals['001-deploy-prod'], 'expected an approvalId to be recorded');
  });

  it('the submitted approval payload carries the ticket title and Requirements body (T02-01)', async () => {
    const state = JSON.parse(readFileSync(join(ws.stateDir, 'state.json'), 'utf8'));
    const approvalId = state.submittedApprovals['001-deploy-prod'];
    const res = await fetch(`${baseUrl}/api/v1/approvals/${approvalId}`);
    assert.equal(res.status, 200);
    const record = await res.json();
    assert.equal(record.payload.ticketTitle, 'Deploy to prod');
    assert.match(record.payload.ticketBody, /把 v2\.3\.0 部署到生产环境/);
    assert.doesNotMatch(record.payload.ticketBody, /Completion Evidence/, 'body must not include the Completion Evidence section');
  });

  it('after approving via the server, the next sync writes the decision into the local cache', async () => {
    const state = JSON.parse(readFileSync(join(ws.stateDir, 'state.json'), 'utf8'));
    const approvalId = state.submittedApprovals['001-deploy-prod'];

    const decideRes = await fetch(`${baseUrl}/approvals/${approvalId}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'decision=approved',
    });
    assert.equal(decideRes.status, 200);

    const syncResult = runReporter(['sync'], env());
    assert.equal(syncResult.status, 0, `stderr: ${syncResult.stderr}`);
    assert.match(syncResult.stdout, /001-deploy-prod decision: approved/);

    const cache = JSON.parse(readFileSync(ws.approvalsCache, 'utf8'));
    assert.equal(cache['001-deploy-prod'].status, 'approved');
  });

  it('next-ticket now returns the gated ticket (highest priority, now approved)', () => {
    const result = runRalphLoop(['next-ticket', '--json'], env());
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.id, '001-deploy-prod', `expected the now-approved gated ticket, got ${parsed.id}`);
  });
});

// ── Denied decision path (T01-01: denied needs a visible terminal signal) ──────

describe('starwatch-reporter: a denied decision stays gated but becomes visible', { skip: !starwatchAvailable }, () => {
  let serverProc;
  let serverDataDir;
  let baseUrl;
  let ws;

  before(async () => {
    serverDataDir = mkdtempSync(join(tmpdir(), 'starwatch-srv-denied-'));
    const port = 4370 + Math.floor(Math.random() * 50);
    baseUrl = `http://127.0.0.1:${port}`;
    serverProc = spawn('node', [starwatchServerBin, `--port=${port}`, `--data-dir=${serverDataDir}`], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      try {
        await fetch(`${baseUrl}/console`);
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 50));
      }
    }

    ws = makeWorkspace();
    writeFileSync(
      join(ws.ticketsDir, '003-risky.md'),
      '---\nid: 003-risky\nstatus: open\npriority: 50\nrequiresApproval: true\n---\n# Risky change\n',
    );
  });

  after(() => {
    serverProc.kill();
    rmSync(serverDataDir, { recursive: true, force: true });
    rmSync(ws.dir, { recursive: true, force: true });
  });

  const env = () => ({
    STARWATCH_URL: baseUrl,
    STARWATCH_STATE_DIR: ws.stateDir,
    STARWATCH_WORKER_ID: 'test-worker-denied',
    RALPH_TICKETS_DIR: ws.ticketsDir,
    RALPH_AUDIT_LOG: ws.auditLog,
    STARWATCH_APPROVALS_CACHE: ws.approvalsCache,
  });

  it('register + sync submits the approval request', () => {
    assert.equal(runReporter(['register'], env()).status, 0);
    const result = runReporter(['sync'], env());
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.match(result.stdout, /submitted approval request for 003-risky/);
  });

  it('after denying via the server, sync writes "denied" into the cache and appends an approval-denied audit entry', () => {
    const state = JSON.parse(readFileSync(join(ws.stateDir, 'state.json'), 'utf8'));
    const approvalId = state.submittedApprovals['003-risky'];

    const decideRes = spawnSync('curl', [
      '-s', '-o', '/dev/null', '-w', '%{http_code}',
      '-X', 'POST', `${baseUrl}/approvals/${approvalId}/decide`,
      '-H', 'Content-Type: application/x-www-form-urlencoded',
      '-d', 'decision=denied',
    ]);
    assert.equal(decideRes.stdout.toString(), '200');

    const syncResult = runReporter(['sync'], env());
    assert.equal(syncResult.status, 0, `stderr: ${syncResult.stderr}`);
    assert.match(syncResult.stdout, /003-risky decision: denied/);

    const cache = JSON.parse(readFileSync(ws.approvalsCache, 'utf8'));
    assert.equal(cache['003-risky'].status, 'denied');

    const auditLines = readFileSync(ws.auditLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const deniedEntry = auditLines.find((e) => e.event === 'approval-denied' && e.ticketId === '003-risky');
    assert.ok(deniedEntry, `expected an approval-denied audit entry; got events: ${auditLines.map((e) => e.event)}`);
    assert.equal(deniedEntry.approvalId, approvalId);
  });

  it('the ticket stays gated (not silently rescheduled) and is now visible via status --json deniedCount', () => {
    const nextResult = runRalphLoop(['next-ticket', '--json'], env());
    const nextParsed = JSON.parse(nextResult.stdout);
    assert.equal(nextParsed.found, false, 'no other ticket exists in this workspace, and 003-risky must stay gated');

    const statusResult = runRalphLoop(['status', '--json'], env());
    const statusParsed = JSON.parse(statusResult.stdout);
    assert.equal(statusParsed.awaitingApprovalCount, 1);
    assert.equal(statusParsed.deniedCount, 1, 'the denial must be visible as its own count, not merged into "still pending"');
  });
});
