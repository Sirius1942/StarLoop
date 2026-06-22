#!/usr/bin/env node
/**
 * starwheel-planning-write-safety-check.mjs
 *
 * Validate a Starwheel planning batch-preview JSON before any --write operation
 * is trusted.  Accepts JSON via stdin or --input=<path>.  Reports PASS/FAIL in
 * human-readable text by default; use --json for machine-readable output.
 *
 * Usage:
 *   node bin/starwheel-planning-batch-preview.mjs --limit=2 --json \
 *     | node bin/starwheel-planning-write-safety-check.mjs
 *
 *   node bin/starwheel-planning-write-safety-check.mjs --input=preview.json
 *   node bin/starwheel-planning-write-safety-check.mjs --input=preview.json --json
 *
 * Exit codes:
 *   0  all checks passed
 *   1  one or more checks failed (or unreadable input)
 *
 * Safety:
 *   - Default/preview mode is read-only: never creates, modifies, deletes,
 *     pushes, deploys, or touches credentials.
 *   - Does not modify files outside this queue repository.
 */

import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const QUEUE_ROOT = resolve(__dirname, '..');
const TICKETS_DIR = resolve(QUEUE_ROOT, 'doc', 'tickets');

// ── validation logic (exported for tests) ────────────────────────────────────

/**
 * Pattern for content that should not appear in ticket titles or paths.
 * Detects deployment/credential keywords and any STARLOOP_EXCLUDE_PATTERN match.
 */
const UNSAFE_RE = /\bdeploy\b|credential|password|secret/i;

/**
 * Read the exclusion pattern at call time so tests can set the env var after
 * module load.
 * @returns {RegExp|null}
 */
function getExcludeRe() {
  return process.env.STARLOOP_EXCLUDE_PATTERN
    ? new RegExp(process.env.STARLOOP_EXCLUDE_PATTERN, 'i')
    : null;
}

/**
 * @typedef {Object} CheckResult
 * @property {string}   name    human-readable check name
 * @property {boolean}  ok      true = passed
 * @property {string}   detail  explanation (empty string on pass)
 */

/**
 * Validate a parsed batch-preview payload.
 *
 * The payload may be:
 *   - an array of preview items  (plain batch-preview --json output)
 *   - an envelope object with { items, created, skipped } (write-receipt style)
 *
 * @param {unknown} payload
 * @returns {{ ok: boolean, itemCount: number, checks: CheckResult[] }}
 */
export function validateBatchPreview(payload) {
  const checks = [];

  // ── extract item list ──────────────────────────────────────────────────────
  let items = [];
  let hasWriteMetadata = false;
  let created = null;
  let skipped = null;

  if (Array.isArray(payload)) {
    items = payload;
  } else if (payload && typeof payload === 'object') {
    if (Array.isArray(payload.items)) {
      items = payload.items;
      hasWriteMetadata = 'created' in payload || 'skipped' in payload;
      created = payload.created ?? null;
      skipped = payload.skipped ?? null;
    }
  }

  // Check: payload must be array or array-envelope
  const isArrayOrEnvelope = Array.isArray(payload) ||
    (payload && typeof payload === 'object' && Array.isArray(payload.items));
  checks.push({
    name: 'valid-shape',
    ok: isArrayOrEnvelope,
    detail: isArrayOrEnvelope ? '' : 'payload is not an array or {items} envelope',
  });

  if (!isArrayOrEnvelope) {
    return { ok: false, itemCount: 0, checks, hasWriteMetadata, created, skipped };
  }

  // Check: non-empty
  checks.push({
    name: 'non-empty',
    ok: items.length > 0,
    detail: items.length > 0 ? '' : 'batch contains no items',
  });

  // Check: every target path stays under doc/tickets/
  const badPaths = items
    .filter((it) => typeof it.targetPath !== 'string' ||
      !resolve(it.targetPath).startsWith(TICKETS_DIR))
    .map((it) => it.targetPath ?? '(missing targetPath)');

  checks.push({
    name: 'safe-paths',
    ok: badPaths.length === 0,
    detail: badPaths.length === 0
      ? ''
      : `unsafe targetPath(s): ${badPaths.join(', ')}`,
  });

  // Check: ticket ids are unique
  const ids = items.map((it) => it.ticketId).filter(Boolean);
  const dupIds = ids.filter((id, i) => ids.indexOf(id) !== i);
  checks.push({
    name: 'unique-ids',
    ok: dupIds.length === 0,
    detail: dupIds.length === 0 ? '' : `duplicate ticketId(s): ${[...new Set(dupIds)].join(', ')}`,
  });

  // Check: target paths are unique
  const paths = items.map((it) => it.targetPath).filter(Boolean);
  const dupPaths = paths.filter((p, i) => paths.indexOf(p) !== i);
  checks.push({
    name: 'unique-paths',
    ok: dupPaths.length === 0,
    detail: dupPaths.length === 0 ? '' : `duplicate targetPath(s): ${[...new Set(dupPaths)].join(', ')}`,
  });

  // Check: no unsafe or excluded wording in titles or paths
  const excludeRe = getExcludeRe();
  const unsafeHits = items.filter((it) => {
    const text = `${it.title ?? ''} ${it.targetPath ?? ''}`;
    return UNSAFE_RE.test(text) || (excludeRe && excludeRe.test(text));
  }).map((it) => it.title ?? it.targetPath);
  checks.push({
    name: 'no-excluded-content',
    ok: unsafeHits.length === 0,
    detail: unsafeHits.length === 0
      ? ''
      : `Excluded/unsafe content found in: ${unsafeHits.join(', ')}`,
  });

  // Check: every item has Markdown content
  const noContent = items.filter((it) =>
    typeof it.markdownContent !== 'string' || it.markdownContent.trim() === '',
  ).map((it) => it.ticketId ?? it.targetPath ?? '(unknown)');
  checks.push({
    name: 'has-content',
    ok: noContent.length === 0,
    detail: noContent.length === 0
      ? ''
      : `missing markdownContent in item(s): ${noContent.join(', ')}`,
  });

  // Check: default/preview mode is read-only (no --write flag in content)
  // We flag if any item's markdownContent references a destructive write signal.
  // In practice the batch-preview --json output is always read-only; we confirm
  // by checking none of the items carry an explicit `wroteFile: true` flag.
  const writtenItems = items.filter((it) => it.wroteFile === true)
    .map((it) => it.ticketId ?? '(unknown)');
  checks.push({
    name: 'read-only-mode',
    ok: writtenItems.length === 0,
    detail: writtenItems.length === 0
      ? ''
      : `items marked wroteFile:true (--write was active): ${writtenItems.join(', ')}`,
  });

  const ok = checks.every((c) => c.ok);
  return { ok, itemCount: items.length, checks, hasWriteMetadata, created, skipped };
}

/**
 * Render a validation result as human-readable text.
 *
 * @param {ReturnType<typeof validateBatchPreview>} result
 * @returns {string}
 */
export function renderValidationText(result) {
  const lines = ['[starwheel-planning-write-safety-check]', ''];

  if (result.hasWriteMetadata) {
    lines.push(
      `Write metadata present — created: ${result.created ?? '?'}, skipped: ${result.skipped ?? '?'}`,
      '(summarised; no files written by this validator)',
      '',
    );
  }

  lines.push(`Items validated: ${result.itemCount}`);
  lines.push('');

  for (const check of result.checks) {
    const icon = check.ok ? '✓' : '✗';
    lines.push(`  ${icon} ${check.name}${check.detail ? `: ${check.detail}` : ''}`);
  }

  lines.push('');
  lines.push(result.ok ? 'PASS' : 'FAIL');
  return lines.join('\n');
}

// ── stdin reader ──────────────────────────────────────────────────────────────

/**
 * Read all of stdin as a string (resolves when stdin closes).
 * @returns {Promise<string>}
 */
function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => chunks.push(chunk));
    process.stdin.on('end', () => resolve(chunks.join('')));
    process.stdin.on('error', reject);
  });
}

// ── CLI entry point ───────────────────────────────────────────────────────────

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
  const cliArgs = process.argv.slice(2);

  const jsonMode = cliArgs.includes('--json');

  // --input=<path> or --input <path>
  let inputPath = null;
  for (let i = 0; i < cliArgs.length; i++) {
    if (cliArgs[i].startsWith('--input=')) {
      inputPath = cliArgs[i].slice('--input='.length);
    } else if (cliArgs[i] === '--input' && cliArgs[i + 1]) {
      inputPath = cliArgs[i + 1];
    }
  }

  let rawJson;
  try {
    if (inputPath) {
      rawJson = readFileSync(resolve(inputPath), 'utf8');
    } else {
      rawJson = await readStdin();
    }
  } catch (err) {
    process.stderr.write(`[starwheel-planning-write-safety-check] Error reading input: ${err.message}\n`);
    process.exit(1);
  }

  let payload;
  try {
    payload = JSON.parse(rawJson);
  } catch (err) {
    if (jsonMode) {
      process.stdout.write(JSON.stringify({ ok: false, error: `invalid JSON: ${err.message}` }, null, 2) + '\n');
    } else {
      process.stderr.write(`[starwheel-planning-write-safety-check] Invalid JSON: ${err.message}\n`);
      process.stdout.write('FAIL\n');
    }
    process.exit(1);
  }

  const result = validateBatchPreview(payload);

  if (jsonMode) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } else {
    process.stdout.write(renderValidationText(result) + '\n');
  }

  process.exit(result.ok ? 0 : 1);
}
