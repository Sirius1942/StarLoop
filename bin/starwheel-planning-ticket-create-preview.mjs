#!/usr/bin/env node
/**
 * starwheel-planning-ticket-create-preview.mjs
 *
 * Turn one Starwheel planning ticket draft into a concrete open-ticket preview
 * for the current queue.  Default mode is read-only: nothing is written to disk.
 *
 * Usage:
 *   node bin/starwheel-planning-ticket-create-preview.mjs [options]
 *
 * Options:
 *   --index=<n>  / --index <n>     1-based index into the draft list (default 1)
 *   --priority=<n> / --priority <n>  override the ticket priority (default 5)
 *   --json                         emit a JSON object instead of human-readable text
 *   --dry-run                      explicit dry-run flag (default behaviour is already dry-run)
 *   --write                        write the ticket file under doc/tickets/; requires this flag
 *   --input=<file>                 path to a previously-generated scanner JSON report
 *   --root=<path>                  run the scanner live against this directory root
 *
 * Safety:
 *   - Default mode is read-only; no files are created unless --write is given.
 *   - --write only creates files inside this queue's doc/tickets/; refuses duplicates.
 *   - Projects matching STARLOOP_EXCLUDE_PATTERN (env var) are excluded.
 *   - Does not push/deploy/delete data/touch credentials.
 *   - Does not modify files outside this queue repository.
 *
 * Reuses nextTicketId, slugify, buildFilename, buildTicketContent from
 * ticket-generator.mjs and buildTicketDrafts / renderTicketDraftText from
 * starwheel-planning-ticket-draft.mjs.
 */

import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { nextTicketId, slugify, buildFilename } from './ticket-generator.mjs';
import { buildTicketDrafts, renderTicketDraftText } from './starwheel-planning-ticket-draft.mjs';
import { loadReport } from './starwheel-recommend.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const defaultTicketsDir = join(rootDir, 'doc', 'tickets');
const DEFAULT_ROOT = process.env.STARLOOP_PROJECTS_ROOT ?? null;

// ── argument parsing ──────────────────────────────────────────────────────────

const cliArgs = process.argv.slice(2);

/**
 * Parse a named flag value supporting both --name=val and --name val forms.
 * @param {string} name
 * @param {string|null} fallback
 * @returns {string|null}
 */
export function parseFlag(name, fallback = null) {
  const prefix = `--${name}=`;
  const eqHit = cliArgs.find((a) => a.startsWith(prefix));
  if (eqHit) return eqHit.slice(prefix.length);
  const spaceIdx = cliArgs.indexOf(`--${name}`);
  if (spaceIdx !== -1 && spaceIdx + 1 < cliArgs.length && !cliArgs[spaceIdx + 1].startsWith('--')) {
    return cliArgs[spaceIdx + 1];
  }
  return fallback;
}

/**
 * Parse a named flag value from an explicit args array (used by exported helpers).
 * @param {string[]} args
 * @param {string} name
 * @param {string|null} fallback
 * @returns {string|null}
 */
export function parseFlagFrom(args, name, fallback = null) {
  const prefix = `--${name}=`;
  const eqHit = args.find((a) => a.startsWith(prefix));
  if (eqHit) return eqHit.slice(prefix.length);
  const spaceIdx = args.indexOf(`--${name}`);
  if (spaceIdx !== -1 && spaceIdx + 1 < args.length && !args[spaceIdx + 1].startsWith('--')) {
    return args[spaceIdx + 1];
  }
  return fallback;
}

// ── core logic (exported for tests) ──────────────────────────────────────────

/**
 * Safety text appended to every preview to remind readers of the constraints.
 */
export const SAFETY_TEXT =
  'Safety: read-only by default; excluded projects filtered; no push/deploy/delete/credentials.';

/**
 * Build the front-matter string for a preview ticket.
 * @param {string} id  e.g. "030"
 * @param {number} priority
 * @returns {string}
 */
export function buildPreviewFrontMatter(id, priority) {
  return `---\nid: ${id}\nstatus: open\npriority: ${priority}\n---`;
}

/**
 * Build the full Markdown content for a preview ticket.
 * @param {string} id
 * @param {string} title
 * @param {number} priority
 * @param {{ rationale: string, safetyNotes: string, verificationCommands: string[] }} draft
 * @returns {string}
 */
export function buildPreviewContent(id, title, priority, draft) {
  const frontMatter = buildPreviewFrontMatter(id, priority);
  const lines = [
    frontMatter,
    '',
    `# ${title}`,
    '',
    '## Requirements',
    '',
    draft.rationale,
    '',
    '## Safety Notes',
    '',
    draft.safetyNotes,
    '',
    '## Verification Commands',
    '',
    '```sh',
    ...draft.verificationCommands,
    '```',
    '',
    '## Completion Evidence',
    '',
    'This ticket is complete only if:',
    '',
    "- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).",
    '- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.',
    '- `claude-finish.exitCode` is `0`.',
    '- `npm test` passes in this queue repository.',
  ];
  return lines.join('\n');
}

/**
 * Build the preview result object for a given draft index and priority.
 *
 * @param {{
 *   drafts: Array<{ project: string, ticketTitle: string, rationale: string,
 *                   safetyNotes: string, verificationCommands: string[] }>,
 *   index: number,
 *   priority: number,
 *   ticketsDir: string,
 * }} opts
 * @returns {{
 *   ticketId: string,
 *   targetPath: string,
 *   priority: number,
 *   title: string,
 *   frontMatter: string,
 *   markdownContent: string,
 *   safetyText: string,
 * }}
 */
export function buildPreview({ drafts, index, priority, ticketsDir }) {
  if (drafts.length === 0) {
    throw new Error('No actionable Starwheel planning candidates found.');
  }
  const clampedIndex = Math.max(1, Math.min(index, drafts.length));
  const draft = drafts[clampedIndex - 1];

  const id = nextTicketId(ticketsDir);
  const filename = buildFilename(id, draft.ticketTitle);
  const targetPath = join(ticketsDir, filename);

  // Refuse if a file with the same slug already exists under any ID
  const titleSlug = slugify(draft.ticketTitle);
  const existingFiles = existsSync(ticketsDir) ? readdirSync(ticketsDir) : [];
  const slugCollision = existingFiles.find((f) => f.endsWith('.md') && f.replace(/^\d+-/, '').replace(/\.md$/, '') === titleSlug);
  if (slugCollision) {
    throw new Error(`Refused: a ticket with slug "${titleSlug}" already exists: ${slugCollision}`);
  }
  const frontMatter = buildPreviewFrontMatter(id, priority);
  const markdownContent = buildPreviewContent(id, draft.ticketTitle, priority, draft);

  return {
    ticketId: id,
    targetPath,
    priority,
    title: draft.ticketTitle,
    frontMatter,
    markdownContent,
    safetyText: SAFETY_TEXT,
  };
}

/**
 * Render a preview result as a human-readable text block.
 * Prints: target path, front matter, title, requirements, and completion evidence.
 *
 * @param {ReturnType<typeof buildPreview>} preview
 * @returns {string}
 */
export function renderPreviewText(preview) {
  const lines = [
    '[starwheel-planning-ticket-create-preview]',
    '',
    `Target path : ${preview.targetPath}`,
    '',
    '── Front Matter ──────────────────────────────────────────',
    preview.frontMatter,
    '',
    '── Ticket Content ────────────────────────────────────────',
    preview.markdownContent,
    '',
    '── Safety ────────────────────────────────────────────────',
    preview.safetyText,
    '',
    '(Default mode: read-only — no file was created. Pass --write to write.)',
  ];
  return lines.join('\n');
}

// ── CLI entry point ───────────────────────────────────────────────────────────

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
  const inputPath  = parseFlag('input');
  const rootArg    = parseFlag('root');
  const indexRaw   = parseFlag('index', '1');
  const priorityRaw = parseFlag('priority', '5');
  const jsonMode   = cliArgs.includes('--json');
  const writeMode  = cliArgs.includes('--write');

  const index    = Math.max(1, Number.parseInt(indexRaw, 10) || 1);
  const priority = Math.max(0, Number.parseInt(priorityRaw, 10) || 5);

  const report = loadReport({
    inputPath: inputPath ? resolve(inputPath) : null,
    root: rootArg || DEFAULT_ROOT,
  });

  const drafts = buildTicketDrafts(report, {
    limit: Math.max(index, 3),
    root: rootArg ? resolve(rootArg) : DEFAULT_ROOT,
  });

  const ticketsDir = process.env.RALPH_TICKETS_DIR ?? defaultTicketsDir;

  let preview;
  try {
    preview = buildPreview({ drafts, index, priority, ticketsDir });
  } catch (err) {
    console.error(`[starwheel-planning-ticket-create-preview] Error: ${err.message}`);
    process.exit(1);
  }

  if (jsonMode) {
    console.log(JSON.stringify(preview, null, 2));
    process.exit(0);
  }

  if (writeMode) {
    if (existsSync(preview.targetPath)) {
      console.error(`[starwheel-planning-ticket-create-preview] Refused: file already exists: ${preview.targetPath}`);
      process.exit(1);
    }
    writeFileSync(preview.targetPath, preview.markdownContent, 'utf8');
    console.log(`[starwheel-planning-ticket-create-preview] Written: ${preview.targetPath}`);
    process.exit(0);
  }

  // Default: read-only text preview
  console.log(renderPreviewText(preview));
  process.exit(0);
}
