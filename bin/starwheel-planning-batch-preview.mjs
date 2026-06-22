#!/usr/bin/env node
/**
 * starwheel-planning-batch-preview.mjs
 *
 * Build a batch planning preview from the top N Starwheel ticket drafts so
 * an empty queue can be replenished after review with less manual work.
 * Default mode is read-only: print a plan of candidate ticket paths, titles,
 * priorities, and safety notes without creating any files.
 *
 * Usage:
 *   node bin/starwheel-planning-batch-preview.mjs [options]
 *
 * Options:
 *   --limit=<n>    / --limit <n>     previews to generate (default 3)
 *   --index=<n>    / --index <n>     1-based start index into the candidate list (default 1)
 *   --priority=<n> / --priority <n>  ticket priority assigned to all previews (default 5)
 *   --json                           emit a JSON array instead of human-readable text
 *   --dry-run                        explicit dry-run flag (default is already read-only)
 *   --write                          write ticket files under doc/tickets/; requires this flag
 *   --input=<file>                   path to a previously-generated scanner JSON report
 *   --root=<path>                    run the scanner live against this directory root
 *
 * Safety:
 *   - Default mode is read-only; no files are created unless --write is given.
 *   - --write only creates files inside this queue's doc/tickets/.
 *   - Duplicate target paths are refused; a created-vs-skipped summary is printed.
 *   - Projects matching STARLOOP_EXCLUDE_PATTERN (env var) are excluded.
 *   - Does not push/deploy/delete data/touch credentials.
 *   - Does not modify files outside this queue repository.
 *
 * Reuses parseFlagFrom, buildPreviewFrontMatter, buildPreviewContent, SAFETY_TEXT,
 * renderPreviewText from starwheel-planning-ticket-create-preview.mjs and
 * buildTicketDrafts from starwheel-planning-ticket-draft.mjs.
 */

import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  parseFlagFrom,
  buildPreviewFrontMatter,
  buildPreviewContent,
  renderPreviewText,
  SAFETY_TEXT,
} from './starwheel-planning-ticket-create-preview.mjs';
import { buildFilename, slugify } from './ticket-generator.mjs';
import { buildTicketDrafts } from './starwheel-planning-ticket-draft.mjs';
import { loadReport } from './starwheel-recommend.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const defaultTicketsDir = join(rootDir, 'doc', 'tickets');
const DEFAULT_ROOT = process.env.STARLOOP_PROJECTS_ROOT ?? null;

// ── argument parsing ──────────────────────────────────────────────────────────

const cliArgs = process.argv.slice(2);

function parseFlag(name, fallback = null) {
  return parseFlagFrom(cliArgs, name, fallback);
}

// ── core logic (exported for tests) ──────────────────────────────────────────

/**
 * Build a batch of preview result objects, one per draft up to `limit`.
 * IDs are assigned sequentially from `nextTicketId(ticketsDir)` onward so each
 * preview gets a distinct ID even though no files are written yet.
 * Items with a slug that already exists on disk get a non-null `conflict` field.
 *
 * @param {{
 *   drafts:     Array<{ project: string, ticketTitle: string, rationale: string,
 *                        safetyNotes: string, verificationCommands: string[] }>,
 *   limit:      number,
 *   index:      number,   // 1-based start index into drafts (default 1)
 *   priority:   number,
 *   ticketsDir: string,
 * }} opts
 * @returns {Array<{
 *   ticketId:        string,
 *   targetPath:      string,
 *   priority:        number,
 *   title:           string,
 *   frontMatter:     string,
 *   markdownContent: string,
 *   safetyText:      string,
 *   conflict:        string | null,
 * }>}
 */
export function buildBatchPreviews({ drafts, limit, index = 1, priority, ticketsDir }) {
  if (drafts.length === 0) {
    throw new Error('No actionable Starwheel planning candidates found.');
  }

  // Apply 1-based index: skip the first (index-1) drafts
  const offset = Math.max(0, (index || 1) - 1);
  const slicedDrafts = offset > 0 ? drafts.slice(offset) : drafts;
  if (slicedDrafts.length === 0) {
    throw new Error(`No actionable Starwheel planning candidates found at index ${index}.`);
  }

  const effective = Math.max(1, Math.min(slicedDrafts.length, limit));

  // Compute base ticket number from existing files
  const existingFiles = existsSync(ticketsDir) ? readdirSync(ticketsDir) : [];
  const nums = existingFiles
    .filter((f) => f.endsWith('.md'))
    .map((f) => Number.parseInt(f.split('-')[0], 10))
    .filter((n) => !Number.isNaN(n));
  const maxNum = nums.length > 0 ? Math.max(...nums) : 0;

  // Track slugs seen so far (disk + intra-batch) to detect duplicates
  const seenSlugs = new Set(
    existingFiles
      .filter((f) => f.endsWith('.md'))
      .map((f) => f.replace(/^\d+-/, '').replace(/\.md$/, '')),
  );

  const previews = [];
  for (let i = 0; i < effective; i++) {
    const draft = slicedDrafts[i];
    const titleSlug = slugify(draft.ticketTitle);
    const id = String(maxNum + 1 + i).padStart(3, '0');
    const filename = buildFilename(id, draft.ticketTitle);
    const targetPath = join(ticketsDir, filename);
    const frontMatter = buildPreviewFrontMatter(id, priority);
    const markdownContent = buildPreviewContent(id, draft.ticketTitle, priority, draft);

    let conflict = null;
    if (seenSlugs.has(titleSlug)) {
      conflict = `slug "${titleSlug}" already exists`;
    } else if (existsSync(targetPath)) {
      conflict = `file already exists: ${targetPath}`;
    }
    // Reserve slug to catch intra-batch duplicates
    seenSlugs.add(titleSlug);

    previews.push({
      ticketId: id,
      targetPath,
      priority,
      title: draft.ticketTitle,
      frontMatter,
      markdownContent,
      safetyText: SAFETY_TEXT,
      conflict,
    });
  }

  return previews;
}

/**
 * Render a batch of previews as human-readable text.
 *
 * @param {ReturnType<typeof buildBatchPreviews>} previews
 * @returns {string}
 */
export function renderBatchPreviewText(previews) {
  const lines = [
    '[starwheel-planning-batch-preview]',
    '',
    `Batch: ${previews.length} ticket preview(s)  (read-only — pass --write to create files)`,
    '',
  ];
  for (let i = 0; i < previews.length; i++) {
    lines.push('═'.repeat(60));
    lines.push(`Preview ${i + 1} of ${previews.length}`);
    if (previews[i].conflict) {
      lines.push(`  ⚠ Conflict: ${previews[i].conflict}`);
    }
    lines.push('');
    lines.push(renderPreviewText(previews[i]));
    lines.push('');
  }
  return lines.join('\n');
}

// ── CLI entry point ───────────────────────────────────────────────────────────

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
  const inputPath   = parseFlag('input');
  const rootArg     = parseFlag('root');
  const limitRaw    = parseFlag('limit', '3');
  const indexRaw    = parseFlag('index', '1');
  const priorityRaw = parseFlag('priority', '5');
  const jsonMode    = cliArgs.includes('--json');
  const writeMode   = cliArgs.includes('--write');

  const limit    = Math.max(1, Number.parseInt(limitRaw, 10) || 3);
  const index    = Math.max(1, Number.parseInt(indexRaw, 10) || 1);
  const priority = Math.max(0, Number.parseInt(priorityRaw, 10) || 5);

  const report = loadReport({
    inputPath: inputPath ? resolve(inputPath) : null,
    root: rootArg || DEFAULT_ROOT,
  });

  // Request enough drafts to cover offset + limit
  const drafts = buildTicketDrafts(report, {
    limit: index - 1 + limit,
    root: rootArg ? resolve(rootArg) : DEFAULT_ROOT,
  });

  const ticketsDir = process.env.RALPH_TICKETS_DIR ?? defaultTicketsDir;

  let previews;
  try {
    previews = buildBatchPreviews({ drafts, limit, index, priority, ticketsDir });
  } catch (err) {
    console.error(`[starwheel-planning-batch-preview] Error: ${err.message}`);
    process.exit(1);
  }

  if (writeMode) {
    let created = 0;
    let skipped = 0;
    for (const p of previews) {
      if (p.conflict) {
        process.stderr.write(`[starwheel-planning-batch-preview] Skipped (${p.conflict}): ${p.targetPath}\n`);
        skipped++;
        continue;
      }
      if (existsSync(p.targetPath)) {
        process.stderr.write(`[starwheel-planning-batch-preview] Skipped (file already exists): ${p.targetPath}\n`);
        skipped++;
        continue;
      }
      writeFileSync(p.targetPath, p.markdownContent, 'utf8');
      process.stderr.write(`[starwheel-planning-batch-preview] Written: ${p.targetPath}\n`);
      created++;
    }
    if (jsonMode) {
      // Emit { items, created, skipped } envelope so write-receipt classifies this as mode:'write'
      console.log(JSON.stringify({ items: previews, created, skipped }, null, 2));
    } else {
      console.log(`[starwheel-planning-batch-preview] Summary: ${created} created, ${skipped} skipped.`);
    }
    process.exit(0);
  }

  if (jsonMode) {
    console.log(JSON.stringify(previews, null, 2));
    process.exit(0);
  }

  // Default: read-only text preview
  console.log(renderBatchPreviewText(previews));
  process.exit(0);
}
