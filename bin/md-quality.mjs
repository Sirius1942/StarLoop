#!/usr/bin/env node
/**
 * md-quality.mjs — scan a Markdown directory and report quality findings.
 *
 * Usage:
 *   node bin/md-quality.mjs [--dir=<path>] [--line-limit=<n>] [--json]
 *
 * Checks performed (per file):
 *   - File is readable UTF-8
 *   - Has at least one H1 heading
 *   - H1 heading text is non-empty
 *   - No duplicate H1 titles across files
 *   - No lines exceeding --line-limit characters (default 200)
 *   - File ends with a trailing newline
 *
 * --json emits a single-line JSON object:
 *   { schemaVersion, results: [{file, issues}], duplicates, totalIssues, pass }
 *
 * Exits 0 if all files pass, 1 if any finding is reported.
 */

import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_LINE_LIMIT = 200;

// ── core checker (exported for tests) ──────────────────────────────────────

/**
 * Check a single Markdown file.
 * @param {string} filePath  Absolute path to the .md file
 * @param {number} limit     Maximum allowed line length
 * @returns {{ file: string, issues: string[] }}
 */
export function checkFile(filePath, limit = DEFAULT_LINE_LIMIT) {
  const issues = [];

  let content;
  try {
    content = readFileSync(filePath, 'utf8');
  } catch (err) {
    issues.push(`unreadable: ${err.message}`);
    return { file: filePath, issues };
  }

  // Trailing newline
  if (content.length > 0 && !content.endsWith('\n')) {
    issues.push('missing trailing newline');
  }

  const lines = content.split('\n');

  // Long lines (ignore the synthetic empty line after final \n split)
  lines.forEach((line, idx) => {
    if (line.length > limit) {
      issues.push(`line ${idx + 1} exceeds ${limit} chars (length=${line.length})`);
    }
  });

  // H1 presence and emptiness
  const h1Lines = lines.filter((l) => /^#\s/.test(l));
  if (h1Lines.length === 0) {
    issues.push('no H1 heading found');
  } else {
    for (const h1 of h1Lines) {
      const title = h1.replace(/^#\s+/, '').trim();
      if (title === '') {
        issues.push('empty H1 heading');
      }
    }
  }

  return { file: filePath, issues };
}

/**
 * Scan a directory for .md files and run quality checks.
 * @param {string} dir       Directory to scan
 * @param {number} limit     Maximum allowed line length
 * @returns {{ results: Array<{file:string,issues:string[]}>, duplicates: string[] }}
 */
export function checkDirectory(dir, limit = DEFAULT_LINE_LIMIT) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    return { results: [], duplicates: [], error: `directory not found: ${dir}` };
  }

  const files = readdirSync(dir, { withFileTypes: true })
    .filter((d) => !d.isDirectory() && d.name.endsWith('.md'))
    .map((d) => join(dir, d.name))
    .sort();

  const results = files.map((f) => checkFile(f, limit));

  // Duplicate H1 title detection (across all files)
  const h1Map = new Map(); // title → [files]
  for (const { file } of results) {
    let content;
    try { content = readFileSync(file, 'utf8'); } catch { continue; }
    const titles = content.split('\n')
      .filter((l) => /^#\s/.test(l))
      .map((l) => l.replace(/^#\s+/, '').trim())
      .filter(Boolean);
    for (const t of titles) {
      if (!h1Map.has(t)) h1Map.set(t, []);
      h1Map.get(t).push(file);
    }
  }

  const duplicates = [];
  for (const [title, files] of h1Map.entries()) {
    if (files.length > 1) {
      duplicates.push(`duplicate H1 "${title}" in: ${files.join(', ')}`);
    }
  }

  return { results, duplicates };
}

// ── CLI entry point ─────────────────────────────────────────────────────────

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) {
  const cliArgs  = process.argv.slice(2);
  const flagDir  = cliArgs.find((a) => a.startsWith('--dir='));
  const flagLim  = cliArgs.find((a) => a.startsWith('--line-limit='));
  const jsonMode = cliArgs.includes('--json');
  const targetDir = resolve(flagDir ? flagDir.slice('--dir='.length) : process.cwd());
  const lineLimit = flagLim
    ? Number.parseInt(flagLim.slice('--line-limit='.length), 10)
    : DEFAULT_LINE_LIMIT;

  const { results, duplicates, error } = checkDirectory(targetDir, lineLimit);

  if (error) {
    if (jsonMode) {
      console.log(JSON.stringify({ schemaVersion: '1', error }));
    } else {
      console.error(`[md-quality] ERROR: ${error}`);
    }
    process.exit(1);
  }

  let totalIssues = 0;
  for (const { issues } of results) totalIssues += issues.length;
  totalIssues += duplicates.length;
  const pass = totalIssues === 0;

  if (jsonMode) {
    console.log(JSON.stringify({
      schemaVersion: '1',
      results,
      duplicates,
      totalIssues,
      pass,
    }));
    process.exit(pass ? 0 : 1);
  }

  for (const { file, issues } of results) {
    if (issues.length > 0) {
      console.log(`FAIL  ${file}`);
      for (const issue of issues) {
        console.log(`      - ${issue}`);
      }
    } else {
      console.log(`PASS  ${file}`);
    }
  }

  for (const dup of duplicates) {
    console.log(`FAIL  [cross-file] ${dup}`);
  }

  const fileCount = results.length;
  console.log(`\nScanned ${fileCount} file(s), ${totalIssues} issue(s) found.`);

  if (pass) {
    console.log('Result: PASS');
    process.exit(0);
  } else {
    console.log('Result: FAIL');
    process.exit(1);
  }
}
