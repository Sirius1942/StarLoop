/**
 * ticket-approval-gate.test.js — tests for the `requiresApproval` scheduling
 * gate added per doc/design-traceability-and-control-center.md §2.6 (Plan A).
 *
 * Coverage:
 *   1. requiresApproval:true ticket with no cache entry → awaitingApproval,
 *      skipped by next-ticket, skipped by status --json's blockedCount is
 *      unaffected but awaitingApprovalCount reflects it.
 *   2. requiresApproval:true ticket with a matching cache entry
 *      { status: "approved" } → no longer awaiting, scheduled normally.
 *   3. requiresApproval:true ticket with a cache entry of any other status
 *      (e.g. "pending", "denied") → still awaiting.
 *   4. A ticket WITHOUT requiresApproval is unaffected by the presence of
 *      an (irrelevant) cache file.
 *   5. graph node exposes requiresApproval/awaitingApproval fields.
 *   6. Missing cache file entirely → fail-closed (still awaiting), no crash.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root      = join(__dirname, '..');
const cli       = join(root, 'bin', 'ralph-loop.mjs');

function ticket(id, { priority = 10, requiresApproval = false } = {}) {
  const raLine = requiresApproval ? 'requiresApproval: true\n' : '';
  return `---\nid: ${id}\nstatus: open\npriority: ${priority}\n${raLine}---\n\n# Ticket ${id}\n`;
}

function runCLI(args, ticketsDir, extraEnv = {}) {
  return spawnSync('node', [cli, ...args], {
    encoding: 'utf8',
    cwd: root,
    env: { ...process.env, RALPH_TICKETS_DIR: ticketsDir, ...extraEnv },
  });
}

function withCache(cacheDir, cacheObj) {
  mkdirSync(cacheDir, { recursive: true });
  const path = join(cacheDir, 'approvals-cache.json');
  writeFileSync(path, JSON.stringify(cacheObj), 'utf8');
  return path;
}

describe('approval gate: no cache file (fail-closed)', () => {
  it('requiresApproval ticket is skipped by next-ticket when no cache exists', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ralph-approval-'));
    writeFileSync(join(dir, '001-needs-approval.md'), ticket('001', { priority: 50, requiresApproval: true }));
    writeFileSync(join(dir, '002-normal.md'), ticket('002', { priority: 5 }));

    const cacheDir = mkdtempSync(join(tmpdir(), 'ralph-cache-'));
    const missingCachePath = join(cacheDir, 'does-not-exist.json');

    const result = runCLI(['next-ticket', '--json'], dir, { STARWATCH_APPROVALS_CACHE: missingCachePath });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    // 001 has higher priority but requires approval and has no cache entry at
    // all → skipped; 002 (lower priority, no gate) must be returned instead.
    assert.equal(parsed.found, true);
    assert.equal(parsed.id, '002', `expected 002 (001 is gated with no cache), got ${parsed.id}`);

    rmSync(dir, { recursive: true, force: true });
    rmSync(cacheDir, { recursive: true, force: true });
  });
});

describe('approval gate: cache says approved', () => {
  it('requiresApproval ticket becomes schedulable once cache marks it approved', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ralph-approval-'));
    writeFileSync(join(dir, '001-needs-approval.md'), ticket('001', { priority: 50, requiresApproval: true }));

    const cacheDir = mkdtempSync(join(tmpdir(), 'ralph-cache-'));
    const cachePath = withCache(cacheDir, { '001': { status: 'approved' } });

    const result = runCLI(['next-ticket', '--json'], dir, { STARWATCH_APPROVALS_CACHE: cachePath });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.found, true, 'expected the approved ticket to be schedulable');
    assert.equal(parsed.id, '001');

    rmSync(dir, { recursive: true, force: true });
    rmSync(cacheDir, { recursive: true, force: true });
  });

  it('cache entry with a non-"approved" status (e.g. denied) keeps the ticket gated', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ralph-approval-'));
    writeFileSync(join(dir, '001-needs-approval.md'), ticket('001', { priority: 50, requiresApproval: true }));
    writeFileSync(join(dir, '002-normal.md'), ticket('002', { priority: 5 }));

    const cacheDir = mkdtempSync(join(tmpdir(), 'ralph-cache-'));
    const cachePath = withCache(cacheDir, { '001': { status: 'denied' } });

    const result = runCLI(['next-ticket', '--json'], dir, { STARWATCH_APPROVALS_CACHE: cachePath });
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.id, '002', `expected 002 (001 is denied, still gated), got ${parsed.id}`);

    rmSync(dir, { recursive: true, force: true });
    rmSync(cacheDir, { recursive: true, force: true });
  });
});

describe('approval gate: denied has a distinct, visible terminal signal', () => {
  it('status --json deniedCount counts denied tickets, distinct from a merely-pending one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ralph-approval-'));
    writeFileSync(join(dir, '001-denied.md'), ticket('001', { priority: 50, requiresApproval: true }));
    writeFileSync(join(dir, '002-pending.md'), ticket('002', { priority: 40, requiresApproval: true }));
    writeFileSync(join(dir, '003-normal.md'), ticket('003', { priority: 5 }));

    const cacheDir = mkdtempSync(join(tmpdir(), 'ralph-cache-'));
    // 001 → denied (terminal negative); 002 → no cache entry at all (still
    // pending, fail-closed default). Both are gated, but only 001 should
    // count towards deniedCount.
    const cachePath = withCache(cacheDir, { '001': { status: 'denied' } });

    const result = runCLI(['status', '--json'], dir, { STARWATCH_APPROVALS_CACHE: cachePath });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.awaitingApprovalCount, 2, 'both 001 and 002 remain gated');
    assert.equal(parsed.deniedCount, 1, 'only 001 was explicitly denied');

    rmSync(dir, { recursive: true, force: true });
    rmSync(cacheDir, { recursive: true, force: true });
  });

  it('full status JSON and graph nodes expose approvalDenied per ticket', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ralph-approval-'));
    writeFileSync(join(dir, '001-denied.md'), ticket('001', { priority: 50, requiresApproval: true }));

    const cacheDir = mkdtempSync(join(tmpdir(), 'ralph-cache-'));
    const cachePath = withCache(cacheDir, { '001': { status: 'denied' } });

    const statusResult = runCLI(['status'], dir, { STARWATCH_APPROVALS_CACHE: cachePath });
    assert.equal(statusResult.status, 0, `stderr: ${statusResult.stderr}`);
    const statusParsed = JSON.parse(statusResult.stdout);
    const row = statusParsed.tickets.find((t) => t.id === '001');
    assert.ok(row, 'ticket 001 missing from full status output');
    assert.equal(row.approvalDenied, true);
    assert.equal(row.awaitingApproval, true, 'denied tickets remain gated, not silently rescheduled');

    const graphResult = runCLI(['graph', '--compact'], dir, { STARWATCH_APPROVALS_CACHE: cachePath });
    assert.equal(graphResult.status, 0, `stderr: ${graphResult.stderr}`);
    const graphParsed = JSON.parse(graphResult.stdout);
    const node = graphParsed.nodes.find((n) => n.id === '001');
    assert.ok(node, 'node 001 missing');
    assert.equal(node.approvalDenied, true);

    rmSync(dir, { recursive: true, force: true });
    rmSync(cacheDir, { recursive: true, force: true });
  });

  it('a ticket with an approved (not denied) entry has approvalDenied: false', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ralph-approval-'));
    writeFileSync(join(dir, '001-approved.md'), ticket('001', { priority: 50, requiresApproval: true }));

    const cacheDir = mkdtempSync(join(tmpdir(), 'ralph-cache-'));
    const cachePath = withCache(cacheDir, { '001': { status: 'approved' } });

    const result = runCLI(['status'], dir, { STARWATCH_APPROVALS_CACHE: cachePath });
    const parsed = JSON.parse(result.stdout);
    const row = parsed.tickets.find((t) => t.id === '001');
    assert.equal(row.approvalDenied, false);

    rmSync(dir, { recursive: true, force: true });
    rmSync(cacheDir, { recursive: true, force: true });
  });
});

describe('approval gate: unaffected tickets', () => {
  it('a ticket without requiresApproval ignores the cache entirely', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ralph-approval-'));
    writeFileSync(join(dir, '001-normal.md'), ticket('001', { priority: 10 }));

    const cacheDir = mkdtempSync(join(tmpdir(), 'ralph-cache-'));
    // Cache exists but has an unrelated / "pending" entry for this id — must not matter.
    const cachePath = withCache(cacheDir, { '001': { status: 'pending' } });

    const result = runCLI(['next-ticket', '--json'], dir, { STARWATCH_APPROVALS_CACHE: cachePath });
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.found, true, 'ticket without requiresApproval must be scheduled regardless of cache content');
    assert.equal(parsed.id, '001');

    rmSync(dir, { recursive: true, force: true });
    rmSync(cacheDir, { recursive: true, force: true });
  });
});

describe('approval gate: status --json and graph exposure', () => {
  it('status --json awaitingApprovalCount reflects gated open tickets', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ralph-approval-'));
    writeFileSync(join(dir, '001-needs-approval.md'), ticket('001', { priority: 50, requiresApproval: true }));
    writeFileSync(join(dir, '002-normal.md'), ticket('002', { priority: 5 }));

    const cacheDir = mkdtempSync(join(tmpdir(), 'ralph-cache-'));
    const missingCachePath = join(cacheDir, 'does-not-exist.json');

    const result = runCLI(['status', '--json'], dir, { STARWATCH_APPROVALS_CACHE: missingCachePath });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.awaitingApprovalCount, 1, `expected 1 awaiting-approval ticket, got ${parsed.awaitingApprovalCount}`);

    rmSync(dir, { recursive: true, force: true });
    rmSync(cacheDir, { recursive: true, force: true });
  });

  it('graph --compact node exposes requiresApproval and awaitingApproval', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ralph-approval-'));
    writeFileSync(join(dir, '001-needs-approval.md'), ticket('001', { priority: 50, requiresApproval: true }));

    const cacheDir = mkdtempSync(join(tmpdir(), 'ralph-cache-'));
    const missingCachePath = join(cacheDir, 'does-not-exist.json');

    const result = runCLI(['graph', '--compact'], dir, { STARWATCH_APPROVALS_CACHE: missingCachePath });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    const node = parsed.nodes.find((n) => n.id === '001');
    assert.ok(node, 'node 001 missing');
    assert.equal(node.requiresApproval, true);
    assert.equal(node.awaitingApproval, true);

    rmSync(dir, { recursive: true, force: true });
    rmSync(cacheDir, { recursive: true, force: true });
  });
});

describe('approval gate: once/dry-run selects an unblocked, non-gated ticket', () => {
  it('once --dry-run picks the schedulable ticket, skipping the gated higher-priority one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ralph-approval-'));
    writeFileSync(join(dir, '001-needs-approval.md'), ticket('001', { priority: 50, requiresApproval: true }));
    writeFileSync(join(dir, '002-normal.md'), ticket('002', { priority: 5 }));

    const cacheDir = mkdtempSync(join(tmpdir(), 'ralph-cache-'));
    const missingCachePath = join(cacheDir, 'does-not-exist.json');
    const auditLog = join(cacheDir, 'audit.jsonl');

    const result = runCLI(['once', '--dry-run'], dir, {
      STARWATCH_APPROVALS_CACHE: missingCachePath,
      RALPH_AUDIT_LOG: auditLog,
    });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.match(result.stdout, /002-normal\.md/, `expected dry-run to select 002; stdout: ${result.stdout}`);

    rmSync(dir, { recursive: true, force: true });
    rmSync(cacheDir, { recursive: true, force: true });
  });
});
