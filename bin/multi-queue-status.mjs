#!/usr/bin/env node
/**
 * multi-queue-status.mjs — summarize multiple Starwheel queues into one stable JSON document.
 *
 * Usage:
 *   node bin/multi-queue-status.mjs [--json] [--workspace=<path>] [--queues=<p1,p2,...>]
 *
 * Stable top-level keys: schemaVersion, generatedAt, rootDir, queues, totals, nextActions
 *
 * Each queue row: name, path, counts, nextTicket, latestEvidence, health
 *   - counts: { total, open, done, other }
 *   - latestEvidence: last entry in logs/ralph-loop.audit.jsonl, or null
 *   - health: "ok" | "has_open" | "missing"
 *
 * nextActions lists queues with open tickets sorted by highest open-ticket priority,
 * and is an empty array when all queues are clear.
 *
 * Default behavior is read-only.
 *
 * Stage 2 control-plane integration:
 *   Use `--json` to get machine-consumable output. A future Starwheel homepage
 *   can poll this script via:
 *     node bin/multi-queue-status.mjs --json
 *   and render `summary.queues` as a table, `summary.totals` as a badge row,
 *   and `summary.nextActions[0]` as the highlighted next action.
 *
 * Exit codes:
 *   0 — success
 *   1 — no queue directories found
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
 * Read YAML-style front-matter from markdown and return a flat key→value map.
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
 * Read the last JSONL entry from a queue's audit log.
 * Returns null when the log is absent, empty, or unparseable.
 * @param {string} loopDir  absolute path to the queue root
 * @returns {object|null}
 */
export function readLatestEvidence(loopDir) {
  const auditLog = join(loopDir, 'logs', 'ralph-loop.audit.jsonl');
  if (!existsSync(auditLog)) return null;
  try {
    const lines = readFileSync(auditLog, 'utf8').trimEnd().split('\n').filter(Boolean);
    if (lines.length === 0) return null;
    return JSON.parse(lines[lines.length - 1]);
  } catch {
    return null;
  }
}

/**
 * Scan a single queue directory and return its status row.
 * Reads ticket front-matter directly (same source as `ralph-loop.mjs status`).
 *
 * @param {string} queuePath  path to the queue root (absolute or relative)
 * @returns {{ name, path, counts, nextTicket, latestEvidence, health, _maxOpenPriority }}
 */
export function scanQueue(queuePath) {
  const absPath = resolve(queuePath);
  const name = absPath.split('/').pop();
  const ticketsDir = join(absPath, 'doc', 'tickets');

  if (!existsSync(absPath) || !existsSync(ticketsDir)) {
    return {
      name,
      path: absPath,
      counts: { total: 0, open: 0, done: 0, other: 0 },
      nextTicket: null,
      latestEvidence: null,
      health: 'missing',
      _maxOpenPriority: -Infinity,
    };
  }

  let total = 0;
  let open = 0;
  let done = 0;
  let other = 0;
  let maxOpenPriority = -Infinity;
  const openTickets = [];

  const files = readdirSync(ticketsDir).filter((f) => f.endsWith('.md')).sort();
  for (const file of files) {
    const text = readFileSync(join(ticketsDir, file), 'utf8');
    const fm = parseFrontMatter(text);
    const status = fm.status ?? 'unknown';
    const priority = Number.parseInt(fm.priority ?? '0', 10);
    total += 1;
    if (status === 'done') {
      done += 1;
    } else if (status === 'open') {
      open += 1;
      openTickets.push({ file, priority });
      if (priority > maxOpenPriority) maxOpenPriority = priority;
    } else {
      other += 1;
    }
  }

  // Highest priority first; ties broken alphabetically by filename.
  openTickets.sort((a, b) => b.priority - a.priority || a.file.localeCompare(b.file));

  return {
    name,
    path: absPath,
    counts: { total, open, done, other },
    nextTicket: openTickets.length > 0 ? `doc/tickets/${openTickets[0].file}` : null,
    latestEvidence: readLatestEvidence(absPath),
    health: open > 0 ? 'has_open' : 'ok',
    _maxOpenPriority: open > 0 ? maxOpenPriority : -Infinity,
  };
}

/**
 * Auto-discover all `*-loop` queue directories inside workspaceDir.
 * @param {string} workspaceDir
 * @returns {string[]} absolute paths
 */
export function discoverQueuePaths(workspaceDir) {
  if (!existsSync(workspaceDir)) return [];
  return readdirSync(workspaceDir)
    .filter((entry) => entry.endsWith('-loop'))
    .map((entry) => join(workspaceDir, entry))
    .filter((p) => existsSync(join(p, 'doc', 'tickets')));
}

/**
 * Build the full multi-queue summary document.
 * @param {string[]} queuePaths  list of queue root paths
 * @param {string} [workspaceDir]  workspace root used as rootDir (inferred if omitted)
 * @returns {object}  stable summary with schemaVersion, generatedAt, rootDir, queues, totals, nextActions
 */
export function buildSummary(queuePaths, workspaceDir = null) {
  const rawQueues = queuePaths.map(scanQueue);

  // Strip internal _maxOpenPriority before exposing the queues array.
  const queues = rawQueues.map(({ _maxOpenPriority: _ignored, ...rest }) => rest);  // eslint-disable-line no-unused-vars

  const totals = rawQueues.reduce(
    (acc, q) => {
      acc.total += q.counts.total;
      acc.open += q.counts.open;
      acc.done += q.counts.done;
      acc.other += q.counts.other;
      return acc;
    },
    { total: 0, open: 0, done: 0, other: 0 },
  );

  // nextActions: queues with open tickets, highest max-open-priority first.
  const nextActions = rawQueues
    .filter((q) => q.counts.open > 0)
    .sort((a, b) => b._maxOpenPriority - a._maxOpenPriority || a.name.localeCompare(b.name))
    .map((q) => ({
      name: q.name,
      path: q.path,
      nextTicket: q.nextTicket,
      openCount: q.counts.open,
    }));

  const rootDir =
    workspaceDir ??
    (queuePaths.length > 0 ? resolve(queuePaths[0], '..') : process.cwd());

  return {
    schemaVersion: '1',
    generatedAt: new Date().toISOString(),
    rootDir,
    queues,
    totals,
    nextActions,
  };
}

// ---------------------------------------------------------------------------
// CLI entry point
// ---------------------------------------------------------------------------

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) {
  const workspace = parseFlag('workspace', defaultWorkspace);
  const explicitQueues = parseFlag('queues', null);
  const useJson = hasFlag('json');

  const queuePaths = explicitQueues
    ? explicitQueues.split(',').map((p) => p.trim())
    : discoverQueuePaths(workspace);

  if (queuePaths.length === 0) {
    process.stderr.write(`No queue directories found under: ${workspace}\n`);
    process.exit(1);
  }

  const summary = buildSummary(queuePaths, explicitQueues ? null : workspace);

  if (useJson) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`Multi-queue status  (${summary.generatedAt})`);
    console.log(`Workspace: ${summary.rootDir}`);
    console.log(`Totals: total=${summary.totals.total}  open=${summary.totals.open}  done=${summary.totals.done}  other=${summary.totals.other}`);
    console.log('');
    for (const q of summary.queues) {
      const next = q.nextTicket ?? '—';
      const ev = q.latestEvidence ? `[ev:${q.latestEvidence.event ?? '?'}]` : '[no-audit]';
      console.log(`  [${q.health}] ${q.name}  open=${q.counts.open}  done=${q.counts.done}  next=${next}  ${ev}`);
    }
    if (summary.nextActions.length > 0) {
      console.log('');
      console.log('Next actions (queues with open tickets):');
      for (const a of summary.nextActions) {
        console.log(`  ${a.name}  (${a.openCount} open)  →  ${a.nextTicket}`);
      }
    } else {
      console.log('');
      console.log('All queues clear — no open tickets.');
    }
  }
}
