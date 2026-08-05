#!/usr/bin/env node
/**
 * starwheel-run-mode.mjs — select and report the Starwheel dual-wheel run mode.
 *
 * Modes:
 *   thinking   Read/write planning only: inspect queue, produce a recommended
 *              planning action or ticket draft command.  Must NOT call Claude
 *              Code or modify target projects.
 *   execution  Report the exact execution command for the next open ticket and
 *              optionally perform a safe dry-run via ./bin/ralph-loop.mjs once.
 *   auto       Choose thinking when the queue is fully done; execution when an
 *              open ticket exists.
 *
 * Usage:
 *   node bin/starwheel-run-mode.mjs [thinking|execution|auto] [--dry-run] [--json] [--instance-root=<path>]
 *
 * Options:
 *   --dry-run             In execution mode, print the ralph-loop command instead of
 *                         running it.  Has no effect in thinking mode.
 *   --json                Emit a JSON object instead of human-readable text.
 *   --instance-root=<p>   StarLoop instance root (default: STARLOOP_INSTANCE_ROOT /
 *                         cwd). See .pb/design/starloop-framework-vs-instance.md —
 *                         tickets/audit are read from the instance root; only the
 *                         ralph-loop.mjs script path itself comes from this
 *                         framework package's own directory.
 *
 * Reads (all local, no network):
 *   - <instance-root>/doc/tickets/*.md            → queue state
 *   - <instance-root>/logs/ralph-loop.audit.jsonl → last execution evidence
 *
 * Exits 0 on success, 1 on error.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
/** Framework package root (StarLoop repo) — where bin/ralph-loop.mjs lives. */
const frameworkRoot = resolve(__dirname, '..');

// ── argument parsing ─────────────────────────────────────────────────────────

const cliArgs  = process.argv.slice(2);
const rawMode  = cliArgs.find((a) => ['thinking', 'execution', 'auto'].includes(a)) ?? 'auto';
const jsonMode = cliArgs.includes('--json');
const dryRun   = cliArgs.includes('--dry-run');

function earlyFlag(name) {
  const prefix = `--${name}=`;
  const hit = cliArgs.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

/** Instance root — same rules as ralph-loop.mjs (framework vs instance). */
const instanceRoot = resolve(
  earlyFlag('instance-root')
  ?? process.env.STARLOOP_INSTANCE_ROOT
  ?? process.cwd(),
);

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

/** Load and summarise all tickets from <instance-root>/doc/tickets/. */
function loadQueue() {
  const ticketsDir = join(instanceRoot, 'doc', 'tickets');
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
        relPath:  relative(instanceRoot, path),
      };
    })
    .sort((a, b) => b.priority - a.priority || a.relPath.localeCompare(b.relPath));
}

// ── mode resolution ───────────────────────────────────────────────────────────

/**
 * Resolve the effective run mode given the raw mode string and queue state.
 *
 * @param {'thinking'|'execution'|'auto'} mode
 * @param {Array<{status: string}>} tickets
 * @returns {'thinking'|'execution'}
 */
export function resolveMode(mode, tickets) {
  if (mode === 'thinking' || mode === 'execution') return mode;
  // auto: choose execution when at least one open ticket exists, otherwise thinking
  const hasOpen = tickets.some((t) => t.status === 'open');
  return hasOpen ? 'execution' : 'thinking';
}

// ── thinking mode ─────────────────────────────────────────────────────────────

/**
 * Build the thinking-mode report without executing anything.
 *
 * @param {Array<{id: string, status: string, priority: number, relPath: string}>} tickets
 * @returns {{ mode: 'thinking', action: string, details: string }}
 */
export function buildThinkingReport(tickets) {
  const open  = tickets.filter((t) => t.status === 'open');
  const done  = tickets.filter((t) => t.status === 'done');
  const total = tickets.length;

  let action;
  let details;

  if (total === 0) {
    action  = 'scan-and-generate';
    details = 'Queue is empty. Run starwheel-scanner.mjs and starwheel-queue-draft.mjs to generate initial tickets.';
  } else if (open.length === 0) {
    action  = 'plan-next-work';
    details = `All ${done.length} ticket(s) are done. Scan projects for new opportunities or review roadmap priorities.`;
  } else if (open.length >= 5) {
    action  = 'prioritize-queue';
    details = `${open.length} open tickets. Consider trimming or re-prioritizing before the next execution run.`;
  } else {
    const next = open[0];
    action  = 'review-next-ticket';
    details = `${open.length} open ticket(s). Next: ${next.relPath} (id=${next.id}, priority=${next.priority}). Review and refine if needed before execution.`;
  }

  return { mode: 'thinking', action, details };
}

// ── execution mode ────────────────────────────────────────────────────────────

/**
 * Build the execution-mode report and optionally run the dry-run.
 *
 * The execution path is always ./bin/ralph-loop.mjs once (optionally --dry-run).
 *
 * @param {Array<{id: string, status: string, relPath: string}>} tickets
 * @param {{ dryRun?: boolean }} opts
 * @returns {{ mode: 'execution', command: string, nextTicket: string|null, dryRunOutput: string|null }}
 */
export function buildExecutionReport(tickets, { dryRun: dry = false } = {}) {
  const open      = tickets.filter((t) => t.status === 'open');
  const nextTicket = open[0]?.relPath ?? null;

  const ralphPath = join(frameworkRoot, 'bin', 'ralph-loop.mjs');
  const baseCmd   = `node ${relative(process.cwd(), ralphPath)} once`;
  const command   = dry ? `${baseCmd} --dry-run` : baseCmd;

  let dryRunOutput = null;

  if (dry && nextTicket) {
    // Run ralph-loop against THIS instance, not the framework package —
    // explicit --instance-root, cwd set to instanceRoot (see
    // .pb/design/starloop-framework-vs-instance.md).
    const result = spawnSync('node', [ralphPath, 'once', '--dry-run', `--instance-root=${instanceRoot}`], {
      cwd: instanceRoot,
      encoding: 'utf8',
    });
    dryRunOutput = result.stdout || result.stderr || '';
  }

  return { mode: 'execution', command, nextTicket, dryRunOutput };
}

// ── main ──────────────────────────────────────────────────────────────────────

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) {
  const tickets        = loadQueue();
  const effectiveMode  = resolveMode(rawMode, tickets);

  let report;
  if (effectiveMode === 'thinking') {
    report = buildThinkingReport(tickets);
  } else {
    report = buildExecutionReport(tickets, { dryRun });
  }

  const output = {
    schemaVersion: '1',
    resolvedMode: effectiveMode,
    requestedMode: rawMode,
    ...report,
  };

  if (jsonMode) {
    console.log(JSON.stringify(output, null, 2));
    process.exit(0);
  }

  // ── human-readable output ───────────────────────────────────────────────────

  console.log(`[starwheel-run-mode] resolved=${effectiveMode}  requested=${rawMode}`);
  console.log('');

  if (effectiveMode === 'thinking') {
    console.log('🔭 THINKING MODE');
    console.log(`  action  : ${report.action}`);
    console.log(`  details : ${report.details}`);
  } else {
    console.log('⚙️  EXECUTION MODE');
    console.log(`  next ticket : ${report.nextTicket ?? '(none — queue empty)'}`);
    console.log(`  command     : ${report.command}`);
    if (report.dryRunOutput) {
      console.log('');
      console.log('-- dry-run output --');
      console.log(report.dryRunOutput);
    }
  }

  process.exit(0);
}
