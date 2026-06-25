#!/usr/bin/env node
/**
 * starwheel-agent.mjs — AI Agent 星轮编排器
 *
 * Chains multiple claude -p sub-calls to autonomously run the full thinking-wheel
 * pipeline: scan → recommend → plan → create tickets.
 *
 * Each step has a focused prompt and writes its result to an intermediate JSON file
 * in logs/.agent-work/ so the pipeline is observable and resumable.
 *
 * Usage:
 *   node bin/starwheel-agent.mjs [options]
 *
 * Options:
 *   --root=<path>        Projects root to scan (default: STARLOOP_PROJECTS_ROOT)
 *   --steps=<s1,s2,...>  Comma-separated steps to run: scan,recommend,plan,create
 *                        Default: all four steps
 *   --limit=<n>          Max candidates to surface (default 3)
 *   --dry-run            Print prompts without invoking claude
 *   --work-dir=<path>    Intermediate files directory (default: logs/.agent-work/)
 *   --json               Print final summary as JSON
 *   --clean              Remove the work-dir before starting
 */

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const isMain = fileURLToPath(import.meta.url) === resolve(process.argv[1]);

// ── helpers ───────────────────────────────────────────────────────────────────

function slugify(title) {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function parseFlag(argv, name, fallback) {
  const prefix = `--${name}=`;
  const v = argv.find((a) => a.startsWith(prefix));
  return v ? v.slice(prefix.length) : fallback;
}

function hasFlag(argv, name) {
  return argv.includes(`--${name}`);
}

/**
 * Invoke `claude -p <prompt>` and return { exitCode, stdout, stderr }.
 * When dryRun=true, prints the prompt and returns a mock success.
 */
function callClaude(prompt, { dryRun = false, cwd = rootDir, label = 'claude' } = {}) {
  if (dryRun) {
    console.log(`\n[dry-run] ${label}`);
    console.log('─'.repeat(60));
    console.log(prompt);
    console.log('─'.repeat(60));
    return { exitCode: 0, stdout: '', stderr: '' };
  }

  process.stdout.write(`[agent] ${label} … `);
  const result = spawnSync('claude', ['-p', prompt], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 300_000,
  });
  const exitCode = result.status ?? 1;
  process.stdout.write(exitCode === 0 ? 'ok\n' : `FAILED (exit ${exitCode})\n`);
  return { exitCode, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

/** Write JSON to file, creating parent dirs as needed. */
function saveJson(filePath, data) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n');
}

/** Read and parse JSON from file; returns null on error. */
function loadJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

// ── Step definitions ──────────────────────────────────────────────────────────

/**
 * Step 1 — scan
 *
 * Asks Claude Code to run starwheel-scanner.mjs and return the result as JSON.
 * Output: scanner-report.json
 */
function buildScanPrompt(root, workDir) {
  const rootClause = root
    ? `The projects root to scan is: ${root}`
    : 'No projects root provided — scan the StarLoop repository itself as the single project.';

  return `## Role
You are the scan phase of the StarLoop AI agent. Your job is to analyse the project root and produce a machine-readable scan report.

## Task
1. Run: node bin/starwheel-scanner.mjs --json --root="${root ?? rootDir}"
   If the command fails or the root does not exist, scan the StarLoop repository at ${rootDir} instead.
2. Capture the JSON output.
3. Write the JSON output (and nothing else) to the file: ${join(workDir, 'scanner-report.json')}

## Constraints
- Do NOT modify any project files.
- Do NOT run git push or any network command.
- Write ONLY to ${workDir}/*.json files.
- ${rootClause}

## Done signal
Print exactly one line: SCAN_DONE`;
}

/**
 * Step 2 — recommend
 *
 * Reads scanner-report.json, runs starwheel-recommend.mjs, writes recommendations.json.
 */
function buildRecommendPrompt(workDir, limit) {
  return `## Role
You are the recommend phase of the StarLoop AI agent.

## Input
Read the scan report: ${join(workDir, 'scanner-report.json')}

## Task
1. Run: node bin/starwheel-recommend.mjs --json --input="${join(workDir, 'scanner-report.json')}"
2. Capture the JSON output (array of recommendation objects).
3. Keep only the top ${limit} entries by rank.
4. Write the filtered JSON array to: ${join(workDir, 'recommendations.json')}

## Constraints
- Do NOT modify any project files outside ${workDir}.
- Do NOT run git push or any network command.

## Done signal
Print exactly one line: RECOMMEND_DONE`;
}

/**
 * Step 3 — plan
 *
 * Reads recommendations.json, runs starwheel-planning-candidate.mjs, writes queue-draft.json.
 */
function buildPlanPrompt(workDir, limit) {
  return `## Role
You are the plan phase of the StarLoop AI agent.

## Input
Read recommendations: ${join(workDir, 'recommendations.json')}

## Task
1. Run: node bin/starwheel-planning-candidate.mjs --json --input="${join(workDir, 'recommendations.json')}" --limit=${limit}
2. Capture the JSON output (array of planning candidate objects).
3. Write the output to: ${join(workDir, 'queue-draft.json')}

## Constraints
- Do NOT modify any project files outside ${workDir}.
- Do NOT create ticket files yet — that is the next step.
- Do NOT run git push or any network command.

## Done signal
Print exactly one line: PLAN_DONE`;
}

/**
 * Step 4 — create
 *
 * Reads queue-draft.json, calls ticket-generator.mjs for each candidate (deduplicating
 * by checking existing ticket IDs). Writes agent-run-summary.json.
 */
function buildCreatePrompt(workDir, existingSlugs = new Set()) {
  const skipClause = existingSlugs.size > 0
    ? '\n\nThe following ticket title slugs already exist and MUST be skipped: ' + [...existingSlugs].join(', ')
    : '';
  return `## Role
You are the create phase of the StarLoop AI agent. Your job is to materialise planned tickets.

## Input
Read the planning candidates: ${join(workDir, 'queue-draft.json')}

## Task
1. For each candidate in the array:
   a. Check if a ticket with a matching title already exists under ${join(rootDir, 'doc/tickets/')} by searching file names and H1 headings. If a very similar ticket already exists, SKIP it.
   b. If no duplicate: run node bin/ticket-generator.mjs --title="<candidateTitle>" --priority=<rank * 10> --requirements="<safetyNote and rationale>"
2. Collect the paths of all newly created ticket files.
3. Write a summary JSON to: ${join(workDir, 'agent-run-summary.json')}
   Format:
   {
     "created": ["doc/tickets/NNN-slug.md", ...],
     "skipped": ["duplicate title", ...],
     "at": "<ISO timestamp>"
   }

## Constraints
- Write ticket files ONLY under ${join(rootDir, 'doc/tickets/')}.
- Do NOT modify existing tickets.
- Do NOT run git push or any network command.
- Do NOT execute any ticket — ticket execution is the execution wheel's job.${skipClause}

## Done signal
Print exactly one line: CREATE_DONE`;
}

// ── Main pipeline ─────────────────────────────────────────────────────────────

/**
 * Run the agent pipeline.
 * @param {object} opts
 * @param {string|null} opts.root
 * @param {string[]} opts.steps
 * @param {number} opts.limit
 * @param {boolean} opts.dryRun
 * @param {string} opts.workDir
 * @returns {{ exitCode: number, summary: object|null }}
 */
export async function runAgent({ root = null, steps, limit = 3, dryRun = false, workDir } = {}) {
  mkdirSync(workDir, { recursive: true });

  const allSteps = ['scan', 'recommend', 'plan', 'create'];
  const runSteps = steps ?? allSteps;

  const prompts = {
    scan:      () => buildScanPrompt(root, workDir),
    recommend: () => buildRecommendPrompt(workDir, limit),
    plan:      () => buildPlanPrompt(workDir, limit),
    create:    () => buildCreatePrompt(workDir),
  };

  // Pre-compute existing ticket slugs for JS-layer dedup before create step.
  const ticketsDir = join(rootDir, 'doc', 'tickets');
  const existingSlugs = new Set();
  if (existsSync(ticketsDir)) {
    for (const name of readdirSync(ticketsDir)) {
      if (!name.endsWith('.md')) continue;
      try {
        const text = readFileSync(join(ticketsDir, name), 'utf8');
        const m = text.replace(/^---[\s\S]*?---\n/, '').match(/^#\s+(.+)/m);
        if (m) existingSlugs.add(slugify(m[1].trim()));
      } catch { /* non-fatal */ }
    }
  }
  // Override the create prompt builder to pass in existing slugs.
  prompts.create = () => buildCreatePrompt(workDir, existingSlugs);

  for (const step of allSteps) {
    if (!runSteps.includes(step)) continue;

    const prompt = prompts[step]();
    const { exitCode, stdout, stderr } = callClaude(prompt, {
      dryRun,
      label: `starwheel-agent/${step}`,
    });

    if (!dryRun) {
      // Save per-step stdout for debugging
      saveJson(join(workDir, `${step}-output.json`), { step, exitCode, stdout, stderr });
    }

    if (exitCode !== 0) {
      process.stderr.write(`[agent] step ${step} failed (exit ${exitCode})\n`);
      return { exitCode, summary: null };
    }
  }

  const summary = loadJson(join(workDir, 'agent-run-summary.json'));
  return { exitCode: 0, summary };
}

// ── CLI entry point ───────────────────────────────────────────────────────────

if (isMain) {
  const argv = process.argv.slice(2);

  const root = parseFlag(argv, 'root', process.env.STARLOOP_PROJECTS_ROOT ?? null);
  const stepsRaw = parseFlag(argv, 'steps', null);
  const steps = stepsRaw ? stepsRaw.split(',').map((s) => s.trim()) : null;
  const limit = Number.parseInt(parseFlag(argv, 'limit', '3'), 10);
  const dryRun = hasFlag(argv, 'dry-run');
  const jsonOut = hasFlag(argv, 'json');
  const clean = hasFlag(argv, 'clean');
  const ts = parseFlag(argv, 'run-id', String(process.hrtime.bigint()).slice(-10));
  const defaultWorkDir = join(rootDir, 'logs', '.agent-work', 'run-' + ts);
  const workDir = resolve(parseFlag(argv, 'work-dir', defaultWorkDir));

  if (clean && existsSync(workDir)) {
    rmSync(workDir, { recursive: true });
    process.stdout.write(`[agent] cleaned work dir: ${workDir}\n`);
  }

  if (!dryRun) {
    process.stdout.write(`[agent] work dir: ${workDir}\n`);
    if (root) process.stdout.write(`[agent] projects root: ${root}\n`);
  }

  const { exitCode, summary } = await runAgent({ root, steps, limit, dryRun, workDir });

  if (jsonOut) {
    console.log(JSON.stringify(summary ?? { exitCode }, null, 2));
  } else if (summary) {
    console.log('\n[agent] done.');
    if (summary.created?.length) {
      console.log(`  created tickets: ${summary.created.join(', ')}`);
    }
    if (summary.skipped?.length) {
      console.log(`  skipped (duplicate): ${summary.skipped.join(', ')}`);
    }
  }

  process.exit(exitCode);
}
