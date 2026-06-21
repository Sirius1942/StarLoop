---
id: 028
status: done
priority: 10
---

# Add Starwheel Planning Ticket Draft CLI

## Requirements

- Add a local, read-only CLI that converts top Starwheel planning candidates into ready-to-review ticket draft Markdown, so the next optimization round needs less manual ticket writing.
- Reuse existing candidate/recommendation logic where possible, especially `bin/starwheel-planning-candidate.mjs` and `bin/starwheel-queue-draft.mjs`; avoid duplicating ranking rules.
- Support at least `--limit=<n>`, `--limit <n>`, `--json`, and text output.
- Text output should be directly copyable into a future ticket and include: candidate project, suggested ticket title, rationale, safety notes, and verification commands.
- JSON output should be machine-readable for future automation and include the same essential fields.
- Preserve safety constraints: exclude P002/commercialisation work, do not create project queues, do not modify `/Users/sirius.chen/Projects/方舟号`, do not push/deploy/delete data/touch credentials.
- Add tests for the new CLI, including limit handling and JSON validity.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification can run the new CLI in text mode with `--limit=1` and see a ticket-like draft.
- Manual verification can run the new CLI in JSON mode with `--limit=2 --json` and parse exactly 2 draft entries when at least 2 candidates exist.
