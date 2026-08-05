import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import {
  extractFrontMatterField,
  listSkills,
  findStaleSkills,
  archiveSkill,
  runCurator,
} from '../bin/skill-curator.mjs';

const root    = process.cwd();
const tmpBase = join(root, 'logs', '.test-skill-curator');

// ── Fixture helpers ────────────────────────────────────────────────────────────

function makeDir(name) {
  const p = join(tmpBase, name);
  mkdirSync(p, { recursive: true });
  return p;
}

/**
 * Create a fake skills directory with the specified skills.
 * @param {string} sDir  Parent directory (will be treated as skillsDir).
 * @param {{ slug: string, lastUsedAt?: string|null }[]} skills
 */
function seedSkills(sDir, skills) {
  mkdirSync(sDir, { recursive: true });
  for (const { slug, lastUsedAt } of skills) {
    const skillDir = join(sDir, slug);
    mkdirSync(skillDir, { recursive: true });
    const fm = lastUsedAt
      ? `---\nname: ${slug}\ndescription: test skill\nlast_used_at: ${lastUsedAt}\n---\n\n## Context\n\nFixture.\n`
      : `---\nname: ${slug}\ndescription: test skill\n---\n\n## Context\n\nFixture.\n`;
    writeFileSync(join(skillDir, 'SKILL.md'), fm, 'utf8');
  }
}

before(() => mkdirSync(tmpBase, { recursive: true }));
after(() => { if (existsSync(tmpBase)) rmSync(tmpBase, { recursive: true }); });

// ── Unit: extractFrontMatterField ─────────────────────────────────────────────

describe('skill-curator', () => {
  describe('extractFrontMatterField', () => {
    it('returns the field value when present', () => {
      const text = '---\nname: my-skill\nlast_used_at: 2026-01-01T00:00:00Z\n---\nbody\n';
      assert.equal(extractFrontMatterField(text, 'last_used_at'), '2026-01-01T00:00:00Z');
      assert.equal(extractFrontMatterField(text, 'name'), 'my-skill');
    });

    it('returns null when field is absent', () => {
      const text = '---\nname: my-skill\n---\nbody\n';
      assert.equal(extractFrontMatterField(text, 'last_used_at'), null);
    });

    it('returns null when there is no front-matter', () => {
      const text = '# Just a title\nNo front-matter.\n';
      assert.equal(extractFrontMatterField(text, 'name'), null);
    });
  });

  // ── Unit: listSkills ──────────────────────────────────────────────────────────

  describe('listSkills', () => {
    it('returns [] for a non-existent directory', () => {
      assert.deepEqual(listSkills(join(tmpBase, 'no-such-dir')), []);
    });

    it('returns entries for skill subdirectories containing SKILL.md', () => {
      const sDir = makeDir('list-skills');
      seedSkills(sDir, [
        { slug: 'skill-a', lastUsedAt: '2026-01-01T00:00:00Z' },
        { slug: 'skill-b', lastUsedAt: null },
      ]);
      const skills = listSkills(sDir);
      assert.equal(skills.length, 2);
      const slugs = skills.map((s) => s.slug).sort();
      assert.deepEqual(slugs, ['skill-a', 'skill-b']);
    });

    it('skips subdirectories without SKILL.md', () => {
      const sDir = makeDir('list-no-skill-md');
      mkdirSync(join(sDir, 'empty-subdir'), { recursive: true });
      seedSkills(sDir, [{ slug: 'real-skill', lastUsedAt: null }]);
      const skills = listSkills(sDir);
      assert.equal(skills.length, 1);
      assert.equal(skills[0].slug, 'real-skill');
    });

    it('ignores the .archive directory', () => {
      const sDir    = makeDir('list-ignore-archive');
      const archDir = join(sDir, '.archive');
      mkdirSync(archDir, { recursive: true });
      seedSkills(sDir, [{ slug: 'active', lastUsedAt: null }]);
      // Put a skill inside .archive — should not be listed
      seedSkills(archDir, [{ slug: 'old-skill', lastUsedAt: null }]);
      const skills = listSkills(sDir);
      const slugs  = skills.map((s) => s.slug);
      assert.ok(!slugs.includes('old-skill'), '.archive content must not appear');
      assert.ok(slugs.includes('active'), 'active skill must appear');
    });

    it('parses lastUsedAt into a Date', () => {
      const sDir = makeDir('list-date');
      seedSkills(sDir, [{ slug: 'dated', lastUsedAt: '2025-06-01T12:00:00.000Z' }]);
      const [skill] = listSkills(sDir);
      assert.ok(skill.lastUsedAt instanceof Date, 'lastUsedAt should be a Date');
      assert.equal(skill.lastUsedAt.toISOString(), '2025-06-01T12:00:00.000Z');
    });

    it('sets lastUsedAt to null when front-matter field is absent', () => {
      const sDir = makeDir('list-no-date');
      seedSkills(sDir, [{ slug: 'no-date', lastUsedAt: null }]);
      const [skill] = listSkills(sDir);
      assert.equal(skill.lastUsedAt, null);
    });
  });

  // ── Unit: findStaleSkills ─────────────────────────────────────────────────────

  describe('findStaleSkills', () => {
    it('treats a skill with null lastUsedAt as stale', () => {
      const skills = [{ slug: 'never', lastUsedAt: null }];
      assert.equal(findStaleSkills(skills, 30).length, 1);
    });

    it('marks a skill older than staleDays as stale', () => {
      const old = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
      const skills = [{ slug: 'old', lastUsedAt: old }];
      assert.equal(findStaleSkills(skills, 30).length, 1);
    });

    it('does not mark a recently-used skill as stale', () => {
      const recent = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000); // 1 day ago
      const skills = [{ slug: 'fresh', lastUsedAt: recent }];
      assert.equal(findStaleSkills(skills, 30).length, 0);
    });

    it('respects staleDays=0 (everything stale)', () => {
      const justNow = new Date(Date.now() - 1000); // 1 second ago
      const skills  = [{ slug: 'almost-new', lastUsedAt: justNow }];
      assert.equal(findStaleSkills(skills, 0).length, 1);
    });

    it('returns empty array when all skills are fresh', () => {
      const fresh = [
        { slug: 'a', lastUsedAt: new Date() },
        { slug: 'b', lastUsedAt: new Date() },
      ];
      assert.equal(findStaleSkills(fresh, 30).length, 0);
    });
  });

  // ── Unit: archiveSkill ────────────────────────────────────────────────────────

  describe('archiveSkill', () => {
    it('moves the skill directory to .archive/', () => {
      const sDir = makeDir('archive-move');
      seedSkills(sDir, [{ slug: 'to-archive', lastUsedAt: null }]);
      assert.ok(existsSync(join(sDir, 'to-archive', 'SKILL.md')), 'skill exists before archiving');

      archiveSkill('to-archive', sDir);

      assert.ok(!existsSync(join(sDir, 'to-archive')), 'skill removed from active dir');
      assert.ok(existsSync(join(sDir, '.archive', 'to-archive', 'SKILL.md')), 'skill moved to .archive');
    });

    it('creates .archive/ if it does not exist', () => {
      const sDir = makeDir('archive-create');
      seedSkills(sDir, [{ slug: 'auto-create', lastUsedAt: null }]);
      assert.ok(!existsSync(join(sDir, '.archive')), '.archive should not exist yet');

      archiveSkill('auto-create', sDir);

      assert.ok(existsSync(join(sDir, '.archive')), '.archive created automatically');
    });
  });

  // ── Unit: runCurator --dry-run ────────────────────────────────────────────────

  describe('runCurator --dry-run', () => {
    it('returns 0 and does not move any files', () => {
      const sDir = makeDir('curator-dry');
      seedSkills(sDir, [
        { slug: 'stale-a', lastUsedAt: null },
        { slug: 'stale-b', lastUsedAt: new Date(0).toISOString() },
      ]);

      const code = runCurator({ dryRun: true, staleDays: 0, sDir });

      assert.equal(code, 0);
      // Both skills must still be in place
      assert.ok(existsSync(join(sDir, 'stale-a', 'SKILL.md')), 'dry-run must not move stale-a');
      assert.ok(existsSync(join(sDir, 'stale-b', 'SKILL.md')), 'dry-run must not move stale-b');
      assert.ok(!existsSync(join(sDir, '.archive')), 'no .archive dir created in dry-run');
    });

    it('returns 0 when there are no stale skills', () => {
      const sDir = makeDir('curator-dry-noop');
      seedSkills(sDir, [{ slug: 'fresh', lastUsedAt: new Date().toISOString() }]);
      const code = runCurator({ dryRun: true, staleDays: 30, sDir });
      assert.equal(code, 0);
    });
  });

  // ── Unit: runCurator archives stale skills ────────────────────────────────────

  describe('runCurator archive', () => {
    it('moves stale skills and leaves fresh ones untouched', () => {
      const sDir   = makeDir('curator-archive');
      const staleDate = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString(); // 60 days ago
      const freshDate = new Date().toISOString();

      seedSkills(sDir, [
        { slug: 'old-skill', lastUsedAt: staleDate },
        { slug: 'new-skill', lastUsedAt: freshDate },
      ]);

      const code = runCurator({ dryRun: false, staleDays: 30, sDir });

      assert.equal(code, 0);
      assert.ok(!existsSync(join(sDir, 'old-skill')), 'stale skill moved out of active dir');
      assert.ok(existsSync(join(sDir, '.archive', 'old-skill', 'SKILL.md')), 'stale skill in .archive');
      assert.ok(existsSync(join(sDir, 'new-skill', 'SKILL.md')), 'fresh skill untouched');
    });

    it('archives a skill with null lastUsedAt', () => {
      const sDir = makeDir('curator-null-date');
      seedSkills(sDir, [{ slug: 'no-date-skill', lastUsedAt: null }]);
      const code = runCurator({ dryRun: false, staleDays: 30, sDir });
      assert.equal(code, 0);
      assert.ok(existsSync(join(sDir, '.archive', 'no-date-skill', 'SKILL.md')));
    });
  });

  // ── CLI: --dry-run must not move files ────────────────────────────────────────

  describe('CLI --dry-run', () => {
    it('exits 0 and leaves files untouched', () => {
      const sDir = makeDir('cli-dry');
      seedSkills(sDir, [{ slug: 'cli-stale', lastUsedAt: null }]);

      const result = spawnSync(
        'node',
        [
          join(root, 'bin', 'skill-curator.mjs'),
          '--dry-run',
          '--stale-days=0',
        ],
        {
          encoding: 'utf8',
          env: { ...process.env, RALPH_SKILLS_DIR: sDir },
        },
      );

      assert.equal(result.status, 0, `CLI exited ${result.status}:\n${result.stderr}`);
      assert.ok(result.stdout.includes('dry-run'), `stdout must mention dry-run:\n${result.stdout}`);
      assert.ok(existsSync(join(sDir, 'cli-stale', 'SKILL.md')), 'file must not be moved in dry-run');
      assert.ok(!existsSync(join(sDir, '.archive')), 'no .archive dir in dry-run');
    });
  });

  // ── CLI: --json emits a single-line schemaVersion'd object ─────────────────

  describe('CLI --json', () => {
    it('--dry-run --json emits schemaVersion and wouldArchive, leaves files untouched', () => {
      const sDir = makeDir('cli-json-dry');
      seedSkills(sDir, [{ slug: 'json-stale', lastUsedAt: null }]);

      const result = spawnSync(
        'node',
        [join(root, 'bin', 'skill-curator.mjs'), '--dry-run', '--stale-days=0', '--json'],
        { encoding: 'utf8', env: { ...process.env, RALPH_SKILLS_DIR: sDir } },
      );

      assert.equal(result.status, 0, `CLI exited ${result.status}:\n${result.stderr}`);
      const lines = result.stdout.trim().split('\n');
      assert.equal(lines.length, 1, '--json output must be a single line');
      const parsed = JSON.parse(lines[0]);
      assert.equal(parsed.schemaVersion, '1');
      assert.equal(parsed.dryRun, true);
      assert.ok(parsed.wouldArchive.some((s) => s.slug === 'json-stale'));
      assert.ok(existsSync(join(sDir, 'json-stale', 'SKILL.md')), 'dry-run must not move the skill');
    });

    it('--json (no dry-run) archives and reports the archived list', () => {
      const sDir = makeDir('cli-json-archive');
      seedSkills(sDir, [{ slug: 'json-archive-me', lastUsedAt: null }]);

      const result = spawnSync(
        'node',
        [join(root, 'bin', 'skill-curator.mjs'), '--stale-days=0', '--json'],
        { encoding: 'utf8', env: { ...process.env, RALPH_SKILLS_DIR: sDir } },
      );

      assert.equal(result.status, 0, `CLI exited ${result.status}:\n${result.stderr}`);
      const parsed = JSON.parse(result.stdout.trim());
      assert.equal(parsed.schemaVersion, '1');
      assert.equal(parsed.dryRun, false);
      assert.ok(parsed.archived.some((s) => s.slug === 'json-archive-me'));
      assert.ok(!existsSync(join(sDir, 'json-archive-me')), 'skill must be moved out of active dir');
    });
  });
});
