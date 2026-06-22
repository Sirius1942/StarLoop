#!/usr/bin/env node
/**
 * starwheel-queue-draft.mjs — generate a human-readable draft plan for
 * creating a new 星轮 queue for a selected project.
 *
 * Usage:
 *   node bin/starwheel-queue-draft.mjs [--input=<recommendations.json>|<scanner-report.json>]
 *                                       [--root=<path>]
 *                                       [--project=<name>]
 *                                       [--json]
 *
 *   --input=<file>    Path to a previously-generated recommendations JSON
 *                     (array from starwheel-recommend) or scanner report JSON.
 *                     Mutually exclusive with --root.
 *   --root=<path>     Run starwheel-recommend live against this root.
 *                     Defaults to STARLOOP_PROJECTS_ROOT env var, or current
 *                     working directory if neither flag nor env var is set.
 *   --project=<name>  Select a project by name. Defaults to highest-ranked
 *                     safe candidate (good or caution).
 *   --json            Emit a JSON object instead of human-readable text.
 *
 * Output (human-readable):
 *   - Proposed queue directory name
 *   - Target project path (from scanner report / recommendation)
 *   - Safety notes (derived from category, warnings)
 *   - 1–3 initial software/tooling ticket titles
 *   - Verification commands
 *
 * Constraints:
 *   - Does NOT create directories or modify any target project.
 *   - Projects matching STARLOOP_EXCLUDE_PATTERN (env var) are excluded.
 *   - Exits 0 always (draft tool, not a linter).
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── argument parsing helper ───────────────────────────────────────────────────

function parseFlag(args, name, fallback = null) {
  const prefix = `--${name}=`;
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

// ── Project exclusion ─────────────────────────────────────────────────────────

/**
 * Projects matching this pattern are excluded from all recommendations.
 * Set STARLOOP_EXCLUDE_PATTERN env var to customise (regex string).
 */
const EXCLUDE_PATTERN = process.env.STARLOOP_EXCLUDE_PATTERN
  ? new RegExp(process.env.STARLOOP_EXCLUDE_PATTERN, 'i')
  : null;

/** For backward compatibility, P002 is excluded unless pattern is overridden. */
const P002_PATTERN = EXCLUDE_PATTERN ?? /^P002$/i;

// ── queue name derivation ─────────────────────────────────────────────────────

/**
 * Derive a safe queue directory name from a project name.
 * e.g. "My Cool Project" → "my-cool-project-starwheel"
 *
 * @param {string} project
 * @returns {string}
 */
export function deriveQueueName(project) {
  const slug = project
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug}-starwheel`;
}

// ── safety notes ──────────────────────────────────────────────────────────────

/**
 * Produce safety notes for a recommendation record.
 *
 * @param {{ category: string, warnings: string[], rationale: string }} rec
 * @returns {string[]}
 */
export function buildSafetyNotes(rec) {
  const notes = [];
  const { category, warnings = [] } = rec;

  if (category === 'good') {
    notes.push('Project is a strong candidate — low risk.');
  } else if (category === 'caution') {
    notes.push('Project needs attention before full queue setup.');
    for (const w of warnings.slice(0, 3)) {
      notes.push(`  ⚠ ${w}`);
    }
  } else {
    notes.push('Project is not recommended for a new queue at this time.');
    for (const w of warnings.slice(0, 3)) {
      notes.push(`  🚫 ${w}`);
    }
  }

  notes.push('This is a draft only — no directories will be created.');
  return notes;
}

// ── initial ticket suggestions ────────────────────────────────────────────────

/**
 * Produce 1–3 initial software/tooling ticket titles for a project.
 * Avoids deployment/business-outreach work.
 *
 * @param {{ project: string, suggestedTicket: string|null, signals: string[], warnings: string[] }} rec
 * @returns {string[]}
 */
export function buildInitialTickets(rec) {
  const { project, suggestedTicket, signals = [], warnings = [] } = rec;

  const tickets = [];

  // Primary suggestion from recommend layer (already safe)
  if (suggestedTicket) {
    tickets.push(suggestedTicket);
  }

  // Fill up to 3 additional safe suggestions based on gaps
  const hasClaude  = signals.some((s) => s.includes('CLAUDE.md'));
  const hasTests   = signals.some((s) => s.includes('test directory'));
  const hasReadme  = signals.some((s) => s.includes('README'));

  if (tickets.length < 3 && !hasClaude && !tickets.some((t) => /claude/i.test(t))) {
    tickets.push(`Add CLAUDE.md context document to ${project}`);
  }
  if (tickets.length < 3 && !hasTests && !tickets.some((t) => /test/i.test(t))) {
    tickets.push(`Add initial test suite to ${project}`);
  }
  if (tickets.length < 3 && !hasReadme && !tickets.some((t) => /readme/i.test(t))) {
    tickets.push(`Add README.md to ${project}`);
  }
  if (tickets.length < 3) {
    tickets.push(`Set up CI workflow for ${project}`);
  }

  // Ensure no deploy/outreach or excluded tickets slip through
  return tickets
    .filter((t) => !P002_PATTERN.test(t))
    .filter((t) => !/deploy|outreach|business launch/i.test(t))
    .slice(0, 3);
}

// ── verification commands ────────────────────────────────────────────────────

/**
 * Produce verification commands for the draft.
 *
 * @param {{ project: string, dir?: string }} rec
 * @param {string} queueName
 * @returns {string[]}
 */
export function buildVerificationCommands(rec, queueName) {
  const projectDir = rec.dir ?? `<path-to-${rec.project}>`;
  return [
    `ls "${projectDir}"`,
    `git -C "${projectDir}" status`,
    `echo "Queue name would be: ${queueName}"`,
    `node bin/starwheel-recommend.mjs --json | grep '"${rec.project}"'`,
  ];
}

// ── draft builder ─────────────────────────────────────────────────────────────

/**
 * Build a complete draft plan object for a selected recommendation.
 *
 * @param {{ rank: number, project: string, category: string, score: number,
 *            rationale: string, suggestedTicket: string|null,
 *            signals?: string[], warnings?: string[], dir?: string }} rec
 * @returns {{
 *   project: string,
 *   queueDirectoryName: string,
 *   targetProjectPath: string,
 *   safetyNotes: string[],
 *   initialTickets: string[],
 *   verificationCommands: string[],
 *   category: string,
 *   score: number,
 *   rationale: string,
 * }}
 */
export function buildDraft(rec) {
  const queueName = deriveQueueName(rec.project);
  return {
    project: rec.project,
    queueDirectoryName: queueName,
    targetProjectPath: rec.dir ?? `<path-to-${rec.project}>`,
    safetyNotes: buildSafetyNotes(rec),
    initialTickets: buildInitialTickets(rec),
    verificationCommands: buildVerificationCommands(rec, queueName),
    category: rec.category,
    score: rec.score,
    rationale: rec.rationale,
  };
}

// ── markdown export builder ───────────────────────────────────────────────────

/**
 * Render a draft plan as a human-readable Markdown document.
 *
 * Suitable for writing to a file with --output=<path> for approval/archival.
 * Does NOT create queue directories or modify any target project.
 *
 * @param {{ project: string, queueDirectoryName: string, targetProjectPath: string,
 *            rationale: string, safetyNotes: string[], initialTickets: string[],
 *            verificationCommands: string[], category: string, score: number }} draft
 * @returns {string}
 */
export function buildMarkdownExport(draft) {
  const lines = [];
  lines.push(`# Starwheel Queue Draft — ${draft.project}`);
  lines.push('');
  lines.push(`> Generated: ${new Date().toISOString()}  `);
  lines.push(`> Category: **${draft.category}**  Score: ${draft.score}`);
  lines.push('');
  lines.push('## Target Project');
  lines.push('');
  lines.push(`**Path:** \`${draft.targetProjectPath}\``);
  lines.push('');
  lines.push('## Proposed Queue Directory Name');
  lines.push('');
  lines.push(`\`${draft.queueDirectoryName}\``);
  lines.push('');
  lines.push('## Rationale');
  lines.push('');
  lines.push(draft.rationale);
  lines.push('');
  lines.push('## Safety Notes');
  lines.push('');
  for (const note of draft.safetyNotes) {
    lines.push(`- ${note}`);
  }
  lines.push('');
  lines.push('## Initial Ticket Titles');
  lines.push('');
  for (let i = 0; i < draft.initialTickets.length; i++) {
    lines.push(`${i + 1}. ${draft.initialTickets[i]}`);
  }
  lines.push('');
  lines.push('## Verification Commands');
  lines.push('');
  lines.push('```sh');
  for (const cmd of draft.verificationCommands) {
    lines.push(cmd);
  }
  lines.push('```');
  lines.push('');
  lines.push('---');
  lines.push('*This is a draft only — no directories have been created and no target project has been modified.*');
  return lines.join('\n');
}

// ── recommendation loading ────────────────────────────────────────────────────

/**
 * Load recommendations either from a JSON file or by running
 * starwheel-recommend live.
 *
 * Accepts both a recommendations array (from starwheel-recommend --json) and
 * a scanner report object (from starwheel-scanner --json).
 *
 * @param {{ inputPath?: string|null, root?: string|null }} opts
 * @returns {Array<object>}
 */
export function loadRecommendations({ inputPath: ip = null, root = null } = {}) {
  if (ip) {
    const abs = resolve(ip);
    if (!existsSync(abs)) {
      console.error(`[starwheel-queue-draft] ERROR: input file not found: ${abs}`);
      process.exit(1);
    }
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(abs, 'utf8'));
    } catch (err) {
      console.error(`[starwheel-queue-draft] ERROR: cannot parse JSON from ${abs}: ${err.message}`);
      process.exit(1);
    }

    // Accept either a recommendations array or a scanner report object
    if (Array.isArray(parsed)) return parsed;

    // It's a scanner report — pass it through starwheel-recommend
    const recommendPath = join(__dirname, 'starwheel-recommend.mjs');
    const result = spawnSync('node', [recommendPath, `--input=${abs}`, '--json'], {
      encoding: 'utf8',
      timeout: 30_000,
    });
    if (result.error || result.status !== 0) {
      const msg = result.error ? result.error.message : result.stderr;
      console.error(`[starwheel-queue-draft] ERROR: recommend failed: ${msg}`);
      process.exit(1);
    }
    try {
      return JSON.parse(result.stdout);
    } catch (err) {
      console.error(`[starwheel-queue-draft] ERROR: cannot parse recommend output: ${err.message}`);
      process.exit(1);
    }
  }

  // Run live
  const recommendPath = join(__dirname, 'starwheel-recommend.mjs');
  const recommendArgs = ['--json'];
  if (root) recommendArgs.push(`--root=${resolve(root)}`);

  const result = spawnSync('node', [recommendPath, ...recommendArgs], {
    encoding: 'utf8',
    timeout: 30_000,
  });

  if (result.error || result.status !== 0) {
    const msg = result.error ? result.error.message : result.stderr;
    console.error(`[starwheel-queue-draft] ERROR: recommend failed: ${msg}`);
    process.exit(1);
  }

  try {
    return JSON.parse(result.stdout);
  } catch (err) {
    console.error(`[starwheel-queue-draft] ERROR: cannot parse recommend output: ${err.message}`);
    process.exit(1);
  }
}

/**
 * Select a recommendation by project name or default to highest-ranked safe
 * candidate (good or caution).
 *
 * @param {Array<object>} recs
 * @param {string|null} projectName
 * @returns {object|null}
 */
export function selectRecommendation(recs, projectName = null) {
  // Exclude P002 at selection time too
  const safe = recs.filter((r) => !P002_PATTERN.test(r.project));

  if (projectName) {
    return safe.find((r) => r.project === projectName) ?? null;
  }

  // Default: highest-ranked good or caution (avoid is not suitable for a draft)
  return safe.find((r) => r.category === 'good' || r.category === 'caution') ?? null;
}

// ── CLI entry point ───────────────────────────────────────────────────────────

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) {
  const cliArgs    = process.argv.slice(2);
  const inputPath  = parseFlag(cliArgs, 'input');
  const rootArg    = parseFlag(cliArgs, 'root');
  const projectArg = parseFlag(cliArgs, 'project');
  const jsonMode   = cliArgs.includes('--json');
  const outputPath = parseFlag(cliArgs, 'output');

  const recommendations = loadRecommendations({
    inputPath: inputPath ? resolve(inputPath) : null,
    root: rootArg || process.cwd(),
  });

  const selected = selectRecommendation(recommendations, projectArg ?? null);

  if (!selected) {
    console.error('[starwheel-queue-draft] ERROR: no suitable project found');
    process.exit(1);
  }

  const draft = buildDraft(selected);

  if (jsonMode) {
    console.log(JSON.stringify(draft, null, 2));
    process.exit(0);
  }

  // ── --output: write Markdown to file ───────────────────────────────────────

  if (outputPath) {
    const absOutput = resolve(outputPath);
    const markdown  = buildMarkdownExport(draft);
    try {
      writeFileSync(absOutput, markdown, 'utf8');
    } catch (err) {
      console.error(`[starwheel-queue-draft] ERROR: cannot write to ${absOutput}: ${err.message}`);
      process.exit(1);
    }
    console.log(`[starwheel-queue-draft] Markdown draft written to: ${absOutput}`);
    process.exit(0);
  }

  // ── human-readable output ───────────────────────────────────────────────────

  console.log(`[starwheel-queue-draft] ${new Date().toISOString()}`);
  console.log(`  Draft plan for: ${draft.project}  (${draft.category}, score ${draft.score})`);
  console.log('');

  console.log('── Queue Directory Name ─────────────────────────────');
  console.log(`  ${draft.queueDirectoryName}`);
  console.log('');

  console.log('── Target Project Path ──────────────────────────────');
  console.log(`  ${draft.targetProjectPath}`);
  console.log('');

  console.log('── Rationale ────────────────────────────────────────');
  console.log(`  ${draft.rationale}`);
  console.log('');

  console.log('── Safety Notes ─────────────────────────────────────');
  for (const note of draft.safetyNotes) {
    console.log(`  ${note}`);
  }
  console.log('');

  console.log('── Initial Tickets (1–3) ────────────────────────────');
  for (let i = 0; i < draft.initialTickets.length; i++) {
    console.log(`  ${i + 1}. ${draft.initialTickets[i]}`);
  }
  console.log('');

  console.log('── Verification Commands ────────────────────────────');
  for (const cmd of draft.verificationCommands) {
    console.log(`  $ ${cmd}`);
  }
  console.log('');

  process.exit(0);
}
