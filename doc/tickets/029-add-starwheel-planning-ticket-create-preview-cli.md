---
id: 029
status: done
priority: 10
---

# Add Starwheel Planning Ticket Create Preview CLI

## Requirements

- Add a local CLI that turns one Starwheel planning ticket draft into a concrete open-ticket preview for the current queue, reducing manual copy/edit work after queues are empty.
- The default mode must be safe and read-only: print the exact target path, front matter, title, requirements, and completion evidence without writing files.
- Support at least `--index=<n>` / `--index <n>` to choose a draft, `--priority=<n>` / `--priority <n>`, `--json`, and `--dry-run` (default behavior may also be dry-run).
- If a write mode is added, it must require an explicit flag such as `--write`; it must only write under this queue repository's `doc/tickets/`, must refuse duplicate IDs/paths, and must never modify `/Users/sirius.chen/Projects/方舟号`.
- Preserve safety constraints: exclude P002/commercialisation work, do not push/deploy/delete data/touch credentials, do not create queues outside this repository.
- Reuse existing ticket id/title slug helpers where practical instead of duplicating naming rules.
- Add tests for default read-only behavior, JSON validity, index/priority parsing, safety text, and any explicit write behavior if implemented.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification can run the new CLI in default/text mode and see an open-ticket preview with target path, front matter, requirements, and completion evidence.
- Manual verification can run the new CLI with `--index=1 --priority=9 --json` and parse a JSON object containing `targetPath`, `ticketId`, `priority`, and Markdown content.
- Manual verification confirms default mode does not create a new ticket file.
