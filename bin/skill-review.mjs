#!/usr/bin/env node
/**
 * skill-review.mjs — extract a reusable skill from a completed ticket.
 *
 * Reads the most recent audit log entry (or --ticket-id target) + ticket body,
 * builds a prompt for Claude, and writes skills/<slug>/SKILL.md if Claude judges
 * that a reusable skill can be extracted.
 *
 * Usage:
 *   node bin/skill-review.mjs [--ticket-id=<id>] [--dry-run] [--json] [--instance-root=<path>]
 *
 * Options:
 *   --ticket-id=<id>      Review a specific ticket by id (e.g. 001-add-skills…).
 *                         Defaults to the ticketId in the most recent audit entry.
 *   --dry-run             Print the Claude prompt without invoking Claude Code.
 *   --json                Emit a single-line JSON result object instead of text.
 *   --instance-root=<p>   StarLoop instance root (default: STARLOOP_INSTANCE_ROOT /
 *                         cwd). See .pb/design/starloop-framework-vs-instance.md —
 *                         this hook runs after every successful `ralph-loop.mjs once`,
 *                         so it must resolve tickets/audit/skills from the same
 *                         instance root as the run that triggered it, not from this
 *                         framework package's own directory.
 *
 * Output:
 *   If Claude decides to extract a skill, writes:
 *     <instance-root>/skills/<slug>/SKILL.md   (agentskills.io format)
 *
 * Exit codes:
 *   0 — success (or dry-run)
 *   1 — error (missing audit log, ticket not found, Claude failure, etc.)
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
/** Framework package root (StarLoop repo). Never treat this as a business instance. */
const frameworkRoot = resolve(__dirname, '..');

function earlyFlag(name) {
  const prefix = `--${name}=`;
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith(prefix)) return arg.slice(prefix.length);
  }
  return null;
}

/** Instance root — same rules as ralph-loop.mjs (framework vs instance). */
const instanceRoot = resolve(
  earlyFlag('instance-root')
  ?? process.env.STARLOOP_INSTANCE_ROOT
  ?? process.cwd(),
);

// Back-compat alias — kept so the rest of this file reads the same as before.
const rootDir = instanceRoot;
const auditLog = join(instanceRoot, 'logs', 'ralph-loop.audit.jsonl');
const ticketsDir = join(instanceRoot, 'doc', 'tickets');
const skillsDir = join(instanceRoot, 'skills');

const args = process.argv.slice(2);

function parseFlag(name, fallback) {
  const prefix = `--${name}=`;
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

function hasFlag(name) {
  return args.includes(`--${name}`);
}

// ── Audit log helpers ─────────────────────────────────────────────────────────

/**
 * Read the audit log and return all parsed entries (oldest first).
 * Returns an empty array when the file is absent or unreadable.
 * @param {string} [logPath]
 * @returns {object[]}
 */
export function readAuditEntries(logPath = auditLog) {
  if (!existsSync(logPath)) return [];
  return readFileSync(logPath, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => { try { return JSON.parse(line); } catch { return null; } })
    .filter(Boolean);
}

/**
 * Return the most recent audit entry whose event matches one of `events`.
 * @param {string[]} events
 * @param {string} [logPath]
 * @returns {object|null}
 */
export function lastAuditEntry(events, logPath = auditLog) {
  const entries = readAuditEntries(logPath);
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (events.includes(entries[i].event)) return entries[i];
  }
  return null;
}

// ── Ticket helpers ────────────────────────────────────────────────────────────

/**
 * Find a ticket file by id prefix (e.g. "001" or "001-add-skills…").
 * Searches `dir` for a .md file whose name starts with `id`.
 * @param {string} id
 * @param {string} dir
 * @returns {string|null}  absolute path or null
 */
export function findTicketFile(id, dir = ticketsDir) {
  if (!existsSync(dir)) return null;
  const match = readdirSync(dir).find(
    (f) => f.endsWith('.md') && (f.startsWith(`${id}-`) || f === `${id}.md`),
  );
  return match ? join(dir, match) : null;
}

/**
 * Read ticket body text (without front-matter YAML).
 * @param {string} path  absolute path to ticket .md file
 * @returns {string}
 */
export function readTicketBody(path) {
  const text = readFileSync(path, 'utf8');
  // Strip YAML front-matter block
  if (!text.startsWith('---')) return text;
  const end = text.indexOf('\n---', 3);
  return end === -1 ? text : text.slice(end + 4).trimStart();
}

// ── Skill file helpers ────────────────────────────────────────────────────────

/**
 * Slugify a name for use as a directory name.
 * Lowercases, strips non-ASCII, replaces non-alnum with dashes.
 * @param {string} name
 * @returns {string}
 */
export function slugifySkillName(name) {
  return name
    .toLowerCase()
    .replace(/[^\x00-\x7f]/g, '')       // strip non-ASCII
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    || 'skill';
}

/**
 * Build SKILL.md content with agentskills.io-compatible YAML front-matter.
 *
 * @param {{ name: string, description: string, version?: number, created_from: string, created_at: string }} meta
 * @param {string} body  the skill body (markdown)
 * @returns {string}
 */
export function buildSkillContent(meta, body) {
  const {
    name,
    description,
    version = 1,
    created_from,
    created_at,
  } = meta;
  return `---
name: ${name}
description: ${description}
version: ${version}
created_from: ${created_from}
created_at: ${created_at}
---

${body.trimEnd()}
`;
}

// ── Prompt builder ────────────────────────────────────────────────────────────

/**
 * Build the Claude prompt for skill extraction.
 *
 * @param {{ ticketId: string, ticketBody: string, auditEntry: object|null }} ctx
 * @returns {string}
 */
export function buildSkillReviewPrompt({ ticketId, ticketBody, auditEntry }) {
  const auditSummary = auditEntry
    ? `Last audit entry: ${JSON.stringify(auditEntry)}`
    : 'No audit entry available for this ticket.';

  return `You are a skill extraction assistant for the StarLoop AI task queue.

Your job: read the ticket below and decide whether a reusable, transferable skill
can be extracted from it. A skill is worth extracting when:
  - The ticket required a non-obvious technique or pattern.
  - The same technique could apply to future tickets in other projects.
  - The steps are concrete enough to be followed by another agent.

${auditSummary}

## Ticket ${ticketId}

${ticketBody}

---

Respond ONLY with a JSON object (no prose, no markdown fences):

If a skill SHOULD be extracted:
{
  "extract": true,
  "name": "<skill name, ≤64 chars>",
  "description": "<one-sentence summary, ≤1024 chars>",
  "body": "<markdown body with ## Context, ## Steps, ## Verification sections>"
}

If no skill should be extracted:
{
  "extract": false,
  "reason": "<one sentence why not>"
}`;
}

// ── Main logic ────────────────────────────────────────────────────────────────

/**
 * Run the skill-review pipeline.
 *
 * @param {{ dryRun?: boolean, ticketId?: string|null, logPath?: string, tDir?: string, sDir?: string, jsonMode?: boolean }} opts
 * @returns {number}  exit code
 */
export function runSkillReview({
  dryRun = false,
  ticketId: overrideTicketId = null,
  logPath = auditLog,
  tDir = ticketsDir,
  sDir = skillsDir,
  jsonMode = false,
} = {}) {
  function emitError(message) {
    if (jsonMode) {
      console.log(JSON.stringify({ schemaVersion: '1', ok: false, error: message }));
    } else {
      console.error(`[skill-review] ${message}`);
    }
  }

  // 1. Resolve ticket id
  let ticketId = overrideTicketId;
  if (!ticketId) {
    const entry = lastAuditEntry(['claude-finish'], logPath);
    if (!entry || !entry.ticketId) {
      emitError('No ticketId found in audit log. Pass --ticket-id=<id>.');
      return 1;
    }
    ticketId = entry.ticketId;
  }

  // Normalise: strip numeric prefix if given as bare "001"
  const numericPrefix = ticketId.match(/^(\d+)/)?.[1] ?? ticketId;

  // 2. Locate ticket file
  const ticketPath = findTicketFile(numericPrefix, tDir)
    ?? findTicketFile(ticketId, tDir);
  if (!ticketPath) {
    emitError(`Ticket "${ticketId}" not found in ${tDir}`);
    return 1;
  }

  const ticketBody = readTicketBody(ticketPath);
  const auditEntry = lastAuditEntry(['claude-finish'], logPath);

  // 3. Build prompt
  const prompt = buildSkillReviewPrompt({ ticketId, ticketBody, auditEntry });

  if (dryRun) {
    if (jsonMode) {
      console.log(JSON.stringify({
        schemaVersion: '1',
        ok: true,
        dryRun: true,
        ticketId,
        ticketPath,
        prompt,
      }));
    } else {
      console.log('[dry-run] Would invoke: claude -p <skill-review-prompt>');
      console.log('[dry-run] Ticket file:', ticketPath);
      console.log('[dry-run] Prompt:\n');
      console.log(prompt);
    }
    return 0;
  }

  // 4. Invoke Claude
  const result = spawnSync('claude', ['-p', prompt], {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  if (result.stderr && !jsonMode) process.stderr.write(result.stderr);

  if (result.status !== 0) {
    emitError(`Claude exited with code ${result.status}`);
    return result.status ?? 1;
  }

  // 5. Parse Claude response
  let parsed;
  try {
    // Claude may wrap JSON in markdown fences; strip them
    const raw = (result.stdout ?? '').trim()
      .replace(/^```[a-z]*\n?/, '')
      .replace(/\n?```$/, '');
    parsed = JSON.parse(raw);
  } catch (err) {
    emitError(`Failed to parse Claude JSON response: ${err.message}`);
    if (!jsonMode) console.error('[skill-review] Raw output:', result.stdout?.slice(0, 500));
    return 1;
  }

  if (!parsed.extract) {
    if (jsonMode) {
      console.log(JSON.stringify({ schemaVersion: '1', ok: true, extracted: false, reason: parsed.reason ?? null }));
    } else {
      console.log(`[skill-review] No skill extracted. Reason: ${parsed.reason ?? '(none)'}`);
    }
    return 0;
  }

  // 6. Write skill file
  const slug = slugifySkillName(parsed.name);
  const skillSubDir = join(sDir, slug);
  const skillFile = join(skillSubDir, 'SKILL.md');

  mkdirSync(skillSubDir, { recursive: true });

  const content = buildSkillContent(
    {
      name: parsed.name.slice(0, 64),
      description: (parsed.description ?? '').slice(0, 1024),
      version: 1,
      created_from: ticketId,
      created_at: new Date().toISOString(),
    },
    parsed.body ?? '',
  );

  writeFileSync(skillFile, content, 'utf8');
  if (jsonMode) {
    console.log(JSON.stringify({ schemaVersion: '1', ok: true, extracted: true, skillFile }));
  } else {
    console.log(`[skill-review] Skill extracted → ${skillFile}`);
  }
  return 0;
}

// ── CLI entry ─────────────────────────────────────────────────────────────────

const isMain = process.argv[1]
  && fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isMain) {
  const dryRun   = hasFlag('dry-run');
  const jsonMode = hasFlag('json');
  const ticketId = parseFlag('ticket-id', null);
  // Allow test harness to override paths via env vars
  const logPath  = process.env.RALPH_AUDIT_LOG  || auditLog;
  const tDir     = process.env.RALPH_TICKETS_DIR || ticketsDir;
  const sDir     = process.env.RALPH_SKILLS_DIR  || skillsDir;
  process.exit(runSkillReview({ dryRun, ticketId, logPath, tDir, sDir, jsonMode }));
}
