---
id: 031
status: done
priority: 10
---

# Add Starwheel Planning Write Receipt CLI

## Requirements

- Add a local CLI that summarises the result of a Starwheel planning batch write or dry-run into a concise receipt for audits and reports.
- The CLI should accept JSON from `starwheel-planning-batch-preview.mjs --json` via stdin or `--input=<path>` and output a human-readable receipt by default.
- Support `--json` for machine-readable receipt output.
- Receipt output must include: total planned items, created/skipped counts when present, target paths, ticket ids, priorities, safety status, and whether the run was read-only or write mode.
- If the input only contains previews (no created/skipped fields), classify the receipt as read-only preview and do not imply files were written.
- Preserve safety constraints: do not modify files by default, do not modify `/Users/sirius.chen/Projects/方舟号`, do not push/deploy/delete data/touch credentials, do not create queues outside this repository.
- Add tests for stdin input, file input, JSON output, read-only classification, created/skipped summarisation, and invalid JSON handling.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification can pipe `node bin/starwheel-planning-batch-preview.mjs --limit=2 --json` into the new CLI and see a read-only receipt for 2 planned items.
- Manual verification can pipe the same input with `--json` and parse a receipt object containing `total`, `mode`, and item summaries.
