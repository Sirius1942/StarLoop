#!/usr/bin/env node
/**
 * file-indexer.mjs — scan a project root and build a concise file index.
 *
 * Usage:
 *   node bin/file-indexer.mjs [--dir=<path>] [--ext=<.md,.js,...>] [--max-depth=<n>] [--json]
 *
 * Output:
 *   Cron-friendly summary to stdout (exit 0 on success).
 *   --json emits a JSON array of file records to stdout instead.
 *
 * Categories:
 *   doc      .md .txt .rst
 *   config   .json .yaml .yml .toml .env .ini
 *   asset    .png .jpg .jpeg .gif .svg .ico .webp .mp4 .mp3 .pdf
 *   code     .js .mjs .cjs .ts .tsx .jsx .py .sh .rb .go .rs .java .c .cpp .h
 *   other    everything else
 */

import { readdirSync, statSync, existsSync } from 'node:fs';
import { join, extname, resolve, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_MAX_DEPTH = 10;

// ── argument parsing helper (shared by CLI and tests via runCLI) ────────────

function parseFlag(args, name, fallback) {
  const prefix = `--${name}=`;
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

// ── category mapping ────────────────────────────────────────────────────────

const CAT_MAP = {
  '.md':   'doc',  '.txt':  'doc',  '.rst':  'doc',
  '.json': 'config', '.yaml': 'config', '.yml': 'config',
  '.toml': 'config', '.env':  'config', '.ini': 'config',
  '.png':  'asset', '.jpg': 'asset', '.jpeg': 'asset',
  '.gif':  'asset', '.svg': 'asset', '.ico':  'asset',
  '.webp': 'asset', '.mp4': 'asset', '.mp3':  'asset', '.pdf': 'asset',
  '.js':   'code',  '.mjs': 'code',  '.cjs':  'code',
  '.ts':   'code',  '.tsx': 'code',  '.jsx':  'code',
  '.py':   'code',  '.sh':  'code',  '.rb':   'code',
  '.go':   'code',  '.rs':  'code',  '.java': 'code',
  '.c':    'code',  '.cpp': 'code',  '.h':    'code',
};

function getCategory(ext) {
  return CAT_MAP[ext.toLowerCase()] ?? 'other';
}

// ── core indexer (exported for tests) ──────────────────────────────────────

/**
 * Recursively index files under `dir`.
 * @param {string} dir          Root directory to scan
 * @param {object} opts
 * @param {Set<string>|null} opts.allowedExts   Allowed extensions (null = all)
 * @param {number}           opts.maxDepth      Max recursion depth (default 10)
 * @param {number}           [opts._depth]      Internal recursion counter
 * @returns {Array<{path:string,ext:string,size:number,mtime:string,category:string}>}
 */
export function indexDirectory(dir, { allowedExts = null, maxDepth = DEFAULT_MAX_DEPTH, _depth = 0 } = {}) {
  if (!existsSync(dir)) return [];

  let stat;
  try { stat = statSync(dir); } catch { return []; }
  if (!stat.isDirectory()) return [];

  if (_depth > maxDepth) return [];

  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return []; }

  const records = [];

  for (const entry of entries) {
    const fullPath = join(dir, entry.name);

    if (entry.isDirectory()) {
      const sub = indexDirectory(fullPath, { allowedExts, maxDepth, _depth: _depth + 1 });
      records.push(...sub);
      continue;
    }

    if (!entry.isFile()) continue;

    const ext = extname(entry.name).toLowerCase();
    if (allowedExts && !allowedExts.has(ext)) continue;

    let fileStat;
    try { fileStat = statSync(fullPath); } catch { continue; }

    records.push({
      path:     fullPath,
      ext:      ext || '(none)',
      size:     fileStat.size,
      mtime:    fileStat.mtime.toISOString(),
      category: getCategory(ext),
    });
  }

  return records;
}

/**
 * Summarise an index into counts per category and total size.
 * @param {Array} records
 * @returns {{ totalFiles: number, totalBytes: number, byCategory: Record<string,number> }}
 */
export function summarise(records) {
  const byCategory = {};
  let totalBytes = 0;

  for (const r of records) {
    byCategory[r.category] = (byCategory[r.category] ?? 0) + 1;
    totalBytes += r.size;
  }

  return { totalFiles: records.length, totalBytes, byCategory };
}

// ── CLI entry point ─────────────────────────────────────────────────────────

// Guard: only run CLI logic when invoked directly, not when imported by tests.
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) {
  const cliArgs   = process.argv.slice(2);
  const targetDir = resolve(parseFlag(cliArgs, 'dir', process.cwd()));
  const extFilter = parseFlag(cliArgs, 'ext', '');
  const maxDepth  = Number.parseInt(parseFlag(cliArgs, 'max-depth', String(DEFAULT_MAX_DEPTH)), 10);
  const jsonMode  = cliArgs.includes('--json');
  const allowedExts = extFilter
    ? new Set(extFilter.split(',').map((e) => e.trim().toLowerCase()))
    : null;

  if (!existsSync(targetDir)) {
    console.error(`[file-indexer] ERROR: directory not found: ${targetDir}`);
    process.exit(1);
  }

  const records = indexDirectory(targetDir, { allowedExts, maxDepth });

  if (jsonMode) {
    const out = records.map((r) => ({ ...r, path: relative(targetDir, r.path) }));
    console.log(JSON.stringify(out, null, 2));
    process.exit(0);
  }

  const { totalFiles, totalBytes, byCategory } = summarise(records);
  const kb = (totalBytes / 1024).toFixed(1);
  const ts = new Date().toISOString();

  console.log(`[file-indexer] ${ts}`);
  console.log(`  root       : ${targetDir}`);
  console.log(`  total files: ${totalFiles}`);
  console.log(`  total size : ${kb} KB`);
  console.log(`  by category:`);
  for (const [cat, count] of Object.entries(byCategory).sort()) {
    console.log(`    ${cat.padEnd(8)}: ${count}`);
  }
  if (totalFiles === 0) {
    console.log('  (no files matched)');
  }
  process.exit(0);
}
