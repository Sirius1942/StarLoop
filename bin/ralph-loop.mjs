#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, appendFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { hostname } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const logsDir = join(rootDir, 'logs');
// RALPH_AUDIT_LOG lets tests (and advanced users) redirect the audit log
// without touching the real logs/ directory.
const auditLog = process.env.RALPH_AUDIT_LOG
  ? resolve(process.env.RALPH_AUDIT_LOG)
  : join(logsDir, 'ralph-loop.audit.jsonl');

// ── Load user config (optional) ───────────────────────────────────────────────
// Users can copy starloop.config.example.mjs → starloop.config.mjs to set
// extraAllowedPaths, extraSafetyRules, ticketsDir, etc. The file is gitignored.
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

// ── Ticket directories resolution ─────────────────────────────────────────────
//
// ticketsDirs is the resolved list of directories to scan for tickets.
//
// Priority (highest first):
//   1. RALPH_TICKETS_DIR env var  — single path, overrides everything
//   2. config.ticketsGlob         — glob pattern like "projects/*/待办/starloop"
//                                   relative to config.ticketsGlobRoot (or ARK root)
//   3. config.ticketsDirs         — explicit array of absolute paths
//   4. config.ticketsDir          — single path (legacy / simple case)
//   5. default: <starloop>/doc/tickets
//
// All resolved dirs are created on demand when a ticket is written into them.

function resolveTicketsDirs() {
  // 1. Env var — single path, highest priority
  if (process.env.RALPH_TICKETS_DIR) {
    return [resolve(process.env.RALPH_TICKETS_DIR)];
  }

  // 2. Glob pattern — e.g. "projects/*/待办/starloop"
  if (userConfig.ticketsGlob) {
    const globRoot = userConfig.ticketsGlobRoot
      ? resolve(userConfig.ticketsGlobRoot)
      : rootDir;
    return expandGlob(globRoot, userConfig.ticketsGlob);
  }

  // 3. Array of explicit paths
  if (Array.isArray(userConfig.ticketsDirs) && userConfig.ticketsDirs.length > 0) {
    return userConfig.ticketsDirs.map((p) => resolve(p));
  }

  // 4. Single path (legacy)
  if (userConfig.ticketsDir) {
    return [resolve(userConfig.ticketsDir)];
  }

  // 5. Default
  return [join(rootDir, 'doc', 'tickets')];
}

// Expand a glob pattern with a single '*' wildcard into matching directories.
// Only one wildcard segment is supported. Returns dirs that exist on disk.
// e.g. expandGlob('/ark', 'projects/STAR/starloop') where STAR = literal '*'
//   scans /ark/projects/ subdirs, returns /ark/projects/D/starloop for each D that exists.
function expandGlob(root, glob) {
  const parts = glob.split('/');
  const starIdx = parts.indexOf('*');

  if (starIdx === -1) {
    // No wildcard — treat as plain path
    const p = resolve(root, glob);
    return existsSync(p) ? [p] : [];
  }

  // Build prefix path up to (but not including) the star segment
  const prefix = resolve(root, ...parts.slice(0, starIdx));
  // Suffix after the star segment
  const suffix = parts.slice(starIdx + 1);

  if (!existsSync(prefix)) return [];

  return readdirSync(prefix, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => resolve(prefix, e.name, ...suffix))
    .filter((p) => existsSync(p));
}

const ticketsDirs = resolveTicketsDirs();
// Legacy single-dir alias (used in a few places that don't need multi-dir)
const ticketsDir = ticketsDirs[0];

// Identity of this machine/worker for cross-machine correlation. See
// doc/design-traceability-and-control-center.md Part 2 — a future control
// plane distinguishes audit entries by workerId. Purely a label today; no
// network calls are made.
const workerId = process.env.RALPH_WORKER_ID ?? userConfig.workerId ?? hostname();

// ── TraceID generation (doc/design-traceability-and-control-center.md §1) ────
//
// Every engine invocation (claude -p, and in future codex) gets a unique
// traceId so retries of the same ticket can be told apart in the audit log,
// and so an external control plane can correlate audit entries across
// machines. We record a ULID (time-sortable, human-readable) in the audit
// log, and derive a W3C `traceparent` value from it to hand to the
// subprocess via env vars — Claude Code's headless mode reads
// TRACEPARENT/TRACESTATE and nests its own OTel spans under ours when
// telemetry is enabled. See https://code.claude.com/docs/en/monitoring-usage

const ULID_ENCODING = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32 (no I/L/O/U)

/**
 * Generate a ULID: 48-bit timestamp (ms) + 80-bit randomness, encoded as
 * 26 Crockford-base32 characters. Sortable by generation time, unique per
 * invocation. Zero-dependency (no crypto RNG needed for the random part —
 * Math.random() is sufficient since this is a correlation id, not a secret).
 */
function generateTraceId() {
  let time = Date.now();
  const timeChars = new Array(10);
  for (let i = 9; i >= 0; i -= 1) {
    timeChars[i] = ULID_ENCODING[time % 32];
    time = Math.floor(time / 32);
  }
  const randomChars = new Array(16);
  for (let i = 0; i < 16; i += 1) {
    randomChars[i] = ULID_ENCODING[Math.floor(Math.random() * 32)];
  }
  return timeChars.join('') + randomChars.join('');
}

/**
 * Derive a deterministic W3C traceparent header value from a traceId.
 * Format: version(2 hex)-trace-id(32 hex)-parent-id(16 hex)-flags(2 hex)
 * https://www.w3.org/TR/trace-context/#traceparent-header
 *
 * The traceId (ULID) is not itself hex, so we hash it to produce the
 * 128-bit trace-id and 64-bit parent-id segments Claude Code expects.
 */
function toW3CTraceparent(traceId) {
  const hash = createHash('sha256').update(traceId).digest('hex');
  const traceIdHex = hash.slice(0, 32);
  const parentIdHex = hash.slice(32, 48);
  return `00-${traceIdHex}-${parentIdHex}-01`;
}

// ── Engine adapter layer ──────────────────────────────────────────────────────
//
// StarLoop's wheels invoke an external CLI to do the actual work. Today only
// Claude Code (`claude -p`) is supported; the project intends to support
// additional engines (e.g. `codex`) later — see design doc §1.3. This is
// deliberately a thin registry (which binary, which args), not an
// agent-orchestration layer — that direction was explicitly rejected in
// doc/design-agent-and-dashboard.md.
const ENGINES = {
  'claude-code': {
    binary: 'claude',
    versionArgs: ['--version'],
    buildArgs: (prompt) => ['-p', prompt],
  },
};

function getEngineVersion(engineName) {
  const engine = ENGINES[engineName];
  const result = spawnSync(engine.binary, engine.versionArgs, { encoding: 'utf8' });
  return (result.stdout || result.stderr || '').trim() || null;
}

/**
 * Invoke an engine with a prompt, propagating W3C trace context via env vars
 * so the subprocess's own telemetry (if the user enables it) nests under
 * this invocation. Returns the raw spawnSync result.
 *
 * @param {string} engineName  key into ENGINES, e.g. 'claude-code'
 * @param {string} prompt
 * @param {{ traceId: string }} opts
 */
function invokeEngine(engineName, prompt, { traceId }) {
  const engine = ENGINES[engineName];
  if (!engine) throw new Error(`invokeEngine: unknown engine "${engineName}"`);
  const traceparent = toW3CTraceparent(traceId);
  return spawnSync(engine.binary, engine.buildArgs(prompt), {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      TRACEPARENT: traceparent,
      OTEL_RESOURCE_ATTRIBUTES: `starloop.trace_id=${traceId},starloop.worker_id=${workerId}`,
    },
  });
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

/**
 * Parse a comma-separated deps string into an array of trimmed IDs.
 * Returns an empty array when the field is absent or blank.
 *
 * Example: "067-add-mcp, 068-add-unified-json" → ["067-add-mcp", "068-add-unified-json"]
 */
function parseDeps(raw) {
  if (!raw) return [];
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

// ── Approval gate (doc/design-traceability-and-control-center.md §2.6, Plan A) ─
//
// A ticket with `requiresApproval: true` in its front-matter is skipped by
// the scheduler until a human approves it in StarWatch. This check is
// purely local and read-only: ralph-loop.mjs itself makes no network calls.
// The optional bin/starwatch-reporter.mjs writes the approval outcome it
// learns about (via heartbeat polling) into a small JSON cache file; this
// function only reads that cache. If StarWatch/the reporter were never set
// up, the cache file simply doesn't exist and every requiresApproval ticket
// stays perpetually "awaiting" (skipped) rather than silently executing —
// fail-closed, not fail-open, since the ticket author explicitly asked for
// a human gate.
const approvalsCachePath = process.env.STARWATCH_APPROVALS_CACHE
  ? resolve(process.env.STARWATCH_APPROVALS_CACHE)
  : join(rootDir, '.starwatch', 'approvals-cache.json');

function readApprovalsCache() {
  try {
    return JSON.parse(readFileSync(approvalsCachePath, 'utf8'));
  } catch {
    return {};
  }
}

/**
 * @param {boolean} requiresApproval
 * @param {string} ticketId
 * @param {object} cache  from readApprovalsCache()
 * @returns {boolean} true when the ticket must NOT be scheduled yet
 */
function isAwaitingApproval(requiresApproval, ticketId, cache) {
  if (!requiresApproval) return false;
  const entry = cache[ticketId];
  return entry?.status !== 'approved';
}

/**
 * A `denied` cache entry is a terminal decision distinct from "not yet
 * decided" — both keep the ticket gated (isAwaitingApproval stays true,
 * scheduling behaviour is unchanged; see doc/design-traceability-and-control-center.md
 * §2.6 Plan A and .pb/design/shared-traceability-and-approval-protocol.md §4),
 * but a denied ticket needs to be *visible* as "someone already said no" so
 * it doesn't sit silently indistinguishable from "still pending" forever.
 *
 * @param {boolean} requiresApproval
 * @param {string} ticketId
 * @param {object} cache  from readApprovalsCache()
 * @returns {boolean}
 */
function isApprovalDenied(requiresApproval, ticketId, cache) {
  if (!requiresApproval) return false;
  return cache[ticketId]?.status === 'denied';
}

/**
 * Given a flat ticket array, compute which tickets are blocked by unfinished deps.
 * Also detects dependency cycles via DFS and emits a warning to stderr.
 *
 * Returns a new array with each ticket annotated with:
 *   blocked: boolean   — true when at least one dep is not yet `done`
 *   cycle:   boolean   — true when this ticket participates in a dependency cycle
 */
function annotateBlocked(tickets) {
  const byId = new Map(tickets.map((t) => [t.id, t]));

  // Cycle detection via DFS coloring: white=0, grey=1 (in-stack), black=2 (done)
  const color = new Map(tickets.map((t) => [t.id, 0]));
  const cycleIds = new Set();

  function dfs(id) {
    if (color.get(id) === 2) return; // already fully explored
    if (color.get(id) === 1) {       // back-edge → cycle
      cycleIds.add(id);
      return;
    }
    color.set(id, 1);
    const ticket = byId.get(id);
    if (ticket) {
      for (const depId of ticket.deps) dfs(depId);
    }
    color.set(id, 2);
  }

  for (const t of tickets) dfs(t.id);

  if (cycleIds.size > 0) {
    process.stderr.write(
      `[ralph-loop] WARNING: dependency cycle detected involving: ${[...cycleIds].join(', ')}\n`,
    );
  }

  return tickets.map((t) => {
    const blocked = t.deps.some((depId) => {
      const dep = byId.get(depId);
      return !dep || dep.status !== 'done';
    });
    return { ...t, blocked, cycle: cycleIds.has(t.id) };
  });
}

function listTickets() {
  const approvalsCache = readApprovalsCache();
  // Collect tickets from all configured directories (supports multi-dir glob).
  const raw = [];
  for (const dir of ticketsDirs) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.md'))) {
      const path = join(dir, name);
      const text = readFileSync(path, 'utf8');
      const fields = readFrontMatter(text);
      const lockedAt = fields.lockedAt ?? null;
      const bodyMatch = text.replace(/^---[\s\S]*?---\n/, '').match(/^#\s+(.+)/m);
      const title = bodyMatch ? bodyMatch[1].trim() : null;
      const id = fields.id ?? name.replace(/\.md$/, '');
      const requiresApproval = fields.requiresApproval === 'true';
      raw.push({
        id,
        status: fields.status ?? 'unknown',
        priority: Number.parseInt(fields.priority ?? '0', 10),
        assignee: fields.assignee ?? null,
        lockOwner: fields.lockOwner ?? null,
        lockedAt,
        lockStale: isLockStale(lockedAt),
        deps: parseDeps(fields.deps ?? ''),
        requiresApproval,
        awaitingApproval: isAwaitingApproval(requiresApproval, id, approvalsCache),
        approvalDenied: isApprovalDenied(requiresApproval, id, approvalsCache),
        // dir: the directory this ticket belongs to (useful for multi-dir setups)
        ticketDir: dir,
        path,
        relPath: relative(rootDir, path),
        title,
      });
    }
  }
  raw.sort((a, b) => b.priority - a.priority || a.relPath.localeCompare(b.relPath));
  return annotateBlocked(raw);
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
 * Blocked tickets (whose deps are not all done) are skipped.
 * Pass `assignee=null` to use the pre-lock legacy behaviour (no locked tickets).
 */
function nextTicket(assignee = null) {
  return listTickets().find(
    (ticket) => ticket.status === 'open' && !ticket.blocked && !ticket.awaitingApproval && isAccessible(ticket, assignee),
  );
}

/**
 * Build the ancestor chain context for a ticket: all direct deps that are done.
 * Gives claude visibility into what was already accomplished before this ticket.
 *
 * @param {object} ticket  the ticket being executed
 * @param {object[]} all   full ticket list from listTickets()
 * @returns {object[]}     completed direct deps, sorted by priority desc
 */
function buildChainContext(ticket, all) {
  if (!ticket || ticket.deps.length === 0) return [];
  const byId = new Map(all.map((t) => [t.id, t]));
  return ticket.deps
    .map((id) => byId.get(id))
    .filter((t) => t && t.status === 'done')
    .sort((a, b) => b.priority - a.priority);
}

function buildPrompt(ticket, allTickets = []) {
  const ticketLine = ticket
    ? `Prioritize this ticket: ${ticket.relPath}`
    : 'No open ticket was preselected; inspect doc/tickets and stop if none are open.';

  // Task chain context: list completed prerequisites so claude understands the sequence.
  const chain = buildChainContext(ticket, allTickets);
  const chainClause = chain.length > 0
    ? `\nTask chain context (completed prerequisites):\n${chain.map((t) => `- [done] ${t.id}: ${t.title ?? t.id}`).join('\n')}`
    : '';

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
- ${ticketLine}${chainClause}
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

/**
 * Build the thinking-wheel prompt used when --auto-think fires.
 *
 * Claude is asked to inspect the queue state, scan for the best next task,
 * and create exactly one new ticket using ticket-generator.mjs — then stop.
 * It must NOT execute any existing ticket; that is the execution wheel's job.
 */
function buildThinkingPrompt() {
  const cfgRoot = userConfig.projectsRoot ?? process.env.STARLOOP_PROJECTS_ROOT ?? null;
  const rootClause = cfgRoot
    ? `The projects root to scan is: ${cfgRoot}.`
    : 'No projectsRoot is configured — focus on improving this queue repository itself.';

  const cfgRules = Array.isArray(userConfig.extraSafetyRules) ? userConfig.extraSafetyRules : [];
  const extraRulesText = cfgRules.length > 0
    ? '\n' + cfgRules.map((r) => `- ${r}`).join('\n')
    : '';

  return `You are the thinking wheel of a dual-wheel AI task queue. The execution queue is currently empty. Your job is to decide what to work on next and create exactly one new ticket.

Goal:
- Inspect doc/tickets/ in this queue repository to understand what has already been done.
- ${rootClause}
- Identify the single most valuable next improvement (prefer software quality, tests, or tooling over documentation).
- Create exactly one new ticket using: node bin/ticket-generator.mjs --title="<title>" --priority=<n> --requirements="<details>"
- The new ticket must be actionable and verifiable with npm test.
- Do not execute any existing or newly created ticket — ticket execution is the execution wheel's job.
- Summarize which ticket you created and why.

Safety:
- Do not push to remotes.
- Do not send network requests.
- Do not modify files outside this queue repository.
- Keep changes small and easy to review.${extraRulesText}`;
}

/**
 * Run one thinking-wheel iteration via claude -p.
 * Returns the claude exit code (0 = success, non-zero = failure).
 *
 * @param {{ dryRun?: boolean }} opts
 * @returns {number}
 */
function runThinking({ dryRun = false, engine = 'claude-code' } = {}) {
  const prompt = buildThinkingPrompt();
  const traceId = generateTraceId();
  const versionText = getEngineVersion(engine);

  appendAudit({
    event: dryRun ? 'thinking-dry-run' : 'thinking-start',
    command: 'claude -p <thinking-prompt>',
    claudeVersion: versionText,
    traceId,
    engine,
    workerId,
  });

  if (dryRun) {
    console.log('[dry-run] Would run thinking wheel: claude -p <thinking-prompt>');
    console.log(`[dry-run] traceId: ${traceId}`);
    console.log('[dry-run] Thinking prompt:');
    console.log(prompt);
    return 0;
  }

  const startedAt = Date.now();
  const result = invokeEngine(engine, prompt, { traceId });

  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);

  appendAudit({
    event: 'thinking-finish',
    exitCode: result.status,
    durationMs: Date.now() - startedAt,
    stdoutPreview: result.stdout?.slice(0, 1000) ?? '',
    stderrPreview: result.stderr?.slice(0, 1000) ?? '',
    traceId,
    engine,
    workerId,
  });

  return result.status ?? 1;
}

function appendAudit(event) {
  mkdirSync(logsDir, { recursive: true });
  appendFileSync(auditLog, `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`);
}

function runClaude({ dryRun = false, assignee = null, engine = 'claude-code' } = {}) {
  const allTickets = listTickets();
  const ticket = allTickets.find(
    (t) => t.status === 'open' && !t.blocked && !t.awaitingApproval && isAccessible(t, assignee),
  );
  const prompt = buildPrompt(ticket, allTickets);
  const traceId = generateTraceId();
  const versionText = getEngineVersion(engine);

  appendAudit({
    event: dryRun ? 'dry-run' : 'claude-start',
    command: 'claude -p <prompt>',
    claudeVersion: versionText,
    assignee: assignee ?? null,
    ticketId: ticket?.id ?? null,
    selectedTicket: ticket?.relPath ?? null,
    traceId,
    engine,
    workerId,
  });

  if (dryRun) {
    console.log('[dry-run] Would run: claude -p <prompt>');
    console.log(`[dry-run] Selected ticket: ${ticket?.relPath ?? 'none'}`);
    console.log(`[dry-run] traceId: ${traceId}`);
    console.log('[dry-run] Prompt:');
    console.log(prompt);
    return 0;
  }

  const startedAt = Date.now();
  const result = invokeEngine(engine, prompt, { traceId });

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
    traceId,
    engine,
    workerId,
  });

  // ── Post-ticket skill-review hook ─────────────────────────────────────────
  // After a successful execution (exit 0), invoke skill-review to extract any
  // reusable skills from the completed ticket.  Failure must not affect the
  // main flow: we log the outcome and continue regardless.
  if (result.status === 0 && ticket?.id) {
    appendAudit({
      event: 'skill-review-start',
      ticketId: ticket.id,
    });

    const srResult = spawnSync(
      'node',
      [join(__dirname, 'skill-review.mjs'), `--ticket-id=${ticket.id}`],
      { cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );

    if (srResult.stderr) process.stderr.write(srResult.stderr);

    appendAudit({
      event: 'skill-review-finish',
      ticketId: ticket.id,
      exitCode: srResult.status ?? 1,
    });
  }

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
    const blockedCount = tickets.filter((t) => t.status === 'open' && t.blocked).length;
    const awaitingApprovalCount = tickets.filter((t) => t.status === 'open' && t.awaitingApproval).length;
    // deniedCount: subset of awaitingApprovalCount whose gate was explicitly
    // denied (as opposed to simply not yet decided) — see isApprovalDenied().
    const deniedCount = tickets.filter((t) => t.status === 'open' && t.approvalDenied).length;
    console.log(JSON.stringify({
      openCount: counts.open,
      blockedCount,
      awaitingApprovalCount,
      deniedCount,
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
    tickets: tickets.map(({ id, status, priority, assignee: ta, lockOwner, lockedAt, lockStale, deps, blocked, requiresApproval, awaitingApproval, approvalDenied, relPath, title }) => ({
      id,
      status,
      priority,
      assignee: ta,
      lockOwner,
      lockedAt,
      lockStale,
      deps,
      blocked,
      requiresApproval,
      awaitingApproval,
      approvalDenied,
      title,
      path: relPath,
    })),
    nextTicket: base.nextTicket,
    auditLog: base.auditLog,
    generatedAt: base.generatedAt,
  }, null, 2));
}

/**
 * Build the dependency graph as { nodes, edges } for the dashboard and tooling.
 *
 * Nodes include all tickets. Edges encode "dep must finish before dependent":
 *   { from: depId, to: ticketId }
 *
 * Tickets with no deps and nothing depending on them appear as isolated nodes.
 */
function buildGraph() {
  const tickets = listTickets();
  const nodes = tickets.map(({ id, status, priority, blocked, cycle, deps, requiresApproval, awaitingApproval, approvalDenied, title }) => ({
    id,
    status,
    priority,
    blocked,
    cycle: cycle ?? false,
    deps,
    requiresApproval,
    awaitingApproval,
    approvalDenied,
    title,
  }));
  const edges = [];
  for (const t of tickets) {
    for (const depId of t.deps) {
      edges.push({ from: depId, to: t.id });
    }
  }
  return { nodes, edges };
}

/**
 * Build a chain view for a single ticket: traverse deps (ancestors) and
 * dependents (descendants) to produce the full ordered chain.
 *
 * @param {string} ticketId
 * @param {object[]} tickets  from listTickets()
 * @returns {{ ancestors: object[], target: object|null, descendants: object[] }}
 */
function buildChainView(ticketId, tickets) {
  const byId = new Map(tickets.map((t) => [t.id, t]));

  // Dependents map: id → list of tickets that depend on it
  const dependents = new Map(tickets.map((t) => [t.id, []]));
  for (const t of tickets) {
    for (const depId of t.deps) {
      if (dependents.has(depId)) dependents.get(depId).push(t);
    }
  }

  // BFS backwards through deps to collect ancestors (in order from root)
  const ancestors = [];
  const visited = new Set();
  const queue = [...(byId.get(ticketId)?.deps ?? [])];
  while (queue.length > 0) {
    const id = queue.shift();
    if (visited.has(id)) continue;
    visited.add(id);
    const t = byId.get(id);
    if (t) {
      ancestors.unshift(t); // prepend so root is first
      queue.push(...t.deps);
    }
  }

  // BFS forwards through dependents to collect descendants
  const descendants = [];
  const fVisited = new Set();
  const fQueue = [...(dependents.get(ticketId) ?? [])];
  while (fQueue.length > 0) {
    const t = fQueue.shift();
    if (fVisited.has(t.id)) continue;
    fVisited.add(t.id);
    descendants.push(t);
    fQueue.push(...(dependents.get(t.id) ?? []));
  }

  return { ancestors, target: byId.get(ticketId) ?? null, descendants };
}

/**
 * Print all connected task chains (groups of tickets connected via deps).
 * Isolated tickets (no deps, no dependents) are listed separately.
 *
 * @param {object[]} tickets
 * @param {{ json: boolean }} opts
 */
function printAllChains(tickets, { json = false } = {}) {
  const dependents = new Map(tickets.map((t) => [t.id, []]));
  for (const t of tickets) {
    for (const depId of t.deps) {
      if (dependents.has(depId)) dependents.get(depId).push(t.id);
    }
  }

  // Find chain roots: tickets with no deps (or deps all done) and at least one dependent
  const chains = [];
  const inChain = new Set();

  // Topological grouping: find all connected components
  const components = [];
  const visited = new Set();
  for (const t of tickets) {
    if (visited.has(t.id)) continue;
    if (t.deps.length === 0 && (dependents.get(t.id) ?? []).length === 0) continue; // isolated
    // BFS to find entire connected component (undirected)
    const component = [];
    const q = [t.id];
    while (q.length > 0) {
      const id = q.shift();
      if (visited.has(id)) continue;
      visited.add(id);
      const ticket = tickets.find((x) => x.id === id);
      if (!ticket) continue;
      component.push(ticket);
      q.push(...ticket.deps);
      q.push(...(dependents.get(id) ?? []));
    }
    if (component.length > 0) components.push(component);
  }

  const isolated = tickets.filter(
    (t) => t.deps.length === 0 && (dependents.get(t.id) ?? []).length === 0,
  );

  if (json) {
    console.log(JSON.stringify({ chains: components, isolated }, null, 2));
    return;
  }

  if (components.length === 0 && isolated.length === 0) {
    console.log('(no tickets)');
    return;
  }

  for (const [i, comp] of components.entries()) {
    console.log(`\n── 任务链 ${i + 1} (${comp.length} 张票) ──`);
    // Sort component by topological order (by # of deps resolved)
    for (const t of comp.sort((a, b) => a.deps.length - b.deps.length || b.priority - a.priority)) {
      const status = t.status === 'done' ? '✓' : t.blocked ? '⊘' : '○';
      const depsStr = t.deps.length > 0 ? ` ← [${t.deps.join(', ')}]` : '';
      console.log(`  [${status}] ${t.id}  p=${t.priority}${depsStr}`);
      if (t.title) console.log(`       ${t.title}`);
    }
  }

  if (isolated.length > 0) {
    console.log(`\n── 独立票据 (${isolated.length} 张) ──`);
    for (const t of isolated) {
      const status = t.status === 'done' ? '✓' : '○';
      console.log(`  [${status}] ${t.id}  p=${t.priority}  ${t.title ?? ''}`);
    }
  }
}

/**
 * Create a series of tickets from a plan spec.
 * spec is an array of { title, priority?, requirements?, deps? }
 * When --serial is set (or parsed from --steps), each ticket auto-deps on the previous.
 *
 * @param {object[]} spec
 * @param {{ dryRun: boolean, ticketsDir: string, serial: boolean }} opts
 * @returns {string[]}  created file paths
 */
function createPlanTickets(spec, { dryRun = false, ticketsDir: dir, serial = false } = {}) {
  const { nextTicketId, slugify, buildTicketContent } = _ticketGenUtils(dir);
  const created = [];
  let prevId = null;

  for (const [i, item] of spec.entries()) {
    const id = nextTicketId();
    const rawSlug = slugify(item.title);
    // When slug is generic (all-CJK title → 'task'), append step index to keep unique
    const slug = rawSlug === 'task' ? `step-${i + 1}` : rawSlug;
    const deps = item.deps ?? (serial && prevId ? [prevId] : []);
    const depsLine = deps.length > 0 ? `deps: ${deps.join(', ')}\n` : '';
    // requiresApproval (doc/design-traceability-and-control-center.md §2.6):
    // a ticket-gate approval that the scheduler will not pick up until a
    // human approves it (via StarWatch or a local cache entry). Only ever
    // set explicitly by the plan spec — never inferred.
    const requiresApprovalLine = item.requiresApproval === true ? 'requiresApproval: true\n' : '';
    const filename = `${id}-${slug}.md`;
    const path = `${dir}/${filename}`;
    const priority = item.priority ?? 40;
    const reqText = item.requirements ?? '';
    const fullId = `${id}-${slug}`;
    const content = `---\nid: ${fullId}\nstatus: open\npriority: ${priority}\n${depsLine}${requiresApprovalLine}---\n\n# ${item.title}\n\n## Requirements\n\n${reqText || '<!-- Describe what needs to be done. -->'}\n\n## Completion Evidence\n\nThis ticket is complete only if:\n\n- It is executed via \`./bin/ralph-loop.mjs once\` using Claude Code (\`claude -p <prompt>\`).\n- \`logs/ralph-loop.audit.jsonl\` has matching \`claude-start\` and \`claude-finish\` entries for this ticket.\n- \`claude-finish.exitCode\` is \`0\`.\n- \`npm test\` passes in this queue repository.\n`;

    if (dryRun) {
      console.log(`[dry-run] Would create: ${path}`);
      console.log(`  id: ${fullId}  deps: ${deps.length > 0 ? deps.join(', ') : '(none)'}`);
    } else {
      mkdirSync(dir, { recursive: true });
      writeFileSync(path, content, 'utf8');
      console.log(`created: ${filename}${deps.length > 0 ? `  deps=[${deps.join(', ')}]` : ''}`);
    }

    prevId = fullId;
    created.push(path);
  }
  return created;
}

/**
 * Minimal inline re-implementation of ticket-generator utilities to avoid
 * a synchronous dynamic import. Kept in sync with ticket-generator.mjs.
 */
function _ticketGenUtils(dir) {
  // Slugify: keep ASCII alphanumeric, convert everything else to dashes.
  // For CJK/non-ASCII chars, use unicode codepoint shorthand so slugs stay
  // filename-safe and somewhat meaningful to the system.
  function slugify(title) {
    return title
      .toLowerCase()
      .replace(/[^\x00-\x7f]/g, () => '')   // strip non-ASCII (CJK etc.)
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      || 'task';                              // fallback if title is all CJK
  }
  // Use a closure so nextTicketId increments across multiple calls in one run
  let _cached = null;
  function nextTicketId() {
    if (_cached === null) {
      if (!existsSync(dir)) { _cached = 1; }
      else {
        const nums = readdirSync(dir)
          .filter((f) => f.endsWith('.md'))
          .map((f) => Number.parseInt(f.split('-')[0], 10))
          .filter((n) => !Number.isNaN(n));
        _cached = nums.length > 0 ? Math.max(...nums) + 1 : 1;
      }
    }
    return String(_cached++).padStart(3, '0');
  }
  return { slugify, nextTicketId };
}

function printHelp() {
  console.log(`Usage: ralph-loop <command> [options]

Commands:
  status       Print ticket queue status as JSON
  next-ticket  Print the next open ticket path
  once         Run one Claude Code iteration
  loop         Run bounded repeated iterations
  graph        Print ticket dependency DAG as JSON {nodes, edges}
  chain        Show task chains (connected tickets via deps)
  plan         Create a group of tickets with dependency relationships

chain options:
  --id=<ticket-id>   Show full ancestor + descendant chain for one ticket
  --json             Output as JSON

plan options:
  --title=<text>     Parent task title (creates serial chain with --steps)
  --steps=<s1,s2>    Comma-separated step titles; each step deps on the previous
  --from-file=<path> Read plan spec from JSON file (array of {title,priority?,deps?,requirements?})
  --priority=<n>     Base priority for created tickets (default 40)
  --project=<name>   Target project directory (e.g. P006); matched against ticketsDirs paths
  --dry-run          Show what would be created without writing files

Options:
  --dry-run            Print the Claude prompt without invoking Claude Code
  --assignee=<id>      Worker identity; used to skip tickets locked by others
  --max-runs=<n>       Loop count for loop command, default 3
  --sleep=<seconds>    Delay between loop runs, default 5
  --auto-think         When the queue is empty during loop, invoke the thinking
                       wheel (claude -p) to generate new tickets, then continue.
                       Without this flag, loop exits with code 1 on empty queue.
  --summary            Output compact single-line JSON for status (no tickets array)
  --compact            Alias for --summary
  --json               Output minimal JSON; for status: {openCount,doneCount,nextTicket,hasActiveLock,lastAuditEntry}
                       for next-ticket: {found,path,id,priority,title,hasActiveLock}

Environment variables:
  RALPH_ASSIGNEE          Equivalent to --assignee=<id>
  RALPH_DRY_RUN=1         Equivalent to --dry-run
  RALPH_MAX_RUNS=<n>      Equivalent to --max-runs=<n>
  RALPH_SLEEP_SECONDS     Equivalent to --sleep=<seconds>
  RALPH_AUTO_THINK=1      Equivalent to --auto-think
  RALPH_TICKETS_DIR       Override the tickets directory (default: doc/tickets)
  RALPH_WORKER_ID         Label recorded on every audit entry (default: hostname)

Traceability (doc/design-traceability-and-control-center.md):
  Every claude-start/claude-finish (and thinking-start/thinking-finish) audit
  entry carries a unique traceId (ULID) and an engine name ("claude-code" is
  the only engine today). The traceId is also derived into a W3C traceparent
  value and passed to the claude subprocess via the TRACEPARENT env var, so
  Claude Code's own OTel spans nest under it when telemetry is enabled.

Approval gate (requiresApproval front-matter field):
  A ticket with "requiresApproval: true" is skipped by the scheduler
  (next-ticket / once / loop) until it is approved. Approval state is read
  from a local, read-only JSON cache (never written by ralph-loop.mjs
  itself) at .starwatch/approvals-cache.json, overridable via
  STARWATCH_APPROVALS_CACHE. The optional bin/starwatch-reporter.mjs
  populates this cache by polling a StarWatch server. No cache entry, or a
  non-"approved" status, means the ticket stays skipped (fail-closed).
  status --json exposes awaitingApprovalCount; the full status/graph output
  exposes requiresApproval/awaitingApproval per ticket.

Stale-lock policy:
  A lockOwner field older than 1 hour (lockedAt timestamp) is ignored and the
  ticket is treated as unlocked.  This prevents abandoned locks from blocking
  the queue indefinitely.

Auto-think behaviour (--auto-think):
  When loop detects an empty queue (runClaude returns exit code 1), it invokes
  the thinking wheel once via runThinking().  If thinking succeeds (exit 0) and
  new tickets appear, the next loop iteration resumes execution mode.  If the
  thinking wheel also finds nothing to do, loop exits cleanly with code 0.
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
  const maxRuns   = Number.parseInt(parseFlag('max-runs', process.env.RALPH_MAX_RUNS ?? '3'), 10);
  const sleepSeconds = Number.parseInt(parseFlag('sleep', process.env.RALPH_SLEEP_SECONDS ?? '5'), 10);
  const autoThink = hasFlag('auto-think') || process.env.RALPH_AUTO_THINK === '1';
  const isDryRun  = hasFlag('dry-run') || process.env.RALPH_DRY_RUN === '1';

  // Track whether we've already run the thinking wheel in this loop so we
  // don't loop infinitely when thinking produces no tickets.
  let thinkingUsed = false;

  for (let run = 1; run <= maxRuns; run += 1) {
    console.log(`== Ralph loop run ${run}/${maxRuns} ==`);
    const exitCode = runClaude({ dryRun: isDryRun, assignee });

    if (exitCode === 0) {
      // Successful execution — reset the thinking guard for the next run.
      thinkingUsed = false;
    } else if (exitCode === 1 && autoThink && !thinkingUsed) {
      // Queue is empty and auto-think is enabled — invoke the thinking wheel.
      console.log('== Thinking wheel: queue empty, generating new tickets ==');
      const thinkCode = runThinking({ dryRun: isDryRun });
      thinkingUsed = true;
      if (thinkCode !== 0) {
        // Thinking wheel itself failed — propagate the error.
        process.exit(thinkCode);
      }
      // Re-run the same loop iteration slot so the new ticket gets executed.
      run -= 1;
    } else if (exitCode === 1 && autoThink && thinkingUsed) {
      // Thinking ran but produced no new open tickets — nothing left to do.
      console.log('== Thinking wheel produced no new tickets; loop complete ==');
      process.exit(0);
    } else if (exitCode !== 0) {
      process.exit(exitCode);
    }

    if (run < maxRuns && sleepSeconds > 0) {
      spawnSync('sleep', [String(sleepSeconds)], { stdio: 'inherit' });
    }
  }
} else if (command === 'graph') {
  console.log(JSON.stringify(buildGraph(), null, hasFlag('compact') ? 0 : 2));
} else if (command === 'chain') {
  const targetId = parseFlag('id', null);
  const jsonMode = hasFlag('json');
  const tickets = listTickets();
  if (targetId) {
    const { ancestors, target, descendants } = buildChainView(targetId, tickets);
    if (jsonMode) {
      console.log(JSON.stringify({ ancestors, target, descendants }, null, 2));
    } else {
      if (!target) {
        console.error(`chain: ticket "${targetId}" not found`);
        process.exit(1);
      }
      const fmt = (t, prefix) => {
        const s = t.status === 'done' ? '✓' : t.blocked ? '⊘' : '○';
        console.log(`${prefix}[${s}] ${t.id}  p=${t.priority}  ${t.title ?? ''}`);
      };
      if (ancestors.length > 0) {
        console.log('── 前置链 ──');
        for (const t of ancestors) fmt(t, '  ');
        console.log('     │');
      }
      console.log('── 当前票据 ──');
      fmt(target, '  ');
      if (descendants.length > 0) {
        console.log('     │');
        console.log('── 后续链 ──');
        for (const t of descendants) fmt(t, '  ');
      }
    }
  } else {
    printAllChains(tickets, { json: jsonMode });
  }
} else if (command === 'plan') {
  const isDryRun = hasFlag('dry-run') || process.env.RALPH_DRY_RUN === '1';
  const fromFile = parseFlag('from-file', null);
  const stepsRaw = parseFlag('steps', null);
  const basePriority = Number.parseInt(parseFlag('priority', '40'), 10);
  const projectFilter = parseFlag('project', null); // e.g. --project=P006

  // Resolve target directory:
  //   --project=<name>  → find the matching dir among ticketsDirs
  //   (default)         → use ticketsDir (first dir, or create in first configured dir)
  let targetDir = ticketsDir;
  if (projectFilter) {
    const match = ticketsDirs.find((d) => d.includes(projectFilter));
    if (match) {
      targetDir = match;
    } else {
      // Project dir doesn't exist yet — construct it from glob pattern if possible
      if (userConfig.ticketsGlob && userConfig.ticketsGlobRoot) {
        const globRoot = resolve(userConfig.ticketsGlobRoot);
        const suffix = userConfig.ticketsGlob.replace('*', projectFilter);
        targetDir = resolve(globRoot, suffix);
        console.log(`[plan] Creating new project ticket dir: ${targetDir}`);
      } else {
        console.error(`plan: no ticket directory found matching project "${projectFilter}"`);
        console.error(`      Available dirs:\n${ticketsDirs.map((d) => '      ' + d).join('\n')}`);
        process.exit(1);
      }
    }
  }

  let spec;
  if (fromFile) {
    try {
      spec = JSON.parse(readFileSync(fromFile, 'utf8'));
      if (!Array.isArray(spec)) throw new Error('plan file must be a JSON array');
    } catch (err) {
      console.error(`plan: cannot read plan file: ${err.message}`);
      process.exit(1);
    }
    createPlanTickets(spec, { dryRun: isDryRun, ticketsDir: targetDir, serial: false });
  } else if (stepsRaw) {
    const steps = stepsRaw.split(',').map((s) => s.trim()).filter(Boolean);
    if (steps.length === 0) {
      console.error('plan: --steps must contain at least one step title');
      process.exit(1);
    }
    spec = steps.map((title) => ({ title, priority: basePriority }));
    createPlanTickets(spec, { dryRun: isDryRun, ticketsDir: targetDir, serial: true });
  } else {
    console.error('plan: provide --steps=<s1,s2,...> or --from-file=<path>');
    process.exit(2);
  }
} else {
  printHelp();
}
