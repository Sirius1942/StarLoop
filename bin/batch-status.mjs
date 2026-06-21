#!/usr/bin/env node
/**
 * batch-status.mjs — scan all known loop queues in the Bumblebee workspace
 * and print a concise status report.
 *
 * Usage:
 *   node bin/batch-status.mjs [--json] [--completion] [--workspace=<path>]
 *
 * Output fields per queue:
 *   name         loop directory name
 *   done         number of done tickets
 *   open         number of open tickets
 *   nextTicket   relative path of the highest-priority open ticket, or null
 *   auditLog     path to ralph-loop.audit.jsonl (may not exist yet)
 *   completion   (only with --completion) latest done-ticket completion evidence,
 *                or null if no done ticket / audit is available
 *
 * Exit codes:
 *   0 — success
 *   1 — no loop directories found
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCompletion, resolveTicketId } from './check-completion.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const defaultWorkspace = resolve(__dirname, '..', '..');

const args = process.argv.slice(2);

function parseFlag(name, fallback) {
  const prefix = `--${name}=`;
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

function hasFlag(name) {
  return args.includes(`--${name}`);
}

// ---------------------------------------------------------------------------
// Core helpers (exported for tests)
// ---------------------------------------------------------------------------

/**
 * Read front-matter from markdown and return a flat key→value map.
 * @param {string} text
 * @returns {Record<string,string>}
 */
export function parseFrontMatter(text) {
  if (!text.startsWith('---')) return {};
  const end = text.indexOf('\n---', 3);
  if (end === -1) return {};
  const fields = {};
  for (const line of text.slice(3, end).trim().split('\n')) {
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    fields[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  return fields;
}

/**
 * Find the filename of the latest (highest numeric prefix) done ticket in a loop dir.
 * Returns null if no done tickets exist.
 * @param {string} ticketsDir  absolute path
 * @returns {string|null} filename (e.g. "009-foo.md") or null
 */
export function getLatestDoneTicketFile(ticketsDir) {
  if (!existsSync(ticketsDir)) return null;
  const doneFiles = readdirSync(ticketsDir)
    .filter((f) => f.endsWith('.md'))
    .filter((f) => {
      try {
        const text = readFileSync(join(ticketsDir, f), 'utf8');
        return (parseFrontMatter(text).status ?? '') === 'done';
      } catch { return false; }
    })
    .sort(); // alphabetical = numeric prefix order; last entry = highest id
  return doneFiles.length > 0 ? doneFiles[doneFiles.length - 1] : null;
}

/**
 * Get completion evidence for the latest done ticket in a loop directory.
 * Returns an object with { ticketId, pass, evidenceState, failedChecks } or null when unavailable.
 * @param {string} loopDir   absolute path
 * @returns {{ ticketId: string, pass: boolean, evidenceState: string, failedChecks: string[] }|null}
 */
export function getCompletionEvidence(loopDir) {
  const ticketsDir = join(loopDir, 'doc', 'tickets');
  const auditLog = join(loopDir, 'logs', 'ralph-loop.audit.jsonl');

  const latestFile = getLatestDoneTicketFile(ticketsDir);
  if (!latestFile) return null;

  const ticketId = resolveTicketId(latestFile);
  if (!ticketId) return null;

  try {
    const { pass, evidenceState, checks } = checkCompletion(ticketId, { auditLog, ticketsDir });
    const failedChecks = checks.filter((c) => !c.pass).map((c) => c.name);
    return { ticketId, pass, evidenceState, failedChecks };
  } catch {
    return null;
  }
}

/**
 * Scan a single loop directory and return its status summary.
 * @param {string} loopDir   absolute path
 * @param {{ includeCompletion?: boolean }} [opts]
 * @returns {{ name: string, done: number, open: number, nextTicket: string|null, auditLog: string, completion?: object|null }}
 */
export function scanLoop(loopDir, { includeCompletion = false } = {}) {
  const name = loopDir.split('/').pop();
  const ticketsDir = join(loopDir, 'doc', 'tickets');
  const auditLog = join(loopDir, 'logs', 'ralph-loop.audit.jsonl');

  let done = 0;
  let open = 0;
  let nextTicket = null;
  // Track candidates sorted by priority desc, then filename asc
  const openTickets = [];

  if (existsSync(ticketsDir)) {
    const files = readdirSync(ticketsDir)
      .filter((f) => f.endsWith('.md'))
      .sort(); // alphabetical = numeric prefix order

    for (const file of files) {
      const text = readFileSync(join(ticketsDir, file), 'utf8');
      const fm = parseFrontMatter(text);
      const status = fm.status ?? 'unknown';
      const priority = Number.parseInt(fm.priority ?? '0', 10);
      if (status === 'done') {
        done += 1;
      } else if (status === 'open') {
        open += 1;
        openTickets.push({ file, priority });
      }
    }

    if (openTickets.length > 0) {
      // Sort: highest priority first, ties broken by filename
      openTickets.sort((a, b) => b.priority - a.priority || a.file.localeCompare(b.file));
      nextTicket = `doc/tickets/${openTickets[0].file}`;
    }
  }

  const result = { name, done, open, nextTicket, auditLog };
  if (includeCompletion) {
    result.completion = getCompletionEvidence(loopDir);
  }
  return result;
}

/**
 * Discover all `*-loop` directories inside workspaceDir.
 * @param {string} workspaceDir
 * @returns {string[]} absolute paths
 */
export function findLoopDirs(workspaceDir) {
  if (!existsSync(workspaceDir)) return [];
  return readdirSync(workspaceDir)
    .filter((entry) => entry.endsWith('-loop'))
    .map((entry) => join(workspaceDir, entry))
    .filter((p) => existsSync(join(p, 'doc', 'tickets')));
}

/**
 * Build the full report for all loops in the workspace.
 * @param {string} workspaceDir
 * @param {{ includeCompletion?: boolean }} [opts]
 * @returns {object[]}
 */
export function buildReport(workspaceDir, { includeCompletion = false } = {}) {
  const dirs = findLoopDirs(workspaceDir);
  return dirs.map((d) => scanLoop(d, { includeCompletion }));
}

// ---------------------------------------------------------------------------
// CLI entry point
// ---------------------------------------------------------------------------

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) {
  const workspace = parseFlag('workspace', defaultWorkspace);
  const useJson = hasFlag('json');
  const useCompletion = hasFlag('completion');

  const report = buildReport(workspace, { includeCompletion: useCompletion });

  if (report.length === 0) {
    process.stderr.write(`No loop directories found under: ${workspace}\n`);
    process.exit(1);
  }

  if (useJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    for (const q of report) {
      const next = q.nextTicket ?? '—';
      let line = `[${q.name}]  open=${q.open}  done=${q.done}  next=${next}  audit=${q.auditLog}`;
      if (useCompletion) {
        if (q.completion === null) {
          line += '  completion=unavailable';
        } else {
          const status = q.completion.pass ? 'PASS' : 'FAIL';
          const state = q.completion.evidenceState ?? 'unknown';
          line += `  completion=${status}(ticket=${q.completion.ticketId},state=${state})`;
        }
      }
      console.log(line);
    }
  }
}
