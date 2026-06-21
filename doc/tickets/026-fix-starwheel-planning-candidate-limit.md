---
id: 026
status: done
priority: 10
---

# Fix Starwheel Planning Candidate Limit

## Requirements

- Fix `bin/starwheel-planning-candidate.mjs` so `--limit=<n>` returns at most `n` candidate rows in both human-readable and `--json` output.
- Ensure avoid-category projects and P002-related business/commercialization work remain excluded from actionable candidate output.
- Add or update tests proving `--limit=3 --json` emits exactly 3 candidates when at least 3 valid candidates exist.
- Add or update tests for text output so the visible candidate count obeys the limit.
- Keep the CLI read-only: it must not create tickets, modify project files, push, deploy, touch credentials, or change `/Users/sirius.chen/Projects/方舟号`.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification `node bin/starwheel-planning-candidate.mjs --limit=3 --json` returns exactly 3 JSON array items.
