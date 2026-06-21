---
id: 025
status: done
priority: 10
---

# Add Starwheel Planning Candidate CLI

## Requirements

- Add a local CLI/helper that turns the existing Starwheel project scanner/recommendation output into 1-3 concrete next-ticket candidates for the thinking wheel.
- It should be read-only by default: inspect local queue/project signals and print candidate titles, rationale, safety notes, and suggested verification commands without creating tickets unless an explicit dry-run-safe option already exists.
- It must skip P002 business/commercialization work and prefer software-development improvements for Ark tools, Starwheel tools, and development quality tooling.
- It should support human-readable output by default and `--json` for automation.
- Add tests covering P002 exclusion, candidate ranking/limits, JSON output, and read-only behavior.
- Update docs so future queue-empty runs know how to use this helper before creating the next open ticket.
- Keep all changes local/reversible; do not push/deploy, create schedules, touch credentials, or modify `/Users/sirius.chen/Projects/方舟号` files.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
