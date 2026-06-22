#!/usr/bin/env node
/**
 * starwheel-planning-candidate.mjs — surface 1-3 concrete next-ticket
 * candidates for the Starwheel thinking wheel.
 *
 * Usage:
 *   node bin/starwheel-planning-candidate.mjs [--input=<scanner-report.json>]
 *                                              [--root=<path>]
 *                                              [--limit=<1-3>]
 *                                              [--json]
 *
 *   --input=<file>   Path to a previously-generated scanner JSON report.
 *                    Mutually exclusive with --root.
 *   --root=<path>    Run the scanner live against this directory root.
 *                    Defaults to STARLOOP_PROJECTS_ROOT env var, or current
 *                    working directory if neither flag nor env var is set.
 *   --limit=<n>      Maximum candidates to emit (1–3, default 3).
 *   --json           Emit a JSON array instead of human-readable text.
 *
 * Behaviour:
 *   - Read-only: never creates tickets or writes files.
 *   - Skips projects matching STARLOOP_EXCLUDE_PATTERN (env var) and avoid-category projects.
 *   - Prefers software-development improvements over business/commercialisation work.
 *   - Each candidate includes: title, rationale, safety notes, and suggested
 *     verification commands.
 *
 * Exits 0 always (reporting tool, not a linter).
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import { buildRecommendations, loadReport } from './starwheel-recommend.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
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
const limit     = Math.max(1, Math.min(3, Number.parseInt(limitRaw, 10) || 3));

// ── safety-note builder ──────────────────────────────────────────────────────

/**
 * Produce a human-readable safety note for a candidate recommendation.
 * Always flags that this is read-only and excluded projects are filtered.
 *
 * @param {{ project: string, category: string, suggestedTicket: string|null }} rec
 * @returns {string}
 */
export function buildSafetyNote(rec) {
  const parts = [
    'read-only scan — no files written',
    'excluded projects filtered (set STARLOOP_EXCLUDE_PATTERN to customise)',
  ];

  if (rec.category === 'caution') {
    parts.push('project has gaps; review warnings before creating a ticket');
  }

  if (rec.suggestedTicket && /\btest\b/i.test(rec.suggestedTicket)) {
    parts.push('verify existing tests pass before adding more');
  }

  return parts.join('; ');
}

// ── verification command builder ─────────────────────────────────────────────

/**
 * Suggest verification shell commands for a candidate.
 *
 * @param {{ project: string, score: number }} rec
 * @param {{ root: string }} opts
 * @returns {string[]}
 */
export function buildVerifyCommands(rec, { root } = {}) {
  const scannerPath = join(__dirname, 'starwheel-scanner.mjs');
  const queueRoot   = join(__dirname, '..');

  const cmds = [
    `node ${scannerPath} --root=${root ?? DEFAULT_ROOT} --json`,
    `cd ${queueRoot} && npm test`,
  ];

  return cmds;
}

// ── candidate builder ────────────────────────────────────────────────────────

/**
 * Build up to `limit` planning candidates from a scanner report.
 * Only good and caution projects are included; avoid projects are skipped.
 *
 * @param {{ projects: Array<object> }} report  Parsed scanner JSON report
 * @param {{ limit?: number, root?: string|null }} opts
 * @returns {Array<{
 *   rank: number,
 *   project: string,
 *   category: string,
 *   score: number,
 *   rationale: string,
 *   candidateTitle: string,
 *   safetyNote: string,
 *   verifyCommands: string[],
 * }>}
 */
export function buildCandidates(report, { limit: lim = 3, root = null } = {}) {
  const recs = buildRecommendations(report);

  // Keep only actionable projects (not avoid) and cap at `lim`
  const actionable = recs
    .filter((r) => r.category !== 'avoid' && r.suggestedTicket !== null)
    .slice(0, lim);

  return actionable.map((r, i) => ({
    rank:           i + 1,
    project:        r.project,
    category:       r.category,
    score:          r.score,
    rationale:      r.rationale,
    candidateTitle: r.suggestedTicket,
    safetyNote:     buildSafetyNote(r),
    verifyCommands: buildVerifyCommands(r, { root }),
  }));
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

  const candidates = buildCandidates(report, {
    limit,
    root: rootArg ? resolve(rootArg) : DEFAULT_ROOT,
  });

  if (jsonMode) {
    console.log(JSON.stringify(candidates, null, 2));
    process.exit(0);
  }

  // ── human-readable output ───────────────────────────────────────────────────

  const CATEGORY_LABEL = {
    good:    '✅ good',
    caution: '⚠️  caution',
  };

  console.log(`[starwheel-planning-candidate] ${new Date().toISOString()}`);
  console.log(`  ${candidates.length} planning candidate(s)  (excluded projects filtered; avoid skipped; limit=${limit})`);
  console.log('');

  if (candidates.length === 0) {
    console.log('  No actionable candidates found. Run starwheel-scanner with a broader root or review the queue.');
    process.exit(0);
  }

  for (const c of candidates) {
    console.log(`${c.rank}. ${c.project}  [${CATEGORY_LABEL[c.category] ?? c.category}]  score ${c.score}`);
    console.log(`   ${c.rationale}`);
    console.log(`   → "${c.candidateTitle}"`);
    console.log(`   safety : ${c.safetyNote}`);
    console.log(`   verify :`);
    for (const cmd of c.verifyCommands) {
      console.log(`     $ ${cmd}`);
    }
    console.log('');
  }

  process.exit(0);
}
