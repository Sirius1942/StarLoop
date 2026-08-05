#!/usr/bin/env node
/**
 * audit-summary.mjs — print recent audit events from ralph-loop.audit.jsonl.
 *
 * Usage:
 *   node bin/audit-summary.mjs [--last=<n>] [--event=<type>] [--json] [--instance-root=<path>]
 *
 * Prints ticketId, selectedTicket, event, exitCode, and timestamp for the
 * most recent N entries (default 20). Use --event to filter by event type
 * (e.g. claude-start, claude-finish, dry-run).
 *
 * --json emits a single-line JSON object: { schemaVersion, entries: [...] }
 * using the same summarised fields as the text output.
 *
 * --instance-root=<p>  StarLoop instance root (default: STARLOOP_INSTANCE_ROOT /
 *                      cwd, or RALPH_AUDIT_LOG for a direct log path override).
 *                      See .pb/design/starloop-framework-vs-instance.md.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
/** Framework package root (StarLoop repo). Never treat this as a business instance. */
const frameworkRoot = resolve(__dirname, '..');

const args = process.argv.slice(2);

function parseFlag(name, fallback) {
  const prefix = `--${name}=`;
  const value = args.find((arg) => arg.startsWith(prefix));
  return value ? value.slice(prefix.length) : fallback;
}

/** Instance root — same rules as ralph-loop.mjs (framework vs instance). */
const instanceRoot = resolve(
  parseFlag('instance-root', null)
  ?? process.env.STARLOOP_INSTANCE_ROOT
  ?? process.cwd(),
);
const auditLog = join(instanceRoot, 'logs', 'ralph-loop.audit.jsonl');

/**
 * Read and parse the JSONL audit log.
 * @returns {object[]} parsed log entries, oldest first
 */
export function readAuditLog(logPath = auditLog) {
  if (!existsSync(logPath)) return [];
  return readFileSync(logPath, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

/**
 * Summarise entries: pick only the fields useful for round reporting.
 * @param {object[]} entries
 * @returns {object[]}
 */
export function summariseEntries(entries) {
  return entries.map(({ at, event, ticketId, selectedTicket, exitCode }) => ({
    at,
    event,
    ticketId: ticketId ?? null,
    selectedTicket: selectedTicket ?? null,
    exitCode: exitCode ?? null,
  }));
}

// --- CLI entry point ---

const last = Number.parseInt(parseFlag('last', '20'), 10);
const eventFilter = parseFlag('event', null);
const jsonMode = args.includes('--json');

// Allow the audit log path to be overridden via environment variable (useful in tests).
const logPath = process.env.RALPH_AUDIT_LOG || auditLog;
const entries = readAuditLog(logPath);
const filtered = eventFilter ? entries.filter((e) => e.event === eventFilter) : entries;
const recent = filtered.slice(-last);
const summary = summariseEntries(recent);

if (jsonMode) {
  console.log(JSON.stringify({ schemaVersion: '1', entries: summary }));
} else if (summary.length === 0) {
  console.log('(no matching audit entries)');
} else {
  for (const row of summary) {
    const exitPart = row.exitCode !== null ? `  exitCode=${row.exitCode}` : '';
    const ticketPart = row.ticketId ? `  ticket=${row.ticketId}` : '';
    console.log(`[${row.at}] ${row.event}${ticketPart}${exitPart}  ${row.selectedTicket ?? ''}`);
  }
}
