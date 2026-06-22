#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, appendFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const ticketsDir = join(rootDir, 'doc', 'tickets');
const logsDir = join(rootDir, 'logs');
const auditLog = join(logsDir, 'ralph-loop.audit.jsonl');

// ── Load user config (optional) ───────────────────────────────────────────────
// Users can copy starloop.config.example.mjs → starloop.config.mjs to set
// extraAllowedPaths, extraSafetyRules, etc. The file is gitignored.
let userConfig = {};
try {
  const cfgPath = join(rootDir, 'starloop.config.mjs');
  if (existsSync(cfgPath)) {
    const mod = await import(cfgPath);
    userConfig = mod.default ?? {};
  }
} catch {
  // config file is optional; ignore load errors
}

const command = process.argv[2] ?? 'help';
const args = process.argv.slice(3);

function parseFlag(name, fallback) {
  const prefix = `--${name}=`;
  const value = args.find((arg) => arg.startsWith(prefix));
  return value ? value.slice(prefix.length) : fallback;
}

function hasFlag(name) {
  return args.includes(`--${name}`);
}

function readFrontMatter(markdown) {
  if (!markdown.startsWith('---')) return {};
  const end = markdown.indexOf('\n---', 3);
  if (end === -1) return {};
  const frontMatter = markdown.slice(3, end).trim().split('\n');
  const fields = {};
  for (const line of frontMatter) {
    const [key, ...rest] = line.split(':');
    if (!key || rest.length === 0) continue;
    fields[key.trim()] = rest.join(':').trim();
  }
  return fields;
}

// Stale-lock threshold: a lock older than this many milliseconds is considered
// stale and treated as unowned, allowing any assignee to claim the ticket.
const STALE_LOCK_MS = 60 * 60 * 1000; // 1 hour

function isLockStale(lockedAt) {
  if (!lockedAt) return false;
  const ts = Date.parse(lockedAt);
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts > STALE_LOCK_MS;
}

function listTickets() {
  if (!existsSync(ticketsDir)) return [];
  return readdirSync(ticketsDir)
    .filter((name) => name.endsWith('.md'))
    .map((name) => {
      const path = join(ticketsDir, name);
      const text = readFileSync(path, 'utf8');
      const fields = readFrontMatter(text);
      const lockedAt = fields.lockedAt ?? null;
      return {
        id: fields.id ?? name.replace(/\.md$/, ''),
        status: fields.status ?? 'unknown',
        priority: Number.parseInt(fields.priority ?? '0', 10),
        assignee: fields.assignee ?? null,
        lockOwner: fields.lockOwner ?? null,
        lockedAt,
        lockStale: isLockStale(lockedAt),
        path,
        relPath: relative(rootDir, path),
      };
    })
    .sort((left, right) => right.priority - left.priority || left.relPath.localeCompare(right.relPath));
}

/**
 * Return whether a ticket is accessible to the given assignee.
 *
 * Rules:
 *   - No lockOwner (or stale lock) → accessible to everyone.
 *   - lockOwner present and fresh → accessible only to that owner.
 *   - assignee=null (caller didn't set one) → skip locked tickets.
 */
function isAccessible(ticket, assignee) {
  const { lockOwner, lockStale } = ticket;
  if (!lockOwner || lockStale) return true;
  if (!assignee) return false;          // locked and caller has no identity
  return lockOwner === assignee;
}

/**
 * Return the next open ticket reachable by `assignee`.
 * Pass `assignee=null` to use the pre-lock legacy behaviour (no locked tickets).
 */
function nextTicket(assignee = null) {
  return listTickets().find(
    (ticket) => ticket.status === 'open' && isAccessible(ticket, assignee),
  );
}

function buildPrompt(ticket) {
  const ticketLine = ticket
    ? `Prioritize this ticket: ${ticket.relPath}`
    : 'No open ticket was preselected; inspect doc/tickets and stop if none are open.';

  // Extra paths from config file or STARLOOP_EXTRA_PATHS env var (colon-separated).
  const envPaths = (process.env.STARLOOP_EXTRA_PATHS ?? '').split(':').filter(Boolean);
  const cfgPaths = Array.isArray(userConfig.extraAllowedPaths) ? userConfig.extraAllowedPaths : [];
  const extraPaths = [...new Set([...cfgPaths, ...envPaths])];

  const extraPathsClause = extraPaths.length > 0
    ? ` The following additional paths are allowed: ${extraPaths.join(', ')}.`
    : '';

  // Extra safety rules from config file.
  const cfgRules = Array.isArray(userConfig.extraSafetyRules) ? userConfig.extraSafetyRules : [];
  const extraRulesText = cfgRules.length > 0
    ? '\n' + cfgRules.map((r) => `- ${r}`).join('\n')
    : '';

  return `You are one engineer in a relay team. Do exactly one small reversible change, then stop.

Goal:
- Inspect doc/tickets in this queue repository.
- ${ticketLine}
- Implement exactly one open ticket end-to-end.
- This ticket must be executed by Claude Code through this claude -p <prompt> run; manual completion is not valid.
- The default target is this queue repository.${extraPathsClause}
- Preserve existing uncommitted work unless the selected ticket explicitly scopes the exact file.
- Run targeted validation, including npm test in this queue repository.
- If validation passes, update only that ticket status to done and mention the audit log evidence in your summary.
- Do not start a second ticket.
- Summarize changed files and verification results.

Safety:
- Do not push to remotes.
- Do not send network requests.
- Do not modify files outside this queue repository${extraPaths.length > 0 ? ' and the configured extra paths' : ''}.
- Keep changes small and easy to review.${extraRulesText}`;
}

function appendAudit(event) {
  mkdirSync(logsDir, { recursive: true });
  appendFileSync(auditLog, `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`);
}

function runClaude({ dryRun = false, assignee = null } = {}) {
  const ticket = nextTicket(assignee);
  const prompt = buildPrompt(ticket);
  const claudeVersion = spawnSync('claude', ['--version'], { encoding: 'utf8' });
  const versionText = (claudeVersion.stdout || claudeVersion.stderr || '').trim();

  appendAudit({
    event: dryRun ? 'dry-run' : 'claude-start',
    command: 'claude -p <prompt>',
    claudeVersion: versionText || null,
    assignee: assignee ?? null,
    ticketId: ticket?.id ?? null,
    selectedTicket: ticket?.relPath ?? null,
  });

  if (dryRun) {
    console.log('[dry-run] Would run: claude -p <prompt>');
    console.log(`[dry-run] Selected ticket: ${ticket?.relPath ?? 'none'}`);
    console.log('[dry-run] Prompt:');
    console.log(prompt);
    return 0;
  }

  const startedAt = Date.now();
  const result = spawnSync('claude', ['-p', prompt], {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);

  appendAudit({
    event: 'claude-finish',
    exitCode: result.status,
    durationMs: Date.now() - startedAt,
    assignee: assignee ?? null,
    ticketId: ticket?.id ?? null,
    selectedTicket: ticket?.relPath ?? null,
    stdoutPreview: result.stdout?.slice(0, 1000) ?? '',
    stderrPreview: result.stderr?.slice(0, 1000) ?? '',
  });

  return result.status ?? 1;
}

// Read the last line of the audit log as a parsed object, or null if unavailable.
function readLastAuditEntry() {
  try {
    const text = readFileSync(auditLog, 'utf8');
    const lines = text.trimEnd().split('\n');
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const line = lines[i].trim();
      if (line) return JSON.parse(line);
    }
  } catch {
    // file missing or unreadable
  }
  return null;
}

// Attempt to read queue name from package.json; fall back to the directory name.
function readQueueName() {
  try {
    const pkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8'));
    return pkg.name ?? null;
  } catch {
    return null;
  }
}

function printStatus(assignee = null, { compact = false, json = false } = {}) {
  const tickets = listTickets();
  const open = tickets.filter(
    (ticket) => ticket.status === 'open' && isAccessible(ticket, assignee),
  );

  const counts = {
    total: tickets.length,
    open: tickets.filter((t) => t.status === 'open').length,
    done: tickets.filter((t) => t.status === 'done').length,
    other: tickets.filter((t) => t.status !== 'open' && t.status !== 'done').length,
  };

  const base = {
    schemaVersion: '1',
    queue: {
      name: readQueueName() ?? 'unknown',
    },
    counts,
    nextTicket: open[0]?.relPath ?? null,
    auditLog: relative(rootDir, auditLog),
    generatedAt: new Date().toISOString(),
  };

  if (json) {
    // hasActiveLock: true when any open ticket holds a fresh (non-stale) lock
    const hasActiveLock = tickets.some(
      (t) => t.status === 'open' && t.lockOwner && !t.lockStale,
    );
    console.log(JSON.stringify({
      openCount: counts.open,
      doneCount: counts.done,
      nextTicket: open[0]?.relPath ?? null,
      hasActiveLock,
      lastAuditEntry: readLastAuditEntry(),
    }));
    return;
  }

  if (compact) {
    console.log(JSON.stringify(base));
    return;
  }

  console.log(JSON.stringify({
    schemaVersion: base.schemaVersion,
    rootDir,
    assignee: assignee ?? null,
    queue: base.queue,
    counts,
    tickets: tickets.map(({ id, status, priority, assignee: ta, lockOwner, lockedAt, lockStale, relPath }) => ({
      id,
      status,
      priority,
      assignee: ta,
      lockOwner,
      lockedAt,
      lockStale,
      path: relPath,
    })),
    nextTicket: base.nextTicket,
    auditLog: base.auditLog,
    generatedAt: base.generatedAt,
  }, null, 2));
}

function printHelp() {
  console.log(`Usage: ralph-loop <command> [options]

Commands:
  status       Print ticket queue status as JSON
  next-ticket  Print the next open ticket path
  once         Run one Claude Code iteration
  loop         Run bounded repeated iterations
  help         Show this help

Options:
  --dry-run            Print the Claude prompt without invoking Claude Code
  --assignee=<id>      Worker identity; used to skip tickets locked by others
  --max-runs=<n>       Loop count for loop command, default 3
  --sleep=<seconds>    Delay between loop runs, default 5
  --summary            Output compact single-line JSON for status (no tickets array)
  --compact            Alias for --summary
  --json               Output minimal JSON; for status: {openCount,doneCount,nextTicket,hasActiveLock,lastAuditEntry}
                       for next-ticket: {found,path,id,priority,title,hasActiveLock}

Environment variables:
  RALPH_ASSIGNEE       Equivalent to --assignee=<id>
  RALPH_DRY_UN=1       Equivalent to --dry-run
  RALPH_MAX_RUNS=<n>   Equivalent to --max-runs=<n>
  RALPH_SLEEP_SECONDS  Equivalent to --sleep=<seconds>

Stale-lock policy:
  A lockOwner field older than 1 hour (lockedAt timestamp) is ignored and the
  ticket is treated as unlocked.  This prevents abandoned locks from blocking
  the queue indefinitely.
`);
}

const assignee = parseFlag('assignee', process.env.RALPH_ASSIGNEE ?? null);

if (command === 'status') {
  printStatus(assignee, { compact: hasFlag('summary') || hasFlag('compact'), json: hasFlag('json') });
} else if (command === 'next-ticket') {
  const ticket = nextTicket(assignee);
  if (hasFlag('json')) {
    if (ticket) {
      // Read title from first non-empty non-front-matter line
      const text = readFileSync(ticket.path, 'utf8');
      const titleMatch = text.replace(/^---[\s\S]*?---\n/, '').match(/^#\s+(.+)/m);
      const title = titleMatch ? titleMatch[1].trim() : null;
      console.log(JSON.stringify({
        found: true,
        path: ticket.relPath,
        id: ticket.id,
        priority: ticket.priority,
        title,
        hasActiveLock: !!(ticket.lockOwner && !ticket.lockStale),
      }));
    } else {
      console.log(JSON.stringify({ found: false, path: null, id: null, priority: null, title: null, hasActiveLock: false }));
    }
  } else if (ticket) {
    console.log(ticket.relPath);
  }
} else if (command === 'once') {
  process.exit(runClaude({ dryRun: hasFlag('dry-run') || process.env.RALPH_DRY_RUN === '1', assignee }));
} else if (command === 'loop') {
  const maxRuns = Number.parseInt(parseFlag('max-runs', process.env.RALPH_MAX_RUNS ?? '3'), 10);
  const sleepSeconds = Number.parseInt(parseFlag('sleep', process.env.RALPH_SLEEP_SECONDS ?? '5'), 10);
  for (let run = 1; run <= maxRuns; run += 1) {
    console.log(`== Ralph loop run ${run}/${maxRuns} ==`);
    const exitCode = runClaude({ dryRun: hasFlag('dry-run') || process.env.RALPH_DRY_RUN === '1', assignee });
    if (exitCode !== 0) process.exit(exitCode);
    if (run < maxRuns && sleepSeconds > 0) {
      spawnSync('sleep', [String(sleepSeconds)], { stdio: 'inherit' });
    }
  }
} else {
  printHelp();
}
