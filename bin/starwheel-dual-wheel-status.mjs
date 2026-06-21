#!/usr/bin/env node
/**
 * starwheel-dual-wheel-status.mjs — print the combined status of both
 * Starwheel wheels (thinking + execution) using local queue state.
 *
 * Usage:
 *   node bin/starwheel-dual-wheel-status.mjs [--json]
 *
 * Reads (all local, no network):
 *   - doc/tickets/*.md           → queue state
 *   - logs/ralph-loop.audit.jsonl → last execution evidence
 *
 * Exits 0 always (reporting tool, not a linter).
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir   = resolve(__dirname, '..');

// ── argument parsing ─────────────────────────────────────────────────────────

const args     = process.argv.slice(2);
const jsonMode = args.includes('--json');

// ── helpers ──────────────────────────────────────────────────────────────────

/** Parse YAML-style front-matter from a Markdown string. */
function parseFrontMatter(text) {
  if (!text.startsWith('---')) return {};
  const end = text.indexOf('\n---', 3);
  if (end === -1) return {};
  const fields = {};
  for (const line of text.slice(3, end).trim().split('\n')) {
    const [key, ...rest] = line.split(':');
    if (!key || rest.length === 0) continue;
    fields[key.trim()] = rest.join(':').trim();
  }
  return fields;
}

/** Load and summarise all tickets from doc/tickets/. */
function loadQueue() {
  const ticketsDir = join(rootDir, 'doc', 'tickets');
  if (!existsSync(ticketsDir)) return [];
  return readdirSync(ticketsDir)
    .filter((n) => n.endsWith('.md'))
    .map((name) => {
      const path = join(ticketsDir, name);
      const text = readFileSync(path, 'utf8');
      const fm   = parseFrontMatter(text);
      return {
        id:       fm.id       ?? name.replace(/\.md$/, ''),
        status:   fm.status   ?? 'unknown',
        priority: Number.parseInt(fm.priority ?? '0', 10),
        relPath:  relative(rootDir, path),
      };
    })
    .sort((a, b) => b.priority - a.priority || a.relPath.localeCompare(b.relPath));
}

/** Read the last N lines from the audit log (if it exists). */
function loadAuditTail(n = 50) {
  const auditLog = join(rootDir, 'logs', 'ralph-loop.audit.jsonl');
  if (!existsSync(auditLog)) return [];
  const lines = readFileSync(auditLog, 'utf8').trim().split('\n').filter(Boolean);
  return lines.slice(-n).map((l) => {
    try { return JSON.parse(l); } catch { return null; }
  }).filter(Boolean);
}

// ── thinking-wheel status ────────────────────────────────────────────────────

/**
 * Derive thinking-wheel status from the queue.
 *
 * @param {Array<{id: string, status: string, priority: number, relPath: string}>} tickets
 * @returns {{ recommendation: string, openCount: number, doneCount: number, nextTicket: string|null }}
 */
export function thinkingWheelStatus(tickets) {
  const open  = tickets.filter((t) => t.status === 'open');
  const done  = tickets.filter((t) => t.status === 'done');
  const total = tickets.length;

  let recommendation;
  if (total === 0) {
    recommendation = 'No tickets found — run thinking wheel to scan and generate tickets.';
  } else if (open.length === 0) {
    recommendation = 'All tickets done — run thinking wheel to plan next work.';
  } else if (open.length >= 5) {
    recommendation = 'Many open tickets — consider execution-only mode.';
  } else {
    recommendation = 'Open tickets ready — thinking wheel may refine priorities if needed.';
  }

  return {
    recommendation,
    totalTickets: total,
    openCount:    open.length,
    doneCount:    done.length,
    nextTicket:   open[0]?.relPath ?? null,
  };
}

// ── execution-wheel status ───────────────────────────────────────────────────

/**
 * Derive execution-wheel status from the audit log tail.
 *
 * @param {Array<object>} auditEntries  Parsed JSONL entries (most-recent last)
 * @returns {{
 *   lastRunAt: string|null,
 *   lastTicketId: string|null,
 *   lastExitCode: number|null,
 *   lastDurationMs: number|null,
 *   recommendation: string,
 * }}
 */
export function executionWheelStatus(auditEntries) {
  // Find the most-recent claude-finish entry
  const finishes = auditEntries.filter((e) => e.event === 'claude-finish');
  const lastFinish = finishes.at(-1) ?? null;

  // Find the most-recent claude-start entry
  const starts = auditEntries.filter((e) => e.event === 'claude-start');
  const lastStart = starts.at(-1) ?? null;

  const lastRunAt     = lastFinish?.at ?? lastStart?.at ?? null;
  const lastTicketId  = lastFinish?.ticketId ?? lastStart?.ticketId ?? null;
  const lastExitCode  = lastFinish?.exitCode ?? null;
  const lastDurationMs = lastFinish?.durationMs ?? null;

  // Is there a start without a matching finish? (i.e. currently running)
  const inFlight = lastStart && (!lastFinish || lastStart.at > lastFinish.at);

  let recommendation;
  if (inFlight) {
    recommendation = 'Execution wheel appears to be running — wait for it to finish.';
  } else if (lastExitCode === 0) {
    recommendation = 'Last execution succeeded — safe to run again via ralph-loop.mjs once.';
  } else if (lastExitCode !== null) {
    recommendation = `Last execution exited ${lastExitCode} — review logs before re-running.`;
  } else {
    recommendation = 'No previous execution found — run ralph-loop.mjs once to start.';
  }

  return { lastRunAt, lastTicketId, lastExitCode, lastDurationMs, recommendation };
}

// ── combined status ──────────────────────────────────────────────────────────

/**
 * Build the full dual-wheel status report.
 *
 * @returns {{
 *   generatedAt: string,
 *   thinkingWheel: ReturnType<thinkingWheelStatus>,
 *   executionWheel: ReturnType<executionWheelStatus>,
 *   schedulingAdvice: string,
 * }}
 */
export function buildDualWheelStatus() {
  const tickets = loadQueue();
  const audit   = loadAuditTail();

  const think = thinkingWheelStatus(tickets);
  const exec  = executionWheelStatus(audit);

  // High-level scheduling advice
  let schedulingAdvice;
  const hasOpen = think.openCount > 0;
  const lastOk  = exec.lastExitCode === 0;

  if (!hasOpen && lastOk) {
    schedulingAdvice = 'thinking-only: all tickets done, generate new work.';
  } else if (!hasOpen && exec.lastExitCode === null) {
    schedulingAdvice = 'thinking-only: queue empty, scan and create initial tickets.';
  } else if (hasOpen && lastOk) {
    schedulingAdvice = 'execution-only: open tickets ready, run ralph-loop.mjs once.';
  } else if (hasOpen && exec.lastExitCode !== 0 && exec.lastExitCode !== null) {
    schedulingAdvice = 'think-then-exec: last run failed, refine tickets before retrying.';
  } else {
    schedulingAdvice = 'execution-only: open tickets available, run ralph-loop.mjs once.';
  }

  return {
    generatedAt: new Date().toISOString(),
    thinkingWheel: think,
    executionWheel: exec,
    schedulingAdvice,
  };
}

// ── CLI entry point ──────────────────────────────────────────────────────────

const status = buildDualWheelStatus();

if (jsonMode) {
  console.log(JSON.stringify(status, null, 2));
  process.exit(0);
}

// ── human-readable output ────────────────────────────────────────────────────

console.log(`[starwheel-dual-wheel-status] ${status.generatedAt}`);
console.log('');

console.log('🔭 THINKING WHEEL');
console.log(`  tickets total : ${status.thinkingWheel.totalTickets}`);
console.log(`  open          : ${status.thinkingWheel.openCount}`);
console.log(`  done          : ${status.thinkingWheel.doneCount}`);
console.log(`  next ticket   : ${status.thinkingWheel.nextTicket ?? '(none)'}`);
console.log(`  advice        : ${status.thinkingWheel.recommendation}`);
console.log('');

console.log('⚙️  EXECUTION WHEEL');
console.log(`  last run at   : ${status.executionWheel.lastRunAt ?? '(never)'}`);
console.log(`  last ticket   : ${status.executionWheel.lastTicketId ?? '(none)'}`);
console.log(`  last exit code: ${status.executionWheel.lastExitCode ?? '(none)'}`);
console.log(`  last duration : ${status.executionWheel.lastDurationMs != null ? `${status.executionWheel.lastDurationMs}ms` : '(none)'}`);
console.log(`  advice        : ${status.executionWheel.recommendation}`);
console.log('');

console.log(`📋 SCHEDULING ADVICE: ${status.schedulingAdvice}`);

process.exit(0);
