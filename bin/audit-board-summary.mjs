#!/usr/bin/env node
/**
 * audit-board-summary.mjs — read-only command: read recent audit log entries
 * and, when AI Agent GitHub evidence is available, produce a compact
 * board-ready summary.
 *
 * Summary fields (per ticket pair):
 *   ticketId, claudeExitCode, gateVerdict, changedFileCount, riskCount,
 *   validationEvidenceKeys, timestamp
 *
 * Usage:
 *   node bin/audit-board-summary.mjs [--last=<n>] [--ticket=<id>] [--json] [--instance-root=<path>]
 *
 * This command never writes files, pushes to remotes, or makes network requests.
 * It does not modify STARWHEEL_BOARD.md; board refresh scripts may pipe its
 * output there if they choose to do so.
 *
 * --instance-root=<p>  StarLoop instance root (default: STARLOOP_INSTANCE_ROOT /
 *                      cwd). See .pb/design/starloop-framework-vs-instance.md.
 *
 * Pipeline reference (cron / board refresh):
 *   package -> gate -> evidence -> audit-board-summary -> STARWHEEL_BOARD.md
 */

import { existsSync, readFileSync } from 'node:fs';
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
const auditLog = join(instanceRoot, 'logs', 'ralph-loop.audit.jsonl');

// ── public helpers ─────────────────────────────────────────────────────────────

/**
 * Read and parse the JSONL audit log.
 * Returns entries oldest-first; invalid lines are silently dropped.
 * @param {string} [logPath]
 * @returns {object[]}
 */
export function readAuditEntries(logPath = auditLog) {
  if (!existsSync(logPath)) return [];
  return readFileSync(logPath, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      try { return JSON.parse(line); }
      catch { return null; }
    })
    .filter(Boolean);
}

/**
 * Pair claude-start / claude-finish entries by selectedTicket, newest pair first.
 * Unpaired starts are kept with null finishEntry.
 *
 * @param {object[]} entries
 * @returns {Array<{start: object, finish: object|null}>}
 */
export function pairAuditEntries(entries) {
  // Walk forward; track the last seen start for each ticket path.
  const startMap = new Map();  // selectedTicket -> start entry
  const pairs = [];

  for (const entry of entries) {
    const key = entry.selectedTicket ?? entry.ticketId ?? '__unknown__';
    if (entry.event === 'claude-start') {
      startMap.set(key, entry);
    } else if (entry.event === 'claude-finish') {
      const start = startMap.get(key) ?? null;
      pairs.push({ start: start ?? entry, finish: entry });
      startMap.delete(key);
    }
  }

  // Unpaired starts (no finish yet)
  for (const [, start] of startMap) {
    pairs.push({ start, finish: null });
  }

  // Newest first (by finish timestamp, fallback to start)
  pairs.sort((a, b) => {
    const ta = a.finish?.at ?? a.start?.at ?? '';
    const tb = b.finish?.at ?? b.start?.at ?? '';
    return tb.localeCompare(ta);
  });

  return pairs;
}

/**
 * Build a compact board summary row from a paired audit entry.
 *
 * Evidence keys (validationEvidenceKeys) are inferred from the stdoutPreview
 * of the finish entry when available, or reported as [].
 *
 * Stable JSON contract (downstream agents should rely on these keys):
 *   ticketId            — numeric string ticket identifier, e.g. "044"
 *   selectedTicket      — raw selectedTicket path from the audit entry
 *   timestamp           — ISO 8601 finish (or start) timestamp
 *   exitCode            — stable alias for claudeExitCode (number|null)
 *   claudeExitCode      — backward-compatible alias for exitCode
 *   gateVerdict         — "PASS" | "FAIL" | "PENDING"
 *   evidenceState       — 'audited-pass' | 'audited-fail' | 'historical-no-audit'
 *   alertFlag           — true when exitCode is non-zero; false otherwise (including PENDING)
 *   assignee            — identity string from --assignee / RALPH_ASSIGNEE, or null
 *   agentId             — stable alias for assignee
 *   changedFileCount    — heuristic count of changed file paths in preview
 *   riskCount           — heuristic count of "risk" mentions in preview
 *   validationEvidenceKeys — ["npmTest", "gitDiffCheck"] as found in preview
 *   summaryText         — human-readable one-line summary for reports
 *
 * @param {{ start: object, finish: object|null }} pair
 * @returns {{
 *   ticketId: string,
 *   selectedTicket: string,
 *   timestamp: string,
 *   exitCode: number|null,
 *   claudeExitCode: number|null,
 *   gateVerdict: 'PASS'|'FAIL'|'PENDING',
 *   evidenceState: 'audited-pass'|'audited-fail'|'historical-no-audit',
 *   alertFlag: boolean,
 *   assignee: string|null,
 *   agentId: string|null,
 *   changedFileCount: number,
 *   riskCount: number,
 *   validationEvidenceKeys: string[],
 *   summaryText: string,
 * }}
 */
export function buildBoardRow(pair) {
  const finish = pair.finish;
  const start = pair.start;

  const claudeExitCode = (finish && typeof finish.exitCode === 'number') ? finish.exitCode : null;
  // exitCode is the stable alias; claudeExitCode kept for backward compatibility
  const exitCode = claudeExitCode;
  const gateVerdict = claudeExitCode === 0 ? 'PASS' : claudeExitCode === null ? 'PENDING' : 'FAIL';
  // alertFlag: true when a finish entry exists and exitCode is non-zero
  const alertFlag = claudeExitCode !== null && claudeExitCode !== 0;

  // Extract ticket id: try ticketId field, then parse from selectedTicket path
  let ticketId = finish?.ticketId ?? start?.ticketId ?? '';
  const selectedTicket = finish?.selectedTicket ?? start?.selectedTicket ?? '';
  if (!ticketId) {
    const m = selectedTicket.match(/(\d{3,})/);
    if (m) ticketId = m[1];
  }

  // assignee: prefer finish entry (written since ticket 048), fall back to start
  const assignee = finish?.assignee ?? start?.assignee ?? null;
  // agentId is the stable alias for assignee
  const agentId = assignee;

  // changedFileCount: count lines starting with file paths in stdoutPreview
  const preview = finish?.stdoutPreview ?? '';
  const changedFileCount = countChangedFiles(preview);

  // riskCount: count lines containing 'risk' in the preview (heuristic)
  const riskCount = countRiskNotes(preview);

  // validationEvidenceKeys: look for known gate evidence keys in the preview
  const validationEvidenceKeys = extractEvidenceKeys(preview);

  const timestamp = finish?.at ?? start?.at ?? new Date().toISOString();

  // evidenceState: classify audit coverage so readers can distinguish audited-pass
  // from historical gaps without reading the full batch-status JSON.
  //   audited-pass         — finish present and exitCode === 0
  //   audited-fail         — finish present and exitCode !== 0
  //   historical-no-audit  — no finish entry (start-only or no audit at all)
  const evidenceState = finish
    ? (claudeExitCode === 0 ? 'audited-pass' : 'audited-fail')
    : 'historical-no-audit';

  // summaryText: one-line human-readable summary for board reports
  const evStr = validationEvidenceKeys.length > 0 ? ` evidence=[${validationEvidenceKeys.join(',')}]` : '';
  const exitStr = exitCode !== null ? ` exit=${exitCode}` : '';
  const assigneeStr = assignee ? ` assignee=${assignee}` : '';
  const summaryText =
    `ticket=${ticketId || '?'} verdict=${gateVerdict}${exitStr} files=${changedFileCount} risks=${riskCount} state=${evidenceState}${evStr}${assigneeStr}`;

  return {
    ticketId,
    selectedTicket,
    timestamp,
    exitCode,
    claudeExitCode,
    gateVerdict,
    evidenceState,
    alertFlag,
    assignee,
    agentId,
    changedFileCount,
    riskCount,
    validationEvidenceKeys,
    summaryText,
  };
}

// ── helpers ────────────────────────────────────────────────────────────────────

/**
 * Heuristically count changed file mentions in a stdoutPreview string.
 * Looks for patterns like "bin/foo.mjs", "doc/tickets/xxx.md", etc.
 * @param {string} text
 * @returns {number}
 */
export function countChangedFiles(text) {
  if (!text) return 0;
  // Match path-like tokens: word chars + slashes + dots, at least one slash
  const matches = text.match(/(?:^|\s)([\w./\-]+\/[\w./\-]+)/gm);
  if (!matches) return 0;
  // Deduplicate; filter out timestamps and markdown noise
  const files = new Set(
    matches
      .map((m) => m.trim())
      .filter((m) => !m.startsWith('http') && m.split('/').length >= 2 && !m.includes('T') && !/\d{4}-\d{2}-\d{2}/.test(m)),
  );
  return files.size;
}

/**
 * Count risk-note lines in the preview (contains the word 'risk' case-insensitively).
 * @param {string} text
 * @returns {number}
 */
export function countRiskNotes(text) {
  if (!text) return 0;
  return (text.match(/risk/gi) ?? []).length;
}

/**
 * Extract validation evidence keys from the preview text.
 * Looks for known key names: npmTest, gitDiffCheck, npm test, git diff --check.
 * @param {string} text
 * @returns {string[]}
 */
export function extractEvidenceKeys(text) {
  if (!text) return [];
  const keys = [];
  if (/npm test/i.test(text)) keys.push('npmTest');
  if (/git diff --check/i.test(text)) keys.push('gitDiffCheck');
  return [...new Set(keys)];
}

// ── CLI entry point ────────────────────────────────────────────────────────────

const IS_MAIN = process.argv[1] && process.argv[1].endsWith('audit-board-summary.mjs');

if (IS_MAIN) {
  const cliArgs = process.argv.slice(2);

  function parseFlag(name, fallback) {
    const prefix = `--${name}=`;
    const value = cliArgs.find((a) => a.startsWith(prefix));
    return value ? value.slice(prefix.length) : fallback;
  }

  const last = Number.parseInt(parseFlag('last', '20'), 10) || 20;
  const ticketFilter = parseFlag('ticket', null);
  const jsonMode = cliArgs.includes('--json');

  const entries = readAuditEntries();

  if (entries.length === 0) {
    if (jsonMode) {
      process.stdout.write(JSON.stringify({ schemaVersion: '1', rows: [], message: 'no audit entries found' }, null, 2) + '\n');
    } else {
      process.stdout.write('(no audit entries found)\n');
    }
    process.exit(0);
  }

  let pairs = pairAuditEntries(entries);

  if (ticketFilter) {
    pairs = pairs.filter((p) => {
      const tp = p.finish?.selectedTicket ?? p.start?.selectedTicket ?? '';
      const id = p.finish?.ticketId ?? p.start?.ticketId ?? '';
      return tp.includes(ticketFilter) || id === ticketFilter;
    });
  }

  const rows = pairs.slice(0, last).map(buildBoardRow);

  if (jsonMode) {
    process.stdout.write(JSON.stringify({ schemaVersion: '1', rows }, null, 2) + '\n');
  } else {
    process.stdout.write('[audit-board-summary] AI Agent Evidence Audit Summary\n\n');
    if (rows.length === 0) {
      process.stdout.write('  (no matching entries)\n\n');
    } else {
      for (const row of rows) {
        const exit = row.claudeExitCode !== null ? ` exit=${row.claudeExitCode}` : '';
        const ev = row.validationEvidenceKeys.length > 0 ? ` evidence=[${row.validationEvidenceKeys.join(',')}]` : '';
        const id = row.assignee ? ` assignee=${row.assignee}` : '';
        process.stdout.write(
          `  [${row.timestamp}] ticket=${row.ticketId || '?'}  verdict=${row.gateVerdict}${exit}` +
          `  files=${row.changedFileCount}  risks=${row.riskCount}${ev}${id}\n`,
        );
      }
    }
    process.stdout.write('\n');
    process.stdout.write('  Cron pipeline: package -> gate -> evidence -> audit-board-summary -> STARWHEEL_BOARD.md\n\n');
  }

  process.exit(0);
}
