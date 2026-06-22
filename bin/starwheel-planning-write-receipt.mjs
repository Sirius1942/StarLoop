#!/usr/bin/env node
/**
 * starwheel-planning-write-receipt.mjs
 *
 * Summarises the result of a Starwheel planning batch write or dry-run into
 * a concise receipt suitable for audits and reports.
 *
 * Usage:
 *   node bin/starwheel-planning-batch-preview.mjs --limit=2 --json \
 *     | node bin/starwheel-planning-write-receipt.mjs
 *   node bin/starwheel-planning-write-receipt.mjs --input=result.json
 *   node bin/starwheel-planning-write-receipt.mjs --input=result.json --json
 *
 * Input:
 *   JSON array of preview items (from --json mode) → classified as read-only preview.
 *   JSON object with { items, created, skipped } → classified as write-mode result.
 *
 * Output (default): human-readable receipt.
 * Output (--json): machine-readable receipt object.
 *
 * Safety:
 *   - This script is read-only: it does not create, modify, or delete files.
 *   - Does not modify files outside this queue repository.
 *   - Does not push/deploy/delete data/touch credentials.
 *   - Does not create queues outside this repository.
 */

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const cliArgs = process.argv.slice(2);

function parseFlag(name, fallback = null) {
  const eqPrefix = `--${name}=`;
  const eqArg = cliArgs.find((a) => a.startsWith(eqPrefix));
  if (eqArg) return eqArg.slice(eqPrefix.length);
  const spaceIdx = cliArgs.indexOf(`--${name}`);
  if (spaceIdx !== -1 && spaceIdx + 1 < cliArgs.length && !cliArgs[spaceIdx + 1].startsWith('--')) {
    return cliArgs[spaceIdx + 1];
  }
  return fallback;
}

// ── core logic (exported for tests) ──────────────────────────────────────────

/**
 * Parse raw input JSON and build a structured receipt.
 *
 * Accepts:
 *   - Array of preview items                          → mode: 'preview' (read-only)
 *   - Object { items, created, skipped }              → mode: 'write'
 *   - Array where items carry created/skipped fields  → mode: 'write'
 *
 * @param {string | object | Array} raw  JSON string or already-parsed value.
 * @returns {{
 *   mode:    'preview' | 'write',
 *   total:   number,
 *   created: number | null,
 *   skipped: number | null,
 *   items:   Array<{
 *     ticketId:   string,
 *     targetPath: string,
 *     priority:   number,
 *     safe:       boolean,
 *     conflict:   string | null,
 *   }>,
 * }}
 */
export function buildReceipt(raw) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;

  let itemList;
  let created = null;
  let skipped = null;

  if (Array.isArray(data)) {
    itemList = data;
    // An array whose items carry created/skipped counts signals a write-mode payload
    if (data.some((i) => i && ('created' in i || 'skipped' in i))) {
      created = data.reduce((s, i) => s + (Number(i.created) || 0), 0);
      skipped = data.reduce((s, i) => s + (Number(i.skipped) || 0), 0);
    }
  } else if (data !== null && typeof data === 'object') {
    itemList = Array.isArray(data.items) ? data.items : [];
    if ('created' in data) created = data.created ?? null;
    if ('skipped' in data) skipped = data.skipped ?? null;
  } else {
    throw new Error('Input must be a JSON array or an object with an "items" array.');
  }

  const mode = (created !== null || skipped !== null) ? 'write' : 'preview';

  const items = itemList.map((i) => ({
    ticketId:   String(i.ticketId ?? ''),
    targetPath: String(i.targetPath ?? ''),
    priority:   typeof i.priority === 'number' ? i.priority : (Number(i.priority) || 0),
    safe:       !i.conflict,
    conflict:   i.conflict ?? null,
  }));

  return { mode, total: items.length, created, skipped, items };
}

/**
 * Render a receipt as human-readable text.
 *
 * @param {ReturnType<typeof buildReceipt>} receipt
 * @returns {string}
 */
export function renderReceiptText(receipt) {
  const lines = ['[starwheel-planning-write-receipt]', ''];
  const modeLabel = receipt.mode === 'write' ? 'write' : 'read-only preview';
  lines.push(`Mode:  ${modeLabel}`);

  const countSuffix =
    receipt.created !== null && receipt.skipped !== null
      ? `  (${receipt.created} created, ${receipt.skipped} skipped)`
      : '';
  lines.push(`Total: ${receipt.total} planned item(s)${countSuffix}`);
  lines.push('');
  lines.push('Items:');
  for (let i = 0; i < receipt.items.length; i++) {
    const item = receipt.items[i];
    const safeStr = item.safe ? '[safe]' : `[conflict: ${item.conflict}]`;
    lines.push(
      `  ${i + 1}. Ticket ${item.ticketId}  priority=${item.priority}  ${item.targetPath}  ${safeStr}`,
    );
  }
  lines.push('');
  if (receipt.mode === 'preview') {
    lines.push('Note: read-only preview — no files were written.');
  }
  return lines.join('\n');
}

// ── stdin reader ─────────────────────────────────────────────────────────────

function readStdin() {
  return new Promise((res, rej) => {
    const chunks = [];
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => chunks.push(c));
    process.stdin.on('end', () => res(chunks.join('')));
    process.stdin.on('error', rej);
  });
}

// ── CLI entry point ───────────────────────────────────────────────────────────

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
  const inputPath = parseFlag('input');
  const jsonMode  = cliArgs.includes('--json');

  let rawText;

  if (inputPath) {
    const abs = resolve(inputPath);
    if (!existsSync(abs)) {
      console.error(`[starwheel-planning-write-receipt] Error: file not found: ${abs}`);
      process.exit(1);
    }
    rawText = readFileSync(abs, 'utf8');
  } else {
    rawText = await readStdin();
  }

  let receipt;
  try {
    receipt = buildReceipt(rawText);
  } catch (err) {
    console.error(`[starwheel-planning-write-receipt] Error: invalid JSON input — ${err.message}`);
    process.exit(1);
  }

  if (jsonMode) {
    console.log(JSON.stringify(receipt, null, 2));
  } else {
    console.log(renderReceiptText(receipt));
  }
}
