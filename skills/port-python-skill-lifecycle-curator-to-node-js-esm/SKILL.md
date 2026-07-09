---
name: Port Python skill lifecycle curator to Node.js ESM
description: How to port a Python-based skill archive/lifecycle manager (curator.py pattern) to a Node.js ESM CLI with dry-run support, YAML front-matter parsing, and file-system isolation for tests.
version: 1
created_from: 003
created_at: 2026-07-04T17:27:44.520Z
---

## Context

When migrating a Python agent skill curator (e.g. `curator.py` scanning a `skills/` directory and archiving stale entries) to a Node.js ESM project, you need to replicate: front-matter parsing without a heavy YAML library, file-system move semantics that never delete, a `--dry-run` flag, and test isolation via an env-var-overridable directory path.

## Steps

1. **Parse YAML front-matter with a regex** — avoid importing a full YAML parser for scalar fields:
   ```js
   export function extractFrontMatterField(text, field) {
     const m = text.match(new RegExp(`^${field}:\\s*(.+)$`, 'm'));
     return m ? m[1].trim() : null;
   }
   ```

2. **Scan the skills directory** — walk one level of subdirectories looking for `SKILL.md`:
   ```js
   export async function listSkills(sDir) {
     const entries = await fs.readdir(sDir, { withFileTypes: true });
     const skills = [];
     for (const e of entries) {
       if (!e.isDirectory() || e.name.startsWith('.')) continue;
       const skillPath = path.join(sDir, e.name, 'SKILL.md');
       try {
         const text = await fs.readFile(skillPath, 'utf8');
         const lastUsed = extractFrontMatterField(text, 'last_used_at');
         skills.push({ slug: e.name, lastUsed: lastUsed ? new Date(lastUsed) : null });
       } catch { /* missing SKILL.md — skip */ }
     }
     return skills;
   }
   ```

3. **Identify stale skills** — `null` last_used_at counts as always stale:
   ```js
   export function findStaleSkills(skills, staleDays = 30) {
     const cutoff = new Date(Date.now() - staleDays * 86_400_000);
     return skills.filter(s => s.lastUsed === null || s.lastUsed < cutoff);
   }
   ```

4. **Archive by moving, never deleting** — create `.archive/` lazily:
   ```js
   export async function archiveSkill(slug, sDir) {
     const src = path.join(sDir, slug);
     const archiveDir = path.join(sDir, '.archive');
     await fs.mkdir(archiveDir, { recursive: true });
     await fs.rename(src, path.join(archiveDir, slug));
   }
   ```

5. **Orchestrate with dry-run flag**:
   ```js
   export async function runCurator({ dryRun = false, staleDays = 30, sDir }) {
     const skills = await listSkills(sDir);
     const stale = findStaleSkills(skills, staleDays);
     for (const s of stale) {
       if (dryRun) { console.log(`[dry-run] would archive: ${s.slug}`); }
       else { await archiveSkill(s.slug, sDir); console.log(`archived: ${s.slug}`); }
     }
     return stale.map(s => s.slug);
   }
   ```

6. **Test isolation via env var** — let tests set `RALPH_SKILLS_DIR` (or equivalent) to a temp directory so tests never touch the real `skills/` tree:
   ```js
   // In the CLI entry-point:
   const sDir = process.env.RALPH_SKILLS_DIR ?? path.join(projectRoot, 'skills');
   ```
   In tests, use `node:fs/promises` to create a temp dir, populate it, run `runCurator`, then assert.

7. **isMain guard** — all `bin/` files must include:
   ```js
   import { fileURLToPath } from 'node:url';
   import { resolve } from 'node:path';
   if (fileURLToPath(import.meta.url) === resolve(process.argv[1])) { /* CLI main */ }
   ```
   This prevents side-effects when the module is imported by tests.

## Verification

- `node bin/skill-curator.mjs --dry-run` prints stale slugs without moving any directory.
- `node bin/skill-curator.mjs --stale-days=0` archives all skills (use a temp dir in CI).
- `npm test` passes: dry-run test confirms no files moved; stale-detection test confirms correct slug list returned.
- `.archive/` directory is created only on a real (non-dry) run; it is never deleted.
