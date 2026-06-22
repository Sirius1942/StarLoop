#!/usr/bin/env node
/**
 * starwheel-planning-ticket-draft.mjs — convert top Starwheel planning
 * candidates into ready-to-review ticket draft Markdown.
 *
 * Usage:
 *   node bin/starwheel-planning-ticket-draft.mjs [--input=<scanner-report.json>]
 *                                                 [--root=<path>]
 *                                                 [--limit=<n>]
 *                                                 [--limit <n>]
 *                                                 [--json]
 *
 *   --input=<file>   Path to a previously-generated scanner JSON report.
 *                    Mutually exclusive with --root.
 *   --root=<path>    Run the scanner live against this directory root.
 *                    Defaults to STARLOOP_PROJECTS_ROOT env var, or current
 *                    working directory if neither flag nor env var is set.
 *   --limit=<n>      Maximum ticket drafts to generate (default 3).
 *   --json           Emit a JSON array instead of human-readable text.
 *
 * Output (text): one Markdown ticket draft per candidate, directly copyable
 * into a new ticket file. Includes: candidate project, suggested ticket title,
 * rationale, safety notes, and verification commands.
 *
 * Output (JSON): machine-readable array with the same essential fields.
 *
 * Constraints:
 *   - Read-only: never creates directories or modifies any project.
 *   - Projects matching STARLOOP_EXCLUDE_PATTERN (env var) and avoid-category projects are excluded.
 *   - Does not push, deploy, delete data, or touch credentials.
 *
 * Exits 0 always (draft tool, not a linter).
 */

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

import { buildCandidates } from './starwheel-planning-candidate.mjs';
import { loadReport } from './starwheel-recommend.mjs';

const DEFAULT_ROOT = process.env.STARLOOP_PROJECTS_ROOT ?? null;

// ── argument parsing ─────────────────────────────────────────────────────────

const args = process.argv.slice(2);

function parseFlag(name, fallback = null) {
  const prefix = `--${name}=`;
  const eqHit = args.find((a) => a.startsWith(prefix));
  if (eqHit) return eqHit.slice(prefix.length);

  // Also handle space-separated form: --limit 3
  const flagIdx = args.indexOf(`--${name}`);
  if (flagIdx !== -1 && flagIdx + 1 < args.length && !args[flagIdx + 1].startsWith('--')) {
    return args[flagIdx + 1];
  }

  return fallback;
}

const inputPath = parseFlag('input');
const rootArg   = parseFlag('root');
const jsonMode  = args.includes('--json');
const limitRaw  = parseFlag('limit', '3');
const limit     = Math.max(1, Number.parseInt(limitRaw, 10) || 3);

// ── ticket-draft builder ─────────────────────────────────────────────────────

/**
 * Convert a planning candidate into a ticket draft record.
 *
 * @param {{
 *   rank: number,
 *   project: string,
 *   category: string,
 *   score: number,
 *   rationale: string,
 *   candidateTitle: string,
 *   safetyNote: string,
 *   verifyCommands: string[],
 * }} candidate
 * @returns {{
 *   project: string,
 *   ticketTitle: string,
 *   rationale: string,
 *   safetyNotes: string,
 *   verificationCommands: string[],
 * }}
 */
export function buildTicketDraft(candidate) {
  return {
    project:              candidate.project,
    ticketTitle:          candidate.candidateTitle,
    rationale:            candidate.rationale,
    safetyNotes:          candidate.safetyNote,
    verificationCommands: candidate.verifyCommands,
  };
}

/**
 * Build ticket drafts from a scanner report.
 * Reuses buildCandidates from starwheel-planning-candidate; no ranking rules
 * are duplicated here.
 *
 * @param {{ projects: Array<object> }} report  Parsed scanner JSON report
 * @param {{ limit?: number, root?: string|null }} opts
 * @returns {Array<{
 *   project: string,
 *   ticketTitle: string,
 *   rationale: string,
 *   safetyNotes: string,
 *   verificationCommands: string[],
 * }>}
 */
export function buildTicketDrafts(report, { limit: lim = 3, root = null } = {}) {
  const candidates = buildCandidates(report, { limit: lim, root });
  return candidates.map(buildTicketDraft);
}

/**
 * Render a single ticket draft as human-readable Markdown text.
 * The output is directly copyable into a future ticket file.
 *
 * @param {{
 *   project: string,
 *   ticketTitle: string,
 *   rationale: string,
 *   safetyNotes: string,
 *   verificationCommands: string[],
 * }} draft
 * @returns {string}
 */
export function renderTicketDraftText(draft) {
  const lines = [];
  lines.push(`# Ticket Draft: ${draft.ticketTitle}`);
  lines.push('');
  lines.push(`**Project:** ${draft.project}`);
  lines.push('');
  lines.push('## Rationale');
  lines.push('');
  lines.push(draft.rationale);
  lines.push('');
  lines.push('## Safety Notes');
  lines.push('');
  lines.push(draft.safetyNotes);
  lines.push('');
  lines.push('## Verification Commands');
  lines.push('');
  lines.push('```sh');
  for (const cmd of draft.verificationCommands) {
    lines.push(cmd);
  }
  lines.push('```');
  return lines.join('\n');
}

// ── CLI entry point ───────────────────────────────────────────────────────────
// Guard so this module can be safely imported by tests without triggering
// a live scan or process.exit().

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
  const report = loadReport({
    inputPath: inputPath ? resolve(inputPath) : null,
    root: rootArg || DEFAULT_ROOT,
  });

  const drafts = buildTicketDrafts(report, {
    limit,
    root: rootArg ? resolve(rootArg) : DEFAULT_ROOT,
  });

  if (jsonMode) {
    console.log(JSON.stringify(drafts, null, 2));
    process.exit(0);
  }

  // ── human-readable output ──────────────────────────────────────────────────

  console.log(`[starwheel-planning-ticket-draft] ${new Date().toISOString()}`);
  console.log(`  ${drafts.length} ticket draft(s)  (excluded projects filtered; avoid skipped; limit=${limit})`);
  console.log('');

  if (drafts.length === 0) {
    console.log('  No actionable candidates found. Run starwheel-scanner with a broader root or review the queue.');
    process.exit(0);
  }

  for (const draft of drafts) {
    console.log('─'.repeat(60));
    console.log(renderTicketDraftText(draft));
    console.log('');
  }

  process.exit(0);
}
