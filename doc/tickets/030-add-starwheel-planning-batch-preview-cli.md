---
id: 030
status: done
priority: 10
---

# Add Starwheel Planning Batch Preview CLI

## Requirements

- Add a local CLI that builds a batch planning preview from the top Starwheel ticket drafts, so an empty queue can be replenished after review with less manual work.
- Default behavior must be read-only: print a plan containing multiple candidate ticket target paths, titles, priorities, and safety notes without creating files.
- Support at least `--limit=<n>` / `--limit <n>`, `--priority=<n>` / `--priority <n>`, `--json`, and `--dry-run`.
- If write mode is implemented, require explicit `--write`; only write under this queue repository's `doc/tickets/`, refuse duplicate target paths, and produce a clear summary of created vs skipped items.
- Reuse existing preview/draft helpers where practical, especially `starwheel-planning-ticket-create-preview.mjs`; do not duplicate naming and safety rules.
- Preserve safety constraints: exclude P002/commercialisation work, do not modify `/Users/sirius.chen/Projects/方舟号`, do not push/deploy/delete data/touch credentials, do not create queues outside this repository.
- Add tests for default read-only behavior, JSON validity, limit/priority parsing, duplicate safety, and write behavior if implemented.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification can run the new CLI in default/text mode with `--limit=2` and see two planned ticket previews without creating files.
- Manual verification can run the new CLI with `--limit=2 --priority=9 --json` and parse exactly 2 preview entries with `targetPath`, `ticketId`, `priority`, and Markdown content fields.
- Manual verification confirms default mode does not create new ticket files.
