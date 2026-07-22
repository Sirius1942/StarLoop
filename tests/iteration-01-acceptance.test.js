/**
 * iteration-01-acceptance.test.js — 迭代 01 验收测试
 *
 * 对应迭代文档：
 *   .pb/iterations/starloop-iteration-01-contract-alignment.md
 *
 * 每个 describe 块对应迭代里的一项任务（T01-01 ~ T01-07），
 * 覆盖同等于手动验证清单的内容，自动化可重复执行。
 *
 * Run:
 *   node --test tests/iteration-01-acceptance.test.js
 *   npm test   (也包含在全套测试里)
 *
 * Coverage:
 *   T01-01  denied 审批状态的独立可见性（deniedCount、approvalDenied 字段、调度行为不变）
 *   T01-02  离线降级：STARWATCH_URL 对 ralph-loop.mjs 完全无影响（结构性 + 行为）
 *   T01-03  ticket-generator.mjs --requires-approval 端到端（生成→字段→gate）
 *   T01-04  README.md 记录了所有 StarWatch 相关环境变量
 *   T01-05  starloop.config.example.mjs 有 starwatch 配置项
 *   T01-06  P002 过滤只在思考轮，执行轮无此逻辑（符合设计，结构性验证）
 *   T01-07  doc/onboarding.md 涵盖 StarWatch 接入流程和 denied 说明
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync, rmSync, mkdirSync, writeFileSync,
  readFileSync, readdirSync,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const cli = join(root, 'bin', 'ralph-loop.mjs');
const ticketGenBin = join(root, 'bin', 'ticket-generator.mjs');

// ── helpers ───────────────────────────────────────────────────────────────────

function makeWs() {
  const dir = mkdtempSync(join(tmpdir(), 'starloop-iter01-'));
  const ticketsDir = join(dir, 'tickets');
  const cacheDir = join(dir, '.starwatch');
  mkdirSync(ticketsDir, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });
  return {
    dir,
    ticketsDir,
    cachePath: join(cacheDir, 'approvals-cache.json'),
    auditLog: join(dir, 'audit.jsonl'),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

/** Write a ticket file with optional requiresApproval. */
function addTicket(ws, id, { priority = 10, requiresApproval = false } = {}) {
  const raLine = requiresApproval ? 'requiresApproval: true\n' : '';
  writeFileSync(
    join(ws.ticketsDir, `${id}-ticket.md`),
    `---\nid: ${id}\nstatus: open\npriority: ${priority}\n${raLine}---\n\n# Ticket ${id}\n`,
  );
}

/** Write approvals-cache.json. */
function setCache(ws, obj) {
  writeFileSync(ws.cachePath, JSON.stringify(obj));
}

/** Run ralph-loop CLI with the workspace env already wired. */
function run(args, ws, extraEnv = {}) {
  return spawnSync('node', [cli, ...args], {
    encoding: 'utf8',
    cwd: root,
    env: {
      ...process.env,
      RALPH_TICKETS_DIR: ws.ticketsDir,
      RALPH_AUDIT_LOG: ws.auditLog,
      STARWATCH_APPROVALS_CACHE: ws.cachePath,
      ...extraEnv,
    },
  });
}

// ── T01-01: denied 审批状态可见性 ─────────────────────────────────────────────

describe('T01-01: denied approval has a distinct visible signal from pending', () => {
  it('status --json deniedCount = 1 when one ticket is denied, awaitingApprovalCount = 1 (denied ⊆ awaiting)', () => {
    const ws = makeWs();
    addTicket(ws, '001', { priority: 50, requiresApproval: true });
    addTicket(ws, '002', { priority: 5 });
    setCache(ws, { '001': { status: 'denied', approvalId: 'apv_x' } });

    const r = run(['status', '--json'], ws);
    assert.equal(r.status, 0, r.stderr);
    const d = JSON.parse(r.stdout);
    assert.equal(d.deniedCount, 1, '001 is denied → deniedCount must be 1');
    assert.equal(d.awaitingApprovalCount, 1, 'denied is a subset of awaiting → still 1');
    assert.equal(d.openCount, 2, 'both tickets are still open — denial does not change status');
    ws.cleanup();
  });

  it('status --json deniedCount = 0 when ticket is only pending (not yet decided)', () => {
    const ws = makeWs();
    addTicket(ws, '001', { priority: 50, requiresApproval: true });
    // no cache entry → fail-closed / pending
    const r = run(['status', '--json'], ws);
    const d = JSON.parse(r.stdout);
    assert.equal(d.deniedCount, 0, 'no cache entry = pending, not denied');
    assert.equal(d.awaitingApprovalCount, 1);
    ws.cleanup();
  });

  it('full status JSON tickets array exposes approvalDenied: true per denied ticket', () => {
    const ws = makeWs();
    addTicket(ws, '001', { priority: 50, requiresApproval: true });
    setCache(ws, { '001': { status: 'denied' } });

    const r = run(['status'], ws);
    assert.equal(r.status, 0, r.stderr);
    const d = JSON.parse(r.stdout);
    const row = d.tickets.find((t) => t.id === '001');
    assert.ok(row, 'ticket 001 missing from tickets array');
    assert.equal(row.approvalDenied, true, 'approvalDenied must be true for denied ticket');
    assert.equal(row.awaitingApproval, true, 'denied ticket must still be gated (awaitingApproval stays true)');
    ws.cleanup();
  });

  it('graph --compact node exposes approvalDenied: true for denied ticket', () => {
    const ws = makeWs();
    addTicket(ws, '001', { priority: 50, requiresApproval: true });
    setCache(ws, { '001': { status: 'denied' } });

    const r = run(['graph', '--compact'], ws);
    assert.equal(r.status, 0, r.stderr);
    const g = JSON.parse(r.stdout);
    const node = g.nodes.find((n) => n.id === '001');
    assert.ok(node, 'node 001 missing');
    assert.equal(node.approvalDenied, true);
    ws.cleanup();
  });

  it('denied ticket is NOT scheduled — stays gated just like a pending ticket', () => {
    const ws = makeWs();
    addTicket(ws, '001', { priority: 50, requiresApproval: true }); // higher priority, denied
    addTicket(ws, '002', { priority: 5 });                           // lower priority, no gate
    setCache(ws, { '001': { status: 'denied' } });

    const r = run(['next-ticket', '--json'], ws);
    assert.equal(r.status, 0, r.stderr);
    const d = JSON.parse(r.stdout);
    assert.equal(d.found, true);
    assert.equal(d.id, '002', 'denied ticket must NOT be scheduled; lower-priority ungated ticket wins');
    ws.cleanup();
  });

  it('approved ticket has approvalDenied: false', () => {
    const ws = makeWs();
    addTicket(ws, '001', { priority: 50, requiresApproval: true });
    setCache(ws, { '001': { status: 'approved' } });

    const r = run(['status'], ws);
    const d = JSON.parse(r.stdout);
    const row = d.tickets.find((t) => t.id === '001');
    assert.equal(row.approvalDenied, false);
    assert.equal(row.awaitingApproval, false, 'approved ticket is no longer gated');
    ws.cleanup();
  });
});

// ── T01-02: 离线降级 ──────────────────────────────────────────────────────────

describe('T01-02: STARWATCH_URL is a no-op for ralph-loop.mjs (offline degradation)', () => {
  it('status --json output is identical whether STARWATCH_URL is set to an unreachable host or absent', () => {
    const ws = makeWs();
    addTicket(ws, '001', { priority: 10 });

    const withUrl = run(['status', '--json'], ws, { STARWATCH_URL: 'http://127.0.0.1:1' });
    const withoutUrl = run(['status', '--json'], ws, { STARWATCH_URL: '' });

    assert.equal(withUrl.status, 0, withUrl.stderr);
    assert.equal(withoutUrl.status, 0, withoutUrl.stderr);
    // Strip generatedAt before comparing — it's a timestamp that will differ
    const strip = (s) => JSON.parse(s.replace(/"generatedAt":\s*"[^"]*"/, '"generatedAt":"X"'));
    assert.deepEqual(strip(withUrl.stdout), strip(withoutUrl.stdout),
      'unreachable STARWATCH_URL must not change any part of ralph-loop.mjs output');
    ws.cleanup();
  });

  it('next-ticket --json works normally against an unreachable STARWATCH_URL', () => {
    const ws = makeWs();
    addTicket(ws, '001', { priority: 10 });
    const r = run(['next-ticket', '--json'], ws, { STARWATCH_URL: 'http://127.0.0.1:1' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout).id, '001');
    ws.cleanup();
  });

  it('once --dry-run completes with exit 0 even with unreachable STARWATCH_URL', () => {
    const ws = makeWs();
    addTicket(ws, '001', { priority: 10 });
    const r = run(['once', '--dry-run'], ws, { STARWATCH_URL: 'http://127.0.0.1:1' });
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    assert.match(r.stdout, /001-ticket\.md/);
    ws.cleanup();
  });

  it('loop --max-runs=1 --dry-run completes normally with unreachable STARWATCH_URL', () => {
    const ws = makeWs();
    addTicket(ws, '001', { priority: 10 });
    const r = run(['loop', '--max-runs=1', '--dry-run'], ws, { STARWATCH_URL: 'http://127.0.0.1:1' });
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    assert.match(r.stdout, /Ralph loop run 1\/1/);
    ws.cleanup();
  });

  it('ralph-loop.mjs source never spawns/imports starwatch-reporter.mjs (structural guarantee)', () => {
    const source = readFileSync(join(root, 'bin', 'ralph-loop.mjs'), 'utf8');
    assert.doesNotMatch(
      source,
      /(spawnSync|spawn|import|require)\([^)]*starwatch-reporter/,
      'ralph-loop.mjs must never directly invoke starwatch-reporter.mjs',
    );
  });

  it('ralph-loop.mjs source contains no fetch() calls (makes zero network calls)', () => {
    const source = readFileSync(join(root, 'bin', 'ralph-loop.mjs'), 'utf8');
    assert.doesNotMatch(source, /\bfetch\s*\(/,
      'ralph-loop.mjs must make zero network calls — no fetch() allowed');
  });
});

// ── T01-03: ticket-generator --requires-approval ──────────────────────────────

describe('T01-03: ticket-generator --requires-approval writes the correct field and is gated by next-ticket', () => {
  it('--requires-approval flag writes requiresApproval: true as a string literal in front-matter', () => {
    const ws = makeWs();
    const r = spawnSync('node', [ticketGenBin, '--title=Gate Me', '--requires-approval', '--priority=50'], {
      encoding: 'utf8', cwd: root,
      env: { ...process.env, RALPH_TICKETS_DIR: ws.ticketsDir },
    });
    assert.equal(r.status, 0, r.stderr);

    const created = readdirSync(ws.ticketsDir).find((f) => f.endsWith('.md'));
    assert.ok(created, 'expected a ticket file to be created');
    const content = readFileSync(join(ws.ticketsDir, created), 'utf8');
    // Must be the string literal "requiresApproval: true" on its own line,
    // matching how ralph-loop.mjs parses it (fields.requiresApproval === 'true').
    assert.match(content, /^requiresApproval: true$/m,
      'must write requiresApproval: true as a bare front-matter line');
    ws.cleanup();
  });

  it('--dry-run prints requiresApproval: true without writing a file', () => {
    const ws = makeWs();
    const r = spawnSync('node', [ticketGenBin, '--title=Preview', '--requires-approval', '--dry-run'], {
      encoding: 'utf8', cwd: root,
      env: { ...process.env, RALPH_TICKETS_DIR: ws.ticketsDir },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /requiresApproval: true/);
    assert.equal(readdirSync(ws.ticketsDir).length, 0, 'dry-run must not create any file');
    ws.cleanup();
  });

  it('without --requires-approval, the generated ticket has no requiresApproval field', () => {
    const ws = makeWs();
    const r = spawnSync('node', [ticketGenBin, '--title=Plain Ticket', '--dry-run'], {
      encoding: 'utf8', cwd: root,
      env: { ...process.env, RALPH_TICKETS_DIR: ws.ticketsDir },
    });
    assert.doesNotMatch(r.stdout, /requiresApproval/, 'requiresApproval must be absent from a normal ticket');
    ws.cleanup();
  });

  it('a ticket generated with --requires-approval is gated by next-ticket (no cache = fail-closed)', () => {
    const ws = makeWs();
    // Generate a high-priority gated ticket via CLI
    spawnSync('node', [ticketGenBin, '--title=Risky', '--priority=50', '--requires-approval'], {
      encoding: 'utf8', cwd: root,
      env: { ...process.env, RALPH_TICKETS_DIR: ws.ticketsDir },
    });
    // Add a low-priority normal ticket by hand
    addTicket(ws, '002', { priority: 5 });

    // Cache does NOT contain an entry for the generated ticket → fail-closed
    const missingCache = join(ws.dir, 'no-such-cache.json');
    const r = run(['next-ticket', '--json'], ws, { STARWATCH_APPROVALS_CACHE: missingCache });
    assert.equal(r.status, 0, r.stderr);
    const d = JSON.parse(r.stdout);
    assert.equal(d.id, '002', `gated high-priority ticket must be skipped; got ${d.id}`);
    ws.cleanup();
  });

  it('a ticket generated with --requires-approval becomes schedulable once cache marks it approved', () => {
    const ws = makeWs();
    spawnSync('node', [ticketGenBin, '--title=Deploy', '--priority=50', '--requires-approval'], {
      encoding: 'utf8', cwd: root,
      env: { ...process.env, RALPH_TICKETS_DIR: ws.ticketsDir },
    });
    // Read the actual id from the front-matter (ticket-generator writes `id: 001`,
    // not the full slug, so we parse the file rather than deriving from filename).
    const filename = readdirSync(ws.ticketsDir).find((f) => f.endsWith('.md'));
    const content = readFileSync(join(ws.ticketsDir, filename), 'utf8');
    const idMatch = content.match(/^id:\s*(.+)$/m);
    assert.ok(idMatch, 'ticket must have an id in front-matter');
    const ticketId = idMatch[1].trim();

    // Approve it via the cache using the real id
    setCache(ws, { [ticketId]: { status: 'approved' } });

    const r = run(['next-ticket', '--json'], ws);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout).id, ticketId, 'approved ticket must now be the next scheduled ticket');
    ws.cleanup();
  });
});

// ── T01-04: README 记录了所有 StarWatch 相关环境变量 ───────────────────────────

describe('T01-04: README.md documents all StarWatch-related env vars', () => {
  const readme = readFileSync(join(root, 'README.md'), 'utf8');

  for (const varName of [
    'STARWATCH_URL',
    'STARWATCH_WORKER_ID',
    'STARWATCH_STATE_DIR',
    'STARWATCH_APPROVALS_CACHE',
  ]) {
    it(`README.md contains ${varName}`, () => {
      assert.ok(readme.includes(varName), `${varName} must appear in the env-vars table`);
    });
  }

  it('README.md clarifies that all StarWatch vars are optional', () => {
    // The table row for STARWATCH_URL must say these vars only matter if it's set
    assert.match(readme, /all variables below only matter if this is set|optional/i,
      'README must make clear StarWatch vars are optional');
  });
});

// ── T01-05: starloop.config.example.mjs 有 starwatch 配置项 ──────────────────

describe('T01-05: starloop.config.example.mjs has a starwatch configuration section', () => {
  const configExample = readFileSync(join(root, 'starloop.config.example.mjs'), 'utf8');

  it('contains a starwatch key with a url property', () => {
    assert.match(configExample, /starwatch:\s*\{.*url/s,
      'starwatch.url must be documented in the config example');
  });

  it('is clearly marked as optional and no-op when unset', () => {
    assert.match(configExample, /optional|no.op|reporter.*disabled/i,
      'starwatch section must explain it is optional and disabled by default');
  });
});

// ── T01-06: P002 フィルタは思考轮のみ、実行轮にはなし ──────────────────────────

describe('T01-06: P002 exclusion lives only in the thinking wheel — not the execution wheel', () => {
  it('starwheel-queue-draft.mjs contains P002 exclusion logic', () => {
    const src = readFileSync(join(root, 'bin', 'starwheel-queue-draft.mjs'), 'utf8');
    assert.match(src, /P002/,
      'thinking-wheel tool must contain P002 exclusion logic');
    assert.match(src, /P002_PATTERN/,
      'P002_PATTERN constant must exist in the thinking wheel');
  });

  it('ralph-loop.mjs (execution wheel) contains no P002 reference', () => {
    const src = readFileSync(join(root, 'bin', 'ralph-loop.mjs'), 'utf8');
    assert.doesNotMatch(src, /P002/,
      'execution wheel must not contain any P002 category logic — see §5 of the requirements doc');
  });

  it('ticket front-matter schema has no project/category field for the execution wheel to filter on', () => {
    // Validate via listTickets output: it never includes a "project" or "category" field.
    const ws = makeWs();
    addTicket(ws, '001', { priority: 10 });
    const r = run(['status'], ws);
    const d = JSON.parse(r.stdout);
    const row = d.tickets[0];
    assert.ok(!('project' in row), 'ticket row must not expose a "project" field');
    assert.ok(!('category' in row), 'ticket row must not expose a "category" field');
    ws.cleanup();
  });
});

// ── T01-07: doc/onboarding.md StarWatch 接入指南 ─────────────────────────────

describe('T01-07: doc/onboarding.md covers StarWatch setup and denied approval handling', () => {
  const onboarding = readFileSync(join(root, 'doc', 'onboarding.md'), 'utf8');

  it('has a "Running on Multiple Machines with StarWatch" section', () => {
    assert.match(onboarding, /Running on Multiple Machines with StarWatch/,
      'onboarding.md must have a dedicated multi-machine section');
  });

  it('documents the register command', () => {
    assert.match(onboarding, /starwatch-reporter\.mjs register/,
      'the register step must be documented');
  });

  it('documents the sync command', () => {
    assert.match(onboarding, /starwatch-reporter\.mjs sync/,
      'the sync step must be documented');
  });

  it('documents requiresApproval ticket gate', () => {
    assert.match(onboarding, /requiresApproval: true/,
      'onboarding.md must explain the requiresApproval ticket gate');
  });

  it('documents denied approval outcome (T01-01 addition)', () => {
    assert.match(onboarding, /denied/,
      'onboarding.md must describe what happens when an approval is denied');
  });

  it('mentions deniedCount or approval-denied audit event (T01-01 observability signals)', () => {
    assert.ok(
      onboarding.includes('deniedCount') || onboarding.includes('approval-denied'),
      'onboarding.md must mention the observable signals for a denied approval (deniedCount or approval-denied event)',
    );
  });
});

