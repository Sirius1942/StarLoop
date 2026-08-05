#!/usr/bin/env node
/**
 * check-completion.mjs — check whether a ticket meets its completion requirements.
 *
 * Usage:
 *   node bin/check-completion.mjs <ticketId|ticketPath> [--instance-root=<path>]
 *   node bin/check-completion.mjs 009
 *   node bin/check-completion.mjs doc/tickets/009-completion-checker-cli.md
 *
 * --instance-root=<p>  StarLoop instance root (default: STARLOOP_INSTANCE_ROOT /
 *                      cwd, or RALPH_TICKETS_DIR/RALPH_AUDIT_LOG for direct
 *                      path overrides). See .pb/design/starloop-framework-vs-instance.md.
 *
 * Exit codes:
 *   0 — all checks pass (PASS)
 *   1 — one or more checks fail (FAIL)
 *   2 — usage error
 *
 * Checks performed:
 *   1. ticket status is `done`
 *   2. audit log has a matching `claude-start` entry for this ticketId
 *   3. audit log has a matching `claude-finish` entry for this ticketId
 *   4. the `claude-finish` entry has exitCode === 0
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
/** Framework package root (StarLoop repo). Never treat this as a business instance. */
const frameworkRoot = resolve(__dirname, '..');

const earlyArgs = process.argv.slice(2);
function earlyFlag(name) {
  const prefix = `--${name}=`;
  const hit = earlyArgs.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

/** Instance root — same rules as ralph-loop.mjs (framework vs instance). */
const instanceRoot = resolve(
  earlyFlag('instance-root')
  ?? process.env.STARLOOP_INSTANCE_ROOT
  ?? process.cwd(),
);
const ticketsDir = join(instanceRoot, 'doc', 'tickets');
const defaultAuditLog = join(instanceRoot, 'logs', 'ralph-loop.audit.jsonl');

/**
 * Resolve a ticketId or path string to a canonical ticket id (e.g. "009").
 * Accepts: "009", "doc/tickets/009-foo.md", full absolute path.
 * @param {string} ref
 * @returns {string|null} ticket id or null if not found
 */
export function resolveTicketId(ref) {
  if (!ref) return null;

  // If it looks like a path (contains "/" or ends with .md), extract the numeric prefix.
  if (ref.includes('/') || ref.endsWith('.md')) {
    const basename = ref.split('/').pop().replace(/\.md$/, '');
    const match = basename.match(/^(\d+)/);
    return match ? match[1] : null;
  }

  // Plain id like "009" or "9"
  return ref.replace(/^0+/, '') || '0';
}

/**
 * Read front-matter key from a ticket file.
 * @param {string} content
 * @param {string} key
 * @returns {string|null}
 */
function getFrontMatterField(content, key) {
  if (!content.startsWith('---')) return null;
  const end = content.indexOf('\n---', 3);
  if (end === -1) return null;
  for (const line of content.slice(3, end).trim().split('\n')) {
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    if (line.slice(0, colonIdx).trim() === key) {
      return line.slice(colonIdx + 1).trim();
    }
  }
  return null;
}

/**
 * Find a ticket file by id.  Matches both "009" and "9" against filenames like "009-foo.md".
 * @param {string} id normalised ticket id string
 * @param {string} [dir]  directory to search; defaults to this queue's doc/tickets
 * @returns {string|null} absolute path or null
 */
export function findTicketPath(id, dir = ticketsDir) {
  if (!existsSync(dir)) return null;
  const numericId = Number.parseInt(id, 10);
  const files = readdirSync(dir).filter((f) => f.endsWith('.md'));
  for (const f of files) {
    const prefix = f.split('-')[0]; // e.g. "009"
    if (Number.parseInt(prefix, 10) === numericId) {
      return join(dir, f);
    }
  }
  return null;
}

/**
 * Read and parse the JSONL audit log.
 * @param {string} logPath
 * @returns {object[]}
 */
export function readAuditEntries(logPath) {
  if (!existsSync(logPath)) return [];
  return readFileSync(logPath, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => { try { return JSON.parse(line); } catch { return null; } })
    .filter(Boolean);
}

/**
 * Derive a machine-readable evidence state from completed checks.
 *
 * States:
 *   audited-pass       — ticket is done, audit start+finish present, exitCode=0
 *   historical-no-audit — ticket is done but no matching audit entries exist;
 *                         predates Claude audit log (not a true failure)
 *   audited-fail       — ticket is done, audit finish present but exitCode≠0
 *   fail               — ticket missing / not done, or other structural failure
 *
 * @param {boolean} isDone
 * @param {boolean} hasStart
 * @param {object|undefined} finishEntry
 * @returns {'audited-pass'|'historical-no-audit'|'audited-fail'|'fail'}
 */
export function deriveEvidenceState(isDone, hasStart, finishEntry) {
  if (!isDone) return 'fail';
  // Done but no audit traces at all → historical gap, not a true failure
  if (!hasStart && !finishEntry) return 'historical-no-audit';
  // Has a finish entry — determine by exit code
  if (finishEntry) {
    return finishEntry.exitCode === 0 ? 'audited-pass' : 'audited-fail';
  }
  // Has start but no finish (partial audit — treat as historical gap)
  return 'historical-no-audit';
}

/**
 * Run all completion checks for a ticket.
 * @param {string} ticketId  — normalised id, e.g. "009"
 * @param {object} opts
 * @param {string} [opts.auditLog]    — override audit log path
 * @param {string} [opts.ticketsDir]  — override tickets directory (for cross-queue use)
 * @returns {{ pass: boolean, evidenceState: string, checks: Array<{name: string, pass: boolean, detail: string}> }}
 */
export function checkCompletion(ticketId, { auditLog = defaultAuditLog, ticketsDir: ticketsDirOverride } = {}) {
  const checks = [];

  // --- Check 1: ticket file exists and status === done ---
  const ticketPath = findTicketPath(ticketId, ticketsDirOverride);
  if (!ticketPath) {
    checks.push({ name: 'ticket-exists', pass: false, detail: `No ticket file found for id ${ticketId}` });
    return { pass: false, evidenceState: 'fail', checks };
  }
  const ticketContent = readFileSync(ticketPath, 'utf8');
  const status = getFrontMatterField(ticketContent, 'status');
  const isDone = status === 'done';
  checks.push({
    name: 'status-done',
    pass: isDone,
    detail: `ticket status = ${JSON.stringify(status)}`,
  });

  // --- Check 2 & 3 & 4: audit log entries ---
  const entries = readAuditEntries(auditLog);
  // Match by ticketId field; the stored id may be "009" while our normalised id is "9" (or vice versa).
  const numericId = Number.parseInt(ticketId, 10);
  const forTicket = entries.filter((e) => e.ticketId !== undefined && e.ticketId !== null && Number.parseInt(e.ticketId, 10) === numericId);

  const startEntry = forTicket.find((e) => e.event === 'claude-start');
  checks.push({
    name: 'audit-claude-start',
    pass: !!startEntry,
    detail: startEntry ? `found at ${startEntry.at}` : 'no claude-start entry with matching ticketId',
  });

  const finishEntry = forTicket.filter((e) => e.event === 'claude-finish').pop();
  checks.push({
    name: 'audit-claude-finish',
    pass: !!finishEntry,
    detail: finishEntry ? `found at ${finishEntry.at}` : 'no claude-finish entry with matching ticketId',
  });

  const exitOk = finishEntry?.exitCode === 0;
  checks.push({
    name: 'finish-exit-code-0',
    pass: exitOk,
    detail: finishEntry ? `exitCode = ${finishEntry.exitCode}` : 'no claude-finish to check',
  });

  const evidenceState = deriveEvidenceState(isDone, !!startEntry, finishEntry);
  return { pass: checks.every((c) => c.pass), evidenceState, checks };
}

// --- CLI entry point (only runs when this file is the entry script) ---

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (!isMain) { /* imported as a module — skip CLI */ }
else {

const cliArgs = process.argv.slice(2);
const jsonFlag = cliArgs.includes('--json');
const positional = cliArgs.filter((a) => !a.startsWith('--'));
const ref = positional[0];

if (!ref) {
  console.error('Usage: check-completion.mjs [--json] <ticketId|ticketPath>');
  process.exit(2);
}

const ticketId = resolveTicketId(ref);
if (!ticketId) {
  console.error(`Could not resolve ticket id from: ${ref}`);
  process.exit(2);
}

const auditLog = process.env.RALPH_AUDIT_LOG || defaultAuditLog;
const ticketsDirOverride = process.env.RALPH_TICKETS_DIR || undefined;
const { pass, evidenceState, checks } = checkCompletion(ticketId, { auditLog, ticketsDir: ticketsDirOverride });

if (jsonFlag) {
  console.log(JSON.stringify({ ticketId, pass, evidenceState, checks, auditLog }));
} else {
  const label = pass ? 'PASS' : 'FAIL';
  console.log(`[${label}] ticket ${ticketId}  evidenceState=${evidenceState}`);
  for (const c of checks) {
    const icon = c.pass ? '✓' : '✗';
    console.log(`  ${icon} ${c.name}: ${c.detail}`);
  }
}

process.exit(pass ? 0 : 1);
}
