#!/usr/bin/env node
/**
 * skill-curator.mjs — periodic skill lifecycle management.
 *
 * Scans skills/ directory, identifies stale skills (last_used_at older than
 * --stale-days), and moves them to skills/.archive/. Never deletes files.
 *
 * Usage:
 *   node bin/skill-curator.mjs [--dry-run] [--stale-days=30] [--json] [--instance-root=<path>]
 *
 * Options:
 *   --dry-run            List stale skills without moving anything.
 *   --stale-days=N       Days before a skill is considered stale (default 30).
 *   --json               Emit a single-line JSON object instead of text.
 *   --instance-root=<p>  StarLoop instance root (default: STARLOOP_INSTANCE_ROOT /
 *                        cwd). See .pb/design/starloop-framework-vs-instance.md —
 *                        skills default under <instance-root>/skills, not under
 *                        this framework package's own directory.
 *
 * Staleness rule:
 *   - Read last_used_at from YAML front-matter of each SKILL.md.
 *   - If absent, treat as epoch 0 (always stale).
 *
 * Exit codes:
 *   0 — success (or dry-run)
 *   1 — error
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
/** Framework package root (StarLoop repo). Never treat this as a business instance. */
const frameworkRoot = resolve(__dirname, '..');

const earlyArgs = process.argv.slice(2);
function earlyFlag(name) {
  const prefix = `--${name}=`;
  const hit = earlyArgs.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

/** Instance root — same rules as ralph-loop.mjs (framework vs instance). */
const instanceRoot = resolve(
  earlyFlag('instance-root')
  ?? process.env.STARLOOP_INSTANCE_ROOT
  ?? process.cwd(),
);
const skillsDir = join(instanceRoot, 'skills');

const STALE_DEFAULT_DAYS = 30;
const MS_PER_DAY         = 24 * 60 * 60 * 1000;

// ── YAML front-matter helpers ─────────────────────────────────────────────────

/**
 * Extract a scalar field from YAML front-matter text (the block between `---`
 * delimiters). Uses a simple line-by-line approach; covers the subset of YAML
 * produced by skill-review.mjs.
 *
 * @param {string} text    Full file content.
 * @param {string} field   Field name to look for (e.g. "last_used_at").
 * @returns {string|null}  Raw string value, or null if absent.
 */
export function extractFrontMatterField(text, field) {
  if (!text.startsWith('---')) return null;
  const end = text.indexOf('\n---', 3);
  if (end === -1) return null;
  const fm = text.slice(3, end);
  const re = new RegExp(`^${field}:\\s*(.+)$`, 'm');
  const m  = fm.match(re);
  return m ? m[1].trim() : null;
}

// ── Core logic ────────────────────────────────────────────────────────────────

/**
 * Scan `sDir` for skill subdirectories that contain a SKILL.md file.
 * Returns one entry per skill.
 *
 * @param {string} sDir
 * @returns {{ slug: string, skillFile: string, lastUsedAt: Date|null }[]}
 */
export function listSkills(sDir = skillsDir) {
  if (!existsSync(sDir)) return [];

  return readdirSync(sDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== '.archive')
    .map((d) => {
      const skillFile = join(sDir, d.name, 'SKILL.md');
      if (!existsSync(skillFile)) return null;

      const text       = readFileSync(skillFile, 'utf8');
      const raw        = extractFrontMatterField(text, 'last_used_at');
      const lastUsedAt = raw ? new Date(raw) : null;

      return { slug: d.name, skillFile, lastUsedAt };
    })
    .filter(Boolean);
}

/**
 * Identify stale skills.
 *
 * @param {{ slug: string, skillFile: string, lastUsedAt: Date|null }[]} skills
 * @param {number} staleDays  Number of days before a skill is stale.
 * @param {Date}   [now]      Reference date (defaults to Date.now()).
 * @returns {typeof skills}
 */
export function findStaleSkills(skills, staleDays = STALE_DEFAULT_DAYS, now = new Date()) {
  const cutoff = now.getTime() - staleDays * MS_PER_DAY;
  return skills.filter(({ lastUsedAt }) => {
    if (!lastUsedAt) return true;               // never used → always stale
    return lastUsedAt.getTime() < cutoff;
  });
}

/**
 * Archive a single skill by moving its parent directory to `.archive/<slug>`.
 *
 * @param {string} slug     Skill directory name.
 * @param {string} sDir     Skills root directory.
 */
export function archiveSkill(slug, sDir = skillsDir) {
  const src     = join(sDir, slug);
  const archDir = join(sDir, '.archive');
  mkdirSync(archDir, { recursive: true });
  const dst = join(archDir, slug);
  renameSync(src, dst);
}

/**
 * Run the curator pipeline.
 *
 * @param {{ dryRun?: boolean, staleDays?: number, sDir?: string, jsonMode?: boolean }} opts
 * @returns {number}  exit code
 */
export function runCurator({
  dryRun    = false,
  staleDays = STALE_DEFAULT_DAYS,
  sDir      = skillsDir,
  jsonMode  = false,
} = {}) {
  const skills = listSkills(sDir);
  const stale  = findStaleSkills(skills, staleDays);

  const staleInfo = stale.map(({ slug, lastUsedAt }) => ({
    slug,
    lastUsedAt: lastUsedAt ? lastUsedAt.toISOString() : null,
  }));

  if (stale.length === 0) {
    if (jsonMode) {
      console.log(JSON.stringify({ schemaVersion: '1', dryRun, archived: [], message: 'no stale skills found' }));
    } else {
      console.log('[skill-curator] No stale skills found.');
    }
    return 0;
  }

  if (dryRun) {
    if (jsonMode) {
      console.log(JSON.stringify({ schemaVersion: '1', dryRun: true, wouldArchive: staleInfo }));
    } else {
      console.log(`[skill-curator] --dry-run: ${stale.length} skill(s) would be archived:`);
      for (const { slug, lastUsedAt } of stale) {
        const age = lastUsedAt ? `last used ${lastUsedAt.toISOString()}` : 'never used';
        console.log(`  • ${slug}  (${age})`);
      }
    }
    return 0;
  }

  for (const { slug } of stale) {
    archiveSkill(slug, sDir);
  }

  if (jsonMode) {
    console.log(JSON.stringify({ schemaVersion: '1', dryRun: false, archived: staleInfo, archiveDir: join(sDir, '.archive') }));
  } else {
    for (const { slug, lastUsedAt } of stale) {
      const age = lastUsedAt ? `last used ${lastUsedAt.toISOString()}` : 'never used';
      console.log(`[skill-curator] Archived: ${slug}  (${age})`);
    }
    console.log(`[skill-curator] Done. ${stale.length} skill(s) archived → ${join(sDir, '.archive')}`);
  }
  return 0;
}

// ── CLI entry ─────────────────────────────────────────────────────────────────

const isMain = process.argv[1]
  && fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isMain) {
  const args     = process.argv.slice(2);
  const dryRun   = args.includes('--dry-run');
  const jsonMode = args.includes('--json');
  const dayFlag  = args.find((a) => a.startsWith('--stale-days='));
  const staleDays = dayFlag
    ? parseInt(dayFlag.split('=')[1], 10)
    : STALE_DEFAULT_DAYS;
  const sDir = process.env.RALPH_SKILLS_DIR
    ? resolve(process.env.RALPH_SKILLS_DIR)
    : skillsDir;

  process.exit(runCurator({ dryRun, staleDays, sDir, jsonMode }));
}
