---
name: Implement a skill lifecycle curator with stale-detection and arc
description: Build a CLI tool that scans a skills directory, identifies stale entries by reading last_used_at from YAML frontmatter, and moves them to an archive subdirectory with --dry-run support and full test coverage.
version: 1
created_from: 003
created_at: 2026-07-04T17:24:52.568Z
---

## Context

When a project accumulates many AI agent skills over time, stale skills clutter the active directory and confuse agents. A curator script periodically archives skills that haven't been used recently, keeping the active set small without permanently deleting anything. This pattern was ported from a Python curator (hermes-agent-main/agent/curator.py) into a Node.js ESM CLI.

## Steps

1. **Read frontmatter from skill files** — Use a lightweight YAML parser (or a simple regex/split approach matching the project's no-dependency style) to extract `last_used_at` from each `.md` file in `skills/`. If the field is absent, treat the file as never used (epoch 0 or a sentinel).

2. **Determine staleness** — Compare `last_used_at` against `Date.now()`. A skill is stale when the gap exceeds the threshold (default 30 days = `30 * 24 * 60 * 60 * 1000` ms). Expose the threshold as a CLI flag (e.g. `--stale-days=30`) so tests can pass a very small value.

3. **Implement --dry-run mode** — When `--dry-run` is present, print the list of skills that *would* be archived (one per line) and exit 0 without touching the filesystem. This makes the tool safe to call in CI or preview contexts.

4. **Archive, don't delete** — Move stale files to `skills/.archive/` using `fs.rename`. Create the archive directory if it doesn't exist (`fs.mkdir(..., { recursive: true })`). Never delete files.

5. **isMain guard** — Wrap the execution entry point with the standard ESM guard so the module can be imported by tests without side-effects:
   ```js
   import { fileURLToPath } from 'url';
   import { resolve } from 'path';
   if (fileURLToPath(import.meta.url) === resolve(process.argv[1])) { main(); }
   ```

6. **Write tests** (Node built-in `--test` runner):
   - Create a temp directory with fixture skill files (stale and fresh).
   - Assert that `--dry-run` leaves all files in place.
   - Assert that without `--dry-run`, stale files move to `.archive/` and fresh files stay.
   - Pass `--stale-days=0` (or a very small value) in tests so any fixture file is immediately stale without needing to manipulate timestamps.

7. **Update skill frontmatter on use** — In the companion `skill-review.mjs` (or equivalent), write/update `last_used_at: <ISO timestamp>` each time a skill is generated or invoked, so the curator has accurate data.

## Verification

- `node bin/skill-curator.mjs --dry-run` prints stale skills without moving anything.
- `node bin/skill-curator.mjs` moves stale skills to `skills/.archive/`.
- `npm test` passes all tests including the new `tests/skill-curator.test.js`.
- Manually confirm that a freshly-used skill (recent `last_used_at`) is NOT archived.
