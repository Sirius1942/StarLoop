#!/usr/bin/env node
/**
 * starwheel-scanner.mjs — rank projects under a root directory for 星轮 suitability.
 *
 * Usage:
 *   node bin/starwheel-scanner.mjs [--root=<path>] [--json]
 *
 * Signals inspected (read-only):
 *   - Git cleanliness (clean working tree = good signal)
 *   - Presence of README, CLAUDE.md, package manifest (package.json / pyproject.toml / Cargo.toml / pom.xml)
 *   - Apparent test/build markers (test dirs, Makefile, build scripts)
 *   - Total file count (very large → caution; very small → likely demo/stub)
 *   - Whether the project looks like documentation, tooling, or demo work
 *
 * Categories:
 *   good      — strong candidate
 *   caution   — usable but needs attention
 *   avoid     — documentation-only, too small, or too noisy
 *
 * Exits 0 always (reporting tool, not a linter).
 */

import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve, basename, dirname } from 'node:path';
import { mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// ── helpers ─────────────────────────────────────────────────────────────────

/** Return direct child directories of `dir` (non-recursive). */
function childDirs(dir) {
  if (!existsSync(dir)) return [];
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return entries.filter((e) => e.isDirectory()).map((e) => join(dir, e.name));
}

/** Count files recursively up to `maxDepth`. */
function countFiles(dir, maxDepth = 4, _depth = 0) {
  if (_depth > maxDepth) return 0;
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
  let count = 0;
  for (const e of entries) {
    if (e.isFile()) { count += 1; continue; }
    if (e.isDirectory()) count += countFiles(join(dir, e.name), maxDepth, _depth + 1);
  }
  return count;
}

/** Check if a path exists (case-insensitive match on the filename list). */
function hasFile(dir, ...names) {
  return names.some((n) => existsSync(join(dir, n)));
}

/** Run git status --porcelain in `dir`; returns null if not a git repo. */
function gitStatus(dir) {
  if (!existsSync(join(dir, '.git'))) return null;
  const result = spawnSync('git', ['status', '--porcelain'], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 5000,
  });
  if (result.error || result.status !== 0) return null;
  return result.stdout.trim();
}

// ── scoring ──────────────────────────────────────────────────────────────────

/**
 * Analyse a single project directory and return a scored record.
 *
 * @param {string} projectDir  Absolute path to the project root
 * @returns {{
 *   project: string,
 *   dir: string,
 *   score: number,
 *   category: 'good'|'caution'|'avoid',
 *   signals: string[],
 *   warnings: string[],
 *   fileCount: number,
 * }}
 */
export function scanProject(projectDir) {
  const project = basename(projectDir);
  const signals = [];
  const warnings = [];
  let score = 0;

  // ── file count ────────────────────────────────────────────────────────────
  const fileCount = countFiles(projectDir);

  if (fileCount === 0) {
    warnings.push('empty directory');
    score -= 5;
  } else if (fileCount < 3) {
    warnings.push(`very few files (${fileCount}) — likely stub or demo`);
    score -= 3;
  } else if (fileCount > 2000) {
    warnings.push(`very large project (${fileCount} files) — may be noisy`);
    score -= 1;
  } else {
    score += 2;
  }

  // ── README ────────────────────────────────────────────────────────────────
  if (hasFile(projectDir, 'README.md', 'README.txt', 'README', 'readme.md')) {
    signals.push('has README');
    score += 2;
  } else {
    warnings.push('no README');
  }

  // ── CLAUDE.md ─────────────────────────────────────────────────────────────
  if (hasFile(projectDir, 'CLAUDE.md')) {
    signals.push('has CLAUDE.md');
    score += 3;
  }

  // ── package manifest ──────────────────────────────────────────────────────
  const manifests = ['package.json', 'pyproject.toml', 'Cargo.toml', 'pom.xml', 'go.mod', 'Gemfile'];
  const foundManifest = manifests.find((m) => existsSync(join(projectDir, m)));
  if (foundManifest) {
    signals.push(`has ${foundManifest}`);
    score += 2;
  } else {
    warnings.push('no package manifest');
  }

  // ── test markers ─────────────────────────────────────────────────────────
  const testMarkers = ['test', 'tests', 'spec', '__tests__', '__test__'];
  const hasTests = testMarkers.some((t) => existsSync(join(projectDir, t)));
  if (hasTests) {
    signals.push('has test directory');
    score += 2;
  }

  // ── build markers ─────────────────────────────────────────────────────────
  const buildMarkers = ['Makefile', 'Dockerfile', '.github', 'scripts', 'build'];
  const hasBuild = buildMarkers.some((b) => existsSync(join(projectDir, b)));
  if (hasBuild) {
    signals.push('has build/CI marker');
    score += 1;
  }

  // ── git cleanliness ───────────────────────────────────────────────────────
  const porcelain = gitStatus(projectDir);
  if (porcelain === null) {
    warnings.push('not a git repository');
    score -= 1;
  } else if (porcelain === '') {
    signals.push('git working tree is clean');
    score += 3;
  } else {
    const lines = porcelain.split('\n').filter(Boolean);
    if (lines.length <= 5) {
      signals.push(`git has ${lines.length} uncommitted change(s)`);
      score += 1;
    } else {
      warnings.push(`git has ${lines.length} uncommitted changes`);
      score -= 1;
    }
  }

  // ── documentation / tooling / demo heuristic ──────────────────────────────
  const lowerName = project.toLowerCase();
  const isDocLike  = /^(doc|docs|notes|wiki|知识|文档|资料)/.test(lowerName);
  const isToolLike = /(loop|queue|scaffold|template|boilerplate|demo|example|sample)/.test(lowerName);

  if (isDocLike) {
    warnings.push('name suggests documentation-only project');
    score -= 2;
  } else if (isToolLike) {
    warnings.push('name suggests tooling/demo project');
    score -= 1;
  }

  // ── category cutoffs ──────────────────────────────────────────────────────
  let category;
  if (score >= 7) {
    category = 'good';
  } else if (score >= 3) {
    category = 'caution';
  } else {
    category = 'avoid';
  }

  return { project, dir: projectDir, score, category, signals, warnings, fileCount };
}

/**
 * Scan all immediate subdirectories of `root` and return sorted results.
 *
 * @param {string} root  Directory whose children are project roots
 * @returns {Array<ReturnType<scanProject>>}
 */
export function scanRoot(root) {
  const dirs = childDirs(root);
  const results = dirs.map((d) => scanProject(d));
  // Sort: good first, then caution, then avoid; within category sort by score desc
  const ORDER = { good: 0, caution: 1, avoid: 2 };
  return results.sort((a, b) =>
    (ORDER[a.category] - ORDER[b.category]) || (b.score - a.score),
  );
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
  const cliRoot    = resolve(parseFlag('root', process.cwd()));
  const jsonMode   = cliArgs.includes('--json');
  const outputPath = parseFlag('output', null);

  if (!existsSync(cliRoot)) {
    console.error(`[starwheel-scanner] ERROR: root not found: ${cliRoot}`);
    process.exit(1);
  }

  const results = scanRoot(cliRoot);

  // ── JSON / file export ──────────────────────────────────────────────────────

  if (jsonMode || outputPath) {
    const cats = { good: 0, caution: 0, avoid: 0 };
    for (const r of results) cats[r.category] += 1;

    const report = JSON.stringify(
      {
        scannedAt: new Date().toISOString(),
        root: cliRoot,
        summary: { total: results.length, good: cats.good, caution: cats.caution, avoid: cats.avoid },
        groups: {
          good:    results.filter((r) => r.category === 'good'),
          caution: results.filter((r) => r.category === 'caution'),
          avoid:   results.filter((r) => r.category === 'avoid'),
        },
        projects: results,
      },
      null,
      2,
    );

    if (outputPath) {
      const absOut = resolve(outputPath);
      mkdirSync(dirname(absOut), { recursive: true });
      writeFileSync(absOut, report, 'utf8');
      if (jsonMode) {
        console.log(report);
      } else {
        console.log(`[starwheel-scanner] report written to ${absOut}`);
      }
      process.exit(0);
    }

    console.log(report);
    process.exit(0);
  }

  // ── text report ─────────────────────────────────────────────────────────────
  const counts = { good: 0, caution: 0, avoid: 0 };
  for (const r of results) counts[r.category] += 1;

  console.log(`[starwheel-scanner] ${new Date().toISOString()}`);
  console.log(`  root    : ${cliRoot}`);
  console.log(`  projects: ${results.length}  good=${counts.good}  caution=${counts.caution}  avoid=${counts.avoid}`);
  console.log('');

  for (const cat of ['good', 'caution', 'avoid']) {
    const group = results.filter((r) => r.category === cat);
    if (group.length === 0) continue;
    const label = cat === 'good' ? '✅ GOOD CANDIDATES' : cat === 'caution' ? '⚠️  CAUTION' : '🚫 AVOID FOR NOW';
    console.log(`── ${label} ──`);
    for (const r of group) {
      console.log(`  ${r.project}  (score ${r.score}, ${r.fileCount} files)`);
      for (const s of r.signals)  console.log(`    + ${s}`);
      for (const w of r.warnings) console.log(`    ! ${w}`);
    }
    console.log('');
  }

  process.exit(0);
}
