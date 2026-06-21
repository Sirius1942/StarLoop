---
id: 027
status: done
priority: 10
---

# Actually Enforce Starwheel Planning Candidate Limit

## Requirements

- Fix the real CLI path in `bin/starwheel-planning-candidate.mjs` so both `--limit=3 --json` and `--limit 3 --json` return exactly 3 JSON array items when at least 3 actionable candidates exist.
- Fix human-readable output so `--limit=2` displays exactly 2 candidate sections/items and reports the correct candidate count.
- Do not solve this by weakening tests or changing the ticket status only; the implementation must change if the CLI currently returns 29 items.
- Preserve P002 exclusion and avoid-category filtering for actionable output.
- Add or adjust tests that execute the actual CLI argument forms above, not only internal helper functions.
- Keep the change local to `ark-autobots-loop`; do not modify `/Users/sirius.chen/Projects/方舟号`, push, deploy, delete data, or touch credentials.
- Mark this ticket `status: done` only after all completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification command prints `3`: `node -e "const {execFileSync}=require('node:child_process'); const out=execFileSync('node',['bin/starwheel-planning-candidate.mjs','--limit=3','--json'],{encoding:'utf8'}); console.log(JSON.parse(out).length);"`.
- Manual verification command prints `3`: `node -e "const {execFileSync}=require('node:child_process'); const out=execFileSync('node',['bin/starwheel-planning-candidate.mjs','--limit','3','--json'],{encoding:'utf8'}); console.log(JSON.parse(out).length);"`.
