#!/usr/bin/env node
/**
 * project-status.mjs — summarize a project root into a concise status report.
 *
 * Usage:
 *   node bin/project-status.mjs [--dir=<path>] [--recent=<n>] [--json]
 *
 * Output (cron-friendly text by default):
 *   - File counts by category (doc / config / asset / code / other)
 *   - Total size in KB
 *   - N most-recently-modified files (default 5)
 *   - Markdown quality pass/fail for the target directory
 *
 * --json emits a single JSON object instead.
 *
 * Exits 0 always (this is a reporting tool, not a linter).
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { indexDirectory, summarise } from './file-indexer.mjs';
import { checkDirectory }           from './md-quality.mjs';

const DEFAULT_RECENT = 5;

// ── core reporter (exported for tests) ──────────────────────────────────────

/**
 * Build a status report for a project directory.
 *
 * @param {string} dir      Project root to inspect
 * @param {object} opts
 * @param {number} [opts.recentN=5]   Number of recently-modified files to list
 * @returns {{
 *   dir: string,
 *   generatedAt: string,
 *   totalFiles: number,
 *   totalBytes: number,
 *   byCategory: Record<string,number>,
 *   recentFiles: Array<{path:string,mtime:string}>,
 *   mdQuality: { pass: boolean, fileCount: number, issueCount: number }
 * }}
 */
export function buildStatusReport(dir, { recentN: n = DEFAULT_RECENT } = {}) {
  const generatedAt = new Date().toISOString();

  // File index
  const records = indexDirectory(dir);
  const { totalFiles, totalBytes, byCategory } = summarise(records);

  // Recent files — sort descending by mtime, take top N
  const recentFiles = [...records]
    .sort((a, b) => b.mtime.localeCompare(a.mtime))
    .slice(0, n)
    .map((r) => ({ path: r.path, mtime: r.mtime }));

  // Markdown quality
  const { results: mdResults, duplicates } = checkDirectory(dir);
  const issueCount = mdResults.reduce((acc, r) => acc + r.issues.length, 0) + duplicates.length;
  const mdQuality = {
    pass:      issueCount === 0,
    fileCount: mdResults.length,
    issueCount,
  };

  return { dir, generatedAt, totalFiles, totalBytes, byCategory, recentFiles, mdQuality };
}

// ── CLI entry point ──────────────────────────────────────────────────────────

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) {
  const cliArgs  = process.argv.slice(2);
  function parseFlag(name, fallback) {
    const prefix = `--${name}=`;
    const hit = cliArgs.find((a) => a.startsWith(prefix));
    return hit ? hit.slice(prefix.length) : fallback;
  }
  const targetDir = resolve(parseFlag('dir', process.cwd()));
  const recentN   = Number.parseInt(parseFlag('recent', String(DEFAULT_RECENT)), 10);
  const jsonMode  = cliArgs.includes('--json');

  if (!existsSync(targetDir)) {
    console.error(`[project-status] ERROR: directory not found: ${targetDir}`);
    process.exit(1);
  }

  const report = buildStatusReport(targetDir, { recentN });

  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2));
    process.exit(0);
  }

  const kb = (report.totalBytes / 1024).toFixed(1);
  console.log(`[project-status] ${report.generatedAt}`);
  console.log(`  dir        : ${report.dir}`);
  console.log(`  total files: ${report.totalFiles}`);
  console.log(`  total size : ${kb} KB`);
  console.log(`  by category:`);
  for (const [cat, count] of Object.entries(report.byCategory).sort()) {
    console.log(`    ${cat.padEnd(8)}: ${count}`);
  }
  if (report.totalFiles === 0) {
    console.log('  (no files found)');
  }
  console.log(`  recent (top ${recentN}):`);
  if (report.recentFiles.length === 0) {
    console.log('    (none)');
  } else {
    for (const f of report.recentFiles) {
      console.log(`    ${f.mtime}  ${f.path}`);
    }
  }
  const mdStatus = report.mdQuality.pass ? 'PASS' : `FAIL (${report.mdQuality.issueCount} issue(s))`;
  console.log(`  md-quality : ${mdStatus} (${report.mdQuality.fileCount} .md file(s))`);
  process.exit(0);
}
