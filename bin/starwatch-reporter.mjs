#!/usr/bin/env node
/**
 * starwatch-reporter.mjs — optional client that reports this worker's queue
 * status and audit log to a StarWatch task-monitoring/approval center, and
 * pulls back approval decisions into a local cache that ralph-loop.mjs reads
 * (see the `requiresApproval` gate in ralph-loop.mjs and
 * doc/design-traceability-and-control-center.md Part 2 in this repo).
 *
 * This tool is entirely optional and additive. If STARWATCH_URL is not
 * configured, every command exits 0 with a one-line notice and touches
 * nothing. If a configured StarWatch server is unreachable, `sync` logs a
 * warning and exits 0 — it must never be able to break `ralph-loop.mjs`
 * (which itself makes zero network calls; only this file does).
 *
 * Usage:
 *   node bin/starwatch-reporter.mjs register           # one-time: register this worker
 *   node bin/starwatch-reporter.mjs sync                # push status+audit, submit pending
 *                                                        # approvals, pull back decisions
 *   node bin/starwatch-reporter.mjs sync --dry-run       # print what would be sent, no network
 *   node bin/starwatch-reporter.mjs sync --dry-run --json # same, as a single-line JSON object
 *
 * Configuration (starloop.config.mjs `starwatch` key, or env vars):
 *   STARWATCH_URL         Base URL of the StarWatch server, e.g. http://mac-mini.local:4173
 *   STARWATCH_WORKER_ID   Defaults to RALPH_WORKER_ID / config workerId / hostname
 *
 * Local state (gitignored, under .starwatch/ in this repo):
 *   .starwatch/state.json             { workerId, token, lastAuditOffset, submittedApprovals }
 *   .starwatch/approvals-cache.json   { [ticketId]: { status, approvalId, decidedAt } }
 *                                     — read (read-only) by ralph-loop.mjs's approval gate.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { hostname } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const frameworkRoot = resolve(__dirname, '..');

function earlyFlag(name) {
  const prefix = `--${name}=`;
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith(prefix)) return arg.slice(prefix.length);
  }
  return null;
}

/** Instance root — same rules as ralph-loop.mjs (framework vs instance). */
const instanceRoot = resolve(
  earlyFlag('instance-root')
  ?? process.env.STARLOOP_INSTANCE_ROOT
  ?? process.cwd(),
);

const stateDir = process.env.STARWATCH_STATE_DIR
  ? resolve(process.env.STARWATCH_STATE_DIR)
  : join(instanceRoot, '.starwatch');
const statePath = join(stateDir, 'state.json');
const approvalsCachePath = process.env.STARWATCH_APPROVALS_CACHE
  ? resolve(process.env.STARWATCH_APPROVALS_CACHE)
  : join(stateDir, 'approvals-cache.json');

// ── Config resolution (from instance root) ───────────────────────────────────

let userConfig = {};
try {
  const cfgPath = join(instanceRoot, 'starloop.config.mjs');
  if (existsSync(cfgPath)) {
    const mod = await import(cfgPath);
    userConfig = mod.default ?? {};
  }
} catch {
  // config file is optional; ignore load errors — same as ralph-loop.mjs
}

const starwatchUrl = process.env.STARWATCH_URL ?? userConfig.starwatch?.url ?? null;
const workerId = process.env.STARWATCH_WORKER_ID
  ?? process.env.RALPH_WORKER_ID
  ?? userConfig.workerId
  ?? hostname();

function loadJson(path, fallback) {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
}

function saveJson(path, obj) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(obj, null, 2), 'utf8');
}

function loadState() {
  return loadJson(statePath, { workerId: null, token: null, lastAuditOffset: 0, submittedApprovals: {} });
}

function saveState(state) {
  saveJson(statePath, state);
}

// ── Local queue introspection (shells out to ralph-loop.mjs, same pattern
//    as bin/starloop-dashboard.mjs — no importing of its private internals) ──

function readLocalStatus() {
  const result = spawnSync('node', [
    join(__dirname, 'ralph-loop.mjs'),
    'status',
    `--instance-root=${instanceRoot}`,
  ], {
    encoding: 'utf8',
    cwd: instanceRoot,
    env: {
      ...process.env,
      STARLOOP_INSTANCE_ROOT: instanceRoot,
    },
  });
  if (result.status !== 0) throw new Error(`ralph-loop status failed: ${result.stderr}`);
  return JSON.parse(result.stdout);
}

const auditLogPath = process.env.RALPH_AUDIT_LOG
  ? resolve(process.env.RALPH_AUDIT_LOG)
  : join(instanceRoot, 'logs', 'ralph-loop.audit.jsonl');

// Append one line to the local audit log — same append-only JSONL format
// ralph-loop.mjs itself uses. Used only for the approval-denied event below;
// this file otherwise never writes to the audit log.
function appendAudit(event) {
  mkdirSync(dirname(auditLogPath), { recursive: true });
  appendFileSync(auditLogPath, `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`);
}

/**
 * Read new audit lines since `sinceOffset` (a byte offset into the file).
 * Returns { entries, newOffset }. If the file shrank (rotated/cleared), we
 * restart from 0 rather than throwing.
 */
function readAuditDelta(sinceOffset) {
  if (!existsSync(auditLogPath)) return { entries: [], newOffset: 0 };
  const full = readFileSync(auditLogPath, 'utf8');
  const offset = sinceOffset <= full.length ? sinceOffset : 0;
  const chunk = full.slice(offset);
  const entries = chunk.split('\n').filter(Boolean).map((line) => {
    try { return JSON.parse(line); } catch { return null; }
  }).filter(Boolean);
  return { entries, newOffset: full.length };
}

// ── HTTP helpers (built-in fetch, no dependency) ──────────────────────────────

async function post(path, { token = null, body = {} } = {}) {
  const res = await fetch(`${starwatchUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}: ${JSON.stringify(json)}`);
  return json;
}

async function get(path, { token = null } = {}) {
  const res = await fetch(`${starwatchUrl}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}: ${JSON.stringify(json)}`);
  return json;
}

// ── Commands ───────────────────────────────────────────────────────────────────

async function cmdRegister() {
  if (!starwatchUrl) {
    console.log('[starwatch-reporter] STARWATCH_URL not configured — nothing to register. See doc/design-traceability-and-control-center.md.');
    return 0;
  }
  const { token } = await post('/api/v1/workers/register', {
    body: { workerId, hostname: hostname(), queueName: readQueueNameSafe() },
  });
  const state = loadState();
  state.workerId = workerId;
  state.token = token;
  saveState(state);
  console.log(`[starwatch-reporter] registered as "${workerId}" with ${starwatchUrl}`);
  return 0;
}

function readQueueNameSafe() {
  try {
    return JSON.parse(readFileSync(join(instanceRoot, 'package.json'), 'utf8')).name ?? null;
  } catch {
    return null;
  }
}

/**
 * Read a ticket's title and Requirements body for the approval payload
 * (design/shared-traceability-and-approval-protocol.md §3.3, T02-01).
 *
 * Returns { ticketTitle, ticketBody } with either key omitted when it can't
 * be determined (missing file, no `# Title` line, no `## Requirements`
 * section) — this must never throw; a malformed ticket just means a thinner
 * payload, not a broken sync.
 *
 * ticketBody is the Requirements section only (stops at the next `##`
 * heading, e.g. `## Completion Evidence`), so reviewers see "what to do"
 * without the boilerplate acceptance-criteria text.
 */
function readTicketContentForApproval(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return {};
  }
  const body = text.replace(/^---[\s\S]*?---\n/, '');
  const result = {};
  const titleMatch = body.match(/^#\s+(.+)/m);
  if (titleMatch) result.ticketTitle = titleMatch[1].trim();
  const reqMatch = body.match(/^##\s+(?:Requirements|需求)\s*\n([\s\S]*)/m);
  if (reqMatch) {
    const rest = reqMatch[1];
    const nextHeadingAt = rest.search(/\n##\s+\S/);
    const section = nextHeadingAt === -1 ? rest : rest.slice(0, nextHeadingAt);
    const trimmed = section.trim();
    if (trimmed) result.ticketBody = trimmed;
  }
  return result;
}

async function cmdSync({ dryRun = false, jsonMode = false } = {}) {
  if (!starwatchUrl) {
    if (jsonMode) {
      console.log(JSON.stringify({ schemaVersion: '1', ok: true, noop: true, reason: 'STARWATCH_URL not configured' }));
    } else {
      console.log('[starwatch-reporter] STARWATCH_URL not configured — sync is a no-op.');
    }
    return 0;
  }

  const state = loadState();
  if (!state.token) {
    if (jsonMode) {
      console.log(JSON.stringify({ schemaVersion: '1', ok: true, noop: true, reason: 'not registered yet' }));
    } else {
      console.log('[starwatch-reporter] not registered yet — run: node bin/starwatch-reporter.mjs register');
    }
    return 0;
  }

  let localStatus;
  try {
    localStatus = readLocalStatus();
  } catch (err) {
    if (jsonMode) {
      console.log(JSON.stringify({ schemaVersion: '1', ok: false, error: `could not read local status: ${err.message}` }));
    } else {
      console.error(`[starwatch-reporter] could not read local status: ${err.message}`);
    }
    return 0; // best-effort — never a hard failure
  }

  const { entries: auditDelta, newOffset } = readAuditDelta(state.lastAuditOffset ?? 0);

  // Tickets that require approval, are still gated locally, and haven't
  // been submitted to StarWatch yet get a fresh approval request.
  const gatedTickets = (localStatus.tickets ?? []).filter(
    (t) => t.status === 'open' && t.requiresApproval && !state.submittedApprovals[t.id],
  );

  if (dryRun) {
    if (jsonMode) {
      console.log(JSON.stringify({
        schemaVersion: '1',
        dryRun: true,
        starwatchUrl,
        auditDeltaCount: auditDelta.length,
        newApprovalRequests: gatedTickets.map((t) => t.id),
      }));
    } else {
      console.log('[dry-run] Would sync to', starwatchUrl);
      console.log('[dry-run] auditDelta entries:', auditDelta.length);
      console.log('[dry-run] new approval requests to submit:', gatedTickets.map((t) => t.id));
    }
    return 0;
  }

  try {
    for (const t of gatedTickets) {
      const latestTrace = [...auditDelta].reverse().find((e) => e.ticketId === t.id)?.traceId ?? null;
      const created = await post('/api/v1/approvals', {
        token: state.token,
        body: {
          workerId,
          ticketId: t.id,
          traceId: latestTrace,
          summary: t.title ?? t.id,
          payload: { path: t.path, ...readTicketContentForApproval(t.path) },
        },
      });
      state.submittedApprovals[t.id] = created.approvalId;
      console.log(`[starwatch-reporter] submitted approval request for ${t.id} → ${created.approvalId}`);
    }

    const heartbeat = await post(`/api/v1/workers/${encodeURIComponent(workerId)}/heartbeat`, {
      token: state.token,
      body: { status: localStatus, auditDelta },
    });

    // Any approval we submitted that is NO LONGER in pendingApprovals has
    // been decided — fetch its final state and write it into the local
    // cache that ralph-loop.mjs's approval gate reads.
    const cache = loadJson(approvalsCachePath, {});
    const stillPending = new Set(heartbeat.pendingApprovals ?? []);
    for (const [ticketId, approvalId] of Object.entries(state.submittedApprovals)) {
      if (stillPending.has(approvalId)) continue;
      try {
        const record = await get(`/api/v1/approvals/${encodeURIComponent(approvalId)}`, { token: state.token });
        if (record.status !== 'pending') {
          cache[ticketId] = { status: record.status, approvalId, decidedAt: record.decidedAt ?? null };
          delete state.submittedApprovals[ticketId];
          console.log(`[starwatch-reporter] ${ticketId} decision: ${record.status}`);
          if (record.status === 'denied') {
            // Terminal negative decision — record it in the local audit log
            // so it shows up alongside claude-start/claude-finish evidence,
            // not just in the (easy-to-miss) approvals cache file. The
            // ticket itself stays `open`/gated (see isApprovalDenied() in
            // ralph-loop.mjs) — denying an approval is a signal for a human
            // or the thinking wheel to revise/skip the ticket, not something
            // this reporter decides on its own.
            appendAudit({
              event: 'approval-denied',
              ticketId,
              approvalId,
              workerId,
              decidedAt: record.decidedAt ?? null,
            });
          }
        }
      } catch (err) {
        // Leave it in submittedApprovals; we'll retry next sync.
        console.error(`[starwatch-reporter] could not fetch approval ${approvalId} for ${ticketId}: ${err.message}`);
      }
    }
    saveJson(approvalsCachePath, cache);

    state.lastAuditOffset = newOffset;
    saveState(state);
    console.log(`[starwatch-reporter] synced: ${auditDelta.length} audit entries, ${heartbeat.pendingApprovals?.length ?? 0} pending approvals`);
    return 0;
  } catch (err) {
    // Best-effort: log and exit 0. A reporting failure must never fail the
    // caller's loop — see the module docstring and design doc §2.8.
    console.error(`[starwatch-reporter] sync failed (non-fatal): ${err.message}`);
    return 0;
  }
}

function printHelp() {
  console.log(`Usage: starwatch-reporter <command> [options]

Commands:
  register            Register this worker with the configured StarWatch server
  sync                Push status + audit delta, submit pending approvals,
                       pull back approval decisions into the local cache
  sync --dry-run       Show what sync would send, without making network calls

Configuration:
  STARWATCH_URL             Base URL of the StarWatch server (required for
                            anything to happen — without it every command is
                            a silent no-op)
  STARWATCH_WORKER_ID       Overrides RALPH_WORKER_ID / config workerId / hostname
  STARWATCH_STATE_DIR       Where local state is kept (default: .starwatch/)
  STARWATCH_APPROVALS_CACHE  Where sync writes approval decisions
                            (default: .starwatch/approvals-cache.json).
                            ralph-loop.mjs's requiresApproval gate reads this
                            same file (also overridable there via the same
                            env var) — override BOTH together if you change it.

This tool never affects ralph-loop.mjs's exit code. If the StarWatch server
is unreachable, sync logs a warning and exits 0.
`);
}

const command = process.argv[2] ?? 'help';
const cliArgs = process.argv.slice(3);
const dryRun = cliArgs.includes('--dry-run');
const jsonMode = cliArgs.includes('--json');

const isMain = fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '');
if (isMain) {
  if (command === 'register') {
    process.exit(await cmdRegister());
  } else if (command === 'sync') {
    process.exit(await cmdSync({ dryRun, jsonMode }));
  } else {
    printHelp();
  }
}

export { cmdRegister, cmdSync, loadState, saveState, loadJson, saveJson, statePath, approvalsCachePath, readTicketContentForApproval };
