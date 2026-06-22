#!/usr/bin/env node
/**
 * starwheel-recommend.mjs — convert starwheel-scanner output into ranked
 * next-step recommendations for 星轮.
 *
 * Usage:
 *   node bin/starwheel-recommend.mjs [--input=<scanner-report.json>] [--root=<path>] [--json]
 *
 *   --input=<file>   Path to a previously-generated scanner JSON report.
 *                    Mutually exclusive with --root.
 *   --root=<path>    Run the scanner live against this directory root.
 *                    Defaults to STARLOOP_PROJECTS_ROOT env var, or current
 *                    working directory if neither flag nor env var is set.
 *   --json           Emit a JSON array instead of human-readable text.
 *
 * Output per project (ranked):
 *   - project name, category, score
 *   - why it is suitable / risky (one sentence derived from signals/warnings)
 *   - suggested first ticket title (safe software/tooling ticket)
 *
 * Filters:
 *   - Projects matching STARLOOP_EXCLUDE_PATTERN (env var regex) are excluded.
 *   - Only good/caution categories receive ticket suggestions;
 *     avoid-category projects appear in the list but are marked skip.
 *
 * Exits 0 always (reporting tool, not a linter).
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = process.env.STARLOOP_PROJECTS_ROOT ?? null;

// ── argument parsing ─────────────────────────────────────────────────────────

const args = process.argv.slice(2);

function parseFlag(name, fallback = null) {
  const prefix = `--${name}=`;
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

const inputPath = parseFlag('input');
const rootArg   = parseFlag('root');
const jsonMode  = args.includes('--json');

// ── Exclusion pattern ─────────────────────────────────────────────────────────

/**
 * Build the current exclusion pattern from the STARLOOP_EXCLUDE_PATTERN env var.
 * Read at call time so that tests can set the env var after module load.
 * Example: STARLOOP_EXCLUDE_PATTERN='^(demo|poc|archived-.*)$'
 * @returns {RegExp|null}
 */
function getExcludePattern() {
  return process.env.STARLOOP_EXCLUDE_PATTERN
    ? new RegExp(process.env.STARLOOP_EXCLUDE_PATTERN, 'i')
    : null;
}

// ── ticket suggestion logic ──────────────────────────────────────────────────

/**
 * Derive a concise, safe first-ticket title for a project record.
 * Avoids external deployment/business outreach work.
 *
 * @param {{ project: string, category: string, signals: string[], warnings: string[] }} rec
 * @returns {string}
 */
export function suggestTicket(rec) {
  const { project, signals, warnings } = rec;
  const hasReadme  = signals.some((s) => s.includes('README'));
  const hasClaude  = signals.some((s) => s.includes('CLAUDE.md'));
  const hasTests   = signals.some((s) => s.includes('test directory'));
  const hasManifest = signals.some((s) => /package\.json|pyproject|Cargo\.toml|pom\.xml|go\.mod|Gemfile/.test(s));
  const missingReadme   = warnings.some((w) => w.includes('no README'));
  const missingManifest = warnings.some((w) => w.includes('no package manifest'));
  const notGit     = warnings.some((w) => w.includes('not a git repository'));

  if (missingReadme)   return `Add README.md to ${project}`;
  if (missingManifest) return `Add package manifest to ${project}`;
  if (notGit)          return `Initialize git repository in ${project}`;
  if (!hasClaude)      return `Add CLAUDE.md context document to ${project}`;
  if (!hasTests)       return `Add initial test suite to ${project}`;
  if (hasReadme && hasManifest && hasTests && hasClaude)
    return `Audit and improve code quality in ${project}`;
  return `Review and document ${project} internals`;
}

/**
 * Build a one-sentence suitability/risk rationale for a project record.
 *
 * @param {{ category: string, signals: string[], warnings: string[], score: number }} rec
 * @returns {string}
 */
export function buildRationale(rec) {
  const { category, signals, warnings, score } = rec;

  if (category === 'good') {
    const highlights = signals.slice(0, 3).join(', ');
    return `Strong candidate (score ${score}): ${highlights || 'multiple positive signals'}.`;
  }

  if (category === 'caution') {
    const top = warnings.slice(0, 2).join('; ');
    return `Usable but needs attention (score ${score}): ${top || 'minor gaps detected'}.`;
  }

  // avoid
  const top = warnings.slice(0, 2).join('; ');
  return `Not recommended (score ${score}): ${top || 'insufficient structure'}.`;
}

// ── recommendation builder ───────────────────────────────────────────────────

/**
 * Convert a scanner report object into a ranked recommendation list.
 *
 * @param {{ projects: Array<object> }} report  Parsed scanner JSON report
 * @returns {Array<{
 *   rank: number,
 *   project: string,
 *   category: string,
 *   score: number,
 *   rationale: string,
 *   suggestedTicket: string|null,
 * }>}
 */
export function buildRecommendations(report) {
  if (!report || !Array.isArray(report.projects)) {
    throw new Error('Invalid scanner report: missing "projects" array');
  }

  // Filter excluded projects and sort: good → caution → avoid, then by score desc
  const ORDER = { good: 0, caution: 1, avoid: 2 };
  const excludePattern = getExcludePattern();
  const filtered = report.projects
    .filter((p) => !excludePattern || !excludePattern.test(p.project))
    .sort((a, b) =>
      (ORDER[a.category] - ORDER[b.category]) || (b.score - a.score),
    );

  return filtered.map((p, i) => ({
    rank: i + 1,
    project: p.project,
    category: p.category,
    score: p.score,
    rationale: buildRationale(p),
    suggestedTicket: p.category !== 'avoid' ? suggestTicket(p) : null,
  }));
}

// ── report loading ────────────────────────────────────────────────────────────

/**
 * Load a scanner report either from a JSON file or by running the scanner
 * live against the given root.
 *
 * @param {{ inputPath?: string|null, root?: string|null }} opts
 * @returns {{ projects: Array<object> }}
 */
export function loadReport({ inputPath: ip = null, root = null } = {}) {
  if (ip) {
    const abs = resolve(ip);
    if (!existsSync(abs)) {
      console.error(`[starwheel-recommend] ERROR: input file not found: ${abs}`);
      process.exit(1);
    }
    try {
      return JSON.parse(readFileSync(abs, 'utf8'));
    } catch (err) {
      console.error(`[starwheel-recommend] ERROR: cannot parse JSON from ${abs}: ${err.message}`);
      process.exit(1);
    }
  }

  // Run scanner live
  const scannerPath = join(__dirname, 'starwheel-scanner.mjs');
  const scannerArgs = ['--json'];
  if (root) scannerArgs.push(`--root=${resolve(root)}`);

  const result = spawnSync('node', [scannerPath, ...scannerArgs], {
    encoding: 'utf8',
    timeout: 30_000,
  });

  if (result.error || result.status !== 0) {
    const msg = result.error ? result.error.message : result.stderr;
    console.error(`[starwheel-recommend] ERROR: scanner failed: ${msg}`);
    process.exit(1);
  }

  try {
    return JSON.parse(result.stdout);
  } catch (err) {
    console.error(`[starwheel-recommend] ERROR: cannot parse scanner output: ${err.message}`);
    process.exit(1);
  }
}

// ── CLI entry point ───────────────────────────────────────────────────────────
// Guard so this module can be safely imported by other scripts without
// triggering a live scan or process.exit().

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
  const report = loadReport({
    inputPath: inputPath ? resolve(inputPath) : null,
    root: rootArg || DEFAULT_ROOT,
  });

  const recommendations = buildRecommendations(report);

  if (jsonMode) {
    console.log(JSON.stringify(recommendations, null, 2));
    process.exit(0);
  }

  // ── human-readable text output ──────────────────────────────────────────────

  const CATEGORY_LABEL = {
    good:    '✅ good',
    caution: '⚠️  caution',
    avoid:   '🚫 avoid',
  };

  console.log(`[starwheel-recommend] ${new Date().toISOString()}`);
  console.log(`  ${recommendations.length} project(s) ranked  (commercialisation work excluded)`);
  console.log('');

  for (const rec of recommendations) {
    console.log(`${rec.rank}. ${rec.project}  [${CATEGORY_LABEL[rec.category] ?? rec.category}]  score ${rec.score}`);
    console.log(`   ${rec.rationale}`);
    if (rec.suggestedTicket) {
      console.log(`   → ${rec.suggestedTicket}`);
    } else {
      console.log(`   → (no ticket suggested — skip this project for now)`);
    }
    console.log('');
  }

  process.exit(0);
}
